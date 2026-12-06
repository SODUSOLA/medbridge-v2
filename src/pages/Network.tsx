import { useEffect, useMemo, useState } from 'react';
import {
  LuSearch, LuSend, LuCheck, LuX, LuTruck, LuPackageCheck, LuShieldCheck, LuSnowflake, LuMapPin, LuPlus, LuRefreshCw, LuArchive,
  LuPhone, LuMail, LuBadgeCheck, LuHourglass, LuFlaskConical, LuRoute, LuInfo, LuSiren,
} from 'react-icons/lu';
import { useStore, can } from '../store';
import { allRecommendations, facility as getFacility, findMatches, listingEligibility, product as getProduct, recommend, stockView, type Match } from '../lib/engine';
import { daysBetween, fmtDate, fmtDateTime, fmtNum, haversineKm, sum, todayISO } from '../lib/util';
import { navigate } from '../router';
import { Badge, Card, Empty, Field, Modal, Notice, ProgressBar, Tabs, ScrollX } from '../components/ui';
import { LagosMap, type MapPin } from '../components/maps';
import { ActiveCentres, SOSCard, SOSModal } from '../components/Emergency';
import type { TransferRequest, TransferStatus } from '../types';

type Tab = 'find' | 'requests' | 'listings' | 'directory';

export function Network({ params }: { params: Record<string, string> }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const [tab, setTab] = useState<Tab>((params.tab as Tab) ?? 'find');
  useEffect(() => { if (params.tab) setTab(params.tab as Tab); }, [params.tab]);
  const open = db.transfers.filter((t) => (t.requestingFacilityId === fid || t.supplyingFacilityId === fid) && !['Completed', 'Declined', 'Cancelled'].includes(t.status));
  const myListings = db.listings.filter((l) => l.facilityId === fid && l.status !== 'Withdrawn');
  const [sos, setSos] = useState<{ product?: string; qty?: string } | null>(null);
  useEffect(() => { if (params.sos) setSos({ product: params.sos, qty: params.qty }); }, [params.sos, params.qty]);
  const urgentProduct = useMemo(() => allRecommendations(db, fid).find((r) => r.risk === 'critical')?.productId, [db, fid]);
  return (
    <div>
      <div className="grid net-top">
        <SOSCard onOpen={(product) => setSos({ product })} />
        <ActiveCentres productId={params.product || urgentProduct} />
      </div>
      <div className="mt" />
      <Notice tone="info" icon={<LuShieldCheck size={16} />}>
        <span className="hide-sm">MedBridge is a coordination and discovery network, <b>not a marketplace</b>. Every transfer needs authorised approval at both facilities and pharmacist verification, and must follow applicable Nigerian regulatory, pharmaceutical, storage and facility requirements. Expired, recalled or short-dated products cannot be listed.</span>
        <span className="mobile-inline"><b>Not a marketplace.</b> Transfers need approval at both facilities and pharmacist verification; expired, recalled or short-dated stock can’t be listed.</span>
      </Notice>
      <Card className="mt">
        <Tabs value={tab} onChange={(t) => { setTab(t); navigate('network', { tab: t }); }} tabs={[
          { value: 'find', label: 'Find resources' },
          { value: 'requests', label: 'Requests & transfers', count: open.length },
          { value: 'listings', label: 'My surplus listings', count: myListings.length },
          { value: 'directory', label: 'Facility directory', count: db.facilities.length },
        ]} />
        {tab === 'find' && <FindTab initialProduct={params.product} initialQty={params.qty} />}
        {tab === 'requests' && <RequestsTab focus={params.transfer} />}
        {tab === 'listings' && <ListingsTab initialProduct={params.product} />}
        {tab === 'directory' && <DirectoryTab focus={params.facility} />}
      </Card>
      {sos && <SOSModal initialProduct={sos.product} initialQty={sos.qty} onClose={() => { setSos(null); if (params.sos) navigate('network', { tab: 'requests' }); }} />}
    </div>
  );
}

