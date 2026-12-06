import { useEffect, useMemo, useState } from 'react';
import {
  LuPlus, LuPackagePlus, LuPackageMinus, LuUpload, LuSearch, LuSnowflake, LuPencil, LuTrash2, LuSlidersHorizontal, LuArchive,
  LuNetwork, LuBrainCircuit, LuDownload, LuShieldCheck,
} from 'react-icons/lu';
import { useStore, can } from '../store';
import { product as getProduct, stockView, supplier as getSupplier, completedHistory } from '../lib/engine';
import { addDays, daysBetween, downloadFile, fmtDate, fmtNaira, fmtNum, toCSV, todayISO } from '../lib/util';
import { navigate } from '../router';
import { Badge, Card, Drawer, Empty, Field, Modal, Notice, Tabs, ScrollX } from '../components/ui';
import { ImportModal } from '../components/ImportModal';
import { Sparkline } from '../components/charts';
import type { Batch, MovementType } from '../types';

type Status = 'Out of stock' | 'Critical' | 'Low' | 'In stock';
const STATUS_TONE: Record<Status, 'red' | 'amber' | 'teal' | 'grey'> = { 'Out of stock': 'red', Critical: 'red', Low: 'amber', 'In stock': 'teal' };

function statusOf(usable: number, min: number): Status {
  if (usable <= 0) return 'Out of stock';
  if (usable < min * 0.5) return 'Critical';
  if (usable < min) return 'Low';
  return 'In stock';
}

