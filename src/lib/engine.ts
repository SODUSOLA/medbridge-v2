/**
 * Intelligence, recommendation and matching services (client-side).
 * Every number here is computed from the records in the database.
 */
import type { Batch, CatalogueItem, DB, Facility, Listing, Product, PurchaseOrder, Signal, Supplier } from '../types';
import { forecastSeries, type ForecastResult } from './forecast';
import { addDays, clamp, daysBetween, haversineKm, mean, sum, todayISO } from './util';
import { SIGNAL_MAPPING } from '../data/seed';
import type { Evidence, SourceId } from './sources';
import { getWho, liveVersion, weatherSummary, weeklyExog, type Exog } from './live';

export const Z: Record<number, number> = { 0.9: 1.2816, 0.95: 1.6449, 0.99: 2.3263 };

export function weekDates(db: DB): string[] {
  const n = Object.values(Object.values(db.consumption)[0] ?? {})[0]?.length ?? 0;
  return Array.from({ length: n }, (_, i) => addDays(db.weekStart, i * 7));
}

export function product(db: DB, id: string): Product {
  return db.products.find((p) => p.id === id)!;
}
export function facility(db: DB, id: string): Facility {
  return db.facilities.find((f) => f.id === id)!;
}
export function supplier(db: DB, id: string): Supplier | undefined {
  return db.suppliers.find((s) => s.id === id);
}

/* ------------------------------ stock ------------------------------- */
export interface StockView {
  usable: number;
  expired: number;
  nearExpiry: number;
  total: number;
  fefo: Batch[]; // usable batches, earliest expiry first
  expiredBatches: Batch[];
  nextExpiry?: string;
}
export function stockView(db: DB, fid: string, pid: string, nearDays = 90): StockView {
  const today = todayISO();
  const item = db.stock[fid]?.find((s) => s.productId === pid);
  const batches = (item?.batches ?? []).filter((b) => b.qty > 0);
  const expiredBatches = batches.filter((b) => b.expiry <= today || b.recalled);
  const fefo = batches.filter((b) => b.expiry > today && !b.recalled).sort((a, b) => a.expiry.localeCompare(b.expiry));
  const usable = sum(fefo.map((b) => b.qty));
  const nearExpiry = sum(fefo.filter((b) => daysBetween(today, b.expiry) <= nearDays).map((b) => b.qty));
  return { usable, expired: sum(expiredBatches.map((b) => b.qty)), nearExpiry, total: usable + sum(expiredBatches.map((b) => b.qty)), fefo, expiredBatches, nextExpiry: fefo[0]?.expiry };
}

/* ---------------------------- forecasting ---------------------------- */
export function completedHistory(db: DB, fid: string, pid: string): number[] {
  const s = db.consumption[fid]?.[pid] ?? [];
  return s.slice(0, -1);
}
let exogMemo: { key: string; ex: Exog } | null = null;
/** Weekly model features (season + live weather) for the completed weeks plus the forecast horizon. */
export function exogFor(db: DB, h: number): Exog {
  const dates = weekDates(db);
  const done = dates.slice(0, -1);
  const key = `${db.weekStart}|${done.length}|${h}|${liveVersion()}`;
  if (exogMemo?.key === key) return exogMemo.ex;
  const last = done[done.length - 1] ?? db.weekStart;
  const future = Array.from({ length: h }, (_, k) => addDays(last, 7 * (k + 1)));
  const ex = weeklyExog([...done, ...future]);
  exogMemo = { key, ex };
  return ex;
}
export function forecastFor(db: DB, fid: string, pid: string): ForecastResult {
  const h = db.settings[fid]?.horizonWeeks ?? 12;
  return forecastSeries(completedHistory(db, fid, pid), h, 12, `${fid}:${pid}:v${liveVersion()}`, exogFor(db, h));
}

