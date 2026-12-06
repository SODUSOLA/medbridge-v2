import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  LuCheck, LuEye, LuX, LuChevronDown, LuChevronRight, LuDownload, LuPlus, LuSend, LuTruck, LuPackageCheck, LuFileText, LuStar,
  LuShieldCheck, LuTrash2, LuNetwork, LuRotateCcw, LuPhone, LuMapPin,
} from 'react-icons/lu';
import { useStore, can } from '../store';
import { allRecommendations, product as getProduct, supplier as getSupplier, supplierOptions, type Recommendation } from '../lib/engine';
import { downloadFile, fmtDate, fmtDateTime, fmtNaira, fmtNum, sum, toCSV, todayISO } from '../lib/util';
import { navigate } from '../router';
import { SourceChip } from '../components/SourceChip';
import { Badge, Card, Confidence, Drawer, Empty, Field, Modal, Notice, RiskBadge, Tabs, ScrollX } from '../components/ui';
import type { POStatus, PurchaseOrder } from '../types';

const PO_TONE: Record<POStatus, 'grey' | 'blue' | 'amber' | 'teal' | 'red'> = { Draft: 'grey', Submitted: 'amber', Confirmed: 'blue', Delivered: 'teal', Cancelled: 'red' };

export function Procurement({ params }: { params: Record<string, string> }) {
  const [tab, setTab] = useState<'recs' | 'orders' | 'suppliers'>((params.tab as never) ?? 'recs');
  useEffect(() => { if (params.tab) setTab(params.tab as never); }, [params.tab]);
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const recs = useMemo(() => allRecommendations(db, fid), [db, fid]);
  const pos = db.pos.filter((p) => p.facilityId === fid);
  const pending = recs.filter((r) => r.suggestedQty > 0 && !db.decisions[`${fid}:${r.productId}`]);
  return (
    <div>
      <div className="grid g-4 kpis">
        <div className="kpi dark"><div className="kpi-top"><span className="kpi-label">Awaiting review</span></div><div className="kpi-body"><div className="kpi-val num">{pending.length}</div><div className="kpi-foot">{fmtNaira(sum(pending.map((r) => r.estCost)), true)} estimated value</div></div></div>
        <div className="kpi"><div className="kpi-top"><span className="kpi-label">Order now</span></div><div className="kpi-body"><div className="kpi-val num" style={{ color: 'var(--red)' }}>{recs.filter((r) => r.orderNow).length}</div><div className="kpi-foot">Order date is today or overdue</div></div></div>
        <div className="kpi"><div className="kpi-top"><span className="kpi-label">Open purchase orders</span></div><div className="kpi-body"><div className="kpi-val num">{pos.filter((p) => ['Draft', 'Submitted', 'Confirmed'].includes(p.status)).length}</div><div className="kpi-foot">{pos.filter((p) => p.status === 'Draft').length} draft · {pos.filter((p) => p.status === 'Submitted' || p.status === 'Confirmed').length} awaiting delivery</div></div></div>
        <div className="kpi teal"><div className="kpi-top"><span className="kpi-label">Suppliers</span></div><div className="kpi-body"><div className="kpi-val num">{db.suppliers.length}</div><div className="kpi-foot">Demo records · prices & lead times</div></div></div>
      </div>
      <Card className="mt">
        <Tabs value={tab} onChange={(t) => { setTab(t); navigate('procurement', { tab: t }); }} tabs={[{ value: 'recs', label: 'Recommendations', count: recs.filter((r) => r.suggestedQty > 0).length }, { value: 'orders', label: 'Purchase orders', count: pos.length }, { value: 'suppliers', label: 'Suppliers & prices' }]} />
        {tab === 'recs' && <RecsTab recs={recs} focus={params.product} />}
        {tab === 'orders' && <OrdersTab focus={params.po} openNew={params.action === 'new'} />}
        {tab === 'suppliers' && <SuppliersTab initial={params.product} />}
      </Card>
    </div>
  );
}

