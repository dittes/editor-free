// pdf.js
// PDF export. The pages on screen are the source: every word is written at the place where the
// browser put it, with the same font, so the PDF looks exactly like the page. Text stays text,
// links work, headings become bookmarks.

import { pdfLib, fontkit, fontBytes } from './lib.js';
import { fileFor, styleName } from './fonts.js';
import { parse } from './ox.js';
import { PX } from './pager.js';
import { headings, target } from './toc.js';

const K = 0.75; // px → pt
const NOFEAT = { liga: false, clig: false, dlig: false, hlig: false, calt: false, kern: false, rlig: false };
const rgba = c => { const m = c?.match(/rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?/); return m ? [m[1] / 255, m[2] / 255, m[3] / 255, m[4] === undefined ? 1 : +m[4]] : [0, 0, 0, 1]; };

export const exportPdf = (ed, opts) => ed.paged(() => make(ed, opts));
async function make(ed, { progress = null } = {}) {
  const { stage } = ed;
  ed.flush(); ed.leaveHf(); ed.pickImage(null);
  const markup = !!stage.querySelector('[data-tc], [data-cm]');
  stage.classList.add('final');
  try {
    if (markup) { ed.pager.heights.clear(); ed.layout(); }
    return await new Writer(ed, progress).write();
  } finally {
    stage.classList.remove('final');
    if (markup) { ed.pager.heights.clear(); ed.layout(); }
  }
}

class Writer {
  constructor(ed, progress) { this.ed = ed; this.doc = ed.doc; this.pager = ed.pager; this.progress = progress; this.fonts = new Map(); this.images = new Map(); this.styles = new WeakMap(); }

  async write() {
    const [L, fk] = await Promise.all([pdfLib(), fontkit()]);
    this.L = L;
    const pdf = this.pdf = await L.PDFDocument.create();
    pdf.registerFontkit(fk);
    this.pager.o = this.pager.stage.getBoundingClientRect(); this.pager.zoom = this.ed.zoom;
    this.sheets = this.pager.pages.map(p => { const page = pdf.addPage([p.w * K, p.h * K]); return { p, page, ops: [], links: [], keys: new Map() }; });
    if (this.doc.background) for (const s of this.sheets) this.fill(s, 0, 0, s.p.w, s.p.h, rgba(cssRgb(this.doc.background)));
    const flow = this.pager.flow, overs = [...this.pager.over.children];
    await this.loadFonts([flow, ...overs]);
    await this.root(flow, null);
    for (let i = 0; i < overs.length; i++) {
      const s = this.sheets[i];
      for (const r of s.p.rules) this.line(s, r.x, r.y, r.x + r.w, r.y, ...cssLine(r.css));
      for (const n of overs[i].children) if (!n.classList.contains('mask') && !n.classList.contains('rule')) await this.root(n, s);
      if (i % 20 === 19) { this.progress?.(i / overs.length); await new Promise(r => setTimeout(r)); }
    }
    await this.finish();
    return pdf.save();
  }

  // ─── Fonts ─────────────────────────────────────────────────────────────────

