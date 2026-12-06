/**
 * GET /api/weather?lat=6.45&lon=3.39&days=800
 *
 * Daily rainfall, temperature and humidity for a facility location.
 * - History: NASA POWER daily point API (no key). NASA runs a few days behind.
 * - Most recent days + 7-day outlook: Open-Meteo (no key) fills the gap.
 * Responses are cached at the edge for 3 hours.
 */
import { send, getJSON, query, ymd, addDays } from './_lib/http.js';

// Only locations in Nigeria are served, so this is not an open proxy.
const NG = { latMin: 4, latMax: 14, lonMin: 2.5, lonMax: 15 };
const num = (v, d) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);

export default async function handler(req, res) {
  const q = query(req);
  const lat = num(q.get('lat'), 6.4541);
  const lon = num(q.get('lon'), 3.3947);
  const days = Math.min(900, Math.max(30, Math.round(num(q.get('days'), 800))));
  if (lat < NG.latMin || lat > NG.latMax || lon < NG.lonMin || lon > NG.lonMax) {
    return send(res, 400, { error: 'Location must be inside Nigeria.' });
  }

  const today = new Date();
  const start = addDays(today, -days);
  const compact = (d) => ymd(d).replaceAll('-', '');
  const nasaUrl =
    `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=PRECTOTCORR,T2M,RH2M&community=AG` +
    `&latitude=${lat}&longitude=${lon}&start=${compact(start)}&end=${compact(today)}&format=JSON`;
  const omUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&daily=precipitation_sum,temperature_2m_mean,relative_humidity_2m_mean&past_days=14&forecast_days=7&timezone=Africa%2FLagos`;

  const [nasa, om] = await Promise.allSettled([getJSON(nasaUrl, 20000), getJSON(omUrl, 10000)]);

  const byDate = new Map();
  let nasaLast = null;
  if (nasa.status === 'fulfilled') {
    const p = nasa.value?.properties?.parameter ?? {};
    for (const [k, rain] of Object.entries(p.PRECTOTCORR ?? {})) {
      const temp = p.T2M?.[k];
      const rh = p.RH2M?.[k];
      if (rain === -999 || temp === -999) continue; // NASA's "not yet available" marker
      const d = `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}`;
      byDate.set(d, { d, rain, temp, rh: rh === -999 ? null : rh, src: 'nasa' });
      if (!nasaLast || d > nasaLast) nasaLast = d;
    }
  }

  const forecast = [];
  const todayStr = ymd(today);
  if (om.status === 'fulfilled') {
    const dd = om.value?.daily ?? {};
    (dd.time ?? []).forEach((d, i) => {
      const row = { d, rain: dd.precipitation_sum?.[i], temp: dd.temperature_2m_mean?.[i], rh: dd.relative_humidity_2m_mean?.[i] ?? null, src: 'open-meteo' };
      if (row.rain == null || row.temp == null) return;
      if (d > todayStr) forecast.push(row);
      else if (!byDate.has(d)) byDate.set(d, row); // fill the days NASA has not published yet
    });
  }

  if (!byDate.size) {
    return send(res, 502, {
      error: 'Weather providers unavailable',
      nasa: nasa.status === 'rejected' ? String(nasa.reason?.message ?? nasa.reason) : 'no data',
      openMeteo: om.status === 'rejected' ? String(om.reason?.message ?? om.reason) : 'no data',
    });
  }

  const daily = [...byDate.values()].sort((a, b) => a.d.localeCompare(b.d));
  send(res, 200, {
    location: { lat, lon },
    retrievedAt: new Date().toISOString(),
    providers: {
      nasaPower: { ok: nasa.status === 'fulfilled', lastDate: nasaLast },
      openMeteo: { ok: om.status === 'fulfilled', forecastDays: forecast.length },
    },
    units: { rain: 'mm/day', temp: '°C', rh: '%' },
    daily,
    forecast,
  }, 10800);
}
