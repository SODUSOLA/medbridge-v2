/**
 * GET /api/who
 *
 * National health indicators for Nigeria from the WHO Global Health Observatory
 * (OData API, no key). WHO does not allow direct browser calls (no CORS),
 * which is why this goes through the MedBridge API. Cached for 24 hours.
 */
import { send, getJSON } from './_lib/http.js';

const INDICATORS = [
  { code: 'MALARIA_EST_INCIDENCE', key: 'malariaIncidence', label: 'Estimated malaria incidence', unit: 'per 1,000 population at risk' },
  { code: 'MDG_0000000007', key: 'under5Mortality', label: 'Under-five mortality rate', unit: 'per 1,000 live births', dim1: 'SEX_BTSX' },
];

export default async function handler(req, res) {
  const results = await Promise.allSettled(
    INDICATORS.map((ind) => getJSON(`https://ghoapi.azureedge.net/api/${ind.code}?$filter=SpatialDim%20eq%20'NGA'`, 15000)),
  );
  const indicators = {};
  results.forEach((r, i) => {
    const ind = INDICATORS[i];
    if (r.status !== 'fulfilled') return;
    const rows = (r.value?.value ?? [])
      .filter((x) => x.NumericValue != null && (!ind.dim1 || x.Dim1 === ind.dim1))
      .sort((a, b) => a.TimeDim - b.TimeDim);
    if (!rows.length) return;
    const last = rows[rows.length - 1];
    indicators[ind.key] = {
      code: ind.code, label: ind.label, unit: ind.unit,
      latest: { year: last.TimeDim, value: Math.round(last.NumericValue * 10) / 10 },
      series: rows.slice(-10).map((x) => ({ year: x.TimeDim, value: Math.round(x.NumericValue * 10) / 10 })),
    };
  });
  if (!Object.keys(indicators).length) return send(res, 502, { error: 'WHO GHO unavailable' });
  send(res, 200, { country: 'NGA', source: 'WHO Global Health Observatory', retrievedAt: new Date().toISOString(), indicators }, 86400);
}
