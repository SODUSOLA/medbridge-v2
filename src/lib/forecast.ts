/**
 * MedBridge forecasting engine.
 *
 * Candidate models are fitted on a training window and compared on a
 * time-based holdout (the most recent `testWeeks` completed weeks). The model
 * with the lowest holdout error is refitted on all completed weeks and used to
 * forecast. Future data is never used to predict the past.
 */
import { mean, sd, sum } from './util';

export type ModelId = 'ma' | 'ses' | 'holt' | 'hw';

export const MODEL_NAMES: Record<ModelId, string> = {
  ma: '8-week moving average',
  ses: 'Simple exponential smoothing',
  holt: "Holt's damped trend",
  hw: 'Holt-Winters (additive, 52-week season)',
};

interface Fit {
  fitted: number[]; // one-step-ahead fitted values (NaN where undefined)
  forecast: (h: number) => number[];
  params: Record<string, number>;
}

/* ------------------------------- models ------------------------------- */

function fitMA(y: number[], k = 8): Fit {
  const fitted = y.map((_, i) => (i >= k ? mean(y.slice(i - k, i)) : NaN));
  const last = mean(y.slice(-k));
  return { fitted, forecast: (h) => Array(h).fill(last), params: { k } };
}

function runSES(y: number[], a: number) {
  let l = y[0];
  const fitted: number[] = [NaN];
  for (let i = 1; i < y.length; i++) {
    fitted.push(l);
    l = a * y[i] + (1 - a) * l;
  }
  return { fitted, l };
}
function fitSES(y: number[]): Fit {
  let best = { a: 0.3, sse: Infinity };
  for (const a of [0.05, 0.1, 0.2, 0.3, 0.45, 0.6, 0.8]) {
    const { fitted } = runSES(y, a);
    const sse = sse1(y, fitted);
    if (sse < best.sse) best = { a, sse };
  }
  const { fitted, l } = runSES(y, best.a);
  return { fitted, forecast: (h) => Array(h).fill(l), params: { alpha: best.a } };
}

function runHolt(y: number[], a: number, b: number, phi: number) {
  let l = y[0];
  let t = y.length > 4 ? (mean(y.slice(2, 4)) - mean(y.slice(0, 2))) / 2 : 0;
  const fitted: number[] = [NaN];
  for (let i = 1; i < y.length; i++) {
    fitted.push(l + phi * t);
    const lPrev = l;
    l = a * y[i] + (1 - a) * (l + phi * t);
    t = b * (l - lPrev) + (1 - b) * phi * t;
  }
  return { fitted, l, t };
}
function fitHolt(y: number[]): Fit {
  const phi = 0.9;
  let best = { a: 0.3, b: 0.1, sse: Infinity };
  for (const a of [0.1, 0.2, 0.35, 0.5, 0.7]) {
    for (const b of [0.02, 0.05, 0.1, 0.2]) {
      const { fitted } = runHolt(y, a, b, phi);
      const sse = sse1(y, fitted);
      if (sse < best.sse) best = { a, b, sse };
    }
  }
  const { fitted, l, t } = runHolt(y, best.a, best.b, phi);
  return {
    fitted,
    forecast: (h) => {
      const out: number[] = [];
      let damp = 0;
      for (let k = 1; k <= h; k++) {
        damp += phi ** k;
        out.push(l + damp * t);
      }
      return out;
    },
    params: { alpha: best.a, beta: best.b, phi },
  };
}

function runHW(y: number[], a: number, b: number, g: number, m: number) {
  const n = y.length;
  const first = y.slice(0, m);
  let l = mean(first);
  let t = n >= 2 * m ? (mean(y.slice(m, 2 * m)) - l) / m : 0;
  const s = first.map((v) => v - l);
  const fitted: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i < m) {
      fitted.push(NaN);
      continue;
    }
    const si = s[i % m];
    fitted.push(l + t + si);
    const lPrev = l;
    l = a * (y[i] - si) + (1 - a) * (l + t);
    t = b * (l - lPrev) + (1 - b) * t;
    s[i % m] = g * (y[i] - l) + (1 - g) * si;
  }
  return { fitted, l, t, s };
}
function fitHW(y: number[], m = 52): Fit | null {
  if (y.length < m + 16) return null;
  let best = { a: 0.2, b: 0.02, g: 0.1, sse: Infinity };
  for (const a of [0.1, 0.2, 0.35, 0.5]) {
    for (const b of [0.0, 0.01, 0.03]) {
      for (const g of [0.05, 0.15, 0.3]) {
        const { fitted } = runHW(y, a, b, g, m);
        const sse = sse1(y, fitted);
        if (sse < best.sse) best = { a, b, g, sse };
      }
    }
  }
  const { fitted, l, t, s } = runHW(y, best.a, best.b, best.g, m);
  const n = y.length;
  return {
    fitted,
    forecast: (h) => Array.from({ length: h }, (_, k) => l + (k + 1) * t + s[(n + k) % m]),
    params: { alpha: best.a, beta: best.b, gamma: best.g, season: m },
  };
}

function fitModel(id: ModelId, y: number[]): Fit | null {
  switch (id) {
    case 'ma': return y.length >= 10 ? fitMA(y) : null;
    case 'ses': return y.length >= 6 ? fitSES(y) : null;
    case 'holt': return y.length >= 8 ? fitHolt(y) : null;
    case 'hw': return fitHW(y);
  }
}

function sse1(y: number[], f: number[]) {
  let s = 0;
  for (let i = 0; i < y.length; i++) if (!isNaN(f[i])) s += (y[i] - f[i]) ** 2;
  return s;
}