export function Inventory({ params }: { params: Record<string, string> }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const near = db.settings[fid].nearExpiryDays;
  const [tab, setTab] = useState<'products' | 'batches' | 'movements'>('products');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [filter, setFilter] = useState(params.filter ?? 'all');
  const [modal, setModal] = useState<null | { kind: 'add' | 'receive' | 'issue' | 'import' | 'edit' | 'delete' | 'adjust'; pid?: string; batch?: Batch }>(null);
  const [drawer, setDrawer] = useState<string | null>(params.product ?? null);
  const editable = can(session!.role, 'inventory.edit');

  useEffect(() => {
    if (params.action === 'issue' || params.action === 'receive') setModal({ kind: params.action as 'issue' | 'receive' });
    if (params.product) setDrawer(params.product);
    if (params.filter) setFilter(params.filter);
  }, [params.action, params.product, params.filter]);

  const rows = useMemo(() => (db.stock[fid] ?? []).map((it) => {
    const p = getProduct(db, it.productId);
    const sv = stockView(db, fid, it.productId, near);
    return { it, p, sv, status: statusOf(sv.usable, it.minLevel), sup: getSupplier(db, it.supplierId) };
  }), [db, fid, near]);
  const cats = [...new Set(rows.map((r) => r.p.category))].sort();
  const shown = rows
    .filter((r) => `${r.p.name} ${r.p.strength} ${r.p.category} ${r.it.batches.map((b) => b.batchNo).join(' ')}`.toLowerCase().includes(q.toLowerCase()))
    .filter((r) => cat === 'all' || r.p.category === cat)
    .filter((r) => filter === 'all' || (filter === 'low' && (r.status === 'Low' || r.status === 'Critical' || r.status === 'Out of stock')) || (filter === 'critical' && (r.status === 'Critical' || r.status === 'Out of stock')) || (filter === 'expiring' && r.sv.nearExpiry > 0) || (filter === 'expired' && r.sv.expired > 0));

  const totalValue = rows.reduce((s, r) => s + r.sv.usable * r.p.unitPrice, 0);
  const counts = {
    low: rows.filter((r) => r.status !== 'In stock').length,
    critical: rows.filter((r) => r.status === 'Critical' || r.status === 'Out of stock').length,
    expiring: rows.filter((r) => r.sv.nearExpiry > 0).length,
    expired: rows.filter((r) => r.sv.expired > 0).length,
  };

  const exportCSV = () => {
    const out: (string | number)[][] = [['product', 'strength', 'category', 'unit', 'batch_no', 'quantity', 'expiry_date', 'supplier', 'min_level', 'status']];
    rows.forEach((r) => r.it.batches.forEach((b) => out.push([r.p.name, r.p.strength, r.p.category, r.p.unit, b.batchNo, b.qty, b.expiry, r.sup?.name ?? '', r.it.minLevel, r.status])));
    downloadFile(`medbridge-inventory-${fid}-${todayISO()}.csv`, toCSV(out), 'text/csv');
  };

  return (
    <div>
      <div className="grid g-4 kpis">
        <button className={`kpi ${filter === 'all' ? 'dark' : ''}`} onClick={() => setFilter('all')}><div className="kpi-top"><span className="kpi-label">All products · stock value</span></div><div className="kpi-body"><div className="kpi-val num">{rows.length}</div><div className="kpi-foot">{fmtNaira(totalValue, true)} usable</div></div></button>
        <button className={`kpi ${filter === 'low' ? 'dark' : ''}`} onClick={() => setFilter('low')}><div className="kpi-top"><span className="kpi-label">Below minimum level</span></div><div className="kpi-body"><div className="kpi-val num" style={{ color: counts.low ? 'var(--amber)' : undefined }}>{counts.low}</div><div className="kpi-foot">{counts.critical} critical (&lt; 50% of minimum)</div></div></button>
        <button className={`kpi ${filter === 'expiring' ? 'dark' : ''}`} onClick={() => setFilter('expiring')}><div className="kpi-top"><span className="kpi-label">Expiring ≤ {near} days</span></div><div className="kpi-body"><div className="kpi-val num">{counts.expiring}</div><div className="kpi-foot">Issue these first (FEFO)</div></div></button>
        <button className={`kpi ${filter === 'expired' ? 'dark' : ''}`} onClick={() => setFilter('expired')}><div className="kpi-top"><span className="kpi-label">Holding expired stock</span></div><div className="kpi-body"><div className="kpi-val num" style={{ color: counts.expired ? 'var(--red)' : undefined }}>{counts.expired}</div><div className="kpi-foot">Quarantine & write off</div></div></button>
      </div>

      <Card className="mt">
        <div className="row wrap toolbar" style={{ marginBottom: 14 }}>
          <div className="search" style={{ width: 280, display: 'flex' }}><LuSearch size={16} /><input placeholder="Search name, category, batch…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search inventory" /></div>
          <select className="select sm" style={{ width: 190 }} value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category"><option value="all">All categories</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>
          <select className="select sm" style={{ width: 170 }} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Status filter">
            <option value="all">All statuses</option><option value="low">Low & critical</option><option value="critical">Critical only</option><option value="expiring">Expiring soon</option><option value="expired">Expired stock</option>
          </select>
          <span className="spacer" />
          <button className="btn sm" onClick={exportCSV}><LuDownload /> Export</button>
          {editable && <>
            <button className="btn sm" onClick={() => setModal({ kind: 'import' })}><LuUpload /> Import</button>
            <button className="btn sm" onClick={() => setModal({ kind: 'issue' })}><LuPackageMinus /> Issue stock</button>
            <button className="btn sm" onClick={() => setModal({ kind: 'receive' })}><LuPackagePlus /> Receive stock</button>
            <button className="btn sm primary" onClick={() => setModal({ kind: 'add' })}><LuPlus /> Add product</button>
          </>}
        </div>
        {!editable && <div style={{ marginBottom: 12 }}><Notice tone="grey"><LuShieldCheck size={14} style={{ verticalAlign: -2 }} /> Read-only for your role. Inventory officers, pharmacists and administrators can record changes.</Notice></div>}
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'products', label: 'Products', count: shown.length }, { value: 'batches', label: 'Batches & expiry' }, { value: 'movements', label: 'Stock movements' }]} />

        {tab === 'products' && (
          <ScrollX className="table-wrap">
            <table className="t stack">
              <thead><tr><th>Product</th><th className="hide-sm">Category</th><th className="r">Current qty</th><th className="r hide-sm hide-md">Min level</th><th>Status</th><th>Next expiry (FEFO)</th><th className="hide-sm">Supplier</th><th className="hide-sm hide-md">Updated</th><th className="hide-sm hide-md">12-wk use</th></tr></thead>
              <tbody>
                {shown.map(({ it, p, sv, status, sup }) => {
                  const days = sv.nextExpiry ? daysBetween(todayISO(), sv.nextExpiry) : null;
                  return (
                    <tr key={p.id} className="click" onClick={() => setDrawer(p.id)}>
                      <td><div className="pname row" style={{ gap: 6 }}>{p.name}{p.coldChain && <LuSnowflake size={13} color="#2563EB" title="Cold chain" />}</div><div className="psub">{p.strength} · per {p.unit}</div></td>
                      <td className="hide-sm">{p.category}</td>
                      <td className="r num strong">{fmtNum(sv.usable)}{sv.expired > 0 && <div className="xs" style={{ color: 'var(--red)', fontWeight: 600 }}>+{fmtNum(sv.expired)} expired</div>}</td>
                      <td className="r num hide-sm hide-md">{fmtNum(it.minLevel)}</td>
                      <td><Badge tone={STATUS_TONE[status]}>{status}</Badge></td>
                      <td>{sv.nextExpiry ? <span className="row" style={{ gap: 6 }}><span className="num">{fmtDate(sv.nextExpiry)}</span>{days! <= near && <Badge tone={days! <= 45 ? 'red' : 'amber'}>{days} d</Badge>}</span> : <span className="muted">—</span>}</td>
                      <td className="hide-sm small">{sup?.name ?? '—'}</td>
                      <td className="hide-sm hide-md small muted">{fmtDate(it.updatedAt, false)}</td>
                      <td className="hide-sm hide-md"><Sparkline values={completedHistory(db, fid, p.id).slice(-12)} width={80} height={26} /></td>
                    </tr>
                  );
                })}
                {!shown.length && <tr><td colSpan={9}><Empty title="No products match these filters">Try clearing the search or status filter.</Empty></td></tr>}
              </tbody>
            </table>
          </ScrollX>
        )}
        {tab === 'batches' && <BatchesTab near={near} onAdjust={(pid, batch) => setModal({ kind: 'adjust', pid, batch })} editable={editable} />}
        {tab === 'movements' && <MovementsTab />}
      </Card>

      {drawer && db.stock[fid]?.some((s) => s.productId === drawer) && (
        <ProductDrawer pid={drawer} onClose={() => { setDrawer(null); if (params.product) navigate('inventory'); }} editable={editable}
          onAction={(kind, batch) => setModal({ kind, pid: drawer, batch })} />
      )}
      {modal?.kind === 'add' && <AddProductModal onClose={() => setModal(null)} />}
      {modal?.kind === 'edit' && modal.pid && <EditProductModal pid={modal.pid} onClose={() => setModal(null)} />}
      {modal?.kind === 'receive' && <ReceiveModal initial={modal.pid} onClose={() => setModal(null)} />}
      {modal?.kind === 'issue' && <IssueModal initial={modal.pid} onClose={() => setModal(null)} />}
      {modal?.kind === 'adjust' && modal.pid && modal.batch && <AdjustModal pid={modal.pid} batch={modal.batch} onClose={() => setModal(null)} />}
      {modal?.kind === 'delete' && modal.pid && <DeleteModal pid={modal.pid} onClose={() => setModal(null)} onDone={() => setDrawer(null)} />}
      {modal?.kind === 'import' && <ImportModal kind="inventory" onClose={() => setModal(null)} />}
    </div>
  );
}

