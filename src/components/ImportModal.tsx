import { useState } from 'react';
import { LuUpload, LuDownload, LuFileSpreadsheet, LuCircleCheck } from 'react-icons/lu';
import { useStore } from '../store';
import { Badge, Modal, Notice, ShowMore } from './ui';
import { headerMap, normaliseDate, readTable } from '../lib/sheets';
import { daysBetween, downloadFile, mondayOf, toCSV, todayISO } from '../lib/util';
import { matchState, STATES } from '../data/states';
import type { Signal } from '../types';

export type ImportKind = 'inventory' | 'consumption' | 'signals';

const SPEC: Record<ImportKind, { title: string; cols: Record<string, string[]>; template: (string | number)[][]; note: string }> = {
  inventory: {
    title: 'Import inventory batches',
    cols: { product: ['product', 'product_name', 'product_id', 'item'], batch: ['batch_no', 'batch', 'batch_number', 'lot'], qty: ['quantity', 'qty', 'stock'], expiry: ['expiry_date', 'expiry', 'exp_date'] },
    template: [['product', 'batch_no', 'quantity', 'expiry_date'], ['Oral Rehydration Salts', 'ORS-2611-Z1', 400, '2027-10-31'], ['Amoxicillin Capsules', 'AMOX-2610-B2', 120, '31/08/2027']],
    note: 'Updates an existing batch with the same batch number, or adds it as a new batch.',
  },
  consumption: {
    title: 'Import weekly consumption history',
    cols: { product: ['product', 'product_name', 'product_id'], week: ['week_start', 'week', 'date'], qty: ['quantity', 'qty', 'consumed', 'issued'] },
    template: [['product', 'week_start', 'quantity'], ['Oral Rehydration Salts', mondayOf(todayISO()), 310]],
    note: 'Each row is the total issued in the week starting on that date. Forecasts are recalculated immediately.',
  },
  signals: {
    title: 'Import public-health signals',
    cols: { disease: ['disease'], state: ['state', 'location'], current: ['current_cases', 'cases', 'current'], previous: ['previous_cases', 'previous'], period: ['period', 'reporting_period', 'epi_week'], prevPeriod: ['previous_period', 'prev_period'], reportDate: ['report_date', 'date', 'published'], source: ['source'] },
    template: [['disease', 'state', 'current_cases', 'previous_cases', 'period', 'previous_period', 'report_date', 'source'], ['Cholera', 'Lagos', 52, 46, 'Epi week 48, 2026', 'Epi week 47, 2026', todayISO(), 'NCDC Cholera Situation Report']],
    note: 'Enter figures exactly as published, with the source and reporting period. Imported rows are labelled “Imported”, not “Demo”.',
  },
};

interface Parsed { ok: unknown[]; errors: string[]; total: number }

