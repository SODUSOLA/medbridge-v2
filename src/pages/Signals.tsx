import { useMemo, useState } from 'react';
import { LuUpload, LuArrowRight, LuTrendingUp, LuTrendingDown, LuMinus, LuDatabase, LuExternalLink, LuInfo } from 'react-icons/lu';
import { useStore, can } from '../store';
import { assessSignal, completedHistory, forecastFor, signalChange } from '../lib/engine';
import { fmtDate, fmtPct } from '../lib/util';
import { SIGNAL_MAPPING } from '../data/seed';
import { navigate } from '../router';
import { Badge, Card, Empty, Notice } from '../components/ui';
import { NigeriaMap } from '../components/maps';
import { Sparkline } from '../components/charts';
import { ImportModal } from '../components/ImportModal';

export function Signals({ params }: { params: Record<string, string> }) {
  const { db, session } = useStore();
  const fid = session!.facilityId;
  const [disease, setDisease] = useState('all');
  const [state, setState] = useState('all');
  const [period, setPeriod] = useState('all');
  const [sev, setSev] = useState('all');
  const [sel, setSel] = useState<string | null>(params.signal ?? null);
  const [importing, setImporting] = useState(false);
  const diseases = [...new Set(db.signals.map((s) => s.disease))].sort();
  const states = [...new Set(db.signals.map((s) => s.state))].sort();
  const periods = [...new Set(db.signals.map((s) => s.period))];
  const list = db.signals.filter((s) => (disease === 'all' || s.disease === disease) && (state === 'all' || s.state === state) && (period === 'all' || s.period === period) && (sev === 'all' || s.severity === sev));
  const assessments = useMemo(() => new Map(db.signals.map((s) => [s.id, assessSignal(db, s, fid)])), [db, fid]);
  const selected = db.signals.find((s) => s.id === sel) ?? list.find((s) => assessments.get(s.id)?.verdict === 'Supports demand review') ?? list[0];
  const a = selected ? assessments.get(selected.id)! : null;
  const ncdc = db.sources.find((s) => s.id === 'ncdc')!;

  return (
    <div>
      <Notice tone="warn">
        <b>Reported statistics vs MedBridge outputs.</b> Case counts below are reported surveillance figures as entered or imported, shown with their source and reporting period.{' '}
        {db.signals.some((s) => s.origin === 'demo') && <>Rows marked <b>Demo values</b> are illustrative, not official NCDC statistics. </>}
        MedBridge never forecasts case counts. It only assesses whether a signal justifies a <i>demand review</i>, and a disease trend is never treated as proof that a medication must be bought.
      </Notice>

      <div className="row wrap mt toolbar" style={{ gap: 10 }}>
        <select className="select sm" style={{ width: 190 }} value={disease} onChange={(e) => setDisease(e.target.value)} aria-label="Disease"><option value="all">All diseases</option>{diseases.map((d) => <option key={d}>{d}</option>)}</select>
        <select className="select sm" style={{ width: 150 }} value={state} onChange={(e) => setState(e.target.value)} aria-label="State"><option value="all">All states</option>{states.map((d) => <option key={d}>{d}</option>)}</select>
        <select className="select sm" style={{ width: 190 }} value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Reporting period"><option value="all">All reporting periods</option>{periods.map((d) => <option key={d}>{d}</option>)}</select>
        <select className="select sm" style={{ width: 150 }} value={sev} onChange={(e) => setSev(e.target.value)} aria-label="Severity"><option value="all">All severities</option><option>High</option><option>Moderate</option><option>Low</option></select>
        <span className="spacer" />
        {can(session!.role, 'data.import') && <button className="btn sm" onClick={() => setImporting(true)}><LuUpload /> Import surveillance data</button>}
      </div>

      <div className="grid g-main mt">
        <Card title="Signal map" sub={`${list.length} signals · circle size shows reported cases`}>
          <NigeriaMap signals={list} height={400} selected={selected?.id} onSelect={(s) => setSel(s.id)} />
        </Card>
        <Card title={selected ? `${selected.disease} · ${selected.state}` : 'Signal detail'} sub={selected ? `${selected.period} · reported ${fmtDate(selected.reportDate)}` : undefined}
          actions={selected && <Badge tone={selected.severity === 'High' ? 'red' : selected.severity === 'Moderate' ? 'amber' : 'teal'}>{selected.severity} severity</Badge>}>
          {!selected || !a ? <Empty title="No signals match these filters" /> : (
            <>
              <div className="grid g-3" style={{ gap: 10 }}>
                <div className="stat"><div className="l">{selected.prevPeriod}</div><div className="v num">{selected.previous.toLocaleString()}</div><div className="s">{selected.measure.toLowerCase()}</div></div>
                <div className="stat"><div className="l">{selected.period}</div><div className="v num">{selected.current.toLocaleString()}</div><div className="s">{selected.measure.toLowerCase()}</div></div>
                <div className="stat"><div className="l">Change</div><div className="v num" style={{ color: signalChange(selected) > 0.25 ? 'var(--red)' : undefined }}>{isFinite(signalChange(selected)) ? fmtPct(signalChange(selected), 0, true) : 'n/a'}</div><div className="s">period on period</div></div>
              </div>
              <div className="row wrap mt-sm" style={{ gap: 6 }}>
                <Badge tone={selected.origin === 'demo' ? 'violet' : 'blue'}>{selected.origin === 'demo' ? 'Demo values' : 'Imported'}</Badge>
                <span className="xs muted">Source: {selected.source}</span>
              </div>
              <div className="divider" />
              <div className="row" style={{ gap: 8 }}>
                <b className="small">Relevance to {db.facilities.find((f) => f.id === fid)!.short}</b>
                <Badge tone={a.verdict === 'Supports demand review' ? 'amber' : a.verdict === 'Monitor' ? 'blue' : 'grey'}>{a.verdict}</Badge>
              </div>
              <p className="small ink2" style={{ marginTop: 6 }}>{a.detail}</p>
              {a.products.length > 0 && (
                <>
                  <div className="small strong mt">Mapped commodities and this facility’s recent use</div>
                  {a.products.filter((p) => db.stock[fid]?.some((s) => s.productId === p.id)).map((p) => {
                    const f = forecastFor(db, fid, p.id);
                    const ch = f.anomaly.changePct;
                    return (
                      <button key={p.id} className="list-row" style={{ width: '100%', border: 0, borderBottom: '1px solid var(--line-2)', background: 'transparent', textAlign: 'left', cursor: 'pointer' }} onClick={() => navigate('demand', { product: p.id })}>
                        <span className="act-ico">{ch > 0.05 ? <LuTrendingUp /> : ch < -0.05 ? <LuTrendingDown /> : <LuMinus />}</span>
                        <div className="meta"><b>{p.name}</b><span>{fmtPct(ch, 0, true)} vs prior 12 weeks</span></div>
                        <Sparkline values={completedHistory(db, fid, p.id).slice(-16)} width={90} height={28} color={ch > 0.1 ? '#D97706' : '#0D9488'} />
                        <LuArrowRight className="muted" />
                      </button>
                    );
                  })}
                </>
              )}
              <div className="notice grey mt"><LuInfo size={15} /><div className="small"><b>Mapping rationale (demo, requires clinical review):</b> {SIGNAL_MAPPING[selected.disease]?.rationale ?? 'No mapping defined.'} Reported cases are often revised, and reporting delays vary by state.</div></div>
            </>
          )}
        </Card>
      </div>

      <Card title="Signal register" sub="Reported figures with source and reporting period" className="mt flush" actions={<span className="xs muted" style={{ paddingRight: 20 }}>Last updated {ncdc.lastUpdated !== '—' ? fmtDate(ncdc.lastUpdated) : '—'}</span>}>
        <div style={{ padding: '0 0 6px' }} />
        <div className="table-wrap">
          <table className="t stack">
            <thead><tr><th style={{ paddingLeft: 20 }}>Disease</th><th className="hide-sm">State</th><th className="r">Reported</th><th className="r hide-sm hide-md">Previous</th><th className="r">Change</th><th className="hide-sm">Reporting period</th><th className="hide-sm hide-md">Report date</th><th>Severity</th><th>Relevance here</th><th className="hide-sm hide-md" style={{ paddingRight: 20 }}>Origin</th></tr></thead>
            <tbody>
              {list.map((s) => {
                const ch = signalChange(s);
                const v = assessments.get(s.id)!.verdict;
                return (
                  <tr key={s.id} className={`click ${selected?.id === s.id ? 'sel' : ''}`} onClick={() => setSel(s.id)}>
                    <td className="strong lead" style={{ paddingLeft: 20 }}>{s.disease} <span className="mobile-inline muted" style={{ fontWeight: 600 }}>· {s.state}</span></td>
                    <td className="hide-sm">{s.state}</td>
                    <td className="r num strong">{s.current.toLocaleString()}</td>
                    <td className="r num hide-sm hide-md">{s.previous.toLocaleString()}</td>
                    <td className="r num" style={{ color: ch > 0.25 ? 'var(--red)' : ch < 0 ? 'var(--teal)' : undefined, fontWeight: 700 }}>{isFinite(ch) ? fmtPct(ch, 0, true) : 'n/a'}</td>
                    <td className="hide-sm small">{s.period}</td>
                    <td className="hide-sm hide-md small">{fmtDate(s.reportDate, false)}</td>
                    <td><Badge tone={s.severity === 'High' ? 'red' : s.severity === 'Moderate' ? 'amber' : 'teal'}>{s.severity}</Badge></td>
                    <td><span className="small">{v}</span></td>
                    <td className="hide-sm hide-md" style={{ paddingRight: 20 }}><Badge tone={s.origin === 'demo' ? 'violet' : 'blue'}>{s.origin === 'demo' ? 'Demo values' : 'Imported'}</Badge></td>
                  </tr>
                );
              })}
              {!list.length && <tr><td colSpan={10}><Empty title="No signals match these filters" /></td></tr>}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="External data sources" sub="Where intelligence inputs come from and how current they are" className="mt" actions={<button className="btn sm" onClick={() => navigate('settings', { tab: 'data' })}><LuDatabase /> Manage</button>}>
        <div className="grid g-3" style={{ gap: 10 }}>
          {db.sources.filter((s) => ['ncdc', 'who', 'nasa', 'worldpop', 'hfr'].includes(s.id)).map((s) => (
            <div key={s.id} className="stat" style={{ padding: 14 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}><b className="small">{s.name}</b><Badge tone={s.status === 'Imported' ? 'teal' : s.status === 'Demo values' ? 'violet' : 'grey'}>{s.status}</Badge></div>
              <div className="xs muted" style={{ marginTop: 4 }}>{s.provides}</div>
              <div className="xs" style={{ marginTop: 6 }}>Period: {s.period} · Updated: {s.lastUpdated}</div>
              {s.url && <a className="xs row" style={{ gap: 4, marginTop: 4 }} href={s.url} target="_blank" rel="noreferrer">{s.publisher} <LuExternalLink size={11} /></a>}
            </div>
          ))}
        </div>
      </Card>
      {importing && <ImportModal kind="signals" onClose={() => setImporting(false)} />}
    </div>
  );
}
