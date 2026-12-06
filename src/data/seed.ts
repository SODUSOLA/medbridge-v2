import type {
  Activity, Batch, CatalogueItem, DB, DataSourceInfo, Facility, FacilitySettings, Listing, Movement,
  Product, PurchaseOrder, Signal, StockItem, Supplier, TransferRequest,
} from '../types';
import { addDays, gaussian, mean, mondayOf, mulberry32, parseISO, todayISO, toISO } from '../lib/util';

export const DB_VERSION = 4;
export const HISTORY_WEEKS = 104; // two full years of completed weeks

/* ------------------------------------------------------------------ */
/* Reference data (all demonstration data, clearly labelled in the UI) */
/* ------------------------------------------------------------------ */

export const FACILITIES: Facility[] = [
  {
    id: 'eko', name: 'Eko Central Hospital', short: 'Eko Central', type: 'General Hospital', lga: 'Lagos Island',
    state: 'Lagos', address: '14 Broad Street, Lagos Island', lat: 6.4541, lon: 3.3947, phone: '+234 801 000 1101',
    email: 'pharmacy@ekocentral.demo', verified: 'Verified', participating: true, catchment: 412000,
    scenario: 'Rising demand for diarrhoeal-disease commodities', hasInventory: true,
   open24h: true, hours: [0, 24], emergencyLine: '+234 801 000 1199', avgResponseMins: 18, },
  {
    id: 'lekki', name: 'Lekki Coast Specialist Hospital', short: 'Lekki Coast', type: 'Specialist Hospital', lga: 'Eti-Osa',
    state: 'Lagos', address: '7 Admiralty Way, Lekki Phase 1', lat: 6.4478, lon: 3.4723, phone: '+234 801 000 2202',
    email: 'stores@lekkicoast.demo', verified: 'Verified', participating: true, catchment: 286000,
    scenario: 'Holding surplus eligible stock', hasInventory: true,
   open24h: true, hours: [0, 24], emergencyLine: '+234 801 000 2299', avgResponseMins: 22, },
  {
    id: 'ikeja', name: 'Ikeja Mainland Medical Centre', short: 'Ikeja Mainland', type: 'Teaching Hospital', lga: 'Ikeja',
    state: 'Lagos', address: '3 Oba Akran Avenue, Ikeja', lat: 6.6018, lon: 3.3515, phone: '+234 801 000 3303',
    email: 'pharmacy@ikejamainland.demo', verified: 'Verified', participating: true, catchment: 538000,
    scenario: 'Urgent request for a maternal-health commodity', hasInventory: true,
   open24h: true, hours: [0, 24], emergencyLine: '+234 801 000 3399', avgResponseMins: 15, },
  {
    id: 'surulere', name: 'Surulere Community Health Centre', short: 'Surulere CHC', type: 'Primary Health Centre', lga: 'Surulere',
    state: 'Lagos', address: '21 Adeniran Ogunsanya Street, Surulere', lat: 6.4969, lon: 3.354, phone: '+234 801 000 4404',
    email: 'chc@surulere.demo', verified: 'Verified', participating: true, catchment: 164000, hasInventory: false,
   open24h: false, hours: [8, 20], emergencyLine: '+234 801 000 4499', avgResponseMins: 45, },
  {
    id: 'yaba', name: 'Yaba Children & Family Clinic', short: 'Yaba Family', type: 'Private Hospital', lga: 'Yaba',
    state: 'Lagos', address: '9 Herbert Macaulay Way, Yaba', lat: 6.5095, lon: 3.3711, phone: '+234 801 000 5505',
    email: 'admin@yabafamily.demo', verified: 'Verified', participating: true, catchment: 98000, hasInventory: false,
   open24h: false, hours: [8, 22], emergencyLine: '+234 801 000 5599', avgResponseMins: 35, },
  {
    id: 'ikorodu', name: 'Ikorodu Riverside Hospital', short: 'Ikorodu Riverside', type: 'General Hospital', lga: 'Ikorodu',
    state: 'Lagos', address: '40 Lagos Road, Ikorodu', lat: 6.6194, lon: 3.5105, phone: '+234 801 000 6606',
    email: 'stores@ikoroduriverside.demo', verified: 'Verified', participating: true, catchment: 351000, hasInventory: false,
   open24h: true, hours: [0, 24], emergencyLine: '+234 801 000 6699', avgResponseMins: 40, },
  {
    id: 'badagry', name: 'Badagry Coastal Health Centre', short: 'Badagry Coastal', type: 'Primary Health Centre', lga: 'Badagry',
    state: 'Lagos', address: '2 Marina Road, Badagry', lat: 6.4153, lon: 2.8813, phone: '+234 801 000 7707',
    email: 'phc@badagrycoastal.demo', verified: 'Pending verification', participating: true, catchment: 121000, hasInventory: false,
   open24h: false, hours: [8, 18], emergencyLine: '+234 801 000 7799', avgResponseMins: 90, },
];

