import { useMemo, useState } from 'react';
import { LuSiren, LuPhone, LuClock, LuMapPin, LuBadgeCheck, LuHourglass, LuSend, LuCircleCheck, LuPackage } from 'react-icons/lu';
import { useStore, can } from '../store';
import { allRecommendations, facility as getFacility, findMatches, product as getProduct } from '../lib/engine';
import { fmtDate, fmtNum, haversineKm } from '../lib/util';
import { navigate } from '../router';
import { Badge, Card, Field, Modal, Notice, ShowMore } from './ui';
import type { Facility } from '../types';

/** Opening status from demo pharmacy hours. */
export function openStatus(f: Facility, now = new Date()): { open: boolean; label: string } {
  if (f.open24h) return { open: true, label: 'Open 24/7' };
  const h = now.getHours() + now.getMinutes() / 60;
  const [a, b] = f.hours;
  const hh = (x: number) => `${String(Math.floor(x)).padStart(2, '0')}:00`;
  return h >= a && h < b ? { open: true, label: `Open until ${hh(b)}` } : { open: false, label: `Closed · opens ${hh(a)}` };
}

/** Rough drive time: straight-line km × 1.4 road factor at ~22 km/h average Lagos traffic. */
export const etaMins = (km: number) => Math.max(5, Math.round(((km * 1.4) / 22) * 60));

function telHref(n: string) {
  return `tel:${n.replace(/[^\d+]/g, '')}`;
}