/* ---------------------------- signals -------------------------------- */
export function signalChange(s: Signal): number {
  return s.previous > 0 ? s.current / s.previous - 1 : NaN;
}
export interface SignalAssessment {
  signal: Signal;
  products: Product[];
  verdict: 'Supports demand review' | 'Monitor' | 'No mapped commodities' | 'Outside facility area';
  detail: string;
  consumptionChange?: number;
}
export function assessSignal(db: DB, s: Signal, fid: string): SignalAssessment {
  const f = facility(db, fid);
  const map = SIGNAL_MAPPING[s.disease];
  const groups = map?.groups ?? [];
  const products = db.products.filter((p) => p.tags.some((t) => groups.includes(t)));
  const ch = signalChange(s);
  if (!products.length) return { signal: s, products, verdict: 'No mapped commodities', detail: map?.rationale ?? 'No commodity mapping exists for this disease.' };
  if (s.state !== f.state) {
    return { signal: s, products, verdict: 'Outside facility area', detail: `Reported in ${s.state} State; ${f.short} is in ${f.state}. Kept for awareness only.` };
  }
  const changes = products.map((p) => forecastFor(db, fid, p.id).anomaly.changePct);
  const cons = mean(changes);
  const rising = ch > 0.25;
  if (rising && cons > 0.1) {
    return {
      signal: s, products, consumptionChange: cons, verdict: 'Supports demand review',
      detail: `Reported cases rose ${(ch * 100).toFixed(0)}% and this facility's use of mapped commodities is up ${(cons * 100).toFixed(0)}% vs the previous 12 weeks. Both point the same way, so a demand review is reasonable. This does not prove future demand.`,
    };
  }
  return {
    signal: s, products, consumptionChange: cons, verdict: 'Monitor',
    detail: rising
      ? `Reported cases rose ${(ch * 100).toFixed(0)}%, but facility consumption of mapped commodities has changed ${(cons * 100).toFixed(0)}%. No adjustment suggested yet; keep monitoring.`
      : `Reported cases changed ${isFinite(ch) ? (ch * 100).toFixed(0) + '%' : 'n/a'}. No demand review indicated.`,
  };
}
export function relatedSignals(db: DB, fid: string, pid: string): SignalAssessment[] {
  const p = product(db, pid);
  return db.signals
    .filter((s) => (SIGNAL_MAPPING[s.disease]?.groups ?? []).some((g) => p.tags.includes(g)))
    .map((s) => assessSignal(db, s, fid))
    .filter((a) => a.verdict === 'Supports demand review' || a.verdict === 'Monitor')
    .filter((a) => a.signal.state === facility(db, fid).state);
}

/* --------------------------- procurement ----------------------------- */
export function outstandingPOs(db: DB, fid: string, pid: string): { po: PurchaseOrder; qty: number }[] {
  return db.pos
    .filter((po) => po.facilityId === fid && (po.status === 'Submitted' || po.status === 'Confirmed'))
    .flatMap((po) => po.lines.filter((l) => l.productId === pid).map((l) => ({ po, qty: l.qty })));
}
export function incomingTransfers(db: DB, fid: string, pid: string) {
  return db.transfers.filter((t) => t.requestingFacilityId === fid && t.productId === pid && ['Supplier approved', 'Verified', 'In transit'].includes(t.status));
}
export function supplierOptions(db: DB, pid: string): { supplier: Supplier; item: CatalogueItem }[] {
  return db.suppliers
    .map((s) => ({ supplier: s, item: s.catalogue.find((c) => c.productId === pid)! }))
    .filter((x) => x.item)
    .sort((a, b) => a.item.price - b.item.price);
}