/* ------------------------------ Drawer ------------------------------ */
function ProductDrawer({ pid, onClose, editable, onAction }: { pid: string; onClose: () => void; editable: boolean; onAction: (k: 'edit' | 'receive' | 'issue' | 'delete' | 'adjust', b?: Batch) => void }) {
  const { db, session, actions } = useStore();
  const fid = session!.facilityId;
  const p = getProduct(db, pid);
  const it = db.stock[fid].find((s) => s.productId === pid)!;
  const near = db.settings[fid].nearExpiryDays;
  const sv = stockView(db, fid, pid, near);
  const today = todayISO();
  const all = [...it.batches].filter((b) => b.qty > 0).sort((a, b) => a.expiry.localeCompare(b.expiry));
  const rank = new Map(sv.fefo.map((b, i) => [b.id, i + 1]));
  const moves = db.movements.filter((m) => m.facilityId === fid && m.productId === pid).slice(0, 12);
  const sup = getSupplier(db, it.supplierId);
  return (
    <Drawer title={p.name} sub={`${p.strength} · ${p.category} · per ${p.unit}`} onClose={onClose}
      head={<div className="row wrap mt-sm" style={{ gap: 6 }}>
        <Badge tone={STATUS_TONE[statusOf(sv.usable, it.minLevel)]}>{statusOf(sv.usable, it.minLevel)}</Badge>
        {p.coldChain && <Badge tone="blue" icon={<LuSnowflake />}>Cold chain 2–8 °C</Badge>}
        {sv.expired > 0 && <Badge tone="red">{sv.expired} expired</Badge>}
      </div>}>
      <div className="grid g-3" style={{ gap: 10 }}>
        <div className="stat"><div className="l">Usable</div><div className="v num">{fmtNum(sv.usable)}</div></div>
        <div className="stat"><div className="l">Minimum</div><div className="v num">{fmtNum(it.minLevel)}</div></div>
        <div className="stat"><div className="l">Value</div><div className="v num">{fmtNaira(sv.usable * p.unitPrice, true)}</div></div>
      </div>
      {editable && (
        <div className="row wrap mt">
          <button className="btn sm" onClick={() => onAction('issue')}><LuPackageMinus /> Issue</button>
          <button className="btn sm" onClick={() => onAction('receive')}><LuPackagePlus /> Receive</button>
          <button className="btn sm" onClick={() => onAction('edit')}><LuPencil /> Edit</button>
          {can(session!.role, 'inventory.delete') && <button className="btn sm danger" onClick={() => onAction('delete')}><LuTrash2 /> Delete</button>}
        </div>
      )}
      <div className="row wrap mt-sm">
        <button className="btn sm ghost" onClick={() => navigate('demand', { product: pid })}><LuBrainCircuit /> Forecast</button>
        <button className="btn sm ghost" onClick={() => navigate('network', { tab: 'listings', product: pid })}><LuNetwork /> List surplus</button>
      </div>

      <div className="section-title" style={{ marginTop: 22 }}>Batches · FEFO order</div>
      {all.map((b) => {
        const days = daysBetween(today, b.expiry);
        const expired = days <= 0;
        return (
          <div key={b.id} className="list-row">
            <span className="act-ico" style={{ background: expired ? 'var(--red-bg)' : rank.get(b.id) === 1 ? 'var(--teal-bg)' : undefined, color: expired ? 'var(--red)' : rank.get(b.id) === 1 ? 'var(--teal)' : undefined, fontWeight: 800, fontSize: 12 }}>{expired ? '✕' : rank.get(b.id)}</span>
            <div className="meta">
              <b>{b.batchNo}</b>
              <span>{fmtNum(b.qty)} {p.unit}s · expires {fmtDate(b.expiry)} {expired ? '(expired)' : `(${days} d)`} · received {fmtDate(b.received, false)}</span>
            </div>
            {expired ? <Badge tone="red">Quarantine</Badge> : days <= near ? <Badge tone="amber">Use first</Badge> : null}
            {editable && !expired && <button className="btn xs ghost" onClick={() => onAction('adjust', b)} aria-label="Adjust batch"><LuSlidersHorizontal /></button>}
          </div>
        );
      })}
      {!all.length && <Empty title="No batches on hand" />}
      {sv.expired > 0 && editable && (
        <div className="mt-sm"><Notice tone="danger"><div className="row wrap" style={{ justifyContent: 'space-between' }}><span>{sv.expired} {p.unit}s are expired and must not be dispensed.</span><button className="btn sm danger" onClick={() => actions.writeOffExpired(fid, pid)}><LuArchive /> Write off</button></div></Notice></div>
      )}

      <div className="section-title">Details</div>
      <dl className="kv">
        <dt>Usual supplier</dt><dd>{sup?.name ?? '—'}</dd>
        <dt>Reference price</dt><dd>{fmtNaira(p.unitPrice)} / {p.unit}</dd>
        <dt>Last updated</dt><dd>{fmtDate(it.updatedAt)}</dd>
      </dl>

      <div className="section-title">Recent movements</div>
      {moves.map((m) => <MoveRow key={m.id} type={m.type} qty={m.qty} batch={m.batchNo} date={m.date} by={m.by} note={m.note} />)}
      {!moves.length && <div className="small muted">No movements recorded.</div>}
    </Drawer>
  );
}

