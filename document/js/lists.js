// lists.js
// Numbering: definitions from numbering.xml, the counters behind "1.", "a)" or "2.3.1",
// and the list kinds the toolbar offers.

import { kid, kids, val, attr, num, xmlOf, esc, tw } from './ox.js';
import { readPPr, readRPr, writePPr, writeRPr } from './props.js';

/** Symbol and Wingdings bullets as normal characters. */
const SYMBOL = { 0xb7: '•', 0xa7: '▪', 0xa8: '◻', 0x6f: '○', 0x71: '❑', 0x76: '❖', 0xd8: '➢', 0xfc: '✓', 0xfe: '☑', 0xe0: '→', 0xf0: '⇨', 0x2d: '–', 0x6e: '■', 0x6c: '●', 0x75: '◆', 0xa1: '○', 0xde: '⇒', 0xae: '→', 0x46: '☞', 0x4a: '☺' };
export const symbolChar = code => { const c = code >= 0xf000 ? code - 0xf000 : code; return SYMBOL[c] || (code >= 0xf000 ? (c > 32 && c < 127 ? '•' : '•') : String.fromCodePoint(code)); };

export function readNumbering(doc, theme, raw) {
  const out = { abs: {}, nums: {} };
  if (!doc) return out;
  const lvl = l => {
    const rp = readRPr(kid(l, 'rPr'), theme), symbol = /symbol|wingdings|webdings/i.test(rp.font || '');
    const text = val(kid(l, 'lvlText'));
    if (symbol) delete rp.font;
    const pp = readPPr(kid(l, 'pPr'), theme);
    return { f: val(kid(l, 'numFmt')) || 'decimal', t: symbol || /[\uf000-\uf0ff]/.test(text) ? [...text].map(c => symbolChar(c.codePointAt(0))).join('') : text, s: num(kid(l, 'start')) ?? 1, j: val(kid(l, 'lvlJc')) || 'left', u: val(kid(l, 'suff')) || 'tab', st: val(kid(l, 'pStyle')) || undefined, lgl: kid(l, 'isLgl') ? 1 : undefined, r: kid(l, 'lvlRestart') ? num(kid(l, 'lvlRestart')) : undefined, pp, rp };
  };
  for (const a of kids(doc.documentElement, 'abstractNum')) {
    const lv = [];
    for (const l of kids(a, 'lvl')) lv[num(l, 'ilvl') || 0] = lvl(l);
    out.abs[val(a, 'abstractNumId')] = { lv, link: val(kid(a, 'numStyleLink')) || undefined, own: val(kid(a, 'styleLink')) || undefined, xml: xmlOf(a) };
  }
  for (const a of Object.values(out.abs)) if (a.link && !a.lv.length) { const o = Object.values(out.abs).find(x => x.own === a.link); if (o) a.lv = o.lv; }
  for (const n of kids(doc.documentElement, 'num')) {
    const ov = {};
    for (const o of kids(n, 'lvlOverride')) { const i = num(o, 'ilvl') || 0, l = kid(o, 'lvl'), s = num(kid(o, 'startOverride')); ov[i] = { ...(l ? { lvl: lvl(l) } : {}), ...(s != null ? { s } : {}) }; }
    out.nums[val(n, 'numId')] = { abs: val(kid(n, 'abstractNumId')), ov, xml: xmlOf(n) };
  }
  void raw; void attr;
  return out;
}

/** Definition of one level, or null when the paragraph has no real list. */
export function levelOf(lists, n) {
  if (!n || n.id === undefined || String(n.id) === '0') return null;
  const x = lists.nums[n.id];
  if (!x) return null;
  return x.ov?.[n.lv]?.lvl || lists.abs[x.abs]?.lv[n.lv] || null;
}

const roman = n => { let s = ''; for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (n >= v) { s += r; n -= v; } return s; };
const letter = n => String.fromCharCode(97 + (n - 1) % 26).repeat(Math.floor((n - 1) / 26) + 1);
export function formatNumber(n, f) {
  if (n < 1 && !/decimal/.test(f)) return String(n);
  switch (f) {
    case 'lowerLetter': return letter(n);
    case 'upperLetter': return letter(n).toUpperCase();
    case 'lowerRoman': return roman(n);
    case 'upperRoman': return roman(n).toUpperCase();
    case 'decimalZero': return String(n).padStart(2, '0');
    case 'ordinal': return `${n}.`;
    case 'none': return '';
    default: return String(n);
  }
}

/** Walks through the document and returns the label of each numbered paragraph. */
export class Counter {
  constructor(lists) { this.lists = lists; this.state = {}; this.used = new Set(); }
  next(n) {
    const L = levelOf(this.lists, n);
    if (!L) return null;
    const x = this.lists.nums[n.id], a = x.abs, c = (this.state[a] ||= []);
    const start = i => x.ov?.[i]?.s ?? this.lists.abs[a]?.lv[i]?.s ?? 1;
    if (!this.used.has(n.id)) { this.used.add(n.id); for (const i of Object.keys(x.ov || {})) if (x.ov[i].s !== undefined) c[i] = undefined; }
    c[n.lv] = c[n.lv] === undefined ? start(n.lv) : c[n.lv] + 1;
    for (let i = n.lv + 1; i < 9; i++) if (this.lists.abs[a]?.lv[i]?.r !== 0) c[i] = undefined;
    for (let i = 0; i < n.lv; i++) if (c[i] === undefined) c[i] = start(i);
    if (L.f === 'bullet') return { text: L.t || '•', L };
    const text = L.t.replace(/%(\d)/g, (_, d) => { const i = d - 1, l = levelOf(this.lists, { id: n.id, lv: i }); return formatNumber(c[i] ?? start(i), L.lgl ? 'decimal' : l?.f || 'decimal'); });
    return { text, L };
  }
}