export type Risk = 'critical' | 'high' | 'watch' | 'ok';
export interface Recommendation {
  productId: string;
  product: Product;
  stock: StockView;
  avgWeekly: number;
  weeklyForecast: number[];
  next4: number;
  dailyRate: number;
  daysToStockout: number; // ignoring arrivals
  daysWithArrivals: number;
  onOrder: number;
  nextArrival?: { date: string; qty: number; ref: string };
  leadDays: number;
  supplier?: Supplier;
  supplierItem?: CatalogueItem;
  safetyStock: number;
  reorderPoint: number;
  suggestedQty: number;
  recommendedDate: string;
  orderNow: boolean;
  risk: Risk;
  confidence: 1 | 2 | 3;
  confidenceNote: string;
  forecast: ForecastResult;
  evidence: Evidence[];
  /** Data sources that explain why this product needs attention. */
  drivers: SourceId[];
  networkAdvised: boolean;
  estCost: number;
  signals: SignalAssessment[];
}

function simulateDays(stock: number, weekly: number[], arrivals: { day: number; qty: number }[], max = 365): number {
  let s = stock;
  for (let d = 0; d < max; d++) {
    for (const a of arrivals) if (a.day === d) s += a.qty;
    const rate = (weekly[Math.min(Math.floor(d / 7), weekly.length - 1)] ?? 0) / 7;
    s -= rate;
    if (s < 0) return d + Math.max(0, (s + rate) / Math.max(rate, 1e-9));
  }
  return max;
}