const MOVE: Record<MovementType, { label: string; tone: 'teal' | 'blue' | 'amber' | 'red' | 'grey'; sign: string }> = {
  receive: { label: 'Received', tone: 'teal', sign: '+' }, issue: { label: 'Issued', tone: 'blue', sign: '−' }, adjust: { label: 'Adjusted', tone: 'amber', sign: '±' },
  'transfer-in': { label: 'Transfer in', tone: 'teal', sign: '+' }, 'transfer-out': { label: 'Transfer out', tone: 'blue', sign: '−' }, 'write-off': { label: 'Written off', tone: 'red', sign: '−' },
};
function MoveRow({ type, qty, batch, date, by, note }: { type: MovementType; qty: number; batch: string; date: string; by: string; note?: string }) {
  const m = MOVE[type];
  return (
    <div className="list-row">
      <Badge tone={m.tone}>{m.label}</Badge>
      <div className="meta"><b className="num">{m.sign}{fmtNum(qty)} · {batch}</b><span>{fmtDate(date)} · {by}{note ? ` · ${note}` : ''}</span></div>
    </div>
  );
}

/* ------------------------------ Tabs -------------------------------- */
function BatchesTab({ near, onAdjust, editable }: { near: number; onAdjust: (pid: string, b: Batch) => void; editable: boolean }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const today = todayISO();
  const all = (db.stock[fid] ?? []).flatMap((it) => it.batches.filter((b) => b.qty > 0).map((b) => ({ b, p: getProduct(db, it.productId) }))).sort((a, b) => a.b.expiry.localeCompare(b.b.expiry));
  return (
    <ScrollX className="table-wrap">
      <table className="t stack">
        <thead><tr><th>Batch</th><th>Product</th><th className="r">Qty</th><th>Expiry</th><th className="r">Days left</th><th>State</th><th className="hide-sm">Received</th>{editable && <th />}</tr></thead>
        <tbody>
          {all.map(({ b, p }) => {
            const d = daysBetween(today, b.expiry);
            return (
              <tr key={b.id}>
                <td className="strong">{b.batchNo}</td>
                <td><div className="pname">{p.name}</div><div className="psub">{p.strength}</div></td>
                <td className="r num">{fmtNum(b.qty)}</td>
                <td className="num">{fmtDate(b.expiry)}</td>
                <td className="r num" style={{ color: d <= 0 ? 'var(--red)' : d <= near ? 'var(--amber)' : undefined, fontWeight: 700 }}>{d}</td>
                <td>{d <= 0 ? <Badge tone="red">Expired · quarantine</Badge> : d <= near ? <Badge tone="amber">Near expiry</Badge> : <Badge tone="teal">Good</Badge>}</td>
                <td className="hide-sm small muted">{fmtDate(b.received)}</td>
                {editable && <td>{d > 0 && <button className="btn xs ghost" onClick={() => onAdjust(p.id, b)}><LuSlidersHorizontal /> Adjust</button>}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollX>
  );
}

function MovementsTab() {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const [type, setType] = useState<'all' | MovementType>('all');
  const [limit, setLimit] = useState(40);
  const list = db.movements.filter((m) => m.facilityId === fid && (type === 'all' || m.type === type));
  return (
    <div>
      <div className="row toolbar" style={{ marginBottom: 10 }}>
        <select className="select sm" style={{ width: 200 }} value={type} onChange={(e) => setType(e.target.value as never)} aria-label="Movement type">
          <option value="all">All movement types</option>{Object.entries(MOVE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <span className="small muted">{list.length} records</span>
      </div>
      <ScrollX className="table-wrap">
        <table className="t stack">
          <thead><tr><th>Date</th><th>Type</th><th>Product</th><th>Batch</th><th className="r">Qty</th><th className="hide-sm">By</th><th className="hide-sm">Note</th></tr></thead>
          <tbody>
            {list.slice(0, limit).map((m) => (
              <tr key={m.id}>
                <td className="num nowrap">{fmtDate(m.date)}</td>
                <td><Badge tone={MOVE[m.type].tone}>{MOVE[m.type].label}</Badge></td>
                <td className="semi">{getProduct(db, m.productId)?.name}</td>
                <td className="small">{m.batchNo}</td>
                <td className="r num strong">{MOVE[m.type].sign}{fmtNum(m.qty)}</td>
                <td className="hide-sm small">{m.by}</td>
                <td className="hide-sm small muted">{m.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>
      {list.length > limit && <div className="center mt-sm"><button className="btn sm" onClick={() => setLimit((l) => l + 40)}>Load more</button></div>}
      {!list.length && <Empty title="No movements of this type" />}
    </div>
  );
}

/* ------------------------------ Modals ------------------------------ */
function ProductSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { db, session } = useStore();
  const items = (db.stock[session!.facilityId] ?? []).map((s) => getProduct(db, s.productId)).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Select a product…</option>
      {items.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.strength}</option>)}
    </select>
  );
}

function ReceiveModal({ initial, onClose }: { initial?: string; onClose: () => void }) {
  const { db, session, actions } = useStore();
  const fid = session!.facilityId;
  const [pid, setPid] = useState(initial ?? '');
  const [qty, setQty] = useState('');
  const [batch, setBatch] = useState('');
  const [expiry, setExpiry] = useState(addDays(todayISO(), 540));
  const [sup, setSup] = useState('');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  useEffect(() => { if (pid) setSup(db.stock[fid].find((s) => s.productId === pid)?.supplierId ?? ''); }, [pid]); // eslint-disable-line
  const errs = {
    pid: !pid ? 'Select a product' : '',
    qty: !(Number(qty) > 0) ? 'Enter a quantity greater than 0' : !Number.isInteger(Number(qty)) ? 'Use whole units' : '',
    batch: !batch.trim() ? 'Batch number is required' : '',
    expiry: !expiry ? 'Expiry date is required' : expiry <= todayISO() ? 'Expired stock cannot be received into usable inventory' : '',
  };
  const ok = !Object.values(errs).some(Boolean);
  const save = () => { setTouched(true); if (!ok) return; actions.receiveStock(fid, pid, Number(qty), batch.trim(), expiry, sup || 's3', note || undefined); onClose(); };
  return (
    <Modal title="Record incoming stock" sub="Adds a batch to inventory and logs the movement." onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}><LuPackagePlus /> Receive stock</button></>}>
      <div className="form-grid">
        <Field label="Product" full error={touched ? errs.pid : ''}><ProductSelect value={pid} onChange={setPid} /></Field>
        <Field label="Quantity received" error={touched ? errs.qty : ''} hint={pid ? `in ${getProduct(db, pid).unit}s` : undefined}><input className={`input ${touched && errs.qty ? 'invalid' : ''}`} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ''))} /></Field>
        <Field label="Batch number" error={touched ? errs.batch : ''}><input className={`input ${touched && errs.batch ? 'invalid' : ''}`} value={batch} onChange={(e) => setBatch(e.target.value.toUpperCase())} placeholder="e.g. ORS-2611-A1" /></Field>
        <Field label="Expiry date" error={touched ? errs.expiry : ''}><input type="date" className={`input ${touched && errs.expiry ? 'invalid' : ''}`} value={expiry} onChange={(e) => setExpiry(e.target.value)} /></Field>
        <Field label="Supplier"><select className="select" value={sup} onChange={(e) => setSup(e.target.value)}>{db.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Reference / note" full><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. PO number, delivery note" /></Field>
      </div>
    </Modal>
  );
}

function IssueModal({ initial, onClose }: { initial?: string; onClose: () => void }) {
  const { db, session, actions } = useStore();
  const fid = session!.facilityId;
  const [pid, setPid] = useState(initial ?? '');
  const [qty, setQty] = useState('');
  const [dest, setDest] = useState('Outpatient pharmacy');
  const [touched, setTouched] = useState(false);
  const sv = pid ? stockView(db, fid, pid) : null;
  const n = Number(qty);
  const err = !pid ? 'Select a product' : !(n > 0) ? 'Enter a quantity greater than 0' : sv && n > sv.usable ? `Only ${fmtNum(sv.usable)} usable units available` : '';
  // FEFO preview
  const plan: { b: Batch; take: number }[] = [];
  if (sv && n > 0) { let left = n; for (const b of sv.fefo) { if (left <= 0) break; const t = Math.min(b.qty, left); plan.push({ b, take: t }); left -= t; } }
  const save = () => { setTouched(true); if (err) return; if (actions.issueStock(fid, pid, n, dest)) onClose(); };
  return (
    <Modal title="Record stock issued" sub="Stock is taken from the earliest-expiring batches first (FEFO)." onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}><LuPackageMinus /> Issue stock</button></>}>
      <div className="form-grid">
        <Field label="Product" full error={touched && !pid ? 'Select a product' : ''}><ProductSelect value={pid} onChange={setPid} /></Field>
        <Field label="Quantity" error={touched ? err : ''} hint={sv ? `${fmtNum(sv.usable)} usable` : undefined}><input className={`input ${touched && err ? 'invalid' : ''}`} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ''))} /></Field>
        <Field label="Issued to"><select className="select" value={dest} onChange={(e) => setDest(e.target.value)}>{['Outpatient pharmacy', 'Paediatrics ward', 'Maternity', 'Emergency unit', 'Medical ward', 'Surgical ward', 'Theatre'].map((d) => <option key={d}>{d}</option>)}</select></Field>
      </div>
      {plan.length > 0 && (
        <div className="mt">
          <div className="small strong" style={{ marginBottom: 6 }}>FEFO plan</div>
          {plan.map(({ b, take }) => <div key={b.id} className="row small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line-2)' }}><span className="strong" style={{ flex: 1 }}>{b.batchNo}</span><span className="muted">exp {fmtDate(b.expiry)}</span><span className="num strong" style={{ width: 70, textAlign: 'right' }}>−{fmtNum(take)}</span></div>)}
        </div>
      )}
      {sv && sv.expired > 0 && <div className="mt"><Notice tone="warn">{sv.expired} expired units are excluded and cannot be issued.</Notice></div>}
    </Modal>
  );
}

