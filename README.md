# MedBridge

**Healthcare Intelligence & Resource Coordination Platform** · *Anticipate. Optimize. Connect.*

MedBridge helps hospitals in Nigeria (starting with Lagos) anticipate what they will need before they run out, make smarter procurement decisions, and find eligible resources at nearby facilities when they need them.

> Hackathon prototype. All hospital, supplier and network records are **synthetic demonstration data**, and public-health signal values are **illustrative** until real surveillance data is imported. No patient data is used.

---

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173 (also serves /api locally)
npm run build      # production build in dist/
npm run preview    # serve the production build
```

Requires Node 18+. Sign in from the demo access screen by choosing a facility and a role. **Hospital administrator** can do every step of the demo.

To restore the original demo data: **Settings → About this prototype → Reset demo data**.

## Demo journey (about 3 minutes)

1. **Overview**: Eko Central Hospital has products at risk; open the critical *Oral Rehydration Salts* alert.
2. **Inventory**: view stock, batches and expiry (FEFO). Try *Issue stock*: the FEFO plan is shown before you confirm.
3. **Demand Intelligence → Oral Rehydration Salts**: see the selected model, the 12-week holdout test, the prediction range and the unusual-week flags.
4. **External signal**: *Cholera · Lagos* (demo values) is assessed as *Supports demand review*, because the facility's own consumption of mapped commodities is also rising. Move the what-if slider; the scenario is never applied automatically.
5. **Stockout risk**: about 6 days of stock vs a 9-day fastest supplier lead time, so supply alone cannot arrive in time.
6. **Recommendation**: review the quantity, order date, evidence and confidence, then *Approve & draft PO*. Submit the PO and download it.
7. **Resource Network → Find resources**: Lekki Coast Specialist Hospital ranks first (score breakdown and map). An unverified facility and a short-dated listing are shown as *not eligible*.
8. **Submit a request**, then step through the six-step workflow: receiving approval → supplier approval (simulated) → pharmacist verification checklist → dispatch (simulated) → confirm receipt.
9. Stock is added to inventory, the forecasts and recommendations update, and **Impact & Reports** shows 1 simulated transfer.
10. **Incoming request**: Ikeja Mainland is asking Eko Central for oxytocin. Approve or decline it as the supplying facility.

## What works

| Area | Implemented |
|---|---|
| Live data (serverless API) | Vercel functions in `/api`: **`/api/weather`** merges NASA POWER daily rainfall, temperature and humidity for Lagos (about 800 days) with Open-Meteo for the latest days and a 7-day outlook; **`/api/who`** returns WHO Global Health Observatory indicators for Nigeria (malaria incidence, under-five mortality); **`/api/health`** confirms the API is up. No API keys are needed. Responses are cached at the edge, and weather falls back to calling NASA POWER directly from the browser if the API is unreachable. |
| Forecasting | Moving average, SES, Holt damped trend, Holt-Winters (52-week season) and a **ridge linear regression** (last week's demand, 4-week average, seasonal terms, plus live weekly rainfall, previous-week rainfall and temperature) are compared on a **time-based 12-week holdout**. The best model is refitted on all completed weeks; the app shows 80/95% prediction ranges, MAPE/MAE/RMSE and anomaly detection (z-score shift and residual outliers). |
| Recommendations | Days to stockout (simulated day by day, including incoming POs and transfers), safety stock `z·σ·√(L/7)`, reorder point, order-up-to quantity rounded to MOQ, recommended order date, supporting evidence and confidence. Users approve, review or dismiss, with an audit trail. |
| Inventory | Add, edit and delete with confirmation; receive stock; FEFO issue; batch adjustments with reasons; expired-stock write-off; movement history; search and filters; CSV export. |
| Procurement | Recommendation table, supplier directory, price comparison, PO creation (MOQ and availability validation), status tracking (Draft → Submitted → Confirmed → Delivered, which receives stock), and a printable PO plus CSV download. |
| Resource Network | **SOS emergency broadcast** (critical, pre-approved requests to the nearest verified facilities with eligible stock, plus a call list) and a proximity-ranked **active resource centres** card (opening status, distance and drive-time estimate, typical response time, direct line). Facility directory, surplus listings (eligibility: not expired or recalled, minimum shelf life, verified facility), scored matching (product, quantity, distance, expiry, freshness), map, six-step transfer workflow with pharmacist verification checklist and audit trail. |
| Source attribution | Demand Intelligence opens with **Intelligence by source** cards (consumption, inventory, procurement and suppliers, NCDC signals, network, weather/seasonality). Every alert, flagged product and evidence line carries a chip naming its data source. |
| Public Health Signals | Filters (disease, state, period, severity), map, period-on-period change, source and reporting date, demo/imported labels, and relevance assessment that never treats a signal as proof of demand. |
| Impact (SDG 12) | Every metric is labelled Measured, Estimated or Simulated. CSV and printable report export. |
| Data | CSV and **.xlsx** import with row-level validation for inventory batches, weekly consumption and surveillance signals. Downloadable templates. Data-source panel showing status, period covered and last update. |
| Access | Five roles with a permission matrix and per-facility data isolation. Network partners only see what a facility explicitly lists. |

## Demonstration-only parts

- Hospital data is stored in the browser (`localStorage`). The serverless API only fetches external data; it stores nothing.
- NASA POWER and WHO GHO are **live**. NCDC publishes weekly PDFs with no API, so signals come in through the import workflow (demo values until then). WorldPop and the Nigeria Health Facility Registry show as *Not connected*.
- Hospital consumption is synthetic, so the regression's weather coefficients are a working pipeline rather than a validated clinical finding. They become meaningful once real facility records are connected.
- In a transfer, the other facility's actions are triggered by buttons clearly labelled **Simulate … (demo)**.
- Sign-in is demo access without passwords.
- Maps are schematic SVG (approximate outlines) so they work offline. Swap in `react-leaflet` with OpenStreetMap tiles for production.

## Project structure

```
src/
  data/seed.ts         Synthetic facilities, products, 104 weeks of consumption, suppliers, listings, signals
  data/states.ts       State coordinates for signal mapping
  lib/live.ts          Live data client (/api/weather, /api/who), caching and weekly model features
