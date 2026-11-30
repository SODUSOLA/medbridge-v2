/** CSV and basic .xlsx parsing (first worksheet) for data imports. */
import JSZip from 'jszip';

export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function colIndex(ref: string): number {
  const letters = ref.replace(/\d+/g, '');
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function excelDate(serial: number): string {
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(ms);
  return d.toISOString().slice(0, 10);
}

export async function parseXLSX(buf: ArrayBuffer): Promise<string[][]> {
  const zip = await JSZip.loadAsync(buf);
  const parser = new DOMParser();
  const shared: string[] = [];
  const ss = zip.file('xl/sharedStrings.xml');
  if (ss) {
    const doc = parser.parseFromString(await ss.async('text'), 'application/xml');
    doc.querySelectorAll('si').forEach((si) => shared.push(Array.from(si.querySelectorAll('t')).map((t) => t.textContent ?? '').join('')));
  }
  // date-formatted styles
  const dateStyles = new Set<number>();
  const st = zip.file('xl/styles.xml');
  if (st) {
    const doc = parser.parseFromString(await st.async('text'), 'application/xml');
    const custom = new Map<number, string>();
    doc.querySelectorAll('numFmts numFmt').forEach((n) => custom.set(Number(n.getAttribute('numFmtId')), n.getAttribute('formatCode') ?? ''));
    doc.querySelectorAll('cellXfs xf').forEach((xf, i) => {
      const id = Number(xf.getAttribute('numFmtId'));
      if ((id >= 14 && id <= 22) || /[dmy]/i.test(custom.get(id) ?? '')) dateStyles.add(i);
    });
  }
  const sheetPath = Object.keys(zip.files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort()[0];
  if (!sheetPath) throw new Error('No worksheet found in the workbook.');
  const doc = parser.parseFromString(await zip.file(sheetPath)!.async('text'), 'application/xml');
  const rows: string[][] = [];
  doc.querySelectorAll('sheetData row').forEach((r) => {
    const out: string[] = [];
    r.querySelectorAll('c').forEach((c) => {
      const idx = colIndex(c.getAttribute('r') ?? 'A1');
      const t = c.getAttribute('t');
      const s = Number(c.getAttribute('s') ?? -1);
      const v = c.querySelector('v')?.textContent ?? c.querySelector('is t')?.textContent ?? '';
      let val = v;
      if (t === 's') val = shared[Number(v)] ?? '';
      else if (t !== 'str' && t !== 'inlineStr' && v !== '' && dateStyles.has(s)) val = excelDate(Number(v));
      out[idx] = val;
    });
    rows.push(Array.from(out, (x) => x ?? ''));
  });
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

export async function readTable(file: File): Promise<string[][]> {
  if (/\.xlsx$/i.test(file.name)) return parseXLSX(await file.arrayBuffer());
  if (/\.xls$/i.test(file.name)) throw new Error('Legacy .xls files are not supported. Save as .xlsx or .csv.');
  return parseCSV(await file.text());
}

/** Map header names (case/spacing-insensitive) to column indices. */
export function headerMap(header: string[], wanted: Record<string, string[]>): { map: Record<string, number>; missing: string[] } {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const h = header.map(norm);
  const map: Record<string, number> = {};
  const missing: string[] = [];
  for (const [key, aliases] of Object.entries(wanted)) {
    const i = h.findIndex((x) => aliases.map(norm).includes(x));
    if (i >= 0) map[key] = i;
    else missing.push(aliases[0]);
  }
  return { map, missing };
}

export function normaliseDate(s: string): string | null {
  const t = s.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; // DD/MM/YYYY (Nigeria)
  if (/^\d{5}$/.test(t)) return excelDate(Number(t));
  return null;
}
