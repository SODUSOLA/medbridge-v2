import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { scaleBand, scaleLinear } from 'd3-scale';
import { area, curveMonotoneX, line, arc, pie } from 'd3-shape';
import { fmtDate, fmtMonth, fmtNum } from '../lib/util';

export function useWidth<T extends HTMLElement>(initial = 600) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(initial);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const el = ref.current;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.floor(e.contentRect.width))));
    ro.observe(el);
    setW(Math.max(240, Math.floor(el.getBoundingClientRect().width)));
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/* --------------------------- Forecast chart --------------------------- */
export interface ForecastChartProps {
  dates: string[]; // one per history point + forecast points (weekly Mondays)
  history: number[];
  forecast: number[];
  lower: number[];
  upper: number[];
  testStart?: number; // index in history where holdout begins
  testPred?: number[];
  anomalies?: number[];
  scenario?: number[] | null;
  view: 'weekly' | 'monthly';
  showWeeks?: number;
  height?: number;
  unit?: string;
}

interface Pt { label: string; date: string; actual?: number; fc?: number; lo?: number; hi?: number; test?: number; scen?: number; anomaly?: boolean; partial?: boolean }

function buildPoints(p: ForecastChartProps): Pt[] {
  const n = p.history.length;
  const raw: (Pt & { isF: boolean })[] = [];
  for (let i = 0; i < n; i++) {
    const ti = p.testStart !== undefined ? i - p.testStart : -1;
    raw.push({ isF: false, label: fmtDate(p.dates[i], false), date: p.dates[i], actual: p.history[i], test: ti >= 0 && p.testPred ? p.testPred[ti] : undefined, anomaly: p.anomalies?.includes(i) });
  }
  for (let k = 0; k < p.forecast.length; k++) {
    raw.push({ isF: true, label: fmtDate(p.dates[n + k], false), date: p.dates[n + k], fc: p.forecast[k], lo: p.lower[k], hi: p.upper[k], scen: p.scenario?.[k] });
  }
  if (p.view === 'weekly') {
    if (n > 0 && p.forecast.length) {
      const last = raw[n - 1];
      last.fc = last.actual; last.lo = last.actual; last.hi = last.actual;
      if (p.scenario) last.scen = last.actual;
    }
    return raw;
  }
  const groups = new Map<string, (Pt & { isF: boolean })[]>();
  for (const pt of raw) {
    const k = pt.date.slice(0, 7);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(pt);
  }
  const tot = (arr: Pt[], key: 'actual' | 'fc' | 'lo' | 'hi' | 'scen' | 'test') => arr.reduce((s, x) => s + ((x[key] as number | undefined) ?? 0), 0);
  const out: Pt[] = [];
  for (const [k, arr] of groups) {
    const h = arr.filter((x) => !x.isF);
    const f = arr.filter((x) => x.isF);
    const actual = h.length ? tot(h, 'actual') : undefined;
    const pt: Pt = { label: fmtMonth(k + '-01'), date: k + '-01', actual: f.length ? undefined : actual, anomaly: h.some((x) => x.anomaly) };
    if (h.some((x) => x.test !== undefined) && h.every((x) => x.test !== undefined)) pt.test = tot(h, 'test');
    if (f.length) {
      const base = actual ?? 0;
      pt.fc = base + tot(f, 'fc');
      pt.lo = base + tot(f, 'lo');
      pt.hi = base + tot(f, 'hi');
      if (p.scenario) pt.scen = base + tot(f, 'scen');
      pt.partial = h.length > 0;
    }
    out.push(pt);
  }
  // Connect the forecast to the last complete actual month.
  const fi = out.findIndex((x) => x.fc !== undefined);
  if (fi > 0 && out[fi - 1].actual !== undefined) {
    const a = out[fi - 1].actual!;
    out[fi - 1].fc = a; out[fi - 1].lo = a; out[fi - 1].hi = a;
    if (p.scenario) out[fi - 1].scen = a;
  }
  return out;
}

