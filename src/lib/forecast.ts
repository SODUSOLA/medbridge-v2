/**
 * MedBridge forecasting engine.
 *
 * Candidate models are fitted on a training window and compared on a
 * time-based holdout (the most recent `testWeeks` completed weeks). The model
 * with the lowest holdout error is refitted on all completed weeks and used to
 * forecast. Future data is never used to predict the past.
 */
import { mean, sd, sum } from './util';
import type { Exog } from './live';

export type ModelId = 'ma' | 'ses' | 'holt' | 'hw' | 'reg';

export const MODEL_NAMES: Record<ModelId, string> = {
  ma: '8-week moving average',
  ses: 'Simple exponential smoothing',
  holt: "Holt's damped trend",
  hw: 'Holt-Winters (additive, 52-week season)',
  reg: 'Linear regression (demand lags + season + weather)',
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


/* ----------------------- linear regression (ridge) -------------------- */
/**
 * Predicts week t from: last week's demand, the 4-week average, seasonal terms
 * (sine/cosine of week of year) and, when live weather is connected, that week's
 * rainfall, the previous week's rainfall and mean temperature (NASA POWER).
 * Features are standardised and fitted by ridge-regularised least squares.
 * Multi-week forecasts are recursive: each prediction feeds the next week's lags.
 */
export const REG_FEATURES_BASE = ['lag1', 'avg4', 'sin52', 'cos52'];
export const REG_FEATURES_WEATHER = ['rain', 'rainLag1', 'temp'];

function regRow(y: number[], t: number, ex: Exog, useW: boolean): number[] {
  const w = ex.woy[t] ?? ((ex.woy[ex.woy.length - 1] ?? 1) + t - ex.woy.length + 1);
  const ang = (2 * Math.PI * w) / 52;
  const row = [y[t - 1], mean(y.slice(t - 4, t)), Math.sin(ang), Math.cos(ang)];
  if (useW) {
    const r = ex.rain!, tp = ex.temp!;
    const at = (a: number[], i: number) => a[Math.min(Math.max(i, 0), a.length - 1)];
    row.push(at(r, t), at(r, t - 1), at(tp, t));
  }
  return row;
}

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / d;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / (r[i] || 1e-12));
}

function fitReg(y: number[], ex?: Exog): Fit | null {
  if (!ex || y.length < 30) return null;
  const useW = !!(ex.rain && ex.temp && ex.rain.length >= y.length);
  const names = useW ? [...REG_FEATURES_BASE, ...REG_FEATURES_WEATHER] : REG_FEATURES_BASE;
  const X: number[][] = [];
  const Y: number[] = [];
  for (let t = 4; t < y.length; t++) { X.push(regRow(y, t, ex, useW)); Y.push(y[t]); }
  const k = names.length;
  const mu = names.map((_, j) => mean(X.map((r) => r[j])));
  const sg = names.map((_, j) => sd(X.map((r) => r[j])) || 1);
  const yMu = mean(Y);
  const Z = X.map((r) => r.map((v, j) => (v - mu[j]) / sg[j]));
  const lambda = 2;
  const A = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => sum(Z.map((r) => r[i] * r[j])) + (i === j ? lambda : 0)));
  const b = Array.from({ length: k }, (_, i) => sum(Z.map((r, n) => r[i] * (Y[n] - yMu))));
  const beta = solve(A, b);
  const predict = (row: number[]) => yMu + sum(row.map((v, j) => beta[j] * ((v - mu[j]) / sg[j])));
  const fitted = y.map((_, t) => (t >= 4 ? predict(regRow(y, t, ex, useW)) : NaN));
  const fy = fitted.slice(4);
  const ssRes = sum(Y.map((v, i) => (v - fy[i]) ** 2));
  const ssTot = sum(Y.map((v) => (v - yMu) ** 2)) || 1;
  const params: Record<string, number> = {};
  names.forEach((nm, j) => { params[`β_${nm}`] = Math.round(beta[j] * 100) / 100; });
  params['R²'] = Math.round((1 - ssRes / ssTot) * 1000) / 1000;
  params['λ'] = lambda;
  return {
    fitted,
    forecast: (h) => {
      const ext = y.slice();
      for (let i = 0; i < h; i++) ext.push(Math.max(0, predict(regRow(ext, ext.length, ex, useW))));
      return ext.slice(y.length);
    },
    params,
  };
}

function fitModel(id: ModelId, y: number[], ex?: Exog): Fit | null {
  switch (id) {
    case 'ma': return y.length >= 10 ? fitMA(y) : null;
    case 'ses': return y.length >= 6 ? fitSES(y) : null;
    case 'holt': return y.length >= 8 ? fitHolt(y) : null;
    case 'hw': return fitHW(y);
    case 'reg': return fitReg(y, ex);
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

export function forecastSeries(series: number[], horizon = 12, testWeeks = 12, cacheKey?: string, exog?: Exog): ForecastResult {
  const key = cacheKey ? `${cacheKey}|${horizon}|${series.length}|${sum(series)}` : '';
  if (key && cache.has(key)) return cache.get(key)!;

  const y = series;
  const n = y.length;
  const train = y.slice(0, n - testWeeks);
  const test = y.slice(n - testWeeks);
  const ids: ModelId[] = ['ma', 'ses', 'holt', 'hw', 'reg'];
  const regName = exog?.rain ? MODEL_NAMES.reg : 'Linear regression (demand lags + season)';
  const nameOf = (id: ModelId) => (id === 'reg' ? regName : MODEL_NAMES[id]);

  const candidates = ids.map((id) => {
    const f = fitModel(id, train, exog);
    if (!f) return { model: id, name: nameOf(id), holdout: null as Metrics | null, pred: [] as number[] };
    const pred = f.forecast(testWeeks).map((v) => Math.max(0, v));
    return { model: id, name: nameOf(id), holdout: metrics(test, pred), pred };
  });
  const valid = candidates.filter((c) => c.holdout);
  valid.sort((a, b) => a.holdout!.mape - b.holdout!.mape);
  const chosen = valid[0];

  const full = fitModel(chosen.model, y, exog)!;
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
