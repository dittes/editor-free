// writing.js
// Help for two kinds of file people open most: Markdown (bold, lists, links, …)
// and tables (CSV to JSON or Markdown, other separators, JSON to CSV).
// Pure functions without interface; the tools panel and the shortcuts call them.

// ─── Markdown ─────────────────────────────────────────────────────────────────
// Each takes the text and the selection and returns { from, to, insert, start, end }:
// replace from…to with insert, then select start…end.

const WRAP = { bold: '**', italic: '*', strike: '~~', code: '`' };

function word(text, s, e) {
  if (s !== e) {                              // leave spaces at the edges outside the marks
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    return [s, e];
  }
  const w = /[\p{L}\p{N}_]/u;
  while (s > 0 && w.test(text[s - 1])) s--;
  while (e < text.length && w.test(text[e])) e++;
  return [s, e];
}

const run = (text, i, dir, c) => { let n = 0; while (text[dir < 0 ? i - 1 - n : i + n] === c) n++; return n; };

export function mdWrap(kind, text, start, end) {
  const m = WRAP[kind], [s, e] = word(text, start, end), n = m.length;
  const has = (before, after) => (kind === 'italic' || kind === 'bold' ? (kind === 'bold' ? before >= 2 && after >= 2 : before % 2 === 1 && after % 2 === 1) : before >= n && after >= n);
  if (has(run(text, s, -1, m[0]), run(text, e, 1, m[0]))) return { from: s - n, to: e + n, insert: text.slice(s, e), start: s - n, end: e - n };
  const inner = text.slice(s, e);
  if (inner.length > 2 * n && has(run(inner, 0, 1, m[0]), run(inner, inner.length, -1, m[0]))) return { from: s, to: e, insert: inner.slice(n, -n), start: s, end: e - 2 * n };
  return { from: s, to: e, insert: m + inner + m, start: s + n, end: e + n };
}

const LIST = /^(\s*)(?:[-*+] \[[ xX]\] |[-*+] |\d+[.)] |> |#{1,6} )?/;
const PREFIX = { h1: () => '# ', h2: () => '## ', h3: () => '### ', list: () => '- ', numbered: i => `${i + 1}. `, tasks: () => '- [ ] ', quote: () => '> ' };
const IS = { h1: /^\s*# /, h2: /^\s*## /, h3: /^\s*### /, list: /^\s*[-*+] (?!\[[ xX]\] )/, numbered: /^\s*\d+[.)] /, tasks: /^\s*[-*+] \[[ xX]\] /, quote: /^\s*> / };

/** Make the selected lines a heading, a list or a quote, or turn that off again. */
export function mdLines(kind, text, start, end) {
  const from = text.lastIndexOf('\n', start - 1) + 1;
  let to = text.indexOf('\n', end > start && text[end - 1] === '\n' ? end - 1 : end);
  if (to < 0) to = text.length;
  const lines = text.slice(from, to).split('\n'), full = lines.filter(l => l.trim());
  const off = full.length > 0 && full.every(l => IS[kind].test(l));
  let i = 0;
  const insert = lines.map(l => (!l.trim() && lines.length > 1 ? l : l.replace(LIST, (_, sp) => sp + (off ? '' : PREFIX[kind](i++))))).join('\n');
  return { from, to, insert, start: lines.length > 1 ? from : from + insert.length, end: from + insert.length };
}

export function mdLink(text, start, end) {
  const [s, e] = word(text, start, end), inner = text.slice(s, e);
  if (/^(https?:\/\/|mailto:)\S+$/i.test(inner)) return { from: s, to: e, insert: `[](${inner})`, start: s + 1, end: s + 1 };
  const insert = `[${inner}](https://)`;
  return inner ? { from: s, to: e, insert, start: s + insert.length - 9, end: s + insert.length - 1 } : { from: s, to: e, insert, start: s + 1, end: s + 1 };
}

/** A block on its own: a table or a rule, with blank lines around it. */
export function mdBlock(block, text, end) {
  let at = text.indexOf('\n', end);
  if (at < 0) at = text.length;
  const before = !text.slice(0, at).trim() ? '' : text.slice(0, at).endsWith('\n\n') || text.slice(0, at).endsWith('\n') && !text.slice(text.lastIndexOf('\n', at - 1) + 1, at).trim() ? '\n'.repeat(text.slice(0, at).endsWith('\n\n') ? 0 : 1) : '\n\n';
  const after = text.slice(at).startsWith('\n\n') || !text.slice(at).trim() ? '\n' : '\n\n';
  const s = at + before.length;
  return { from: at, to: at, insert: before + block + (text[at] === '\n' ? after.slice(1) : after), start: s, end: s + block.length };
}

// ─── Tables ───────────────────────────────────────────────────────────────────

/** Rows of a CSV text (quotes, line breaks inside quotes, any separator). */
export function parseCsv(text, sep = ',') {
  const rows = [];
  let row = [], cell = '', quoted = false, i = 0, any = false;
  const endCell = () => { row.push(cell); cell = ''; };
  const endRow = () => { endCell(); if (row.length > 1 || row[0] !== '') rows.push(row); row = []; any = false; };
  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) endCell();
    else if (c === '\n') { endRow(); i++; continue; }
    else cell += c;
    any = true;
    i++;
  }
  if (any) endRow();
  return rows;
}