/* ------------------------------- metrics ------------------------------ */
export interface Metrics { mape: number; mae: number; rmse: number }
export function metrics(actual: number[], pred: number[]): Metrics {
  const e = actual.map((a, i) => a - pred[i]);
  const ape = actual.map((a, i) => (a > 0 ? Math.abs(a - pred[i]) / a : 0));
  return { mape: mean(ape), mae: mean(e.map(Math.abs)), rmse: Math.sqrt(mean(e.map((x) => x * x))) };
}

/* ------------------------------- public API --------------------------- */
export interface ForecastResult {
  model: ModelId;
  modelName: string;
  params: Record<string, number>;
  history: number[]; // completed weeks used
  fitted: number[];
  forecast: number[];
  lower80: number[];
  upper80: number[];
  lower95: number[];
  upper95: number[];
  testWeeks: number;
  trainWeeks: number;
  testPred: number[]; // holdout predictions of chosen model (trained on train window only)
  holdout: Metrics;
  candidates: { model: ModelId; name: string; holdout: Metrics | null }[];
  residualSd: number;
  anomaly: AnomalyResult;
  explanation: string;
}

export interface AnomalyResult {
  recentMean: number;
  baselineMean: number;
  changePct: number;
  z: number;
  flagged: boolean;
  direction: 'up' | 'down' | 'flat';
  pointFlags: number[]; // indices of anomalous weeks in history
}

export function detectAnomaly(y: number[], fitted: number[], residualSd: number): AnomalyResult {
  const n = y.length;
  const recent = y.slice(n - 4);
  const base = y.slice(n - 16, n - 4);
  const recentMean = mean(recent);
  const baselineMean = mean(base);
  const sdB = sd(base) || 1;
  const z = (recentMean - baselineMean) / (sdB / Math.sqrt(recent.length));
  const changePct = baselineMean > 0 ? recentMean / baselineMean - 1 : 0;
  const flagged = Math.abs(z) > 3 && Math.abs(changePct) > 0.2;
  const pointFlags: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!isNaN(fitted[i]) && Math.abs(y[i] - fitted[i]) > 2.5 * residualSd) pointFlags.push(i);
  }
  return { recentMean, baselineMean, changePct, z, flagged, direction: changePct > 0.05 ? 'up' : changePct < -0.05 ? 'down' : 'flat', pointFlags };
}

const cache = new Map<string, ForecastResult>();

export function forecastSeries(series: number[], horizon = 12, testWeeks = 12, cacheKey?: string): ForecastResult {
  const key = cacheKey ? `${cacheKey}|${horizon}|${series.length}|${sum(series)}` : '';
  if (key && cache.has(key)) return cache.get(key)!;

  const y = series;
  const n = y.length;
  const train = y.slice(0, n - testWeeks);
  const test = y.slice(n - testWeeks);
  const ids: ModelId[] = ['ma', 'ses', 'holt', 'hw'];

  const candidates = ids.map((id) => {
    const f = fitModel(id, train);
    if (!f) return { model: id, name: MODEL_NAMES[id], holdout: null as Metrics | null, pred: [] as number[] };
    const pred = f.forecast(testWeeks).map((v) => Math.max(0, v));
    return { model: id, name: MODEL_NAMES[id], holdout: metrics(test, pred), pred };
  });
  const valid = candidates.filter((c) => c.holdout);
  valid.sort((a, b) => a.holdout!.mape - b.holdout!.mape);
  const chosen = valid[0];

  const full = fitModel(chosen.model, y)!;
  const fc = full.forecast(horizon).map((v) => Math.max(0, v));
  const resid = y.map((v, i) => v - full.fitted[i]).filter((v) => !isNaN(v));
  const rs = sd(resid);
  const widen = (h: number) => rs * Math.sqrt(1 + (h - 1) * 0.18);
  const lower80 = fc.map((v, i) => Math.max(0, v - 1.2816 * widen(i + 1)));
  const upper80 = fc.map((v, i) => v + 1.2816 * widen(i + 1));
  const lower95 = fc.map((v, i) => Math.max(0, v - 1.96 * widen(i + 1)));
  const upper95 = fc.map((v, i) => v + 1.96 * widen(i + 1));
  const anomaly = detectAnomaly(y, full.fitted, rs || 1);

  const others = valid.slice(1).map((c) => `${c.name} ${(c.holdout!.mape * 100).toFixed(1)}%`).join(', ');
  const trendWord = anomaly.direction === 'up' ? 'rising' : anomaly.direction === 'down' ? 'falling' : 'stable';
  const explanation =
    `${chosen.name} was selected because it had the lowest error on the ${testWeeks}-week holdout ` +
    `(MAPE ${(chosen.holdout!.mape * 100).toFixed(1)}%${others ? `; ${others}` : ''}). Models were trained on weeks 1–${n - testWeeks} ` +
    `and tested on weeks ${n - testWeeks + 1}–${n}, then refitted on all ${n} completed weeks. ` +
    `Recent consumption is ${trendWord} (${(anomaly.changePct * 100).toFixed(0)}% vs the previous 12 weeks).`;

  const result: ForecastResult = {
    model: chosen.model, modelName: chosen.name, params: full.params, history: y, fitted: full.fitted, forecast: fc,
    lower80, upper80, lower95, upper95, testWeeks, trainWeeks: n - testWeeks, testPred: chosen.pred, holdout: chosen.holdout!,
    candidates: candidates.map((c) => ({ model: c.model, name: c.name, holdout: c.holdout })), residualSd: rs, anomaly, explanation,
  };
  if (key) {
    if (cache.size > 400) cache.clear();
    cache.set(key, result);
  }
  return result;
}

export function clearForecastCache() {
  cache.clear();
}