export function recommend(db: DB, fid: string, pid: string): Recommendation {
  const today = todayISO();
  const st = db.settings[fid];
  const p = product(db, pid);
  const sv = stockView(db, fid, pid, st.nearExpiryDays);
  const hist = completedHistory(db, fid, pid);
  const fc = forecastFor(db, fid, pid);
  const weekly = fc.forecast;
  const avgWeekly = mean(hist.slice(-8));
  const dailyRate = (weekly[0] ?? avgWeekly) / 7;

  const pos = outstandingPOs(db, fid, pid);
  const trs = incomingTransfers(db, fid, pid);
  const arrivals = [
    ...pos.map((x) => ({ day: Math.max(0, daysBetween(today, x.po.expectedAt)), qty: x.qty, ref: x.po.number, date: x.po.expectedAt })),
    ...trs.map((t) => ({ day: 1, qty: t.qty, ref: t.ref, date: addDays(today, 1) })),
  ].sort((a, b) => a.day - b.day);
  const onOrder = sum(arrivals.map((a) => a.qty));

  const dts = simulateDays(sv.usable, weekly, []);
  const dta = simulateDays(sv.usable, weekly, arrivals);

  // Supplier choice: among available suppliers, prefer the cheapest that can deliver before stockout; else the fastest.
  const opts = supplierOptions(db, pid).filter((o) => o.item.availability !== 'Out of stock');
  const inTime = opts.filter((o) => o.item.leadDays < dta);
  const pick = inTime.length ? inTime[0] : [...opts].sort((a, b) => a.item.leadDays - b.item.leadDays)[0];
  const leadDays = pick?.item.leadDays ?? 14;

  const z = Z[st.serviceLevel] ?? 1.6449;
  const sdW = Math.max(fc.residualSd, avgWeekly * 0.08);
  const safetyStock = Math.ceil(z * sdW * Math.sqrt(leadDays / 7));
  const demandDuring = (days: number) => {
    let s = 0;
    for (let d = 0; d < days; d++) s += (weekly[Math.min(Math.floor(d / 7), weekly.length - 1)] ?? 0) / 7;
    return s;
  };
  const reorderPoint = Math.ceil(demandDuring(leadDays) + safetyStock);
  const target = demandDuring(leadDays + st.reviewDays) + safetyStock;
  let suggested = Math.max(0, target - sv.usable - onOrder);
  const moq = pick?.item.moq ?? 1;
  if (suggested > 0) suggested = Math.max(moq, Math.ceil(suggested / moq) * moq);

  const orderInDays = Math.floor(dta - leadDays - 2);
  const orderNow = suggested > 0 && orderInDays <= 0;
  const recommendedDate = suggested > 0 ? addDays(today, Math.max(0, orderInDays)) : addDays(today, Math.max(0, Math.floor(dta - leadDays - st.reviewDays)));

  let risk: Risk = 'ok';
  if (sv.usable <= 0 || dta < leadDays) risk = 'critical';
  else if (sv.usable + onOrder < reorderPoint || dta < leadDays + 7) risk = 'high';
  else if (dta < leadDays + st.reviewDays + 7 || suggested > 0) risk = 'watch';

  let confidence: 1 | 2 | 3 = fc.holdout.mape < 0.12 ? 3 : fc.holdout.mape < 0.25 ? 2 : 1;
  let confidenceNote = `Holdout MAPE ${(fc.holdout.mape * 100).toFixed(1)}% over the last 12 weeks.`;
  if (fc.anomaly.flagged && confidence > 1) {
    confidence = (confidence - 1) as 1 | 2;
    confidenceNote += ' Lowered one level because recent consumption has shifted from its usual pattern.';
  }

  const signals = relatedSignals(db, fid, pid);
  const networkAdvised = risk === 'critical';
  const u = p.unit + (p.unit.endsWith('s') ? '' : 's');
  const evidence: Evidence[] = [];
  const E = (source: SourceId, text: string) => evidence.push({ source, text });
  E('consumption', `Average use of ${Math.round(avgWeekly).toLocaleString()} ${u}/week over the last 8 weeks (${fc.anomaly.changePct >= 0 ? '+' : ''}${(fc.anomaly.changePct * 100).toFixed(0)}% vs the previous 12 weeks${fc.anomaly.flagged ? ', flagged as unusual' : ''}).`);
  E('forecast', `Forecast of ${Math.round(sum(weekly.slice(0, 4))).toLocaleString()} ${u} over the next 4 weeks (${fc.modelName}, holdout MAPE ${(fc.holdout.mape * 100).toFixed(1)}%).`);
  E('inventory', `Usable stock of ${sv.usable.toLocaleString()} ${u} covers about ${Math.max(0, Math.floor(dts))} days at the forecast rate.`);
  if (arrivals.length) E('procurement', `Incoming: ${arrivals.map((a) => `${a.qty.toLocaleString()} via ${a.ref} (${a.date})`).join('; ')}.`);
  if (pick) E('procurement', `${inTime.length ? 'Selected' : 'Fastest available'} supplier: ${pick.supplier.name}, lead time ${pick.item.leadDays} days, ₦${pick.item.price.toLocaleString()}/${p.unit}, MOQ ${pick.item.moq}.`);
  const oos = supplierOptions(db, pid).filter((o) => o.item.availability === 'Out of stock');
  if (oos.length) E('procurement', `Out of stock at: ${oos.map((o) => o.supplier.name).join(', ')}.`);
  if (sv.nearExpiry > 0) E('inventory', `${sv.nearExpiry.toLocaleString()} ${u} expire within ${st.nearExpiryDays} days; issue first (FEFO).`);
  for (const sa of signals) E('signal', `${sa.signal.disease}, ${sa.signal.state}: ${sa.signal.previous} → ${sa.signal.current} ${sa.signal.measure.toLowerCase()} (${sa.signal.origin === 'demo' ? 'demo values' : 'imported'}) — ${sa.verdict.toLowerCase()}. Context only, not proof of demand.`);
  const ws = weatherSummary();
  if (ws && p.tags.some((t) => ['diarrhoeal', 'malaria', 'respiratory'].includes(t))) {
    const chg = ws.rainChange == null ? '' : ` (${ws.rainChange >= 0 ? '+' : ''}${(ws.rainChange * 100).toFixed(0)}% vs the same period last year)`;
    E('weather', `Lagos rainfall: ${ws.rain14.toFixed(0)} mm in the 14 days to ${ws.lastDate}${chg}${ws.next7 != null ? `; ${ws.next7.toFixed(0)} mm forecast for the next 7 days` : ''}. Live from NASA POWER${ws.next7 != null ? ' and Open-Meteo' : ''}; used as a model input, not proof of demand.`);
  }
  const mal = getWho()?.indicators?.malariaIncidence;
  if (mal && p.tags.includes('malaria')) E('who', `WHO GHO: estimated malaria incidence in Nigeria ${mal.latest.value} per 1,000 population at risk (${mal.latest.year}). National context only.`);
  if (networkAdvised) E('network', 'No supplier delivery can arrive before the projected stockout. Check the Resource Network for eligible surplus nearby.');

  const drivers: SourceId[] = [];
  if (fc.anomaly.direction === 'up' && (fc.anomaly.flagged || fc.anomaly.changePct > 0.15)) drivers.push('consumption');
  if (signals.some((x) => x.verdict === 'Supports demand review')) drivers.push('signal');
  if (risk !== 'ok' || sv.nearExpiry > 0) drivers.push('inventory');
  if (risk !== 'ok') drivers.push('forecast');
  if (risk === 'critical' || oos.some((o) => o.supplier.id === db.stock[fid]?.find((x) => x.productId === pid)?.supplierId) || (risk === 'high' && leadDays >= 9)) drivers.push('procurement');
  if (networkAdvised) drivers.push('network');

  return {
    productId: pid, product: p, stock: sv, avgWeekly, weeklyForecast: weekly, next4: sum(weekly.slice(0, 4)), dailyRate,
    daysToStockout: dts, daysWithArrivals: dta, onOrder, nextArrival: arrivals[0] ? { date: arrivals[0].date, qty: arrivals[0].qty, ref: arrivals[0].ref } : undefined,
    leadDays, supplier: pick?.supplier, supplierItem: pick?.item, safetyStock, reorderPoint, suggestedQty: suggested, recommendedDate, orderNow,
    risk, confidence, confidenceNote, forecast: fc, evidence, drivers, networkAdvised, estCost: suggested * (pick?.item.price ?? p.unitPrice), signals,
  };
}

