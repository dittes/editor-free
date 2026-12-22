// model.js
// How a document looks as HTML, and the way back.
//
// The page is a flat list of blocks: <p data-s=style data-p=formatting>, <table data-t> and
// <div data-toc>. A paragraph holds only text runs <span data-r=formatting>text</span> and atoms:
//   <br>, <img data-i>, <span data-a="tab|fn|fld|raw|z">
// (fn: note reference, fld: field with its last text, raw: Word content kept as it is, z: the same but invisible).
// Everything else on an element (style, class, page break marks) is derived here and never stored.

import { key, parse, esc } from './ox.js';
import { cssRun, cssPara, cssBorder, hasBox, rpOf, ppOf } from './props.js';
import { chain, isHeading } from './styles.js';
import { levelOf } from './lists.js';
import { t } from './i18n.js';

const E = s => esc(s);
const ATOMS = new Set(['tab', 'fn', 'fld', 'raw', 'z']);
export const isRun = n => n?.nodeType === 1 && n.localName === 'span' && !n.dataset.a;
export const isAtom = n => n?.nodeType === 1 && (n.localName === 'img' || n.localName === 'br' && !n.hasAttribute('data-f') || ATOMS.has(n.dataset?.a));
export const isFiller = n => n?.nodeType === 1 && n.localName === 'br' && n.hasAttribute('data-f');
export const lenOf = n => (n.nodeType === 3 ? n.length : isRun(n) ? n.textContent.length : n.dataset?.a === 'z' || isFiller(n) ? 0 : 1);

// ─── Page → stored HTML ──────────────────────────────────────────────────────

const at = (n, ...names) => names.map(a => { const v = n.getAttribute(a); return v ? ` ${a}="${E(v)}"` : ''; }).join('');
export function runHtml(text, rp) { return text ? `<span data-r="${E(key(rp))}">${E(text)}</span>` : ''; }

function inlineHtml(n) {
  if (n.nodeType === 3) return n.data ? `<span data-r="">${E(n.data)}</span>` : '';
  if (n.nodeType !== 1 || isFiller(n)) return '';
  if (n.localName === 'img') return n.dataset.i ? `<img${at(n, 'data-i', 'data-r')}>` : '';
  if (n.localName === 'br') return `<br${at(n, 'data-r')}>`;
  const a = n.dataset.a;
  if (a === 'fld') return `<span data-a="fld"${at(n, 'data-f', 'data-r')}>${E(n.textContent)}</span>`;
  if (a === 'z' && !n.dataset.k) return '';
  if (a) return `<span data-a="${E(a)}"${at(n, 'data-k', 'data-n', 'data-r')}></span>`;
  const text = n.textContent.replace(/\u200b/g, '');
  return text ? `<span data-r="${E(n.getAttribute('data-r') || '')}">${E(text)}</span>` : '';
}
export function paraHtml(p) {
  let s = '';
  for (const c of p.childNodes) s += inlineHtml(c);
  return `<p${at(p, 'data-s', 'data-p', 'data-o')}>${s}</p>`;
}
export function toHtml(n) {
  if (n.localName === 'p') return paraHtml(n);
  if (n.localName === 'table') {
    const cols = [...n.querySelectorAll(':scope > colgroup > col')].map(c => `<col${at(c, 'data-w')}>`).join('');
    const rows = [...n.rows].map(r => `<tr${at(r, 'data-w')}>${[...r.cells].map(c => `<td${at(c, 'data-c')}${c.colSpan > 1 ? ` colspan="${c.colSpan}"` : ''}${c.rowSpan > 1 ? ` rowspan="${c.rowSpan}"` : ''}>${childrenHtml(c)}</td>`).join('')}</tr>`).join('');
    return `<table${at(n, 'data-t', 'data-o')}><colgroup>${cols}</colgroup><tbody>${rows}</tbody></table>`;
  }
  if (n.localName === 'div' && n.dataset.toc) return `<div${at(n, 'data-toc', 'data-o')}>${childrenHtml(n)}</div>`;
  if (n.localName === 'div' && n.dataset.k) return `<div${at(n, 'data-k', 'data-o')}></div>`;
  return '';
}
export const childrenHtml = n => [...n.children].map(toHtml).join('');

// ─── Stored HTML → page ──────────────────────────────────────────────────────

