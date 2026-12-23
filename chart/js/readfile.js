// readfile.js
// Opens tables: text files (CSV, TSV, JSON …), workbooks (Excel, OpenDocument) and the app's own .chart files.
//   readFile(bytes, name) -> { native } or { sheets: [{ name, grid, meta }] }

import { parseText } from './data.js';
import { xlsx } from './lib.js';

export const OPEN_EXT = ['.csv', '.tsv', '.txt', '.tab', '.json', '.xlsx', '.xlsm', '.xls', '.xlsb', '.ods', '.numbers', '.chart'];
const MAX = 250000;

/** UTF-8, UTF-16 with its mark, and the Windows encoding older programs still write. */
export function decode(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

const CUR = [[/€|EUR/, 'EUR'], [/£|GBP/, 'GBP'], [/¥|JPY/, 'JPY'], [/CHF/, 'CHF'], [/Kč|CZK/, 'CZK'], [/zł|PLN/, 'PLN'], [/\$|USD/, 'USD']];
const pad = n => String(n).padStart(2, '0');

function sheetGrid(X, ws, date1904) {
  if (!ws['!ref']) return null;
  const range = X.utils.decode_range(ws['!ref']), grid = [], marks = [];
  range.e.r = Math.min(range.e.r, range.s.r + MAX); range.e.c = Math.min(range.e.c, range.s.c + 300);
  for (let r = range.s.r; r <= range.e.r; r++) {
    const row = [], cells = ws['!data']?.[r];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = cells ? cells[c] : ws[X.utils.encode_cell({ r, c })], k = c - range.s.c;
      if (!cell || cell.t === 'z' || cell.t === 'e' || cell.v === undefined || cell.v === null) { row.push(''); continue; }
      if (cell.t === 'n') {
        const z = String(cell.z || cell.w || ''), m = (marks[k] ||= { n: 0, pct: 0, cur: {} });
        if (cell.z && X.SSF.is_date(z)) {
          const d = X.SSF.parse_date_code(cell.v, { date1904 });
          if (d && (d.y > 1900 || d.m)) {
            const day = `${d.y}-${pad(d.m)}-${pad(d.d)}`, clock = `${pad(d.H)}:${pad(d.M)}`;
            // Pure times and durations have no day.
            row.push(cell.v < 1 && cell.v >= 0 ? clock : d.H || d.M ? `${day} ${clock}` : day);
            continue;
          }
        }
        m.n++;
        if (/%/.test(z)) { m.pct++; row.push(+(cell.v * 100).toPrecision(14)); continue; }
        const bare = z.replace(/\[\$([^\]-]*)(-[^\]]*)?\]/g, '$1'), cur = CUR.find(q => q[0].test(bare));
        if (cur) m.cur[cur[1]] = (m.cur[cur[1]] || 0) + 1;
        row.push(+cell.v.toPrecision(15));
      } else row.push(cell.t === 'b' ? String(cell.v).toUpperCase() : cell.t === 'd' ? cell.v.toISOString().slice(0, 10) : String(cell.v));
    }
    grid.push(row);
  }
  const meta = Array.from(marks, m => {
    if (!m) return {};
    const cur = Object.entries(m.cur).sort((a, b) => b[1] - a[1])[0];
    return m.pct > m.n * 0.6 ? { percent: true } : cur && cur[1] > m.n * 0.6 ? { currency: cur[0] } : {};
  });
  return grid.some(r => r.some(c => c !== '')) ? { grid, meta } : null;
}

export async function readFile(bytes, name) {
  const ext = (/\.[a-z0-9]+$/i.exec(name)?.[0] || '').toLowerCase(), zip = bytes[0] === 0x50 && bytes[1] === 0x4b, ole = bytes[0] === 0xd0 && bytes[1] === 0xcf;
  if (zip || ole || ['.xlsx', '.xlsm', '.xls', '.xlsb', '.ods', '.numbers'].includes(ext)) {
    const X = await xlsx();
    // OpenDocument files come without a number format for money and percent, only with the text shown in the cell.
    const wb = X.read(bytes, { type: 'array', dense: true, cellNF: true, cellText: ext === '.ods', cellHTML: false, cellFormula: false });
    const hidden = wb.Workbook?.Sheets || [];
    const sheets = wb.SheetNames.filter((_, i) => !hidden[i]?.Hidden).map(n => ({ name: n, ...(wb.Sheets[n] ? sheetGrid(X, wb.Sheets[n], !!wb.Workbook?.WBProps?.date1904) : null) })).filter(s => s.grid);
    return { sheets };
  }
  const text = decode(bytes);
  if (text.includes('\u0000')) throw new Error('binary');
  if (ext === '.chart' || /^\s*\{\s*"app"\s*:\s*"chartstudio"/.test(text)) {
    const o = JSON.parse(text);
    if (o?.app !== 'chartstudio' || !o.table) throw new Error('not a chart');
    return { native: o };
  }
  const grid = parseText(text);
  return { sheets: grid.length ? [{ name, grid }] : [] };
}
