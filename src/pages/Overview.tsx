import { useMemo, useState, type ReactElement } from 'react';
import {
  LuBoxes, LuTriangleAlert, LuHourglass, LuShoppingCart, LuWallet, LuNetwork, LuArrowRight, LuTrendingUp, LuPackage,
  LuRadar, LuTruck, LuSend, LuCircleCheck, LuBrainCircuit, LuSettings, LuClock, LuCalendar,
} from 'react-icons/lu';
import { useStore } from '../store';
import { allRecommendations, facility, findMatches, weekDates } from '../lib/engine';
import { buildAlerts, type Alert } from '../lib/alerts';
import { addDays, fmtDate, fmtNaira, fmtNum, mean, relTime, sum } from '../lib/util';
import { navigate } from '../router';
import { Badge, Card, Confidence, Empty, Kpi, RiskBadge, Seg, ScrollX, ShowMore } from '../components/ui';
import { SourceChips } from '../components/SourceChip';
import { ForecastChart, ForecastLegend, Gauge } from '../components/charts';
import { LagosMap, type MapPin } from '../components/maps';

const ALERT_ICON: Record<Alert['kind'], ReactElement> = {
  stockout: <LuTriangleAlert />, consumption: <LuTrendingUp />, expiry: <LuHourglass />, signal: <LuRadar />, supplier: <LuTruck />, network: <LuSend />,
};