const parser = document.createElement('template');
export function fromHtml(html) { parser.innerHTML = html; const f = document.importNode(parser.content, true); parser.innerHTML = ''; return f; }

/** Give every element below root its look. */
export function hydrate(root, doc) {
  const each = (sel, fn) => { if (root.matches?.(sel)) fn(root); for (const n of root.querySelectorAll(sel)) fn(n); };
  each('p', p => renderPara(p, doc));
  each('table', x => renderTable(x, doc));
  each('div[data-toc]', d => { d.contentEditable = 'false'; d.className = 'toc'; });
  each('div[data-k]', d => { d.contentEditable = 'false'; d.className = 'rawblock'; d.textContent = t('Content kept from Word'); });
  return root;
}

const cssCache = new Map();
export function renderRun(n) {
  const s = n.getAttribute('data-r') || '';
  let c = cssCache.get(s);
  if (!c) {
    const rp = parse(s);
    c = { css: cssRun(rp), cs: rp.cs || '', cm: rp.cm || '', l: rp.l || '', mark: rp.ins ? 'ins' : rp.del ? 'del' : '', tip: rp.ins || rp.del, lang: rp.lg || '' };
    if (cssCache.size > 5000) cssCache.clear();
    cssCache.set(s, c);
  }
  if (n.localName === 'span' && !n.dataset.a && !n.hasAttribute('data-r')) n.setAttribute('data-r', '');
  const set = (a, v) => { if (v) { if (n.getAttribute(a) !== v) n.setAttribute(a, v); } else if (n.hasAttribute(a)) n.removeAttribute(a); };
  if (n.localName !== 'img') set('style', c.css);
  set('data-cs', c.cs); set('data-cm', c.cm); set('data-l', c.l); set('data-tc', c.mark); set('lang', c.lang);
  set('title', c.mark ? `${t(c.mark === 'ins' ? 'Added by {name}' : 'Deleted by {name}', { name: c.tip.a || '?' })}` : '');
}

export function renderAtom(n, doc) {
  const a = n.dataset.a;
  if (n.localName === 'img') { renderImage(n, doc); return; }
  if (!a) return;
  n.contentEditable = 'false';
  renderRun(n);
  if (a === 'raw') {
    const r = doc.raw.get(n.dataset.k);
    n.className = `obj obj-${r?.kind || 'other'}${r?.pos ? ` wr-${r.pos.wr}` : ''}`;
    n.textContent = '';
    if (r?.w) { n.style.width = `${r.w}pt`; n.style.height = `${r.h}pt`; }
    if (r?.pos?.wr === 'left') n.style.cssText += ';float:left;margin-right:9pt'; else if (r?.pos?.wr === 'right') n.style.cssText += ';float:right;margin-left:9pt'; else if (r?.pos && r.pos.wr !== 'top') n.style.position = 'absolute';
    if (r?.html) { const box = document.createElement('span'); box.className = 'obj-text'; box.textContent = r.html; n.append(box); } else n.append(document.createTextNode(t({ chart: 'Chart', smartart: 'SmartArt', formula: 'Formula', shape: 'Shape', textbox: 'Text box', picture: 'Picture', object: 'Embedded object' }[r?.kind] || 'Content kept from Word')));
    if (r?.fill) n.style.backgroundColor = r.fill;
    n.title = t('Kept from the original file. It is saved unchanged.');
  }
  if (a === 'fn') n.classList.toggle('en', doc.notes[n.dataset.n]?.type === 'endnote');
}

/** Placement of a picture or kept shape. */
export const placeOf = (n, doc) => (n.localName === 'img' ? parse(n.dataset.i) : { ...doc.raw.get(n.dataset.k)?.pos, w: doc.raw.get(n.dataset.k)?.w, h: doc.raw.get(n.dataset.k)?.h });

