// formula.js
// A small spreadsheet formula engine with no dependencies: tokenizer, parser
// (to an AST), evaluator with ranges, cross-sheet and absolute references,
// Excel error codes, and a dependency graph so an edit only recalculates the
// cells that depend on it. Formulas are stored without the leading "=".

import { LOC, localDigits, localBool, englishFormat, parseDigits } from './locale.js';

// ─── Addresses ────────────────────────────────────────────────────────────────

export const MAX_ROWS = 1048576, MAX_COLS = 16384;

export function colName(c) {
  let s = '';
  c += 1;
  while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); }
  return s;
}
export function colIndex(s) {
  let n = 0;
  for (const ch of s.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
export const addr = (r, c) => `${colName(c)}${r + 1}`;
export const key = (r, c) => `${r}:${c}`;
export const unkey = k => { const i = k.indexOf(':'); return [+k.slice(0, i), +k.slice(i + 1)]; };

/** "B3" → {r: 2, c: 1}; null when it isn't a cell address. */
export function parseRef(s) {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(String(s).trim());
  if (!m) return null;
  const r = +m[2] - 1, c = colIndex(m[1]);
  if (r < 0 || r >= MAX_ROWS || c >= MAX_COLS) return null;
  return { r, c };
}
/** "A1:C4" or "B2" → {r1, c1, r2, c2} (normalised); null otherwise. */
export function parseRange(s) {
  const parts = String(s).trim().split(':');
  if (parts.length === 1) { const a = parseRef(parts[0]); return a && { r1: a.r, c1: a.c, r2: a.r, c2: a.c }; }
  if (parts.length !== 2) return null;
  const a = parseRef(parts[0]), b = parseRef(parts[1]);
  if (a && b) return { r1: Math.min(a.r, b.r), c1: Math.min(a.c, b.c), r2: Math.max(a.r, b.r), c2: Math.max(a.c, b.c) };
  const ca = /^\$?([A-Za-z]{1,3})$/.exec(parts[0]), cb = /^\$?([A-Za-z]{1,3})$/.exec(parts[1]);
  if (ca && cb) { const x = colIndex(ca[1]), y = colIndex(cb[1]); return { r1: 0, c1: Math.min(x, y), r2: MAX_ROWS - 1, c2: Math.max(x, y) }; }
  const ra = /^\$?(\d+)$/.exec(parts[0]), rb = /^\$?(\d+)$/.exec(parts[1]);
  if (ra && rb) { const x = +ra[1] - 1, y = +rb[1] - 1; return { r1: Math.min(x, y), c1: 0, r2: Math.max(x, y), c2: MAX_COLS - 1 }; }
  return null;
}
export function rangeAddr(r1, c1, r2, c2) {
  if (typeof r1 === 'object') ({ r1, c1, r2, c2 } = r1);
  if (r1 === r2 && c1 === c2) return addr(r1, c1);
  if (r1 === 0 && r2 === MAX_ROWS - 1) return `${colName(c1)}:${colName(c2)}`;
  if (c1 === 0 && c2 === MAX_COLS - 1) return `${r1 + 1}:${r2 + 1}`;
  return `${addr(r1, c1)}:${addr(r2, c2)}`;
}
export function quoteSheet(name) {
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) && !parseRef(name) && !/^(TRUE|FALSE)$/i.test(name) ? name : `'${name.replace(/'/g, "''")}'`;
}

// ─── Values and errors ────────────────────────────────────────────────────────

export class FErr {
  constructor(code) { this.code = code; }
  toString() { return this.code; }
}
export const ERRORS = ['#DIV/0!', '#N/A', '#NAME?', '#NULL!', '#NUM!', '#REF!', '#VALUE!', '#CYCLE!', '#SPILL!', '#CALC!'];
const E = Object.fromEntries(ERRORS.map(c => [c, new FErr(c)]));
export const errOf = code => E[code] || new FErr(code);
export const isErr = v => v instanceof FErr;
const DIV0 = E['#DIV/0!'], NA = E['#N/A'], NAME = E['#NAME?'], NUM = E['#NUM!'], REF = E['#REF!'], VALUE = E['#VALUE!'], CYCLE = E['#CYCLE!'], SPILL = E['#SPILL!'], CALC = E['#CALC!'];

// ─── Tokenizer ────────────────────────────────────────────────────────────────

const SHEET = String.raw`(?:'((?:[^']|'')+)'|([A-Za-z_À-ɏ][\w.À-ɏ]*))!`;
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?\d+`;
const RE_REF = new RegExp(String.raw`^(?:${SHEET})?(${CELL}(?::${CELL})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+)`);
const RE_NUM = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/;
const RE_NAME = /^[A-Za-z_À-ɏ][\w.À-ɏ]*/;
const RE_ERR = /^(#DIV\/0!|#N\/A|#NAME\?|#NULL!|#NUM!|#REF!|#VALUE!|#CYCLE!|#SPILL!|#CALC!)/i;
const OPS = ['<>', '<=', '>=', '+', '-', '*', '/', '^', '&', '=', '<', '>', '%'];

/** Splits a formula into tokens that keep their source position, so formulas can be rewritten. */
export function tokenize(src, loose = false) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    const rest = src.slice(i);
    if (ch === '"') {
      let j = i + 1, s = '';
      for (;;) {
        if (j >= src.length) { if (loose) return out; throw new SyntaxError('Unclosed text'); }
        if (src[j] === '"') { if (src[j + 1] === '"') { s += '"'; j += 2; continue; } break; }
        s += src[j++];
      }
      out.push({ t: 'str', v: s, s: i, e: j + 1 }); i = j + 1; continue;
    }
    if (ch === '#') {
      const m = RE_ERR.exec(rest);
      if (m) { out.push({ t: 'err', v: m[1].toUpperCase(), s: i, e: i + m[0].length }); i += m[0].length; continue; }
    }
    if (ch === '{') { out.push({ t: '{', s: i, e: i + 1 }); i++; continue; }
    if (ch === '}') { out.push({ t: '}', s: i, e: i + 1 }); i++; continue; }
    if (ch === '(' || ch === ')') { out.push({ t: ch, s: i, e: i + 1 }); i++; continue; }
    if (ch === ',' || ch === ';') { out.push({ t: ',', semi: ch === ';', s: i, e: i + 1 }); i++; continue; }
    // References (before numbers: "1:3" is a row range) and names
    const prev = out.at(-1);
    const afterValue = prev && (prev.t === 'num' || prev.t === 'ref' || prev.t === ')' || prev.t === 'str');
    if (!afterValue) {
      const m = RE_REF.exec(rest);
      if (m && !/^[\w.(!$]/.test(rest.slice(m[0].length)) && !/^\d+$/.test(m[0])) {
        const name = m[1] !== undefined ? m[1].replace(/''/g, "'") : m[2];
        out.push({ t: 'ref', sheet: name ?? null, ref: m[3], s: i, e: i + m[0].length });
        i += m[0].length; continue;
      }
    }
    if (/[\d.]/.test(ch)) {
      const m = RE_NUM.exec(rest);
      if (m) { out.push({ t: 'num', v: parseFloat(m[0]), s: i, e: i + m[0].length }); i += m[0].length; continue; }
    }
    // [@Price] and [Price] inside a table
    if (ch === '[' && !afterValue) {
      const e = bracketEnd(src, i);
      if (e > 0 && !/^[\w'!.À-ɏ]/.test(src.slice(e))) { out.push({ t: 'table', v: '', spec: src.slice(i, e), s: i, e }); i = e; continue; }
    }
    if (loose && (ch === "'" || ch === '\\')) { out.push({ t: 'op', v: ch, s: i, e: i + 1 }); i++; continue; }
    if (ch === "'" ) {
      // a quoted sheet name with a reference failed above: invalid
      throw new SyntaxError('Bad reference');
    }
    const nm = RE_NAME.exec(rest);
    if (nm) {
      const name = nm[0];
      let j = i + name.length;
      while (src[j] === ' ') j++;
      if (src[i + name.length] === '[') {
        const e = bracketEnd(src, i + name.length);
        if (e > 0) { out.push({ t: 'table', v: name, spec: src.slice(i + name.length, e), s: i, e }); i = e; continue; }
      }
      if (src[j] === '(') { out.push({ t: 'fn', v: name.toUpperCase(), s: i, e: i + name.length }); i += name.length; continue; }
      if (/^(TRUE|FALSE)$/i.test(name)) { out.push({ t: 'bool', v: name.toUpperCase() === 'TRUE', s: i, e: i + name.length }); i += name.length; continue; }
      out.push({ t: 'name', v: name, s: i, e: i + name.length }); i += name.length; continue;
    }
    const op = OPS.find(o => rest.startsWith(o));
    if (op) { out.push({ t: 'op', v: op, s: i, e: i + op.length }); i += op.length; continue; }
    if (ch === ':') { out.push({ t: 'op', v: ':', s: i, e: i + 1 }); i++; continue; }
    if (loose) { out.push({ t: 'op', v: ch, s: i, e: i + 1 }); i++; continue; }
    throw new SyntaxError(`Unexpected "${ch}"`);
  }
  return out;
}

// ─── References to tables: Sales[Price], Sales[[#Totals],[Price]], [@Price] ───

/** Position after the bracket that closes the one at i, or -1. An apostrophe takes the next sign as it is. */
export function bracketEnd(src, i) {
  let depth = 0;
  for (; i < src.length; i++) {
    const ch = src[i];
    if (ch === "'") i++;
    else if (ch === '[') depth++;
    else if (ch === ']' && !--depth) return i + 1;
  }
  return -1;
}
const PARTS = { '#all': 'all', '#data': 'data', '#headers': 'headers', '#totals': 'totals', '#this row': 'this' };
const unquote = s => s.replace(/'(.)/g, '$1');
const quoteCol = s => s.replace(/['[\]#@]/g, "'$&");

/** "[[#Totals],[Price]:[Tax]]" → { parts: Set, from, to }, or null when it can't be read. */
export function tableSpec(spec) {
  let inner = spec.slice(1, -1).trim();
  const out = { parts: new Set(), from: null, to: null };
  const at = /^@/.test(inner);
  if (at) { out.parts.add('this'); inner = inner.slice(1).trim(); }
  if (!inner) return out;
  if (!/^\[/.test(inner)) {
    if (PARTS[inner.toLowerCase()]) { out.parts.add(PARTS[inner.toLowerCase()]); return out; }
    out.from = out.to = unquote(inner);
    return out;
  }
  let i = 0, range = false;
  while (i < inner.length) {
    if (/[\s,;]/.test(inner[i])) { i++; continue; }
    if (inner[i] === ':') { range = true; i++; continue; }
    const e = inner[i] === '[' ? bracketEnd(inner, i) : -1;
    if (e < 0) return null;
    const x = inner.slice(i + 1, e - 1);
    if (PARTS[x.trim().toLowerCase()]) out.parts.add(PARTS[x.trim().toLowerCase()]);
    else if (range) { out.to = unquote(x); range = false; }
    else if (out.from === null) out.from = out.to = unquote(x);
    else return null;
    i = e;
  }
  return out;
}

/** The cells a table reference stands for: { sheet, r1, c1, r2, c2 }, or an error code. ctx: { sheet, r, c }. */
export function tableArea(wb, name, spec, ctx) {
  let sheet = null, tb = null;
  for (const s of wb.sheets) {
    const hit = s.tables?.find(x => (name ? x.name.toLowerCase() === name.toLowerCase() : s === ctx.sheet && ctx.r >= x.r1 && ctx.r <= x.r2 && ctx.c >= x.c1 && ctx.c <= x.c2));
    if (hit) { sheet = s; tb = hit; break; }
  }
  if (!tb) return '#NAME?';
  const x = spec ? tableSpec(spec) : { parts: new Set(), from: null };
  if (!x) return '#NAME?';
  const find = n => tb.cols.findIndex(c => c.toLowerCase() === n.toLowerCase());
  const a = x.from === null ? 0 : find(x.from), b = x.from === null ? tb.cols.length - 1 : find(x.to);
  if (a < 0 || b < 0) return '#REF!';
  const first = tb.r1 + (tb.header ? 1 : 0), last = tb.r2 - (tb.totals ? 1 : 0), p = x.parts;
  let r1 = first, r2 = last;
  if (p.has('this')) { if (ctx.r < first || ctx.r > last) return '#VALUE!'; r1 = r2 = ctx.r; }
  else if (p.has('all')) { r1 = tb.r1; r2 = tb.r2; }
  else if (p.size) {
    if ((p.has('headers') && !tb.header) || (p.has('totals') && !tb.totals)) return '#REF!';
    r1 = p.has('headers') ? tb.r1 : p.has('data') ? first : tb.r2;
    r2 = p.has('totals') ? tb.r2 : p.has('data') ? last : tb.r1;
  }
  return { sheet, r1, r2, c1: tb.c1 + Math.min(a, b), c2: tb.c1 + Math.max(a, b) };
}

/** Changes table and column names in a formula. names: old name (lower case) → new; cols: table → old column → new. */
export function renameTableRefs(formula, { names = {}, cols = {}, own = null }) {
  if (!/[[]/.test(formula) && !Object.keys(names).length) return formula;
  let toks;
  try { toks = tokenize(formula); } catch { return formula; }
  let out = '', last = 0;
  for (const tk of toks) {
    const plain = tk.t === 'name' && names[tk.v.toLowerCase()];
    if (tk.t !== 'table' && !plain) continue;
    const from = (tk.v || own || '').toLowerCase(), map = cols[from];
    let spec = tk.spec || '';
    if (map && spec) {
      const swap = c => { const to = map[unquote(c).toLowerCase()]; return to === undefined ? c : quoteCol(to); };
      const head = /^\[(@?)([^[\]]|'.)+\]$/.test(spec) && !/^\[#/.test(spec);
      spec = head ? spec.replace(/^\[(@?)([\s\S]+)\]$/, (m, a, c) => { const n = swap(c); return n !== c && a && /[^\w]/.test(n) ? `[@[${n}]]` : `[${a}${n}]`; })
        : spec.replace(/\[((?:[^[\]']|'.)+)\]/g, (m, c) => (/^#/.test(c) ? m : `[${swap(c)}]`));
    }
    out += formula.slice(last, tk.s) + (tk.v ? names[from] ?? tk.v : '') + spec;
    last = tk.e;
  }
  return out + formula.slice(last);
}

/** Files name the table in every reference, also inside it: [@Price] → Sales[[#This Row],[Price]]. */
export function fullTableRefs(formula, own) {
  if (!formula.includes('[')) return formula;
  let toks;
  try { toks = tokenize(formula); } catch { return formula; }
  let out = '', last = 0;
  for (const tk of toks) {
    if (tk.t !== 'table') continue;
    let spec = tk.spec;
    const at = /^\[@\s*([\s\S]*)\]$/.exec(spec);
    if (at) spec = !at[1] ? '[#This Row]' : `[[#This Row],${/^\[/.test(at[1]) ? at[1] : `[${at[1]}]`}]`;
    out += formula.slice(last, tk.s) + (tk.v || own || '') + spec;
    last = tk.e;
  }
  return out + formula.slice(last);
}

// ─── Parser ───────────────────────────────────────────────────────────────────

function refNode(tok) {
  const parts = tok.ref.split(':');
  const one = p => {
    const m = /^(\$?)([A-Za-z]{1,3})?(\$?)(\d+)?$/.exec(p);
    return { ca: !!m[1] && !!m[2], c: m[2] ? colIndex(m[2]) : null, ra: m[2] ? !!m[3] : !!m[1], r: m[4] ? +m[4] - 1 : null };
  };
  if (parts.length === 1) { const a = one(parts[0]); return { k: 'ref', sheet: tok.sheet, r: a.r, c: a.c, ra: a.ra, ca: a.ca }; }
  const a = one(parts[0]), b = one(parts[1]);
  const node = { k: 'range', sheet: tok.sheet, a, b };
  if (a.r === null) { a.r = 0; b.r = MAX_ROWS - 1; node.wholeCol = true; }
  if (a.c === null) { a.c = 0; b.c = MAX_COLS - 1; node.wholeRow = true; }
  return node;
}

export function parse(src) {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const isOp = (...v) => peek()?.t === 'op' && v.includes(peek().v);
  const expect = t => { const tok = next(); if (!tok || tok.t !== t) throw new SyntaxError(`Expected ${t}`); return tok; };

  function primary() {
    const tok = next();
    if (!tok) throw new SyntaxError('Unexpected end');
    switch (tok.t) {
      case 'num': return { k: 'num', v: tok.v };
      case 'str': return { k: 'str', v: tok.v };
      case 'bool': return { k: 'bool', v: tok.v };
      case 'err': return { k: 'err', v: tok.v };
      case 'ref': {
        let node = refNode(tok);
        // A1:B2 written with a range operator between two refs, e.g. A1:INDEX(...) is not supported, but A1 : B2 is
        if (isOp(':') && toks[p + 1]?.t === 'ref' && node.k === 'ref') {
          next(); const b = refNode(next());
          node = { k: 'range', sheet: node.sheet, a: { r: node.r, c: node.c, ra: node.ra, ca: node.ca }, b: { r: b.r, c: b.c, ra: b.ra, ca: b.ca } };
        }
        return node;
      }
      case 'name': return { k: 'name', v: tok.v };
      case 'table': return { k: 'table', v: tok.v, spec: tok.spec };
      case 'fn': {
        expect('(');
        const args = [];
        if (peek()?.t !== ')') {
          for (;;) {
            if (peek()?.t === ',' ) { args.push({ k: 'missing' }); next(); continue; }
            if (peek()?.t === ')') { args.push({ k: 'missing' }); break; }
            args.push(expr());
            if (peek()?.t === ',') { next(); if (peek()?.t === ')') { args.push({ k: 'missing' }); break; } continue; }
            break;
          }
        }
        expect(')');
        return { k: 'fn', name: tok.v.replace(/^_XLFN\./, '').replace(/^_XLWS\./, ''), args };
      }
      case '(': { const e = expr(); expect(')'); return e; }
      case '{': {
        const rows = [[]];
        while (peek() && peek().t !== '}') {
          const tk = next();
          if (tk.t === ',') { if (tk.semi) rows.push([]); continue; }
          if (tk.t === 'op' && tk.v === '-') { const n = next(); rows.at(-1).push(-n.v); continue; }
          if (['num', 'str', 'bool', 'err'].includes(tk.t)) rows.at(-1).push(tk.t === 'err' ? errOf(tk.v) : tk.v);
          else throw new SyntaxError('Bad array');
        }
        expect('}');
        return { k: 'arr', v: rows };
      }
      case 'op':
        if (tok.v === '-' || tok.v === '+') { const a = unary(); return tok.v === '-' ? { k: 'neg', a } : a; }
      // fallthrough
      default: throw new SyntaxError(`Unexpected ${tok.v ?? tok.t}`);
    }
  }
  function unary() {
    if (isOp('-', '+')) { const op = next().v; const a = unary(); return op === '-' ? { k: 'neg', a } : a; }
    let a = primary();
    while (isOp('%')) { next(); a = { k: 'pct', a }; }
    return a;
  }
  const bin = (sub, ops) => () => {
    let a = sub();
    while (isOp(...ops)) { const op = next().v; a = { k: 'bin', op, a, b: sub() }; }
    return a;
  };
  const pow = bin(unary, ['^']);
  const mul = bin(pow, ['*', '/']);
  const add = bin(mul, ['+', '-']);
  const cat = bin(add, ['&']);
  const cmp = bin(cat, ['=', '<>', '<', '>', '<=', '>=']);
  function expr() { return cmp(); }

  const tree = expr();
  if (p < toks.length) throw new SyntaxError(`Unexpected ${toks[p].v ?? toks[p].t}`);
  return tree;
}

// ─── Rewriting references (fill, copy, insert/delete rows and columns) ───────

/**
 * Rewrites every reference in a formula. fn({sheet, ref, parts}) returns the
 * replacement text, or undefined to keep it. Parts carry r/c and $ flags.
 */
export function rewriteRefs(formula, fn) {
  let toks;
  try { toks = tokenize(formula); } catch { return formula; }
  let out = '', last = 0;
  for (const tk of toks) {
    if (tk.t !== 'ref') continue;
    const node = refNode(tk);
    const rep = fn(tk, node);
    if (rep === undefined) continue;
    out += formula.slice(last, tk.s) + rep;
    last = tk.e;
  }
  return out + formula.slice(last);
}

function fmtPart(r, c, ra, ca, whole) {
  if (whole === 'col') return `${ca ? '$' : ''}${colName(c)}`;
  if (whole === 'row') return `${ra ? '$' : ''}${r + 1}`;
  return `${ca ? '$' : ''}${colName(c)}${ra ? '$' : ''}${r + 1}`;
}
const sheetPrefix = sheet => (sheet == null ? '' : `${quoteSheet(sheet)}!`);

/** Moves the relative parts of every reference by (dr, dc), as Excel does when copying a formula. */
export function shiftFormula(formula, dr, dc) {
  if (!dr && !dc) return formula;
  return rewriteRefs(formula, (tk, n) => {
    const mv = (p, whole) => {
      const r = p.ra || whole === 'col' ? p.r : p.r + dr, c = p.ca || whole === 'row' ? p.c : p.c + dc;
      if (r < 0 || c < 0 || r >= MAX_ROWS || c >= MAX_COLS) return null;
      return fmtPart(r, c, p.ra, p.ca, whole);
    };
    if (n.k === 'ref') { const s = mv(n); return s ? sheetPrefix(tk.sheet) + s : '#REF!'; }
    const whole = n.wholeCol ? 'col' : n.wholeRow ? 'row' : null;
    const a = mv(n.a, whole), b = mv(n.b, whole);
    return a && b ? `${sheetPrefix(tk.sheet)}${a}:${b}` : '#REF!';
  });
}

/**
 * Adjusts references after rows or columns were inserted or deleted on sheet `target`.
 * axis 'row' | 'col', at = first index, count > 0 inserts, < 0 deletes.
 * `own` is the name of the sheet the formula lives on.
 */
export function adjustForInsert(formula, own, target, axis, at, count) {
  const same = s => (s == null ? own : s).toLowerCase() === target.toLowerCase();
  return rewriteRefs(formula, (tk, n) => {
    if (!same(tk.sheet)) return undefined;
    const prefix = sheetPrefix(tk.sheet);
    const get = p => (axis === 'row' ? p.r : p.c);
    const move = i => {
      if (count > 0) return i >= at ? i + count : i;
      const del = -count;
      if (i < at) return i;
      if (i >= at + del) return i - del;
      return null; // deleted
    };
    if (n.k === 'ref') {
      const i = move(get(n));
      if (i === null) return '#REF!';
      const r = axis === 'row' ? i : n.r, c = axis === 'col' ? i : n.c;
      return prefix + fmtPart(r, c, n.ra, n.ca);
    }
    if ((axis === 'row' && n.wholeCol) || (axis === 'col' && n.wholeRow)) return undefined;
    let i1 = get(n.a), i2 = get(n.b);
    if (count > 0) { if (i1 >= at) i1 += count; if (i2 >= at) i2 += count; }
    else {
      const del = -count, end = at + del - 1;
      if (i1 >= at && i2 <= end) return '#REF!';
      const ni1 = i1 < at ? i1 : i1 > end ? i1 - del : at;
      const ni2 = i2 < at ? i2 : i2 > end ? i2 - del : at - 1;
      i1 = ni1; i2 = Math.max(ni1, ni2);
    }
    const whole = n.wholeCol ? 'col' : n.wholeRow ? 'row' : null;
    const A = { ...n.a }, B = { ...n.b };
    if (axis === 'row') { A.r = i1; B.r = i2; } else { A.c = i1; B.c = i2; }
    return `${prefix}${fmtPart(A.r, A.c, A.ra, A.ca, whole)}:${fmtPart(B.r, B.c, B.ra, B.ca, whole)}`;
  });
}

/** Rewrites references to a renamed sheet. */
export function renameSheetRefs(formula, oldName, newName) {
  return rewriteRefs(formula, tk => (tk.sheet && tk.sheet.toLowerCase() === oldName.toLowerCase() ? `${quoteSheet(newName)}!${tk.ref}` : undefined));
}

/** All references in a formula as it is being typed (half finished, in any language): [{sheet, r1, c1, r2, c2, s, e}]. */
export function formulaRefs(formula) {
  return tokenize(formula, true).filter(t => t.t === 'ref').map(tk => {
    const n = refNode(tk);
    const rg = n.k === 'ref' ? { r1: n.r, c1: n.c, r2: n.r, c2: n.c } : { r1: Math.min(n.a.r, n.b.r), c1: Math.min(n.a.c, n.b.c), r2: Math.max(n.a.r, n.b.r), c2: Math.max(n.a.c, n.b.c) };
    return { sheet: tk.sheet, ...rg, s: tk.s, e: tk.e };
  });
}

// ─── Coercion helpers ─────────────────────────────────────────────────────────

const parseNumber = s => {
  const t = String(s).trim();
  if (t === '') return null;
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?%?$/.test(t)) return t.endsWith('%') ? parseFloat(t) / 100 : parseFloat(t);
  const d = parseDateText(t);
  if (d !== null) return d;
  if (LOC.dec !== ',') return null;
  const m = /^([+-]?)([\d.,\s\u00a0\u202f]+)(%?)$/.exec(t), x = m && parseDigits(m[2]);
  return x ? (m[1] === '-' ? -x.n : x.n) / (m[3] ? 100 : 1) : null;
};

