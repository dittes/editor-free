// styles.js
// Paragraph, character and table styles: reading, resolving "based on" chains, CSS for the page,
// the built-in style set for new documents, and the designs that change a whole document at once.

import { kid, kids, val, attr, flag, parseXml, xmlOf, esc, key, NS_ATTR } from './ox.js';
import { readRPr, readPPr, writeRPr, writePPr, cssRun, cssPara, readBorders, colorOf, hasBox } from './props.js';
import { t } from './i18n.js';

/** styles.xml → { defaults: {rp, pp}, map: {id → style}, order } */
export function readStyles(doc, theme, raw) {
  const out = { defaults: { rp: {}, pp: {} }, map: {}, normal: 'Normal' };
  if (!doc) return defaultStyles();
  const dd = kid(doc.documentElement, 'docDefaults');
  out.defaults.rp = readRPr(kid(kid(dd, 'rPrDefault'), 'rPr'), theme);
  out.defaults.pp = readPPr(kid(kid(dd, 'pPrDefault'), 'pPr'), theme);
  for (const s of kids(doc.documentElement, 'style')) {
    const type = attr(s, 'type') || 'paragraph', id = val(s, 'styleId');
    if (!/^(paragraph|character|table)$/.test(type) || !id) continue;
    const st = {
      id, type, name: val(kid(s, 'name')) || id, base: val(kid(s, 'basedOn')), next: val(kid(s, 'next')), link: val(kid(s, 'link')),
      q: !!kid(s, 'qFormat'), hidden: !!kid(s, 'semiHidden') && !kid(s, 'unhideWhenUsed'), xml: xmlOf(s),
      pp: readPPr(kid(s, 'pPr'), theme, raw), rp: readRPr(kid(s, 'rPr'), theme, raw),
    };
    if (type === 'table') st.tb = readTableStyle(s, theme);
    out.map[id] = st;
    if (type === 'paragraph' && flag({ getAttributeNS: () => attr(s, 'default') ?? '0' })) out.normal = id;
  }
  if (!out.map[out.normal]) out.map[out.normal] = { id: out.normal, type: 'paragraph', name: 'Normal', base: '', next: '', q: true, pp: {}, rp: {} };
  return out;
}

function readTableStyle(s, theme) {
  const part = n => {
    const tp = kid(n, 'tblPr'), tc = kid(n, 'tcPr'), m = kid(tp, 'tblCellMar'), v = {};
    const bd = readBorders(kid(tp, 'tblBorders'), theme); if (bd) v.bd = bd;
    const cb = readBorders(kid(tc, 'tcBorders'), theme); if (cb) v.cb = cb;
    const shd = colorOf(kid(tc, 'shd'), theme, 'fill', 'fill'); if (shd && shd !== 'auto') v.shd = shd;
    if (m) v.mar = ['top', 'right', 'bottom', 'left'].map(k => { const x = kid(m, k) || (k === 'left' ? kid(m, 'start') : k === 'right' ? kid(m, 'end') : null); return x ? (+val(x, 'w') || 0) / 20 : null; });
    const rp = readRPr(kid(n, 'rPr'), theme), pp = readPPr(kid(n, 'pPr'), theme);
    if (key(rp)) v.rp = rp;
    if (key(pp)) v.pp = pp;
    return v;
  };
  const out = { all: part(s) };
  for (const c of kids(s, 'tblStylePr')) out[val(c, 'type')] = part(c);
  return out;
}

export function chain(styles, id) {
  const out = [];
  for (let s = styles.map[id], g = 0; s && g < 20; s = styles.map[s.base], g++) out.unshift(s);
  return out;
}
/** Everything a style says, "based on" included. level(num) gives a numbering level's indents. */
export function resolve(styles, id, { defaults = false, level = null } = {}) {
  const pp = defaults ? { ...styles.defaults.pp } : {}, rp = defaults ? { ...styles.defaults.rp } : {};
  for (const s of chain(styles, id)) {
    const p = { ...s.pp }, mark = p.rp; delete p.rp; delete p.x;
    const { x, ...r } = s.rp;
    if (p.num && level) { const l = level({ id: p.num.id ?? pp.num?.id, lv: p.num.lv }); if (l) Object.assign(pp, l); }
    if (p.num && pp.num && p.num.id === undefined) p.num = { ...pp.num, lv: p.num.lv };
    if (p.ls !== undefined || p.lx !== undefined || p.lm !== undefined) { delete pp.ls; delete pp.lx; delete pp.lm; }
    Object.assign(pp, p); Object.assign(rp, r); void mark; void x;
  }
  return { pp, rp };
}