export function renderPara(p, doc) {
  const s = p.dataset.s || doc.styles.normal, pp = ppOf(p);
  if (!p.dataset.s) p.dataset.s = s;
  const L = levelOf(doc.lists, pp.num);
  let css = '';
  if (L) css += cssPara(L.pp);
  const own = cssPara(pp);
  if (own) css += `;${own}`;
  if (pp.num && String(pp.num.id) === '0') css += ';--ti:var(--fi)';
  css += markCss(p, pp);
  if (css) p.style.cssText = css; else p.removeAttribute('style');
  p.classList.toggle('bx', hasBox(pp) || doc.boxStyles.has(s));
  if (!p.classList.length) p.removeAttribute('class');
  const h = pp.ol !== undefined ? (pp.ol < 9 ? pp.ol + 1 : 0) : doc.headings.get(s) || 0;
  if (h) { p.setAttribute('role', 'heading'); p.setAttribute('aria-level', h); } else if (p.hasAttribute('role')) { p.removeAttribute('role'); p.removeAttribute('aria-level'); }
  for (const c of [...p.childNodes]) { if (isRun(c)) renderRun(c); else if (c.nodeType === 1) renderAtom(c, doc); }
  fill(p);
}
/** Empty paragraphs take the look of their paragraph mark; paragraphs set in one smaller size get matching lines. */
function markCss(p, pp) {
  let font = '', max = 0, text = false;
  for (const c of p.childNodes) {
    if (!lenOf(c)) continue;
    text = true;
    if (c.localName === 'img') continue;
    const rp = rpOf(c);
    if (!rp.size) return '';
    if (rp.size > max) { max = rp.size; font = rp.font || ''; }
  }
  if (text) return max ? `;${cssRun(font ? { size: max, font } : { size: max })}` : '';
  if (!pp.rp) return '';
  const { u, strike, hl, shd, hid, va, cs, x, ins, del, ...r } = pp.rp; void [u, strike, hl, shd, hid, va, cs, x, ins, del];
  const css = cssRun(r);
  return css ? `;${css}` : '';
}
/** An empty paragraph, or one ending in a line break, needs one more <br> to be visible. */
export function fill(p) {
  let last = p.lastChild;
  while (last && (last.dataset?.a === 'z' || last.nodeType === 3 && !last.length)) last = last.previousSibling;
  const needs = !last || last.localName === 'br' && !isFiller(last);
  const f = [...p.children].filter(isFiller);
  if (needs || isFiller(last)) {
    const only = ![...p.childNodes].some(c => lenOf(c)) || (() => { let q = isFiller(last) ? last.previousSibling : last; while (q && q.dataset?.a === 'z') q = q.previousSibling; return q?.localName === 'br'; })();
    if (!only) { f.forEach(n => n.remove()); return; }
    if (!f.length) { const b = document.createElement('br'); b.setAttribute('data-f', ''); p.append(b); } else f.slice(0, -1).forEach(n => n.remove());
  } else f.forEach(n => n.remove());
}

export function renderImage(img, doc) {
  const d = parse(img.dataset.i);
  img.className = `im wr-${d.wr || 'inline'}`;
  img.alt = d.alt || '';
  img.draggable = false;
  const src = doc.imageUrl(d);
  if (img.getAttribute('src') !== src) img.src = src;
  const s = [`width:${+d.w || 10}pt`, `height:${+d.h || 10}pt`];
  const m = d.di || [0, 9, 0, 9];
  if (d.wr === 'left') s.push(`margin:${m[0]}pt ${m[1]}pt ${m[2]}pt ${d.x > 0 ? d.x : 0}pt`);
  if (d.wr === 'right') s.push(`margin:${m[0]}pt 0 ${m[2]}pt ${m[3]}pt`);
  if (d.wr === 'top') s.push(`margin-left:${d.al === 'center' ? 'auto' : d.al === 'right' ? 'auto' : `${d.x || 0}pt`};margin-right:${d.al === 'center' ? 'auto' : '0'}`);
  if (d.wr === 'front' || d.wr === 'behind') s.push(`left:${d.x || 0}pt`, `top:${d.y || 0}pt`);
  if (d.rot) s.push(`transform:rotate(${+d.rot}deg)`);
  img.style.cssText = s.join(';');
}

// ─── Tables ──────────────────────────────────────────────────────────────────