export function ForecastChart(props: ForecastChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const height = props.height ?? 300;
  const all = useMemo(() => buildPoints(props), [props]);
  const keep = props.view === 'weekly' ? (props.showWeeks ?? 52) + props.forecast.length : Math.ceil(((props.showWeeks ?? 52) + props.forecast.length) / 4.35) + 1;
  const pts = all.slice(Math.max(0, all.length - keep));
  const m = { t: 16, r: 16, b: 30, l: 46 };
  const iw = width - m.l - m.r;
  const ih = height - m.t - m.b;
  const maxY = Math.max(1, ...pts.map((p) => Math.max(p.actual ?? 0, p.hi ?? 0, p.fc ?? 0, p.scen ?? 0)));
  const x = scaleLinear().domain([0, pts.length - 1]).range([0, iw]);
  const y = scaleLinear().domain([0, maxY * 1.08]).nice().range([ih, 0]);
  const firstF = pts.findIndex((p) => p.fc !== undefined);
  const histLine = line<Pt>().defined((p) => p.actual !== undefined).x((_, i) => x(i)).y((p) => y(p.actual!)).curve(curveMonotoneX);
  const fcLine = line<Pt>().defined((p) => p.fc !== undefined).x((_, i) => x(i)).y((p) => y(p.fc!)).curve(curveMonotoneX);
  const scLine = line<Pt>().defined((p) => p.scen !== undefined).x((_, i) => x(i)).y((p) => y(p.scen!)).curve(curveMonotoneX);
  const testLine = line<Pt>().defined((p) => p.test !== undefined).x((_, i) => x(i)).y((p) => y(p.test!)).curve(curveMonotoneX);
  const band = area<Pt>().defined((p) => p.lo !== undefined).x((_, i) => x(i)).y0((p) => y(p.lo!)).y1((p) => y(p.hi!)).curve(curveMonotoneX);
  const histArea = area<Pt>().defined((p) => p.actual !== undefined).x((_, i) => x(i)).y0(ih).y1((p) => y(p.actual!)).curve(curveMonotoneX);
  const ticks = y.ticks(5);
  const step = Math.max(1, Math.ceil(pts.length / Math.max(3, Math.floor(iw / 70))));
  const testIdx = pts.findIndex((p) => p.test !== undefined);

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const r = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const i = Math.round(x.invert(e.clientX - r.left));
    setHover(Math.max(0, Math.min(pts.length - 1, i)));
  };
  const hp = hover !== null ? pts[hover] : null;

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <svg className="chart" width={width} height={height} role="img" aria-label="Historical consumption and forecast chart">
        <defs>
          <linearGradient id="gHist" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1F3A68" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#1F3A68" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="gBand" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#14B8A6" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#14B8A6" stopOpacity="0.10" />
          </linearGradient>
        </defs>
        <g transform={`translate(${m.l},${m.t})`}>
          {ticks.map((t) => (
            <g key={t}>
              <line className="grid-line" x1={0} x2={iw} y1={y(t)} y2={y(t)} />
              <text x={-10} y={y(t)} dy="0.32em" textAnchor="end">{fmtNum(t)}</text>
            </g>
          ))}
          {testIdx >= 0 && firstF > testIdx && (
            <g>
              <rect x={x(testIdx)} y={0} width={Math.max(0, x(firstF - 1) - x(testIdx))} height={ih} fill="#F1F5F9" />
              <text x={x(testIdx) + 6} y={12} style={{ fontSize: 10.5, fontWeight: 600 }}>Holdout test</text>
            </g>
          )}
          {firstF > 0 && (
            <g>
              <rect x={x(firstF - 1)} y={0} width={iw - x(firstF - 1)} height={ih} fill="#F0FDFA" opacity={0.7} />
              <line x1={x(firstF - 1)} x2={x(firstF - 1)} y1={0} y2={ih} stroke="#94A3B8" strokeDasharray="4 4" />
              <text x={x(firstF - 1) + 6} y={12} style={{ fontSize: 10.5, fontWeight: 700, fill: '#0F766E' }}>Forecast</text>
            </g>
          )}
          <path d={histArea(pts) ?? ''} fill="url(#gHist)" />
          <path d={band(pts) ?? ''} fill="url(#gBand)" />
          <path d={histLine(pts) ?? ''} fill="none" stroke="#1F3A68" strokeWidth={2.2} />
          {props.testPred && <path d={testLine(pts) ?? ''} fill="none" stroke="#F59E0B" strokeWidth={2} strokeDasharray="2 4" strokeLinecap="round" />}
          <path d={fcLine(pts) ?? ''} fill="none" stroke="#0D9488" strokeWidth={2.6} strokeDasharray="7 5" strokeLinecap="round" />
          {props.scenario && <path d={scLine(pts) ?? ''} fill="none" stroke="#7C3AED" strokeWidth={2} strokeDasharray="3 4" />}
          {pts.map((p, i) => p.anomaly && p.actual !== undefined ? <circle key={i} cx={x(i)} cy={y(p.actual)} r={4.5} fill="#fff" stroke="#DC2626" strokeWidth={2} /> : null)}
          {pts.map((p, i) => (i % step === 0 ? <text key={i} x={x(i)} y={ih + 20} textAnchor="middle">{p.label}</text> : null))}
          {hp && hover !== null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={0} y2={ih} stroke="#0B1B3A" strokeOpacity={0.25} />
              {hp.actual !== undefined && <circle cx={x(hover)} cy={y(hp.actual)} r={5} fill="#1F3A68" stroke="#fff" strokeWidth={2} />}
              {hp.fc !== undefined && hp.actual === undefined && <circle cx={x(hover)} cy={y(hp.fc)} r={5} fill="#0D9488" stroke="#fff" strokeWidth={2} />}
            </g>
          )}
          <rect width={iw} height={ih} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
        </g>
      </svg>
      {hp && hover !== null && (
        <div className="chart-tip" style={{ left: Math.min(Math.max(m.l + x(hover), 90), width - 90), top: m.t + Math.min(y(hp.actual ?? hp.fc ?? 0), ih - 20) - 10 }}>
          <b>{props.view === 'weekly' ? `Week of ${hp.label}` : hp.label}</b>
          {hp.actual !== undefined && <div className="r"><span>Actual{hp.partial ? ' (to date)' : ''}</span><span className="num">{fmtNum(hp.actual)}</span></div>}
          {hp.test !== undefined && <div className="r"><span>Holdout prediction</span><span className="num">{fmtNum(hp.test)}</span></div>}
          {hp.fc !== undefined && hp.actual === undefined && <div className="r"><span>{hp.partial ? 'Projected month total' : 'Forecast'}</span><span className="num">{fmtNum(hp.fc)}</span></div>}
          {hp.lo !== undefined && hp.actual === undefined && <div className="r" style={{ opacity: 0.75 }}><span>80% range</span><span className="num">{fmtNum(hp.lo)}–{fmtNum(hp.hi!)}</span></div>}
          {hp.scen !== undefined && hp.actual === undefined && <div className="r" style={{ color: '#C4B5FD' }}><span>Scenario</span><span className="num">{fmtNum(hp.scen)}</span></div>}
          {hp.anomaly && <div style={{ color: '#FCA5A5', marginTop: 3 }}>Unusual week</div>}
        </div>
      )}
    </div>
  );
}