/* ------------------------------ Find -------------------------------- */
function FindTab({ initialProduct, initialQty }: { initialProduct?: string; initialQty?: string }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const me = getFacility(db, fid);
  const [pid, setPid] = useState(initialProduct ?? 'ors');
  const [qty, setQty] = useState(initialQty ?? '');
  const [urgency, setUrgency] = useState<TransferRequest['urgency']>('Urgent');
  const [sel, setSel] = useState<string | null>(null);
  const [requesting, setRequesting] = useState<Match | null>(null);
  const [searching, setSearching] = useState(false);
  const rec = useMemo(() => (db.stock[fid]?.some((s) => s.productId === pid) ? recommend(db, fid, pid) : null), [db, fid, pid]);
  useEffect(() => {
    if (!initialQty && rec) setQty(String(Math.max(rec.suggestedQty, Math.ceil(rec.dailyRate * 14)) || ''));
  }, [pid]); // eslint-disable-line
  useEffect(() => { setSearching(true); const t = setTimeout(() => setSearching(false), 350); return () => clearTimeout(t); }, [pid, qty]);
  const need = Number(qty) || 0;
  const matches = useMemo(() => findMatches(db, fid, pid, need || 1), [db, fid, pid, need]);
  const eligible = matches.filter((m) => m.eligible);
  const chosen = matches.find((m) => m.listing.id === sel) ?? eligible[0];
  const pins: MapPin[] = db.facilities.filter((f) => f.participating).map((f) => {
    const m = matches.find((x) => x.facility.id === f.id);
    return { facility: f, tone: f.id === fid ? 'me' : m ? (m.eligible ? 'surplus' : f.verified !== 'Verified' ? 'pending' : 'other') : f.verified !== 'Verified' ? 'pending' : 'other', selected: chosen?.facility.id === f.id, label: m ? `${f.short} · ${fmtNum(m.listing.qty)}` : undefined };
  });
  const p = getProduct(db, pid);

  return (
    <div>
      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr) auto', gap: 12, alignItems: 'end' }} data-find-form>
        <Field label="Product needed">
          <select className="select" value={pid} onChange={(e) => { setPid(e.target.value); setSel(null); }}>
            {db.products.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.strength}</option>)}
          </select>
        </Field>
        <Field label={`Quantity (${p.unit}s)`}><input className="input" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ''))} placeholder="e.g. 500" /></Field>
        <Field label="Urgency"><select className="select" value={urgency} onChange={(e) => setUrgency(e.target.value as never)}><option>Routine</option><option>Urgent</option><option>Critical</option></select></Field>
        <div className="row" style={{ height: 42 }}><span className="badge b-grey"><LuSearch size={12} /> {searching ? 'Searching…' : `${eligible.length} eligible`}</span></div>
      </div>
      <style>{`@media (max-width: 760px){ [data-find-form]{ grid-template-columns: 1fr !important; } }`}</style>
      {rec && (rec.risk === 'critical' || rec.risk === 'high') && (
        <div className="mt-sm"><Notice tone="warn">Your usable stock of {p.name} is {fmtNum(rec.stock.usable)} {p.unit}s (about {Math.floor(rec.daysWithArrivals)} days). The fastest supplier needs {rec.leadDays} days. Suggested bridge quantity: two weeks of forecast use ≈ {fmtNum(Math.ceil(rec.dailyRate * 14))}.</Notice></div>
      )}

      <div className="grid g-main mt">
        <div>
          {searching ? (
            <div className="col">{[0, 1, 2].map((i) => <div key={i} className="skel" style={{ height: 96 }} />)}</div>
          ) : !matches.length ? (
            <Empty title="No listings for this product" icon={<LuSearch size={22} />}>No participating facility has listed {p.name} as available surplus. Try another product, or check back later.</Empty>
          ) : (
            matches.map((m) => (
              <div key={m.listing.id} className="alert-item match-card" style={{ cursor: m.eligible ? 'pointer' : 'default', borderColor: chosen?.listing.id === m.listing.id ? 'var(--teal-500)' : undefined, boxShadow: chosen?.listing.id === m.listing.id ? '0 0 0 3px rgba(20,184,166,.12)' : undefined, opacity: m.eligible ? 1 : 0.75, marginBottom: 10 }}
                onClick={() => m.eligible && setSel(m.listing.id)}>
                <div style={{ width: 56, flex: 'none', textAlign: 'center' }}>
                  <div style={{ fontSize: 22, fontWeight: 800, color: m.eligible ? 'var(--teal)' : 'var(--muted)' }} className="num">{m.eligible ? m.score : '—'}</div>
                  <div className="xs muted">score</div>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <h4>{m.facility.name}</h4>
                    {m.facility.verified === 'Verified' ? <Badge tone="teal" icon={<LuBadgeCheck />}>Verified</Badge> : <Badge tone="amber" icon={<LuHourglass />}>Pending verification</Badge>}
                    {p.coldChain && <Badge tone="blue" icon={<LuSnowflake />}>Cold chain</Badge>}
                  </div>
                  <div className="why row wrap" style={{ gap: 12 }}>
                    <span><b className="num">{fmtNum(m.listing.qty)}</b> available</span>
                    <span className="row" style={{ gap: 4 }}><LuMapPin size={13} /> {m.distanceKm.toFixed(1)} km · {m.facility.lga}</span>
                    <span>Batch {m.listing.batchNo} · exp {fmtDate(m.listing.expiry)} ({m.daysToExpiry} d)</span>
                    <span className="muted">confirmed {fmtDate(m.listing.confirmedAt, false)}</span>
                  </div>
                  {m.eligible ? (
                    <div className="row wrap" style={{ gap: 10, marginTop: 8 }}>
                      {m.parts.map((pt) => <span key={pt.label} className="xs muted" style={{ minWidth: 110 }}>{pt.label} <b className="num" style={{ color: 'var(--ink)' }}>{pt.value}/{pt.max}</b><ProgressBar value={pt.value / pt.max} /></span>)}
                    </div>
                  ) : (
                    <div className="act" style={{ color: 'var(--red)' }}><LuX size={14} /> Not eligible: {m.reasons.join('; ')}</div>
                  )}
                  {m.listing.qty < need && m.eligible && <div className="xs" style={{ color: 'var(--amber)', fontWeight: 600, marginTop: 6 }}>Covers {Math.round((m.listing.qty / need) * 100)}% of the quantity needed.</div>}
                </div>
                {m.eligible && can(session!.role, 'network.request') && (
                  <button className="btn sm primary" style={{ alignSelf: 'center' }} onClick={(e) => { e.stopPropagation(); setRequesting(m); }}><LuSend /> Request</button>
                )}
              </div>
            ))
          )}
        </div>
        <div>
          <LagosMap pins={pins} height={360} from={me} to={chosen?.eligible ? chosen.facility : undefined} onSelect={(f) => { const m = matches.find((x) => x.facility.id === f.id && x.eligible); if (m) setSel(m.listing.id); }} />
          {chosen?.eligible && (
            <div className="stat mt-sm" style={{ padding: 14 }}>
              <div className="row"><LuRoute size={16} /><b className="small">{me.short} → {chosen.facility.short}</b></div>
              <div className="small muted" style={{ marginTop: 4 }}>{chosen.distanceKm.toFixed(1)} km straight-line. Arrange transport that meets the storage requirements{p.coldChain ? ' (validated cold box, 2–8 °C)' : ''}.</div>
            </div>
          )}
          <div className="xs muted mt-sm"><LuInfo size={12} style={{ verticalAlign: -2 }} /> Ranking: product match 30, quantity coverage 25, distance 20, expiry suitability 15, recently confirmed 10.</div>
        </div>
      </div>
      {requesting && <RequestModal match={requesting} need={need} urgency={urgency} onClose={() => setRequesting(null)} />}
    </div>
  );
}