const css = s => CSS.escape(s);
export function stylesCss(doc, scope = '.flow') {
  const { styles } = doc, level = n => doc.level(n)?.pp, out = [];
  const d = styles.defaults;
  out.push(`${scope}{${cssRun({ font: 'Times New Roman', size: 10, ...d.rp })};${cssPara({ sa: 0, sb: 0, ls: 1, ...d.pp })}}`);
  for (const s of Object.values(styles.map)) {
    if (s.type === 'paragraph') {
      const r = resolve(styles, s.id, { level }), sel = `${scope} p[data-s="${css(s.id)}"]`;
      if (r.pp.num && r.pp.fi < 0) r.pp = { ...r.pp, ti: 0 };
      const { u, strike, hl, shd, va, ...block } = r.rp;
      out.push(`${sel}{${cssRun(block)};${cssPara(r.pp)}}`);
      if (r.pp.ti === 0) out.push(`${sel}[data-m]{--ti:0pt}`);
      if (u || strike || hl || shd || va) out.push(`${sel} [data-r]{${cssRun({ u, strike, hl, shd, va })}}`);
      if (r.pp.cs) out.push(`${sel}+p[data-s="${css(s.id)}"]:not([data-pg]){--sb:0pt}${sel}:has(+p[data-s="${css(s.id)}"]){--sa:0pt}`);
    } else if (s.type === 'character') out.push(`${scope} [data-cs="${css(s.id)}"]{${cssRun(resolve(styles, s.id).rp)}}`);
  }
  return out.join('\n');
}
export const isHeading = (styles, id) => { const o = resolve(styles, id).pp.ol; return o !== undefined && o !== null && o < 9 ? o + 1 : 0; };

// ─── Built-in set ────────────────────────────────────────────────────────────

const P = (id, name, pp, rp, o = {}) => ({ id, type: 'paragraph', name, base: 'Normal', next: '', q: true, pp, rp, ...o });
const C = (id, name, rp, o = {}) => ({ id, type: 'character', name, base: '', next: '', q: true, pp: {}, rp, ...o });
const line = (w = 0.5, c = 'auto') => ({ s: 'solid', w, c, p: 0 });