export const PRODUCTS: Product[] = [
  { id: 'act', name: 'Artemether-Lumefantrine', category: 'Antimalarials', strength: '20/120 mg · 24 tabs', unit: 'pack', unitPrice: 1850, coldChain: false, tags: ['malaria'] },
  { id: 'rdt', name: 'Malaria Rapid Diagnostic Test', category: 'Diagnostics', strength: 'Pf/Pan', unit: 'test', unitPrice: 450, coldChain: false, tags: ['malaria'] },
  { id: 'ors', name: 'Oral Rehydration Salts', category: 'Rehydration', strength: 'Low-osmolarity · 20.5 g', unit: 'sachet', unitPrice: 150, coldChain: false, tags: ['diarrhoeal'] },
  { id: 'zinc', name: 'Zinc Sulfate Dispersible', category: 'Rehydration', strength: '20 mg · 10 tabs', unit: 'pack', unitPrice: 600, coldChain: false, tags: ['diarrhoeal'] },
  { id: 'rl', name: "Ringer's Lactate Infusion", category: 'IV Fluids', strength: '500 ml', unit: 'bag', unitPrice: 1200, coldChain: false, tags: ['diarrhoeal'] },
  { id: 'doxy', name: 'Doxycycline Capsules', category: 'Antibiotics', strength: '100 mg · 10 caps', unit: 'pack', unitPrice: 700, coldChain: false, tags: ['diarrhoeal'] },
  { id: 'ceft', name: 'Ceftriaxone Injection', category: 'Antibiotics', strength: '1 g vial', unit: 'vial', unitPrice: 1500, coldChain: false, tags: ['meningitis', 'infection'] },
  { id: 'amox', name: 'Amoxicillin Capsules', category: 'Antibiotics', strength: '500 mg · 21 caps', unit: 'pack', unitPrice: 1100, coldChain: false, tags: ['respiratory'] },
  { id: 'para', name: 'Paracetamol Tablets', category: 'Analgesics', strength: '500 mg · 100 tabs', unit: 'pack', unitPrice: 900, coldChain: false, tags: ['malaria', 'general'] },
  { id: 'oxy', name: 'Oxytocin Injection', category: 'Maternal Health', strength: '10 IU/ml ampoule', unit: 'ampoule', unitPrice: 400, coldChain: true, tags: ['maternal'] },
  { id: 'mgso4', name: 'Magnesium Sulfate Injection', category: 'Maternal Health', strength: '50% · 10 ml', unit: 'ampoule', unitPrice: 650, coldChain: false, tags: ['maternal'] },
  { id: 'metf', name: 'Metformin Tablets', category: 'Chronic Care', strength: '500 mg · 100 tabs', unit: 'pack', unitPrice: 2200, coldChain: false, tags: ['ncd'] },
  { id: 'amlo', name: 'Amlodipine Tablets', category: 'Chronic Care', strength: '5 mg · 30 tabs', unit: 'pack', unitPrice: 1300, coldChain: false, tags: ['ncd'] },
  { id: 'insulin', name: 'Soluble Human Insulin', category: 'Chronic Care', strength: '100 IU/ml · 10 ml', unit: 'vial', unitPrice: 9500, coldChain: true, tags: ['ncd'] },
  { id: 'salb', name: 'Salbutamol Inhaler', category: 'Respiratory', strength: '100 mcg/dose', unit: 'inhaler', unitPrice: 2800, coldChain: false, tags: ['respiratory'] },
  { id: 'gloves', name: 'Nitrile Examination Gloves', category: 'PPE & Consumables', strength: 'Medium · box of 100', unit: 'box', unitPrice: 5500, coldChain: false, tags: ['ppe', 'viral-haemorrhagic'] },
  { id: 'syr', name: 'Disposable Syringes', category: 'PPE & Consumables', strength: '5 ml · box of 100', unit: 'box', unitPrice: 4200, coldChain: false, tags: ['general'] },
];