const LOOK = { firstRow: 0x20, lastRow: 0x40, firstCol: 0x80, lastCol: 0x100, noH: 0x200, noV: 0x400 };
function tableParts(doc, id) {
  const parts = {};
  for (const s of chain(doc.styles, id)) for (const [k, v] of Object.entries(s.tb || {})) {
    const o = (parts[k] ||= {});
    for (const f of ['bd', 'cb', 'rp', 'pp']) if (v[f]) o[f] = { ...o[f], ...v[f] };
    if (v.shd) o.shd = v.shd;
    if (v.mar) o.mar = v.mar.map((x, i) => x ?? o.mar?.[i] ?? null);
  }
  return parts;
}
/** Cells with their grid position: [{ td, r, c, rs, cs }] and the number of columns. */
export function grid(table) {
  const cells = [], taken = [];
  let cols = 0;
  [...table.rows].forEach((tr, r) => {
    let c = 0;
    for (const td of tr.cells) {
      while (taken[r]?.[c]) c++;
      const rs = td.rowSpan || 1, cs = td.colSpan || 1;
      cells.push({ td, r, c, rs, cs });
      for (let i = r; i < r + rs; i++) for (let j = c; j < c + cs; j++) (taken[i] ||= [])[j] = td;
      c += cs;
    }
    cols = Math.max(cols, taken[r]?.length || 0);
  });
  return { cells, cols, map: taken };
}

export function renderTable(table, doc) {
  const d = parse(table.dataset.t), parts = tableParts(doc, d.sty || ''), all = parts.all || {};
  const look = d.look === undefined ? 0x4a0 : d.look, { cells, cols } = grid(table), rows = table.rows.length;
  const colEls = [...table.querySelectorAll(':scope > colgroup > col')], widths = colEls.map(c => +c.dataset.w || 40), sum = widths.reduce((a, b) => a + b, 0) || 1;
  const pct = d.w?.t === 'pct';
  colEls.forEach((c, i) => { c.style.width = pct ? `${widths[i] / sum * 100}%` : `${widths[i]}pt`; });
  const mar = [0, 1, 2, 3].map(i => d.mar?.[i] ?? all.mar?.[i] ?? [0, 5.4, 0, 5.4][i]);
  const st = [pct ? `width:${Math.min(d.w.v, 100)}%` : `width:${sum}pt`];
  if (d.al === 'center') st.push('margin-left:auto;margin-right:auto'); else if (d.al === 'right') st.push('margin-left:auto'); else st.push(`margin-left:${(d.ind || 0) - (doc.compat < 15 && !d.ind ? mar[3] : 0)}pt`);
  table.style.cssText = st.join(';');
  table.className = 'tb';
  const bd = { ...all.bd, ...d.bd };
  for (const { td, r, c, rs, cs } of cells) {
    const cd = parse(td.dataset.c), on = [];
    const lastR = r + rs >= rows, lastC = c + cs >= cols;
    if (!(look & LOOK.noV)) on.push((c - (look & LOOK.firstCol ? 1 : 0)) % 2 === 0 ? 'band1Vert' : 'band2Vert');
    if (!(look & LOOK.noH)) on.push((r - (look & LOOK.firstRow ? 1 : 0)) % 2 === 0 ? 'band1Horz' : 'band2Horz');
    if (look & LOOK.lastCol && lastC) on.push('lastCol');
    if (look & LOOK.firstCol && c === 0) on.push('firstCol');
    if (look & LOOK.lastRow && lastR && r) on.push('lastRow');
    if (look & LOOK.firstRow && r === 0) on.push('firstRow');
    const b = { t: r === 0 ? bd.t : bd.h, b: lastR ? bd.b : bd.h, l: c === 0 ? bd.l : bd.v, r: lastC ? bd.r : bd.v };
    let shd = all.shd, rp = { ...all.rp }, pp = { ...all.pp };
    for (const k of on) {
      const p = parts[k];
      if (!p) continue;
      if (p.shd) shd = p.shd;
      rp = { ...rp, ...p.rp }; pp = { ...pp, ...p.pp };
      const e = { ...p.bd, ...p.cb };
      const row = /Row|Horz/.test(k), top = !row ? r === 0 : true, bot = !row ? lastR : true, left = row ? c === 0 : true, right = row ? lastC : true;
      if (e.t && top) b.t = e.t; if (e.b && bot) b.b = e.b; if (e.l && left) b.l = e.l; if (e.r && right) b.r = e.r;
      if (e.v && row) { if (!left) b.l = e.v; if (!right) b.r = e.v; }
      if (e.h && !row) { if (!top) b.t = e.h; if (!bot) b.b = e.h; }
    }
    for (const k of ['t', 'r', 'b', 'l']) if (cd.bd?.[k]) b[k] = cd.bd[k];
    if (cd.shd) shd = cd.shd;
    const m = [0, 1, 2, 3].map(i => cd.mar?.[i] ?? mar[i]);
    const s = [`--ct:${m[0]}pt`, `padding:var(--ct) ${m[1]}pt ${m[2]}pt ${m[3]}pt`, `border-top:${cssBorder(b.t)}`, `border-right:${cssBorder(b.r)}`, `border-bottom:${cssBorder(b.b)}`, `border-left:${cssBorder(b.l)}`];
    if (shd && shd !== 'none') s.push(`background-color:${shd === 'auto' ? 'transparent' : /^#[0-9a-f]{6}$/i.test(shd) ? shd : 'transparent'}`);
    s.push(`vertical-align:${{ center: 'middle', bottom: 'bottom' }[cd.va] || 'top'}`);
    delete rp.x; delete pp.x;
    const more = [cssRun(rp), cssPara(pp)].filter(Boolean).join(';');
    if (more) s.push(more);
    td.style.cssText = s.join(';');
    if (!td.querySelector('p')) td.append(newPara(doc));
  }
  for (const tr of table.rows) {
    const w = parse(tr.dataset.w);
    tr.style.height = w.h ? `${w.h}pt` : '';
    if (!tr.getAttribute('style')) tr.removeAttribute('style');
    tr.classList.toggle('hd-row', !!w.head);
    if (!tr.classList.length) tr.removeAttribute('class');
  }
}