export function ImportModal({ kind: initial, onClose }: { kind: ImportKind; onClose: () => void }) {
  const { db, session, actions } = useStore();
  const fid = session!.facilityId;
  const [kind, setKind] = useState<ImportKind>(initial);
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const spec = SPEC[kind];

  const findProduct = (v: string) => {
    const t = v.trim().toLowerCase();
    const mine = new Set((db.stock[fid] ?? []).map((s) => s.productId));
    return db.products.find((p) => mine.has(p.id) && (p.id === t || p.name.toLowerCase() === t));
  };

  const parse = async (f: File) => {
    setBusy(true); setErr(''); setParsed(null);
    try {
      const rows = await readTable(f);
      if (rows.length < 2) throw new Error('The file has no data rows.');
      const { map, missing } = headerMap(rows[0], spec.cols);
      const required = kind === 'signals' ? ['disease', 'state', 'current', 'previous', 'period'] : Object.keys(spec.cols);
      const miss = required.filter((k) => map[k] === undefined).map((k) => spec.cols[k][0]);
      if (miss.length) throw new Error(`Missing required column(s): ${miss.join(', ')}.`);
      void missing;
      const ok: unknown[] = [];
      const errors: string[] = [];
      const len = Object.values(db.consumption[fid] ?? {})[0]?.length ?? 0;
      rows.slice(1).forEach((r, i) => {
        const line = i + 2;
        const g = (k: string) => (map[k] !== undefined ? String(r[map[k]] ?? '').trim() : '');
        if (kind === 'inventory') {
          const p = findProduct(g('product'));
          const qty = Number(g('qty'));
          const exp = normaliseDate(g('expiry'));
          if (!p) return errors.push(`Row ${line}: product “${g('product')}” is not in this facility’s catalogue.`);
          if (!g('batch')) return errors.push(`Row ${line}: batch number is required.`);
          if (!Number.isFinite(qty) || qty < 0) return errors.push(`Row ${line}: quantity must be a number ≥ 0.`);
          if (!exp) return errors.push(`Row ${line}: expiry date “${g('expiry')}” is not a valid date (use YYYY-MM-DD or DD/MM/YYYY).`);
          ok.push({ productId: p.id, batchNo: g('batch'), qty: Math.round(qty), expiry: exp });
        } else if (kind === 'consumption') {
          const p = findProduct(g('product'));
          const qty = Number(g('qty'));
          const d = normaliseDate(g('week'));
          if (!p) return errors.push(`Row ${line}: product “${g('product')}” is not in this facility’s catalogue.`);
          if (!d) return errors.push(`Row ${line}: week start “${g('week')}” is not a valid date.`);
          if (!Number.isFinite(qty) || qty < 0) return errors.push(`Row ${line}: quantity must be a number ≥ 0.`);
          const wi = Math.round(daysBetween(db.weekStart, mondayOf(d)) / 7);
          if (wi < 0 || wi >= len) return errors.push(`Row ${line}: ${d} is outside the tracked period.`);
          ok.push({ productId: p.id, weekIndex: wi, qty: Math.round(qty) });
        } else {
          const st = matchState(g('state'));
          const cur = Number(g('current'));
          const prev = Number(g('previous'));
          if (!g('disease')) return errors.push(`Row ${line}: disease is required.`);
          if (!st) return errors.push(`Row ${line}: “${g('state')}” is not a recognised Nigerian state.`);
          if (!Number.isFinite(cur) || cur < 0 || !Number.isFinite(prev) || prev < 0) return errors.push(`Row ${line}: case counts must be numbers ≥ 0.`);
          const change = prev > 0 ? cur / prev - 1 : 0;
          const severity: Signal['severity'] = change > 0.5 && cur >= 10 ? 'High' : change > 0.15 ? 'Moderate' : 'Low';
          const [lat, lon] = STATES[st];
          ok.push({
            disease: g('disease').replace(/\b\w/g, (c) => c.toUpperCase()).replace('Cerebrospinal Meningitis', 'Cerebrospinal meningitis').replace('Lassa Fever', 'Lassa fever'),
            state: st, lat, lon, current: cur, previous: prev, period: g('period'), prevPeriod: g('prevPeriod') || 'Previous period',
            reportDate: normaliseDate(g('reportDate')) ?? todayISO(), source: g('source') || `Imported file: ${f.name}`, origin: 'imported', severity, measure: 'Reported cases',
          } satisfies Omit<Signal, 'id'>);
        }
      });
      setParsed({ ok, errors, total: rows.length - 1 });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not read the file.');
    } finally {
      setBusy(false);
    }
  };

  const confirm = () => {
    if (!parsed?.ok.length) return;
    if (kind === 'inventory') actions.importInventory(fid, parsed.ok as never);
    if (kind === 'consumption') actions.importConsumption(fid, parsed.ok as never);
    if (kind === 'signals') actions.importSignals(parsed.ok as never);
    onClose();
  };

  return (
    <Modal title={spec.title} sub="CSV or Excel (.xlsx). The first row must contain column headers." onClose={onClose} wide
      footer={<>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!parsed?.ok.length} onClick={confirm}><LuCircleCheck /> Import {parsed?.ok.length ?? 0} valid row{parsed?.ok.length === 1 ? '' : 's'}</button>
      </>}>
      <div className="row wrap" style={{ marginBottom: 14 }}>
        <select className="select" style={{ width: 280 }} value={kind} onChange={(e) => { setKind(e.target.value as ImportKind); setParsed(null); setFile(null); }} aria-label="Dataset type">
          <option value="inventory">Inventory batches</option>
          <option value="consumption">Weekly consumption history</option>
          <option value="signals">Public-health signals</option>
        </select>
        <button className="btn sm" onClick={() => downloadFile(`medbridge-${kind}-template.csv`, toCSV(spec.template), 'text/csv')}><LuDownload /> Download template</button>
      </div>
      <Notice tone="grey">{spec.note} Required columns: <b>{Object.values(spec.cols).map((a) => a[0]).join(', ')}</b>.</Notice>
      <label className="mt" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: 26, border: '2px dashed var(--line)', borderRadius: 18, cursor: 'pointer', background: 'var(--soft)', marginTop: 14 }}>
        <LuFileSpreadsheet size={28} className="muted" />
        <b>{file ? file.name : 'Choose a .csv or .xlsx file'}</b>
        <span className="small muted">{busy ? 'Reading and validating…' : 'Files are processed in your browser'}</span>
        <input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style={{ display: 'none' }}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); parse(f); } }} />
        <span className="btn sm"><LuUpload /> Browse</span>
      </label>
      {err && <div className="mt"><Notice tone="danger">{err}</Notice></div>}
      {parsed && (
        <div className="mt">
          <div className="row wrap">
            <Badge tone="teal">{parsed.ok.length} valid</Badge>
            {parsed.errors.length > 0 && <Badge tone="red">{parsed.errors.length} with errors</Badge>}
            <span className="small muted">{parsed.total} rows read</span>
          </div>
          {parsed.errors.length > 0 && (
            <div className="notice danger mt-sm" style={{ display: 'block' }}>
              <ShowMore items={parsed.errors.slice(0, 200)} initial={5} label="errors" render={(e, i) => <div key={i} className="small">{e}</div>} />
            </div>
          )}
          {parsed.ok.length > 0 && <div className="small muted mt-sm">Rows with errors are skipped. Valid rows will be applied to {kind === 'signals' ? 'the signal register' : 'this facility only'}.</div>}
        </div>
      )}
    </Modal>
  );
}