function RequestModal({ match, need, urgency: u0, onClose }: { match: Match; need: number; urgency: TransferRequest['urgency']; onClose: () => void }) {
  const { db, session, actions } = useStore();
  const p = getProduct(db, match.listing.productId);
  const [qty, setQty] = useState(String(Math.min(match.listing.qty, need || match.listing.qty)));
  const [urgency, setUrgency] = useState(u0);
  const [note, setNote] = useState('');
  const [ack, setAck] = useState(false);
  const [touched, setTouched] = useState(false);
  const n = Number(qty);
  const err = !(n > 0) ? 'Enter a quantity' : n > match.listing.qty ? `Only ${fmtNum(match.listing.qty)} available` : '';
  const submit = () => {
    setTouched(true);
    if (err || !ack || !note.trim()) return;
    actions.submitRequest(session!.facilityId, match.listing.id, n, urgency, note.trim());
    onClose();
    navigate('network', { tab: 'requests' });
  };
  return (
    <Modal title={`Request ${p.name}`} sub={`From ${match.facility.name} · ${match.distanceKm.toFixed(1)} km`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={submit}><LuSend /> Submit request</button></>}>
      <div className="form-grid">
        <Field label={`Quantity (${p.unit}s)`} error={touched ? err : ''} hint={`${fmtNum(match.listing.qty)} listed`}><input className="input" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ''))} /></Field>
        <Field label="Urgency"><select className="select" value={urgency} onChange={(e) => setUrgency(e.target.value as never)}><option>Routine</option><option>Urgent</option><option>Critical</option></select></Field>
        <Field label="Clinical / operational justification" full error={touched && !note.trim() ? 'Add a short justification for the supplying facility' : ''}>
          <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Rising paediatric diarrhoea admissions; usable stock covers ~6 days; supplier delivery in 10 days." />
        </Field>
      </div>
      <dl className="kv mt">
        <dt>Batch</dt><dd>{match.listing.batchNo}</dd>
        <dt>Expiry</dt><dd>{fmtDate(match.listing.expiry)} ({match.daysToExpiry} days)</dd>
        {p.coldChain && <><dt>Storage</dt><dd>2–8 °C cold chain</dd></>}
      </dl>
      <label className="check mt"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
        <span>I confirm this request is for patient care at my facility, will be approved by an authorised person, and will follow applicable regulatory, pharmaceutical and storage requirements.</span>
      </label>
      {touched && !ack && <div className="err small" style={{ color: 'var(--red)', marginTop: 4, fontWeight: 600 }}>Please confirm to continue.</div>}
    </Modal>
  );
}

