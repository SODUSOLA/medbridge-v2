import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  Activity, Batch, DB, FacilitySettings, Listing, Movement, POStatus, Product, PurchaseOrder, RoleId, Session, Signal,
  TransferRequest, TransferStatus,
} from './types';
import { createSeed, DB_VERSION } from './data/seed';
import { getWeather, getWho, loadWeather, loadWho } from './lib/live';
import { addDays, nowStamp, todayISO, uid } from './lib/util';
import { clearForecastCache } from './lib/forecast';
import { facility, product, stockView } from './lib/engine';

const DB_KEY = 'medbridge:db';
const SESSION_KEY = 'medbridge:session';

/* ------------------------- roles & permissions ------------------------ */
export const ROLES: Record<RoleId, { label: string; blurb: string }> = {
  admin: { label: 'Hospital administrator', blurb: 'Full access, settings and approvals' },
  pharmacist: { label: 'Pharmacist', blurb: 'Inventory, intelligence, transfer verification' },
  procurement: { label: 'Procurement officer', blurb: 'Recommendations and purchase orders' },
  inventory: { label: 'Inventory officer', blurb: 'Stock, batches and movements' },
  network: { label: 'Network representative', blurb: 'Listings, requests and transfers' },
};

export type Perm =
  | 'inventory.edit' | 'inventory.delete' | 'procurement.approve' | 'procurement.po' | 'network.request'
  | 'network.list' | 'network.approveSupply' | 'network.verify' | 'settings.edit' | 'data.import';

const PERMS: Record<RoleId, Perm[]> = {
  admin: ['inventory.edit', 'inventory.delete', 'procurement.approve', 'procurement.po', 'network.request', 'network.list', 'network.approveSupply', 'network.verify', 'settings.edit', 'data.import'],
  pharmacist: ['inventory.edit', 'network.request', 'network.list', 'network.approveSupply', 'network.verify', 'data.import'],
  procurement: ['procurement.approve', 'procurement.po', 'data.import'],
  inventory: ['inventory.edit', 'data.import'],
  network: ['network.request', 'network.list', 'network.approveSupply'],
};
export function can(role: RoleId | undefined, perm: Perm): boolean {
  return !!role && PERMS[role].includes(perm);
}

/* ------------------------------- toasts ------------------------------- */
export interface Toast { id: string; text: string; kind: 'success' | 'error' | 'info' }

/* -------------------------------- store ------------------------------- */
function loadDB(): DB {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      const db = JSON.parse(raw) as DB;
      if (db.version === DB_VERSION) return db;
    }
  } catch { /* storage unavailable or corrupt: fall back to a fresh seed */ }
  return createSeed();
}
function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

/**
 * Overlay live-source status (NASA POWER, WHO GHO) onto the sources list for display.
 * Applied at read time only: it is never written into the persisted DB, so a live-data
 * refresh cannot save a stale snapshot over edits made in another tab.
 */
function applyLive(d: DB): DB {
  const w = getWeather();
  const h = getWho();
  const stamp = (iso: string) => iso.slice(0, 16).replace('T', ' ');
  return {
    ...d,
    sources: d.sources.map((s) => {
      if (s.id === 'nasa' && w) {
        return { ...s, status: 'Live', provides: 'Daily rainfall and temperature for Lagos (model input)', period: `${w.daily[0]?.d} – ${w.daily[w.daily.length - 1]?.d}${w.forecast.length ? ` + ${w.forecast.length}-day outlook (Open-Meteo)` : ''}`, lastUpdated: stamp(w.retrievedAt) };
      }
      if (s.id === 'who' && h) {
        const years = Object.values(h.indicators).flatMap((i) => i.series.map((x) => x.year));
        return { ...s, status: 'Live', provides: 'Nigeria malaria incidence and under-five mortality', period: years.length ? `${Math.min(...years)} – ${Math.max(...years)}` : '—', lastUpdated: stamp(h.retrievedAt) };
      }
      return s;
    }),
  };
}

