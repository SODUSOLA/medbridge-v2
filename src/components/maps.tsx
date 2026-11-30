import { useState } from 'react';
import type { Facility, Signal } from '../types';
import { useWidth } from './charts';
import { signalChange } from '../lib/engine';

/*
 * Schematic SVG maps (approximate outlines, not survey-grade).
 * They work offline and inside sandboxed previews; swap for react-leaflet + OSM tiles in production.
 */
const LAGOS: [number, number][] = [
  [2.70, 6.37], [3.0, 6.395], [3.3, 6.405], [3.4, 6.41], [3.55, 6.43], [3.8, 6.45], [4.1, 6.47], [4.35, 6.5], [4.35, 6.62],
  [4.1, 6.66], [3.9, 6.7], [3.6, 6.71], [3.45, 6.68], [3.35, 6.72], [3.25, 6.68], [3.1, 6.62], [2.95, 6.62], [2.8, 6.7], [2.7, 6.68],
];
const LAGOON: [number, number][] = [
  [3.36, 6.44], [3.42, 6.465], [3.5, 6.52], [3.6, 6.56], [3.7, 6.575], [3.8, 6.55], [3.92, 6.525], [4.05, 6.525], [4.2, 6.55], [4.26, 6.53],
  [4.12, 6.495], [3.96, 6.485], [3.8, 6.49], [3.66, 6.49], [3.55, 6.465], [3.46, 6.435], [3.38, 6.425],
];
const BADAGRY_CREEK: [number, number][] = [[2.72, 6.41], [2.9, 6.425], [3.1, 6.43], [3.3, 6.44], [3.3, 6.432], [3.1, 6.422], [2.9, 6.416], [2.72, 6.402]];
const AREAS: { name: string; lon: number; lat: number }[] = [
  { name: 'Badagry', lon: 2.88, lat: 6.47 }, { name: 'Ikeja', lon: 3.33, lat: 6.64 }, { name: 'Ikorodu', lon: 3.52, lat: 6.66 },
  { name: 'Lagos Island', lon: 3.39, lat: 6.43 }, { name: 'Lekki', lon: 3.6, lat: 6.455 }, { name: 'Epe', lon: 3.98, lat: 6.6 }, { name: 'Lagos Lagoon', lon: 3.6, lat: 6.535 },
];

function projector(bounds: [number, number, number, number], width: number, height: number) {
  const [lon0, lat0, lon1, lat1] = bounds;
  const k = Math.cos((((lat0 + lat1) / 2) * Math.PI) / 180);
  const sx = width / ((lon1 - lon0) * k);
  const sy = height / (lat1 - lat0);
  const s = Math.min(sx, sy);
  const ox = (width - (lon1 - lon0) * k * s) / 2;
  const oy = (height - (lat1 - lat0) * s) / 2;
  return (lon: number, lat: number): [number, number] => [ox + (lon - lon0) * k * s, oy + (lat1 - lat) * s];
}
function fitBounds(fs: Facility[], width: number, height: number): [number, number, number, number] {
  if (!fs.length) return [2.66, 6.33, 4.4, 6.78];
  const lons = fs.map((f) => f.lon), lats = fs.map((f) => f.lat);
  let x0 = Math.min(...lons), x1 = Math.max(...lons), y0 = Math.min(...lats), y1 = Math.max(...lats);
  const px = Math.max(0.06, (x1 - x0) * 0.12), py = Math.max(0.05, (y1 - y0) * 0.22);
  x0 -= px; x1 += px; y0 -= py; y1 += py;
  const k = Math.cos((((y0 + y1) / 2) * Math.PI) / 180);
  const target = width / height;
  const sx = (x1 - x0) * k, sy = y1 - y0;
  if (sx / sy < target) { const extra = (sy * target / k - (x1 - x0)) / 2; x0 -= extra; x1 += extra; }
  else { const extra = (sx / target - sy) / 2; y0 -= extra; y1 += extra; }
  return [x0, y0, x1, y1];
}
const path = (pts: [number, number][], p: (a: number, b: number) => [number, number]) => 'M' + pts.map(([a, b]) => p(a, b).join(',')).join('L') + 'Z';

export interface MapPin { facility: Facility; tone: 'me' | 'match' | 'surplus' | 'pending' | 'other'; label?: string; selected?: boolean }

