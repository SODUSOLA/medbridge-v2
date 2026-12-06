import { useEffect, useMemo, useState } from 'react';
import {
  LuSearch, LuSnowflake, LuShoppingCart, LuNetwork, LuCheck, LuX, LuEye, LuDatabase, LuShieldCheck, LuRadar,
  LuInfo, LuArrowRight, LuFileText, LuRotateCcw,
} from 'react-icons/lu';
import { useStore, can } from '../store';
import { allRecommendations, assessSignal, completedHistory, facility, findMatches, recommend, signalChange, weekDates, type Recommendation } from '../lib/engine';
import { SOURCE_META, type SourceId } from '../lib/sources';
import { SourceChip, SourceChips, SourceIcon } from '../components/SourceChip';
import { addDays, fmtDate, fmtNaira, fmtNum, fmtPct, sum } from '../lib/util';
import { SIGNAL_MAPPING } from '../data/seed';
import { navigate } from '../router';
import { weatherSummary } from '../lib/live';
import { Badge, Card, Confidence, Empty, Notice, RiskBadge, Seg, ScrollX, ShowMore } from '../components/ui';
import { ForecastChart, ForecastLegend, Sparkline } from '../components/charts';

export function Demand({ params }: { params: Record<string, string> }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const recs = useMemo(() => allRecommendations(db, fid), [db, fid]);
  const [q, setQ] = useState('');
  const [risk, setRisk] = useState<'all' | 'risk' | 'trend'>('all');
  const [src, setSrc] = useState<SourceId | null>(null);
  const pid = params.product && recs.some((r) => r.productId === params.product) ? params.product : recs[0]?.productId;
  const rec = useMemo(() => (pid ? recommend(db, fid, pid) : null), [db, fid, pid]);

  const list = recs.filter((r) => `${r.product.name} ${r.product.category}`.toLowerCase().includes(q.toLowerCase()))
    .filter((r) => risk === 'all' || (risk === 'risk' ? r.risk === 'critical' || r.risk === 'high' : r.forecast.anomaly.direction === 'up'))
    .filter((r) => !src || r.drivers.includes(src));
  // Keep the selected product visible even when the list is collapsed.
  const i = list.findIndex((r) => r.productId === pid);
  const ordered = i >= 8 ? [list[i], ...list.filter((_, j) => j !== i)] : list;

  return (
    <div>
      <SourceInsights recs={recs} active={src} onPick={(id) => { setSrc((cur) => (cur === id ? null : id)); setRisk('all'); }} />
      <div className="grid mt demand-grid">
        <Card className="flush demand-list">
          <div style={{ padding: 16, borderBottom: '1px solid var(--line-2)' }}>
            <div className="search" style={{ width: '100%', display: 'flex' }}>
              <LuSearch size={16} />
              <input placeholder="Filter products" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter products" />
            </div>
            <div style={{ marginTop: 10 }}>
              <Seg value={risk} onChange={setRisk} options={[{ value: 'all', label: `All (${recs.length})` }, { value: 'risk', label: 'At risk' }, { value: 'trend', label: 'Rising' }]} label="Filter" />
            </div>
            {src && (
              <div className="row mt-sm" style={{ gap: 6 }}>
                <span className="xs muted">Flagged by</span><SourceChip id={src} full />
                <button className="btn xs ghost" onClick={() => setSrc(null)} aria-label="Clear source filter"><LuX /></button>
              </div>
            )}
          </div>
          <div style={{ padding: 8 }}>
            <ShowMore key={`${src}-${risk}-${q}`} items={ordered} initial={8} label="products" render={(r) => (
              <button key={r.productId} onClick={() => navigate('demand', { product: r.productId })} className="row"
                style={{ width: '100%', border: 0, textAlign: 'left', padding: '10px 10px', borderRadius: 14, background: r.productId === pid ? 'var(--teal-bg)' : 'transparent', cursor: 'pointer' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="small strong" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.product.name}</div>
                  <div className="row" style={{ gap: 6, marginTop: 3, flexWrap: 'wrap' }}>
                    <RiskBadge risk={r.risk} />
                    <span className="xs muted num">{r.daysWithArrivals >= 365 ? '365+' : Math.floor(r.daysWithArrivals)} d left</span>
                  </div>
                  {r.drivers.filter((d) => d !== 'forecast').length > 0 && <div style={{ marginTop: 5 }}><SourceChips ids={r.drivers.filter((d) => d !== 'forecast')} compact /></div>}
                </div>
                <Sparkline values={completedHistory(db, fid, r.productId).slice(-16)} width={84} height={30} color={r.forecast.anomaly.direction === 'up' ? '#D97706' : '#0D9488'} />
              </button>
            )} />
            {!list.length && <Empty title="No products match">{src ? 'No products are currently flagged by this source.' : undefined}</Empty>}
          </div>
        </Card>
        {rec ? <Detail rec={rec} /> : <Card><Empty title="Select a product" /></Card>}
      </div>
    </div>
  );
}

/* ----------------------- Intelligence by source ---------------------- */
function SourceInsights({ recs, active, onPick }: { recs: Recommendation[]; active: SourceId | null; onPick: (id: SourceId) => void }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const me = facility(db, fid);
  const cards = useMemo(() => {
    const flagged = (id: SourceId) => recs.filter((r) => r.drivers.includes(id)).length;
    const rising = recs.filter((r) => r.forecast.anomaly.direction === 'up' && r.forecast.anomaly.changePct > 0.1).sort((a, b) => b.forecast.anomaly.changePct - a.forecast.anomaly.changePct);
    const unusual = sum(recs.map((r) => r.forecast.anomaly.pointFlags.filter((x) => x >= r.forecast.history.length - 12).length));
    const next4v = sum(recs.map((r) => r.next4 * r.product.unitPrice));
    const last4v = sum(recs.map((r) => sum(r.forecast.history.slice(-4)) * r.product.unitPrice));
    const crit = recs.filter((r) => r.risk === 'critical').length;
    const high = recs.filter((r) => r.risk === 'high').length;
    const near = recs.filter((r) => r.stock.nearExpiry > 0).length;
    const expired = recs.filter((r) => r.stock.expired > 0).length;
    const noTime = recs.filter((r) => r.networkAdvised);
    const mine = new Set(recs.map((r) => r.productId));
    const oos = db.suppliers.flatMap((s) => s.catalogue.filter((c) => mine.has(c.productId) && c.availability === 'Out of stock'));
    const openPOs = db.pos.filter((p) => p.facilityId === fid && (p.status === 'Submitted' || p.status === 'Confirmed')).sort((a, b) => a.expectedAt.localeCompare(b.expectedAt));
    const assessed = db.signals.map((sg) => assessSignal(db, sg, fid));
    const supports = assessed.filter((a) => a.verdict === 'Supports demand review');
    const local = assessed.filter((a) => a.signal.state === me.state);
    const anyImported = db.signals.some((sg) => sg.origin === 'imported');
    const atRisk = recs.filter((r) => r.risk === 'critical' || r.risk === 'high');
    const matches = atRisk.flatMap((r) => findMatches(db, fid, r.productId, Math.max(1, r.suggestedQty)).filter((m) => m.eligible).map((m) => ({ r, m })));
    const nearest = [...matches].sort((a, b) => a.m.distanceKm - b.m.distanceKm)[0];
    const groups = [{ label: 'Respiratory', tag: 'respiratory' }, { label: 'Malaria', tag: 'malaria' }, { label: 'Diarrhoeal', tag: 'diarrhoeal' }];
    const seasonal = groups.map((g) => {
      const rs = recs.filter((r) => r.product.tags.includes(g.tag));
      const n = rs[0]?.forecast.history.length ?? 0;
      const fut = sum(rs.map((r) => sum(r.forecast.forecast.slice(0, 12))));
      const lastYear = sum(rs.map((r) => sum(r.forecast.history.slice(n - 52, n - 40))));
      return { label: g.label, change: lastYear > 0 ? fut / lastYear - 1 : 0 };
    }).sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
    const pl = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const ws = weatherSummary();
    return {
      consumption: {
        head: rising.length ? `${pl(rising.length, 'product')} rising` : 'Consumption stable',
        lines: [
          rising[0] ? `Fastest rise: ${rising[0].product.name} ${fmtPct(rising[0].forecast.anomaly.changePct, 0, true)} vs prior 12 weeks` : 'No product is up more than 10%',
          `Next 4 weeks ${fmtPct(last4v ? next4v / last4v - 1 : 0, 0, true)} by value vs last 4 · ${pl(unusual, 'unusual week')} this quarter`,
        ], count: flagged('consumption'), badge: 'Facility records',
      },
      inventory: {
        head: `${crit} critical · ${high} high risk`,
        lines: [`${pl(near, 'product')} with stock expiring ≤ ${db.settings[fid].nearExpiryDays} days`, expired ? `${pl(expired, 'product')} holding expired stock` : 'No expired stock on hand'],
        count: flagged('inventory'), badge: 'Facility records',
      },
      procurement: {
        head: noTime.length ? `${noTime.length} can’t be resupplied in time` : 'Suppliers can meet demand',
        lines: [
          noTime[0] ? `${noTime[0].product.name}: fastest delivery ${noTime[0].leadDays} d vs ~${Math.floor(noTime[0].daysWithArrivals)} d of stock` : 'All lead times fit within stock cover',
          `${pl(oos.length, 'supplier item')} out of stock · ${pl(openPOs.length, 'open PO')}${openPOs[0] ? `, next ${fmtDate(openPOs[0].expectedAt, false)}` : ''}`,
        ], count: flagged('procurement'), badge: 'POs & suppliers',
      },
      signal: {
        head: supports.length ? `${pl(supports.length, 'signal')} support a review` : 'No signal needs action',
        lines: [
          supports[0] ? `${supports[0].signal.disease}, ${supports[0].signal.state} ${fmtPct(signalChange(supports[0].signal), 0, true)} → ${supports[0].products.slice(0, 3).map((p) => p.name.split(' ')[0]).join(', ')}` : `${pl(local.length, 'signal')} in ${me.state}; none matched by rising use here`,
          `${db.signals.length} signals tracked · context, not proof of demand`,
        ], count: flagged('signal'), badge: anyImported ? 'Imported' : 'Demo values',
      },
      network: {
        head: `${matches.length} eligible match${matches.length === 1 ? '' : 'es'}`,
        lines: [
          nearest ? `Nearest: ${nearest.m.facility.short}, ${nearest.m.distanceKm.toFixed(1)} km (${nearest.r.product.name.split(' ')[0]})` : 'No eligible surplus for at-risk products',
          `${db.listings.filter((l) => l.status === 'Available' && l.facilityId !== fid).length} active listings across ${db.facilities.filter((f) => f.participating && f.id !== fid).length} facilities`,
        ], count: flagged('network'), badge: 'Live listings',
      },
      weather: ws ? {
        head: `Rain ${ws.rain14.toFixed(0)} mm in 14 days${ws.rainChange != null ? ` (${fmtPct(ws.rainChange, 0, true)} vs last year)` : ''}`,
        lines: [
          `${ws.next7 != null ? `Next 7 days: ${ws.next7.toFixed(0)} mm forecast · ` : ''}avg ${ws.temp7.toFixed(1)} °C · ${seasonal[0] ? `${seasonal[0].label} ${fmtPct(seasonal[0].change, 0, true)} next 12 wk` : 'no seasonal shift'}`,
          `NASA POWER to ${ws.nasaLastDate ?? ws.lastDate}${ws.next7 != null ? ' · Open-Meteo for latest days' : ''} · regression model input`,
        ],
        count: 0, badge: 'Live',
      } : {
        head: seasonal[0] ? `${seasonal[0].label} ${fmtPct(seasonal[0].change, 0, true)} next 12 wk` : 'No seasonal shift',
        lines: [`Vs same weeks last year (seasonal model on consumption) · ${seasonal.slice(1).map((x) => `${x.label} ${fmtPct(x.change, 0, true)}`).join(' · ')}`, 'NASA POWER rainfall/temperature not connected yet'],
        count: 0, badge: 'Not connected',
      },
    } as Record<SourceId, { head: string; lines: string[]; count: number; badge: string }>;
  }, [db, fid, recs, me]);

  const order: SourceId[] = ['consumption', 'inventory', 'procurement', 'signal', 'network', 'weather'];
  const tone = (b: string): 'teal' | 'violet' | 'grey' | 'blue' => (b === 'Demo values' ? 'violet' : b === 'Not connected' ? 'grey' : b === 'Live listings' ? 'blue' : 'teal');
  return (
    <div>
      <div className="row wrap" style={{ marginBottom: 10, justifyContent: 'space-between' }}>
        <div>
          <h3 style={{ fontSize: 16, fontWeight: 800 }}>Intelligence by source</h3>
          <div className="small muted">What each data source is telling {me.short} right now. Select a card to see the products it flags.</div>
        </div>
        <button className="btn sm" onClick={() => navigate('settings', { tab: 'data' })}><LuDatabase /> Data sources</button>
      </div>
      <div className="src-grid">
        {order.map((id) => {
          const c = cards[id];
          const m = SOURCE_META[id];
          const clickable = id !== 'weather';
          return (
            <button key={id} className={`src-card ${active === id ? 'on' : ''}`} onClick={() => (clickable ? onPick(id) : navigate('settings', { tab: 'data' }))} aria-pressed={clickable ? active === id : undefined}>
              <div className="row" style={{ gap: 8, width: '100%' }}>
                <span className={`src-ico src-${m.tone}`}><SourceIcon id={id} /></span>
                <span className="small strong" style={{ flex: 1, minWidth: 0 }}>{m.label}</span>
                <Badge tone={tone(c.badge)}>{c.badge}</Badge>
              </div>
              <div className="src-head">{c.head}</div>
              {c.lines.map((l, k) => <div key={k} className="src-line">{l}</div>)}
              <div className="src-foot">
                {clickable ? <>{c.count} product{c.count === 1 ? '' : 's'} flagged by this source <LuArrowRight size={13} /></> : <>{c.badge === 'Live' ? 'View data sources' : 'Import weather data'} <LuArrowRight size={13} /></>}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Detail({ rec }: { rec: Recommendation }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const dates = weekDates(db);
  const [view, setView] = useState<'weekly' | 'monthly'>('weekly');
  const [showTest, setShowTest] = useState(true);
  const [scenarioPct, setScenarioPct] = useState(0);
  useEffect(() => setScenarioPct(0), [rec.productId]);
  const f = rec.forecast;
  const p = rec.product;
  const u = p.unit + (p.unit.endsWith('s') ? '' : 's');
  const n = f.history.length;
  const fcDates = [...dates.slice(0, n), ...Array.from({ length: f.forecast.length }, (_, i) => addDays(dates[n], i * 7))];
  const scenario = scenarioPct > 0 ? f.forecast.map((v) => v * (1 + scenarioPct / 100)) : null;
  const firstWeek = dates[0];
  const lastWeek = dates[n - 1];

  return (
    <>
    <div className="col demand-top" style={{ gap: 18, minWidth: 0 }}>
      <Card>
        <div className="row-top wrap" style={{ gap: 14 }}>
          <div style={{ flex: 1, minWidth: 240 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              <h2 style={{ fontSize: 22, fontWeight: 800 }}>{p.name}</h2>
              <RiskBadge risk={rec.risk} />
              {p.coldChain && <Badge tone="blue" icon={<LuSnowflake />}>Cold chain</Badge>}
            </div>
            <div className="muted small" style={{ marginTop: 2 }}>{p.strength} · {p.category} · unit: {p.unit}</div>
            {rec.drivers.length > 0 && <div style={{ marginTop: 8 }}><SourceChips ids={rec.drivers} lead={rec.risk === 'ok' ? 'Watch from' : 'Flagged by'} full /></div>}
          </div>
          <div className="row wrap">
            <button className="btn" onClick={() => navigate('inventory', { product: p.id })}>View stock</button>
            {rec.networkAdvised && <button className="btn teal" onClick={() => navigate('network', { tab: 'find', product: p.id, qty: String(Math.max(rec.suggestedQty, Math.ceil(rec.dailyRate * 14))) })}><LuNetwork /> Find in network</button>}
            <button className="btn primary" onClick={() => navigate('procurement', { product: p.id })}><LuShoppingCart /> Procurement</button>
          </div>
        </div>
        <div className="grid mt" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
          <div className="stat"><div className="l">Current usable stock</div><div className="v num">{fmtNum(rec.stock.usable)}</div><div className="s">{u}{rec.stock.expired ? ` · ${rec.stock.expired} expired` : ''}</div></div>
          <div className="stat"><div className="l">Avg weekly use (8 wk)</div><div className="v num">{fmtNum(rec.avgWeekly)}</div><div className="s" style={{ color: f.anomaly.direction === 'up' ? 'var(--amber)' : undefined }}>{fmtPct(f.anomaly.changePct, 0, true)} vs prior 12 wk</div></div>
          <div className="stat"><div className="l">Forecast next 4 wk</div><div className="v num">{fmtNum(rec.next4)}</div><div className="s">{u}</div></div>
          <div className="stat"><div className="l">Days until stockout</div><div className="v num" style={{ color: rec.risk === 'critical' ? 'var(--red)' : rec.risk === 'high' ? 'var(--amber)' : undefined }}>{rec.daysWithArrivals >= 365 ? '365+' : Math.floor(rec.daysWithArrivals)}</div><div className="s">{rec.onOrder ? `incl. ${fmtNum(rec.onOrder)} incoming` : 'no stock incoming'}</div></div>
          <div className="stat"><div className="l">Supplier lead time</div><div className="v num">{rec.leadDays} d</div><div className="s" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rec.supplier?.name ?? '—'}</div></div>
        </div>
      </Card>

      <Card
        title="Consumption and forecast"
        sub={<>Source: {db.sources.find((s) => s.id === 'hosp')!.status === 'Imported' ? 'imported hospital records' : 'synthetic hospital consumption (demo)'} · {n} completed weeks, {fmtDate(firstWeek)} – {fmtDate(addDays(lastWeek, 6))} · forecast horizon {f.forecast.length} weeks</>}
        actions={<>
          <label className="row small semi" style={{ gap: 6, cursor: 'pointer' }}><input type="checkbox" checked={showTest} onChange={(e) => setShowTest(e.target.checked)} style={{ accentColor: 'var(--teal)' }} /> Show holdout test</label>
          <Seg value={view} onChange={setView} options={[{ value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }]} />
        </>}
      >
        <ForecastChart dates={fcDates} history={f.history} forecast={f.forecast} lower={f.lower80} upper={f.upper80}
          testStart={showTest ? f.trainWeeks : undefined} testPred={showTest ? f.testPred : undefined}
          anomalies={f.anomaly.pointFlags} scenario={scenario} view={view} showWeeks={view === 'weekly' ? 52 : 104} height={300} />
        <div className="mt-sm"><ForecastLegend test={showTest} scenario={!!scenario} anomalies={f.anomaly.pointFlags.length > 0} /></div>
        {rec.signals.length > 0 && (
          <div className="notice grey mt">
            <LuRadar size={16} />
            <div style={{ flex: 1 }}>
              <b>Signal scenario (what-if).</b> A related public-health signal exists. Explore how a demand uplift would change the forecast. The scenario is <b>not</b> applied to the recommendation; it is for discussion only.
              <div className="row wrap mt-sm" style={{ gap: 12 }}>
                <input type="range" min={0} max={50} step={5} value={scenarioPct} onChange={(e) => setScenarioPct(Number(e.target.value))} style={{ flex: '1 1 140px', minWidth: 0, accentColor: '#7C3AED' }} aria-label="Scenario uplift" />
                <span className="strong num nowrap">+{scenarioPct}% · {fmtNum(sum((scenario ?? f.forecast).slice(0, 4)))} / 4 wk</span>
              </div>
            </div>
          </div>
        )}
      </Card>

    </div>
      <div className="demand-bottom">
        <RecommendationCard rec={rec} />
          <Card title="Model selection" sub="Time-based train/test split · no future data used">
            <ScrollX className="table-wrap">
              <table className="t stack">
                <thead><tr><th>Model</th><th className="r">MAPE</th><th className="r">MAE</th><th className="r">RMSE</th></tr></thead>
                <tbody>
                  {f.candidates.map((c) => (
                    <tr key={c.model} className={c.model === f.model ? 'sel' : ''}>
                      <td><div className="semi">{c.name}</div>{c.model === f.model && <div style={{ marginTop: 4 }}><Badge tone="teal" icon={<LuCheck />}>Selected</Badge></div>}</td>
                      <td className="r num">{c.holdout ? fmtPct(c.holdout.mape, 1) : '—'}</td>
                      <td className="r num">{c.holdout ? fmtNum(c.holdout.mae, 1) : '—'}</td>
                      <td className="r num">{c.holdout ? fmtNum(c.holdout.rmse, 1) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollX>
            <div className="divider" />
            <dl className="kv">
              <dt>Training window</dt><dd>Weeks 1–{f.trainWeeks} ({fmtDate(dates[0], false)} – {fmtDate(dates[f.trainWeeks - 1])})</dd>
              <dt>Holdout test</dt><dd>Weeks {f.trainWeeks + 1}–{n} ({f.testWeeks} weeks)</dd>
              <dt>How it works</dt><dd>{modelPlain(f.model)}</dd>
              {f.model === 'reg' && (
                <>
                  <dt>What drives it</dt>
                  <dd>
                    <div className="col" style={{ gap: 6, alignItems: 'flex-end' }}>
                      {regDrivers(f.params).map((d) => (
                        <div key={d.label} className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                          <span>{d.label}</span>
                          <Badge tone={d.level === 'Strong' ? 'teal' : d.level === 'Moderate' ? 'amber' : 'grey'}>{d.level}</Badge>
                        </div>
                      ))}
                    </div>
                  </dd>
                  {f.params['R²'] != null && <><dt>Fit to past demand</dt><dd>Explains about {Math.round(f.params['R²'] * 100)}% of week-to-week changes</dd></>}
                </>
              )}
              <dt>Residual SD</dt><dd className="num">{fmtNum(f.residualSd, 1)} {u}/wk</dd>
              <dt>Prediction range</dt><dd>80% and 95% (approx.)</dd>
            </dl>
            <Notice tone="grey"><span className="small">{f.explanation}</span></Notice>
          </Card>
          <SignalsCard rec={rec} />
      </div>
    </>
  );
}

/** Plain-language description of each forecasting model (no formulas). */
function modelPlain(id: string): string {
  switch (id) {
    case 'ma': return 'Uses the average of the last 8 weeks.';
    case 'ses': return 'Smooths recent weeks, giving the latest weeks the most weight.';
    case 'holt': return 'Follows the recent upward or downward trend, easing it off over time.';
    case 'hw': return 'Repeats last year’s seasonal pattern on top of the current level and trend.';
    case 'reg': return 'Learns from recent demand, the time of year and live Lagos weather.';
    default: return '';
  }
}

/** Turns the regression's weights into a short ranked list of what influences the forecast. */
function regDrivers(p: Record<string, number>): { label: string; level: 'Strong' | 'Moderate' | 'Weak' }[] {
  const a = (k: string) => Math.abs(p[`β_${k}`] ?? 0);
  const groups = [
    { label: 'Recent weeks’ demand', w: a('lag1') + a('avg4') },
    { label: 'Time of year', w: Math.hypot(a('sin52'), a('cos52')) },
    ...(p['β_rain'] != null ? [{ label: 'Rainfall', w: a('rain') + a('rainLag1') }, { label: 'Temperature', w: a('temp') }] : []),
  ];
  const max = Math.max(...groups.map((g) => g.w), 1e-9);
  return groups
    .sort((x, y) => y.w - x.w)
    .map((g) => ({ label: g.label, level: g.w / max > 0.6 ? 'Strong' : g.w / max > 0.25 ? 'Moderate' : 'Weak' }));
}

function RecommendationCard({ rec }: { rec: Recommendation }) {
  const { db, session, actions } = useStore();
  const fid = session!.facilityId;
  const key = `${fid}:${rec.productId}`;
  const decision = db.decisions[key];
  const allowed = can(session!.role, 'procurement.approve');
  const [note, setNote] = useState('');
  const p = rec.product;
  const u = p.unit + (p.unit.endsWith('s') ? '' : 's');
  const hist = completedHistory(db, fid, rec.productId);

  const approve = () => {
    actions.decide(fid, rec.productId, 'approved', note || undefined);
    if (rec.supplier && rec.suggestedQty > 0) {
      const opts = db.suppliers.map((s) => s.catalogue.find((c) => c.productId === rec.productId)?.price ?? 0).filter(Boolean);
      const po = actions.createPO(fid, rec.supplier.id, [{ productId: rec.productId, qty: rec.suggestedQty, unitPrice: rec.supplierItem!.price }], { fromRecommendation: true, benchmarkTotal: Math.max(...opts) * rec.suggestedQty });
      if (po) setTimeout(() => navigate('procurement', { tab: 'orders', po: po.id }), 50);
    }
  };

  return (
    <Card title="Intelligence recommendation" sub="Explainable · requires human approval" actions={<Confidence level={rec.confidence} />}>
      {rec.suggestedQty > 0 ? (
        <div className="card dark" style={{ padding: 18, borderRadius: 18 }}>
          <div className="small" style={{ color: '#9FB0CC', fontWeight: 600 }}>Suggested procurement</div>
          <div className="row wrap" style={{ alignItems: 'baseline', gap: 8, marginTop: 4 }}>
            <span style={{ fontSize: 34, fontWeight: 800, letterSpacing: '-0.03em' }} className="num">{fmtNum(rec.suggestedQty)}</span>
            <span style={{ color: '#C9D4E7' }}>{u}</span>
            <span style={{ marginLeft: 'auto' }}>{rec.orderNow ? <Badge tone="red">Order now</Badge> : <Badge tone="teal">Order by {fmtDate(rec.recommendedDate, false)}</Badge>}</span>
          </div>
          <div className="small" style={{ color: '#C9D4E7', marginTop: 6 }}>
            {rec.supplier ? <>{rec.supplier.name} · ₦{fmtNum(rec.supplierItem!.price)}/{p.unit} · ≈ {fmtNaira(rec.estCost)}</> : 'No supplier currently has this item.'}
          </div>
        </div>
      ) : (
        <Notice tone="good">No order needed now. Stock plus incoming covers lead time, review period and safety stock. Next review around <b>{fmtDate(rec.recommendedDate)}</b>.</Notice>
      )}

      <dl className="kv mt">
        <dt>Product</dt><dd>{p.name}<div className="xs muted" style={{ fontWeight: 500 }}>{p.strength}</div></dd>
        <dt>Current usable stock</dt><dd className="num">{fmtNum(rec.stock.usable)} {u}</dd>
        <dt>Historical consumption</dt><dd className="num">{fmtNum(sum(hist.slice(-12)))} in last 12 wk</dd>
        <dt>Forecast consumption</dt><dd className="num">{fmtNum(rec.next4)} next 4 wk</dd>
        <dt>Estimated days until stockout</dt><dd className="num">{rec.daysWithArrivals >= 365 ? '365+' : Math.floor(rec.daysWithArrivals)} days</dd>
        <dt>Supplier lead time</dt><dd className="num">{rec.leadDays} days</dd>
        <dt>Safety stock ({Math.round(db.settings[fid].serviceLevel * 100)}% service)</dt><dd className="num">{fmtNum(rec.safetyStock)} {u}</dd>
        <dt>Reorder point</dt><dd className="num">{fmtNum(rec.reorderPoint)} {u}</dd>
        <dt>Recommended procurement date</dt><dd>{rec.suggestedQty > 0 ? (rec.orderNow ? 'Today' : fmtDate(rec.recommendedDate)) : '—'}</dd>
      </dl>
      <div className="divider" />
      <div className="small strong">Supporting evidence</div>
      <ul className="ev-list">{rec.evidence.map((e, i) => <li key={i}><SourceChip id={e.source} /><span>{e.text}</span></li>)}</ul>
      <div className="small muted mt-sm"><LuInfo size={13} style={{ verticalAlign: -2 }} /> {rec.confidenceNote}</div>
      <div className="divider" />
      {decision ? (
        <div className="row wrap">
          <Badge tone={decision.status === 'approved' ? 'teal' : decision.status === 'dismissed' ? 'grey' : 'amber'}>
            {decision.status === 'approved' ? 'Approved' : decision.status === 'dismissed' ? 'Dismissed' : 'Under review'}
          </Badge>
          <span className="small muted">by {decision.by} · {fmtDate(decision.at)}{decision.note ? ` · “${decision.note}”` : ''}</span>
          <span className="spacer" />
          {decision.status === 'approved' && <button className="btn sm" onClick={() => navigate('procurement', { tab: 'orders' })}><LuFileText /> Purchase orders</button>}
          {allowed && <button className="btn sm ghost" onClick={() => actions.clearDecision(fid, rec.productId)}><LuRotateCcw /> Reopen</button>}
        </div>
      ) : allowed ? (
        <>
          <input className="input" placeholder="Optional note for the audit trail" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Decision note" />
          <div className="row wrap mt-sm">
            <button className="btn primary" onClick={approve} disabled={rec.suggestedQty <= 0}><LuCheck /> Approve & draft PO</button>
            <button className="btn" onClick={() => actions.decide(fid, rec.productId, 'review', note || undefined)}><LuEye /> Mark for review</button>
            <button className="btn ghost" onClick={() => actions.decide(fid, rec.productId, 'dismissed', note || undefined)}><LuX /> Dismiss</button>
          </div>
          <div className="xs muted mt-sm">Approving creates a draft purchase order. Nothing is sent to a supplier until a procurement officer submits it.</div>
        </>
      ) : (
        <Notice tone="grey"><LuShieldCheck size={14} style={{ verticalAlign: -2 }} /> Your role can view recommendations. A procurement officer or administrator approves them.</Notice>
      )}
    </Card>
  );
}

function SignalsCard({ rec }: { rec: Recommendation }) {
  const { db } = useStore();
  const mapped = db.signals.filter((s) => (SIGNAL_MAPPING[s.disease]?.groups ?? []).some((g) => rec.product.tags.includes(g)));
  return (
    <Card title="External signals" sub="Public-health context mapped to this product" actions={<button className="btn sm" onClick={() => navigate('signals')}>All signals <LuArrowRight /></button>}>
      {!mapped.length && <Empty title="No mapped signals" icon={<LuDatabase size={22} />}>No current public-health signal is mapped to {rec.product.category.toLowerCase()} commodities.</Empty>}
      {rec.signals.map((a) => (
        <div key={a.signal.id} className="alert-item" style={{ marginBottom: 10 }}>
          <div className="alert-ico" style={{ background: a.verdict === 'Supports demand review' ? 'var(--amber-bg)' : 'var(--soft)', color: a.verdict === 'Supports demand review' ? 'var(--amber)' : 'var(--ink-2)' }}><LuRadar /></div>
          <div style={{ flex: 1 }}>
            <div className="row wrap" style={{ gap: 6 }}>
              <h4>{a.signal.disease} · {a.signal.state}</h4>
              <Badge tone={a.verdict === 'Supports demand review' ? 'amber' : 'grey'}>{a.verdict}</Badge>
              {a.signal.origin === 'demo' && <Badge tone="violet">Demo values</Badge>}
            </div>
            <div className="why">{a.signal.measure}: {a.signal.previous} → {a.signal.current} ({a.signal.prevPeriod} → {a.signal.period})</div>
            <div className="why" style={{ marginTop: 4 }}>{a.detail}</div>
          </div>
        </div>
      ))}
      {mapped.filter((s) => !rec.signals.some((a) => a.signal.id === s.id)).length > 0 && (
        <div className="xs muted">{mapped.filter((s) => !rec.signals.some((a) => a.signal.id === s.id)).length} mapped signal(s) are outside {db.facilities.find((f) => f.id === 'eko') ? 'this state' : ''} and shown on the Signals page only.</div>
      )}
      <div className="xs muted mt-sm">Mapping: {rec.product.tags.join(', ') || 'none'} · demonstration mapping that requires clinical review before production use.</div>
    </Card>
  );
}

