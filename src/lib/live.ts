/**
 * Live external data, fetched through the MedBridge serverless API (/api).
 *  - /api/weather: NASA POWER daily history + Open-Meteo recent days and 7-day outlook
 *  - /api/who:     WHO Global Health Observatory indicators for Nigeria
 * If the API layer is unreachable, weather falls back to calling NASA POWER
 * directly from the browser (NASA allows this). Results are cached for 3 hours.
 */
import { addDays, mean, sum, todayISO } from './util';

export interface DayWeather { d: string; rain: number; temp: number; rh: number | null; src: 'nasa' | 'open-meteo' }
export interface LiveWeather {
  retrievedAt: string;
  via: 'api' | 'direct';
  nasaLastDate: string | null;
  daily: DayWeather[];
  forecast: DayWeather[];
}
export interface WhoIndicator { code: string; label: string; unit: string; latest: { year: number; value: number }; series: { year: number; value: number }[] }
export interface LiveWho { retrievedAt: string; indicators: Record<string, WhoIndicator> }

const LAGOS = { lat: 6.4541, lon: 3.3947 };
const W_KEY = 'medbridge.live.weather.v1';
const H_KEY = 'medbridge.live.who.v1';
const FRESH_MS = 3 * 3600_000;

let weather: LiveWeather | null = null;
let who: LiveWho | null = null;
let version = 0;

export const getWeather = () => weather;
export const getWho = () => who;
/** Changes whenever live data arrives; used in forecast cache keys. */
export const liveVersion = () => version;

function cached<T extends { retrievedAt: string }>(key: string): T | null {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
    return v && Date.now() - Date.parse(v.retrievedAt) < FRESH_MS ? v : null;
  } catch { return null; }
}
function save(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ }
}
async function getJSON<T>(url: string, ms = 20000): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`${url} → ${r.status}`);
    return (await r.json()) as T;
  } finally { clearTimeout(t); }
}

async function nasaDirect(): Promise<LiveWeather> {
  const end = todayISO();
  const start = addDays(end, -800);
  const c = (s: string) => s.replaceAll('-', '');
  type P = { properties: { parameter: Record<string, Record<string, number>> } };
  const j = await getJSON<P>(`https://power.larc.nasa.gov/api/temporal/daily/point?parameters=PRECTOTCORR,T2M,RH2M&community=AG&latitude=${LAGOS.lat}&longitude=${LAGOS.lon}&start=${c(start)}&end=${c(end)}&format=JSON`, 30000);
  const p = j.properties.parameter;
  const daily: DayWeather[] = [];
  for (const [k, rain] of Object.entries(p.PRECTOTCORR ?? {})) {
    if (rain === -999 || p.T2M?.[k] === -999) continue;
    daily.push({ d: `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}`, rain, temp: p.T2M[k], rh: p.RH2M?.[k] ?? null, src: 'nasa' });
  }
  return { retrievedAt: new Date().toISOString(), via: 'direct', nasaLastDate: daily.at(-1)?.d ?? null, daily, forecast: [] };
}

export async function loadWeather(): Promise<LiveWeather | null> {
  const hit = cached<LiveWeather>(W_KEY);
  if (hit) { weather = hit; version++; return hit; }
  try {
    type R = { retrievedAt: string; providers: { nasaPower: { lastDate: string | null } }; daily: DayWeather[]; forecast: DayWeather[] };
    const r = await getJSON<R>(`/api/weather?lat=${LAGOS.lat}&lon=${LAGOS.lon}&days=800`);
    weather = { retrievedAt: r.retrievedAt, via: 'api', nasaLastDate: r.providers.nasaPower.lastDate, daily: r.daily, forecast: r.forecast };
  } catch {
    try { weather = await nasaDirect(); } catch { return null; }
  }
  save(W_KEY, weather);
  version++;
  return weather;
}

export async function loadWho(): Promise<LiveWho | null> {
  const hit = cached<LiveWho>(H_KEY);
  if (hit) { who = hit; version++; return hit; }
  try {
    who = await getJSON<LiveWho>('/api/who');
    save(H_KEY, who);
    version++;
    return who;
  } catch { return null; }
}

/* --------------------------- model features --------------------------- */

/** ISO-style week of year (1–53) for a date, used for the seasonal terms. */
export function weekOfYear(iso: string): number {
  const d = new Date(iso + 'T00:00:00Z');
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.floor((d.getTime() - start) / (7 * 86400000)) + 1;
}

export interface Exog { woy: number[]; rain?: number[]; temp?: number[] }

/**
 * Weekly features aligned to `weekStarts` (history weeks followed by future weeks).
 * Rain = weekly total (mm), temp = weekly mean (°C). Weeks without observations use
 * the 7-day outlook where available, otherwise the same week one year earlier.
 */
export function weeklyExog(weekStarts: string[]): Exog {
  const woy = weekStarts.map(weekOfYear);
  const w = weather;
  if (!w || w.daily.length < 400) return { woy };
  const map = new Map<string, DayWeather>();
  for (const d of w.daily) map.set(d.d, d);
  for (const d of w.forecast) if (!map.has(d.d)) map.set(d.d, d);
  const rain: number[] = [];
  const temp: number[] = [];
  weekStarts.forEach((ws, i) => {
    const days = Array.from({ length: 7 }, (_, k) => map.get(addDays(ws, k))).filter(Boolean) as DayWeather[];
    if (days.length >= 4) {
      rain.push((sum(days.map((x) => x.rain)) / days.length) * 7);
      temp.push(mean(days.map((x) => x.temp)));
    } else if (i >= 52 && !Number.isNaN(rain[i - 52])) {
      rain.push(rain[i - 52]);
      temp.push(temp[i - 52]);
    } else {
      // Look up the same week one year earlier directly from the daily record.
      const ly = Array.from({ length: 7 }, (_, k) => map.get(addDays(ws, k - 364))).filter(Boolean) as DayWeather[];
      rain.push(ly.length ? (sum(ly.map((x) => x.rain)) / ly.length) * 7 : NaN);
      temp.push(ly.length ? mean(ly.map((x) => x.temp)) : NaN);
    }
  });
  // Any remaining gaps take the series mean so the model never sees NaN.
  const fill = (a: number[]) => { const m = mean(a.filter((x) => !Number.isNaN(x))); return a.map((x) => (Number.isNaN(x) ? m : x)); };
  return { woy, rain: fill(rain), temp: fill(temp) };
}

/** Headline weather figures for evidence lines and the Weather source card. */
export function weatherSummary() {
  const w = weather;
  if (!w || !w.daily.length) return null;
  const last = w.daily[w.daily.length - 1].d;
  const total = (from: string, to: string) => sum(w.daily.filter((x) => x.d > from && x.d <= to).map((x) => x.rain));
  const rain14 = total(addDays(last, -14), last);
  const rain14LastYear = total(addDays(last, -14 - 364), addDays(last, -364));
  const temp7 = mean(w.daily.slice(-7).map((x) => x.temp));
  const next7 = sum(w.forecast.slice(0, 7).map((x) => x.rain));
  return {
    lastDate: last,
    nasaLastDate: w.nasaLastDate,
    rain14, rain14LastYear,
    rainChange: rain14LastYear > 0.5 ? rain14 / rain14LastYear - 1 : null,
    temp7,
    next7: w.forecast.length ? next7 : null,
    via: w.via,
    retrievedAt: w.retrievedAt,
  };
}