export function Overview(_: { params: Record<string, string> }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const me = facility(db, fid);
  const recs = useMemo(() => allRecommendations(db, fid), [db, fid]);
  const alerts = useMemo(() => buildAlerts(db, fid, recs), [db, fid, recs]);
  const dates = useMemo(() => weekDates(db), [db]);

  const atRisk = recs.filter((r) => r.risk === 'critical' || r.risk === 'high');
  const nearExp = recs.filter((r) => r.stock.nearExpiry > 0 || r.stock.expired > 0);
  const toBuy = recs.filter((r) => r.suggestedQty > 0);
  const buyValue = sum(toBuy.map((r) => r.estCost));
  const savings = sum(toBuy.map((r) => {
    const prices = db.suppliers.map((s) => s.catalogue.find((c) => c.productId === r.productId)?.price).filter(Boolean) as number[];
    const med = prices.sort((a, b) => a - b)[Math.floor(prices.length / 2)] ?? 0;
    return Math.max(0, (med - (r.supplierItem?.price ?? med)) * r.suggestedQty);
  }));
  const openReq = db.transfers.filter((t) => (t.requestingFacilityId === fid || t.supplyingFacilityId === fid) && !['Completed', 'Declined', 'Cancelled'].includes(t.status));
  const matchCount = atRisk.reduce((s, r) => s + findMatches(db, fid, r.productId, r.suggestedQty || 1).filter((m) => m.eligible).length, 0);
  const accuracy = mean(recs.map((r) => 1 - r.forecast.holdout.mape));

  const [pid, setPid] = useState(() => atRisk[0]?.productId ?? recs[0]?.productId);
  const [view, setView] = useState<'weekly' | 'monthly'>('weekly');
  const rec = recs.find((r) => r.productId === pid) ?? recs[0];
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = session!.name.replace(/^(Dr\.?|Pharm\.?)\s+/, '').split(' ')[0];
  const title = session!.name.startsWith('Dr') ? `Dr. ${firstName}` : session!.name.startsWith('Pharm') ? `Pharm. ${firstName}` : firstName;

  if (!rec) return <Empty title="No inventory yet">Add products in Inventory to start forecasting.</Empty>;
  const fcDates = [...dates.slice(0, -1), ...Array.from({ length: rec.forecast.forecast.length }, (_, i) => addDays(dates[dates.length - 1], i * 7))];

  return (
    <div>
      <div className="grid g-hero">
        <div className="hero">
          <div style={{ minWidth: 0 }}>
            <div className="row small" style={{ color: '#9FB0CC', fontWeight: 600, gap: 6 }}><LuCalendar size={14} /> {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
            <h2 style={{ marginTop: 8 }}>{greet}, {title}</h2>
            <p>
              {atRisk.length
                ? <>{atRisk.length} product{atRisk.length > 1 ? 's are' : ' is'} at risk of stockout at {me.short}. {atRisk.some((r) => r.networkAdvised) ? 'At least one cannot be resupplied in time by a supplier — the network can help.' : 'Recommendations are ready for review.'}</>
                : <>No products are at risk of stockout at {me.short} right now.</>}
            </p>
            <div className="chips">
              <button className="chip" style={{ cursor: 'pointer' }} onClick={() => navigate('demand', { product: atRisk[0]?.productId ?? rec.productId })}><LuBrainCircuit size={14} /> Review intelligence</button>
              <button className="chip" style={{ cursor: 'pointer' }} onClick={() => navigate('network', { tab: 'find' })}><LuNetwork size={14} /> Find resources</button>
              <span className="chip"><LuClock size={14} /> Forecasts refreshed weekly</span>
            </div>
          </div>
          <svg className="hero-art" width="230" height="140" viewBox="0 0 230 140" aria-hidden>
            <rect x="8" y="20" width="96" height="104" rx="18" fill="#13284F" />
            <rect x="126" y="20" width="96" height="104" rx="18" fill="#13284F" />
            <path d="M40 88 Q115 20 190 88" fill="none" stroke="#5EEAD4" strokeWidth="5" strokeLinecap="round" />
            <path d="M30 88 H200" stroke="#E2E8F0" strokeWidth="5" strokeLinecap="round" />
            {[70, 115, 160].map((x, i) => <line key={x} x1={x} y1={88} x2={x} y2={i === 1 ? 54 : 66} stroke="#5EEAD4" strokeWidth="3" strokeLinecap="round" />)}
            <rect x="46" y="40" width="20" height="20" rx="5" fill="#F59E0B" opacity=".9" />
            <rect x="164" y="40" width="20" height="20" rx="5" fill="#5EEAD4" />
            <rect x="52" y="100" width="12" height="12" rx="3" fill="#334155" /><rect x="70" y="100" width="12" height="12" rx="3" fill="#334155" />
            <rect x="148" y="100" width="12" height="12" rx="3" fill="#5EEAD4" opacity=".6" /><rect x="166" y="100" width="12" height="12" rx="3" fill="#5EEAD4" opacity=".6" />
          </svg>
        </div>
        <div className="card tealc gauge-card">
          <Gauge value={accuracy} label="Forecast accuracy" />
          <div className="gauge-text"><div className="strong">Forecast accuracy</div><div className="small" style={{ fontWeight: 600, maxWidth: 260 }}>Average 12-week holdout accuracy across {recs.length} products (1 − MAPE)</div></div>
        </div>
      </div>

      <div className="grid g-6 kpis mt">
        <Kpi tone="dark" label="Medical products tracked" icon={<LuBoxes />} value={recs.length} foot={<>{fmtNaira(sum(recs.map((r) => r.stock.usable * r.product.unitPrice)), true)} usable stock value</>} onClick={() => navigate('inventory')} />
        <Kpi label="At risk of stockout" icon={<LuTriangleAlert />} value={atRisk.length} foot={<><Badge tone="red">{recs.filter((r) => r.risk === 'critical').length} critical</Badge> <Badge tone="amber">{recs.filter((r) => r.risk === 'high').length} high</Badge></>} onClick={() => navigate('demand')} />
        <Kpi label="Approaching expiry" icon={<LuHourglass />} value={nearExp.length} foot={<>{fmtNum(sum(recs.map((r) => r.stock.nearExpiry)))} units ≤ {db.settings[fid].nearExpiryDays} d · {fmtNum(sum(recs.map((r) => r.stock.expired)))} expired</>} onClick={() => navigate('inventory', { filter: 'expiring' })} />
        <Kpi label="Predicted procurement" icon={<LuShoppingCart />} value={fmtNaira(buyValue, true)} foot={<>{toBuy.length} products need ordering</>} onClick={() => navigate('procurement')} />
        <Kpi label="Potential savings" icon={<LuWallet />} value={fmtNaira(savings, true)} foot={<><Badge tone="blue">Estimate</Badge> vs median supplier price</>} onClick={() => navigate('procurement', { tab: 'suppliers' })} />
        <Kpi tone="teal" label="Network requests & matches" icon={<LuNetwork />} value={<>{openReq.length}<span style={{ fontSize: 15, color: 'var(--muted)', fontWeight: 600 }}> open · {matchCount} matches</span></>} foot={<>Eligible matches for at-risk products</>} onClick={() => navigate('network', { tab: 'requests' })} />
      </div>

      <div className="grid g-main mt">
        <Card
          title="Demand overview"
          sub={<>Historical consumption vs predicted demand · {rec.forecast.modelName}</>}
          actions={<>
            <select className="select sm" value={rec.productId} onChange={(e) => setPid(e.target.value)} aria-label="Product" style={{ width: 230 }}>
              {recs.map((r) => <option key={r.productId} value={r.productId}>{r.product.name}</option>)}
            </select>
            <Seg value={view} onChange={setView} options={[{ value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }]} label="Chart period" />
          </>}
        >
          <div className="grid g-4 kpis" style={{ gap: 10, marginBottom: 14 }}>
            <div className="stat"><div className="l">Usable stock</div><div className="v num">{fmtNum(rec.stock.usable)}</div><div className="s">{rec.product.unit}s</div></div>
            <div className="stat"><div className="l">Next 4 weeks (forecast)</div><div className="v num">{fmtNum(rec.next4)}</div><div className="s">{rec.forecast.anomaly.changePct >= 0 ? '+' : ''}{(rec.forecast.anomaly.changePct * 100).toFixed(0)}% recent trend</div></div>
            <div className="stat"><div className="l">Days until stockout</div><div className="v num" style={{ color: rec.risk === 'critical' ? 'var(--red)' : rec.risk === 'high' ? 'var(--amber)' : undefined }}>{rec.daysWithArrivals >= 365 ? '365+' : Math.floor(rec.daysWithArrivals)}</div><div className="s">lead time {rec.leadDays} d</div></div>
            <div className="stat"><div className="l">Confidence</div><div className="v" style={{ fontSize: 15, marginTop: 6 }}><Confidence level={rec.confidence} /></div><div className="s">MAPE {(rec.forecast.holdout.mape * 100).toFixed(1)}%</div></div>
          </div>
          <ForecastChart dates={fcDates} history={rec.forecast.history} forecast={rec.forecast.forecast} lower={rec.forecast.lower80} upper={rec.forecast.upper80} anomalies={rec.forecast.anomaly.pointFlags} view={view} showWeeks={view === 'weekly' ? 40 : 60} height={270} />
          <div className="row wrap mt-sm" style={{ justifyContent: 'space-between' }}>
            <ForecastLegend anomalies={rec.forecast.anomaly.pointFlags.length > 0} />
            <button className="btn sm" onClick={() => navigate('demand', { product: rec.productId })}>Open in Demand Intelligence <LuArrowRight /></button>
          </div>
        </Card>

        <Card title="Critical alerts" sub={`${alerts.length} items need attention`} actions={<Badge tone={alerts.some((a) => a.severity === 'critical') ? 'red' : 'teal'}>{alerts.filter((a) => a.severity === 'critical').length} critical</Badge>}>
          {!alerts.length && <Empty title="All clear" icon={<LuCircleCheck size={22} />}>No stockout, expiry, signal or supplier alerts right now.</Empty>}
          <ShowMore items={alerts} initial={4} label="alerts" render={(a) => (
            <div key={a.id} className={`alert-item sev-${a.severity}`}>
              <div className="alert-ico">{ALERT_ICON[a.kind]}</div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <h4>{a.title}</h4>
                <div style={{ margin: '5px 0 2px' }}><SourceChips ids={a.sources} lead="Source" /></div>
                <div className="why"><b>What:</b> {a.what}</div>
                <div className="why"><b>Why it matters:</b> {a.why}</div>
                <button className="act" style={{ border: 0, background: 'transparent', padding: 0, textAlign: 'left', cursor: 'pointer' }} onClick={() => navigate(a.go.page, a.go.params)}>
                  <LuArrowRight size={14} style={{ flex: 'none', marginTop: 2 }} /> {a.action}
                </button>
              </div>
            </div>
          )} />
        </Card>
      </div>

      <div className="grid g-main mt">
        <Card title="Procurement priorities" sub="Products needing procurement review, by risk" actions={<button className="btn sm" onClick={() => navigate('procurement')}>All recommendations <LuArrowRight /></button>} className="flush" >
          <div style={{ padding: '0 20px 6px' }} />
          <ScrollX className="table-wrap">
            <table className="t stack">
              <thead><tr><th style={{ paddingLeft: 20 }}>Product</th><th>Risk</th><th className="r hide-lg">Stock</th><th className="r">Days left</th><th className="r">Suggested qty</th><th>Order by</th><th className="r hide-sm" style={{ paddingRight: 20 }}>Est. cost</th></tr></thead>
              <tbody>
                {toBuy.slice(0, 6).map((r) => (
                  <tr key={r.productId} className="click" onClick={() => navigate('procurement', { product: r.productId })}>
                    <td style={{ paddingLeft: 20 }}><div className="pname">{r.product.name}</div><div className="psub">{r.product.strength}</div></td>
                    <td><RiskBadge risk={r.risk} /></td>
                    <td className="r num hide-lg">{fmtNum(r.stock.usable)}</td>
                    <td className="r num">{Math.floor(r.daysWithArrivals)}</td>
                    <td className="r num strong">{fmtNum(r.suggestedQty)}</td>
                    <td>{r.orderNow ? <Badge tone="red">Order now</Badge> : fmtDate(r.recommendedDate, false)}</td>
                    <td className="r num hide-sm" style={{ paddingRight: 20 }}>{fmtNaira(r.estCost, true)}</td>
                  </tr>
                ))}
                {!toBuy.length && <tr><td colSpan={7}><Empty title="Nothing to order">All products are above their reorder points.</Empty></td></tr>}
              </tbody>
            </table>
          </ScrollX>
        </Card>
        <NetworkCard />
      </div>

      <div className="grid g-2 mt">
        <RecentActivity />
        <Card title="Stock health by product" sub="Weeks of cover at the current forecast rate" actions={<button className="btn sm" onClick={() => navigate('inventory')}><LuPackage /> Inventory</button>}>
          <div className="col" style={{ gap: 10 }}>
            {[...recs].sort((a, b) => a.stock.usable / Math.max(1, a.weeklyForecast[0]) - b.stock.usable / Math.max(1, b.weeklyForecast[0])).slice(0, 7).map((r) => {
              const wk = r.stock.usable / Math.max(1, r.weeklyForecast[0]);
              const c = r.risk === 'critical' ? 'var(--red-500)' : r.risk === 'high' ? 'var(--amber-500)' : r.risk === 'watch' ? 'var(--blue-500)' : 'var(--teal-500)';
              return (
                <button key={r.productId} className="row" style={{ border: 0, background: 'transparent', padding: 0, textAlign: 'left', cursor: 'pointer' }} onClick={() => navigate('demand', { product: r.productId })}>
                  <span className="small semi" style={{ width: 'clamp(110px, 42%, 190px)', flex: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.product.name}</span>
                  <span className="bar" style={{ flex: 1 }}><i style={{ width: `${Math.min(100, (wk / 8) * 100)}%`, background: c }} /></span>
                  <span className="small num strong" style={{ width: 52, flex: 'none', textAlign: 'right' }}>{wk.toFixed(1)} wk</span>
                </button>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}

function NetworkCard() {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const me = facility(db, fid);
  const listingsBy = new Set(db.listings.filter((l) => l.status === 'Available').map((l) => l.facilityId));
  const pins: MapPin[] = db.facilities.filter((f) => f.participating).map((f) => ({
    facility: f, tone: f.id === fid ? 'me' : f.verified !== 'Verified' ? 'pending' : listingsBy.has(f.id) ? 'surplus' : 'other',
  }));
  const open = db.transfers.filter((t) => (t.requestingFacilityId === fid || t.supplyingFacilityId === fid) && !['Completed', 'Declined', 'Cancelled'].includes(t.status));
  return (
    <Card title="Resource network" sub={`${db.facilities.filter((f) => f.participating).length} participating facilities in Lagos`} actions={<button className="btn sm" onClick={() => navigate('network')}>Open <LuArrowRight /></button>}>
      <LagosMap pins={pins} height={230} />
      <div className="mt-sm">
        {open.slice(0, 3).map((t) => {
          const incoming = t.supplyingFacilityId === fid;
          const other = facility(db, incoming ? t.requestingFacilityId : t.supplyingFacilityId);
          return (
            <div key={t.id} className="list-row">
              <span className="act-ico" style={{ background: incoming ? 'var(--blue-bg)' : 'var(--teal-bg)', color: incoming ? 'var(--blue)' : 'var(--teal)' }}>{incoming ? <LuSend style={{ transform: 'scaleX(-1)' }} /> : <LuSend />}</span>
              <div className="meta"><b>{t.qty.toLocaleString()} × {db.products.find((p) => p.id === t.productId)!.name}</b><span>{incoming ? `Requested by ${other.short}` : `Requested from ${other.short}`} · {t.ref}</span></div>
              <Badge tone={t.status === 'Submitted' ? 'amber' : 'blue'}>{t.status}</Badge>
            </div>
          );
        })}
        {!open.length && <div className="small muted" style={{ padding: '8px 0' }}>No open requests. {me.short} can request eligible surplus from any verified facility.</div>}
      </div>
    </Card>
  );
}

function RecentActivity() {
  const { db, session } = useStore();
  const items = db.activity.filter((a) => a.facilityId === session!.facilityId).slice(0, 7);
  const icon = { inventory: <LuPackage />, procurement: <LuShoppingCart />, network: <LuNetwork />, intelligence: <LuBrainCircuit />, system: <LuSettings /> };
  return (
    <Card title="Recent activity" sub="Inventory updates, procurement decisions, requests and transfers">
      {items.map((a) => (
        <div key={a.id} className="list-row">
          <span className="act-ico">{icon[a.kind]}</span>
          <div className="meta"><b style={{ whiteSpace: 'normal' }}>{a.text}</b><span>{a.by} · {relTime(a.at)}</span></div>
        </div>
      ))}
      {!items.length && <Empty title="No activity yet" />}
    </Card>
  );
}