export function newPara(doc, style = '', pp = {}) {
  const p = document.createElement('p');
  p.dataset.s = style || doc.styles.normal;
  if (key(pp)) p.dataset.p = key(pp);
  renderPara(p, doc);
  return p;
}
export function newRun(text, rp) {
  const s = document.createElement('span');
  s.setAttribute('data-r', key(rp));
  s.textContent = text;
  renderRun(s);
  return s;
}
export function newAtom(kind, attrs, rp, doc) {
  const n = document.createElement(kind === 'img' ? 'img' : kind === 'br' ? 'br' : 'span');
  if (kind !== 'img' && kind !== 'br') n.dataset.a = kind;
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
  if (key(rp)) n.setAttribute('data-r', key(rp));
  if (kind === 'fld') n.textContent = attrs.text || ''; n.removeAttribute('text');
  renderAtom(n, doc);
  return n;
}

// ─── Paragraph clean-up ──────────────────────────────────────────────────────

/** Bring whatever the browser left behind back to runs and atoms; join equal neighbours. */
export function tidy(p, doc) {
  let changed = false;
  const flat = (n, r) => {
    for (const c of [...n.childNodes]) {
      if (c.nodeType === 3) { if (c.length) { const s = newRun(c.data, parse(r)); n === p ? c.replaceWith(s) : p.insertBefore(s, n.parentNode === p ? n : top(n)); } else c.remove(); } else if (c.nodeType !== 1) c.remove();
      else if (isAtom(c) || isFiller(c)) { if (n !== p) p.insertBefore(c, top(n)); } else flat(c, c.getAttribute('data-r') ?? r);
    }
  };
  const top = n => { while (n.parentNode !== p) n = n.parentNode; return n; };
  for (const c of [...p.childNodes]) {
    if (c.nodeType === 3) {
      if (!c.length) { c.remove(); continue; }
      const near = isRun(c.previousSibling) ? c.previousSibling : isRun(c.nextSibling) ? c.nextSibling : null;
      const rp = near ? rpOf(near) : { ...ppOf(p).rp };
      delete rp.x;
      for (const k of ['l', 'cm', 'ins', 'del', 'cs']) if (k !== 'cs' || rp.cs === 'Hyperlink') delete rp[k];
      c.replaceWith(newRun(c.data, rp)); changed = true;
    } else if (c.nodeType !== 1) c.remove();
    else if (c.localName === 'br' && !isFiller(c) && !c.nextSibling) c.setAttribute('data-f', ''); // added by the browser: a real break is never last
    else if (isRun(c)) {
      if (!c.textContent) { c.remove(); changed = true; continue; }
      if (c.firstElementChild || !c.hasAttribute('data-r')) { flat(c, c.getAttribute('data-r') || ''); c.remove(); changed = true; }
    } else if (!isAtom(c) && !isFiller(c)) { flat(c, c.getAttribute('data-r') || ''); c.remove(); changed = true; }
  }
  for (let c = p.firstChild; c;) {
    const n = c.nextSibling;
    if (isRun(c) && isRun(n) && (c.getAttribute('data-r') || '') === (n.getAttribute('data-r') || '')) { while (n.firstChild) c.append(n.firstChild); n.remove(); c.normalize(); changed = true; continue; }
    c = n;
  }
  fill(p);
  return changed;
}