const RISK_ORDER: Record<Risk, number> = { critical: 0, high: 1, watch: 2, ok: 3 };
export function allRecommendations(db: DB, fid: string): Recommendation[] {
  if (!db.stock[fid]) return [];
  return db.stock[fid].map((s) => recommend(db, fid, s.productId)).sort((a, b) => RISK_ORDER[a.risk] - RISK_ORDER[b.risk] || a.daysWithArrivals - b.daysWithArrivals);
}

/* ---------------------------- matching ------------------------------- */
export interface Match {
  listing: Listing;
  facility: Facility;
  distanceKm: number;
  daysToExpiry: number;
  eligible: boolean;
  reasons: string[]; // why ineligible
  score: number;
  parts: { label: string; value: number; max: number }[];
}
export function findMatches(db: DB, fid: string, pid: string, qtyNeeded: number): Match[] {
  const today = todayISO();
  const me = facility(db, fid);
  const near = db.settings[fid]?.nearExpiryDays ?? 90;
  return db.listings
    .filter((l) => l.productId === pid && l.facilityId !== fid && l.status === 'Available' && l.qty > 0)
    .map((l) => {
      const f = facility(db, l.facilityId);
      const distanceKm = haversineKm(me.lat, me.lon, f.lat, f.lon);
      const daysToExpiry = daysBetween(today, l.expiry);
      const reasons: string[] = [];
      if (daysToExpiry <= 0) reasons.push('Expired');
      else if (daysToExpiry < near) reasons.push(`Expires in ${daysToExpiry} days (minimum ${near})`);
      if (f.verified !== 'Verified') reasons.push('Facility pending verification');
      if (!f.participating) reasons.push('Facility not participating');
      const qtyScore = clamp(l.qty / Math.max(qtyNeeded, 1), 0, 1);
      const distScore = clamp(1 - distanceKm / 45, 0, 1);
      const expScore = daysToExpiry >= 180 ? 1 : daysToExpiry >= near ? 0.6 : 0;
      const freshness = clamp(1 - daysBetween(l.confirmedAt, today) / 14, 0, 1);
      const parts = [
        { label: 'Product match', value: 30, max: 30 },
        { label: 'Quantity coverage', value: Math.round(25 * qtyScore), max: 25 },
        { label: 'Distance', value: Math.round(20 * distScore), max: 20 },
        { label: 'Expiry suitability', value: Math.round(15 * expScore), max: 15 },
        { label: 'Recently confirmed', value: Math.round(10 * freshness), max: 10 },
      ];
      return { listing: l, facility: f, distanceKm, daysToExpiry, eligible: reasons.length === 0, reasons, score: sum(parts.map((p) => p.value)), parts };
    })
    .sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.score - a.score);
}

