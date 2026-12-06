import type { DB } from '../types';
import type { Page } from '../router';
import { allRecommendations, assessSignal, facility, product, signalChange, supplier, type Recommendation } from './engine';
import { daysBetween, fmtDate, todayISO } from './util';
import type { SourceId } from './sources';

export interface Alert {
  id: string;
  severity: 'critical' | 'warning' | 'info' | 'good';
  kind: 'stockout' | 'consumption' | 'expiry' | 'signal' | 'supplier' | 'network';
  title: string;
  what: string;
  why: string;
  action: string;
  go: { page: Page; params?: Record<string, string> };
  /** Where the information comes from. */
  sources: SourceId[];
}

export function buildAlerts(db: DB, fid: string, recs?: Recommendation[]): Alert[] {
  const R = recs ?? allRecommendations(db, fid);
  const out: Alert[] = [];
  const today = todayISO();
  const u = (r: Recommendation) => r.product.unit + (r.product.unit.endsWith('s') ? '' : 's');

  for (const r of R.filter((x) => x.risk === 'critical' || x.risk === 'high').slice(0, 4)) {
    const d = Math.max(0, Math.floor(r.daysWithArrivals));
    out.push({
      id: `so-${r.productId}`, severity: r.risk === 'critical' ? 'critical' : 'warning', kind: 'stockout', sources: r.drivers,
      title: `${r.risk === 'critical' ? 'High' : 'Elevated'} stockout risk: ${r.product.name}`,
      what: `${r.stock.usable.toLocaleString()} ${u(r)} left; projected to run out in about ${d} day${d === 1 ? '' : 's'}${r.onOrder ? ` even with ${r.onOrder.toLocaleString()} incoming` : ''}.`,
      why: r.networkAdvised
        ? `The fastest available supplier needs ${r.leadDays} days, so a new order cannot arrive before stock runs out.`
        : `Stock is below the reorder point of ${r.reorderPoint.toLocaleString()} (lead time ${r.leadDays} days plus safety stock).`,
      action: r.networkAdvised ? `Request eligible surplus from the network now and order ${r.suggestedQty.toLocaleString()} ${u(r)} to rebuild stock.` : `Review the recommendation to order ${r.suggestedQty.toLocaleString()} ${u(r)} by ${fmtDate(r.recommendedDate, false)}.`,
      go: r.networkAdvised ? { page: 'network', params: { tab: 'find', product: r.productId, qty: String(Math.max(r.suggestedQty, Math.ceil(r.dailyRate * 14))) } } : { page: 'procurement', params: { product: r.productId } },
    });
  }

  for (const r of R.filter((x) => x.forecast.anomaly.flagged && x.forecast.anomaly.direction === 'up')) {
    out.push({
      id: `an-${r.productId}`, severity: 'warning', kind: 'consumption', sources: ['consumption', ...(r.drivers.includes('signal') ? ['signal' as const] : [])],
      title: `Unusual consumption increase: ${r.product.name}`,
      what: `Last 4 weeks averaged ${Math.round(r.forecast.anomaly.recentMean).toLocaleString()} ${u(r)}/week, ${(r.forecast.anomaly.changePct * 100).toFixed(0)}% above the prior 12 weeks.`,
      why: 'A sustained shift makes forecasts less certain and can deplete stock faster than planned.',
      action: 'Open Demand Intelligence to check the trend, related signals and forecast.',
      go: { page: 'demand', params: { product: r.productId } },
    });
  }

  const nearList = R.filter((r) => r.stock.nearExpiry > 0);
  for (const r of nearList.slice(0, 2)) {
    const days = r.stock.nextExpiry ? daysBetween(today, r.stock.nextExpiry) : 0;
    const willUse = r.dailyRate * days;
    const atRisk = Math.max(0, Math.round(r.stock.fefo[0].qty - willUse));
    out.push({
      id: `ex-${r.productId}`, severity: atRisk > 0 ? 'warning' : 'info', kind: 'expiry', sources: ['inventory', 'forecast'],
      title: `Approaching expiry: ${r.product.name}`,
      what: `Batch ${r.stock.fefo[0].batchNo} (${r.stock.fefo[0].qty.toLocaleString()} ${u(r)}) expires ${fmtDate(r.stock.fefo[0].expiry)} — in ${days} days.`,
      why: atRisk > 0 ? `At the forecast rate about ${atRisk.toLocaleString()} ${u(r)} may expire unused.` : 'Forecast use should consume this batch before expiry if issued first (FEFO).',
      action: atRisk > 0 ? 'Issue this batch first and consider listing the excess for an eligible facility.' : 'Keep issuing this batch first (FEFO).',
      go: { page: 'inventory', params: { product: r.productId } },
    });
  }
  const expired = R.filter((r) => r.stock.expired > 0);
  if (expired.length) {
    out.push({
      id: 'expired', severity: 'warning', kind: 'expiry', sources: ['inventory'], title: `Expired stock on hand (${expired.length} product${expired.length > 1 ? 's' : ''})`,
      what: expired.map((r) => `${r.product.name}: ${r.stock.expired.toLocaleString()} ${u(r)}`).join('; ') + '.',
      why: 'Expired items must be quarantined so they are never dispensed, and recorded for waste reporting.',
      action: 'Write off and quarantine for disposal.',
      go: { page: 'inventory', params: { filter: 'expired' } },
    });
  }

  for (const s of db.signals) {
    const a = assessSignal(db, s, fid);
    if (a.verdict !== 'Supports demand review') continue;
    out.push({
      id: `sg-${s.id}`, severity: 'info', kind: 'signal', sources: ['signal', 'consumption'], title: `Public-health signal: ${s.disease} in ${s.state}`,
      what: `${s.measure} rose from ${s.previous} to ${s.current} (${(signalChange(s) * 100).toFixed(0)}%) in ${s.period}${s.origin === 'demo' ? ' (demo values)' : ''}.`,
      why: `Mapped commodities (${a.products.map((p) => p.name).slice(0, 3).join(', ')}) are also rising here. This supports a review; it does not prove future demand.`,
      action: 'Review mapped products in Demand Intelligence.',
      go: { page: 'signals', params: { signal: s.id } },
    });
  }

  for (const it of db.stock[fid] ?? []) {
    const sup = supplier(db, it.supplierId);
    const c = sup?.catalogue.find((x) => x.productId === it.productId);
    if (sup && c && c.availability === 'Out of stock') {
      out.push({
        id: `sup-${it.productId}`, severity: 'warning', kind: 'supplier', sources: ['procurement'], title: `Supplier availability change: ${product(db, it.productId).name}`,
        what: `Your usual supplier, ${sup.name}, is out of stock.`,
        why: 'Re-ordering from the usual supplier will fail or be delayed.',
        action: 'Compare alternative suppliers and lead times.',
        go: { page: 'procurement', params: { tab: 'suppliers', product: it.productId } },
      });
    }
  }

  for (const t of db.transfers.filter((x) => x.supplyingFacilityId === fid && x.status === 'Submitted')) {
    out.push({
      id: `tr-${t.id}`, severity: t.urgency === 'Routine' ? 'info' : 'warning', kind: 'network', sources: ['network'],
      title: `Incoming ${t.urgency.toLowerCase()} request from ${facility(db, t.requestingFacilityId).short}`,
      what: `${t.qty.toLocaleString()} × ${product(db, t.productId).name} requested (${t.ref}).`,
      why: t.note ?? 'Another participating facility needs this resource.',
      action: 'Review and approve or decline the request.',
      go: { page: 'network', params: { tab: 'requests', transfer: t.id } },
    });
  }
  const order = { critical: 0, warning: 1, info: 2, good: 3 };
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}