function AdjustModal({ pid, batch, onClose }: { pid: string; batch: Batch; onClose: () => void }) {
  const { session, actions } = useStore();
  const [qty, setQty] = useState(String(batch.qty));
  const [reason, setReason] = useState('Cycle count correction');
  const n = Number(qty);
  const err = qty === '' || !(n >= 0) ? 'Enter 0 or more' : n === batch.qty ? 'Quantity is unchanged' : '';
  return (
    <Modal title={`Adjust batch ${batch.batchNo}`} sub={`Currently ${fmtNum(batch.qty)} units. Adjustments are logged with a reason.`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!!err} onClick={() => { actions.adjustBatch(session!.facilityId, pid, batch.id, n, reason); onClose(); }}>Save adjustment</button></>}>
      <div className="form-grid">
        <Field label="Counted quantity" error={err && qty !== String(batch.qty) ? err : ''}><input className="input" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ''))} /></Field>
        <Field label="Reason"><select className="select" value={reason} onChange={(e) => setReason(e.target.value)}>{['Cycle count correction', 'Damaged', 'Cold-chain excursion', 'Data entry correction', 'Recalled by manufacturer'].map((r) => <option key={r}>{r}</option>)}</select></Field>
      </div>
    </Modal>
  );
}

function ProductForm({ init, onSubmit, submitLabel, onClose, isNew }: { init: Record<string, string | boolean>; onSubmit: (v: Record<string, string | boolean>) => void; submitLabel: string; onClose: () => void; isNew: boolean }) {
  const { db } = useStore();
  const [v, setV] = useState(init);
  const [touched, setTouched] = useState(false);
  const set = (k: string, val: string | boolean) => setV((x) => ({ ...x, [k]: val }));
  const errs: Record<string, string> = {
    name: !String(v.name).trim() ? 'Product name is required' : '',
    strength: !String(v.strength).trim() ? 'Strength or specification is required' : '',
    unit: !String(v.unit).trim() ? 'Unit is required' : '',
    minLevel: !(Number(v.minLevel) >= 0) || v.minLevel === '' ? 'Enter 0 or more' : '',
    unitPrice: !(Number(v.unitPrice) > 0) ? 'Enter a price' : '',
    ...(isNew && Number(v.qty) > 0 ? { batchNo: !String(v.batchNo).trim() ? 'Batch number required for opening stock' : '', expiry: !v.expiry || String(v.expiry) <= todayISO() ? 'Enter a future expiry date' : '' } : {}),
  };
  const ok = !Object.values(errs).some(Boolean);
  const E = (k: string) => (touched ? errs[k] : '');
  return (
    <Modal title={isNew ? 'Add medical product' : 'Edit product details'} onClose={onClose} wide footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => { setTouched(true); if (ok) onSubmit(v); }}>{submitLabel}</button></>}>
      <div className="form-grid">
        <Field label="Product name" error={E('name')}><input className={`input ${E('name') ? 'invalid' : ''}`} value={String(v.name)} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Ceftriaxone Injection" /></Field>
        <Field label="Category"><select className="select" value={String(v.category)} onChange={(e) => set('category', e.target.value)}>{['Antimalarials', 'Antibiotics', 'Analgesics', 'Rehydration', 'IV Fluids', 'Maternal Health', 'Chronic Care', 'Respiratory', 'Diagnostics', 'PPE & Consumables', 'Vaccines', 'Other'].map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Strength / specification" error={E('strength')}><input className={`input ${E('strength') ? 'invalid' : ''}`} value={String(v.strength)} onChange={(e) => set('strength', e.target.value)} placeholder="e.g. 1 g vial" /></Field>
        <Field label="Unit of measurement" error={E('unit')}><input className={`input ${E('unit') ? 'invalid' : ''}`} value={String(v.unit)} onChange={(e) => set('unit', e.target.value)} placeholder="e.g. vial, pack, box" /></Field>
        <Field label="Minimum stock level" error={E('minLevel')}><input className="input" inputMode="numeric" value={String(v.minLevel)} onChange={(e) => set('minLevel', e.target.value.replace(/[^\d]/g, ''))} /></Field>
        <Field label="Reference unit price (₦)" error={E('unitPrice')}><input className="input" inputMode="numeric" value={String(v.unitPrice)} onChange={(e) => set('unitPrice', e.target.value.replace(/[^\d]/g, ''))} /></Field>
        <Field label="Usual supplier"><select className="select" value={String(v.supplierId)} onChange={(e) => set('supplierId', e.target.value)}>{db.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <div className="field" style={{ justifyContent: 'flex-end' }}><label className="check"><input type="checkbox" checked={!!v.coldChain} onChange={(e) => set('coldChain', e.target.checked)} /> Requires cold chain (2–8 °C)</label></div>
        {isNew && <>
          <div className="full section-title" style={{ margin: '8px 0 0' }}>Opening stock (optional)</div>
          <Field label="Quantity"><input className="input" inputMode="numeric" value={String(v.qty)} onChange={(e) => set('qty', e.target.value.replace(/[^\d]/g, ''))} /></Field>
          <Field label="Batch number" error={E('batchNo')}><input className="input" value={String(v.batchNo)} onChange={(e) => set('batchNo', e.target.value.toUpperCase())} /></Field>
          <Field label="Expiry date" error={E('expiry')}><input type="date" className="input" value={String(v.expiry)} onChange={(e) => set('expiry', e.target.value)} /></Field>
        </>}
      </div>
    </Modal>
  );
}