/**
 * Disease → commodity-group mapping used to flag signals for demand review.
 * DEMONSTRATION mapping: in production this must be reviewed and signed off by clinicians/pharmacists.
 */
export const SIGNAL_MAPPING: Record<string, { groups: string[]; rationale: string }> = {
  Cholera: { groups: ['diarrhoeal', 'ppe'], rationale: 'Rehydration (ORS, zinc, IV fluids), selected antibiotics and infection-prevention supplies are commonly used in cholera case management.' },
  Malaria: { groups: ['malaria'], rationale: 'Diagnostic tests, ACTs and antipyretics are used in malaria case management.' },
  'Lassa fever': { groups: ['viral-haemorrhagic', 'ppe'], rationale: 'Infection-prevention and control supplies are used when managing suspected viral haemorrhagic fever.' },
  'Cerebrospinal meningitis': { groups: ['meningitis'], rationale: 'Ceftriaxone is used in the management of bacterial meningitis.' },
  Diphtheria: { groups: [], rationale: 'No commodities in this catalogue are mapped to diphtheria (antitoxin is not stocked).' },
  Measles: { groups: [], rationale: 'No commodities in this catalogue are mapped to measles.' },
};

const BASE_WEEKLY: Record<string, number> = {
  act: 300, rdt: 380, ors: 240, zinc: 130, rl: 170, doxy: 65, ceft: 140, amox: 200, para: 280,
  oxy: 85, mgso4: 38, metf: 75, amlo: 105, insulin: 22, salb: 42, gloves: 55, syr: 48,
};

// Monthly seasonal multipliers for Lagos (illustrative shape: rainy season Apr–Oct, harmattan Dec–Feb).
const SEASON: Record<string, number[]> = {
  malaria: [0.8, 0.78, 0.85, 0.98, 1.12, 1.25, 1.3, 1.22, 1.18, 1.1, 0.95, 0.85],
  diarrhoeal: [0.86, 0.83, 0.88, 0.98, 1.1, 1.28, 1.32, 1.2, 1.06, 1.0, 0.92, 0.88],
  respiratory: [1.26, 1.18, 1.0, 0.92, 0.94, 1.02, 1.05, 1.0, 0.95, 0.92, 1.04, 1.22],
  flat: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
};
function seasonKey(p: Product): string {
  if (p.tags.includes('malaria')) return 'malaria';
  if (p.tags.includes('diarrhoeal')) return 'diarrhoeal';
  if (p.tags.includes('respiratory')) return 'respiratory';
  return 'flat';
}
function seasonal(key: string, iso: string): number {
  const d = parseISO(iso);
  const m = d.getMonth() + (d.getDate() - 15) / 30;
  const arr = SEASON[key];
  const i0 = Math.floor(m);
  const t = m - i0;
  const a = arr[(i0 + 12) % 12];
  const b = arr[(i0 + 13) % 12];
  return a + (b - a) * t;
}

const FACILITY_SCALE: Record<string, number> = { eko: 1, lekki: 0.72, ikeja: 1.18 };

/* ------------------------------------------------------------------ */
/* Suppliers                                                           */
/* ------------------------------------------------------------------ */
const MOQ: Record<string, number> = {
  act: 50, rdt: 100, ors: 100, zinc: 50, rl: 24, doxy: 20, ceft: 50, amox: 20, para: 20, oxy: 50, mgso4: 20,
  metf: 10, amlo: 20, insulin: 10, salb: 12, gloves: 10, syr: 10,
};