  look(n) {
    let s = this.styles.get(n);
    if (!s) {
      const c = getComputedStyle(n), px = parseFloat(c.fontSize), name = (c.fontFamily.match(/^"?([^",]+)/) || [])[1] || 'Calibri', bold = +c.fontWeight >= 600, ital = c.fontStyle === 'italic';
      s = { px, file: `${fileFor(name)}-${styleName(bold, ital)}`, back: `DejaVuSans-${styleName(bold, ital)}`, color: rgba(c.color), bg: rgba(c.backgroundColor), up: c.textTransform === 'uppercase', sc: c.fontVariantCaps === 'small-caps', ls: parseFloat(c.letterSpacing) || 0, deco: c.textDecorationLine, dstyle: c.textDecorationStyle, dcolor: rgba(c.textDecorationColor), css: `${c.fontStyle} ${c.fontWeight} `, fam: c.fontFamily, vis: c.visibility !== 'hidden' };
      this.styles.set(n, s);
    }
    return s;
  }
  async loadFonts(roots) {
    const need = new Set(['DejaVuSans-Regular']);
    for (const r of roots) {
      const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) { const n = w.currentNode; if (n.data && n.parentElement.closest('style') === null) need.add(this.look(n.parentElement).file); }
      for (const p of r.querySelectorAll('p[data-m]')) need.add(this.after(p).file);
    }
    this.features = NOFEAT;
    await Promise.all([...need].map(f => this.font(f)));
    // Characters a font lacks come from DejaVu Sans; its other cuts are loaded when needed
    const extra = new Set();
    for (const r of roots) { const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT); while (w.nextNode()) { const s = this.look(w.currentNode.parentElement), f = this.fonts.get(s.file); if ([...w.currentNode.data].some(c => c > '\u007e' && !f.has(c.codePointAt(0)))) extra.add(s.back); } }
    await Promise.all([...extra].map(f => this.font(f)));
  }
  async font(file) {
    if (this.fonts.has(file)) return;
    const f = await this.pdf.embedFont(await fontBytes(file), { subset: true, features: this.features }), fk = f.embedder.font;
    this.fonts.set(file, { f, fk, upm: fk.unitsPerEm, asc: fk.ascent / fk.unitsPerEm, desc: -fk.descent / fk.unitsPerEm, up: fk.underlinePosition / fk.unitsPerEm, ut: Math.max(fk.underlineThickness / fk.unitsPerEm, 0.04), has: c => fk.hasGlyphForCodePoint(c), w: new Map() });
  }
  after(p) {
    const c = getComputedStyle(p, '::after'), name = (c.fontFamily.match(/^"?([^",]+)/) || [])[1];
    const b = +c.fontWeight >= 600, i = c.fontStyle === 'italic';
    return { file: `${fileFor(name)}-${styleName(b, i)}`, back: `DejaVuSans-${styleName(b, i)}`, px: parseFloat(c.fontSize), left: parseFloat(c.left) || 0, top: parseFloat(c.top) || 0, lh: parseFloat(c.lineHeight) || 0, color: rgba(c.color), css: `${c.fontStyle} ${c.fontWeight} `, fam: c.fontFamily, ls: 0 };
  }

  // ─── Drawing ───────────────────────────────────────────────────────────────

  sheetAt(y) { return this.sheets[this.pager.pageAt(y).i]; }
  X(s, x) { return (x - s.p.x) * K; }
  Y(s, y) { return (s.p.h - (y - s.p.y)) * K; }
  color(s, c, stroke) { if (c[3] < 0.999) this.alpha(s, c[3]); s.ops.push(stroke ? this.L.setStrokingRgbColor(c[0], c[1], c[2]) : this.L.setFillingRgbColor(c[0], c[1], c[2])); }
  alpha(s, a) { const { L } = this, k = `GS${Math.round(a * 100)}`; if (!s.keys.has(k)) s.keys.set(k, s.page.node.newExtGState(k, this.pdf.context.obj({ Type: 'ExtGState', ca: a, CA: a }))); s.ops.push(L.setGraphicsState(s.keys.get(k))); }
  fill(s, x, y, w, h, c) {
    if (!c[3] || w <= 0 || h <= 0) return;
    const { L } = this;
    s.ops.push(L.pushGraphicsState()); this.color(s, c);
    s.ops.push(L.rectangle(this.X(s, x), this.Y(s, y + h), w * K, h * K), L.fill(), L.popGraphicsState());
  }
  line(s, x1, y1, x2, y2, w, style, c) {
    if (!w || style === 'none' || !c[3]) return;
    const { L } = this, hor = Math.abs(y1 - y2) < 0.01, d = (a, b) => { s.ops.push(L.moveTo(this.X(s, x1 + (hor ? 0 : a)), this.Y(s, y1 + (hor ? a : 0))), L.lineTo(this.X(s, x2 + (hor ? 0 : b)), this.Y(s, y2 + (hor ? b : 0))), L.stroke()); };
    s.ops.push(L.pushGraphicsState()); this.color(s, c, true);
    const t = Math.max(w, 0.33);
    if (style === 'double') { s.ops.push(L.setLineWidth(Math.max(t / 3, 0.4) * K)); d(-t / 3, -t / 3); d(t / 3, t / 3); } else {
      s.ops.push(L.setLineWidth(t * K));
      if (style === 'dotted') s.ops.push(L.setLineCap(1), L.setDashPattern([0, t * 2 * K], 0)); else if (style === 'dashed') s.ops.push(L.setDashPattern([t * 3 * K, t * 2 * K], 0));
      d(0, 0);
    }
    s.ops.push(L.popGraphicsState());
  }
  /** Write a string at a baseline. Characters the font lacks are taken from the fallback or drawn as pictures. */
  text(s, str, x, base, look, px = look.px) {
    const { L } = this;
    let part = '', cur = null, at = x;
    const flush = () => {
      if (!part) return;
      let k = s.keys.get(cur); if (!k) { k = s.page.node.newFontDictionary(cur.f.name, cur.f.ref); s.keys.set(cur, k); }
      s.ops.push(L.beginText()); this.color(s, look.color); s.ops.push(L.setFontAndSize(k, px * K));
      s.ops.push(L.setCharacterSpacing((look.ls || 0) * K), L.setTextMatrix(1, 0, 0, 1, this.X(s, at), this.Y(s, base)), L.showText(cur.f.encodeText(part)), L.endText());
      at += this.width(cur, part, px, look.ls); part = '';
    };
    const main = this.fonts.get(look.file), back = this.fonts.get(look.back) || this.fonts.get('DejaVuSans-Regular');
    for (const ch of str) {
      const c = ch.codePointAt(0);
      if (c === 0xad || c === 0x200b || c === 0xfeff) continue;
      const f = main.has(c) ? main : back?.has(c) ? back : null;
      if (!f) { flush(); cur = null; at += this.glyph(s, ch, at, base, look, px); continue; }
      if (f !== cur) { flush(); cur = f; }
      part += ch;
    }
    flush();
    return at;
  }
  width(f, str, px, ls = 0) { let w = 0; for (const ch of str) { let a = f.w.get(ch); if (a === undefined) { a = f.fk.glyphForCodePoint(ch.codePointAt(0)).advanceWidth / f.upm; f.w.set(ch, a); } w += a * px + ls; } return w; }
  /** Emoji and scripts without a bundled font: a small picture. */
  glyph(s, ch, x, base, look, px) {
    const key = `${ch}|${look.css}|${look.color}`, z = 128;
    let g = this.images.get(key);
    if (!g) {
      const c = document.createElement('canvas'), q = c.getContext('2d', { willReadFrequently: false }); q.font = `${look.css}${z}px ${look.fam}`;
      const m = q.measureText(ch), w = Math.max(4, Math.ceil(m.width)); c.width = w + 20; c.height = Math.ceil(z * 1.5);
      q.font = `${look.css}${z}px ${look.fam}`; q.fillStyle = `rgb(${look.color.slice(0, 3).map(v => Math.round(v * 255))})`; q.fillText(ch, 10, z * 1.1);
      g = { w: m.width / z, cw: c.width / z, h: c.height / z, url: c.toDataURL('image/png') };
      this.images.set(key, g);
    }
    this.later ||= []; this.later.push([s, g, x - 10 / z * px, base - 1.1 * px, g.cw * px, g.h * px]);
    return g.w * px;
  }

  // ─── Walking the page ──────────────────────────────────────────────────────

  rect(n) { return this.pager.rect(n); }
  norm(r) { const o = this.pager.o, z = this.pager.zoom; return { left: (r.left - o.left) / z, right: (r.right - o.left) / z, top: (r.top - o.top) / z, bottom: (r.bottom - o.top) / z, width: r.width / z, height: r.height / z }; }
  /** Pieces of a box on the pages it covers: [{ s, y0, y1, first, last }]. */
  pieces(top, bottom, fixed) {
    if (fixed) return [{ s: fixed, y0: top, y1: bottom, first: true, last: true }];
    const out = [];
    for (const s of this.sheets) {
      const { p } = s, head = p.heads[0]?.h || 0;
      if (p.y + p.h <= top || p.y >= bottom) continue;
      const y0 = out.length ? p.top + head : top, more = bottom > p.y + p.h, y1 = more ? p.top + p.used : bottom;
      if (y1 > y0 + 0.2) out.push({ s, y0, y1, first: !out.length, last: !more });
    }
    return out;
  }

  async root(root, fixed) {
    const doc = this.doc, all = (sel, fn) => { if (root.matches(sel)) fn(root); for (const n of root.querySelectorAll(sel)) fn(n); };
    const pics = [...root.querySelectorAll('img.im')].filter(n => n.getClientRects().length);
    for (const im of pics) if (im.classList.contains('wr-behind')) await this.picture(im, fixed);
    all('p.bx', n => this.box(n, fixed));
    all('table.tb', t => this.table(t, fixed));
    all('.obj', n => { const c = getComputedStyle(n); if (parseFloat(c.borderTopWidth) || rgba(c.backgroundColor)[3]) this.box(n, fixed); });
    all('span[data-r]', n => { const l = this.look(n); if (l.bg[3]) for (const r of n.getClientRects()) { const b = this.norm(r); this.fill(fixed || this.sheetAt((b.top + b.bottom) / 2), b.left, b.top, b.width, b.height, l.bg); } });
    all('p[data-m]', p => this.marker(p, fixed));
    all('span[data-lead]', n => this.leader(n, fixed));
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [];
    while (w.nextNode()) if (w.currentNode.data.trim() || w.currentNode.data && this.look(w.currentNode.parentElement).deco !== 'none') nodes.push(w.currentNode);
    let n = 0;
    for (const x of nodes) { this.words(x, fixed); if (++n % 4000 === 0) { this.progress?.(n / nodes.length); await new Promise(r => setTimeout(r)); } }
    for (const im of pics) if (!im.classList.contains('wr-behind')) await this.picture(im, fixed);
    if (root.classList.contains('notes')) { const r = this.rect(root); this.line(fixed, r.left, r.top + 5.5, r.left + 144 * PX, r.top + 5.5, 1, 'solid', [0, 0, 0, 1]); }
    all('.ends-first', p => { const r = this.rect(p), y = r.top - 7 * PX; this.line(fixed || this.sheetAt(y), r.left, y, r.left + 144 * PX, y, 1, 'solid', [0, 0, 0, 1]); });
    all('.colpart', c => { const st = getComputedStyle(c); if (st.columnRuleStyle === 'none') return; const r = this.rect(c), k = +st.columnCount, gap = parseFloat(st.columnGap), cw = (r.width - gap * (k - 1)) / k; for (let i = 1; i < k; i++) { const x = r.left + i * cw + (i - 0.5) * gap; this.line(this.sheetAt(r.top + 1), x, r.top, x, r.bottom, parseFloat(st.columnRuleWidth), 'solid', rgba(st.columnRuleColor)); } });
    void doc;
  }

  box(n, fixed) {
    const c = getComputedStyle(n), r = this.rect(n), bg = rgba(c.backgroundColor), B = side => [parseFloat(c[`border${side}Width`]), c[`border${side}Style`], rgba(c[`border${side}Color`])];
    const t = B('Top'), b = B('Bottom'), l = B('Left'), g = B('Right');
    for (const k of this.pieces(r.top, r.bottom, fixed)) {
      this.fill(k.s, r.left, k.y0, r.width, k.y1 - k.y0, bg);
      if (k.first) this.line(k.s, r.left, k.y0 + t[0] / 2, r.right, k.y0 + t[0] / 2, ...t);
      if (k.last) this.line(k.s, r.left, k.y1 - b[0] / 2, r.right, k.y1 - b[0] / 2, ...b);
      this.line(k.s, r.left + l[0] / 2, k.y0, r.left + l[0] / 2, k.y1, ...l); this.line(k.s, r.right - g[0] / 2, k.y0, r.right - g[0] / 2, k.y1, ...g);
    }
  }
  table(table, fixed) {
    const lines = [];
    for (const tr of table.rows) {
      const gap = tr.dataset.pg ? parseFloat(tr.style.getPropertyValue('--pg')) || 0 : 0;
      for (const td of tr.cells) {
        const c = getComputedStyle(td), r = this.rect(td), top = r.top + gap, B = side => [parseFloat(c[`border${side}Width`]), c[`border${side}Style`], rgba(c[`border${side}Color`])];
        const bg = rgba(c.backgroundColor), t = B('Top'), b = B('Bottom'), l = B('Left'), g = B('Right');
        for (const k of this.pieces(top, r.bottom, fixed)) {
          this.fill(k.s, r.left, k.y0, r.width, k.y1 - k.y0, bg);
          lines.push([k.s, r.left, k.y0, r.left, k.y1, ...l], [k.s, r.right, k.y0, r.right, k.y1, ...g]);
          if (k.first && !gap) lines.push([k.s, r.left, k.y0, r.right, k.y0, ...t]);
          if (k.last) lines.push([k.s, r.left, k.y1, r.right, k.y1, ...b]);
        }
      }
    }
    const seen = new Set();
    for (const x of lines) { if (!x[5]) continue; const k = `${x[0].p.i}|${x.slice(1, 5).map(v => Math.round(v * 4))}`; if (seen.has(k)) continue; seen.add(k); this.line(...x); }
  }

  baseline(top, f, px) { return top + Math.round(f.asc * px); }
  marker(p, fixed) {
    const a = this.after(p), f = this.fonts.get(a.file), r = this.rect(p), c = getComputedStyle(p), A = Math.round(f.asc * a.px), D = Math.round(f.desc * a.px);
    let top = r.top + parseFloat(c.borderTopWidth) + a.top; const x = r.left + parseFloat(c.borderLeftWidth) + a.left;
    // A paragraph whose first line moved to the next page takes its number along
    top += (a.lh - (A + D)) / 2;
    const run = [...p.children].find(n => n.dataset.r !== undefined && !n.dataset.a && n.textContent.trim()), rr = run?.getClientRects()[0], q = rr && this.look(run);
    const base = rr && q.px === a.px && q.file === a.file ? this.baseline(this.norm(rr).top, this.fonts.get(q.file), q.px) : top + A;
    this.text(fixed || this.sheetAt(base), p.dataset.m, x, base, a);
  }
  leader(n, fixed) {
    const r = this.rect(n), l = this.look(n), f = this.fonts.get(l.file), ch = { hyphen: '-', underscore: '_', heavy: '_' }[n.dataset.lead] || '.', ls = ch === '.' ? 0.12 * l.px : 0, step = this.width(f, ch, l.px, ls), k = Math.floor(r.width / step);
    if (k < 1) return;
    // The tab is one em high and stands on the baseline
    const ref = n.previousSibling?.nodeType === 1 && n.previousSibling.textContent ? n.previousSibling : n.nextSibling?.textContent ? n.nextSibling : null, q = ref && this.look(ref), rr = ref && [...ref.getClientRects()].at(ref === n.previousSibling ? -1 : 0);
    const base = rr ? this.baseline(this.norm(rr).top, this.fonts.get(q.file), q.px) : r.bottom;
    this.text(fixed || this.sheetAt(base), ch.repeat(k), r.right - k * step, base, { ...l, ls, color: this.look(n.closest('p')).color });
  }

  words(node, fixed) {
    const el = node.parentElement, l = this.look(el), f = this.fonts.get(l.file);
    if (!l.vis || el.closest('[data-a="tab"]')) return;
    const r = this.range ||= document.createRange(), str = node.data;
    const draw = (s, box) => { const b = this.norm(box), base = this.baseline(b.top, f, l.px); this.text(fixed || this.sheetAt((b.top + b.bottom) / 2), l.up ? s.toUpperCase() : s, b.left, base, l); };
    const single = (from, to) => { // one character at a time
      let i = from;
      for (const ch of str.slice(from, to)) {
        r.setStart(node, i); r.setEnd(node, i + ch.length); i += ch.length;
        const q = r.getClientRects()[0]; if (!q || !q.width) continue;
        const up = ch.toUpperCase();
        if (l.sc && ch !== up) { const b = this.norm(q); this.text(fixed || this.sheetAt((b.top + b.bottom) / 2), up, b.left, this.baseline(b.top, f, l.px), l, l.px * 0.7); } else draw(ch, q);
      }
    };
    for (const m of str.matchAll(/\S+/g)) {
      const a = m.index, z = a + m[0].length;
      r.setStart(node, a); r.setEnd(node, z);
      const q = r.getClientRects();
      if (!q.length) continue;
      if (q.length > 1 || l.sc) single(a, z); else draw(m[0] + (/\s/.test(str[z] || '') ? ' ' : ''), q[0]);
    }
    if (l.deco !== 'none' && l.deco) {
      r.selectNodeContents(node);
      const t = Math.max(f.ut * l.px, 0.75);
      for (const q of r.getClientRects()) {
        const b = this.norm(q), base = this.baseline(b.top, f, l.px), s = fixed || this.sheetAt((b.top + b.bottom) / 2);
        if (/underline/.test(l.deco)) this.under(s, b.left, b.right, base - f.up * l.px, t, l);
        if (/line-through/.test(l.deco)) this.under(s, b.left, b.right, base - 0.29 * l.px, t, { ...l, dstyle: l.dstyle === 'double' ? 'double' : 'solid' });
      }
    }
    const link = el.closest('[data-l]')?.dataset.l;
    if (link) { r.selectNodeContents(node); for (const q of r.getClientRects()) { const b = this.norm(q), s = fixed || this.sheetAt((b.top + b.bottom) / 2); s.links.push([this.X(s, b.left), this.Y(s, b.bottom), this.X(s, b.right), this.Y(s, b.top), link]); } }
  }
  under(s, x1, x2, y, t, l) {
    if (l.dstyle === 'wavy') {
      const { L } = this, a = t * 1.3; s.ops.push(L.pushGraphicsState()); this.color(s, l.dcolor, true); s.ops.push(L.setLineWidth(t * K * 0.8), L.moveTo(this.X(s, x1), this.Y(s, y)));
      for (let x = x1, d = 1; x < x2; x += a * 2, d = -d) s.ops.push(L.appendBezierCurve(this.X(s, x + a * 0.7), this.Y(s, y - a * d), this.X(s, x + a * 1.3), this.Y(s, y - a * d), this.X(s, Math.min(x + a * 2, x2)), this.Y(s, y)));
      s.ops.push(L.stroke(), L.popGraphicsState()); return;
    }
    if (l.dstyle === 'double') { this.line(s, x1, y, x2, y, t, 'solid', l.dcolor); this.line(s, x1, y + t * 2, x2, y + t * 2, t, 'solid', l.dcolor); return; }
    this.line(s, x1, y, x2, y, t, l.dstyle, l.dcolor);
  }

  // ─── Pictures ──────────────────────────────────────────────────────────────

  async picture(im, fixed) {
    const d = parse(im.dataset.i), m = this.doc.media.get(d.m);
    if (!m) return;
    const crop = d.cr && m.crops?.[String(d.cr)], key = d.cr ? `${d.m}|${d.cr}` : d.m;
    let img = this.images.get(key);
    if (!img) {
      const data = crop || m.data, mime = crop ? 'image/png' : m.mime;
      try { img = mime === 'image/jpeg' ? await this.pdf.embedJpg(data) : mime === 'image/png' ? await this.pdf.embedPng(data) : null; } catch { img = null; }
      if (!img) img = await this.pdf.embedPng(await rasterise(im));
      this.images.set(key, img);
    }
    const r = this.rect(im), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2, w = d.w * PX, h = d.h * PX, s = fixed || this.sheetAt(cy), { L } = this;
    const k = s.page.node.newXObject('Im', img.ref), a = -(d.rot || 0) * Math.PI / 180;
    s.ops.push(L.pushGraphicsState(), L.concatTransformationMatrix(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), this.X(s, cx), this.Y(s, cy)), L.concatTransformationMatrix(w * K, 0, 0, h * K, -w * K / 2, -h * K / 2), L.drawObject(k), L.popGraphicsState());
  }

  // ─── Links, bookmarks, details ─────────────────────────────────────────────

  async finish() {
    const { L, pdf, doc, ed } = this, ctx = pdf.context;
    for (const [s, g, x, y, w, h] of this.later || []) { g.ref ||= (await this.pdf.embedPng(Uint8Array.from(atob(g.url.split(',')[1]), c => c.charCodeAt(0)))).ref; const k = s.page.node.newXObject('Im', g.ref); s.ops.push(L.pushGraphicsState(), L.concatTransformationMatrix(w * K, 0, 0, h * K, this.X(s, x), this.Y(s, y + h)), L.drawObject(k), L.popGraphicsState()); }
    const dest = p => { const y = this.rect(p).top, s = this.sheetAt(y + 2); return ctx.obj([s.page.ref, 'XYZ', null, this.Y(s, y - 6), null]); };
    const cache = new Map();
    for (const s of this.sheets) {
      s.page.pushOperators(...s.ops);
      for (const [x1, y1, x2, y2, l] of s.links) {
        const base = { Type: 'Annot', Subtype: 'Link', Rect: [x1, y1, x2, y2], Border: [0, 0, 0], F: 4 };
        if (l.startsWith('#')) { if (!cache.has(l)) { const p = target(ed, l.slice(1)); cache.set(l, p ? dest(p) : null); } if (cache.get(l)) s.page.node.addAnnot(ctx.register(ctx.obj({ ...base, Dest: cache.get(l) }))); } else if (/^(https?|mailto|ftp|tel):/i.test(l)) s.page.node.addAnnot(ctx.register(ctx.obj({ ...base, A: { Type: 'Action', S: 'URI', URI: L.PDFString.of(encodeURI(decodeURI2(l)).replace(/[()\\]/g, c => `%${c.charCodeAt(0).toString(16)}`)) } })));
      }
    }
    const list = headings(ed);
    if (list.length) {
      const root = { ref: ctx.nextRef(), kids: [], level: 0 }, stack = [root];
      for (const h of list) { while (stack.length > 1 && stack.at(-1).level >= h.level) stack.pop(); const n = { ref: ctx.nextRef(), kids: [], level: h.level, h, up: stack.at(-1) }; stack.at(-1).kids.push(n); stack.push(n); }
      const total = n => n.kids.reduce((a, k) => a + 1 + total(k), 0);
      const put = n => { n.kids.forEach((k, i) => { const o = { Title: L.PDFHexString.fromText((k.h.mark ? `${k.h.mark} ` : '') + k.h.text), Parent: n.ref, Dest: dest(k.h.p) }; if (i) o.Prev = n.kids[i - 1].ref; if (i < n.kids.length - 1) o.Next = n.kids[i + 1].ref; if (k.kids.length) { o.First = k.kids[0].ref; o.Last = k.kids.at(-1).ref; o.Count = total(k); } ctx.assign(k.ref, ctx.obj(o)); put(k); }); };
      put(root);
      ctx.assign(root.ref, ctx.obj({ Type: 'Outlines', First: root.kids[0].ref, Last: root.kids.at(-1).ref, Count: total(root) }));
      pdf.catalog.set(L.PDFName.of('Outlines'), root.ref);
    }
    const m = doc.meta, title = m.title || doc.name.replace(/\.\w+$/, '');
    pdf.setTitle(title, { showInWindowTitleBar: true });
    if (m.author) pdf.setAuthor(m.author); if (m.subject) pdf.setSubject(m.subject); if (m.keywords) pdf.setKeywords(m.keywords.split(/[,;]\s*/));
    if (m.language) pdf.setLanguage(m.language);
    pdf.setProducer('Document Studio (editor-free.com)'); pdf.setCreator('Document Studio');
  }
}

async function rasterise(im) {
  const c = document.createElement('canvas'), f = Math.min(1, 3000 / Math.max(im.naturalWidth, 1));
  c.width = Math.max(1, im.naturalWidth * f); c.height = Math.max(1, im.naturalHeight * f); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  return new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer());
}
const decodeURI2 = u => { try { return decodeURI(u); } catch { return u; } };
const cssRgb = hex => `rgb(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
const cssLine = css => { const m = css.match(/^([\d.]+)px (\w+) (.+)$/); return m ? [+m[1], m[2], rgba(m[3])] : [0, 'none', [0, 0, 0, 1]]; };