export function defaultStyles() {
  const list = [
    P('Normal', 'Normal', {}, {}, { base: '' }),
    P('NoSpacing', 'No Spacing', { sa: 0, ls: 1 }, {}),
    ...[[16, 18, 6], [13, 12, 4], [12, 10, 3], [11, 8, 2]].map(([size, sb, sa], i) => P(`Heading${i + 1}`, `heading ${i + 1}`, { kn: 1, kl: 1, sb, sa, ol: i }, { size, b: i === 3 ? 0 : 1, i: i === 3 ? 1 : undefined, color: i === 2 ? '#1f3763' : '#2f5496' }, { next: 'Normal' })),
    P('Title', 'Title', { sa: 4, ls: 1, cs: 1 }, { size: 28, sp: -0.5 }, { next: 'Normal' }),
    P('Subtitle', 'Subtitle', { sa: 12 }, { size: 13, color: '#5a5a5a', sp: 0.75 }, { next: 'Normal' }),
    P('Quote', 'Quote', { sb: 10, sa: 8, il: 28, ir: 28 }, { i: 1, color: '#404040' }, { next: 'Normal' }),
    P('ListParagraph', 'List Paragraph', { il: 36, cs: 1 }, {}),
    P('Code', 'Code', { sa: 0, ls: 1, shd: '#f3f4f6' }, { font: 'Courier New', size: 10 }),
    P('Caption', 'caption', { sa: 10, ls: 1 }, { size: 9, i: 1, color: '#44546a' }, { next: 'Normal' }),
    P('TOCHeading', 'TOC Heading', { kn: 1, kl: 1, sb: 12, sa: 6 }, { size: 16, b: 1, color: '#2f5496' }, { next: 'Normal' }),
    ...[0, 1, 2].map(i => P(`TOC${i + 1}`, `toc ${i + 1}`, { sa: 5, il: i * 11 }, {}, { next: 'Normal', q: false })),
    P('Header', 'header', { sa: 0, ls: 1, tabs: [{ p: 226.8, a: 'c' }, { p: 453.6, a: 'r' }] }, {}, { q: false }),
    P('Footer', 'footer', { sa: 0, ls: 1, tabs: [{ p: 226.8, a: 'c' }, { p: 453.6, a: 'r' }] }, {}, { q: false }),
    P('FootnoteText', 'footnote text', { sa: 0, ls: 1 }, { size: 10 }, { q: false }),
    C('FootnoteReference', 'footnote reference', { va: 'super' }, { q: false }),
    C('Hyperlink', 'Hyperlink', { color: '#0563c1', u: 'single' }, { q: false }),
    C('Strong', 'Strong', { b: 1 }), C('Emphasis', 'Emphasis', { i: 1 }),
    { id: 'TableNormal', type: 'table', name: 'Normal Table', base: '', next: '', q: false, pp: {}, rp: {}, tb: { all: { mar: [0, 5.4, 0, 5.4] } }, xml: '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' },
    { id: 'TableGrid', type: 'table', name: 'Table Grid', base: 'TableNormal', next: '', q: true, pp: { sa: 0, ls: 1 }, rp: {}, tb: { all: { bd: { t: line(), l: line(), b: line(), r: line(), h: line(), v: line() }, pp: { sa: 0, ls: 1 } } }, xml: '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="39"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:tblBorders></w:tblPr></w:style>' },
  ];
  return { normal: 'Normal', defaults: { rp: { font: 'Calibri', size: 11 }, pp: { sa: 8, ls: 1.0792 } }, map: Object.fromEntries(list.map(s => [s.id, s])) };
}

/** Built-in styles a command needs (footnotes, links, captions …) that an opened file may lack. */
export function withStyle(styles, id) {
  if (styles.map[id]) return styles;
  const s = defaultStyles().map[id];
  if (!s) return styles;
  const add = { ...styles.map }, put = x => { if (!x || add[x.id]) return; if (x.base === 'Normal') x = { ...x, base: styles.normal }; if (x.next === 'Normal') x = { ...x, next: styles.normal }; add[x.id] = x; };
  if (s.base === 'TableNormal') put(defaultStyles().map.TableNormal);
  put(s);
  return { ...styles, map: add };
}
/** The id of a built-in style in this document ("heading 1" can have any id in translated files). */
export function findStyle(styles, id) {
  if (styles.map[id]) return id;
  const name = (defaultStyles().map[id]?.name || id).toLowerCase();
  return Object.values(styles.map).find(s => s.name.toLowerCase() === name)?.id || '';
}

// ─── Designs ─────────────────────────────────────────────────────────────────