api/
  weather.js           NASA POWER + Open-Meteo (Vercel serverless function)
  who.js               WHO Global Health Observatory indicators
  health.js            API health check
  lib/forecast.ts      Forecasting engine (models, holdout evaluation, intervals, anomalies)
  lib/engine.ts        Recommendation, signal assessment, matching, impact services
  lib/alerts.ts        Alert generation (what / why / action)
  lib/sheets.ts        CSV + XLSX parsing
  store.tsx            State, persistence, actions, roles & permissions
  components/          Layout (rail sidebar), charts (D3), maps, UI kit, import modal
  pages/               Login, Overview, Demand, Inventory, Procurement, Network, Signals, Impact, Settings
```

The stack is React 19 + TypeScript + Vite. Charts use `d3-scale`/`d3-shape`, icons come from `react-icons` (Lucide), `.xlsx` import uses `jszip`, and styling is plain CSS design tokens.

## Production roadmap

- **Backend**: FastAPI services (inventory, ingestion, forecasting, recommendation, procurement, matching, notifications) on PostgreSQL/Supabase with row-level security per facility.
- **Forecasting worker**: Python (pandas, statsmodels, scikit-learn), keeping the same holdout evaluation and adding regression on external features where available.
- **Connectors**: NCDC situation-report ingestion, WHO GHO API, NASA POWER API, WorldPop rasters and HFR facility lookup, each recording source, period and retrieval time.
- **Clinical governance**: the signal-to-commodity mapping must be reviewed and signed off by pharmacists and clinicians.

MedBridge never diagnoses patients or prescribes medication.