/** Text that looks like a date (2024-03-01, 1.3.2024, 3/1/2024) → serial number. */
export function parseDateText(t) {
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
  if (m) return dateSerial(+m[1], +m[2], +m[3]) + timeFrac(m[4], m[5], m[6]);
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
  if (m) return validDate(+m[3], +m[2], +m[1]);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  // 3/4/2026 is 4 March in the US and 3 April elsewhere; 25/4/2026 can only be one of them
  if (m) return LOC.dmy ? validDate(+m[3], +m[2], +m[1]) ?? validDate(+m[3], +m[1], +m[2]) : validDate(+m[3], +m[1], +m[2]) ?? validDate(+m[3], +m[2], +m[1]);
  m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(t);
  if (m) return timeFrac(m[1], m[2], m[3]);
  return null;
}
const validDate = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate() ? dateSerial(y, m, d) : null);
const timeFrac = (h, mi, s) => (h === undefined ? 0 : ((+h) * 3600 + (+mi) * 60 + (+(s || 0))) / 86400);

const EPOCH = Date.UTC(1899, 11, 30);
export function dateSerial(y, m, d) {
  return Math.round((Date.UTC(y, m - 1, d) - EPOCH) / 86400000);
}
/** serial → {y, m, d, wd, h, mi, s} */
export function fromSerial(n) {
  const days = Math.floor(n);
  const dt = new Date(EPOCH + days * 86400000);
  let secs = Math.round((n - days) * 86400);
  if (secs >= 86400) secs = 86399;
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate(), wd: dt.getUTCDay(), h: Math.floor(secs / 3600), mi: Math.floor(secs / 60) % 60, s: secs % 60 };
}
export const todaySerial = () => { const n = new Date(); return dateSerial(n.getFullYear(), n.getMonth() + 1, n.getDate()); };

function num(v) {
  if (typeof v === 'number') return v;
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof FErr) throw v;
  if (v instanceof Rng) return num(v.first());
  if (Array.isArray(v)) return num(v[0]?.[0]);
  const n = parseNumber(v);
  if (n === null) throw VALUE;
  return n;
}
function str(v) {
  if (v instanceof FErr) throw v;
  if (v instanceof Rng) return str(v.first());
  if (Array.isArray(v)) return str(v[0]?.[0]);
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return localBool(v);
  if (typeof v === 'number') return LOC.dec === '.' ? numToText(v) : numToText(v).replace('.', LOC.dec);
  return String(v);
}
export function numToText(n) {
  if (Number.isInteger(n)) return String(n);
  const s = String(+n.toPrecision(15));
  return s;
}
function bool(v) {
  if (v instanceof FErr) throw v;
  if (v instanceof Rng) return bool(v.first());
  if (Array.isArray(v)) return bool(v[0]?.[0]);
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (v === null || v === '') return false;
  const u = String(v).toUpperCase();
  if (u === 'TRUE') return true;
  if (u === 'FALSE') return false;
  throw VALUE;
}
const scalar = v => (v instanceof Rng ? v.first() : Array.isArray(v) ? v[0]?.[0] ?? null : v);
const matrix = v => (v instanceof Rng ? v.values() : Array.isArray(v) ? v : [[v]]);
const flatAll = v => matrix(v).flat();