/* ---------------------------- Requests ------------------------------ */
const FLOW: TransferStatus[] = ['Submitted', 'Receiver approved', 'Supplier approved', 'Verified', 'In transit', 'Completed'];
const STEP_LABEL: Record<string, string> = {
  Submitted: 'Request submitted', 'Receiver approved': 'Receiving facility approved', 'Supplier approved': 'Supplying facility approved',
  Verified: 'Pharmacist verification', 'In transit': 'In transit', Completed: 'Received & recorded',
};
/** Which side acts to move from a status to the next. */
const NEXT: Partial<Record<TransferStatus, { to: TransferStatus; side: 'requester' | 'supplier'; verb: string }>> = {
  Submitted: { to: 'Receiver approved', side: 'requester', verb: 'Approve request' },
  'Receiver approved': { to: 'Supplier approved', side: 'supplier', verb: 'Approve supply' },
  'Supplier approved': { to: 'Verified', side: 'requester', verb: 'Verify product & batch' },
  Verified: { to: 'In transit', side: 'supplier', verb: 'Dispatch' },
  'In transit': { to: 'Completed', side: 'requester', verb: 'Confirm receipt' },
};

function RequestsTab({ focus }: { focus?: string }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const [view, setView] = useState<'open' | 'closed'>('open');
  const mine = db.transfers.filter((t) => t.requestingFacilityId === fid || t.supplyingFacilityId === fid);
  const list = mine.filter((t) => (view === 'open' ? !['Completed', 'Declined', 'Cancelled'].includes(t.status) : ['Completed', 'Declined', 'Cancelled'].includes(t.status)));
  const incoming = list.filter((t) => t.supplyingFacilityId === fid);
  const outgoing = list.filter((t) => t.requestingFacilityId === fid);
  return (
    <div>
      <div className="row toolbar" style={{ marginBottom: 14 }}>
        <select className="select sm" style={{ width: 180 }} value={view} onChange={(e) => setView(e.target.value as never)} aria-label="Show"><option value="open">Open requests</option><option value="closed">Completed & closed</option></select>
        <span className="small muted">{list.length} shown</span>
      </div>
      <div className="section-title" style={{ marginTop: 0 }}>Incoming · other facilities requesting from you ({incoming.length})</div>
      {incoming.map((t) => <TransferCard key={t.id} t={t} highlight={focus === t.id} />)}
      {!incoming.length && <div className="small muted" style={{ marginBottom: 12 }}>None.</div>}
      <div className="section-title">Outgoing · your requests ({outgoing.length})</div>
      {outgoing.map((t) => <TransferCard key={t.id} t={t} highlight={focus === t.id} />)}
      {!outgoing.length && <Empty title={view === 'open' ? 'No open requests' : 'No closed requests yet'}>{view === 'open' ? <>Use <b>Find resources</b> to request eligible surplus from a nearby facility.</> : 'Completed transfers will appear here with their full audit trail.'}</Empty>}
    </div>
  );
}

