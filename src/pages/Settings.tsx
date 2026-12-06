import { useEffect, useState } from 'react';
import { LuSave, LuUpload, LuRotateCcw, LuCheck, LuMinus, LuExternalLink, LuShieldCheck, LuCircleCheck, LuFlaskConical, LuServer } from 'react-icons/lu';
import { useStore, can, ROLES, type Perm } from '../store';
import { facility } from '../lib/engine';
import { fmtNum } from '../lib/util';
import { Badge, Card, Field, Modal, Notice, Tabs, ScrollX } from '../components/ui';
import { ImportModal, type ImportKind } from '../components/ImportModal';
import type { FacilitySettings, RoleId } from '../types';

type Tab = 'facility' | 'planning' | 'roles' | 'data' | 'demo';

export function Settings({ params }: { params: Record<string, string> }) {
  const [tab, setTab] = useState<Tab>((params.tab as Tab) ?? 'facility');
  useEffect(() => { if (params.tab) setTab(params.tab as Tab); }, [params.tab]);
  return (
    <Card>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'facility', label: 'Facility & sharing' }, { value: 'planning', label: 'Planning rules' }, { value: 'roles', label: 'Users & roles' }, { value: 'data', label: 'Data sources & imports' }, { value: 'demo', label: 'About this prototype' }]} />
      {tab === 'facility' && <FacilityTab />}
      {tab === 'planning' && <PlanningTab />}
      {tab === 'roles' && <RolesTab />}
      {tab === 'data' && <DataTab />}
      {tab === 'demo' && <DemoTab />}
    </Card>
  );
}

function FacilityTab() {
  const { db, session, actions } = useStore();
  const fid = session!.facilityId;
  const f = facility(db, fid);
  const st = db.settings[fid];
  const allowed = can(session!.role, 'settings.edit');
  return (
    <div className="grid g-2">
      <div>
        <div className="section-title" style={{ marginTop: 0 }}>Facility profile</div>
        <dl className="kv">
          <dt>Name</dt><dd>{f.name}</dd>
          <dt>Type</dt><dd>{f.type}</dd>
          <dt>Address</dt><dd>{f.address}</dd>
          <dt>LGA / State</dt><dd>{f.lga}, {f.state}</dd>
          <dt>Phone</dt><dd>{f.phone}</dd>
          <dt>Email</dt><dd>{f.email}</dd>
          <dt>Verification</dt><dd><Badge tone="teal">{f.verified}</Badge></dd>
          <dt>Catchment population</dt><dd>{fmtNum(f.catchment)} <Badge tone="violet">Demo estimate</Badge></dd>
        </dl>
        <div className="xs muted mt-sm">In production, facility identity is matched to the Nigeria Health Facility Registry and catchment population comes from WorldPop.</div>
      </div>
      <div>
        <div className="section-title" style={{ marginTop: 0 }}>Network sharing</div>
        <div className="row-top" style={{ gap: 14 }}>
          <label className="switch"><input type="checkbox" checked={st.shareSurplus} disabled={!allowed} onChange={(e) => actions.updateSettings(fid, { shareSurplus: e.target.checked })} /><span /></label>
          <div>
            <b className="small">Share surplus listings with participating facilities</b>
            <div className="small muted">Other facilities only see items you explicitly list, with quantity, batch, expiry and location. Inventory, consumption and procurement records are never shared. Turning this off withdraws all active listings.</div>
          </div>
        </div>
        <div className="mt"><Notice tone="grey"><LuShieldCheck size={14} style={{ verticalAlign: -2 }} /> Data isolation: each facility’s inventory, consumption, purchase orders and decisions are stored separately and only shown to users of that facility.</Notice></div>
        {!allowed && <div className="mt-sm small muted">Only administrators can change these settings.</div>}
      </div>
    </div>
  );
}