/* ---------------------------- SOS card ------------------------------ */
export function SOSCard({ onOpen }: { onOpen: (productId?: string) => void }) {
  const { db, session } = useStore();
  const critical = useMemo(() => allRecommendations(db, session!.facilityId).filter((r) => r.risk === 'critical'), [db, session]);
  const allowed = can(session!.role, 'network.request');
  return (
    <div className="sos-card">
      <div className="row-top" style={{ gap: 16 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row" style={{ gap: 8 }}><span className="sos-tag">Emergency</span></div>
          <h3 style={{ fontSize: 19, fontWeight: 800, marginTop: 10, color: '#fff' }}>No quick response?</h3>
          <p className="small" style={{ color: '#FECACA', marginTop: 4, maxWidth: 360 }}>Send an SOS: a critical request goes to the nearest verified facilities that list the product, and you get their direct lines to call.</p>
        </div>
        <button className="sos-btn" onClick={() => onOpen()} disabled={!allowed} aria-label="Send SOS emergency request">
          <span className="sos-ring" aria-hidden /><LuSiren size={22} /><b>SOS</b>
        </button>
      </div>
      {critical.length > 0 && (
        <div className="sos-crit">
          <div className="xs" style={{ color: '#FECACA', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em' }}>Critical now at your facility</div>
          {critical.slice(0, 3).map((r) => (
            <button key={r.productId} className="sos-crit-row" onClick={() => onOpen(r.productId)}>
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.product.name}</span>
              <span className="num">{Math.floor(r.daysWithArrivals)} d left · lead {r.leadDays} d</span>
            </button>
          ))}
        </div>
      )}
      <div className="sos-foot">
        Life-threatening patient emergency? Call Lagos State emergency lines <a href="tel:112">112</a> or <a href="tel:767">767</a> (toll-free).
      </div>
      {!allowed && <div className="xs" style={{ color: '#FECACA', marginTop: 6 }}>Your role can’t send network requests.</div>}
    </div>
  );
}

/* ---------------------- Active resource centres --------------------- */
export function ActiveCentres({ productId }: { productId?: string }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const me = getFacility(db, fid);
  const rows = useMemo(() => db.facilities
    .filter((f) => f.id !== fid && f.participating)
    .map((f) => {
      const km = haversineKm(me.lat, me.lon, f.lat, f.lon);
      const listings = db.listings.filter((l) => l.facilityId === f.id && l.status === 'Available' && l.qty > 0);
      const hasProduct = productId ? listings.some((l) => l.productId === productId) : false;
      const st = openStatus(f);
      const available = st.open && f.verified === 'Verified';
      return { f, km, listings, hasProduct, st, available };
    })
    .sort((a, b) => Number(b.available) - Number(a.available) || a.km - b.km), [db, fid, me, productId]);
  const p = productId ? getProduct(db, productId) : null;
  return (
    <Card title="Active resource centres" sub={`Ranked by proximity to ${me.short} · available for a request or call now`} className="centres-card">
      <ShowMore items={rows} initial={4} label="centres" render={(r, i) => (
        <div key={r.f.id} className={`centre-row ${r.available ? '' : 'off'}`}>
          <span className="centre-rank">{i + 1}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="row wrap" style={{ gap: 6 }}>
              <b className="small">{r.f.name}</b>
              {r.f.verified === 'Verified' ? <Badge tone="teal" icon={<LuBadgeCheck />}>Verified</Badge> : <Badge tone="amber" icon={<LuHourglass />}>Pending</Badge>}
              <Badge tone={r.st.open ? 'blue' : 'grey'}>{r.st.label}</Badge>
            </div>
            <div className="centre-meta">
              <span><LuMapPin size={12} /> {r.km.toFixed(1)} km · ≈{etaMins(r.km)} min</span>
              <span><LuClock size={12} /> replies in ~{r.f.avgResponseMins} min</span>
              <span><LuPackage size={12} /> {r.listings.length} listing{r.listings.length === 1 ? '' : 's'}{p ? (r.hasProduct ? ` · has ${p.name.split(' ')[0]}` : '') : ''}</span>
            </div>
            <div className="xs muted" style={{ marginTop: 2 }}>Pharmacy line: <span className="num semi" style={{ color: 'var(--ink-2)' }}>{r.f.emergencyLine}</span></div>
          </div>
          <div className="centre-actions">
            <a className="btn xs" href={telHref(r.f.emergencyLine)} aria-label={`Call ${r.f.name}`}><LuPhone /> Call</a>
            <button className="btn xs primary" disabled={!r.available || !r.listings.length} onClick={() => navigate('network', { tab: 'find', product: (r.hasProduct && productId) || r.listings[0]?.productId || '' })}><LuSend /> Request</button>
          </div>
        </div>
      )} />
      <div className="xs muted mt-sm">Hours, response times and phone lines are demonstration values. Drive time is a straight-line estimate.</div>
    </Card>
  );
}

/* ----------------------------- SOS modal ---------------------------- */
export function SOSModal({ initialProduct, initialQty, onClose }: { initialProduct?: string; initialQty?: string; onClose: () => void }) {
  const { db, session, actions } = useStore();
  const fid = session!.facilityId;
  const me = getFacility(db, fid);
  const recs = useMemo(() => allRecommendations(db, fid), [db, fid]);
  const urgent = recs.find((r) => r.risk === 'critical') ?? recs[0];
  const [pid, setPid] = useState(initialProduct || urgent?.productId || db.products[0].id);
  const rec = recs.find((r) => r.productId === pid);
  const [qty, setQty] = useState(initialQty || String(rec ? Math.max(Math.ceil(rec.dailyRate * 14), 1) : ''));
  const [radius, setRadius] = useState(20);
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [sent, setSent] = useState<string[] | null>(null);
  const need = Number(qty) || 0;
  const all = findMatches(db, fid, pid, need || 1);
  // One row per nearby facility: its best eligible listing (if any), otherwise call-only.
  const rows = db.facilities
    .filter((f) => f.id !== fid && f.participating)
    .map((f) => {
      const km = haversineKm(me.lat, me.lon, f.lat, f.lon);
      const mine = all.filter((m) => m.facility.id === f.id);
      const best = mine.filter((m) => m.eligible).sort((x, y) => y.listing.qty - x.listing.qty)[0];
      const reason = best ? '' : mine[0] ? mine[0].reasons.join('; ') : 'No stock of this product listed';
      return { f, km, best, reason, st: openStatus(f) };
    })
    .filter((r) => r.km <= radius)
    .sort((x, y) => Number(!!y.best) - Number(!!x.best) || x.km - y.km);
  const eligibleIds = rows.filter((r) => r.best).map((r) => r.best!.listing.id);
  const [picked, setPicked] = useState<string[] | null>(null);
  const chosen = (picked ?? eligibleIds.slice(0, 3)).filter((id) => eligibleIds.includes(id));
  const p = getProduct(db, pid);
  const err = !(need > 0) ? 'Enter the quantity needed' : !reason.trim() ? 'Describe the emergency' : !chosen.length ? 'Select at least one facility with stock' : '';
  const send = () => {
    setTouched(true);
    if (err) return;
    setSent(actions.sendSOS(fid, pid, need, reason.trim(), chosen));
  };
  const toCall = sent ? rows.filter((r) => r.best && chosen.includes(r.best.listing.id)).map((r) => r.f) : [];
  const toggle = (id: string, on: boolean) => setPicked(on ? [...chosen, id] : chosen.filter((x) => x !== id));

  if (sent) {
    return (
      <Modal title="SOS sent" sub={`${sent.length} critical request${sent.length === 1 ? '' : 's'} for ${fmtNum(need)} × ${p.name}`} onClose={onClose}
        footer={<><button className="btn" onClick={onClose}>Close</button><button className="btn primary" onClick={() => { onClose(); navigate('network', { tab: 'requests' }); }}>Track requests</button></>}>
        <Notice tone="good" icon={<LuCircleCheck size={16} />}>Requests {sent.join(', ')} are pre-approved on your side and marked <b>SOS</b>. Call the facilities now to speed up their approval.</Notice>
        <div className="section-title">Call now</div>
        {toCall.map((f) => (
          <div key={f.id} className="sos-row">
            <span className="act-ico" style={{ background: 'var(--red-bg)', color: 'var(--red)' }}><LuPhone /></span>
            <div className="meta"><b>{f.name}</b><span className="num">{f.emergencyLine} · {haversineKm(me.lat, me.lon, f.lat, f.lon).toFixed(1)} km</span></div>
            <a className="btn sm danger" href={telHref(f.emergencyLine)}><LuPhone /> Call</a>
          </div>
        ))}
        <div className="xs muted mt-sm">Phone lines are demonstration numbers. Transfers still need supplier approval and pharmacist verification.</div>
      </Modal>
    );
  }

  return (
    <Modal title="SOS emergency request" sub="Sends critical requests to several nearby facilities at once." onClose={onClose} wide
      footer={<><span className="small muted sos-count">{chosen.length} selected</span><button className="btn" onClick={onClose}>Cancel</button><button className="btn danger-solid" onClick={send} disabled={!chosen.length}><LuSiren /> Send SOS to {chosen.length} facilit{chosen.length === 1 ? 'y' : 'ies'}</button></>}>
      <div className="form-grid">
        <Field label="Product needed"><select className="select" value={pid} onChange={(e) => { setPid(e.target.value); setPicked(null); }}>{db.products.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.strength}</option>)}</select></Field>
        <Field label={`Quantity (${p.unit}s)`} hint={rec ? `You have ${fmtNum(rec.stock.usable)} usable (~${Math.floor(rec.daysWithArrivals)} days)` : undefined} error={touched && !(need > 0) ? 'Enter the quantity needed' : ''}>
          <input className="input" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ''))} />
        </Field>
        <Field label="Search radius"><select className="select" value={radius} onChange={(e) => { setRadius(Number(e.target.value)); setPicked(null); }}><option value={10}>Within 10 km</option><option value={20}>Within 20 km</option><option value={45}>Within 45 km</option></select></Field>
        <Field label="Emergency details" error={touched && !reason.trim() ? 'Describe the emergency' : ''}>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Stock exhausted; 12 children on IV rehydration" />
        </Field>
      </div>
      <div className="sos-list-head">
        <div>
          <div className="section-title" style={{ margin: 0 }}>Nearby facilities within {radius} km</div>
          <div className="xs muted">Tick facilities to include in the SOS, or call any of them right now.</div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn xs" onClick={() => setPicked(eligibleIds)} disabled={!eligibleIds.length}>Select all with stock</button>
          <button className="btn xs ghost" onClick={() => setPicked([])} disabled={!chosen.length}>Clear</button>
        </div>
      </div>
      {rows.map((r) => {
        const id = r.best?.listing.id;
        const on = !!id && chosen.includes(id);
        return (
          <div key={r.f.id} className={`sos-row ${on ? 'on' : ''} ${r.best ? '' : 'nostock'}`}>
            <label className="sos-pick" title={r.best ? 'Include in SOS' : r.reason}>
              <input type="checkbox" disabled={!r.best} checked={on} onChange={(e) => id && toggle(id, e.target.checked)} aria-label={`Include ${r.f.name} in SOS`} />
            </label>
            <div className="meta">
              <b>{r.f.name}</b>
              <span>{r.km.toFixed(1)} km · ≈{etaMins(r.km)} min · {r.st.label}</span>
              <span className={r.best ? 'ok' : 'no'}>{r.best ? `${fmtNum(r.best.listing.qty)} ${p.unit}s available · exp ${fmtDate(r.best.listing.expiry, false)}` : r.reason}</span>
            </div>
            <a className="btn sm sos-call" href={telHref(r.f.emergencyLine)} aria-label={`Call ${r.f.name} on ${r.f.emergencyLine}`}><LuPhone /> <span className="num">{r.f.emergencyLine}</span></a>
          </div>
        );
      })}
      {!rows.length && <Notice tone="warn">No participating facilities within {radius} km. Widen the radius.</Notice>}
      {rows.length > 0 && !eligibleIds.length && <div className="mt-sm"><Notice tone="warn">None of these facilities lists eligible stock of {p.name}. Call them directly, or widen the radius.</Notice></div>}
      {touched && err && <div className="mt-sm"><Notice tone="danger">{err}</Notice></div>}
    </Modal>
  );
}