function useStoreImpl() {
  const [db, setDb] = useState<DB>(loadDB);
  const [session, setSession] = useState<Session | null>(loadSession);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const dbRef = useRef(db);
  dbRef.current = db;

  // Fetch live external data once; forecasts and source panels refresh when it arrives.
  // This only bumps a counter: the persisted DB is not touched.
  const [liveTick, setLiveTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const refresh = () => { if (alive) { clearForecastCache(); setLiveTick((t) => t + 1); } };
    loadWeather().then((w) => w && refresh());
    loadWho().then((h) => h && refresh());
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch { /* ignore quota errors in demo */ }
  }, [db]);
  useEffect(() => {
    try {
      if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      else localStorage.removeItem(SESSION_KEY);
    } catch { /* ignore */ }
  }, [session]);

  const notify = useCallback((text: string, kind: Toast['kind'] = 'success') => {
    const id = uid('t');
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  /** Apply an immutable update to a cloned DB. */
  const mutate = useCallback((fn: (d: DB) => void) => {
    setDb((prev) => {
      const next = structuredClone(prev);
      fn(next);
      return next;
    });
    clearForecastCache();
  }, []);

  const me = () => sessionRef.current!;
  const log = (d: DB, facilityId: string, kind: Activity['kind'], text: string, by = me()?.name ?? 'System') => {
    d.activity.unshift({ id: uid('a'), facilityId, at: nowStamp(), kind, text, by });
    if (d.activity.length > 400) d.activity.length = 400;
  };
  const move = (d: DB, m: Omit<Movement, 'id' | 'date' | 'by'> & { by?: string }) => {
    d.movements.unshift({ ...m, id: uid('m'), date: todayISO(), by: m.by ?? me()?.name ?? 'System' });
  };
  const item = (d: DB, fid: string, pid: string) => d.stock[fid]?.find((s) => s.productId === pid);
  const unit = (p: Product, q: number) => `${q.toLocaleString()} ${p.unit}${q === 1 || p.unit.endsWith('s') ? '' : 's'}`;

  /** Remove `qty` from usable batches in FEFO order. Returns batches touched. */
  const takeFEFO = (d: DB, fid: string, pid: string, qty: number) => {
    const it = item(d, fid, pid);
    const today = todayISO();
    if (!it) return [] as { batch: Batch; qty: number }[];
    const usable = it.batches.filter((b) => b.qty > 0 && b.expiry > today && !b.recalled).sort((a, b) => a.expiry.localeCompare(b.expiry));
    let left = qty;
    const used: { batch: Batch; qty: number }[] = [];
    for (const b of usable) {
      if (left <= 0) break;
      const t = Math.min(b.qty, left);
      b.qty -= t;
      left -= t;
      used.push({ batch: { ...b }, qty: t });
    }
    it.batches = it.batches.filter((b) => b.qty > 0 || b.expiry <= today);
    it.updatedAt = today;
    return used;
  };

  const actions = useMemo(() => ({
    login(s: Session) {
      setSession(s);
    },
    logout() {
      setSession(null);
    },
    resetDemo() {
      clearForecastCache();
      setDb(createSeed());
      notify('Demo data has been reset');
    },

    /* ------------------------- inventory ------------------------- */
    receiveStock(fid: string, pid: string, qty: number, batchNo: string, expiry: string, supplierId: string, note?: string) {
      mutate((d) => {
        const it = item(d, fid, pid)!;
        const existing = it.batches.find((b) => b.batchNo === batchNo && b.expiry === expiry);
        if (existing) existing.qty += qty;
        else it.batches.push({ id: uid('b'), batchNo, qty, expiry, received: todayISO(), supplierId });
        it.updatedAt = todayISO();
        const p = product(d, pid);
        move(d, { facilityId: fid, productId: pid, type: 'receive', qty, batchNo, note });
        log(d, fid, 'inventory', `Received ${unit(p, qty)} of ${p.name} (batch ${batchNo})`);
      });
      notify('Stock received and inventory updated');
    },
    issueStock(fid: string, pid: string, qty: number, note?: string) {
      const ok = qty > 0 && qty <= stockView(dbRef.current, fid, pid).usable;
      if (ok) mutate((d) => {
        const p = product(d, pid);
        if (qty > stockView(d, fid, pid).usable) return;
        const used = takeFEFO(d, fid, pid, qty);
        used.forEach((u) => move(d, { facilityId: fid, productId: pid, type: 'issue', qty: u.qty, batchNo: u.batch.batchNo, note }));
        const series = d.consumption[fid][pid];
        series[series.length - 1] += qty;
        log(d, fid, 'inventory', `Issued ${unit(p, qty)} of ${p.name}${note ? ` (${note})` : ''} using FEFO: ${used.map((u) => u.batch.batchNo).join(', ')}`);
        if (stockView(d, fid, pid).usable === 0) log(d, fid, 'inventory', `Stockout recorded: ${p.name} has no usable stock`, 'MedBridge engine');
      });
      if (!ok) notify('Not enough usable stock for that quantity', 'error');
      else notify('Stock issued (FEFO) and forecasts updated');
      return ok;
    },
    adjustBatch(fid: string, pid: string, batchId: string, newQty: number, reason: string) {
      mutate((d) => {
        const it = item(d, fid, pid)!;
        const b = it.batches.find((x) => x.id === batchId)!;
        const delta = newQty - b.qty;
        b.qty = newQty;
        it.updatedAt = todayISO();
        const p = product(d, pid);
        move(d, { facilityId: fid, productId: pid, type: 'adjust', qty: Math.abs(delta), batchNo: b.batchNo, note: `${delta >= 0 ? '+' : '−'}${Math.abs(delta)} · ${reason}` });
        log(d, fid, 'inventory', `Adjusted batch ${b.batchNo} of ${p.name} by ${delta >= 0 ? '+' : '−'}${Math.abs(delta)} (${reason})`);
      });
      notify('Batch quantity adjusted');
    },
    writeOffExpired(fid: string, pid: string) {
      mutate((d) => {
        const it = item(d, fid, pid)!;
        const today = todayISO();
        const p = product(d, pid);
        let total = 0;
        it.batches.forEach((b) => {
          if ((b.expiry <= today || b.recalled) && b.qty > 0) {
            move(d, { facilityId: fid, productId: pid, type: 'write-off', qty: b.qty, batchNo: b.batchNo, note: b.recalled ? 'Recalled' : 'Expired' });
            total += b.qty;
            b.qty = 0;
          }
        });
        it.batches = it.batches.filter((b) => b.qty > 0);
        log(d, fid, 'inventory', `Wrote off ${unit(p, total)} of expired ${p.name} for disposal`);
      });
      notify('Expired stock written off for disposal');
    },
    addProduct(fid: string, data: { name: string; category: string; strength: string; unit: string; unitPrice: number; coldChain: boolean; minLevel: number; supplierId: string; batchNo: string; qty: number; expiry: string }) {
      const id = data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24) + '-' + Math.random().toString(36).slice(2, 5);
      mutate((d) => {
        d.products.push({ id, name: data.name, category: data.category, strength: data.strength, unit: data.unit, unitPrice: data.unitPrice, coldChain: data.coldChain, tags: [] });
        const batches: Batch[] = data.qty > 0 ? [{ id: uid('b'), batchNo: data.batchNo, qty: data.qty, expiry: data.expiry, received: todayISO(), supplierId: data.supplierId }] : [];
        d.stock[fid].push({ productId: id, minLevel: data.minLevel, supplierId: data.supplierId, batches, updatedAt: todayISO() });
        const len = d.consumption[fid][Object.keys(d.consumption[fid])[0]].length;
        d.consumption[fid][id] = Array(len).fill(0);
        if (data.qty > 0) move(d, { facilityId: fid, productId: id, type: 'receive', qty: data.qty, batchNo: data.batchNo, note: 'Opening balance' });
        log(d, fid, 'inventory', `Added new product ${data.name} (${data.strength})`);
      });
      notify('Product added');
      return id;
    },
    updateProduct(fid: string, pid: string, data: Partial<Product> & { minLevel?: number; supplierId?: string }) {
      mutate((d) => {
        const p = d.products.find((x) => x.id === pid)!;
        const { minLevel, supplierId, ...pd } = data;
        Object.assign(p, pd);
        const it = item(d, fid, pid)!;
        if (minLevel !== undefined) it.minLevel = minLevel;
        if (supplierId) it.supplierId = supplierId;
        it.updatedAt = todayISO();
        log(d, fid, 'inventory', `Updated product details for ${p.name}`);
      });
      notify('Product updated');
    },
    deleteProduct(fid: string, pid: string) {
      mutate((d) => {
        const p = product(d, pid);
        d.stock[fid] = d.stock[fid].filter((s) => s.productId !== pid);
        d.listings.forEach((l) => { if (l.facilityId === fid && l.productId === pid) l.status = 'Withdrawn'; });
        log(d, fid, 'inventory', `Removed ${p.name} from this facility's inventory`);
      });
      notify('Product removed from inventory');
    },

    /* ------------------------ procurement ------------------------ */
    decide(fid: string, pid: string, status: 'approved' | 'dismissed' | 'review', note?: string) {
      mutate((d) => {
        d.decisions[`${fid}:${pid}`] = { status, at: nowStamp(), by: me().name, note };
        const p = product(d, pid);
        log(d, fid, 'procurement', `Recommendation for ${p.name} ${status === 'review' ? 'flagged for review' : status}${note ? `: ${note}` : ''}`);
      });
    },
    clearDecision(fid: string, pid: string) {
      mutate((d) => { delete d.decisions[`${fid}:${pid}`]; });
    },
    createPO(fid: string, supplierId: string, lines: PurchaseOrder['lines'], opts: { fromRecommendation?: boolean; benchmarkTotal?: number; submit?: boolean }) {
      const cur = dbRef.current;
      const n = cur.pos.filter((p) => p.facilityId === fid).length + 41;
      const t = todayISO();
      const sup = cur.suppliers.find((s) => s.id === supplierId)!;
      const lead = Math.max(...lines.map((l) => sup.catalogue.find((c) => c.productId === l.productId)?.leadDays ?? 7));
      const status: POStatus = opts.submit ? 'Submitted' : 'Draft';
      const po: PurchaseOrder = {
        id: uid('po'), number: `PO-${t.slice(2, 4)}${t.slice(5, 7)}-${String(n).padStart(4, '0')}`, facilityId: fid, supplierId, lines, status,
        createdAt: nowStamp(), expectedAt: addDays(t, lead), createdBy: me().name, fromRecommendation: opts.fromRecommendation, benchmarkTotal: opts.benchmarkTotal,
        history: [{ status, at: nowStamp(), by: me().name }],
      };
      mutate((d) => {
        d.pos.unshift(structuredClone(po));
        log(d, fid, 'procurement', `${status === 'Draft' ? 'Drafted' : 'Submitted'} ${po.number} to ${sup.name} (${lines.map((l) => `${l.qty.toLocaleString()} × ${product(d, l.productId).name}`).join(', ')})`);
      });
      notify(`${po.number} ${status === 'Draft' ? 'saved as draft' : 'submitted'}`);
      return po;
    },
    setPOStatus(poId: string, status: POStatus) {
      mutate((d) => {
        const po = d.pos.find((p) => p.id === poId)!;
        po.status = status;
        po.history.push({ status, at: nowStamp(), by: me().name });
        if (status === 'Submitted') po.expectedAt = addDays(todayISO(), Math.max(...po.lines.map((l) => d.suppliers.find((s) => s.id === po.supplierId)!.catalogue.find((c) => c.productId === l.productId)?.leadDays ?? 7)));
        if (status === 'Delivered') {
          for (const l of po.lines) {
            const it = item(d, po.facilityId, l.productId);
            if (!it) continue;
            const batchNo = `${po.number}-${l.productId.toUpperCase().slice(0, 4)}`;
            it.batches.push({ id: uid('b'), batchNo, qty: l.qty, expiry: addDays(todayISO(), 540), received: todayISO(), supplierId: po.supplierId });
            it.updatedAt = todayISO();
            move(d, { facilityId: po.facilityId, productId: l.productId, type: 'receive', qty: l.qty, batchNo, note: `${po.number} delivered` });
          }
        }
        log(d, po.facilityId, 'procurement', `${po.number} marked ${status}${status === 'Delivered' ? '; stock received into inventory' : ''}`);
      });
      notify(`Purchase order ${status.toLowerCase()}`);
    },

    /* -------------------------- network -------------------------- */
    createListing(fid: string, pid: string, batchId: string, qty: number, note?: string) {
      mutate((d) => {
        const b = item(d, fid, pid)!.batches.find((x) => x.id === batchId)!;
        const l: Listing = { id: uid('l'), facilityId: fid, productId: pid, qty, batchNo: b.batchNo, expiry: b.expiry, status: 'Available', confirmedAt: todayISO(), note };
        d.listings.unshift(l);
        log(d, fid, 'network', `Listed ${unit(product(d, pid), qty)} of ${product(d, pid).name} as available surplus`);
      });
      notify('Surplus listed on the Resource Network');
    },
    updateListing(id: string, patch: Partial<Listing>) {
      mutate((d) => {
        const l = d.listings.find((x) => x.id === id)!;
        Object.assign(l, patch);
        if (patch.status === 'Withdrawn') log(d, l.facilityId, 'network', `Withdrew listing for ${product(d, l.productId).name}`);
        if (patch.confirmedAt) log(d, l.facilityId, 'network', `Reconfirmed availability of ${product(d, l.productId).name}`);
      });
    },
    submitRequest(fid: string, listingId: string, qty: number, urgency: TransferRequest['urgency'], note: string) {
      const t = todayISO();
      const ref = `TR-${t.slice(2, 4)}${t.slice(5, 7)}-${String(dbRef.current.transfers.length + 13).padStart(4, '0')}`;
      mutate((d) => {
        const l = d.listings.find((x) => x.id === listingId)!;
        const tr: TransferRequest = {
          id: uid('tr'), ref, requestingFacilityId: fid, supplyingFacilityId: l.facilityId, listingId, productId: l.productId, qty, urgency,
          status: 'Submitted', batchNo: l.batchNo, expiry: l.expiry, createdAt: nowStamp(), note,
          history: [{ status: 'Submitted', at: nowStamp(), by: `${me().name} (${facility(d, fid).short})` }],
        };
        d.transfers.unshift(tr);
        if (qty >= l.qty) l.status = 'Reserved';
        const p = product(d, l.productId);
        log(d, fid, 'network', `Requested ${unit(p, qty)} of ${p.name} from ${facility(d, l.facilityId).name} (${urgency})`);
        log(d, l.facilityId, 'network', `${facility(d, fid).name} requested ${unit(p, qty)} of ${p.name} (${urgency})`, me().name);
      });
      notify(`Request ${ref} submitted`);
      return ref;
    },
    /** SOS: send Critical requests to several nearby facilities at once. */
    sendSOS(fid: string, productId: string, qty: number, reason: string, listingIds: string[]) {
      const t = todayISO();
      const base = dbRef.current.transfers.length + 13;
      const refs = listingIds.map((_, i) => `TR-${t.slice(2, 4)}${t.slice(5, 7)}-${String(base + i).padStart(4, '0')}`);
      mutate((d) => {
        const p = product(d, productId);
        listingIds.forEach((lid, i) => {
          const l = d.listings.find((x) => x.id === lid);
          if (!l) return;
          const q = Math.min(qty, l.qty);
          d.transfers.unshift({
            id: uid('tr'), ref: refs[i], requestingFacilityId: fid, supplyingFacilityId: l.facilityId, listingId: l.id, productId, qty: q,
            urgency: 'Critical', status: 'Receiver approved', batchNo: l.batchNo, expiry: l.expiry, createdAt: nowStamp(), note: `SOS: ${reason}`, sos: true,
            history: [
              { status: 'Submitted', at: nowStamp(), by: `${me().name} (${facility(d, fid).short})`, note: 'SOS emergency broadcast' },
              { status: 'Receiver approved', at: nowStamp(), by: `${me().name} (${facility(d, fid).short})`, note: 'Pre-approved for SOS' },
            ],
          });
          log(d, l.facilityId, 'network', `SOS from ${facility(d, fid).name}: ${unit(p, q)} of ${p.name} needed urgently`, me().name);
        });
        log(d, fid, 'network', `SOS broadcast for ${unit(p, qty)} of ${p.name} sent to ${listingIds.length} facilit${listingIds.length === 1 ? 'y' : 'ies'}`);
      });
      notify(`SOS sent to ${listingIds.length} facilit${listingIds.length === 1 ? 'y' : 'ies'}`);
      return refs;
    },
    advanceTransfer(id: string, status: TransferStatus, actor: string, note?: string) {
      mutate((d) => {
        const tr = d.transfers.find((x) => x.id === id)!;
        tr.status = status;
        tr.history.push({ status, at: nowStamp(), by: actor, note });
        const p = product(d, tr.productId);
        const req = facility(d, tr.requestingFacilityId);
        const sup = facility(d, tr.supplyingFacilityId);
        const l = tr.listingId ? d.listings.find((x) => x.id === tr.listingId) : undefined;
        if (status === 'Completed') {
          // Supplying side: deduct (FEFO from the listed batch first) when that facility keeps inventory in MedBridge.
          if (d.stock[sup.id]) {
            const it = item(d, sup.id, tr.productId);
            const b = it?.batches.find((x) => x.batchNo === tr.batchNo);
            let left = tr.qty;
            if (b) { const t = Math.min(b.qty, left); b.qty -= t; left -= t; }
            if (left > 0) takeFEFO(d, sup.id, tr.productId, left);
            move(d, { facilityId: sup.id, productId: tr.productId, type: 'transfer-out', qty: tr.qty, batchNo: tr.batchNo ?? '', note: `${tr.ref} to ${req.short}`, by: actor });
          }
          // Receiving side: add the batch.
          if (d.stock[req.id]) {
            let it = item(d, req.id, tr.productId);
            if (!it) {
              it = { productId: tr.productId, minLevel: 0, supplierId: 's3', batches: [], updatedAt: todayISO() };
              d.stock[req.id].push(it);
            }
            it.batches.push({ id: uid('b'), batchNo: tr.batchNo ?? tr.ref, qty: tr.qty, expiry: tr.expiry ?? addDays(todayISO(), 365), received: todayISO(), supplierId: 'network' });
            it.updatedAt = todayISO();
            move(d, { facilityId: req.id, productId: tr.productId, type: 'transfer-in', qty: tr.qty, batchNo: tr.batchNo ?? '', note: `${tr.ref} from ${sup.short}`, by: actor });
          }
          if (l) {
            l.qty = Math.max(0, l.qty - tr.qty);
            l.status = l.qty > 0 ? 'Available' : 'Withdrawn';
          }
        }
        if ((status === 'Declined' || status === 'Cancelled') && l && l.status === 'Reserved') l.status = 'Available';
        const text = `${tr.ref}: ${unit(p, tr.qty)} of ${p.name}, ${sup.short} → ${req.short} — ${status}`;
        log(d, req.id, 'network', text, actor);
        if (sup.id !== req.id) log(d, sup.id, 'network', text, actor);
      });
      notify(`Transfer ${status.toLowerCase()}`);
    },

    /* ----------------------- data & settings --------------------- */
    importSignals(rows: Omit<Signal, 'id'>[]) {
      mutate((d) => {
        rows.forEach((r) => d.signals.unshift({ ...r, id: uid('sg') }));
        const src = d.sources.find((s) => s.id === 'ncdc')!;
        src.status = 'Imported';
        src.lastUpdated = todayISO();
        src.period = rows.map((r) => r.period).filter((v, i, a) => a.indexOf(v) === i).slice(0, 3).join(', ');
        log(d, me().facilityId, 'system', `Imported ${rows.length} public-health signal rows`);
      });
      notify(`${rows.length} signal row${rows.length === 1 ? '' : 's'} imported`);
    },
    importConsumption(fid: string, rows: { productId: string; weekIndex: number; qty: number }[]) {
      mutate((d) => {
        rows.forEach((r) => {
          const s = d.consumption[fid][r.productId];
          if (s && r.weekIndex >= 0 && r.weekIndex < s.length) s[r.weekIndex] = r.qty;
        });
        const src = d.sources.find((s) => s.id === 'hosp')!;
        src.status = 'Imported';
        src.lastUpdated = todayISO();
        log(d, fid, 'system', `Imported ${rows.length} weekly consumption records; forecasts recalculated`);
      });
      notify(`${rows.length} consumption record${rows.length === 1 ? '' : 's'} imported; forecasts recalculated`);
    },
    importInventory(fid: string, rows: { productId: string; batchNo: string; qty: number; expiry: string }[]) {
      mutate((d) => {
        rows.forEach((r) => {
          const it = item(d, fid, r.productId);
          if (!it) return;
          const b = it.batches.find((x) => x.batchNo === r.batchNo);
          if (b) { b.qty = r.qty; b.expiry = r.expiry; } else it.batches.push({ id: uid('b'), batchNo: r.batchNo, qty: r.qty, expiry: r.expiry, received: todayISO(), supplierId: it.supplierId });
          it.updatedAt = todayISO();
        });
        log(d, fid, 'system', `Imported ${rows.length} inventory batch records`);
      });
      notify(`${rows.length} inventory row${rows.length === 1 ? '' : 's'} imported`);
    },
    updateSettings(fid: string, patch: Partial<FacilitySettings>) {
      mutate((d) => {
        Object.assign(d.settings[fid], patch);
        if (patch.shareSurplus === false) d.listings.forEach((l) => { if (l.facilityId === fid && l.status === 'Available') l.status = 'Withdrawn'; });
        log(d, fid, 'system', 'Updated facility settings');
      });
      notify('Settings saved');
    },
    switchRole(role: RoleId) {
      setSession((s) => (s ? { ...s, role } : s));
    },
  }), [mutate, notify]);

  // Consumers see the persisted DB with live-source status overlaid.
  const view = useMemo(() => applyLive(db), [db, liveTick]);
  return { db: view, session, toasts, notify, actions };
}

type Store = ReturnType<typeof useStoreImpl>;
const Ctx = createContext<Store | null>(null);
export function StoreProvider({ children }: { children: ReactNode }) {
  const s = useStoreImpl();
  return <Ctx.Provider value={s}>{children}</Ctx.Provider>;
}
export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside provider');
  return s;
}
