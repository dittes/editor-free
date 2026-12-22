// props.js
// Formatting properties. Text formatting (rp) and paragraph formatting (pp) are small plain
// objects in points; this file translates them to and from Word's XML and into CSS.
//
//   rp: font size b i u strike color hl shd va caps sc sp hid cs(char style) l(link) cm(comments) ins del lg x(raw)
//   pp: al il ir fi sb sa ls|lx|lm kn kl pb pba wc cs shd bd tabs num ol rp(paragraph mark) x(raw)

import { kids, kid, val, num, flag, attr, xmlOf, esc, ordered, tw, round, parse } from './ox.js';
import { cssFamily, lineRatio } from './fonts.js';

export const HIGHLIGHTS = { yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000', darkBlue: '#00008b', darkCyan: '#008b8b', darkGreen: '#006400', darkMagenta: '#800080', darkRed: '#8b0000', darkYellow: '#808000', darkGray: '#a9a9a9', lightGray: '#d3d3d3', black: '#000000', white: '#ffffff' };
const HEX = /^[0-9a-f]{6}$/i;

// ─── Theme colours and fonts ─────────────────────────────────────────────────

export function readTheme(xml) {
  const theme = { colors: {}, major: '', minor: '' };
  const scheme = xml && [...xml.getElementsByTagNameNS('*', 'clrScheme')][0];
  for (const c of scheme?.children || []) { const v = c.firstElementChild; theme.colors[c.localName] = (v?.getAttribute('lastClr') || v?.getAttribute('val') || '000000').toLowerCase(); }
  const face = n => [...(xml?.getElementsByTagNameNS('*', n) || [])][0]?.getElementsByTagNameNS('*', 'latin')[0]?.getAttribute('typeface') || '';
  theme.major = face('majorFont'); theme.minor = face('minorFont');
  return theme;
}
const SLOT = { text1: 'dk1', dark1: 'dk1', background1: 'lt1', light1: 'lt1', text2: 'dk2', dark2: 'dk2', background2: 'lt2', light2: 'lt2', hyperlink: 'hlink', followedHyperlink: 'folHlink' };
function mix(hex, tint, shade) {
  const c = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
  const f = tint ? c.map(x => 255 - (255 - x) * parseInt(tint, 16) / 255) : shade ? c.map(x => x * parseInt(shade, 16) / 255) : c;
  return f.map(x => Math.round(x).toString(16).padStart(2, '0')).join('');
}
export function colorOf(n, theme, a = 'val', pre = 'theme') {
  if (!n) return undefined;
  const slot = attr(n, pre === 'theme' ? 'themeColor' : 'themeFill');
  if (slot && theme?.colors) { const base = theme.colors[SLOT[slot] || slot]; if (base) return `#${mix(base, attr(n, pre === 'theme' ? 'themeTint' : 'themeFillTint'), attr(n, pre === 'theme' ? 'themeShade' : 'themeFillShade'))}`; }
  const v = val(n, a);
  return HEX.test(v) ? `#${v.toLowerCase()}` : v === 'auto' ? 'auto' : undefined;
}
const themeFont = (slot, theme) => (/^major/.test(slot) ? theme?.major : theme?.minor);

// ─── Text formatting ─────────────────────────────────────────────────────────

const R_ORDER = 'rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange'.split(' ');
const R_SKIP = new Set(['bCs', 'iCs', 'szCs', 'rPrChange', 'ins', 'del', 'moveFrom', 'moveTo']);

/** Word's <w:rPr> → rp. raw(xml) stores what is not modelled and returns its key. */
export function readRPr(n, theme, raw) {
  const rp = {}, extra = [];
  for (let c = n?.firstElementChild; c; c = c.nextElementSibling) {
    switch (c.localName) {
      case 'rStyle': rp.cs = val(c); break;
      case 'rFonts': {
        const slot = attr(c, 'asciiTheme') || attr(c, 'hAnsiTheme');
        const f = (slot && themeFont(slot, theme)) || attr(c, 'ascii') || attr(c, 'hAnsi');
        if (f) rp.font = f; else if (raw) extra.push(xmlOf(c));
        break;
      }
      case 'b': rp.b = flag(c) ? 1 : 0; break;
      case 'i': rp.i = flag(c) ? 1 : 0; break;
      case 'caps': rp.caps = flag(c) ? 1 : 0; break;
      case 'smallCaps': rp.sc = flag(c) ? 1 : 0; break;
      case 'strike': if (rp.strike !== 2) rp.strike = flag(c) ? 1 : 0; break;
      case 'dstrike': if (flag(c)) rp.strike = 2; break;
      case 'vanish': rp.hid = flag(c) ? 1 : 0; break;
      case 'color': { const v = colorOf(c, theme); if (v) rp.color = v; break; }
      case 'spacing': rp.sp = (num(c) || 0) / 20; break;
      case 'sz': rp.size = (num(c) || 22) / 2; break;
      case 'highlight': rp.hl = val(c) === 'none' ? 'none' : HIGHLIGHTS[val(c)] ? val(c) : undefined; break;
      case 'u': rp.u = val(c) || 'single'; break;
      case 'shd': { const v = colorOf(c, theme, 'fill', 'fill'); if (v && v !== 'auto') rp.shd = v; break; }
      case 'vertAlign': rp.va = { superscript: 'super', subscript: 'sub' }[val(c)] || 'base'; break;
      case 'lang': if (attr(c)) rp.lg = val(c); break;
      default: if (raw && !R_SKIP.has(c.localName)) extra.push(xmlOf(c));
    }
  }
  if (extra.length) rp.x = raw(extra.join(''));
  return rp;
}

/** rp → the children of <w:rPr>, as one string. */
export function writeRPr(rp, raw) {
  const on = (tag, v) => (v === undefined ? '' : v ? `<w:${tag}/>` : `<w:${tag} w:val="0"/>`);
  const f = rp.font && esc(rp.font);
  const p = [
    rp.cs && `<w:rStyle w:val="${esc(rp.cs)}"/>`,
    f && `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/>`,
    on('b', rp.b), on('bCs', rp.b), on('i', rp.i), on('iCs', rp.i), on('caps', rp.caps), on('smallCaps', rp.sc),
    rp.strike === 2 ? '<w:dstrike/>' : on('strike', rp.strike), on('vanish', rp.hid),
    rp.color && `<w:color w:val="${rp.color === 'auto' ? 'auto' : rp.color.slice(1).toUpperCase()}"/>`,
    rp.sp !== undefined && `<w:spacing w:val="${tw(rp.sp)}"/>`,
    rp.size && `<w:sz w:val="${Math.round(rp.size * 2)}"/><w:szCs w:val="${Math.round(rp.size * 2)}"/>`,
    rp.hl && `<w:highlight w:val="${rp.hl}"/>`, rp.u && `<w:u w:val="${esc(rp.u)}"/>`,
    rp.shd && `<w:shd w:val="clear" w:color="auto" w:fill="${rp.shd === 'none' ? 'auto' : rp.shd.slice(1).toUpperCase()}"/>`,
    rp.va && `<w:vertAlign w:val="${{ super: 'superscript', sub: 'subscript', base: 'baseline' }[rp.va]}"/>`,
    rp.lg && `<w:lang w:val="${esc(rp.lg)}"/>`,
  ].filter(Boolean);
  if (rp.x && raw?.(rp.x)) p.push(...splitXml(raw(rp.x)));
  return ordered(p, R_ORDER);
}
/** Cut a string of sibling elements into one string per element. */
export function splitXml(xml) {
  const out = []; let depth = 0, start = 0;
  for (const m of xml.matchAll(/<(\/?)[\w:]+(?:\s[^<>]*?)?(\/?)>/g)) {
    if (!depth && !m[1]) start = m.index;
    if (m[1]) depth--; else if (!m[2]) depth++;
    if (!depth) out.push(xml.slice(start, m.index + m[0].length));
  }
  return out;
}

const U_STYLE = { double: 'double', dotted: 'dotted', dottedHeavy: 'dotted', dash: 'dashed', dashLong: 'dashed', dashedHeavy: 'dashed', dotDash: 'dashed', wave: 'wavy', wavyDouble: 'wavy', wavyHeavy: 'wavy' };
const safeColor = c => (c === 'auto' ? '#000' : /^#[0-9a-f]{6}$/i.test(c) ? c : '#000');

/** rp → CSS. Sizes and fonts go through variables, so super- and subscript can scale them. */
export function cssRun(rp) {
  const s = [];
  if (rp.font) s.push(`font-family:${cssFamily(rp.font)};--fr:${lineRatio(rp.font)}`);
  if (rp.size) s.push(`--z:${+rp.size || 11}pt`);
  if (rp.b !== undefined) s.push(`font-weight:${rp.b ? 700 : 400}`);
  if (rp.i !== undefined) s.push(`font-style:${rp.i ? 'italic' : 'normal'}`);
  if (rp.u !== undefined || rp.strike !== undefined) {
    const u = rp.u && rp.u !== 'none';
    s.push(`text-decoration:${[u && 'underline', rp.strike && 'line-through'].filter(Boolean).join(' ') || 'none'} ${(u && U_STYLE[rp.u]) || (rp.strike === 2 ? 'double' : 'solid')}`);
  }
  if (rp.color) s.push(`color:${safeColor(rp.color)}`);
  if (rp.hl && rp.hl !== 'none') s.push(`background-color:${HIGHLIGHTS[rp.hl] || 'transparent'}`);
  else if (rp.shd && rp.shd !== 'none') s.push(`background-color:${safeColor(rp.shd)}`);
  else if (rp.hl === 'none') s.push('background-color:transparent');
  if (rp.va) s.push({ super: '--vs:.65;top:-.45em', sub: '--vs:.65;top:.15em', base: '--vs:1;top:0' }[rp.va] || '');
  if (rp.caps !== undefined) s.push(`text-transform:${rp.caps ? 'uppercase' : 'none'}`);
  if (rp.sc !== undefined) s.push(`font-variant-caps:${rp.sc ? 'small-caps' : 'normal'}`);
  if (rp.sp !== undefined) s.push(`letter-spacing:${+rp.sp || 0}pt`);
  if (rp.hid) s.push('display:none');
  return s.join(';');
}

// ─── Paragraph formatting ────────────────────────────────────────────────────

const P_ORDER = 'pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange'.split(' ');
const P_SKIP = new Set(['pStyle', 'sectPr', 'pPrChange', 'cnfStyle', 'divId']);
const JC = { left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify', lowKashida: 'justify', mediumKashida: 'justify', highKashida: 'justify', thaiDistribute: 'justify' };

export function readBorder(b, theme) {
  if (!b) return undefined;
  const v = val(b);
  if (/^(nil|none)$/.test(v) || !v) return { s: 'none' };
  return { s: /double|triple/i.test(v) ? 'double' : /dot/i.test(v) && !/dash/i.test(v) ? 'dotted' : /dash/i.test(v) ? 'dashed' : 'solid', w: round(Math.max(num(b, 'sz') || 4, 2) / 8, 3), c: colorOf(b, theme, 'color') || 'auto', p: num(b, 'space') || 0 };
}
const SIDES = { top: 't', left: 'l', start: 'l', bottom: 'b', right: 'r', end: 'r', insideH: 'h', insideV: 'v', between: 'm' };
export function readBorders(n, theme) {
  const out = {};
  for (let c = n?.firstElementChild; c; c = c.nextElementSibling) if (SIDES[c.localName]) out[SIDES[c.localName]] = readBorder(c, theme);
  return Object.keys(out).length ? out : undefined;
}
const B_NAME = { solid: 'single', double: 'double', dotted: 'dotted', dashed: 'dashed', none: 'nil' };
export const writeBorder = (tag, b) => (!b ? '' : b.s === 'none' ? `<w:${tag} w:val="nil"/>` : `<w:${tag} w:val="${B_NAME[b.s] || 'single'}" w:sz="${Math.round((b.w || 0.5) * 8)}" w:space="${b.p || 0}" w:color="${!b.c || b.c === 'auto' ? 'auto' : b.c.slice(1).toUpperCase()}"/>`);

export function readPPr(n, theme, raw) {
  const pp = {}, extra = [];
  for (let c = n?.firstElementChild; c; c = c.nextElementSibling) {
    switch (c.localName) {
      case 'keepNext': pp.kn = flag(c) ? 1 : 0; break;
      case 'keepLines': pp.kl = flag(c) ? 1 : 0; break;
      case 'pageBreakBefore': pp.pb = flag(c) ? 1 : 0; break;
      case 'widowControl': pp.wc = flag(c) ? 1 : 0; break;
      case 'contextualSpacing': pp.cs = flag(c) ? 1 : 0; break;
      case 'numPr': { const id = kid(c, 'numId'); pp.num = { id: id ? val(id) : undefined, lv: num(kid(c, 'ilvl')) || 0 }; break; }
      case 'pBdr': pp.bd = readBorders(c, theme); break;
      case 'shd': { const v = colorOf(c, theme, 'fill', 'fill'); if (v) pp.shd = v === 'auto' ? 'none' : v; break; }
      case 'tabs': pp.tabs = kids(c, 'tab').map(x => ({ p: (num(x, 'pos') || 0) / 20, a: { center: 'c', right: 'r', end: 'r', decimal: 'd', clear: 'x' }[val(x)] || 'l', ...(attr(x, 'leader') && val(x, 'leader') !== 'none' ? { f: val(x, 'leader') } : {}) })); break;
      case 'spacing': {
        const l = num(c, 'line'), rule = val(c, 'lineRule'), g = a => { const v = num(c, a); return v == null ? undefined : v / 20; };
        pp.sb = flag({ getAttributeNS: () => attr(c, 'beforeAutospacing') ?? '0' }) ? 14 : g('before');
        pp.sa = flag({ getAttributeNS: () => attr(c, 'afterAutospacing') ?? '0' }) ? 14 : g('after');
        if (l != null) { if (rule === 'exact') pp.lx = l / 20; else if (rule === 'atLeast') pp.lm = l / 20; else pp.ls = round(l / 240, 4); }
        break;
      }
      case 'ind': {
        const g = (...a) => { for (const x of a) { const v = num(c, x); if (v != null) return v / 20; } return undefined; };
        pp.il = g('left', 'start'); pp.ir = g('right', 'end');
        const h = g('hanging'); pp.fi = h !== undefined && h !== 0 ? -h : g('firstLine') ?? (h === 0 ? 0 : undefined);
        break;
      }
      case 'jc': pp.al = JC[val(c)] || 'left'; break;
      case 'outlineLvl': pp.ol = num(c); break;
      case 'rPr': { const rp = readRPr(c, theme, raw); if (Object.keys(rp).length) pp.rp = rp; break; }
      default: if (raw && !P_SKIP.has(c.localName)) extra.push(xmlOf(c));
    }
  }
  if (extra.length) pp.x = raw(extra.join(''));
  for (const k of Object.keys(pp)) if (pp[k] === undefined) delete pp[k];
  return pp;
}

/** pp → the children of <w:pPr>. */
export function writePPr(pp, { style = '', raw = null, sect = '' } = {}) {
  const on = (tag, v) => (v === undefined ? '' : v ? `<w:${tag}/>` : `<w:${tag} w:val="0"/>`);
  const a = (k, v, f = tw) => (v === undefined ? '' : ` w:${k}="${f(v)}"`);
  const line = pp.lx !== undefined ? ` w:line="${tw(pp.lx)}" w:lineRule="exact"` : pp.lm !== undefined ? ` w:line="${tw(pp.lm)}" w:lineRule="atLeast"` : pp.ls !== undefined ? ` w:line="${Math.round(pp.ls * 240)}" w:lineRule="auto"` : '';
  const sp = `${a('before', pp.sb)}${a('after', pp.sa)}${line}`;
  const ind = `${a('left', pp.il)}${a('right', pp.ir)}${pp.fi === undefined ? '' : pp.fi < 0 ? ` w:hanging="${tw(-pp.fi)}"` : ` w:firstLine="${tw(pp.fi)}"`}`;
  const mark = pp.rp && writeRPr(pp.rp, raw);
  const p = [
    style && `<w:pStyle w:val="${esc(style)}"/>`, on('keepNext', pp.kn), on('keepLines', pp.kl), on('pageBreakBefore', pp.pb), on('widowControl', pp.wc),
    pp.num && `<w:numPr><w:ilvl w:val="${pp.num.lv || 0}"/>${pp.num.id !== undefined ? `<w:numId w:val="${esc(pp.num.id)}"/>` : ''}</w:numPr>`,
    pp.bd && `<w:pBdr>${['top:t', 'left:l', 'bottom:b', 'right:r', 'between:m'].map(x => writeBorder(x.split(':')[0], pp.bd[x.split(':')[1]])).join('')}</w:pBdr>`,
    pp.shd && `<w:shd w:val="clear" w:color="auto" w:fill="${pp.shd === 'none' ? 'auto' : pp.shd.slice(1).toUpperCase()}"/>`,
    pp.tabs?.length && `<w:tabs>${[...pp.tabs].sort((x, y) => x.p - y.p).map(x => `<w:tab w:val="${{ c: 'center', r: 'right', d: 'decimal', x: 'clear', l: 'left' }[x.a]}"${x.f ? ` w:leader="${x.f}"` : ''} w:pos="${tw(x.p)}"/>`).join('')}</w:tabs>`,
    sp && `<w:spacing${sp}/>`, ind && `<w:ind${ind}/>`, on('contextualSpacing', pp.cs),
    pp.al && `<w:jc w:val="${pp.al === 'justify' ? 'both' : pp.al}"/>`, pp.ol !== undefined && `<w:outlineLvl w:val="${pp.ol}"/>`,
    mark && `<w:rPr>${mark}</w:rPr>`, sect,
  ].filter(Boolean);
  if (pp.x && raw?.(pp.x)) p.push(...splitXml(raw(pp.x)));
  return ordered(p, P_ORDER);
}

export const cssBorder = b => (!b || b.s === 'none' ? '0' : `${Math.max(b.w || 0.5, 0.25)}pt ${b.s} ${safeColor(b.c || 'auto')}`);
export const hasBox = pp => !!((pp.shd && pp.shd !== 'none') || (pp.bd && Object.values(pp.bd).some(b => b && b.s !== 'none')));

export function cssPara(pp) {
  const s = [];
  const v = (name, x) => { if (x !== undefined) s.push(`--${name}:${+x || 0}pt`); };
  if (pp.al) s.push(`text-align:${pp.al}`);
  v('il', pp.il); v('ir', pp.ir); v('fi', pp.fi); v('sb', pp.sb); v('sa', pp.sa);
  if (pp.lx !== undefined) s.push(`--lx:${+pp.lx || 1}pt`);
  else if (pp.lm !== undefined) s.push(`--lm:${+pp.lm || 0}pt;--ls:1;--lx:initial`);
  else if (pp.ls !== undefined) s.push(`--ls:${+pp.ls || 1};--lm:0pt;--lx:initial`);
  if (pp.shd) s.push(`background-color:${pp.shd === 'none' ? 'transparent' : safeColor(pp.shd)}`);
  if (pp.bd) for (const [k, side] of [['t', 'top'], ['r', 'right'], ['b', 'bottom'], ['l', 'left']]) if (pp.bd[k]) s.push(`border-${side}:${cssBorder(pp.bd[k])};--p${k}:${+pp.bd[k].p || 0}pt`);
  return s.join(';');
}

// ─── Reading properties from the page ────────────────────────────────────────

export const rpOf = n => parse(n.getAttribute?.('data-r'));
export const ppOf = n => parse(n.getAttribute?.('data-p'));