function buildSuppliers(): Supplier[] {
  const rng = mulberry32(77);
  const defs = [
    { id: 's1', name: 'Lagoon Pharma Distributors Ltd', location: 'Idumota, Lagos Island', priceF: 1.05, lead: [3, 5], rating: 4.6, cold: true },
    { id: 's2', name: 'Harbour MedSupply Ltd', location: 'Apapa, Lagos', priceF: 0.93, lead: [7, 10], rating: 4.3, cold: false },
    { id: 's3', name: 'Atlantic Health Logistics', location: 'Ikeja, Lagos', priceF: 1.0, lead: [5, 8], rating: 4.5, cold: true },
    { id: 's4', name: 'Ogun Valley Pharmaceuticals', location: 'Sagamu, Ogun State', priceF: 0.86, lead: [12, 21], rating: 4.0, cold: false },
  ];
  return defs.map((d, i) => {
    const catalogue: CatalogueItem[] = PRODUCTS.filter((p) => !p.coldChain || d.cold).map((p) => {
      const jitter = 0.95 + rng() * 0.1;
      const lead = Math.round(d.lead[0] + rng() * (d.lead[1] - d.lead[0]));
      let availability: CatalogueItem['availability'] = rng() < 0.12 ? 'Limited' : 'In stock';
      let leadDays = lead;
      // Scenario: rehydration salts are scarce at fast local distributors this week.
      if (p.id === 'ors') {
        if (d.id === 's1') availability = 'Out of stock';
        if (d.id === 's3') { availability = 'Limited'; leadDays = 9; }
        if (d.id === 's2') { availability = 'In stock'; leadDays = 10; }
      }
      return { productId: p.id, price: Math.round(p.unitPrice * d.priceF * jitter / 5) * 5, moq: MOQ[p.id], leadDays, availability };
    });
    return {
      id: d.id, name: d.name, location: d.location, rating: d.rating, nafdacListed: true,
      phone: `+234 802 000 ${String(4100 + i * 111)}`, email: `orders@${d.name.split(' ')[0].toLowerCase()}.demo`, catalogue,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */
export function isoWeek(iso: string): { week: number; year: number } {
  const d = parseISO(iso);
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((t.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { week, year: t.getUTCFullYear() };
}

export function createSeed(): DB {
  const today = todayISO();
  const thisMonday = mondayOf(today);
  const weekStart = addDays(thisMonday, -7 * HISTORY_WEEKS);
  const dow = (parseISO(today).getDay() + 6) % 7; // 0 = Monday
  const partialFrac = (dow + 1) / 7;
  const suppliers = buildSuppliers();

  /* Consumption ---------------------------------------------------- */
  const consumption: DB['consumption'] = {};
  for (const fid of Object.keys(FACILITY_SCALE)) {
    consumption[fid] = {};
    PRODUCTS.forEach((p, pi) => {
      const rng = mulberry32(1000 + pi * 31 + fid.length * 7 + fid.charCodeAt(0));
      const key = seasonKey(p);
      const series: number[] = [];
      for (let w = 0; w <= HISTORY_WEEKS; w++) {
        const wk = addDays(weekStart, w * 7 + 3);
        const growth = 1 + (p.tags.includes('ncd') ? 0.07 : 0.03) * (w / 52);
        let v = BASE_WEEKLY[p.id] * FACILITY_SCALE[fid] * seasonal(key, wk) * growth;
        if (fid === 'lekki' && ['ors', 'rl', 'act'].includes(p.id)) v *= 0.55;
        // Scenario: Eko Central sees a sustained rise in diarrhoeal-disease commodity use over the last 7 weeks.
        const fromEnd = HISTORY_WEEKS - w; // 0 = current week
        if (fid === 'eko' && ['ors', 'zinc', 'rl', 'doxy'].includes(p.id) && fromEnd <= 7) {
          v *= 1 + 0.62 * ((8 - Math.max(fromEnd, 1)) / 7);
        }
        if (fid === 'eko' && p.id === 'gloves' && fromEnd <= 5) v *= 1.18;
        // Scenario: Ikeja Mainland maternity referrals increase.
        if (fid === 'ikeja' && ['oxy', 'mgso4'].includes(p.id) && fromEnd <= 6) v *= 1 + 0.45 * ((7 - Math.max(fromEnd, 1)) / 6);
        v *= 1 + gaussian(rng) * 0.085;
        if (w === HISTORY_WEEKS) v *= partialFrac;
        series.push(Math.max(0, Math.round(v)));
      }
      consumption[fid][p.id] = series;
    });
  }

  /* Stock ---------------------------------------------------------- */
  // Weeks of cover per facility/product (scenario-driven).
  const COVER: Record<string, Record<string, number>> = {
    eko: { act: 4.6, rdt: 4.2, ors: 0.95, zinc: 1.5, rl: 2.4, doxy: 2.8, ceft: 6, amox: 3.6, para: 6.5, oxy: 11, mgso4: 5, metf: 7, amlo: 6, insulin: 3.2, salb: 2.1, gloves: 4.5, syr: 8 },
    lekki: { act: 9, rdt: 6, ors: 14, zinc: 5, rl: 9, doxy: 5, ceft: 5, amox: 4, para: 6, oxy: 5, mgso4: 6, metf: 6, amlo: 6, insulin: 4, salb: 4, gloves: 6, syr: 7 },
    ikeja: { act: 5, rdt: 5, ors: 4, zinc: 4, rl: 4, doxy: 4, ceft: 5, amox: 4, para: 6, oxy: 0.7, mgso4: 1.4, metf: 6, amlo: 6, insulin: 3, salb: 3, gloves: 5, syr: 6 },
  };
  const DEFAULT_SUP: Record<string, string> = { ors: 's1', oxy: 's1', insulin: 's3', act: 's2', para: 's4', rdt: 's2' };
  const stock: DB['stock'] = {};
  const movements: Movement[] = [];
  for (const fid of Object.keys(COVER)) {
    const rng = mulberry32(500 + fid.charCodeAt(0) * 3);
    stock[fid] = PRODUCTS.map((p, pi) => {
      const series = consumption[fid][p.id];
      const recent = mean(series.slice(HISTORY_WEEKS - 4, HISTORY_WEEKS));
      const total = Math.round(recent * COVER[fid][p.id]);
      const code = p.id.toUpperCase().slice(0, 4);
      const batches: Batch[] = [];
      const nB = total > recent * 3 ? 2 : 1;
      let remaining = total;
      for (let b = 0; b < nB; b++) {
        const q = b === nB - 1 ? remaining : Math.round(total * (0.35 + rng() * 0.2));
        remaining -= q;
        const months = 7 + Math.round(rng() * 15);
        batches.push({
          id: `b_${fid}_${p.id}_${b}`, batchNo: `${code}-${String(24 + b)}${String(10 + pi).padStart(2, '0')}-${'ABCD'[b]}${Math.round(rng() * 8) + 1}`,
          qty: q, expiry: addDays(today, months * 30), received: addDays(today, -Math.round(20 + rng() * 90)),
          supplierId: DEFAULT_SUP[p.id] ?? 's3',
        });
      }
      return { productId: p.id, minLevel: Math.round(recent * 2), supplierId: DEFAULT_SUP[p.id] ?? 's3', batches, updatedAt: addDays(today, -Math.round(rng() * 6)) } as StockItem;
    });
  }
  const setBatch = (fid: string, pid: string, i: number, patch: Partial<Batch>) => {
    const it = stock[fid].find((s) => s.productId === pid)!;
    if (i >= it.batches.length) {
      it.batches.push({ ...it.batches[0], id: `b_${fid}_${pid}_${it.batches.length}` });
      i = it.batches.length - 1;
    }
    Object.assign(it.batches[i], patch);
  };
  // Eko: near-expiry ceftriaxone batch, an expired paracetamol batch, large oxytocin surplus.
  setBatch('eko', 'ceft', 0, { qty: 180, expiry: addDays(today, 41) });
  setBatch('eko', 'para', 2, { qty: 46, expiry: addDays(today, -9), batchNo: 'PARA-2318-E2', received: addDays(today, -400) });
  // Lekki: surplus ORS with long shelf life; ACT with ~4 months left.
  setBatch('lekki', 'act', 0, { expiry: addDays(today, 128) });

  /* Movements (recent history for the activity views) --------------- */
  const mk = (fid: string, pid: string, type: Movement['type'], qty: number, daysAgo: number, by: string, note?: string): Movement => {
    const it = stock[fid].find((s) => s.productId === pid)!;
    const fefo = [...it.batches].filter((b) => b.expiry > today).sort((a, b) => a.expiry.localeCompare(b.expiry))[0] ?? it.batches[0];
    return { id: `m_${fid}_${pid}_${daysAgo}_${type}`, facilityId: fid, productId: pid, type, qty, batchNo: fefo.batchNo, date: addDays(today, -daysAgo), by, note };
  };
  for (const fid of Object.keys(COVER)) {
    for (const p of PRODUCTS) {
      const s = consumption[fid][p.id];
      for (let d = 1; d <= 13; d += 3) movements.push(mk(fid, p.id, 'issue', Math.round((s[HISTORY_WEEKS - 1] / 7) * 3), d, 'Dispensary', 'Issued to wards'));
    }
  }
  movements.push(mk('eko', 'act', 'receive', 1200, 21, 'Tunde Bakare', 'PO-2610-0031 delivered'));
  movements.push(mk('eko', 'para', 'receive', 300, 35, 'Tunde Bakare', 'PO-2610-0024 delivered'));
  movements.push(mk('eko', 'gloves', 'adjust', 4, 8, 'Tunde Bakare', 'Cycle count correction (−4 damaged)'));

  /* Purchase orders ------------------------------------------------- */
  const sup = (id: string) => suppliers.find((s) => s.id === id)!;
  const price = (sid: string, pid: string) => sup(sid).catalogue.find((c) => c.productId === pid)!.price;
  const pos: PurchaseOrder[] = [
    {
      id: 'po1', number: 'PO-2611-0007', facilityId: 'eko', supplierId: 's2', lines: [{ productId: 'zinc', qty: 300, unitPrice: price('s2', 'zinc') }],
      status: 'Confirmed', createdAt: addDays(today, -5) + 'T09:12:00', expectedAt: addDays(today, 4), createdBy: 'Ngozi Eze',
      history: [{ status: 'Submitted', at: addDays(today, -5) + 'T09:12:00', by: 'Ngozi Eze' }, { status: 'Confirmed', at: addDays(today, -4) + 'T11:40:00', by: 'Harbour MedSupply Ltd' }],
    },
    {
      id: 'po2', number: 'PO-2610-0031', facilityId: 'eko', supplierId: 's2', lines: [{ productId: 'act', qty: 1200, unitPrice: price('s2', 'act') }],
      status: 'Delivered', createdAt: addDays(today, -33) + 'T10:00:00', expectedAt: addDays(today, -21), createdBy: 'Ngozi Eze',
      history: [{ status: 'Submitted', at: addDays(today, -33) + 'T10:00:00', by: 'Ngozi Eze' }, { status: 'Delivered', at: addDays(today, -21) + 'T14:05:00', by: 'Tunde Bakare' }],
    },
    {
      id: 'po3', number: 'PO-2610-0024', facilityId: 'eko', supplierId: 's4', lines: [{ productId: 'para', qty: 300, unitPrice: price('s4', 'para') }, { productId: 'syr', qty: 40, unitPrice: price('s4', 'syr') }],
      status: 'Delivered', createdAt: addDays(today, -52) + 'T08:30:00', expectedAt: addDays(today, -35), createdBy: 'Ngozi Eze',
      history: [{ status: 'Submitted', at: addDays(today, -52) + 'T08:30:00', by: 'Ngozi Eze' }, { status: 'Delivered', at: addDays(today, -35) + 'T12:00:00', by: 'Tunde Bakare' }],
    },
  ];

  /* Network listings ---------------------------------------------- */
  const L = (id: string, facilityId: string, productId: string, qty: number, expiryDays: number, batchNo: string, confirmedDaysAgo: number, note?: string): Listing => ({
    id, facilityId, productId, qty, batchNo, expiry: addDays(today, expiryDays), status: 'Available', confirmedAt: addDays(today, -confirmedDaysAgo), note,
  });
  const listings: Listing[] = [
    L('l1', 'lekki', 'ors', 1500, 420, 'ORS-2512-B4', 1, 'Surplus after seasonal stock build-up. Stored at 25 °C.'),
    L('l2', 'lekki', 'rl', 360, 300, 'RL-2511-A2', 1),
    L('l3', 'lekki', 'act', 600, 128, 'ACT-2410-A7', 2, 'Shelf life ~4 months. Suitable for high-turnover facilities.'),
    L('l4', 'surulere', 'ors', 300, 150, 'ORS-2507-C1', 3),
    L('l5', 'surulere', 'doxy', 120, 260, 'DOXY-2509-A3', 3),
    L('l6', 'yaba', 'zinc', 200, 75, 'ZINC-2402-B1', 6, 'Short expiry.'),
    L('l7', 'ikorodu', 'ors', 800, 330, 'ORS-2601-A5', 4),
    L('l8', 'badagry', 'ors', 500, 380, 'ORS-2604-D2', 2),
    L('l9', 'ikorodu', 'zinc', 260, 240, 'ZINC-2508-C3', 4),
    L('l10', 'eko', 'oxy', 300, 290, stock.eko.find((s) => s.productId === 'oxy')!.batches[0].batchNo, 2, 'Cold chain 2–8 °C maintained. Courier with validated cool box required.'),
  ];

  /* Transfer requests ---------------------------------------------- */
  const transfers: TransferRequest[] = [
    {
      id: 't1', ref: 'TR-2611-0012', requestingFacilityId: 'ikeja', supplyingFacilityId: 'eko', listingId: 'l10', productId: 'oxy', qty: 150,
      urgency: 'Urgent', status: 'Receiver approved', batchNo: listings[9].batchNo, expiry: listings[9].expiry, createdAt: addDays(today, 0) + 'T07:48:00',
      note: 'Maternity referrals up this month; current stock covers ~5 days. Supplier delivery expected in 8 days.',
      history: [
        { status: 'Submitted', at: addDays(today, 0) + 'T07:48:00', by: 'Pharm. Uche Obi (Ikeja Mainland)' },
        { status: 'Receiver approved', at: addDays(today, 0) + 'T07:55:00', by: 'Dr. Kemi Adeyemi (Ikeja Mainland)' },
      ],
    },
  ];

  /* Public-health signals (DEMONSTRATION VALUES) -------------------- */
  const wk = isoWeek(addDays(today, -7));
  const pw = isoWeek(addDays(today, -14));
  const period = `Epi week ${wk.week}, ${wk.year}`;
  const prev = `Epi week ${pw.week}, ${pw.year}`;
  const rep = addDays(today, -3);
  const S = (id: string, disease: string, state: string, lat: number, lon: number, current: number, previous: number, severity: Signal['severity']): Signal => ({
    id, disease, state, lat, lon, current, previous, period, prevPeriod: prev, reportDate: rep,
    source: 'NCDC situation report format (demonstration values)', origin: 'demo', severity, measure: 'Suspected cases',
  });
  const signals: Signal[] = [
    S('sg1', 'Cholera', 'Lagos', 6.5244, 3.3792, 46, 18, 'High'),
    S('sg2', 'Cholera', 'Ogun', 7.1475, 3.3619, 21, 12, 'Moderate'),
    S('sg3', 'Malaria', 'Lagos', 6.5244, 3.3792, 3120, 3480, 'Low'),
    S('sg4', 'Lassa fever', 'Ondo', 7.25, 5.195, 14, 9, 'High'),
    S('sg5', 'Lassa fever', 'Edo', 6.335, 5.6037, 11, 10, 'Moderate'),
    S('sg6', 'Cerebrospinal meningitis', 'Jigawa', 12.228, 9.5616, 9, 4, 'Moderate'),
    S('sg7', 'Diphtheria', 'Kano', 12.0022, 8.592, 37, 41, 'Moderate'),
    S('sg8', 'Measles', 'Bauchi', 10.3158, 9.8442, 26, 15, 'Moderate'),
    S('sg9', 'Cholera', 'Rivers', 4.8156, 7.0498, 6, 7, 'Low'),
    S('sg10', 'Malaria', 'Kano', 12.0022, 8.592, 2450, 2610, 'Low'),
  ];

  /* Activity --------------------------------------------------------- */
  const A = (id: string, facilityId: string, hoursAgo: number, kind: Activity['kind'], text: string, by: string): Activity => ({
    id, facilityId, at: new Date(Date.now() - hoursAgo * 3600_000).toISOString(), kind, text, by,
  });
  const activity: Activity[] = [
    A('a1', 'eko', 1.2, 'network', 'Ikeja Mainland Medical Centre requested 150 ampoules of Oxytocin Injection (Urgent)', 'Network'),
    A('a2', 'eko', 5, 'intelligence', 'Weekly forecasts recalculated for 17 products', 'MedBridge engine'),
    A('a3', 'eko', 26, 'inventory', 'Issued 96 sachets of Oral Rehydration Salts to Paediatrics ward', 'Tunde Bakare'),
    A('a4', 'eko', 31, 'procurement', 'PO-2611-0007 (Zinc Sulfate, 300 packs) confirmed by Harbour MedSupply Ltd', 'Harbour MedSupply Ltd'),
    A('a5', 'eko', 52, 'inventory', 'Cycle count adjustment on Nitrile Examination Gloves (−4 boxes, damaged)', 'Tunde Bakare'),
    A('a6', 'eko', 75, 'network', 'Listed 300 ampoules of Oxytocin Injection as available surplus', 'Pharm. Adaeze Okafor'),
    A('a7', 'lekki', 20, 'network', 'Listed 1,500 sachets of Oral Rehydration Salts as available surplus', 'Pharm. Bola Ajayi'),
    A('a8', 'ikeja', 2, 'network', 'Requested 150 ampoules of Oxytocin Injection from Eko Central Hospital', 'Dr. Kemi Adeyemi'),
  ];

  const defaults: FacilitySettings = { serviceLevel: 0.95, reviewDays: 14, horizonWeeks: 12, shareSurplus: true, nearExpiryDays: 90 };
  const settings: DB['settings'] = Object.fromEntries(FACILITIES.map((f) => [f.id, { ...defaults }]));

  const sources: DataSourceInfo[] = [
    { id: 'ncdc', name: 'NCDC disease surveillance', provides: 'Weekly reported cases by disease and state', status: 'Demo values', publisher: 'Nigeria Centre for Disease Control and Prevention', period: `${prev} – ${period} (illustrative)`, lastUpdated: rep, url: 'https://ncdc.gov.ng' },
    { id: 'who', name: 'WHO Global Health Observatory', provides: 'Historical national health indicators', status: 'Not connected', publisher: 'World Health Organization', period: '—', lastUpdated: '—', url: 'https://www.who.int/data/gho' },
    { id: 'nasa', name: 'NASA POWER', provides: 'Historical rainfall and temperature', status: 'Not connected', publisher: 'NASA Langley Research Center', period: '—', lastUpdated: '—', url: 'https://power.larc.nasa.gov' },
    { id: 'worldpop', name: 'WorldPop', provides: 'Population estimates and distribution', status: 'Not connected', publisher: 'WorldPop, University of Southampton', period: '—', lastUpdated: '—', url: 'https://www.worldpop.org' },
    { id: 'hfr', name: 'Nigeria Health Facility Registry', provides: 'Facility names, types and locations', status: 'Not connected', publisher: 'Federal Ministry of Health', period: '—', lastUpdated: '—', url: 'https://hfr.health.gov.ng' },
    { id: 'hosp', name: 'Hospital inventory & consumption', provides: 'Stock, batches, weekly consumption (3 Lagos facilities)', status: 'Synthetic', publisher: 'MedBridge demo generator', period: `${addDays(weekStart, 0)} – ${today}`, lastUpdated: today, url: '' },
    { id: 'sup', name: 'Supplier catalogues', provides: 'Prices, MOQs, lead times, availability', status: 'Synthetic', publisher: 'MedBridge demo generator', period: 'Current', lastUpdated: today, url: '' },
  ];

  return {
    version: DB_VERSION, createdAt: new Date().toISOString(), weekStart, facilities: FACILITIES, products: PRODUCTS, stock, consumption,
    movements, suppliers, pos, decisions: {}, listings, transfers, signals, activity, settings, sources,
  };
}

export const DEMO_USERS = [
  { role: 'admin' as const, name: 'Dr. Femi Ogunleye', email: 'admin@ekocentral.demo' },
  { role: 'pharmacist' as const, name: 'Pharm. Adaeze Okafor', email: 'pharmacy@ekocentral.demo' },
  { role: 'procurement' as const, name: 'Ngozi Eze', email: 'procurement@ekocentral.demo' },
  { role: 'inventory' as const, name: 'Tunde Bakare', email: 'stores@ekocentral.demo' },
  { role: 'network' as const, name: 'Ibrahim Musa', email: 'network@ekocentral.demo' },
];

export { toISO };