export function ForecastLegend({ test, scenario, anomalies }: { test?: boolean; scenario?: boolean; anomalies?: boolean }) {
  return (
    <div className="legend">
      <span><i style={{ background: '#1F3A68' }} />Actual consumption</span>
      <span><i className="dash" />Forecast</span>
      <span><i style={{ background: 'rgba(20,184,166,.3)', height: 10 }} />80% prediction range</span>
      {test && <span><i style={{ background: 'repeating-linear-gradient(90deg,#F59E0B 0 3px,transparent 3px 6px)' }} />Holdout prediction</span>}
      {scenario && <span><i style={{ background: 'repeating-linear-gradient(90deg,#7C3AED 0 3px,transparent 3px 6px)' }} />Signal scenario</span>}
      {anomalies && <span><i style={{ width: 9, height: 9, borderRadius: '50%', border: '2px solid #DC2626', background: '#fff' }} />Unusual week</span>}
    </div>
  );
}

/* ------------------------------ Bar chart ----------------------------- */
export function BarChart({ data, height = 220, color = '#14B8A6', format = (v: number) => fmtNum(v), highlight }: { data: { label: string; value: number; tone?: string }[]; height?: number; color?: string; format?: (v: number) => string; highlight?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const m = { t: 18, r: 8, b: 34, l: 44 };
  const iw = width - m.l - m.r;
  const ih = height - m.t - m.b;
  const x = scaleBand().domain(data.map((d) => d.label)).range([0, iw]).padding(0.32);
  const y = scaleLinear().domain([0, Math.max(1, ...data.map((d) => d.value)) * 1.12]).nice().range([ih, 0]);
  return (
    <div ref={ref}>
      <svg className="chart" width={width} height={height} role="img" aria-label="Bar chart">
        <defs>
          <pattern id="stripe" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="7" height="7" fill={color} opacity="0.35" />
            <line x1="0" y1="0" x2="0" y2="7" stroke={color} strokeWidth="3.5" />
          </pattern>
        </defs>
        <g transform={`translate(${m.l},${m.t})`}>
          {y.ticks(4).map((t) => (
            <g key={t}>
              <line className="grid-line" x1={0} x2={iw} y1={y(t)} y2={y(t)} />
              <text x={-8} y={y(t)} dy="0.32em" textAnchor="end">{format(t)}</text>
            </g>
          ))}
          {data.map((d, i) => (
            <g key={d.label}>
              <rect x={x(d.label)} y={y(d.value)} width={x.bandwidth()} height={Math.max(0, ih - y(d.value))} rx={Math.min(10, x.bandwidth() / 3)} fill={d.tone ?? (highlight === i ? color : 'url(#stripe)')} />
              <text x={(x(d.label) ?? 0) + x.bandwidth() / 2} y={ih + 18} textAnchor="middle">{d.label}</text>
              <text x={(x(d.label) ?? 0) + x.bandwidth() / 2} y={y(d.value) - 6} textAnchor="middle" style={{ fontWeight: 700, fill: '#334155' }}>{format(d.value)}</text>
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}

/* -------------------------------- Donut ------------------------------- */
export function Donut({ data, size = 150, center }: { data: { label: string; value: number; color: string }[]; size?: number; center?: ReactNode }) {
  const r = size / 2;
  const arcs = pie<{ value: number }>().value((d) => d.value).sort(null).padAngle(0.025)(data);
  const a = arc<{ startAngle: number; endAngle: number; padAngle: number }>().innerRadius(r * 0.64).outerRadius(r).cornerRadius(5);
  return (
    <div style={{ position: 'relative', width: size, height: size, flex: 'none' }}>
      <svg width={size} height={size} role="img" aria-label="Donut chart">
        <g transform={`translate(${r},${r})`}>
          {arcs.map((d, i) => <path key={i} d={a(d) ?? ''} fill={data[i].color} />)}
        </g>
      </svg>
      {center && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>{center}</div>}
    </div>
  );
}

/* ------------------------------ Sparkline ----------------------------- */
export function Sparkline({ values, width = 110, height = 32, color = '#0D9488' }: { values: number[]; width?: number; height?: number; color?: string }) {
  if (!values.length) return null;
  const x = scaleLinear().domain([0, values.length - 1]).range([2, width - 2]);
  const y = scaleLinear().domain([Math.min(...values) * 0.95, Math.max(...values) * 1.05 || 1]).range([height - 2, 2]);
  const l = line<number>().x((_, i) => x(i)).y((v) => y(v)).curve(curveMonotoneX);
  const ar = area<number>().x((_, i) => x(i)).y0(height).y1((v) => y(v)).curve(curveMonotoneX);
  return (
    <svg width={width} height={height} aria-hidden>
      <path d={ar(values) ?? ''} fill={color} opacity={0.1} />
      <path d={l(values) ?? ''} fill="none" stroke={color} strokeWidth={1.8} />
    </svg>
  );
}

/* ---------------------------- Gauge (arc) ----------------------------- */
export function Gauge({ value, size = 180, label }: { value: number; size?: number; label: string }) {
  const r = size / 2;
  const bg = arc()({ innerRadius: r * 0.72, outerRadius: r, startAngle: -Math.PI / 2, endAngle: Math.PI / 2, cornerRadius: 8 } as never);
  const fg = arc()({ innerRadius: r * 0.72, outerRadius: r, startAngle: -Math.PI / 2, endAngle: -Math.PI / 2 + Math.PI * Math.max(0, Math.min(1, value)), cornerRadius: 8 } as never);
  return (
    <div style={{ position: 'relative', width: size, height: r + 6 }}>
      <svg width={size} height={r + 6} aria-label={`${label}: ${(value * 100).toFixed(0)}%`}>
        <g transform={`translate(${r},${r})`}>
          <path d={bg ?? ''} fill="rgba(255,255,255,.55)" />
          <path d={fg ?? ''} fill="#0B1B3A" />
        </g>
      </svg>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, textAlign: 'center' }}>
        <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: '-0.03em' }} className="num">{(value * 100).toFixed(0)}%</div>
      </div>
    </div>
  );
}