function AddProductModal({ onClose }: { onClose: () => void }) {
  const { session, actions } = useStore();
  return <ProductForm isNew submitLabel="Add product" onClose={onClose}
    init={{ name: '', category: 'Antibiotics', strength: '', unit: '', minLevel: '0', unitPrice: '', supplierId: 's3', coldChain: false, qty: '', batchNo: '', expiry: addDays(todayISO(), 540) }}
    onSubmit={(v) => { actions.addProduct(session!.facilityId, { name: String(v.name).trim(), category: String(v.category), strength: String(v.strength).trim(), unit: String(v.unit).trim(), unitPrice: Number(v.unitPrice), coldChain: !!v.coldChain, minLevel: Number(v.minLevel), supplierId: String(v.supplierId), batchNo: String(v.batchNo), qty: Number(v.qty) || 0, expiry: String(v.expiry) }); onClose(); }} />;
}

function EditProductModal({ pid, onClose }: { pid: string; onClose: () => void }) {
  const { db, session, actions } = useStore();
  const p = getProduct(db, pid);
  const it = db.stock[session!.facilityId].find((s) => s.productId === pid)!;
  return <ProductForm isNew={false} submitLabel="Save changes" onClose={onClose}
    init={{ name: p.name, category: p.category, strength: p.strength, unit: p.unit, minLevel: String(it.minLevel), unitPrice: String(p.unitPrice), supplierId: it.supplierId, coldChain: p.coldChain }}
    onSubmit={(v) => { actions.updateProduct(session!.facilityId, pid, { name: String(v.name).trim(), category: String(v.category), strength: String(v.strength).trim(), unit: String(v.unit).trim(), unitPrice: Number(v.unitPrice), coldChain: !!v.coldChain, minLevel: Number(v.minLevel), supplierId: String(v.supplierId) }); onClose(); }} />;
}

function DeleteModal({ pid, onClose, onDone }: { pid: string; onClose: () => void; onDone: () => void }) {
  const { db, session, actions } = useStore();
  const p = getProduct(db, pid);
  const sv = stockView(db, session!.facilityId, pid);
  const [confirm, setConfirm] = useState('');
  return (
    <Modal title={`Delete ${p.name}?`} sub="Removes the product from this facility’s inventory. Movement history is kept for audit." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn danger" disabled={confirm.trim().toLowerCase() !== 'delete'} onClick={() => { actions.deleteProduct(session!.facilityId, pid); onClose(); onDone(); }}><LuTrash2 /> Delete product</button></>}>
      {sv.total > 0 && <Notice tone="warn">{fmtNum(sv.total)} units are still recorded in stock. Deleting also withdraws any network listings for this product.</Notice>}
      <Field label="Type DELETE to confirm"><input className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoFocus /></Field>
    </Modal>
  );
}