/** Numbers for aggregates: numbers in ranges only (text and logicals skipped), direct arguments coerced. */
function nums(args, { countA = false } = {}) {
  const out = [];
  for (const a of args) {
    if (a instanceof Rng || Array.isArray(a)) {
      for (const v of flatAll(a)) {
        if (v instanceof FErr) throw v;
        if (typeof v === 'number') out.push(v);
        else if (countA && v !== null && v !== '') out.push(typeof v === 'boolean' ? +v : 0);
      }
    } else if (a !== undefined && a !== MISSING) {
      out.push(num(a));
    }
  }
  return out;
}

// Comparison as in Excel: numbers < text < logicals, text case-insensitive.
function compare(a, b) {
  if (a === null || a === undefined) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
  if (b === null || b === undefined) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
  const rank = v => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (typeof a === 'string') { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }
  return a < b ? -1 : a > b ? 1 : 0;
}

/** COUNTIF-style criteria: 5, ">=5", "<>x", "app*", "=". Returns a predicate. */
export function criteria(crit) {
  if (crit instanceof Rng || Array.isArray(crit)) crit = scalar(crit);
  if (typeof crit === 'number' || typeof crit === 'boolean') return v => (typeof v === 'string' ? parseNumber(v) === crit : v === crit);
  if (crit === null || crit === undefined) return v => v === null || v === '' || v === 0;
  const s = String(crit);
  const m = /^(<=|>=|<>|<|>|=)?(.*)$/s.exec(s);
  const op = m[1] || '=', rhs = m[2];
  const n = parseNumber(rhs);
  if (n !== null && rhs.trim() !== '') {
    return v => {
      const x = typeof v === 'number' ? v : typeof v === 'string' ? parseNumber(v) : null;
      if (x === null) return op === '<>';
      return { '=': x === n, '<>': x !== n, '<': x < n, '>': x > n, '<=': x <= n, '>=': x >= n }[op];
    };
  }
  if (rhs === '') return op === '<>' ? v => v !== null && v !== '' : v => v === null || v === '';
  const wild = /[*?~]/.test(rhs);
  const re = wild ? new RegExp(`^${rhs.replace(/~([*?~])|([*?])|([.+^${}()|[\]\\])/g, (_, esc, w, sp) => esc ? `\\${esc}` : w ? (w === '*' ? '.*' : '.') : `\\${sp}`)}$`, 'is') : null;
  const low = rhs.toLowerCase();
  return v => {
    if (typeof v !== 'string') {
      if (typeof v === 'boolean' && /^(true|false)$/i.test(rhs)) { const eq = String(v).toLowerCase() === low; return op === '<>' ? !eq : op === '=' ? eq : false; }
      return op === '<>';
    }
    const vs = v.toLowerCase();
    if (op === '=') return re ? re.test(v) : vs === low;
    if (op === '<>') return re ? !re.test(v) : vs !== low;
    const c = vs < low ? -1 : vs > low ? 1 : 0;
    return { '<': c < 0, '>': c > 0, '<=': c <= 0, '>=': c >= 0 }[op];
  };
}

// ─── Ranges ───────────────────────────────────────────────────────────────────

export class Rng {
  constructor(eng, sheet, r1, c1, r2, c2) {
    this.eng = eng; this.sheet = sheet;
    // Whole rows and columns stop at the last used cell
    const ext = eng.extent(sheet);
    if (r2 - r1 > 100000) r2 = Math.max(r1, Math.min(r2, ext.rows - 1));
    if (c2 - c1 > 1000) c2 = Math.max(c1, Math.min(c2, ext.cols - 1));
    this.r1 = r1; this.c1 = c1; this.r2 = r2; this.c2 = c2;
  }
  get rows() { return this.r2 - this.r1 + 1; }
  get cols() { return this.c2 - this.c1 + 1; }
  at(i, j) { return this.eng.value(this.sheet, this.r1 + i, this.c1 + j); }
  first() { return this.at(0, 0); }
  values() {
    if (this._v) return this._v;
    const out = [];
    for (let i = 0; i < this.rows; i++) { const row = []; for (let j = 0; j < this.cols; j++) row.push(this.at(i, j)); out.push(row); }
    return (this._v = out);
  }
}

const MISSING = Symbol('missing');

// ─── Functions ────────────────────────────────────────────────────────────────

const round = (x, d) => { const f = 10 ** d; const v = Math.round(Math.abs(x) * f + 1e-9) / f; return Math.sign(x) * v; };
const fact = n => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; };
const arg = (a, d) => (a === undefined || a === MISSING ? d : a);
const optNum = (a, d) => (a === undefined || a === MISSING || a === null ? d : num(a));
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
function variance(a, sample) {
  if (a.length < (sample ? 2 : 1)) throw DIV0;
  const m = mean(a);
  return a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - (sample ? 1 : 0));
}
function percentile(a, p, exc = false) {
  const s = [...a].sort((x, y) => x - y);
  if (!s.length || p < 0 || p > 1) throw NUM;
  if (exc) {
    const rank = p * (s.length + 1) - 1;
    if (rank < 0 || rank > s.length - 1) throw NUM;
    const lo = Math.floor(rank); return s[lo] + (rank - lo) * ((s[lo + 1] ?? s[lo]) - s[lo]);
  }
  const rank = p * (s.length - 1), lo = Math.floor(rank);
  return s[lo] + (rank - lo) * ((s[lo + 1] ?? s[lo]) - s[lo]);
}

function ifsPairs(args, test) {
  // (range, crit, range, crit, ...) → boolean mask over the first range's cells
  const ranges = [], preds = [];
  for (let i = 0; i < args.length; i += 2) { ranges.push(matrix(args[i])); preds.push(criteria(args[i + 1])); }
  const R = ranges[0].length, C = ranges[0][0]?.length || 0;
  for (const m of ranges) if (m.length !== R || (m[0]?.length || 0) !== C) throw VALUE;
  const mask = [];
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) mask.push(ranges.every((m, k) => preds[k](m[i][j])));
  void test;
  return mask;
}

function lookupIndex(vec, target, mode, { exactOnly = false, wildcard = true } = {}) {
  // mode 0 exact, 1 largest <= (sorted asc), -1 smallest >= (sorted desc)
  if (mode === 0 || exactOnly) {
    const pred = typeof target === 'string' && wildcard && /[*?]/.test(target) ? criteria(`=${target}`) : null;
    for (let i = 0; i < vec.length; i++) {
      const v = vec[i];
      if (pred ? pred(v) : (v !== null && compare(v, target) === 0 && typeof v === typeof target) || (typeof v === 'string' && typeof target === 'string' && v.toLowerCase() === target.toLowerCase())) return i;
    }
    return -1;
  }
  let found = -1;
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i];
    if (v === null || typeof v !== typeof target) continue;
    const c = compare(v, target);
    if (mode === 1) { if (c <= 0) found = i; else break; }
    else { if (c >= 0) found = i; else break; }
  }
  return found;
}

function finance(rate, nper, pmt, pv, fv, type) {
  // returns the balance equation residual (used by RATE)
  if (rate === 0) return pv + pmt * nper + fv;
  const f = (1 + rate) ** nper;
  return pv * f + pmt * (1 + rate * type) * (f - 1) / rate + fv;
}
function pmtF(rate, nper, pv, fv = 0, type = 0) {
  if (rate === 0) return -(pv + fv) / nper;
  const f = (1 + rate) ** nper;
  return -(rate * (pv * f + fv)) / ((1 + rate * type) * (f - 1));
}
function fvF(rate, nper, pmt, pv = 0, type = 0) {
  if (rate === 0) return -(pv + pmt * nper);
  const f = (1 + rate) ** nper;
  return -(pv * f + pmt * (1 + rate * type) * (f - 1) / rate);
}
function ipmtF(rate, per, nper, pv, fv = 0, type = 0) {
  if (per < 1 || per > nper) throw NUM;
  if (per === 1 && type === 1) return 0;
  // Interest of period `per` is the rate times the balance at the start of that period
  const p = pmtF(rate, nper, pv, fv, type);
  let i = fvF(rate, per - 1, p, pv, type) * rate;
  if (type === 1) i /= 1 + rate;
  return i;
}

function textFmt(v, f) { return FORMAT ? FORMAT(v, f) : str(v); }
let FORMAT = null;
/** The number formatter (format.js) registers itself here so TEXT() can use it. */
export function setFormatter(fn) { FORMAT = fn; }

const WEEKEND = new Set([0, 6]);
function workdays(start, end, holidays) {
  const hs = new Set(holidays.map(Math.floor));
  let n = 0;
  const step = start <= end ? 1 : -1;
  for (let d = Math.floor(start); step > 0 ? d <= end : d >= end; d += step) {
    if (!WEEKEND.has(fromSerial(d).wd) && !hs.has(d)) n += step;
  }
  return n;
}

function datedif(a, b, unit) {
  if (a > b) throw NUM;
  const A = fromSerial(a), B = fromSerial(b);
  const u = String(unit).toUpperCase();
  let months = (B.y - A.y) * 12 + (B.m - A.m);
  if (B.d < A.d) months--;
  switch (u) {
    case 'D': return Math.floor(b) - Math.floor(a);
    case 'M': return months;
    case 'Y': return Math.floor(months / 12);
    case 'MD': { let d = B.d - A.d; if (d < 0) { const prev = fromSerial(dateSerial(B.y, B.m, 0)); d += prev.d; } return d; }
    case 'YM': return ((months % 12) + 12) % 12;
    case 'YD': { let s = dateSerial(B.y, A.m, A.d); if (s > b) s = dateSerial(B.y - 1, A.m, A.d); return Math.floor(b) - s; }
    default: throw NUM;
  }
}

const flip = m => (m.length ? m[0].map((_, j) => m.map(r => r[j])) : m);
/** Order for SORT: numbers, text, logicals, errors; empty cells always last. */
function sortOrder(a, b, dir) {
  const empty = v => v === null || v === undefined || v === '';
  if (empty(a) || empty(b)) return empty(a) - empty(b);
  const rank = v => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 3);
  const d = rank(a) - rank(b) || (typeof a === 'string' ? a.localeCompare(b, undefined, { sensitivity: 'base' }) : a instanceof FErr ? 0 : a - b);
  return dir < 0 ? -d : d;
}
/** Straight line through (x, y) pairs, for SLOPE, INTERCEPT, RSQ and FORECAST. */
function trend([ys, xs]) {
  const Y = flatAll(ys), X = flatAll(xs);
  if (Y.length !== X.length) throw NA;
  const p = X.map((x, i) => [x, Y[i]]).filter(([x, y]) => { if (x instanceof FErr) throw x; if (y instanceof FErr) throw y; return typeof x === 'number' && typeof y === 'number'; });
  if (p.length < 2) throw DIV0;
  const mx = mean(p.map(q => q[0])), my = mean(p.map(q => q[1]));
  let sxy = 0, sxx = 0, syy = 0;
  for (const [x, y] of p) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  if (!sxx) throw DIV0;
  return { slope: sxy / sxx, start: my - sxy / sxx * mx, r2: syy ? sxy ** 2 / (sxx * syy) : 1 };
}
/** Discounted value of payments on given days, for XNPV and XIRR. */
function xnpv(rate, vals, days) { return vals.reduce((s, v, i) => s + v / (1 + rate) ** ((days[i] - days[0]) / 365), 0); }