export const writeCsv = (rows, sep = ',') => rows.map(r => r.map(v => {
  const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.includes(sep) || /["\n\r]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}).join(sep)).join('\n') + (rows.length ? '\n' : '');

/** The first row as names, unique and never empty. */
function names(rows) {
  const width = rows.reduce((n, r) => Math.max(n, r.length), 0), seen = new Set();
  return Array.from({ length: width }, (_, i) => {
    const base = (rows[0][i] || '').trim() || `column${i + 1}`;
    let k = base, n = 2;
    while (seen.has(k)) k = `${base}_${n++}`;
    seen.add(k);
    return k;
  });
}

// 007, 1,5 and long card numbers stay text: as numbers they would change
const NUMBER = /^-?(0|[1-9]\d{0,14})(\.\d{1,10})?$/;
const value = s => (s === undefined ? '' : NUMBER.test(s) ? Number(s) : s === 'true' ? true : s === 'false' ? false : s);

export function csvToJson(text, sep) {
  const rows = parseCsv(text, sep);
  if (!rows.length) return '[]\n';
  const keys = names(rows);
  return `${JSON.stringify(rows.slice(1).map(r => Object.fromEntries(keys.map((k, i) => [k, value(r[i])]))), null, 2)}\n`;
}

export function csvToMarkdown(text, sep) {
  const rows = parseCsv(text, sep);
  if (!rows.length) return '';
  const width = rows.reduce((n, r) => Math.max(n, r.length), 0);
  const cells = rows.map(r => Array.from({ length: width }, (_, i) => (r[i] ?? '').trim().replace(/\|/g, '\\|').replace(/\n/g, '<br>')));
  const size = Array.from({ length: width }, (_, i) => cells.reduce((n, r) => Math.max(n, [...r[i]].length), 3));
  const right = size.map((_, i) => cells.length > 1 && cells.slice(1).every(r => !r[i] || !/^0\d/.test(r[i]) && /^-?[\d.,  ]+\s?[€$%£]?$/.test(r[i])) && cells.slice(1).some(r => r[i]));
  const pad = (s, i) => { const p = ' '.repeat(size[i] - [...s].length); return right[i] ? p + s : s + p; };
  const line = r => `| ${r.map(pad).join(' | ')} |`;
  return `${[line(cells[0]), `|${size.map((n, i) => (right[i] ? ` ${'-'.repeat(n - 1)}: ` : ` ${'-'.repeat(n)} `)).join('|')}|`, ...cells.slice(1).map(line)].join('\n')}\n`;
}

/** Rows from a list of objects, a list of lists, or an object that holds such a list. Null when there is no table in it. */
export function jsonToCsv(text, sep = ',') {
  let data = JSON.parse(text);
  if (data && !Array.isArray(data) && typeof data === 'object') data = Object.values(data).find(v => Array.isArray(v) && v.length && typeof v[0] === 'object') || [data];
  if (!Array.isArray(data) || !data.length) return null;
  if (data.every(Array.isArray)) return writeCsv(data, sep);
  if (!data.every(d => d && typeof d === 'object' && !Array.isArray(d))) return data.some(d => d && typeof d === 'object') ? null : writeCsv(data.map(d => [d]), sep);
  // One level of nesting becomes "address.city"
  const flat = data.map(d => Object.fromEntries(Object.entries(d).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v).map(([k2, v2]) => [`${k}.${k2}`, v2]) : [[k, v]]))));
  const keys = [...new Set(flat.flatMap(d => Object.keys(d)))];
  return writeCsv([keys, ...flat.map(d => keys.map(k => d[k]))], sep);
}