/* --------------------------- Recommendations -------------------------- */
function RecsTab({ recs, focus }: { recs: Recommendation[]; focus?: string }) {
  const { db, session, actions } = useStore();
  const fid = session!.facilityId;
  const [open, setOpen] = useState<string | null>(focus ?? null);
  const [show, setShow] = useState<'needed' | 'all'>('needed');
  const allowed = can(session!.role, 'procurement.approve');
  const list = recs.filter((r) => show === 'all' || r.suggestedQty > 0);

  const approve = (r: Recommendation) => {
    actions.decide(fid, r.productId, 'approved');
    if (r.supplier && r.supplierItem) {
      const max = Math.max(...supplierOptions(db, r.productId).map((o) => o.item.price));
      actions.createPO(fid, r.supplier.id, [{ productId: r.productId, qty: r.suggestedQty, unitPrice: r.supplierItem.price }], { fromRecommendation: true, benchmarkTotal: max * r.suggestedQty });
    }
  };

  return (
    <div>
      <div className="row wrap" style={{ marginBottom: 12 }}>
        <Notice tone="grey">Each quantity covers forecast demand during supplier lead time plus a {db.settings[fid].reviewDays}-day review period, plus safety stock at {Math.round(db.settings[fid].serviceLevel * 100)}% service level, minus usable stock and outstanding orders, rounded up to the supplier’s minimum order. <b>Nothing is purchased automatically.</b></Notice>
      </div>
      <div className="row toolbar" style={{ marginBottom: 8 }}>
        <select className="select sm" style={{ width: 210 }} value={show} onChange={(e) => setShow(e.target.value as never)} aria-label="Show"><option value="needed">Needs ordering</option><option value="all">All products</option></select>
        {!allowed && <span className="small muted row"><LuShieldCheck size={14} /> View only for your role</span>}
      </div>
      <ScrollX className="table-wrap">
        <table className="t stack">
          <thead><tr><th className="hide-stack" /><th>Product</th><th>Risk</th><th className="r">Stock</th><th className="r hide-sm hide-lg">On order</th><th className="r hide-sm hide-md">Forecast 4 wk</th><th className="r">Suggested</th><th className="hide-sm hide-md">Supplier · lead</th><th>Order by</th><th className="hide-sm hide-lg">Confidence</th><th>Decision</th></tr></thead>
          <tbody>
            {list.map((r) => {
              const d = db.decisions[`${fid}:${r.productId}`];
              const isOpen = open === r.productId;
              return (
                <Fragment key={r.productId}>
                  <tr className={`click ${isOpen ? 'sel' : ''}`} onClick={() => setOpen(isOpen ? null : r.productId)}>
                    <td className="hide-stack" style={{ width: 28 }}>{isOpen ? <LuChevronDown /> : <LuChevronRight />}</td>
                    <td className="lead"><div className="pname row" style={{ gap: 6 }}>{r.product.name}<span className="stack-inline muted">{isOpen ? <LuChevronDown /> : <LuChevronRight />}</span></div><div className="psub">{r.product.strength}</div></td>
                    <td><RiskBadge risk={r.risk} /></td>
                    <td className="r num">{fmtNum(r.stock.usable)}</td>
                    <td className="r num hide-sm hide-lg">{r.onOrder ? fmtNum(r.onOrder) : '—'}</td>
                    <td className="r num hide-sm hide-md">{fmtNum(r.next4)}</td>
                    <td className="r num strong">{r.suggestedQty ? fmtNum(r.suggestedQty) : '—'}</td>
                    <td className="hide-sm hide-md small">{r.supplier?.name ?? '—'}<div className="xs muted">{r.leadDays} days</div></td>
                    <td>{r.suggestedQty ? (r.orderNow ? <Badge tone="red">Today</Badge> : fmtDate(r.recommendedDate, false)) : '—'}</td>
                    <td className="hide-sm hide-lg"><Confidence level={r.confidence} label={false} /></td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {d ? <Badge tone={d.status === 'approved' ? 'teal' : d.status === 'dismissed' ? 'grey' : 'amber'}>{d.status === 'approved' ? 'Approved' : d.status === 'dismissed' ? 'Dismissed' : 'In review'}</Badge>
                        : allowed && r.suggestedQty > 0 ? (
                          <div className="row" style={{ gap: 4 }}>
                            <button className="btn xs primary" onClick={() => approve(r)} title="Approve and draft a PO"><LuCheck /> Approve</button>
                            <button className="btn xs" onClick={() => actions.decide(fid, r.productId, 'review')} title="Mark for review" aria-label="Mark for review"><LuEye /></button>
                            <button className="btn xs ghost" onClick={() => actions.decide(fid, r.productId, 'dismissed')} title="Dismiss" aria-label="Dismiss"><LuX /></button>
                          </div>
                        ) : <span className="muted small">—</span>}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr>
                      <td />
                      <td colSpan={10} style={{ background: 'var(--soft)' }}>
                        <div className="grid g-2" style={{ gap: 18 }}>
                          <div>
                            <div className="small strong">Supporting evidence</div>
                            <ul className="ev-list">{r.evidence.map((e, i) => <li key={i}><SourceChip id={e.source} /><span>{e.text}</span></li>)}</ul>
                          </div>
                          <div>
                            <dl className="kv">
                              <dt>Reorder point (lead-time demand + safety)</dt><dd className="num">{fmtNum(r.reorderPoint)}</dd>
                              <dt>Safety stock</dt><dd className="num">{fmtNum(r.safetyStock)}</dd>
                              <dt>Usable stock</dt><dd className="num">− {fmtNum(r.stock.usable)}</dd>
                              <dt>Outstanding orders</dt><dd className="num">− {fmtNum(r.onOrder)}</dd>
                              <dt>Supplier MOQ</dt><dd className="num">{r.supplierItem?.moq ?? '—'}</dd>
                              <dt>Estimated cost</dt><dd className="num">{fmtNaira(r.estCost)}</dd>
                            </dl>
                            <div className="row wrap mt-sm">
                              <button className="btn sm" onClick={() => navigate('demand', { product: r.productId })}>Open forecast</button>
                              <button className="btn sm" onClick={() => navigate('procurement', { tab: 'suppliers', product: r.productId })}>Compare suppliers</button>
                              {r.networkAdvised && <button className="btn sm teal" onClick={() => navigate('network', { tab: 'find', product: r.productId, qty: String(Math.max(r.suggestedQty, Math.ceil(r.dailyRate * 14))) })}><LuNetwork /> Network</button>}
                              {d && allowed && <button className="btn sm ghost" onClick={() => actions.clearDecision(fid, r.productId)}><LuRotateCcw /> Reopen</button>}
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!list.length && <tr><td colSpan={11}><Empty title="No procurement needed">All products are above their reorder points.</Empty></td></tr>}
          </tbody>
        </table>
      </ScrollX>
    </div>
  );
}

/* ------------------------------ Orders ------------------------------ */
function poTotal(po: PurchaseOrder) { return sum(po.lines.map((l) => l.qty * l.unitPrice)); }

export function downloadPO(db: ReturnType<typeof useStore>['db'], po: PurchaseOrder, kind: 'html' | 'csv') {
  const sup = getSupplier(db, po.supplierId)!;
  const fac = db.facilities.find((f) => f.id === po.facilityId)!;
  if (kind === 'csv') {
    const rows: (string | number)[][] = [['po_number', 'facility', 'supplier', 'product', 'strength', 'unit', 'quantity', 'unit_price_ngn', 'line_total_ngn', 'status', 'expected_delivery']];
    po.lines.forEach((l) => { const p = getProduct(db, l.productId); rows.push([po.number, fac.name, sup.name, p.name, p.strength, p.unit, l.qty, l.unitPrice, l.qty * l.unitPrice, po.status, po.expectedAt]); });
    downloadFile(`${po.number}.csv`, toCSV(rows), 'text/csv');
    return;
  }
  const lines = po.lines.map((l) => { const p = getProduct(db, l.productId); return `<tr><td>${p.name}<br><small>${p.strength}</small></td><td>${p.unit}</td><td class="r">${l.qty.toLocaleString()}</td><td class="r">₦${l.unitPrice.toLocaleString()}</td><td class="r">₦${(l.qty * l.unitPrice).toLocaleString()}</td></tr>`; }).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${po.number}</title><style>
  body{font-family:Inter,Arial,sans-serif;color:#0F172A;margin:40px;font-size:13px}h1{font-size:22px;margin:0}.muted{color:#64748B}
  .head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #0B1B3A;padding-bottom:16px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:22px 0}table{width:100%;border-collapse:collapse;margin-top:8px}
  th{text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#64748B;border-bottom:1px solid #E2E8F0;padding:8px}
  td{padding:10px 8px;border-bottom:1px solid #F1F5F9}.r{text-align:right}.tot td{font-weight:700;border-top:2px solid #0B1B3A}
  .badge{display:inline-block;padding:3px 10px;border-radius:99px;background:#EEEAFE;color:#5B21B6;font-weight:700;font-size:11px}
  .sign{margin-top:48px;display:grid;grid-template-columns:1fr 1fr;gap:40px}.sign div{border-top:1px solid #94A3B8;padding-top:6px}
  @media print{.noprint{display:none}}</style></head><body>
  <div class="head"><div><h1>Purchase Order</h1><div class="muted">${po.number} · Status: ${po.status}</div></div><div style="text-align:right"><b>MedBridge</b><div class="muted">Anticipate. Optimize. Connect.</div><span class="badge">DEMONSTRATION DOCUMENT</span></div></div>
  <div class="grid"><div><div class="muted">Bill to / Deliver to</div><b>${fac.name}</b><div>${fac.address}</div><div>${fac.lga}, ${fac.state} State</div><div>${fac.phone}</div></div>
  <div><div class="muted">Supplier</div><b>${sup.name}</b><div>${sup.location}</div><div>${sup.phone} · ${sup.email}</div></div>
  <div><div class="muted">Order date</div><b>${fmtDate(po.createdAt.slice(0, 10))}</b></div><div><div class="muted">Expected delivery</div><b>${fmtDate(po.expectedAt)}</b></div></div>
  <table><thead><tr><th>Item</th><th>Unit</th><th class="r">Qty</th><th class="r">Unit price</th><th class="r">Line total</th></tr></thead><tbody>${lines}
  <tr class="tot"><td colspan="4" class="r">Total</td><td class="r">₦${poTotal(po).toLocaleString()}</td></tr></tbody></table>
  <p class="muted" style="margin-top:18px">Prepared by ${po.createdBy}. ${po.fromRecommendation ? 'Quantity derived from a MedBridge recommendation and approved by an authorised user.' : ''} Generated from a demonstration environment with synthetic supplier data.</p>
  <div class="sign"><div>Authorised by (Procurement)</div><div>Approved by (Pharmacy / Administration)</div></div>
  <p class="noprint muted" style="margin-top:30px">Use your browser’s Print → Save as PDF to create a PDF.</p></body></html>`;
  downloadFile(`${po.number}.html`, html, 'text/html');
}

function OrdersTab({ focus, openNew }: { focus?: string; openNew?: boolean }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const [status, setStatus] = useState<'all' | POStatus>('all');
  const [sel, setSel] = useState<string | null>(focus ?? null);
  const [creating, setCreating] = useState(!!openNew);
  useEffect(() => { if (focus) setSel(focus); }, [focus]);
  const pos = db.pos.filter((p) => p.facilityId === fid && (status === 'all' || p.status === status));
  const po = db.pos.find((p) => p.id === sel);
  const allowed = can(session!.role, 'procurement.po');
  return (
    <div>
      <div className="row wrap toolbar" style={{ marginBottom: 12 }}>
        <select className="select sm" style={{ width: 180 }} value={status} onChange={(e) => setStatus(e.target.value as never)} aria-label="Status"><option value="all">All statuses</option>{(['Draft', 'Submitted', 'Confirmed', 'Delivered', 'Cancelled'] as POStatus[]).map((s) => <option key={s}>{s}</option>)}</select>
        <span className="spacer" />
        {allowed && <button className="btn sm primary" onClick={() => setCreating(true)}><LuPlus /> New purchase order</button>}
      </div>
      <ScrollX className="table-wrap">
        <table className="t stack">
          <thead><tr><th>PO number</th><th>Supplier</th><th>Items</th><th className="r">Total</th><th>Status</th><th className="hide-sm">Created</th><th className="hide-sm">Expected</th><th /></tr></thead>
          <tbody>
            {pos.map((p) => (
              <tr key={p.id} className="click" onClick={() => setSel(p.id)}>
                <td className="strong lead">{p.number}{p.fromRecommendation && <div className="xs muted">From recommendation</div>}</td>
                <td className="small">{getSupplier(db, p.supplierId)?.name}</td>
                <td className="small">{p.lines.map((l) => getProduct(db, l.productId).name).join(', ')}</td>
                <td className="r num strong">{fmtNaira(poTotal(p))}</td>
                <td><Badge tone={PO_TONE[p.status]}>{p.status}</Badge></td>
                <td className="hide-sm small">{fmtDate(p.createdAt.slice(0, 10), false)}</td>
                <td className="hide-sm small">{p.status === 'Delivered' || p.status === 'Cancelled' ? '—' : fmtDate(p.expectedAt, false)}</td>
                <td><button className="btn xs ghost" onClick={(e) => { e.stopPropagation(); downloadPO(db, p, 'html'); }} aria-label="Download PO"><LuDownload /></button></td>
              </tr>
            ))}
            {!pos.length && <tr><td colSpan={8}><Empty title="No purchase orders">Approve a recommendation or create a new order.</Empty></td></tr>}
          </tbody>
        </table>
      </ScrollX>
      {po && <PODrawer po={po} onClose={() => setSel(null)} />}
      {creating && <NewPOModal onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); setSel(id); }} />}
    </div>
  );
}

function PODrawer({ po, onClose }: { po: PurchaseOrder; onClose: () => void }) {
  const { db, session, actions } = useStore();
  const sup = getSupplier(db, po.supplierId)!;
  const allowed = can(session!.role, 'procurement.po');
  const steps: POStatus[] = ['Draft', 'Submitted', 'Confirmed', 'Delivered'];
  const cur = steps.indexOf(po.status);
  return (
    <Drawer title={po.number} sub={`${sup.name} · created ${fmtDateTime(po.createdAt)} by ${po.createdBy}`} onClose={onClose} head={<div className="mt-sm"><Badge tone={PO_TONE[po.status]}>{po.status}</Badge></div>}>
      {po.status !== 'Cancelled' && (
        <div className="steps" style={{ marginBottom: 18 }}>
          {steps.map((s, i) => <div key={s} className={`step ${i < cur || po.status === 'Delivered' ? 'done' : i === cur ? 'cur' : ''}`}><span className="c">{i < cur || po.status === 'Delivered' ? <LuCheck size={14} /> : i + 1}</span><span className="lbl">{s}</span></div>)}
        </div>
      )}
      <ScrollX className="table-wrap">
        <table className="t stack">
          <thead><tr><th>Item</th><th className="r">Qty</th><th className="r">Price</th><th className="r">Total</th></tr></thead>
          <tbody>
            {po.lines.map((l) => { const p = getProduct(db, l.productId); return <tr key={l.productId}><td><div className="pname">{p.name}</div><div className="psub">{p.strength} · per {p.unit}</div></td><td className="r num">{fmtNum(l.qty)}</td><td className="r num">₦{fmtNum(l.unitPrice)}</td><td className="r num strong">{fmtNaira(l.qty * l.unitPrice)}</td></tr>; })}
            <tr><td colSpan={3} className="r strong">Total</td><td className="r num strong">{fmtNaira(poTotal(po))}</td></tr>
          </tbody>
        </table>
      </ScrollX>
      <dl className="kv mt">
        <dt>Expected delivery</dt><dd>{fmtDate(po.expectedAt)}</dd>
        <dt>Supplier contact</dt><dd>{sup.phone}</dd>
        {po.benchmarkTotal ? <><dt>Estimated saving vs highest quote</dt><dd>{fmtNaira(po.benchmarkTotal - poTotal(po))} <Badge tone="blue">Estimate</Badge></dd></> : null}
      </dl>
      <div className="row wrap mt">
        <button className="btn sm" onClick={() => downloadPO(db, po, 'html')}><LuFileText /> Download PO (printable)</button>
        <button className="btn sm" onClick={() => downloadPO(db, po, 'csv')}><LuDownload /> CSV</button>
      </div>
      {allowed && (
        <div className="row wrap mt">
          {po.status === 'Draft' && <button className="btn primary" onClick={() => actions.setPOStatus(po.id, 'Submitted')}><LuSend /> Submit to supplier</button>}
          {po.status === 'Submitted' && <button className="btn" onClick={() => actions.setPOStatus(po.id, 'Confirmed')}><LuCheck /> Record supplier confirmation</button>}
          {po.status === 'Confirmed' && <button className="btn primary" onClick={() => actions.setPOStatus(po.id, 'Delivered')}><LuPackageCheck /> Mark delivered & receive stock</button>}
          {['Draft', 'Submitted'].includes(po.status) && <button className="btn danger" onClick={() => actions.setPOStatus(po.id, 'Cancelled')}><LuTrash2 /> Cancel order</button>}
        </div>
      )}
      {po.status === 'Submitted' && <div className="mt-sm"><Notice tone="grey">In this demo, “submit” records the order. No message is sent to a real supplier.</Notice></div>}
      <div className="section-title">Timeline</div>
      {[...po.history].reverse().map((h, i) => (
        <div key={i} className="list-row"><span className="act-ico">{h.status === 'Delivered' ? <LuPackageCheck /> : h.status === 'Confirmed' ? <LuTruck /> : <LuFileText />}</span><div className="meta"><b>{h.status}</b><span>{fmtDateTime(h.at)} · {h.by}</span></div></div>
      ))}
    </Drawer>
  );
}

function NewPOModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { db, session, actions } = useStore();
  const fid = session!.facilityId;
  const [sid, setSid] = useState(db.suppliers[0].id);
  const sup = getSupplier(db, sid)!;
  const mine = new Set((db.stock[fid] ?? []).map((s) => s.productId));
  const items = sup.catalogue.filter((c) => mine.has(c.productId));
  const [lines, setLines] = useState<{ productId: string; qty: string }[]>([{ productId: '', qty: '' }]);
  const [touched, setTouched] = useState(false);
  const errs = lines.map((l) => {
    const c = items.find((x) => x.productId === l.productId);
    if (!l.productId) return 'Select a product';
    if (!c) return 'Not in this supplier’s catalogue';
    if (c.availability === 'Out of stock') return 'Currently out of stock at this supplier';
    const q = Number(l.qty);
    if (!(q > 0)) return 'Enter a quantity';
    if (q < c.moq) return `Minimum order is ${c.moq}`;
    return '';
  });
  const dup = new Set(lines.map((l) => l.productId)).size !== lines.length;
  const total = sum(lines.map((l) => (items.find((x) => x.productId === l.productId)?.price ?? 0) * (Number(l.qty) || 0)));
  const save = (submit: boolean) => {
    setTouched(true);
    if (errs.some(Boolean) || dup) return;
    const po = actions.createPO(fid, sid, lines.map((l) => ({ productId: l.productId, qty: Number(l.qty), unitPrice: items.find((x) => x.productId === l.productId)!.price })), { submit });
    if (po) onCreated(po.id);
  };
  return (
    <Modal title="New purchase order" sub="Prices, MOQs and lead times come from the supplier catalogue (demo data)." onClose={onClose} wide
      footer={<><span className="strong" style={{ marginRight: 'auto' }}>Total {fmtNaira(total)}</span><button className="btn" onClick={onClose}>Cancel</button><button className="btn" onClick={() => save(false)}>Save draft</button><button className="btn primary" onClick={() => save(true)}><LuSend /> Submit order</button></>}>
      <Field label="Supplier"><select className="select" value={sid} onChange={(e) => { setSid(e.target.value); setLines([{ productId: '', qty: '' }]); }}>{db.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.location}</option>)}</select></Field>
      <div className="section-title">Order lines</div>
      {lines.map((l, i) => {
        const c = items.find((x) => x.productId === l.productId);
        return (
          <div key={i} className="row-top wrap" style={{ marginBottom: 10 }}>
            <div className="field" style={{ flex: 2, minWidth: 220 }}>
              <select className={`select ${touched && errs[i] ? 'invalid' : ''}`} value={l.productId} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, productId: e.target.value } : y)))} aria-label="Product">
                <option value="">Select product…</option>
                {items.map((c2) => <option key={c2.productId} value={c2.productId} disabled={c2.availability === 'Out of stock'}>{getProduct(db, c2.productId).name} · ₦{fmtNum(c2.price)} · {c2.leadDays} d{c2.availability !== 'In stock' ? ` · ${c2.availability}` : ''}</option>)}
              </select>
              {touched && errs[i] ? <span className="err">{errs[i]}</span> : c ? <span className="hint">MOQ {c.moq} · lead {c.leadDays} days · {c.availability}</span> : null}
            </div>
            <div className="field" style={{ width: 130 }}><input className="input" inputMode="numeric" placeholder="Qty" value={l.qty} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, qty: e.target.value.replace(/[^\d]/g, '') } : y)))} aria-label="Quantity" /></div>
            <div className="strong num" style={{ width: 110, textAlign: 'right', paddingTop: 10 }}>{c && Number(l.qty) ? fmtNaira(c.price * Number(l.qty)) : '—'}</div>
            {lines.length > 1 && <button className="btn sm ghost" onClick={() => setLines((x) => x.filter((_, j) => j !== i))} aria-label="Remove line" style={{ marginTop: 4 }}><LuX /></button>}
          </div>
        );
      })}
      {dup && touched && <Notice tone="danger">Each product can appear only once per order.</Notice>}
      <button className="btn sm" onClick={() => setLines((x) => [...x, { productId: '', qty: '' }])}><LuPlus /> Add line</button>
    </Modal>
  );
}

/* ----------------------------- Suppliers ---------------------------- */
function SuppliersTab({ initial }: { initial?: string }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const mine = (db.stock[fid] ?? []).map((s) => getProduct(db, s.productId));
  const [pid, setPid] = useState(initial && mine.some((p) => p.id === initial) ? initial : mine[0]?.id);
  const opts = pid ? supplierOptions(db, pid) : [];
  const avail = opts.filter((o) => o.item.availability !== 'Out of stock');
  const cheapest = avail[0]?.supplier.id;
  const fastest = [...avail].sort((a, b) => a.item.leadDays - b.item.leadDays)[0]?.supplier.id;
  const usual = db.stock[fid]?.find((s) => s.productId === pid)?.supplierId;
  return (
    <div>
      <div className="grid g-4" style={{ gap: 12 }}>
        {db.suppliers.map((s) => (
          <div key={s.id} className="stat" style={{ padding: 16 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}><b className="small">{s.name}</b><span className="row xs strong" style={{ gap: 3 }}><LuStar size={12} color="#F59E0B" /> {s.rating}</span></div>
            <div className="xs muted row" style={{ gap: 4, marginTop: 4 }}><LuMapPin size={12} /> {s.location}</div>
            <div className="xs muted row" style={{ gap: 4 }}><LuPhone size={12} /> {s.phone}</div>
            <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
              <Badge tone="violet">Demo record</Badge>
              <Badge tone="grey">{s.catalogue.length} items</Badge>
              <Badge tone="grey">~{Math.round(s.catalogue.reduce((a, c) => a + c.leadDays, 0) / s.catalogue.length)} d lead</Badge>
            </div>
          </div>
        ))}
      </div>
      <div className="section-title">Price comparison</div>
      <div className="row wrap toolbar" style={{ marginBottom: 12 }}>
        <select className="select" style={{ maxWidth: 360 }} value={pid} onChange={(e) => setPid(e.target.value)} aria-label="Product">{mine.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.strength}</option>)}</select>
      </div>
      <ScrollX className="table-wrap">
        <table className="t stack">
          <thead><tr><th>Supplier</th><th className="r">Unit price</th><th className="r">vs cheapest</th><th className="r">MOQ</th><th className="r">Lead time</th><th>Availability</th><th /></tr></thead>
          <tbody>
            {opts.map((o) => (
              <tr key={o.supplier.id}>
                <td className="semi">{o.supplier.name}{o.supplier.id === usual && <span className="xs muted"> · usual supplier</span>}</td>
                <td className="r num strong">₦{fmtNum(o.item.price)}</td>
                <td className="r num">{avail[0] ? (o.item.price === avail[0].item.price ? '—' : `+${(((o.item.price / avail[0].item.price) - 1) * 100).toFixed(0)}%`) : '—'}</td>
                <td className="r num">{o.item.moq}</td>
                <td className="r num">{o.item.leadDays} days</td>
                <td><Badge tone={o.item.availability === 'In stock' ? 'teal' : o.item.availability === 'Limited' ? 'amber' : 'red'}>{o.item.availability}</Badge></td>
                <td><div className="row" style={{ gap: 4 }}>{o.supplier.id === cheapest && <Badge tone="navy">Best price</Badge>}{o.supplier.id === fastest && <Badge tone="blue">Fastest</Badge>}</div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>
      <div className="xs muted mt-sm">Supplier records, prices and availability are synthetic demonstration data. As of {fmtDate(todayISO())}.</div>
    </div>
  );
}