/** Check whether a batch may be listed for transfer. */
export function listingEligibility(db: DB, fid: string, b: Batch | undefined, qty: number): string[] {
  const errs: string[] = [];
  const today = todayISO();
  const near = db.settings[fid]?.nearExpiryDays ?? 90;
  if (!b) return ['Select a batch'];
  if (b.recalled) errs.push('This batch is recalled and cannot be listed.');
  if (b.expiry <= today) errs.push('Expired stock cannot be listed.');
  else if (daysBetween(today, b.expiry) < near) errs.push(`Batch expires in ${daysBetween(today, b.expiry)} days; listings need at least ${near} days of shelf life.`);
  if (!(qty > 0)) errs.push('Enter a quantity greater than zero.');
  if (qty > b.qty) errs.push(`Only ${b.qty.toLocaleString()} units are in this batch.`);
  return errs;
}

/* ----------------------------- impact -------------------------------- */
export function impactMetrics(db: DB, fid: string) {
  const recs = allRecommendations(db, fid);
  let expiredQty = 0, expiredValue = 0, nearValue = 0, stockValue = 0;
  for (const r of recs) {
    expiredQty += r.stock.expired;
    expiredValue += r.stock.expired * r.product.unitPrice;
    nearValue += r.stock.nearExpiry * r.product.unitPrice;
    stockValue += r.stock.usable * r.product.unitPrice;
  }
  const writeOffs = db.movements.filter((m) => m.facilityId === fid && m.type === 'write-off');
  const writtenOffQty = sum(writeOffs.map((m) => m.qty));
  const writtenOffValue = sum(writeOffs.map((m) => m.qty * product(db, m.productId).unitPrice));
  const recPOs = db.pos.filter((p) => p.facilityId === fid && p.fromRecommendation && p.status !== 'Cancelled');
  const savings = sum(recPOs.map((p) => (p.benchmarkTotal ?? 0) - sum(p.lines.map((l) => l.qty * l.unitPrice))));
  const done = db.transfers.filter((t) => t.status === 'Completed' && (t.requestingFacilityId === fid || t.supplyingFacilityId === fid));
  const received = done.filter((t) => t.requestingFacilityId === fid);
  const supplied = done.filter((t) => t.supplyingFacilityId === fid);
  const accuracy = mean(recs.map((r) => 1 - r.forecast.holdout.mape));
  const stockouts = db.activity.filter((a) => a.facilityId === fid && a.text.startsWith('Stockout recorded')).length;
  const atRisk = recs.filter((r) => r.risk === 'critical' || r.risk === 'high').length;
  const covers = recs.map((r) => r.stock.usable / Math.max(r.avgWeekly, 1)).sort((a, b) => a - b);
  const medianCover = covers[Math.floor(covers.length / 2)] ?? 0;
  const suppliedNearValue = sum(supplied.map((t) => t.qty * product(db, t.productId).unitPrice));
  return {
    recs, expiredQty, expiredValue, nearValue, stockValue, writtenOffQty, writtenOffValue, savings, recPOs, done, received, supplied,
    accuracy, stockouts, atRisk, medianCover, suppliedNearValue,
    redirectedQty: sum(done.map((t) => t.qty)),
  };
}
