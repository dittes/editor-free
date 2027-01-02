// keep.js
// What an Excel file holds that this app doesn't edit stays with the workbook and goes back into the file.
// Charts, pictures and shapes lie on the sheet as objects: a chart or { type: 'object' } whose `xl` is a number
// in KEPT. Entries there never change: an edit that moves cells makes a new entry, so undo brings the old one
// back. A sheet's own leftovers (page setup, sparklines …) are in sheet.keep, the workbook's in doc.book.
// keep-xlsx.js reads and writes all of it.

/** id → { anchor, rels, src, look, label, chart, sig, range, values, w, h } */
export const KEPT = new Map();
let last = 0;
export const remember = entry => { KEPT.set(++last, entry); return last; };

const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The settings that make a chart look as it does; while they are as read, its original goes into the file. */
export const lookOf = ch => JSON.stringify([ch.type, ch.title || '', ch.legend !== false, ch.palette, ch.colors || null, !!ch.stacked, !!ch.labels, ch.seriesBy || null, ch.names || null, ch.pivot || null]);
export const untouched = ch => {
  const e = KEPT.get(ch.xl);
  return !!e && (ch.type === 'object' || (e.sig === lookOf(ch) && e.range === ch.range && (e.values || null) === (ch.values || null)));
};

/** Every formula in a piece of XML through fn: <c:f>, <xm:f> and the like. */
const formulas = (xml, fn) => xml.replace(/<((?:\w+:)?f)>([^<]+)<\/\1>/g, (m, tag, f) => { const g = fn(unesc(f)); return `<${tag}>${esc(g)}</${tag}>`; });

/** The formulas a table gives to new rows and to its totals, through fn. */
export function tableFormulas(tb, fn) {
  if (tb.xml?.includes('Formula')) tb.xml = tb.xml.replace(/(<(?:\w+:)?(?:calculatedColumn|totalsRow)Formula\b[^>]*>)([^<]+)(?=<)/g, (m, tag, f) => tag + esc(fn(unesc(f))));
}

/**
 * Cells moved or a sheet got a new name: everything that is kept follows.
 * fixF(formula, own sheet's name) → formula; fixRange(range, sheet) → range or null; only: just this sheet.
 */
export function adjustKept(doc, fixF, fixRange = rg => rg, only = null) {
  for (const s of only ? [only] : doc.sheets) {
    const f = x => fixF(x, s.name);
    for (const ch of s.charts) {
      const e = KEPT.get(ch.xl);
      if (!e?.chart) continue;
      const chart = { ...e.chart, xml: formulas(e.chart.xml, f) };
      const next = { ...e, chart, rels: e.rels.map(r => (r.part === e.chart ? { ...r, part: chart } : r)), range: e.range && f(e.range), values: e.values && f(e.values) };
      if (chart.xml !== e.chart.xml || next.range !== e.range || next.values !== e.values) ch.xl = remember(next);
    }
    for (const tb of s.tables || []) tableFormulas(tb, f);
    if (!s.keep) continue;
    const areas = (x, sep = ' ') => x.split(/\s+/).map(a => moveArea(a, s, fixRange)).filter(Boolean).join(sep);
    const ext = s.keep.ext.map(x => formulas(x, f)
      .replace(/<xm:sqref>([^<]*)<\/xm:sqref>/g, (m, a) => `<xm:sqref>${areas(a)}</xm:sqref>`)
      // A sparkline or rule whose cells are gone goes too
      .replace(/<x14:(sparkline|conditionalFormatting)(?=[ >])(?:(?!<\/x14:\1>)[\s\S])*<xm:sqref><\/xm:sqref>(?:(?!<\/x14:\1>)[\s\S])*<\/x14:\1>/g, ''));
    const breaks = (x, row) => x?.replace(/(<(?:\w+:)?brk\b[^>]*?\bid=")(\d+)"/g, (m, a, id) => { const rg = fixRange(row ? { r1: +id, r2: +id, c1: 0, c2: 0 } : { r1: 0, r2: 0, c1: +id, c2: +id }, s); return `${a}${rg ? (row ? rg.r1 : rg.c1) : id}"`; });
    s.keep = { ...s.keep, ext, rowBreaks: breaks(s.keep.rowBreaks, true), colBreaks: breaks(s.keep.colBreaks, false) };
  }
  if (!doc.book || only) return;
  const names = doc.book.names.map(n => ({ ...n, text: fixF(n.text, doc.sheetById(n.sheet)?.name || '') }));
  doc.book = { ...doc.book, names, formulas: Object.fromEntries(Object.entries(doc.book.formulas).map(([k, v]) => [k, fixF(v, '')])) };
}

const colIndex = s => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const colName = i => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
function moveArea(text, sheet, fixRange) {
  const m = /^\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/.exec(text);
  if (!m) return text;
  const a = { r1: +m[2] - 1, c1: colIndex(m[1]), r2: +(m[4] || m[2]) - 1, c2: colIndex(m[3] || m[1]) }, b = fixRange(a, sheet);
  if (!b) return null;
  const at = (r, c) => `${colName(c)}${r + 1}`;
  return m[3] ? `${at(b.r1, b.c1)}:${at(b.r2, b.c2)}` : at(b.r1, b.c1);
}