function PlanningTab() {
  const { db, session, actions } = useStore();
  const fid = session!.facilityId;
  const [v, setV] = useState<FacilitySettings>(db.settings[fid]);
  const allowed = can(session!.role, 'settings.edit');
  const errs = {
    reviewDays: !(v.reviewDays >= 1 && v.reviewDays <= 60) ? 'Between 1 and 60 days' : '',
    horizonWeeks: !(v.horizonWeeks >= 4 && v.horizonWeeks <= 26) ? 'Between 4 and 26 weeks' : '',
    nearExpiryDays: !(v.nearExpiryDays >= 30 && v.nearExpiryDays <= 365) ? 'Between 30 and 365 days' : '',
  };
  const ok = !Object.values(errs).some(Boolean);
  return (
    <div style={{ maxWidth: 760 }}>
      <div className="form-grid">
        <Field label="Service level (safety stock)" hint="Higher service level means more safety stock and fewer stockouts, at a higher holding cost.">
          <select className="select" disabled={!allowed} value={v.serviceLevel} onChange={(e) => setV({ ...v, serviceLevel: Number(e.target.value) as FacilitySettings['serviceLevel'] })}>
            <option value={0.9}>90% (z = 1.28)</option><option value={0.95}>95% (z = 1.64)</option><option value={0.99}>99% (z = 2.33)</option>
          </select>
        </Field>
        <Field label="Review period (days)" error={errs.reviewDays} hint="How often procurement is reviewed; orders cover lead time plus this period.">
          <input className="input" disabled={!allowed} inputMode="numeric" value={v.reviewDays} onChange={(e) => setV({ ...v, reviewDays: Number(e.target.value.replace(/[^\d]/g, '')) })} />
        </Field>
        <Field label="Forecast horizon (weeks)" error={errs.horizonWeeks}>
          <input className="input" disabled={!allowed} inputMode="numeric" value={v.horizonWeeks} onChange={(e) => setV({ ...v, horizonWeeks: Number(e.target.value.replace(/[^\d]/g, '')) })} />
        </Field>
        <Field label="Near-expiry threshold (days)" error={errs.nearExpiryDays} hint="Also the minimum shelf life for network listings and transfers.">
          <input className="input" disabled={!allowed} inputMode="numeric" value={v.nearExpiryDays} onChange={(e) => setV({ ...v, nearExpiryDays: Number(e.target.value.replace(/[^\d]/g, '')) })} />
        </Field>
      </div>
      {allowed ? <button className="btn primary mt" disabled={!ok} onClick={() => actions.updateSettings(fid, v)}><LuSave /> Save planning rules</button> : <div className="mt small muted">Only administrators can change planning rules.</div>}
      <div className="mt"><Notice tone="grey">Formulas: safety stock = z × σ(weekly forecast error) × √(lead time ÷ 7). Reorder point = forecast demand over the lead time + safety stock. Suggested quantity = demand over (lead time + review period) + safety stock − usable stock − outstanding orders, rounded up to the supplier MOQ.</Notice></div>
    </div>
  );
}

const PERM_LABELS: { perm: Perm; label: string }[] = [
  { perm: 'inventory.edit', label: 'Record stock & edit products' },
  { perm: 'inventory.delete', label: 'Delete products' },
  { perm: 'procurement.approve', label: 'Approve / dismiss recommendations' },
  { perm: 'procurement.po', label: 'Create & manage purchase orders' },
  { perm: 'network.request', label: 'Request resources' },
  { perm: 'network.list', label: 'List surplus' },
  { perm: 'network.approveSupply', label: 'Approve supply & dispatch' },
  { perm: 'network.verify', label: 'Approve requests & pharmacist verification' },
  { perm: 'data.import', label: 'Import datasets' },
  { perm: 'settings.edit', label: 'Change facility settings' },
];

