import { useEffect, useMemo, useState } from 'react';
import {
  LuSearch, LuSnowflake, LuShoppingCart, LuNetwork, LuCheck, LuX, LuEye, LuDatabase, LuShieldCheck, LuSparkles, LuRadar,
  LuInfo, LuArrowRight, LuFileText, LuRotateCcw,
} from 'react-icons/lu';
import { useStore, can } from '../store';
import { allRecommendations, completedHistory, recommend, weekDates, type Recommendation } from '../lib/engine';
import { addDays, fmtDate, fmtNaira, fmtNum, fmtPct, sum } from '../lib/util';
import { SIGNAL_MAPPING } from '../data/seed';
import { navigate } from '../router';
import { Badge, Card, Confidence, Empty, Notice, RiskBadge, Seg } from '../components/ui';
import { ForecastChart, ForecastLegend, Sparkline } from '../components/charts';

export function Demand({ params }: { params: Record<string, string> }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const recs = useMemo(() => allRecommendations(db, fid), [db, fid]);
  const [q, setQ] = useState('');
  const [risk, setRisk] = useState<'all' | 'risk' | 'trend'>('all');
  const pid = params.product && recs.some((r) => r.productId === params.product) ? params.product : recs[0]?.productId;
  const rec = useMemo(() => (pid ? recommend(db, fid, pid) : null), [db, fid, pid]);

  const list = recs.filter((r) => `${r.product.name} ${r.product.category}`.toLowerCase().includes(q.toLowerCase()))
    .filter((r) => risk === 'all' || (risk === 'risk' ? r.risk === 'critical' || r.risk === 'high' : r.forecast.anomaly.direction === 'up'));

  return (
    <div>
      <Pipeline />
      <div className="grid mt" style={{ gridTemplateColumns: 'minmax(0, 330px) minmax(0, 1fr)', alignItems: 'start' }} data-demand-grid>
        <Card className="flush demand-list" >
          <div style={{ padding: 16, borderBottom: '1px solid var(--line-2)' }}>
            <div className="search" style={{ width: '100%', display: 'flex' }}>
              <LuSearch size={16} />
              <input placeholder="Filter products" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter products" />
            </div>
            <div style={{ marginTop: 10 }}>
              <Seg value={risk} onChange={setRisk} options={[{ value: 'all', label: `All (${recs.length})` }, { value: 'risk', label: 'At risk' }, { value: 'trend', label: 'Rising' }]} label="Filter" />
            </div>
          </div>
          <div style={{ maxHeight: 'calc(100vh - 260px)', overflow: 'auto', padding: 8 }}>
            {list.map((r) => (
              <button key={r.productId} onClick={() => navigate('demand', { product: r.productId })} className="row"
                style={{ width: '100%', border: 0, textAlign: 'left', padding: '10px 10px', borderRadius: 14, background: r.productId === pid ? 'var(--teal-bg)' : 'transparent', cursor: 'pointer' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="small strong" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.product.name}</div>
                  <div className="row" style={{ gap: 6, marginTop: 3 }}>
                    <RiskBadge risk={r.risk} />
                    <span className="xs muted num">{r.daysWithArrivals >= 365 ? '365+' : Math.floor(r.daysWithArrivals)} d left</span>
                  </div>
                </div>
                <Sparkline values={completedHistory(db, fid, r.productId).slice(-16)} width={84} height={30} color={r.forecast.anomaly.direction === 'up' ? '#D97706' : '#0D9488'} />
              </button>
            ))}
            {!list.length && <Empty title="No products match" />}
          </div>
        </Card>
        {rec ? <Detail rec={rec} /> : <Card><Empty title="Select a product" /></Card>}
      </div>
      <style>{`@media (min-width: 1081px){ .demand-list{ position: sticky; top: 16px; } } @media (max-width: 1080px){ [data-demand-grid]{ grid-template-columns: minmax(0,1fr) !important; } .demand-list > div:last-child{ max-height: 260px !important; } }`}</style>
    </div>
  );
}

function Pipeline() {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const stats = useMemo(() => {
    const series = Object.values(db.consumption[fid] ?? {});
    const points = sum(series.map((s) => s.length - 1));
    const invalid = sum(series.map((s) => s.slice(0, -1).filter((v) => !isFinite(v) || v < 0).length));
    const recs = allRecommendations(db, fid);
    const anomalies = sum(recs.map((r) => r.forecast.anomaly.pointFlags.length));
    return { products: series.length, points, invalid, anomalies, recs: recs.filter((r) => r.suggestedQty > 0).length, signals: db.signals.length };
  }, [db, fid]);
  const steps = [
    { t: 'Collect', d: `${fmtNum(stats.points)} weekly records · ${stats.signals} signals` },
    { t: 'Validate & clean', d: `${stats.invalid} invalid values` },
    { t: 'Standardise', d: 'ISO weeks · state names · units' },
    { t: 'Analyse patterns', d: 'Trend + 52-week seasonality' },
    { t: 'Detect changes', d: `${stats.anomalies} unusual weeks flagged` },
    { t: 'Forecast', d: `${stats.products} products · 4 models compared` },
    { t: 'Estimate demand', d: 'Lead time + review period' },
    { t: 'Recommend', d: `${stats.recs} explained recommendations` },
  ];
  return (
    <div className="card" style={{ padding: '14px 18px' }}>
      <div className="row" style={{ marginBottom: 10 }}>
        <LuSparkles size={16} className="muted" />
        <b className="small">Intelligence pipeline</b>
        <span className="xs muted">Runs in the browser on this facility’s records. Last run: just now</span>
      </div>
      <div className="pipeline-grid">
        {steps.map((s, i) => (
          <div key={s.t} className="stat" style={{ padding: '10px 12px', position: 'relative' }}>
            <div className="row" style={{ gap: 6 }}><span className="badge b-teal" style={{ padding: '1px 7px' }}>{i + 1}</span><span className="small strong">{s.t}</span></div>
            <div className="xs muted" style={{ marginTop: 4 }}>{s.d}</div>
          </div>
        ))}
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
    <div className="col" style={{ gap: 18, minWidth: 0 }}>
      <Card>
        <div className="row-top wrap" style={{ gap: 14 }}>
          <div style={{ flex: 1, minWidth: 240 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              <h2 style={{ fontSize: 22, fontWeight: 800 }}>{p.name}</h2>
              <RiskBadge risk={rec.risk} />
              {p.coldChain && <Badge tone="blue" icon={<LuSnowflake />}>Cold chain</Badge>}
            </div>
            <div className="muted small" style={{ marginTop: 2 }}>{p.strength} · {p.category} · unit: {p.unit}</div>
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

      <div className="grid g-2 g-detail">
        <RecommendationCard rec={rec} />
        <div className="col" style={{ gap: 18 }}>
          <Card title="Model selection" sub="Time-based train/test split · no future data used">
            <div className="table-wrap">
              <table className="t stack">
                <thead><tr><th>Model</th><th className="r">MAPE</th><th className="r">MAE</th><th className="r">RMSE</th></tr></thead>
                <tbody>
                  {f.candidates.map((c) => (
                    <tr key={c.model} className={c.model === f.model ? 'sel' : ''}>
                      <td><span className="semi">{c.name}</span>{c.model === f.model && <> <Badge tone="teal" icon={<LuCheck />}>Selected</Badge></>}</td>
                      <td className="r num">{c.holdout ? fmtPct(c.holdout.mape, 1) : '—'}</td>
                      <td className="r num">{c.holdout ? fmtNum(c.holdout.mae, 1) : '—'}</td>
                      <td className="r num">{c.holdout ? fmtNum(c.holdout.rmse, 1) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="divider" />
            <dl className="kv">
              <dt>Training window</dt><dd>Weeks 1–{f.trainWeeks} ({fmtDate(dates[0], false)} – {fmtDate(dates[f.trainWeeks - 1])})</dd>
              <dt>Holdout test</dt><dd>Weeks {f.trainWeeks + 1}–{n} ({f.testWeeks} weeks)</dd>
              <dt>Parameters</dt><dd className="num">{Object.entries(f.params).map(([k, v]) => `${k}=${v}`).join(', ')}</dd>
              <dt>Residual SD</dt><dd className="num">{fmtNum(f.residualSd, 1)} {u}/wk</dd>
              <dt>Prediction range</dt><dd>80% and 95% (approx.)</dd>
            </dl>
            <Notice tone="grey"><span className="small">{f.explanation}</span></Notice>
          </Card>
          <SignalsCard rec={rec} />
        </div>
      </div>
    </div>
  );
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
        <dt>Product</dt><dd>{p.name} ({p.strength})</dd>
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
      <ul className="evidence">{rec.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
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