/** Eager functions: get evaluated arguments (scalars, Rng or 2-D arrays). */
export const F = {
  // Math & aggregates
  SUM: a => nums(a).reduce((x, y) => x + y, 0),
  SUMSQ: a => nums(a).reduce((x, y) => x + y * y, 0),
  PRODUCT: a => nums(a).reduce((x, y) => x * y, 1),
  AVERAGE: a => { const n = nums(a); if (!n.length) throw DIV0; return mean(n); },
  AVERAGEA: a => { const n = nums(a, { countA: true }); if (!n.length) throw DIV0; return mean(n); },
  MIN: a => { const n = nums(a); return n.length ? n.reduce((x, y) => (y < x ? y : x)) : 0; },
  MAX: a => { const n = nums(a); return n.length ? n.reduce((x, y) => (y > x ? y : x)) : 0; },
  MEDIAN: a => { const n = nums(a).sort((x, y) => x - y); if (!n.length) throw NUM; const m = n.length >> 1; return n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2; },
  MODE: a => { const n = nums(a), c = new Map(); let best = null, bc = 1; for (const x of n) { const k = (c.get(x) || 0) + 1; c.set(x, k); if (k > bc) { bc = k; best = x; } } if (best === null) throw NA; return best; },
  COUNT: a => { let n = 0; for (const x of a) { if (x instanceof Rng || Array.isArray(x)) { for (const v of flatAll(x)) if (typeof v === 'number') n++; } else if (x !== MISSING && (typeof x === 'number' || (typeof x === 'string' && parseNumber(x) !== null) || typeof x === 'boolean')) n++; } return n; },
  COUNTA: a => { let n = 0; for (const x of a) { if (x instanceof Rng || Array.isArray(x)) { for (const v of flatAll(x)) if (v !== null && v !== '') n++; } else if (x !== MISSING && x !== null) n++; } return n; },
  COUNTBLANK: a => flatAll(a[0]).filter(v => v === null || v === '').length,
  COUNTIF: ([r, c]) => { const p = criteria(c); return flatAll(r).filter(p).length; },
  COUNTIFS: a => ifsPairs(a).filter(Boolean).length,
  SUMIF: ([r, c, s]) => { const p = criteria(c), m = matrix(r), sm = s === undefined || s === MISSING ? m : matrix(s); let t = 0; m.forEach((row, i) => row.forEach((v, j) => { if (p(v)) { const x = s instanceof Rng ? s.eng.value(s.sheet, s.r1 + i, s.c1 + j) : sm[i]?.[j]; if (typeof x === 'number') t += x; else if (x instanceof FErr) throw x; } })); return t; },
  SUMIFS: ([s, ...rest]) => { const mask = ifsPairs(rest), vals = flatAll(s); let t = 0; mask.forEach((ok, i) => { if (ok && typeof vals[i] === 'number') t += vals[i]; }); return t; },
  AVERAGEIF: ([r, c, s]) => { const p = criteria(c), m = flatAll(r), v = s === undefined || s === MISSING ? m : flatAll(s); const n = []; m.forEach((x, i) => { if (p(x) && typeof v[i] === 'number') n.push(v[i]); }); if (!n.length) throw DIV0; return mean(n); },
  AVERAGEIFS: ([s, ...rest]) => { const mask = ifsPairs(rest), vals = flatAll(s); const n = []; mask.forEach((ok, i) => { if (ok && typeof vals[i] === 'number') n.push(vals[i]); }); if (!n.length) throw DIV0; return mean(n); },
  MAXIFS: ([s, ...rest]) => { const mask = ifsPairs(rest), vals = flatAll(s); const n = vals.filter((v, i) => mask[i] && typeof v === 'number'); return n.length ? n.reduce((x, y) => (y > x ? y : x)) : 0; },
  MINIFS: ([s, ...rest]) => { const mask = ifsPairs(rest), vals = flatAll(s); const n = vals.filter((v, i) => mask[i] && typeof v === 'number'); return n.length ? n.reduce((x, y) => (y < x ? y : x)) : 0; },
  SUMPRODUCT: a => { const ms = a.map(x => flatAll(x)); const len = ms[0].length; if (ms.some(m => m.length !== len)) throw VALUE; let t = 0; for (let i = 0; i < len; i++) { let p = 1; for (const m of ms) { const v = m[i]; if (v instanceof FErr) throw v; p *= typeof v === 'number' ? v : typeof v === 'boolean' ? +v : 0; } t += p; } return t; },
  GEOMEAN: a => { const n = nums(a); if (!n.length || n.some(x => x <= 0)) throw NUM; return Math.exp(mean(n.map(Math.log))); },
  PERMUT: ([n, k]) => { const a = Math.floor(num(n)), b = Math.floor(num(k)); if (b < 0 || a < b) throw NUM; let r = 1; for (let i = 0; i < b; i++) r *= a - i; return r; },
  SLOPE: a => trend(a).slope,
  INTERCEPT: a => trend(a).start,
  RSQ: a => trend(a).r2,
  FORECAST: ([x, ys, xs]) => { const f = trend([ys, xs]); return f.start + f.slope * num(x); },
  LARGE: ([r, k]) => { const n = nums([r]).sort((x, y) => y - x); const i = Math.ceil(num(k)) - 1; if (i < 0 || i >= n.length) throw NUM; return n[i]; },
  SMALL: ([r, k]) => { const n = nums([r]).sort((x, y) => x - y); const i = Math.ceil(num(k)) - 1; if (i < 0 || i >= n.length) throw NUM; return n[i]; },
  RANK: ([x, r, o]) => { const v = num(x), n = nums([r]); if (!n.includes(v)) throw NA; return (optNum(o, 0) ? n.filter(y => y < v) : n.filter(y => y > v)).length + 1; },
  STDEV: a => Math.sqrt(variance(nums(a), true)),
  STDEVP: a => Math.sqrt(variance(nums(a), false)),
  VAR: a => variance(nums(a), true),
  VARP: a => variance(nums(a), false),
  PERCENTILE: ([r, p]) => percentile(nums([r]), num(p)),
  'PERCENTILE.EXC': ([r, p]) => percentile(nums([r]), num(p), true),
  QUARTILE: ([r, q]) => { const k = Math.floor(num(q)); if (k < 0 || k > 4) throw NUM; return percentile(nums([r]), k / 4); },
  CORREL: ([a, b]) => { const x = flatAll(a), y = flatAll(b); const px = [], py = []; x.forEach((v, i) => { if (typeof v === 'number' && typeof y[i] === 'number') { px.push(v); py.push(y[i]); } }); if (px.length < 2) throw DIV0; const mx = mean(px), my = mean(py); let s = 0, sx = 0, sy = 0; px.forEach((v, i) => { s += (v - mx) * (py[i] - my); sx += (v - mx) ** 2; sy += (py[i] - my) ** 2; }); return s / Math.sqrt(sx * sy); },
  ROUND: ([x, d]) => round(num(x), optNum(d, 0)),
  ROUNDUP: ([x, d]) => { const f = 10 ** optNum(d, 0), v = num(x); return Math.sign(v) * Math.ceil(Math.abs(v) * f - 1e-9) / f; },
  ROUNDDOWN: ([x, d]) => { const f = 10 ** optNum(d, 0), v = num(x); return Math.sign(v) * Math.floor(Math.abs(v) * f + 1e-9) / f; },
  INT: ([x]) => Math.floor(num(x)),
  TRUNC: ([x, d]) => { const f = 10 ** optNum(d, 0); return Math.trunc(num(x) * f) / f; },
  MOD: ([a, b]) => { const x = num(a), y = num(b); if (y === 0) throw DIV0; return x - y * Math.floor(x / y); },
  ABS: ([x]) => Math.abs(num(x)),
  SIGN: ([x]) => Math.sign(num(x)),
  SQRT: ([x]) => { const v = num(x); if (v < 0) throw NUM; return Math.sqrt(v); },
  POWER: ([a, b]) => { const r = num(a) ** num(b); if (!Number.isFinite(r)) throw NUM; return r; },
  EXP: ([x]) => Math.exp(num(x)),
  LN: ([x]) => { const v = num(x); if (v <= 0) throw NUM; return Math.log(v); },
  LOG: ([x, b]) => { const v = num(x), base = optNum(b, 10); if (v <= 0 || base <= 0 || base === 1) throw NUM; return Math.log(v) / Math.log(base); },
  LOG10: ([x]) => { const v = num(x); if (v <= 0) throw NUM; return Math.log10(v); },
  PI: () => Math.PI,
  SIN: ([x]) => Math.sin(num(x)), COS: ([x]) => Math.cos(num(x)), TAN: ([x]) => Math.tan(num(x)),
  ASIN: ([x]) => Math.asin(num(x)), ACOS: ([x]) => Math.acos(num(x)), ATAN: ([x]) => Math.atan(num(x)),
  ATAN2: ([x, y]) => Math.atan2(num(y), num(x)),
  RADIANS: ([x]) => num(x) * Math.PI / 180, DEGREES: ([x]) => num(x) * 180 / Math.PI,
  CEILING: ([x, s]) => { const v = num(x), st = optNum(s, 1); return st === 0 ? 0 : Math.ceil(v / st - 1e-12) * st; },
  FLOOR: ([x, s]) => { const v = num(x), st = optNum(s, 1); if (st === 0) throw DIV0; return Math.floor(v / st + 1e-12) * st; },
  MROUND: ([x, m]) => { const v = num(x), st = num(m); if (st === 0) return 0; if (Math.sign(v) * Math.sign(st) < 0) throw NUM; return round(Math.round(v / st) * st, 10); },
  EVEN: ([x]) => { const v = num(x), a = Math.ceil(Math.abs(v)); return Math.sign(v || 1) * (a % 2 ? a + 1 : a); },
  ODD: ([x]) => { const v = num(x), a = Math.ceil(Math.abs(v)); return Math.sign(v || 1) * (a % 2 ? a : a + 1); },
  FACT: ([x]) => { const v = Math.floor(num(x)); if (v < 0) throw NUM; return fact(v); },
  COMBIN: ([n, k]) => { const a = Math.floor(num(n)), b = Math.floor(num(k)); if (b > a || b < 0) throw NUM; return Math.round(fact(a) / (fact(b) * fact(a - b))); },
  GCD: a => nums(a).reduce((x, y) => gcd(x, Math.floor(y)), 0),
  LCM: a => nums(a).reduce((x, y) => (x && y ? Math.abs(x * Math.floor(y)) / gcd(x, Math.floor(y)) : 0), 1),
  RAND: () => Math.random(),
  RANDBETWEEN: ([a, b]) => { const lo = Math.ceil(num(a)), hi = Math.floor(num(b)); if (lo > hi) throw NUM; return lo + Math.floor(Math.random() * (hi - lo + 1)); },
  QUOTIENT: ([a, b]) => { const y = num(b); if (y === 0) throw DIV0; return Math.trunc(num(a) / y); },

  // Logic
  AND: a => { const v = a.flatMap(x => (x instanceof Rng || Array.isArray(x) ? flatAll(x).filter(y => y !== null && typeof y !== 'string') : x === MISSING ? [] : [x])); if (!v.length) throw VALUE; return v.every(bool); },
  OR: a => { const v = a.flatMap(x => (x instanceof Rng || Array.isArray(x) ? flatAll(x).filter(y => y !== null && typeof y !== 'string') : x === MISSING ? [] : [x])); if (!v.length) throw VALUE; return v.some(bool); },
  XOR: a => a.flatMap(x => (x instanceof Rng || Array.isArray(x) ? flatAll(x).filter(y => y !== null && typeof y !== 'string') : [x])).filter(bool).length % 2 === 1,
  NOT: ([x]) => !bool(x),
  TRUE: () => true, FALSE: () => false,
  NA: () => NA,

  // Lookup
  VLOOKUP: ([v, t, i, mode]) => {
    const m = matrix(t), col = Math.floor(num(i)) - 1, target = scalar(v);
    if (target instanceof FErr) throw target;
    if (col < 0) throw VALUE;
    if (col >= (m[0]?.length || 0)) throw REF;
    const exact = mode !== undefined && mode !== MISSING && !bool(mode);
    const idx = lookupIndex(m.map(r => r[0]), target, exact ? 0 : 1);
    if (idx < 0) throw NA;
    return m[idx][col];
  },
  HLOOKUP: ([v, t, i, mode]) => {
    const m = matrix(t), row = Math.floor(num(i)) - 1, target = scalar(v);
    if (row < 0) throw VALUE;
    if (row >= m.length) throw REF;
    const exact = mode !== undefined && mode !== MISSING && !bool(mode);
    const idx = lookupIndex(m[0], target, exact ? 0 : 1);
    if (idx < 0) throw NA;
    return m[row][idx];
  },
  XLOOKUP: ([v, look, ret, notFound, matchMode, searchMode]) => {
    const target = scalar(v);
    const lm = matrix(look), rm = matrix(ret);
    const vertical = lm.length > 1 || lm[0].length === 1;
    const vec = vertical ? lm.map(r => r[0]) : lm[0];
    const mm = optNum(matchMode, 0), sm = optNum(searchMode, 1);
    let idx = -1;
    const order = [...vec.keys()];
    if (sm < 0) order.reverse();
    if (mm === 2 || mm === 0) {
      const pred = mm === 2 && typeof target === 'string' ? criteria(`=${target}`) : null;
      idx = order.find(i => (pred ? pred(vec[i]) : vec[i] !== null && compare(vec[i], target) === 0 && typeof vec[i] === typeof target)) ?? -1;
    } else {
      let best = -1;
      for (const i of order) {
        const x = vec[i];
        if (x === null || typeof x !== typeof target) continue;
        const c = compare(x, target);
        if (c === 0) { best = i; break; }
        if (mm === -1 && c < 0 && (best < 0 || compare(x, vec[best]) > 0)) best = i;
        if (mm === 1 && c > 0 && (best < 0 || compare(x, vec[best]) < 0)) best = i;
      }
      idx = best;
    }
    if (idx < 0) { if (notFound !== undefined && notFound !== MISSING) return scalar(notFound); throw NA; }
    if (vertical) return rm[0].length === 1 ? rm[idx]?.[0] ?? NA : [rm[idx]];
    return rm.length === 1 ? rm[0][idx] : rm.map(r => [r[idx]]);
  },
  LOOKUP: ([v, look, res]) => {
    const target = scalar(v), lm = matrix(look);
    const vertical = lm.length >= (lm[0]?.length || 0);
    const vec = vertical ? lm.map(r => r[0]) : lm[0];
    const idx = lookupIndex(vec, target, 1);
    if (idx < 0) throw NA;
    if (res === undefined || res === MISSING) return vertical ? lm[idx][lm[0].length - 1] : lm[lm.length - 1][idx];
    const rv = flatAll(res);
    return rv[idx] ?? NA;
  },
  MATCH: ([v, look, mode]) => {
    const target = scalar(v);
    const m = matrix(look);
    const vec = m.length === 1 ? m[0] : m.map(r => r[0]);
    const md = optNum(mode, 1);
    const idx = lookupIndex(vec, target, md === 0 ? 0 : md > 0 ? 1 : -1);
    if (idx < 0) throw NA;
    return idx + 1;
  },
  XMATCH: ([v, look, mode]) => {
    const target = scalar(v), m = matrix(look);
    const vec = m.length === 1 ? m[0] : m.map(r => r[0]);
    const md = optNum(mode, 0);
    if (md === 0) { const i = lookupIndex(vec, target, 0); if (i < 0) throw NA; return i + 1; }
    let best = -1;
    vec.forEach((x, i) => {
      if (x === null || typeof x !== typeof target) return;
      const c = compare(x, target);
      if (c === 0 && best < 0) best = i;
      else if (md === -1 && c < 0 && (best < 0 || compare(x, vec[best]) > 0) && compare(vec[best] ?? x, target) !== 0) best = i;
      else if (md === 1 && c > 0 && (best < 0 || compare(x, vec[best]) < 0) && compare(vec[best] ?? x, target) !== 0) best = i;
    });
    if (best < 0) throw NA;
    return best + 1;
  },
  INDEX: ([t, r, c]) => {
    const m = matrix(t);
    let ri = optNum(r, 0), ci = optNum(c, 0);
    if (m.length === 1 && (c === undefined || c === MISSING)) { ci = ri; ri = 1; }
    if (ri < 0 || ci < 0 || ri > m.length || ci > (m[0]?.length || 0)) throw REF;
    if (ri === 0 && ci === 0) return t;
    if (ri === 0) return m.map(row => [row[ci - 1]]);
    if (ci === 0) return [m[ri - 1]];
    return m[ri - 1][ci - 1];
  },
  CHOOSE: ([i, ...opts]) => { const k = Math.floor(num(i)); if (k < 1 || k > opts.length) throw VALUE; return opts[k - 1]; },
  ROWS: ([t]) => (t instanceof Rng ? t.rows : matrix(t).length),
  COLUMNS: ([t]) => (t instanceof Rng ? t.cols : matrix(t)[0]?.length || 0),
  TRANSPOSE: ([t]) => { const m = matrix(t); return m[0].map((_, j) => m.map(r => r[j])); },

  // Text
  CONCAT: a => a.flatMap(x => (x instanceof Rng || Array.isArray(x) ? flatAll(x) : [x])).map(str).join(''),
  CONCATENATE: a => a.map(str).join(''),
  TEXTJOIN: ([d, skip, ...a]) => { const s = str(d), sk = bool(skip); return a.flatMap(x => (x instanceof Rng || Array.isArray(x) ? flatAll(x) : [x])).map(str).filter(x => !sk || x !== '').join(s); },
  LEFT: ([s, n]) => { const k = optNum(n, 1); if (k < 0) throw VALUE; return [...str(s)].slice(0, k).join(''); },
  RIGHT: ([s, n]) => { const k = optNum(n, 1); if (k < 0) throw VALUE; const a = [...str(s)]; return k ? a.slice(-k).join('') : ''; },
  MID: ([s, st, n]) => { const a = num(st), k = num(n); if (a < 1 || k < 0) throw VALUE; return [...str(s)].slice(a - 1, a - 1 + k).join(''); },
  LEN: ([s]) => [...str(s)].length,
  TRIM: ([s]) => str(s).trim().replace(/ {2,}/g, ' '),
  UPPER: ([s]) => str(s).toUpperCase(),
  LOWER: ([s]) => str(s).toLowerCase(),
  PROPER: ([s]) => str(s).toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()),
  SUBSTITUTE: ([s, o, n, inst]) => {
    const t = str(s), from = str(o), to = str(n);
    if (!from) return t;
    if (inst === undefined || inst === MISSING) return t.split(from).join(to);
    const k = num(inst); let i = -1;
    for (let c = 0; c < k; c++) { i = t.indexOf(from, i + 1); if (i < 0) return t; }
    return t.slice(0, i) + to + t.slice(i + from.length);
  },
  REPLACE: ([s, st, n, rep]) => { const t = str(s), a = num(st) - 1; return t.slice(0, a) + str(rep) + t.slice(a + num(n)); },
  FIND: ([f, s, st]) => { const i = str(s).indexOf(str(f), optNum(st, 1) - 1); if (i < 0) throw VALUE; return i + 1; },
  SEARCH: ([f, s, st]) => {
    const pat = str(f), txt = str(s), start = optNum(st, 1) - 1;
    const re = new RegExp(pat.replace(/~([*?])|([*?])|([.+^${}()|[\]\\])/g, (_, e, w, sp) => e ? `\\${e}` : w ? (w === '*' ? '.*' : '.') : `\\${sp}`), 'i');
    const m = re.exec(txt.slice(start));
    if (!m) throw VALUE;
    return m.index + start + 1;
  },
  REPT: ([s, n]) => { const k = num(n); if (k < 0) throw VALUE; return str(s).repeat(Math.floor(k)); },
  TEXT: ([v, f]) => textFmt(scalar(v), englishFormat(str(f))),
  VALUE: ([s]) => { const v = scalar(s); if (typeof v === 'number') return v; const t = str(v).replace(/[$€£¥\s\u00a0\u202f]|Kč|zł/g, ''); const n = parseNumber(LOC.dec === ',' ? t : t.replace(/,/g, '')); if (n === null) throw VALUE; return n; },
  NUMBERVALUE: ([s, d, g]) => { let t = str(s); const dec = d === undefined || d === MISSING ? '.' : str(d), grp = g === undefined || g === MISSING ? ',' : str(g); t = t.split(grp).join('').replace(dec, '.'); const n = parseNumber(t); if (n === null) throw VALUE; return n; },
  EXACT: ([a, b]) => str(a) === str(b),
  CHAR: ([n]) => String.fromCharCode(num(n)),
  UNICHAR: ([n]) => String.fromCodePoint(num(n)),
  CODE: ([s]) => { const t = str(s); if (!t) throw VALUE; return t.charCodeAt(0); },
  UNICODE: ([s]) => { const t = str(s); if (!t) throw VALUE; return t.codePointAt(0); },
  CLEAN: ([s]) => str(s).replace(/[\x00-\x1f]/g, ''),
  T: ([v]) => { const x = scalar(v); return typeof x === 'string' ? x : ''; },
  N: ([v]) => { const x = scalar(v); return typeof x === 'number' ? x : typeof x === 'boolean' ? +x : 0; },
  FIXED: ([v, d, nc]) => { const k = optNum(d, 2), x = round(num(v), k); return x.toLocaleString('en-US', { minimumFractionDigits: Math.max(0, k), maximumFractionDigits: Math.max(0, k), useGrouping: !(nc !== undefined && nc !== MISSING && bool(nc)) }).replace(/[\d.,]+/, localDigits); },
  DOLLAR: ([v, d]) => { const k = Math.trunc(optNum(d, 2)); return textFmt(round(num(v), k), LOC.currency.replace('.00', k > 0 ? `.${'0'.repeat(k)}` : '')); },
  TEXTBEFORE: ([s, d]) => { const t = str(s), i = t.indexOf(str(d)); if (i < 0) throw NA; return t.slice(0, i); },
  TEXTAFTER: ([s, d]) => { const t = str(s), x = str(d), i = t.indexOf(x); if (i < 0) throw NA; return t.slice(i + x.length); },

  ADDRESS: ([r, c, abs, , sh]) => { const k = optNum(abs, 1), R = num(r), C = num(c); if (R < 1 || C < 1) throw VALUE; return `${sh === undefined || sh === MISSING ? '' : `${quoteSheet(str(sh))}!`}${k === 1 || k === 3 ? '$' : ''}${colName(C - 1)}${k === 1 || k === 2 ? '$' : ''}${R}`; },
  HYPERLINK: ([url, name]) => (name === undefined || name === MISSING ? str(url) : scalar(name)),
  ROMAN: ([v]) => { let n = Math.floor(num(v)), out = ''; if (n < 0 || n > 3999) throw VALUE; for (const [k, s] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) while (n >= k) { out += s; n -= k; } return out; },

  // Lists that fill the cells next to them
  FILTER: ([t, inc, empty]) => {
    const m = matrix(t), k = matrix(inc);
    const yes = v => { if (v instanceof FErr) throw v; return v !== null && v !== '' && bool(v); };
    let out;
    if (k.length === m.length && k[0].length === 1) out = m.filter((_, i) => yes(k[i][0]));
    else if (k.length === 1 && k[0].length === m[0].length) out = m.map(row => row.filter((_, j) => yes(k[0][j]))).filter(r => r.length);
    else throw VALUE;
    if (out.length) return out;
    if (empty === undefined || empty === MISSING) throw CALC;
    return empty;
  },
  SORT: ([t, idx, ord, byCol]) => {
    let m = matrix(t);
    const across = byCol !== undefined && byCol !== MISSING && bool(byCol);
    if (across) m = flip(m);
    const ks = idx === undefined || idx === MISSING ? [1] : flatAll(idx).map(num), os = ord === undefined || ord === MISSING ? [1] : flatAll(ord).map(num);
    if (ks.some(k => k < 1 || k > m[0].length)) throw VALUE;
    const out = [...m].sort((a, b) => { for (let i = 0; i < ks.length; i++) { const d = sortOrder(a[ks[i] - 1], b[ks[i] - 1], os[i] ?? os[0]); if (d) return d; } return 0; });
    return across ? flip(out) : out;
  },
  SORTBY: ([t, ...by]) => {
    const m = matrix(t), keys = [];
    for (let i = 0; i < by.length; i += 2) { const v = flatAll(by[i]); if (v.length !== m.length) throw VALUE; keys.push([v, optNum(by[i + 1], 1)]); }
    return m.map((row, i) => [row, i]).sort((a, b) => { for (const [v, o] of keys) { const d = sortOrder(v[a[1]], v[b[1]], o); if (d) return d; } return 0; }).map(x => x[0]);
  },
  UNIQUE: ([t, byCol, once]) => {
    let m = matrix(t);
    const across = byCol !== undefined && byCol !== MISSING && bool(byCol);
    if (across) m = flip(m);
    const seen = new Map();
    for (const row of m) { const k = JSON.stringify(row.map(v => (typeof v === 'string' ? v.toLowerCase() : v instanceof FErr ? v.code : v))); const e = seen.get(k); if (e) e.n++; else seen.set(k, { row, n: 1 }); }
    let out = [...seen.values()];
    if (once !== undefined && once !== MISSING && bool(once)) out = out.filter(e => e.n === 1);
    if (!out.length) throw CALC;
    out = out.map(e => e.row);
    return across ? flip(out) : out;
  },
  SEQUENCE: ([r, c, st, step]) => { const R = Math.floor(num(r)), C = Math.floor(optNum(c, 1)), a = optNum(st, 1), d = optNum(step, 1); if (R < 1 || C < 1) throw CALC; if (R * C > 1e6) throw NUM; return Array.from({ length: R }, (_, i) => Array.from({ length: C }, (_, j) => a + (i * C + j) * d)); },

  SUBTOTAL: ([kind, ...rs]) => {
    let k = num(kind);
    const manual = k > 100;
    if (manual) k -= 100;
    const name = ['AVERAGE', 'COUNT', 'COUNTA', 'MAX', 'MIN', 'PRODUCT', 'STDEV', 'STDEVP', 'SUM', 'VAR', 'VARP'][k - 1];
    if (!name) throw VALUE;
    const vals = [];
    for (const g of rs) {
      if (!(g instanceof Rng)) throw VALUE;
      const s = g.eng.sheetById(g.sheet);
      for (let i = 0; i < g.rows; i++) {
        const row = g.r1 + i;
        if (s._filtered?.[row] || (manual && s.hiddenRows?.[row])) continue;
        for (let j = 0; j < g.cols; j++) if (!/^SUBTOTAL\(/i.test(s.cells.get(key(row, g.c1 + j))?.formula || '')) vals.push(g.at(i, j));
      }
    }
    return F[name]([[vals]]);
  },

  // Information
  ISBLANK: ([v]) => { const x = scalar(v); return x === null || x === undefined; },
  ISNUMBER: ([v]) => typeof scalar(v) === 'number',
  ISTEXT: ([v]) => typeof scalar(v) === 'string',
  ISNONTEXT: ([v]) => typeof scalar(v) !== 'string',
  ISLOGICAL: ([v]) => typeof scalar(v) === 'boolean',
  ISEVEN: ([v]) => Math.floor(Math.abs(num(v))) % 2 === 0,
  ISODD: ([v]) => Math.floor(Math.abs(num(v))) % 2 === 1,
  TYPE: ([v]) => { const x = scalar(v); return typeof x === 'number' || x === null ? 1 : typeof x === 'string' ? 2 : typeof x === 'boolean' ? 4 : x instanceof FErr ? 16 : 64; },

  // Dates
  TODAY: () => todaySerial(),
  NOW: () => { const n = new Date(); return dateSerial(n.getFullYear(), n.getMonth() + 1, n.getDate()) + (n.getHours() * 3600 + n.getMinutes() * 60 + n.getSeconds()) / 86400; },
  DATE: ([y, m, d]) => { let yy = Math.floor(num(y)); if (yy < 1900) yy += 1900; const r = dateSerial(yy, Math.floor(num(m)), Math.floor(num(d))); if (r < 0) throw NUM; return r; },
  TIME: ([h, m, s]) => ((num(h) * 3600 + num(m) * 60 + num(s)) / 86400) % 1,
  YEAR: ([v]) => fromSerial(num(v)).y,
  MONTH: ([v]) => fromSerial(num(v)).m,
  DAY: ([v]) => fromSerial(num(v)).d,
  HOUR: ([v]) => fromSerial(num(v)).h,
  MINUTE: ([v]) => fromSerial(num(v)).mi,
  SECOND: ([v]) => fromSerial(num(v)).s,
  WEEKDAY: ([v, t]) => { const wd = fromSerial(num(v)).wd, ty = optNum(t, 1); return ty === 2 ? ((wd + 6) % 7) + 1 : ty === 3 ? (wd + 6) % 7 : wd + 1; },
  WEEKNUM: ([v, t]) => { const n = Math.floor(num(v)), d = fromSerial(n), jan1 = dateSerial(d.y, 1, 1), off = optNum(t, 1) === 2 ? (fromSerial(jan1).wd + 6) % 7 : fromSerial(jan1).wd; return Math.floor((n - jan1 + off) / 7) + 1; },
  ISOWEEKNUM: ([v]) => { const n = Math.floor(num(v)), wd = (fromSerial(n).wd + 6) % 7, th = n - wd + 3, y = fromSerial(th).y; return Math.floor((th - dateSerial(y, 1, 1)) / 7) + 1; },
  EDATE: ([v, m]) => { const d = fromSerial(num(v)), mm = d.m - 1 + Math.trunc(num(m)); const y = d.y + Math.floor(mm / 12), mo = ((mm % 12) + 12) % 12 + 1; const last = fromSerial(dateSerial(y, mo + 1, 0)).d; return dateSerial(y, mo, Math.min(d.d, last)); },
  EOMONTH: ([v, m]) => { const d = fromSerial(num(v)); return dateSerial(d.y, d.m + 1 + Math.trunc(num(m)), 0); },
  DATEDIF: ([a, b, u]) => datedif(Math.floor(num(a)), Math.floor(num(b)), str(u)),
  DAYS: ([e, s]) => Math.floor(num(e)) - Math.floor(num(s)),
  DAYS360: ([s, e]) => { const a = fromSerial(num(s)), b = fromSerial(num(e)); const d1 = Math.min(a.d, 30), d2 = b.d === 31 && d1 >= 30 ? 30 : b.d; return (b.y - a.y) * 360 + (b.m - a.m) * 30 + d2 - d1; },
  YEARFRAC: ([s, e]) => Math.abs(num(e) - num(s)) / 365,
  NETWORKDAYS: ([s, e, h]) => workdays(num(s), num(e), h === undefined || h === MISSING ? [] : nums([h])),
  WORKDAY: ([s, n, h]) => { const hs = new Set((h === undefined || h === MISSING ? [] : nums([h])).map(Math.floor)); let d = Math.floor(num(s)), k = Math.trunc(num(n)); const st = k >= 0 ? 1 : -1; while (k) { d += st; if (!WEEKEND.has(fromSerial(d).wd) && !hs.has(d)) k -= st; } return d; },
  DATEVALUE: ([s]) => { const n = parseDateText(str(s).trim()); if (n === null) throw VALUE; return Math.floor(n); },
  TIMEVALUE: ([s]) => { const n = parseDateText(str(s).trim()); if (n === null) throw VALUE; return n % 1; },

  // Finance
  PMT: ([r, n, pv, fv, ty]) => pmtF(num(r), num(n), num(pv), optNum(fv, 0), optNum(ty, 0)),
  FV: ([r, n, p, pv, ty]) => fvF(num(r), num(n), num(p), optNum(pv, 0), optNum(ty, 0)),
  PV: ([r, n, p, fv, ty]) => { const rate = num(r), nper = num(n), pmt = num(p), f = optNum(fv, 0), t = optNum(ty, 0); if (rate === 0) return -(f + pmt * nper); const x = (1 + rate) ** nper; return -(f + pmt * (1 + rate * t) * (x - 1) / rate) / x; },
  NPER: ([r, p, pv, fv, ty]) => { const rate = num(r), pmt = num(p), v = num(pv), f = optNum(fv, 0), t = optNum(ty, 0); if (rate === 0) { if (pmt === 0) throw NUM; return -(v + f) / pmt; } const z = pmt * (1 + rate * t) / rate; const x = (z - f) / (z + v); if (x <= 0) throw NUM; return Math.log(x) / Math.log(1 + rate); },
  RATE: ([n, p, pv, fv, ty, g]) => {
    const nper = num(n), pmt = num(p), v = num(pv), f = optNum(fv, 0), t = optNum(ty, 0);
    let r = optNum(g, 0.1);
    for (let i = 0; i < 100; i++) {
      const y = finance(r, nper, pmt, v, f, t), h = 1e-7, d = (finance(r + h, nper, pmt, v, f, t) - y) / h;
      if (!d) break;
      const nr = r - y / d;
      if (Math.abs(nr - r) < 1e-10) return nr;
      r = nr;
    }
    if (!Number.isFinite(r)) throw NUM;
    return r;
  },
  NPV: ([r, ...vals]) => { const rate = num(r); return nums(vals).reduce((s, v, i) => s + v / (1 + rate) ** (i + 1), 0); },
  IRR: ([vals, g]) => {
    const cf = nums([vals]);
    let r = optNum(g, 0.1);
    for (let i = 0; i < 100; i++) {
      let npv = 0, d = 0;
      cf.forEach((v, k) => { npv += v / (1 + r) ** k; d -= k * v / (1 + r) ** (k + 1); });
      if (!d) throw NUM;
      const nr = r - npv / d;
      if (Math.abs(nr - r) < 1e-10) return nr;
      r = nr;
    }
    throw NUM;
  },
  IPMT: ([r, per, n, pv, fv, ty]) => ipmtF(num(r), num(per), num(n), num(pv), optNum(fv, 0), optNum(ty, 0)),
  PPMT: ([r, per, n, pv, fv, ty]) => { const rate = num(r), nper = num(n), v = num(pv), f = optNum(fv, 0), t = optNum(ty, 0); return pmtF(rate, nper, v, f, t) - ipmtF(rate, num(per), nper, v, f, t); },
  XNPV: ([r, v, d]) => { const vals = nums([v]), days = nums([d]); if (!vals.length || vals.length !== days.length) throw NUM; return xnpv(num(r), vals, days); },
  XIRR: ([v, d, g]) => {
    const vals = nums([v]), days = nums([d]);
    if (vals.length !== days.length || !vals.some(x => x > 0) || !vals.some(x => x < 0)) throw NUM;
    let r = optNum(g, 0.1);
    for (let i = 0; i < 200; i++) {
      const y = xnpv(r, vals, days), k = (xnpv(r + 1e-6, vals, days) - y) / 1e-6;
      let nr = r - y / k;
      if (!Number.isFinite(nr)) throw NUM;
      if (nr <= -1) nr = (r - 1) / 2;
      if (Math.abs(nr - r) < 1e-10) return nr;
      r = nr;
    }
    throw NUM;
  },
  EFFECT: ([r, n]) => { const k = Math.floor(num(n)); if (k < 1 || num(r) <= 0) throw NUM; return (1 + num(r) / k) ** k - 1; },
  NOMINAL: ([r, n]) => { const k = Math.floor(num(n)); if (k < 1 || num(r) <= 0) throw NUM; return k * ((1 + num(r)) ** (1 / k) - 1); },
  SLN: ([c, s, l]) => (num(c) - num(s)) / num(l),
};
F['FORECAST.LINEAR'] = F.FORECAST;
F['STDEV.S'] = F.STDEV; F['STDEV.P'] = F.STDEVP; F['VAR.S'] = F.VAR; F['VAR.P'] = F.VARP;
F['RANK.EQ'] = F.RANK; F['MODE.SNGL'] = F.MODE; F['PERCENTILE.INC'] = F.PERCENTILE; F['QUARTILE.INC'] = F.QUARTILE;
F['CEILING.MATH'] = F.CEILING; F['FLOOR.MATH'] = F.FLOOR;