function TransferCard({ t, highlight }: { t: TransferRequest; highlight?: boolean }) {
  const { db, session, actions } = useStore();
  const fid = session!.facilityId;
  const p = getProduct(db, t.productId);
  const req = getFacility(db, t.requestingFacilityId);
  const sup = getFacility(db, t.supplyingFacilityId);
  const iAmSupplier = t.supplyingFacilityId === fid;
  const next = NEXT[t.status];
  const myTurn = next && ((next.side === 'supplier') === iAmSupplier);
  const perm = next ? (next.side === 'supplier' ? can(session!.role, 'network.approveSupply') : next.to === 'Receiver approved' || next.to === 'Verified' ? can(session!.role, 'network.verify') : can(session!.role, 'network.request')) : false;
  const otherName = iAmSupplier ? req.short : sup.short;
  const [verify, setVerify] = useState(false);
  const idx = FLOW.indexOf(t.status);
  const closed = ['Completed', 'Declined', 'Cancelled'].includes(t.status);
  const actor = (side: 'me' | 'other') => (side === 'me' ? `${session!.name} (${getFacility(db, fid).short})` : `${otherName} staff (simulated)`);

  const advance = (side: 'me' | 'other') => {
    if (!next) return;
    if (next.to === 'Verified' && side === 'me') { setVerify(true); return; }
    actions.advanceTransfer(t.id, next.to, actor(side));
  };
  const supStock = iAmSupplier ? stockView(db, fid, t.productId).usable : null;

  return (
    <div className="card" style={{ padding: 18, marginBottom: 12, borderColor: highlight ? 'var(--teal-500)' : undefined, boxShadow: highlight ? '0 0 0 3px rgba(20,184,166,.12)' : undefined }}>
      <div className="row-top wrap" style={{ gap: 12 }}>
        <span className="act-ico" style={{ width: 42, height: 42, background: iAmSupplier ? 'var(--blue-bg)' : 'var(--teal-bg)', color: iAmSupplier ? 'var(--blue)' : 'var(--teal)' }}>{iAmSupplier ? <LuSend style={{ transform: 'scaleX(-1)' }} /> : <LuSend />}</span>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div className="row wrap" style={{ gap: 6 }}>
            <b>{fmtNum(t.qty)} × {p.name}</b>
            <Badge tone={t.urgency === 'Critical' ? 'red' : t.urgency === 'Urgent' ? 'amber' : 'grey'}>{t.urgency}</Badge>
            <Badge tone={t.status === 'Completed' ? 'teal' : t.status === 'Declined' || t.status === 'Cancelled' ? 'red' : 'blue'}>{t.status}</Badge>
            {p.coldChain && <Badge tone="blue" icon={<LuSnowflake />}>2–8 °C</Badge>}
            {t.sos && <span className="sos-tag sm">SOS</span>}
          </div>
          <div className="small muted" style={{ marginTop: 3 }}>{t.ref} · {sup.short} → {req.short} · {haversineKm(sup.lat, sup.lon, req.lat, req.lon).toFixed(1)} km · batch {t.batchNo} · exp {t.expiry ? fmtDate(t.expiry) : '—'}</div>
          {t.note && <div className="small" style={{ marginTop: 6, color: 'var(--ink-2)' }}>“{t.note}”</div>}
        </div>
      </div>
      {!['Declined', 'Cancelled'].includes(t.status) && (
        <div className="steps" style={{ margin: '18px 0 6px' }}>
          {FLOW.map((s, i) => <div key={s} className={`step ${i < idx || t.status === 'Completed' ? 'done' : i === idx ? 'cur' : ''}`}><span className="c">{i <= idx ? <LuCheck size={14} /> : i + 1}</span><span className="lbl">{STEP_LABEL[s]}</span></div>)}
        </div>
      )}
      {!closed && next && (
        <div className="row wrap mt" style={{ gap: 8 }}>
          {myTurn ? (
            perm ? <>
              <button className="btn primary sm" onClick={() => advance('me')}>{next.to === 'In transit' ? <LuTruck /> : next.to === 'Completed' ? <LuPackageCheck /> : <LuCheck />} {next.verb}</button>
              {next.to === 'Supplier approved' && <button className="btn sm danger" onClick={() => actions.advanceTransfer(t.id, 'Declined', actor('me'), 'Declined by supplying facility')}><LuX /> Decline</button>}
              {iAmSupplier && supStock !== null && next.to === 'Supplier approved' && <span className="small muted">Your usable stock: {fmtNum(supStock)}{supStock < t.qty ? ' — not enough to fulfil' : ''}</span>}
            </> : <span className="small muted row"><LuShieldCheck size={14} /> Waiting for an authorised user at your facility to “{next.verb.toLowerCase()}”.</span>
          ) : (
            <>
              <span className="small muted">Waiting for {otherName} to {next.verb.toLowerCase()}.</span>
              <button className="btn sm" onClick={() => advance('other')} title="Demo only: simulate the other facility’s action"><LuFlaskConical /> Simulate {otherName} (demo)</button>
            </>
          )}
          {!iAmSupplier && !t.sos && ['Submitted', 'Receiver approved'].includes(t.status) && can(session!.role, 'network.request') && (
            <button className="btn sm danger" onClick={() => navigate('network', { tab: 'requests', sos: t.productId, qty: String(t.qty) })} title="No response yet? Broadcast an SOS to other nearby facilities"><LuSiren /> No response? SOS</button>
          )}
          {!iAmSupplier && ['Submitted', 'Receiver approved', 'Supplier approved'].includes(t.status) && can(session!.role, 'network.request') && (
            <button className="btn sm ghost" onClick={() => actions.advanceTransfer(t.id, 'Cancelled', actor('me'), 'Cancelled by requesting facility')}>Cancel request</button>
          )}
        </div>
      )}
      <details style={{ marginTop: 10 }}>
        <summary className="small semi" style={{ cursor: 'pointer', color: 'var(--ink-2)' }}>Audit trail ({t.history.length})</summary>
        {t.history.map((h, i) => <div key={i} className="small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line-2)' }}><b>{h.status}</b> · {fmtDateTime(h.at)} · {h.by}{h.note ? ` · ${h.note}` : ''}</div>)}
      </details>
      {verify && <VerifyModal t={t} onClose={() => setVerify(false)} onDone={() => { actions.advanceTransfer(t.id, 'Verified', actor('me'), 'Checklist completed'); setVerify(false); }} />}
    </div>
  );
}

function VerifyModal({ t, onClose, onDone }: { t: TransferRequest; onClose: () => void; onDone: () => void }) {
  const { db } = useStore();
  const p = getProduct(db, t.productId);
  const days = t.expiry ? daysBetween(todayISO(), t.expiry) : 0;
  const items = [
    `Product and strength match the request (${p.name}, ${p.strength})`,
    `Batch ${t.batchNo} and expiry ${t.expiry ? fmtDate(t.expiry) : ''} confirmed (${days} days remaining)`,
    'Batch is not subject to any recall or quality alert',
    p.coldChain ? 'Cold-chain record (2–8 °C) reviewed and transport cool box arranged' : 'Storage conditions documented and suitable for transport',
    'Transfer is permitted under applicable regulatory and facility policies',
  ];
  const [checked, setChecked] = useState<boolean[]>(items.map(() => false));
  return (
    <Modal title="Pharmacist verification" sub={`${t.ref} · ${fmtNum(t.qty)} × ${p.name}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!checked.every(Boolean)} onClick={onDone}><LuShieldCheck /> Record verification</button></>}>
      <div className="col" style={{ gap: 12 }}>
        {items.map((it, i) => <label key={i} className="check"><input type="checkbox" checked={checked[i]} onChange={(e) => setChecked((c) => c.map((x, j) => (j === i ? e.target.checked : x)))} /> {it}</label>)}
      </div>
      {days < 90 && <div className="mt"><Notice tone="danger">This batch has less than 90 days of shelf life. Verification is not recommended.</Notice></div>}
    </Modal>
  );
}

/* ---------------------------- Listings ------------------------------ */
function ListingsTab({ initialProduct }: { initialProduct?: string }) {
  const { db, session, actions } = useStore();
  const fid = session!.facilityId;
  const [adding, setAdding] = useState(!!initialProduct);
  const mine = db.listings.filter((l) => l.facilityId === fid);
  const allowed = can(session!.role, 'network.list');
  const share = db.settings[fid].shareSurplus;
  return (
    <div>
      <div className="row wrap" style={{ marginBottom: 12 }}>
        <span className="small muted">Only what you list here is visible to other facilities. Inventory, consumption and procurement records are never shared.</span>
        <span className="spacer" />
        {allowed && <button className="btn sm primary" disabled={!share} onClick={() => setAdding(true)}><LuPlus /> List surplus</button>}
      </div>
      {!share && <div style={{ marginBottom: 12 }}><Notice tone="warn">Surplus sharing is turned off in Settings, so other facilities cannot see listings from you.</Notice></div>}
      <ScrollX className="table-wrap">
        <table className="t stack">
          <thead><tr><th>Product</th><th className="r">Qty</th><th>Batch</th><th>Expiry</th><th>Status</th><th className="hide-sm">Last confirmed</th><th className="hide-sm">Requests</th>{allowed && <th />}</tr></thead>
          <tbody>
            {mine.map((l) => {
              const p = getProduct(db, l.productId);
              const stale = daysBetween(l.confirmedAt, todayISO()) > 7;
              const reqs = db.transfers.filter((t) => t.listingId === l.id).length;
              return (
                <tr key={l.id}>
                  <td><div className="pname">{p.name}</div><div className="psub">{p.strength}</div></td>
                  <td className="r num strong">{fmtNum(l.qty)}</td>
                  <td className="small">{l.batchNo}</td>
                  <td className="num">{fmtDate(l.expiry)}</td>
                  <td><Badge tone={l.status === 'Available' ? 'teal' : l.status === 'Reserved' ? 'amber' : 'grey'}>{l.status}</Badge></td>
                  <td className="hide-sm small">{fmtDate(l.confirmedAt)} {stale && l.status === 'Available' && <Badge tone="amber">Reconfirm</Badge>}</td>
                  <td className="hide-sm num">{reqs}</td>
                  {allowed && <td><div className="row" style={{ gap: 4 }}>
                    {l.status !== 'Withdrawn' && <button className="btn xs" onClick={() => { actions.updateListing(l.id, { confirmedAt: todayISO() }); }} title="Reconfirm availability"><LuRefreshCw /> Reconfirm</button>}
                    {l.status === 'Available' && <button className="btn xs ghost" onClick={() => actions.updateListing(l.id, { status: 'Withdrawn' })} title="Withdraw"><LuArchive /></button>}
                  </div></td>}
                </tr>
              );
            })}
            {!mine.length && <tr><td colSpan={8}><Empty title="No listings">List eligible surplus to help nearby facilities and reduce expiry waste.</Empty></td></tr>}
          </tbody>
        </table>
      </ScrollX>
      {adding && <ListingModal initial={initialProduct} onClose={() => setAdding(false)} />}
    </div>
  );
}

function ListingModal({ initial, onClose }: { initial?: string; onClose: () => void }) {
  const { db, session, actions } = useStore();
  const fid = session!.facilityId;
  const items = (db.stock[fid] ?? []).map((s) => getProduct(db, s.productId));
  const [pid, setPid] = useState(initial && items.some((p) => p.id === initial) ? initial : items[0]?.id);
  const sv = stockView(db, fid, pid);
  const [bid, setBid] = useState(sv.fefo[0]?.id ?? '');
  useEffect(() => { setBid(stockView(db, fid, pid).fefo[0]?.id ?? ''); }, [pid]); // eslint-disable-line
  const rec = recommend(db, fid, pid);
  const surplus = Math.max(0, Math.floor(rec.stock.usable + rec.onOrder - sum(rec.weeklyForecast.slice(0, 12)) - rec.safetyStock));
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  const batch = sv.fefo.find((b) => b.id === bid);
  const errs = listingEligibility(db, fid, batch, Number(qty));
  const save = () => { setTouched(true); if (errs.length) return; actions.createListing(fid, pid, bid, Number(qty), note || undefined); onClose(); };
  return (
    <Modal title="List eligible surplus" sub="Visible to verified participating facilities. You approve every request." onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}><LuPlus /> Publish listing</button></>}>
      <div className="form-grid">
        <Field label="Product" full><select className="select" value={pid} onChange={(e) => setPid(e.target.value)}>{items.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.strength}</option>)}</select></Field>
        <Field label="Batch" full>
          <select className="select" value={bid} onChange={(e) => setBid(e.target.value)}>
            {sv.fefo.map((b) => <option key={b.id} value={b.id}>{b.batchNo} · {fmtNum(b.qty)} units · exp {fmtDate(b.expiry)} ({daysBetween(todayISO(), b.expiry)} d)</option>)}
            {!sv.fefo.length && <option value="">No usable batches</option>}
          </select>
        </Field>
        <Field label="Quantity to list" hint={`Estimated surplus beyond 12 weeks of forecast use + safety stock: ${fmtNum(surplus)}`}><input className="input" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, ''))} /></Field>
        <Field label="Note for requesting facilities"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. storage, pickup hours" /></Field>
      </div>
      {surplus === 0 && <div className="mt"><Notice tone="warn">Forecasts suggest you need all current stock over the next 12 weeks. Listing it could create a shortage here.</Notice></div>}
      {touched && errs.length > 0 && <div className="mt"><Notice tone="danger">{errs.map((e) => <div key={e}>{e}</div>)}</Notice></div>}
    </Modal>
  );
}

/* ---------------------------- Directory ----------------------------- */
function DirectoryTab({ focus }: { focus?: string }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const me = getFacility(db, fid);
  const [sel, setSel] = useState<string | null>(focus ?? null);
  const listingsBy = new Map<string, number>();
  db.listings.filter((l) => l.status === 'Available').forEach((l) => listingsBy.set(l.facilityId, (listingsBy.get(l.facilityId) ?? 0) + 1));
  const pins: MapPin[] = db.facilities.map((f) => ({ facility: f, tone: f.id === fid ? 'me' : f.verified !== 'Verified' ? 'pending' : listingsBy.has(f.id) ? 'surplus' : 'other', selected: sel === f.id }));
  const sorted = [...db.facilities].sort((a, b) => haversineKm(me.lat, me.lon, a.lat, a.lon) - haversineKm(me.lat, me.lon, b.lat, b.lon));
  return (
    <div className="grid g-main-r">
      <LagosMap pins={pins} height={420} from={me} to={sel && sel !== fid ? getFacility(db, sel) : undefined} onSelect={(f) => setSel(f.id)} />
      <ScrollX className="table-wrap">
        <table className="t stack">
          <thead><tr><th>Facility</th><th className="hide-sm hide-lg">Type</th><th>Location</th><th className="r">Distance</th><th>Status</th><th className="r hide-sm">Listings</th></tr></thead>
          <tbody>
            {sorted.map((f) => (
              <tr key={f.id} className={`click ${sel === f.id ? 'sel' : ''}`} onClick={() => setSel(f.id)}>
                <td><div className="pname">{f.name}{f.id === fid && <span className="xs muted"> · you</span>}</div><div className="psub row wrap" style={{ gap: '2px 10px' }}><span className="row nowrap" style={{ gap: 3 }}><LuPhone size={11} />{f.phone}</span><span className="row nowrap hide-sm" style={{ gap: 3 }}><LuMail size={11} />{f.email}</span></div></td>
                <td className="hide-sm hide-lg small">{f.type}</td>
                <td className="small">{f.lga}</td>
                <td className="r num">{f.id === fid ? '—' : `${haversineKm(me.lat, me.lon, f.lat, f.lon).toFixed(1)} km`}</td>
                <td>{f.verified === 'Verified' ? <Badge tone="teal" icon={<LuBadgeCheck />}>Verified</Badge> : <Badge tone="amber">Pending</Badge>}</td>
                <td className="r num hide-sm">{listingsBy.get(f.id) ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="xs muted mt-sm">Facilities are fictional demonstration records. In production, identities would be checked against the Nigeria Health Facility Registry.</div>
      </ScrollX>
    </div>
  );
}