// ─── Lists made here ─────────────────────────────────────────────────────────

const levels = make => Array.from({ length: 9 }, (_, i) => ({ s: 1, j: 'left', u: 'tab', pp: { il: 36 * (i + 1), fi: -18 }, rp: {}, ...make(i) }));
export const LIST_KINDS = {
  bullet: { label: 'Round bullets', make: () => levels(i => ({ f: 'bullet', t: ['•', '○', '▪'][i % 3] })) },
  dash: { label: 'Dashes', make: () => levels(() => ({ f: 'bullet', t: '–' })) },
  check: { label: 'Check marks', make: () => levels(() => ({ f: 'bullet', t: '✓' })) },
  box: { label: 'Check boxes', make: () => levels(() => ({ f: 'bullet', t: '☐' })) },
  decimal: { label: '1. a. i.', make: () => levels(i => ({ f: ['decimal', 'lowerLetter', 'lowerRoman'][i % 3], t: `%${i + 1}.` })) },
  paren: { label: '1) a) i)', make: () => levels(i => ({ f: ['decimal', 'lowerLetter', 'lowerRoman'][i % 3], t: `%${i + 1})` })) },
  legal: { label: '1. 1.1. 1.1.1.', make: () => levels(i => ({ f: 'decimal', t: `${Array.from({ length: i + 1 }, (_, k) => `%${k + 1}`).join('.')}.`, pp: { il: [18, 39.6, 61.2, 86.4, 111.6, 136.8, 162, 187.2, 216][i], fi: -[18, 21.6, 25.2, 32.4, 39.6, 46.8, 54, 61.2, 72][i] } })) },
  letter: { label: 'A. 1. a.', make: () => levels(i => ({ f: ['upperLetter', 'decimal', 'lowerLetter'][i % 3], t: `%${i + 1}.` })) },
  roman: { label: 'I. A. 1.', make: () => levels(i => ({ f: ['upperRoman', 'upperLetter', 'decimal'][i % 3], t: `%${i + 1}.` })) },
};
export const isBullet = kind => ['bullet', 'dash', 'check', 'box'].includes(kind);
const nextId = o => String(Math.max(0, ...Object.keys(o).map(Number).filter(Number.isFinite)) + 1);

/** Add a list of the given kind. Returns [lists, numId]. */
export function addList(lists, kind) {
  const a = nextId(lists.abs), n = nextId(lists.nums);
  return [{ abs: { ...lists.abs, [a]: { lv: LIST_KINDS[kind].make(), kind } }, nums: { ...lists.nums, [n]: { abs: a, ov: {} } } }, n];
}
/** Same look, counting from the start again. */
export function restartList(lists, id, start = 1, lv = 0) {
  const n = nextId(lists.nums), x = lists.nums[id];
  return [{ ...lists, nums: { ...lists.nums, [n]: { abs: x.abs, ov: { ...x.ov, [lv]: { ...x.ov?.[lv], s: start } } } } }, n];
}
export function kindOf(lists, id) {
  const a = lists.abs[lists.nums[id]?.abs];
  if (!a) return '';
  if (a.kind) return a.kind;
  const l = a.lv[0];
  return Object.keys(LIST_KINDS).find(k => { const m = LIST_KINDS[k].make(); return m[0].f === l?.f && m[0].t === l?.t && (l?.f === 'bullet' || m[1].t === a.lv[1]?.t && m[1].f === a.lv[1]?.f); }) || (l?.f === 'bullet' ? 'bullet' : 'decimal');
}

const lvlXml = (l, i, raw) => `<w:lvl w:ilvl="${i}"><w:start w:val="${l.s}"/><w:numFmt w:val="${l.f}"/>${l.lgl ? '<w:isLgl/>' : ''}<w:suff w:val="${l.u}"/><w:lvlText w:val="${esc(l.t)}"/><w:lvlJc w:val="${l.j}"/><w:pPr>${writePPr(l.pp, { raw })}</w:pPr>${Object.keys(l.rp).length ? `<w:rPr>${writeRPr(l.rp, raw)}</w:rPr>` : ''}</w:lvl>`;
export const absXml = (id, a, raw) => a.xml || `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="multilevel"/>${a.lv.map((l, i) => lvlXml(l, i, raw)).join('')}</w:abstractNum>`;
export const numXml = (id, n) => n.xml || `<w:num w:numId="${id}"><w:abstractNumId w:val="${n.abs}"/>${Object.entries(n.ov || {}).filter(([, o]) => o.s !== undefined).map(([i, o]) => `<w:lvlOverride w:ilvl="${i}"><w:startOverride w:val="${o.s}"/></w:lvlOverride>`).join('')}</w:num>`;
void tw;