// ─── Positions: a paragraph and an offset (text characters and atoms count) ──

export const textLen = p => { let n = 0; for (const c of p.childNodes) n += lenOf(c); return n; };
export const paraOf = n => (n?.nodeType === 1 ? n : n?.parentElement)?.closest?.('p') || null;
export function posOf(node, off) {
  const p = paraOf(node);
  if (!p) return null;
  if (node === p) { let o = 0; for (let i = 0; i < off && i < p.childNodes.length; i++) o += lenOf(p.childNodes[i]); return { p, o }; }
  let top = node, inner = node.nodeType === 3 ? off : 0;
  if (node.nodeType === 1) for (let i = 0; i < off && i < node.childNodes.length; i++) inner += node.childNodes[i].textContent.length;
  while (top.parentNode !== p) { for (let s = top.previousSibling; s; s = s.previousSibling) inner += s.textContent.length; top = top.parentNode; }
  if (isAtom(top)) inner = inner ? 1 : 0;
  let o = Math.min(inner, lenOf(top));
  for (let s = top.previousSibling; s; s = s.previousSibling) o += lenOf(s);
  return { p, o };
}
/** DOM point for a position. bias -1 prefers the end of the run before, 1 the start of the next. */
export function pointOf({ p, o }, bias = -1) {
  let left = o, last = null;
  for (let i = 0; i < p.childNodes.length; i++) {
    const c = p.childNodes[i], l = lenOf(c);
    if (isRun(c) || c.nodeType === 3) {
      const tx = c.nodeType === 3 ? c : c.firstChild;
      if (left < l || left === l && (bias < 0 || !nextText(c))) { if (tx) return c.childNodes.length > 1 ? deep(c, left) : [tx, left]; }
    } else if (left === 0 && l) return isRun(last) && bias < 0 && last.firstChild ? [last.lastChild, last.lastChild.length] : [p, i];
    left -= l;
    if (l) last = c;
  }
  if (isRun(last) && last.lastChild) return [last.lastChild, last.lastChild.length];
  const f = [...p.childNodes].findIndex(isFiller);
  return [p, f < 0 ? p.childNodes.length : f];
}
const nextText = c => { for (let n = c.nextSibling; n; n = n.nextSibling) if (lenOf(n)) return isRun(n) ? n : null; return null; };
function deep(c, off) { for (const x of c.childNodes) { if (off <= x.length) return [x, off]; off -= x.length; } return [c.lastChild, c.lastChild.length]; }

/** Make offset o fall between two children; returns the child after it (or null). */
export function splitAt(p, o) {
  let left = o;
  for (let c = p.firstChild; c; c = c.nextSibling) {
    const l = lenOf(c);
    if (left <= 0 && (l || isFiller(c))) return c;
    if (left < l) {
      if (c.nodeType === 3) return c.splitText(left);
      const text = c.textContent, b = c.cloneNode(false);
      c.textContent = text.slice(0, left); b.textContent = text.slice(left);
      c.after(b);
      return b;
    }
    left -= l;
  }
  return null;
}
/** Children between two offsets. */
export function childrenIn(p, a, b) {
  splitAt(p, b);
  const start = splitAt(p, a), stop = splitAt(p, b), out = [];
  for (let c = start; c && c !== stop; c = c.nextSibling) out.push(c);
  return out;
}
export const paraText = p => { let s = ''; for (const c of p.childNodes) s += isRun(c) || c.nodeType === 3 ? c.textContent : isFiller(c) || c.dataset?.a === 'z' ? '' : c.localName === 'br' ? '\n' : c.dataset?.a === 'tab' ? '\t' : '\ufffc'; return s; };
void isHeading;