function RolesTab() {
  const { session } = useStore();
  const roles = Object.keys(ROLES) as RoleId[];
  return (
    <div>
      <Notice tone="grey">All roles can view dashboards, forecasts, signals and reports for their own facility. The matrix shows who can change things. Switch roles from the account menu to try each view.</Notice>
      <div className="mt" /><ScrollX className="table-wrap">
        <table className="t stack wrap-head">
          <thead><tr><th>Permission</th>{roles.map((r) => <th key={r} className="center" style={{ color: r === session!.role ? 'var(--teal)' : undefined }}>{ROLES[r].label}</th>)}</tr></thead>
          <tbody>
            {PERM_LABELS.map((p) => (
              <tr key={p.perm}>
                <td className="semi">{p.label}</td>
                {roles.map((r) => <td key={r} className="center">{can(r, p.perm) ? <LuCheck color="#0F766E" aria-label="Allowed" /> : <LuMinus color="#CBD5E1" aria-label="Not allowed" />}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>
    </div>
  );
}

function DataTab() {
  const { db, session } = useStore();
  const [imp, setImp] = useState<ImportKind | null>(null);
  const allowed = can(session!.role, 'data.import');
  return (
    <div>
      <div className="row wrap toolbar-btns" style={{ marginBottom: 14 }}>
        <span className="small muted" style={{ flex: 1 }}>External APIs that are not connected can be loaded through a CSV/Excel import with source and reporting period. MedBridge never presents a source as real-time unless it is.</span>
        {allowed && <>
          <button className="btn sm" onClick={() => setImp('inventory')}><LuUpload /> Inventory</button>
          <button className="btn sm" onClick={() => setImp('consumption')}><LuUpload /> Consumption history</button>
          <button className="btn sm" onClick={() => setImp('signals')}><LuUpload /> Surveillance signals</button>
        </>}
      </div>
      <ScrollX className="table-wrap">
        <table className="t stack">
          <thead><tr><th>Source</th><th>Provides</th><th>Status</th><th className="hide-sm">Period covered</th><th className="hide-sm">Last updated</th><th className="hide-sm">Publisher</th></tr></thead>
          <tbody>
            {db.sources.map((s) => (
              <tr key={s.id}>
                <td className="strong">{s.name}</td>
                <td className="small">{s.provides}</td>
                <td><Badge tone={s.status === 'Imported' || s.status === 'Live' ? 'teal' : s.status === 'Demo values' || s.status === 'Synthetic' ? 'violet' : 'grey'}>{s.status}</Badge></td>
                <td className="hide-sm small">{s.period}</td>
                <td className="hide-sm small">{s.lastUpdated}</td>
                <td className="hide-sm small">{s.url ? <a href={s.url} target="_blank" rel="noreferrer" className="row" style={{ gap: 4 }}>{s.publisher} <LuExternalLink size={11} /></a> : s.publisher}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>
      {imp && <ImportModal kind={imp} onClose={() => setImp(null)} />}
    </div>
  );
}

function DemoTab() {
  const { actions } = useStore();
  const [confirm, setConfirm] = useState(false);
  const working = [
    'Forecasting engine: 4 models compared on a 12-week time-based holdout, with prediction ranges and anomaly detection',
    'Explainable recommendations: safety stock, reorder point, MOQ rounding, outstanding orders, confidence',
    'Inventory: add/edit/delete, receive, FEFO issue, batch adjustments, write-offs, movement history',
    'Procurement: approve/review/dismiss, purchase orders with status tracking and downloadable PO',
    'Resource network: eligibility rules, scored matching, map, six-step transfer workflow with audit trail',
    'CSV and Excel (.xlsx) import with validation for inventory, consumption and surveillance data',
    'Role-based permissions and per-facility data isolation',
  ];
  const demo = [
    'All hospital, supplier and network records are synthetic. Facility names are fictional.',
    'Public-health signal values are illustrative until real NCDC data is imported.',
    'WHO GHO, NASA POWER, WorldPop and Health Facility Registry connectors are not live in this build.',
    'Data is stored in this browser (localStorage). The planned production stack is a FastAPI service with a Python forecasting worker (statsmodels) and PostgreSQL/Supabase with row-level security.',
    'The other facility’s steps in a transfer are simulated with clearly labelled buttons.',
    'Sign-in is demo access without passwords.',
  ];
  return (
    <div className="grid g-2">
      <div>
        <div className="section-title" style={{ marginTop: 0 }}>Working functionality</div>
        {working.map((w) => <div key={w} className="row-top small" style={{ padding: '6px 0' }}><LuCircleCheck color="#0F766E" style={{ flex: 'none', marginTop: 2 }} /> {w}</div>)}
      </div>
      <div>
        <div className="section-title" style={{ marginTop: 0 }}>Demonstration only</div>
        {demo.map((w) => <div key={w} className="row-top small" style={{ padding: '6px 0' }}><LuFlaskConical color="#5B21B6" style={{ flex: 'none', marginTop: 2 }} /> {w}</div>)}
        <div className="mt"><Notice tone="grey" icon={<LuServer size={16} />}>MedBridge never diagnoses patients or prescribes medication, and no patient-identifiable information is stored.</Notice></div>
        <button className="btn danger mt" onClick={() => setConfirm(true)}><LuRotateCcw /> Reset demo data</button>
      </div>
      {confirm && (
        <Modal title="Reset all demo data?" sub="Restores the original synthetic records for every facility. Your changes in this browser will be lost." onClose={() => setConfirm(false)}
          footer={<><button className="btn" onClick={() => setConfirm(false)}>Cancel</button><button className="btn danger" onClick={() => { actions.resetDemo(); setConfirm(false); }}>Reset</button></>}>
          <div className="small muted">This cannot be undone.</div>
        </Modal>
      )}
    </div>
  );
}