export const DESIGNS = {
  office: { label: 'Classic blue', head: 'Calibri', body: 'Calibri', c1: '#2f5496', c2: '#1f3763' },
  plain: { label: 'Black and white', head: 'Arial', body: 'Arial', c1: '#000000', c2: '#000000', size: 10.5 },
  book: { label: 'Book', head: 'Georgia', body: 'Georgia', c1: '#222222', c2: '#444444', al: 'justify', size: 11 },
  academic: { label: 'Academic', head: 'Times New Roman', body: 'Times New Roman', c1: '#000000', c2: '#000000', size: 12, ls: 1.5, al: 'justify' },
  modern: { label: 'Modern teal', head: 'Inter', body: 'Inter', c1: '#0f766e', c2: '#115e59', size: 10, ls: 1.3 },
  warm: { label: 'Warm', head: 'Cambria', body: 'Calibri', c1: '#b45309', c2: '#92400e' },
  bold: { label: 'Berry', head: 'Arial', body: 'Calibri', c1: '#9d174d', c2: '#831843' },
};
export function applyDesign(styles, id) {
  const d = DESIGNS[id], map = { ...styles.map };
  const set = (sid, rp, pp = {}) => { const k = findStyle(styles, sid); if (k) map[k] = { ...map[k], rp: { ...map[k].rp, ...rp }, pp: { ...map[k].pp, ...pp }, mod: true }; };
  const { al, ...rest } = map[styles.normal].pp; void al;
  map[styles.normal] = { ...map[styles.normal], pp: rest };
  set(styles.normal, { font: d.body, size: d.size || 11 }, { ls: d.ls || 1.0792, ...(d.al ? { al: d.al } : {}) });
  for (let i = 1; i <= 4; i++) set(`Heading${i}`, { font: d.head, color: i === 3 ? d.c2 : d.c1 }, { al: 'left', ls: 1.08 });
  set('Title', { font: d.head, color: d.c2 }, { al: 'left', ls: 1 });
  set('Subtitle', { font: d.head }, { al: 'left', ls: 1.08 });
  set('TOCHeading', { font: d.head, color: d.c1 }, { al: 'left' });
  return { ...styles, map };
}

// ─── Writing ─────────────────────────────────────────────────────────────────

const STYLE_KEEP = ['aliases', 'autoRedefine', 'hidden', 'uiPriority', 'semiHidden', 'unhideWhenUsed', 'locked', 'personal', 'personalCompose', 'personalReply', 'rsid', 'tblPr', 'trPr', 'tcPr', 'tblStylePr'];
export function styleXml(s, raw, normal) {
  if (s.xml && !s.mod) return s.xml;
  let keep = '';
  if (s.xml) { const n = parseXml(`<x ${NS_ATTR}>${s.xml}</x>`).documentElement; keep = [...n.firstElementChild.children].filter(c => STYLE_KEEP.includes(c.localName)).map(c => [STYLE_KEEP.indexOf(c.localName), xmlOf(c)]); }
  // <w:qFormat> has a fixed place in the schema: after unhideWhenUsed, before locked
  const before = keep ? keep.filter(k => k[0] < 6).map(k => k[1]).join('') : /^(Heading|Title|Subtitle|Quote|Normal)/.test(s.id) ? '<w:uiPriority w:val="9"/>' : '<w:uiPriority w:val="99"/><w:unhideWhenUsed/>';
  const after = keep ? keep.filter(k => k[0] >= 11).map(k => k[1]).join('') : '', middle = keep ? keep.filter(k => k[0] >= 6 && k[0] < 11).map(k => k[1]).join('') : '';
  const ppr = writePPr(s.pp, { raw }), rpr = writeRPr(s.rp, raw);
  return `<w:style w:type="${s.type}"${s.id === normal ? ' w:default="1"' : ''}${s.custom ? ' w:customStyle="1"' : ''} w:styleId="${esc(s.id)}"><w:name w:val="${esc(s.name)}"/>${s.base ? `<w:basedOn w:val="${esc(s.base)}"/>` : ''}${s.next ? `<w:next w:val="${esc(s.next)}"/>` : ''}${s.link ? `<w:link w:val="${esc(s.link)}"/>` : ''}${before}${s.q ? '<w:qFormat/>' : ''}${middle}${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}${after}</w:style>`;
}

/** Display names of the built-in styles in the user's language. */
export function styleLabel(s) {
  const n = s.name.toLowerCase();
  const m = n.match(/^heading (\d)$/);
  if (m) return t('Heading {n}', { n: m[1] });
  const known = { normal: 'Normal text', 'no spacing': 'No spacing', title: 'Title', subtitle: 'Subtitle', quote: 'Quote', 'intense quote': 'Intense quote', 'list paragraph': 'List paragraph', code: 'Code', caption: 'Caption', 'toc heading': 'Contents heading', strong: 'Strong', emphasis: 'Emphasis', header: 'Header', footer: 'Footer', 'footnote text': 'Footnote text' }[n];
  return known ? t(known) : s.name;
}