export function LagosMap({ pins, height = 340, from, to, onSelect }: { pins: MapPin[]; height?: number; from?: Facility; to?: Facility; onSelect?: (f: Facility) => void }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);
  const p = projector(fitBounds(pins.map((x) => x.facility), width, height), width, height);
  const color = { me: '#0B1B3A', match: '#0D9488', surplus: '#14B8A6', pending: '#F59E0B', other: '#94A3B8' };
  return (
    <div ref={ref} className="map-wrap" style={{ height }}>
      <svg width={width} height={height} role="img" aria-label="Schematic map of participating facilities in Lagos">
        <rect width={width} height={height} fill="#D8E9F2" />
        <path d={path(LAGOS, p)} fill="#F8FAFC" stroke="#CBD5E1" strokeWidth={1.5} />
        <path d={path(LAGOON, p)} fill="#D8E9F2" />
        <path d={path(BADAGRY_CREEK, p)} fill="#D8E9F2" />
        {AREAS.map((a) => {
          const [x, y] = p(a.lon, a.lat);
          return <text key={a.name} x={x} y={y} textAnchor="middle" style={{ fontSize: 10.5, fill: a.name === 'Lagos Lagoon' ? '#5B8BA6' : '#94A3B8', fontWeight: 600, letterSpacing: '.04em', textTransform: 'uppercase' }}>{a.name}</text>;
        })}
        <text x={width - 14} y={height - 14} textAnchor="end" style={{ fontSize: 10.5, fill: '#5B8BA6', fontWeight: 600, letterSpacing: '.06em' }}>ATLANTIC OCEAN</text>
        {from && to && (() => {
          const [x1, y1] = p(from.lon, from.lat);
          const [x2, y2] = p(to.lon, to.lat);
          const mx = (x1 + x2) / 2, my = Math.min(y1, y2) - 40;
          return <path d={`M${x1},${y1} Q${mx},${my} ${x2},${y2}`} fill="none" stroke="#0D9488" strokeWidth={2.5} strokeDasharray="6 5" />;
        })()}
        {pins.map((pin) => {
          const [x, y] = p(pin.facility.lon, pin.facility.lat);
          const c = color[pin.tone];
          const big = pin.tone === 'me' || pin.selected;
          return (
            <g key={pin.facility.id} className="map-pin" onClick={() => onSelect?.(pin.facility)} onMouseEnter={() => setHover(pin.facility.id)} onMouseLeave={() => setHover(null)} transform={`translate(${x},${y})`}>
              {big && <circle r={18} fill={c} opacity={0.15} />}
              <circle r={big ? 10 : 8} fill={c} stroke="#fff" strokeWidth={3} />
              {pin.tone === 'me' && <circle r={3} fill="#5EEAD4" />}
              {(hover === pin.facility.id || pin.tone === 'me' || pin.selected) && (
                <g transform="translate(0,-18)">
                  <rect x={-((pin.label ?? pin.facility.short).length * 3.4) - 10} y={-22} width={(pin.label ?? pin.facility.short).length * 6.8 + 20} height={22} rx={11} fill="#0B1B3A" />
                  <text textAnchor="middle" y={-7} style={{ fontSize: 11, fill: '#fff', fontWeight: 600 }}>{pin.label ?? pin.facility.short}</text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
      {height >= 300 && <div className="map-legend">
        <span className="row" style={{ gap: 6 }}><span className="dot-s" style={{ background: color.me }} />Your facility</span>
        <span className="row" style={{ gap: 6 }}><span className="dot-s" style={{ background: color.surplus }} />Eligible surplus listed</span>
        <span className="row" style={{ gap: 6 }}><span className="dot-s" style={{ background: color.pending }} />Pending verification</span>
        <span className="row" style={{ gap: 6 }}><span className="dot-s" style={{ background: color.other }} />Participating facility</span>
      </div>}
    </div>
  );
}

const NIGERIA: [number, number][] = [
  [2.7, 6.37], [3.4, 6.4], [4.5, 6.25], [5.0, 5.85], [5.6, 5.2], [6.0, 4.35], [6.7, 4.3], [7.2, 4.4], [8.0, 4.5], [8.5, 4.75], [8.7, 5.0],
  [8.9, 5.8], [9.4, 6.3], [9.8, 6.8], [10.6, 7.0], [11.1, 6.5], [11.8, 7.1], [11.9, 7.6], [12.2, 8.4], [12.8, 8.8], [13.3, 10.0], [13.6, 10.6],
  [14.2, 11.5], [14.6, 12.2], [14.2, 12.4], [14.0, 13.1], [13.3, 13.7], [12.3, 13.3], [11.5, 13.4], [10.7, 13.3], [10.0, 13.3], [9.0, 12.8],
  [8.1, 13.3], [7.3, 13.1], [6.8, 13.4], [6.0, 13.6], [5.3, 13.8], [4.8, 13.7], [4.1, 13.5], [3.6, 12.6], [3.6, 11.7], [3.3, 11.0], [3.7, 10.4],
  [3.5, 9.9], [3.0, 9.1], [2.7, 8.5], [2.7, 7.8], [2.75, 7.0],
];
const LABEL_POS: Record<string, 'top' | 'bottom' | 'left' | 'right'> = { Ogun: 'left', Lagos: 'bottom', Edo: 'right', Ondo: 'right', Jigawa: 'right', Kano: 'left', Rivers: 'bottom' };
const NIGER_RIVER: [number, number][] = [[3.6, 11.7], [4.5, 10.9], [5.0, 9.8], [5.9, 8.9], [6.75, 7.8], [6.75, 6.4], [6.3, 5.4], [6.0, 4.6]];
const BENUE_RIVER: [number, number][] = [[6.75, 7.8], [7.8, 7.75], [8.6, 7.85], [9.6, 8.6], [10.6, 9.2], [12.2, 9.3], [13.3, 10.0]];

export function NigeriaMap({ signals, height = 360, onSelect, selected }: { signals: Signal[]; height?: number; onSelect?: (s: Signal) => void; selected?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const p = projector([2.4, 4.0, 14.9, 14.1], width, height);
  const sev = { High: '#DC2626', Moderate: '#F59E0B', Low: '#14B8A6' };
  const maxC = Math.max(1, ...signals.map((s) => s.current));
  const sorted = [...signals].sort((a, b) => b.current - a.current);
  const line = (pts: [number, number][]) => 'M' + pts.map(([a, b]) => p(a, b).join(',')).join('L');
  return (
    <div ref={ref} className="map-wrap" style={{ height, background: '#EEF4F8' }}>
      <svg width={width} height={height} role="img" aria-label="Schematic map of Nigeria with public-health signals">
        <path d={path(NIGERIA, p)} fill="#FFFFFF" stroke="#CBD5E1" strokeWidth={1.5} />
        <path d={line(NIGER_RIVER)} fill="none" stroke="#BFDBEA" strokeWidth={2.5} />
        <path d={line(BENUE_RIVER)} fill="none" stroke="#BFDBEA" strokeWidth={2.5} />
        {sorted.map((s) => {
          const same = sorted.filter((o) => o.state === s.state);
          const k = same.indexOf(s);
          const [x0, y0] = p(s.lon, s.lat);
          const x = x0 + k * 26, y = y0 + k * 6;
          const pos = k ? 'bottom' : (LABEL_POS[s.state] ?? 'top');
          const r = 7 + 22 * Math.sqrt(s.current / maxC);
          const ch = signalChange(s);
          const on = selected === s.id;
          return (
            <g key={s.id} className="map-pin" transform={`translate(${x},${y})`} onClick={() => onSelect?.(s)}>
              <circle r={r} fill={sev[s.severity]} opacity={on ? 0.4 : 0.22} stroke={sev[s.severity]} strokeWidth={on ? 3 : 1.5} />
              <circle r={3.5} fill={sev[s.severity]} />
              {(width >= 520 || on || s.severity === 'High') && <text x={pos === 'left' ? -r - 4 : pos === 'right' ? r + 4 : 0} y={pos === 'bottom' ? r + 13 : pos === 'top' ? -r - 5 : 4} textAnchor={pos === 'left' ? 'end' : pos === 'right' ? 'start' : 'middle'} style={{ fontSize: 10.5, fontWeight: 700, fill: '#334155' }}>{k ? '' : `${s.state} `}{s.disease.split(' ')[0]}{isFinite(ch) ? ` ${ch > 0 ? '+' : ''}${(ch * 100).toFixed(0)}%` : ''}</text>}
            </g>
          );
        })}
      </svg>
      <div className="map-legend tr">
        <span className="row" style={{ gap: 6 }}><span className="dot-s" style={{ background: sev.High }} />High severity</span>
        <span className="row" style={{ gap: 6 }}><span className="dot-s" style={{ background: sev.Moderate }} />Moderate</span>
        <span className="row" style={{ gap: 6 }}><span className="dot-s" style={{ background: sev.Low }} />Low</span>
        <span className="xs muted">Circle size = reported cases</span>
      </div>
    </div>
  );
}
