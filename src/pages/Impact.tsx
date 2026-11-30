import { useMemo, type ReactElement } from 'react';
import { LuDownload, LuFileText, LuLeaf, LuRecycle, LuTarget, LuNetwork, LuHourglass, LuWallet, LuTriangleAlert, LuGauge, LuArchive } from 'react-icons/lu';
import { useStore } from '../store';
import { facility, impactMetrics } from '../lib/engine';
import { addDays, daysBetween, downloadFile, fmtDate, fmtNaira, fmtNum, fmtPct, sum, toCSV, todayISO } from '../lib/util';
import { Badge, Card, Notice } from '../components/ui';
import { BarChart, Donut } from '../components/charts';

type Kind = 'Measured' | 'Estimated' | 'Simulated';
const KIND_TONE: Record<Kind, 'teal' | 'blue' | 'violet'> = { Measured: 'teal', Estimated: 'blue', Simulated: 'violet' };
const PALETTE = ['#0B1B3A', '#14B8A6', '#F59E0B', '#3B82F6', '#7C3AED', '#94A3B8', '#EF4444', '#0EA5E9', '#A3E635', '#F472B6', '#64748B', '#22C55E'];

export function Impact(_: { params: Record<string, string> }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const me = facility(db, fid);
  const m = useMemo(() => impactMetrics(db, fid), [db, fid]);
  const today = todayISO();

  // Waste avoided estimate: near-expiry quantity forecast to be used before expiry when issued FEFO, plus near-dated stock redistributed.
  let avoidedQty = 0, avoidedValue = 0, exposureValue = 0;
  const months = Array.from({ length: 6 }, (_, i) => ({ label: new Date(new Date().getFullYear(), new Date().getMonth() + i, 1).toLocaleDateString('en-GB', { month: 'short' }), value: 0 }));
  for (const r of m.recs) {
    let cum = 0;
    for (const b of r.stock.fefo) {
      const d = daysBetween(today, b.expiry);
      const canUse = Math.max(0, r.dailyRate * d - cum);
      cum += b.qty;
      const mi = Math.floor(d / 30.4);
      if (mi < 6) months[mi].value += b.qty * r.product.unitPrice;
      if (d <= db.settings[fid].nearExpiryDays) {
        const used = Math.min(b.qty, canUse);
        avoidedQty += used;
        avoidedValue += used * r.product.unitPrice;
        exposureValue += (b.qty - used) * r.product.unitPrice;
      }
    }
  }
  const byCat = new Map<string, number>();
  m.recs.forEach((r) => byCat.set(r.product.category, (byCat.get(r.product.category) ?? 0) + r.stock.usable * r.product.unitPrice));
  const cats = [...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([label, value], i) => ({ label, value, color: PALETTE[i % PALETTE.length] }));
  const acc = [...m.recs].sort((a, b) => a.forecast.holdout.mape - b.forecast.holdout.mape).slice(0, 8);
  const utilisation = sum(m.recs.map((r) => r.avgWeekly * 4 * r.product.unitPrice)) / Math.max(1, m.stockValue);

  const metrics: { label: string; value: string; kind: Kind; note: string; icon: ReactElement }[] = [
    { label: 'Expired stock on hand', value: `${fmtNum(m.expiredQty)} units · ${fmtNaira(m.expiredValue, true)}`, kind: 'Measured', note: 'Quarantined items still recorded in inventory.', icon: <LuTriangleAlert /> },
    { label: 'Expired stock written off', value: `${fmtNum(m.writtenOffQty)} units · ${fmtNaira(m.writtenOffValue, true)}`, kind: 'Measured', note: 'Disposals recorded in this environment.', icon: <LuArchive /> },
    { label: 'Potential expiry waste avoided', value: `${fmtNum(avoidedQty)} units · ${fmtNaira(avoidedValue, true)}`, kind: 'Estimated', note: `Near-expiry stock forecast to be used before expiry if issued FEFO. Remaining exposure: ${fmtNaira(exposureValue, true)}.`, icon: <LuRecycle /> },
    { label: 'Procurement savings', value: fmtNaira(m.savings, true), kind: 'Estimated', note: `Versus the highest quote, across ${m.recPOs.length} recommendation-based orders. Not actual realised savings.`, icon: <LuWallet /> },
    { label: 'Stockout incidents recorded', value: fmtNum(m.stockouts), kind: 'Measured', note: `Since the demo started. ${m.atRisk} products currently at risk.`, icon: <LuHourglass /> },
    { label: 'Forecast accuracy', value: fmtPct(m.accuracy, 1), kind: 'Measured', note: '1 − MAPE on a 12-week time-based holdout. Measured on synthetic data.', icon: <LuTarget /> },
    { label: 'Successful resource transfers', value: fmtNum(m.done.length), kind: 'Simulated', note: `${m.received.length} received, ${m.supplied.length} supplied. Partner steps simulated in the demo.`, icon: <LuNetwork /> },
    { label: 'Resources redirected', value: `${fmtNum(m.redirectedQty)} units`, kind: 'Simulated', note: 'Quantity moved through completed network transfers.', icon: <LuRecycle /> },
    { label: 'Inventory utilisation', value: `${fmtPct(Math.min(utilisation, 9.99), 0)} / 4 wk`, kind: 'Measured', note: `Value consumed in 4 weeks ÷ usable stock value. Median cover: ${m.medianCover.toFixed(1)} weeks.`, icon: <LuGauge /> },
  ];

  const exportCSV = () => {
    downloadFile(`medbridge-impact-${fid}-${today}.csv`, toCSV([['facility', 'metric', 'value', 'type', 'note', 'as_of'], ...metrics.map((x) => [me.name, x.label, x.value, x.kind, x.note, today])]), 'text/csv');
  };
  const exportHTML = () => {
    const rows = metrics.map((x) => `<tr><td>${x.label}</td><td><b>${x.value}</b></td><td><span class="k ${x.kind}">${x.kind}</span></td><td>${x.note}</td></tr>`).join('');
    downloadFile(`medbridge-impact-report-${today}.html`, `<!doctype html><html><head><meta charset="utf-8"><title>MedBridge impact report</title><style>body{font-family:Inter,Arial,sans-serif;margin:40px;color:#0F172A;font-size:13px}h1{margin:0}table{width:100%;border-collapse:collapse;margin-top:18px}td,th{padding:10px;border-bottom:1px solid #E2E8F0;text-align:left;vertical-align:top}th{font-size:11px;text-transform:uppercase;color:#64748B}.k{padding:2px 8px;border-radius:99px;font-size:11px;font-weight:700}.Measured{background:#E6F6F3;color:#0F766E}.Estimated{background:#E3ECFF;color:#1D4ED8}.Simulated{background:#EEEAFE;color:#5B21B6}.muted{color:#64748B}</style></head><body><h1>Impact report · SDG 12</h1><div class="muted">${me.name} · as of ${fmtDate(today)} · demonstration environment (synthetic data)</div><table><thead><tr><th>Metric</th><th>Value</th><th>Type</th><th>Basis</th></tr></thead><tbody>${rows}</tbody></table><p class="muted">Measured = computed from recorded transactions. Estimated = model-based projection, not a realised outcome. Simulated = produced by demo workflows. None of these figures are verified real-world impact.</p></body></html>`, 'text/html');
  };

  return (
    <div>
      <div className="hero hero-stack" style={{ background: 'radial-gradient(120% 140% at 100% 0%, #115E59 0%, #0B1B3A 60%)', minHeight: 0 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row wrap" style={{ gap: 8 }}><span className="chip" style={{ background: '#5EEAD4', color: '#0B1B3A', border: 0 }}><LuLeaf size={14} /> SDG 12 · Responsible Consumption and Production</span></div>
          <h2 style={{ marginTop: 12 }}>Less waste, smarter buying, better use of what exists.</h2>
          <p>Every figure is labelled <b style={{ color: '#5EEAD4' }}>Measured</b>, <b style={{ color: '#93C5FD' }}>Estimated</b> or <b style={{ color: '#C4B5FD' }}>Simulated</b>. Projections are never presented as achieved savings, and this demo does not claim real-world impact.</p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn" onClick={exportCSV}><LuDownload /> Export CSV</button>
          <button className="btn teal" onClick={exportHTML}><LuFileText /> Download report</button>
        </div>
      </div>

      <div className="grid g-3 mt">
        {metrics.map((x) => (
          <div key={x.label} className="card" style={{ padding: 18 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="act-ico">{x.icon}</span>
              <Badge tone={KIND_TONE[x.kind]}>{x.kind}</Badge>
            </div>
            <div className="small semi ink2" style={{ marginTop: 12 }}>{x.label}</div>
            <div className="num" style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-0.02em', marginTop: 2 }}>{x.value}</div>
            <div className="xs muted" style={{ marginTop: 6 }}>{x.note}</div>
          </div>
        ))}
      </div>

      <div className="grid g-main mt">
        <Card title="Expiry exposure" sub="Value of usable stock expiring in each of the next 6 months (measured)">
          <BarChart data={months.map((x, i) => ({ ...x, tone: i < 3 ? (i === 0 ? '#EF4444' : '#F59E0B') : undefined }))} format={(v) => fmtNaira(v, true)} color="#14B8A6" height={240} />
          <div className="xs muted">Red and amber bars fall within the {db.settings[fid].nearExpiryDays}-day near-expiry window: issue FEFO or list eligible surplus.</div>
        </Card>
        <Card title="Stock value by category" sub={`${fmtNaira(m.stockValue, true)} usable stock (measured)`}>
          <div className="row" style={{ gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
            <Donut data={cats} size={160} center={<div><div className="xs muted">Total</div><div className="strong num">{fmtNaira(m.stockValue, true)}</div></div>} />
            <div className="col" style={{ gap: 6, flex: 1, minWidth: 160 }}>
              {cats.slice(0, 7).map((c) => <div key={c.label} className="row small" style={{ gap: 8 }}><span className="dot-s" style={{ background: c.color }} /><span style={{ flex: 1 }}>{c.label}</span><span className="num semi">{fmtNaira(c.value, true)}</span></div>)}
            </div>
          </div>
        </Card>
      </div>

      <Card title="Forecast accuracy by product" sub="12-week holdout · trained only on earlier weeks" className="mt">
        <BarChart data={acc.map((r) => ({ label: r.product.name.split(' ')[0], value: 1 - r.forecast.holdout.mape }))} format={(v) => fmtPct(v, 0)} color="#0B1B3A" height={220} highlight={0} />
      </Card>
      <div className="mt"><Notice tone="grey">Reporting period: {fmtDate(addDays(today, -7 * 12))} – {fmtDate(today)}. Facility: {me.name}. Figures are recomputed live from this facility’s records whenever inventory, procurement or network activity changes.</Notice></div>
    </div>
  );
}