/** Lazy functions: get the argument nodes and an evaluator, so they can skip branches and catch errors. */
const L = {
  IF: ([c, a, b], ev) => {
    const cond = ev(c);
    if (cond instanceof FErr) return cond;
    if (cond instanceof Rng || Array.isArray(cond)) {
      const m = matrix(cond);
      const A = a ? ev(a) : true, B = b ? ev(b) : false;
      return m.map((row, i) => row.map((v, j) => { try { return bool(v) ? pick(A, i, j) : pick(B, i, j); } catch (e) { return e; } }));
    }
    return bool(cond) ? (a && a.k !== 'missing' ? ev(a) : true) : (b && b.k !== 'missing' ? ev(b) : false);
  },
  IFS: (args, ev) => { for (let i = 0; i + 1 < args.length; i += 2) if (bool(ev(args[i]))) return ev(args[i + 1]); throw NA; },
  IFERROR: ([a, b], ev) => { let v; try { v = ev(a); } catch (e) { if (e instanceof FErr) return ev(b); throw e; } v = v instanceof Rng ? v.first() : v; return v instanceof FErr ? ev(b) : v; },
  IFNA: ([a, b], ev) => { let v; try { v = ev(a); } catch (e) { if (e === NA) return ev(b); throw e; } v = v instanceof Rng ? v.first() : v; return v === NA || v?.code === '#N/A' ? ev(b) : v; },
  SWITCH: ([e, ...rest], ev) => { const v = scalar(ev(e)); for (let i = 0; i + 1 < rest.length; i += 2) if (compare(scalar(ev(rest[i])), v) === 0) return ev(rest[i + 1]); if (rest.length % 2) return ev(rest.at(-1)); throw NA; },
  ISERROR: ([a], ev) => { try { const v = scalar(ev(a)); return v instanceof FErr; } catch (e) { if (e instanceof FErr) return true; throw e; } },
  ISERR: ([a], ev) => { try { const v = scalar(ev(a)); return v instanceof FErr && v.code !== '#N/A'; } catch (e) { if (e instanceof FErr) return e.code !== '#N/A'; throw e; } },
  ISNA: ([a], ev) => { try { const v = scalar(ev(a)); return v?.code === '#N/A'; } catch (e) { if (e instanceof FErr) return e.code === '#N/A'; throw e; } },
  ISREF: ([a]) => a.k === 'ref' || a.k === 'range',
  ROW: ([a], ev, ctx) => (a && a.k !== 'missing' ? (a.k === 'ref' ? a.r : a.a.r) + 1 : ctx.r + 1),
  COLUMN: ([a], ev, ctx) => (a && a.k !== 'missing' ? (a.k === 'ref' ? a.c : a.a.c) + 1 : ctx.c + 1),
  LET: (args, ev, ctx) => {
    if (args.length < 3 || args.length % 2 === 0) throw VALUE;
    const before = ctx.vars;
    ctx.vars = { ...before };
    try {
      for (let i = 0; i + 1 < args.length; i += 2) { if (args[i].k !== 'name') throw NAME; ctx.vars[args[i].v.toUpperCase()] = ev(args[i + 1]); }
      return ev(args.at(-1));
    } finally { ctx.vars = before; }
  },
  INDIRECT: ([a], ev, ctx) => {
    const text = str(ev(a)).trim(), bang = text.lastIndexOf('!');
    const eng = ctx.eng, def = eng.wb.names?.[text.toUpperCase()];
    const s = def ? eng.sheetByName(def.sheet) : eng.resolveSheet(bang < 0 ? null : text.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'"), ctx);
    const rg = def || parseRange(text.slice(bang + 1));
    if (!s || !rg) throw REF;
    if (s === ctx.sheet && ctx.r >= rg.r1 && ctx.r <= rg.r2 && ctx.c >= rg.c1 && ctx.c <= rg.c2) throw CYCLE;
    return new Rng(eng, s.id, rg.r1, rg.c1, rg.r2, rg.c2);
  },
  OFFSET: ([a, dr, dc, h, w], ev, ctx) => {
    const base = a.k === 'ref' ? { sheet: ctx.eng.resolveSheet(a.sheet, ctx)?.id, r1: a.r, c1: a.c, r2: a.r, c2: a.c } : ev(a);
    if (!base || base.sheet === undefined) throw VALUE;
    const n = (x, d) => (x === undefined || x.k === 'missing' ? d : Math.trunc(num(ev(x))));
    const R = n(h, base.r2 - base.r1 + 1), C = n(w, base.c2 - base.c1 + 1);
    let r1 = base.r1 + n(dr, 0), c1 = base.c1 + n(dc, 0), r2 = r1 + R - 1, c2 = c1 + C - 1;
    if (!R || !C) throw REF;
    if (R < 0) { r2 = r1; r1 = r2 + R + 1; } if (C < 0) { c2 = c1; c1 = c2 + C + 1; }
    if (r1 < 0 || c1 < 0 || r2 >= MAX_ROWS || c2 >= MAX_COLS) throw REF;
    if (base.sheet === ctx.sheet.id && ctx.r >= r1 && ctx.r <= r2 && ctx.c >= c1 && ctx.c <= c2) throw CYCLE;
    return new Rng(ctx.eng, base.sheet, r1, c1, r2, c2);
  },
  ERROR_TYPE: ([a], ev) => { let v; try { v = scalar(ev(a)); } catch (e) { v = e; } const i = ['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A'].indexOf(v?.code); if (i < 0) throw NA; return i + 1; },
};
L['ERROR.TYPE'] = L.ERROR_TYPE;
const pick = (v, i, j) => (v instanceof Rng || Array.isArray(v) ? matrix(v)[i]?.[j] ?? NA : v);

// COUNTIF(A1:A9, B1:B3) asks once for every cell of the second range
for (const n of ['COUNTIF', 'SUMIF', 'AVERAGEIF']) {
  const one = F[n];
  F[n] = args => {
    const c = args[1];
    if (!(Array.isArray(c) || (c instanceof Rng && c.rows * c.cols > 1))) return one(args);
    return matrix(c).map(row => row.map(x => { try { return one([args[0], x, ...args.slice(2)]); } catch (e) { return e; } }));
  };
}

export const FUNCTION_NAMES = [...new Set([...Object.keys(F), ...Object.keys(L)])].filter(n => n !== 'ERROR_TYPE').sort();
const SPILLS = new Set(['FILTER', 'SORT', 'SORTBY', 'UNIQUE', 'SEQUENCE', 'TRANSPOSE']);
const VOLATILE = new Set(['TODAY', 'NOW', 'RAND', 'RANDBETWEEN', 'INDIRECT', 'OFFSET', 'SUBTOTAL']);

/** Short signatures for the function picker and the formula bar hint. */
export const SIGNATURES = {
  SUM: 'SUM(number1, [number2], …)', AVERAGE: 'AVERAGE(number1, [number2], …)', MIN: 'MIN(number1, …)', MAX: 'MAX(number1, …)',
  COUNT: 'COUNT(value1, …)', COUNTA: 'COUNTA(value1, …)', COUNTIF: 'COUNTIF(range, criteria)', COUNTIFS: 'COUNTIFS(range1, criteria1, …)',
  SUMIF: 'SUMIF(range, criteria, [sum_range])', SUMIFS: 'SUMIFS(sum_range, range1, criteria1, …)', AVERAGEIF: 'AVERAGEIF(range, criteria, [average_range])',
  IF: 'IF(test, value_if_true, [value_if_false])', IFS: 'IFS(test1, value1, …)', IFERROR: 'IFERROR(value, value_if_error)',
  AND: 'AND(logical1, …)', OR: 'OR(logical1, …)', NOT: 'NOT(logical)',
  VLOOKUP: 'VLOOKUP(value, table, column, [approximate])', HLOOKUP: 'HLOOKUP(value, table, row, [approximate])',
  XLOOKUP: 'XLOOKUP(value, lookup_array, return_array, [if_not_found], [match_mode], [search_mode])',
  INDEX: 'INDEX(array, row, [column])', MATCH: 'MATCH(value, array, [match_type])',
  ROUND: 'ROUND(number, digits)', ROUNDUP: 'ROUNDUP(number, digits)', ROUNDDOWN: 'ROUNDDOWN(number, digits)', ABS: 'ABS(number)',
  PMT: 'PMT(rate, periods, present_value, [future_value], [type])', NPV: 'NPV(rate, value1, …)', FV: 'FV(rate, periods, payment, [pv], [type])',
  CONCAT: 'CONCAT(text1, …)', TEXTJOIN: 'TEXTJOIN(delimiter, ignore_empty, text1, …)', LEFT: 'LEFT(text, [count])', RIGHT: 'RIGHT(text, [count])', MID: 'MID(text, start, count)',
  LEN: 'LEN(text)', TRIM: 'TRIM(text)', UPPER: 'UPPER(text)', LOWER: 'LOWER(text)', SUBSTITUTE: 'SUBSTITUTE(text, old, new, [instance])', TEXT: 'TEXT(value, format)',
  TODAY: 'TODAY()', NOW: 'NOW()', DATE: 'DATE(year, month, day)', DATEDIF: 'DATEDIF(start, end, unit)', EOMONTH: 'EOMONTH(start, months)', EDATE: 'EDATE(start, months)',
  NETWORKDAYS: 'NETWORKDAYS(start, end, [holidays])', SUMPRODUCT: 'SUMPRODUCT(array1, [array2], …)', MEDIAN: 'MEDIAN(number1, …)', RANK: 'RANK(number, range, [order])',
  FILTER: 'FILTER(array, include, [if_empty])', SORT: 'SORT(array, [sort_index], [order], [by_col])', SORTBY: 'SORTBY(array, by_array1, [order1], …)', UNIQUE: 'UNIQUE(array, [by_col], [exactly_once])',
  SEQUENCE: 'SEQUENCE(rows, [columns], [start], [step])', LET: 'LET(name1, value1, …, calculation)', SUBTOTAL: 'SUBTOTAL(function_number, range1, …)', INDIRECT: 'INDIRECT(text)', OFFSET: 'OFFSET(reference, rows, columns, [height], [width])',
  MAXIFS: 'MAXIFS(range, range1, criteria1, …)', MINIFS: 'MINIFS(range, range1, criteria1, …)', AVERAGEIFS: 'AVERAGEIFS(range, range1, criteria1, …)', SWITCH: 'SWITCH(value, value1, value1, …)', IFNA: 'IFNA(value, value_if_error)', XMATCH: 'XMATCH(value, lookup_array, [match_mode], [search_mode])',
  LARGE: 'LARGE(range, number)', SMALL: 'SMALL(range, number)', YEAR: 'YEAR(value)', MONTH: 'MONTH(value)', DAY: 'DAY(value)', WEEKDAY: 'WEEKDAY(value, [type])', HYPERLINK: 'HYPERLINK(url, [name])', FORECAST: 'FORECAST(number, range1, range2)',
  ...Object.fromEntries(Object.entries({
    'number': 'ACOS ASIN ATAN COS DEGREES EVEN EXP FACT INT ISEVEN ISODD LN LOG10 ODD RADIANS SIGN SIN SQRT TAN CHAR UNICHAR',
    'number1, [number2], …': 'GCD LCM PRODUCT SUMSQ GEOMEAN MODE MODE.SNGL STDEV STDEV.P STDEV.S STDEVP VAR VAR.P VAR.S VARP',
    'value': 'ERROR.TYPE ISBLANK ISERR ISERROR ISLOGICAL ISNA ISNONTEXT ISNUMBER ISREF ISTEXT N T TYPE HOUR MINUTE SECOND ISOWEEKNUM',
    'text': 'CLEAN CODE PROPER UNICODE VALUE DATEVALUE TIMEVALUE', '': 'FALSE NA PI RAND TRUE', '[reference]': 'COLUMN ROW',
    'array': 'COLUMNS ROWS TRANSPOSE', 'range': 'COUNTBLANK', 'value1, …': 'AVERAGEA', 'logical1, …': 'XOR', 'text1, …': 'CONCATENATE',
    'number, step': 'CEILING FLOOR MROUND', 'number, [step]': 'CEILING.MATH FLOOR.MATH', 'number, count': 'COMBIN PERMUT', 'range1, range2': 'CORREL SLOPE INTERCEPT RSQ',
    'number1, number2': 'ATAN2 MOD QUOTIENT', 'number, [digits]': 'LOG TRUNC DOLLAR FIXED', 'number1, number2 ': 'POWER RANDBETWEEN', 'text1, text2': 'EXACT', 'text, text, [start]': 'FIND SEARCH',
    'range, number': 'PERCENTILE PERCENTILE.EXC PERCENTILE.INC QUARTILE QUARTILE.INC', 'number, range, [order]': 'RANK.EQ', 'text, start, count, new': 'REPLACE', 'text, count': 'REPT',
    'start, end': 'DAYS DAYS360', 'start, end, [type]': 'YEARFRAC', 'start, count, [holidays]': 'WORKDAY', 'value, [type]': 'WEEKNUM', 'text, delimiter, [instance]': 'TEXTAFTER TEXTBEFORE',
    'number, value1, …': 'CHOOSE', 'value, lookup_array, [return_array]': 'LOOKUP', 'row, column, [type]': 'ADDRESS', 'number, range1, range2': 'FORECAST.LINEAR', 'number ': 'ROMAN', 'text ': 'NUMBERVALUE',
    'rate, periods, payment, [future_value], [type]': 'PV', 'rate, payment, present_value, [future_value]': 'NPER', 'periods, payment, present_value, [future_value]': 'RATE',
    'rate, number, periods, present_value': 'IPMT PPMT', 'range, [rate]': 'IRR', 'value, value, periods': 'SLN', 'rate, periods': 'EFFECT NOMINAL', 'rate, range1, range2': 'XNPV', 'range1, range2, [rate]': 'XIRR',
    'hour, minute, second': 'TIME',
  }).flatMap(([args, names]) => names.split(' ').map(n => [n, `${n}(${args.trim()})`]))),
};

// ─── Engine ───────────────────────────────────────────────────────────────────

/**
 * The engine works on a workbook {sheets: [{id, name, cells: Map}], names: {}}.
 * Cells hold {raw, value, formula, fmt, style}; the engine writes `value`.
 */
/** What stays of a cell when a list no longer reaches it: format, note and link. Null when that is nothing. */
function emptied(cell) {
  if (!cell.fmt && !cell.note && !cell.link && !Object.keys(cell.style || {}).length) return null;
  const rest = { ...cell, raw: null, value: null, formula: null };
  delete rest.spill;
  return rest;
}

export class Engine {
  constructor(wb) {
    this.wb = wb;
    this.asts = new Map();       // formula text → AST (or {k:'error'})
    this.deps = new Map();       // "sheetId|r:c" → [{sheet, r1,c1,r2,c2}]
    this.colIndex = new Map();   // "sheetId|c" → Set of formula ids that read a range in this column
    this.cellIndex = new Map();  // "sheetId|r:c" → Set of formula ids that read this single cell
    this.volatile = new Set();
    this.spills = new Map();     // formula id → {sheet, r, c, r2, c2, blocked} for results that fill several cells
    this.spilled = [];           // cells such results changed in this run
    this.state = null;           // per-recalculation bookkeeping
  }

  sheetById(id) { return this.wb.sheets.find(s => s.id === id); }
  sheetByName(name) { const n = name.toLowerCase(); return this.wb.sheets.find(s => s.name.toLowerCase() === n); }
  extent(sheetId) {
    const s = this.sheetById(sheetId);
    if (!s) return { rows: 1, cols: 1 };
    if (!s._ext || s._extV !== s.cells.size) {
      let rows = 0, cols = 0;
      for (const k of s.cells.keys()) { const [r, c] = unkey(k); if (r + 1 > rows) rows = r + 1; if (c + 1 > cols) cols = c + 1; }
      s._ext = { rows: Math.max(rows, 1), cols: Math.max(cols, 1) }; s._extV = s.cells.size;
    }
    return s._ext;
  }

  ast(formula) {
    let a = this.asts.get(formula);
    if (!a) {
      try { a = parse(formula); } catch (err) { a = { k: 'syntax', msg: err.message }; }
      this.asts.set(formula, a);
      if (this.asts.size > 50000) this.asts.clear();
    }
    return a;
  }

  /** Value of a cell, computing it first when it is a formula that is still dirty. */
  value(sheetId, r, c) {
    const s = this.sheetById(sheetId);
    const cell = s?.cells.get(key(r, c));
    if (!cell) return null;
    if (cell.formula != null && this.state) {
      const id = `${sheetId}|${r}:${c}`;
      if (this.state.dirty.has(id)) this.compute(s, r, c, cell, id);
    }
    const v = cell.value;
    return v === undefined || v === '' && cell.formula == null && cell.raw == null ? null : v;
  }

  compute(sheet, r, c, cell, id) {
    const st = this.state;
    if (st.busy.has(id)) { throw CYCLE; }
    st.busy.add(id);
    let v;
    try { v = this.evalFormula(cell.formula, sheet, r, c); }
    catch (e) { v = e instanceof FErr ? e : (console.warn(e), VALUE); }
    finally { st.busy.delete(id); }
    if (v instanceof Rng) v = v.rows === 1 && v.cols === 1 ? v.first() : implicit(v, r, c);
    if (Array.isArray(v) && (v.length > 1 || v[0]?.length > 1)) v = this.spill(sheet, r, c, v, id);
    else {
      if (this.spills.has(id)) this.unspill(id);
      if (Array.isArray(v)) v = v[0]?.[0] ?? null;
    }
    if (v === null || v === undefined || v === MISSING) v = 0;
    if (typeof v === 'number' && !Number.isFinite(v)) v = NUM;
    // A function this app doesn't have: keep what the other program calculated
    if (v === NAME && cell.cached !== undefined) v = cell.cached;
    cell.value = v;
    st.dirty.delete(id);
  }

  /** Writes an array result into the cells right of and below the formula. Returns the value for the formula's own cell. */
  spill(sheet, r, c, m, id) {
    const R = m.length, C = Math.max(...m.slice(0, 1000).map(x => x.length));
    const old = this.spills.get(id);
    const area = { sheet, r, c, r2: r + R - 1, c2: c + C - 1 };
    const free = area.r2 < MAX_ROWS && area.c2 < MAX_COLS && !this.blocked(area, id);
    if (!free) { if (old) this.unspill(id); this.spills.set(id, { ...area, blocked: true }); return SPILL; }
    if (old && !old.blocked) this.unspill(id, area);
    for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) {
      if (!i && !j) continue;
      let v = m[i][j];
      if (v === undefined) v = NA;
      if (v === null) v = '';
      const k = key(r + i, c + j), was = sheet.cells.get(k);
      if (was?.spill === id && was.value === v) continue;
      sheet.cells.set(k, { fmt: null, style: {}, ...was, raw: valueText(v), value: v, formula: null, spill: id });
      this.spilled.push([sheet, r + i, c + j]);
    }
    this.spills.set(id, area);
    return m[0][0];
  }
  blocked(a, id) {
    if (a.sheet.merges?.some(m => m.r1 <= a.r2 && m.r2 >= a.r && m.c1 <= a.c2 && m.c2 >= a.c)) return true;
    for (let i = a.r; i <= a.r2; i++) for (let j = a.c; j <= a.c2; j++) {
      if (i === a.r && j === a.c) continue;
      const x = a.sheet.cells.get(key(i, j));
      if (x && x.spill !== id && (x.raw != null || x.formula != null)) return true;
    }
    return false;
  }
  /** Empties the cells a result had filled, except those inside `keep`. */
  unspill(id, keep = null) {
    const a = this.spills.get(id);
    if (!a) return;
    this.spills.delete(id);
    if (a.blocked) return;
    for (let i = a.r; i <= a.r2; i++) for (let j = a.c; j <= a.c2; j++) {
      if (keep && i <= keep.r2 && j <= keep.c2) continue;
      const k = key(i, j), x = a.sheet.cells.get(k);
      if (x?.spill !== id) continue;
      const rest = emptied(x);
      if (rest) a.sheet.cells.set(k, rest); else a.sheet.cells.delete(k);
      this.spilled.push([a.sheet, i, j]);
    }
  }

  evalFormula(formula, sheet, r, c) {
    const tree = this.ast(formula);
    if (tree.k === 'syntax') return /function|Unexpected/.test(tree.msg) ? NAME : VALUE;
    const ctx = { sheet, r, c, eng: this, vars: null };
    const ev = node => this.ev(node, ctx);
    const v = ev(tree);
    return v;
  }

  resolveSheet(name, ctx) {
    if (name == null) return ctx.sheet;
    return this.sheetByName(name) || null;
  }

  ev(n, ctx) {
    switch (n.k) {
      case 'num': case 'str': case 'bool': return n.v;
      case 'err': return errOf(n.v);
      case 'missing': return MISSING;
      case 'arr': return n.v;
      case 'ref': {
        const s = this.resolveSheet(n.sheet, ctx);
        if (!s) return REF;
        if (this.state?.busy.has(`${s.id}|${n.r}:${n.c}`)) throw CYCLE;
        return this.value(s.id, n.r, n.c);
      }
      case 'range': {
        const s = this.resolveSheet(n.sheet, ctx);
        if (!s) return REF;
        const r1 = Math.min(n.a.r, n.b.r), r2 = Math.max(n.a.r, n.b.r), c1 = Math.min(n.a.c, n.b.c), c2 = Math.max(n.a.c, n.b.c);
        if (s === ctx.sheet && ctx.r >= r1 && ctx.r <= r2 && ctx.c >= c1 && ctx.c <= c2) throw CYCLE;
        return new Rng(this, s.id, r1, c1, r2, c2);
      }
      case 'name': {
        if (ctx.vars && n.v.toUpperCase() in ctx.vars) return ctx.vars[n.v.toUpperCase()];
        const def = this.wb.names?.[n.v.toUpperCase()];
        if (!def) {
          const own = this.wb.book?.formulas?.[n.v.toUpperCase()];   // a name for a constant or a formula
          if (own) { const tree = this.ast(own); return tree.k === 'syntax' ? NAME : this.ev(tree, ctx); }
          return this.ev({ k: 'table', v: n.v, spec: '' }, ctx);
        }
        const s = this.sheetByName(def.sheet) || ctx.sheet;
        return new Rng(this, s.id, def.r1, def.c1, def.r2, def.c2);
      }
      case 'table': {
        const x = tableArea(this.wb, n.v, n.spec, ctx);
        if (typeof x === 'string') return errOf(x);
        if (x.sheet === ctx.sheet && ctx.r >= x.r1 && ctx.r <= x.r2 && ctx.c >= x.c1 && ctx.c <= x.c2) throw CYCLE;
        return new Rng(this, x.sheet.id, x.r1, x.c1, x.r2, x.c2);
      }
      case 'neg': return mapUnary(this.ev(n.a, ctx), x => -num(x));
      case 'pct': return mapUnary(this.ev(n.a, ctx), x => num(x) / 100);
      case 'bin': return binop(n.op, this.ev(n.a, ctx), this.ev(n.b, ctx));
      case 'fn': {
        const lazy = L[n.name];
        if (lazy) return lazy(n.args, x => this.ev(x, ctx), ctx);
        const fn = F[n.name];
        if (!fn) return NAME;
        // SUBTOTAL has to know which cells it counts, also when it is given a single one
        const args = n.args.map((a, i) => this.ev(n.name === 'SUBTOTAL' && i && a.k === 'ref' ? { k: 'range', sheet: a.sheet, a, b: a } : a, ctx));
        // Scalar errors in arguments propagate, except where the function inspects them
        for (const a of args) if (a instanceof FErr && !n.name.startsWith('IS') && n.name !== 'TYPE') return a;
        return fn(args, ctx);
      }
      default: return VALUE;
    }
  }

  // ─── Dependencies ───────────────────────────────────────────────────────────

  collectDeps(tree, sheet, out = [], at = {}) {
    let depth = 0;
    const walk = n => {
      if (!n || typeof n !== 'object') return;
      if (n.k === 'ref') { const s = this.resolveSheet(n.sheet, { sheet }); if (s) out.push({ sheet: s.id, r1: n.r, c1: n.c, r2: n.r, c2: n.c }); return; }
      if (n.k === 'range') { const s = this.resolveSheet(n.sheet, { sheet }); if (s) out.push({ sheet: s.id, r1: Math.min(n.a.r, n.b.r), c1: Math.min(n.a.c, n.b.c), r2: Math.max(n.a.r, n.b.r), c2: Math.max(n.a.c, n.b.c) }); return; }
      if (n.k === 'table' || (n.k === 'name' && !this.wb.names?.[n.v.toUpperCase()])) {
        const own = n.k === 'name' && this.wb.book?.formulas?.[n.v.toUpperCase()];
        if (own) { if (depth++ < 20) walk(this.ast(own)); depth--; return; }
        const x = tableArea(this.wb, n.v, n.spec, { sheet, ...at });
        if (typeof x !== 'string') out.push({ sheet: x.sheet.id, r1: x.r1, c1: x.c1, r2: x.r2, c2: x.c2 });
        return;
      }
      if (n.k === 'name') { const d = this.wb.names?.[n.v.toUpperCase()]; if (d) { const s = this.sheetByName(d.sheet) || sheet; out.push({ sheet: s.id, r1: d.r1, c1: d.c1, r2: d.r2, c2: d.c2 }); } return; }
      if (n.k === 'fn') { if (VOLATILE.has(n.name)) out.volatile = true; n.args.forEach(walk); return; }
      walk(n.a); walk(n.b);
    };
    walk(tree);
    return out;
  }

  index(id, deps) {
    for (const d of deps) {
      if (d.r1 === d.r2 && d.c1 === d.c2) {
        const k = `${d.sheet}|${d.r1}:${d.c1}`;
        (this.cellIndex.get(k) || this.cellIndex.set(k, new Set()).get(k)).add(id);
      } else {
        const c2 = Math.min(d.c2, d.c1 + 2000);
        for (let c = d.c1; c <= c2; c++) {
          const k = `${d.sheet}|${c}`;
          (this.colIndex.get(k) || this.colIndex.set(k, new Set()).get(k)).add(id);
        }
      }
    }
  }
  unindex(id) {
    const deps = this.deps.get(id);
    if (!deps) return;
    for (const d of deps) {
      if (d.r1 === d.r2 && d.c1 === d.c2) this.cellIndex.get(`${d.sheet}|${d.r1}:${d.c1}`)?.delete(id);
      else for (let c = d.c1; c <= Math.min(d.c2, d.c1 + 2000); c++) this.colIndex.get(`${d.sheet}|${c}`)?.delete(id);
    }
    this.deps.delete(id);
    this.volatile.delete(id);
  }

  /** Re-reads the dependencies of one cell after its content changed. */
  track(sheet, r, c) {
    const id = `${sheet.id}|${r}:${c}`;
    this.unindex(id);
    const cell = sheet.cells.get(key(r, c));
    if (cell?.formula == null) return;
    const deps = this.collectDeps(this.ast(cell.formula), sheet, [], { r, c });
    this.deps.set(id, deps);
    if (deps.volatile) this.volatile.add(id);
    this.index(id, deps);
  }

  /** Who reads cell (sheet, r, c)? */
  dependents(sheetId, r, c) {
    const out = [];
    const direct = this.cellIndex.get(`${sheetId}|${r}:${c}`);
    if (direct) out.push(...direct);
    const col = this.colIndex.get(`${sheetId}|${c}`);
    if (col) for (const id of col) { if (this.deps.get(id)?.some(d => d.sheet === sheetId && r >= d.r1 && r <= d.r2 && c >= d.c1 && c <= d.c2)) out.push(id); }
    return out;
  }

  /** Rebuilds everything (after loading, undo, structural edits) and recalculates all formulas. */
  rebuildAll() {
    this.deps.clear(); this.colIndex.clear(); this.cellIndex.clear(); this.volatile.clear();
    this.spills.clear();
    this.spilled = [];
    const dirty = new Set();
    for (const s of this.wb.sheets) {
      s._ext = null;
      for (const [k, cell] of s.cells) if (cell.spill) { const rest = emptied(cell); if (rest) s.cells.set(k, rest); else s.cells.delete(k); }
      for (const [k, cell] of s.cells) {
        if (cell.formula == null) continue;
        const [r, c] = unkey(k);
        this.track(s, r, c);
        dirty.add(`${s.id}|${k}`);
      }
    }
    this.run(dirty);
  }

  /**
   * Recalculates the given changed cells [{sheet, r, c}] and everything that depends on them.
   * volatile: false leaves RAND, NOW… alone unless they depend on the change (a follow-up of the same edit).
   */
  recalc(changed, { volatile = true } = {}) {
    this.spilled = [];
    const dirty = new Set();
    const queue = [];
    for (const { sheet, r, c } of changed) {
      const s = typeof sheet === 'string' ? this.sheetById(sheet) : sheet;
      s._ext = null;
      this.track(s, r, c);
      const id = `${s.id}|${r}:${c}`;
      if (s.cells.get(key(r, c))?.formula != null) dirty.add(id);
      queue.push([s.id, r, c]);
      if (this.spills.has(id) && s.cells.get(key(r, c))?.formula == null) this.unspill(id);
      // Something was typed where a list continues, or made room for it
      for (const [sid, a] of this.spills) if (sid !== id && a.sheet === s && r >= a.r && r <= a.r2 && c >= a.c && c <= a.c2) { dirty.add(sid); queue.push([s.id, a.r, a.c]); }
    }
    // Volatile formulas (RAND, NOW…) change on every recalculation, so their dependents must follow.
    if (volatile) for (const id of this.volatile) {
      dirty.add(id);
      const [sid, rc] = id.split('|');
      const [rr, cc] = unkey(rc);
      queue.push([sid, rr, cc]);
    }
    this.follow(queue, dirty);
    this.run(dirty);
    return dirty;
  }

  /** Adds everything that reads the cells in `queue`, directly or through others. */
  follow(queue, dirty) {
    const seen = new Set();
    while (queue.length) {
      const [sid, r, c] = queue.pop();
      for (const id of this.dependents(sid, r, c)) {
        if (seen.has(id)) continue;
        seen.add(id); dirty.add(id);
        const [s2, rc] = id.split('|');
        const [rr, cc] = unkey(rc);
        queue.push([s2, rr, cc]);
      }
    }
  }

  /** `spilled` may already hold cells that recalc() cleared. */
  run(dirty) {
    this.runOnce(dirty);
    // Lists that changed length or content: whoever reads those cells follows
    for (let round = 0; this.spilled.length && round < 30; round++) {
      const more = new Set(), cells = this.spilled;
      this.spilled = [];
      for (const [s] of cells) s._ext = null;
      this.follow(cells.map(([s, r, c]) => [s.id, r, c]), more);
      for (const [id, a] of this.spills) if (a.blocked && cells.some(([s, r, c]) => s === a.sheet && r >= a.r && r <= a.r2 && c >= a.c && c <= a.c2)) more.add(id);
      for (const [s, r, c] of cells) dirty.add(`${s.id}|${r}:${c}`);
      if (!more.size) break;
      this.runOnce(more);
      for (const id of more) dirty.add(id);
    }
  }

  runOnce(dirty) {
    this.state = { dirty: new Set(dirty), busy: new Set() };
    try {
      for (const id of dirty) {
        if (!this.state.dirty.has(id)) continue;
        const [sid, rc] = id.split('|');
        const s = this.sheetById(sid);
        const [r, c] = unkey(rc);
        const cell = s?.cells.get(rc);
        if (!cell || cell.formula == null) { this.state.dirty.delete(id); continue; }
        try { this.compute(s, r, c, cell, id); }
        catch (e) { cell.value = e instanceof FErr ? e : VALUE; this.state.dirty.delete(id); }
      }
    } finally { this.state = null; }
  }

  /** Does Excel need to be told that this formula works on whole ranges at once? */
  needsArray(formula) {
    const wide = n => !!n && (n.k === 'range' || n.k === 'arr' || (n.k === 'table' && !/^\[@|#this row/i.test(n.spec)) || (n.k === 'name' && !!this.wb.names?.[n.v.toUpperCase()]) || ((n.k === 'bin' || n.k === 'neg' || n.k === 'pct') && (wide(n.a) || wide(n.b))) || (n.k === 'fn' && SPILLS.has(n.name)));
    const walk = n => {
      if (!n || typeof n !== 'object') return false;
      if (n.k === 'bin' || n.k === 'neg' || n.k === 'pct') return wide(n) || walk(n.a) || walk(n.b);
      if (n.k !== 'fn') return false;
      if (SPILLS.has(n.name) || (n.name === 'IF' && wide(n.args[0]))) return true;
      return n.name === 'SUMPRODUCT' ? false : n.args.some(walk);
    };
    const t = this.ast(formula);
    return t.k !== 'syntax' && walk(t);
  }

  /** Evaluates a formula that isn't stored in a cell (conditional formatting, validation). */
  evaluate(formula, sheet, r = 0, c = 0) {
    const prev = this.state;
    this.state = prev || { dirty: new Set(), busy: new Set() };
    try { const v = this.evalFormula(formula, sheet, r, c); return v instanceof Rng ? v.first() : Array.isArray(v) ? v[0]?.[0] : v; }
    catch (e) { return e instanceof FErr ? e : VALUE; }
    finally { this.state = prev; }
  }
}

function implicit(rng, r, c) {
  if (rng.cols === 1 && r >= rng.r1 && r <= rng.r2) return rng.at(r - rng.r1, 0);
  if (rng.rows === 1 && c >= rng.c1 && c <= rng.c2) return rng.at(0, c - rng.c1);
  return rng.first();
}

function mapUnary(v, f) {
  if (v instanceof Rng || Array.isArray(v)) return matrix(v).map(row => row.map(x => { try { return f(x); } catch (e) { return e; } }));
  if (v instanceof FErr) return v;
  return f(v);
}

function binop(op, a, b) {
  if (a instanceof Rng || Array.isArray(a) || b instanceof Rng || Array.isArray(b)) {
    const A = matrix(a), B = matrix(b);
    const R = Math.max(A.length, B.length), C = Math.max(A[0]?.length || 0, B[0]?.length || 0);
    const get = (M, i, j) => M[M.length === 1 ? 0 : i]?.[M[0].length === 1 ? 0 : j];
    const out = [];
    for (let i = 0; i < R; i++) { const row = []; for (let j = 0; j < C; j++) { const x = get(A, i, j), y = get(B, j === undefined ? 0 : i, j); row.push(x === undefined || y === undefined ? NA : scalarOp(op, x, y)); } out.push(row); }
    return out;
  }
  return scalarOp(op, a, b);
}

function scalarOp(op, a, b) {
  if (a instanceof FErr) return a;
  if (b instanceof FErr) return b;
  try {
    switch (op) {
      case '+': return num(a) + num(b);
      case '-': return num(a) - num(b);
      case '*': return num(a) * num(b);
      case '/': { const d = num(b); if (d === 0) return DIV0; return num(a) / d; }
      case '^': { const r = num(a) ** num(b); return Number.isFinite(r) ? r : NUM; }
      case '&': return str(a) + str(b);
      case '=': return compare(a, b) === 0;
      case '<>': return compare(a, b) !== 0;
      case '<': return compare(a, b) < 0;
      case '>': return compare(a, b) > 0;
      case '<=': return compare(a, b) <= 0;
      case '>=': return compare(a, b) >= 0;
    }
  } catch (e) { if (e instanceof FErr) return e; throw e; }
  return VALUE;
}

const SIGN = { '€': '#,##0.00 [$€-x]', eur: '#,##0.00 [$€-x]', 'kč': '#,##0.00 [$Kč-x]', 'zł': '#,##0.00 [$zł-x]', chf: '"CHF" #,##0.00' };
const EN = { dec: '.', local: false };

/**
 * Turns what a user typed into a cell into {formula} or {value}.
 * loc: {dec, local} says how numbers are written; without it text is read the English way.
 * text: true keeps codes such as 01067 and very long numbers as text (for imported files).
 */
export function parseInput(text, { dec = '.', words = null, keepCodes = false } = EN) {
  if (text === null || text === undefined) return { value: null };
  const s = String(text);
  if (s.startsWith('=') && s.length > 1) return { formula: s.slice(1) };
  if (s === '') return { value: null };
  if (s.startsWith("'")) return { value: s.slice(1), text: true };
  const t = s.trim();
  if (/^(TRUE|FALSE)$/i.test(t)) return { value: t.toUpperCase() === 'TRUE' };
  if (words && t.toUpperCase() === words[0]) return { value: true };
  if (words && t.toUpperCase() === words[1]) return { value: false };
  if (ERRORS.includes(t.toUpperCase())) return { value: errOf(t.toUpperCase()) };
  if (keepCodes && (/^0\d+$/.test(t) || /^\d{16,}$/.test(t))) return { value: s };
  // Numbers, with optional currency sign, thousands separators, percent
  const m = /^([-+]?)\s?([$€£¥]|CHF|EUR)?\s?([-+]?)([\d.,][\d.,\s\u00a0\u202f'’]*?)\s?([$€£¥]|CHF|EUR|Kč|zł)?(\s?%)?$/i.exec(t);
  const d = parseDateText(t);
  const x = m && d === null ? parseDigits(m[4], dec) : null;
  if (x) {
    const n = ((m[1] || m[3]) === '-' ? -x.n : x.n) / (m[6] ? 100 : 1);
    const cur = (m[2] || m[5])?.toLowerCase();
    let fmt = null;
    if (m[6]) fmt = x.decimals ? '0.00%' : '0%';
    else if (cur) fmt = SIGN[cur] || `"${cur}"#,##0.00`;
    else if (x.grouped) fmt = x.decimals ? '#,##0.00' : '#,##0';
    return { value: m[6] ? +n.toPrecision(15) : n, fmt };
  }
  if (/^[-+]?\d+([.,]\d+)?[eE][-+]?\d+$/.test(t) && (dec === ',' || !t.includes(','))) return { value: parseFloat(t.replace(',', '.')) };
  if (d !== null) {
    const fmt = /^\d{1,2}:\d{2}/.test(t) ? (t.split(':').length > 2 ? 'hh:mm:ss' : 'hh:mm') : /^\d{4}-/.test(t) ? (t.includes(':') ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd') : /\./.test(t) ? 'dd.mm.yyyy' : LOC.dmy ? 'dd/mm/yyyy' : 'm/d/yyyy';
    return { value: d, fmt };
  }
  return { value: s };
}

/** Value → text for the formula bar and CSV. */
export function valueText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof FErr) return v.code;
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return numToText(v);
  return String(v);
}
