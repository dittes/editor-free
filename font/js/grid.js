// grid.js
// The font overview: every glyph in a grid. One canvas draws only the visible cells, so
// fonts with tens of thousands of glyphs scroll smoothly.

import { state, on, emit, prefs } from './store.js';
import { el, showMenu } from './ui.js';
import { t } from './i18n.js';
import { CATEGORIES, STATUS, BLOCKS, hex, parseCodes } from './charsets.js';

export const cssVar = (name, node = document.documentElement) => getComputedStyle(node).getPropertyValue(name).trim();

/** Set up a canvas for the device pixel ratio; returns the context in CSS pixels. */
export function fitCanvas(cv, w, h) {
  const r = Math.min(3, devicePixelRatio || 1);
  if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); cv.style.width = `${w}px`; cv.style.height = `${h}px`; }
  const ctx = cv.getContext('2d');
  ctx.setTransform(r, 0, 0, r, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

export function filterGlyphs(doc, category, query) {
  const q = query.trim();
  let test = [...CATEGORIES, ...STATUS].find(c => c[0] === category)?.[3];
  if (!test && category.startsWith('block:')) { const b = BLOCKS[+category.slice(6)]; test = g => g.unicodes.some(u => u >= b[0] && u <= b[1]); }
  test ||= () => true;
  if (!q) return category === 'all' ? doc.glyphs : doc.glyphs.filter(g => test(g, doc));
  // A search looks through the whole font: characters, code points or glyph names
  const lower = q.toLowerCase(), codes = [...q].length <= 2 || /^(u\+|0x)/i.test(q) || /[\s,]/.test(q) || /^[0-9a-f]{4,6}$/i.test(q) ? new Set(parseCodes(q)) : new Set();
  const hits = doc.glyphs.filter(g => g.unicodes.some(u => codes.has(u)));
  const names = doc.glyphs.filter(g => !hits.includes(g) && g.name.toLowerCase().includes(lower));
  return [...hits, ...names];
}

export class Grid {
  constructor(root, actions) {
    this.actions = actions;
    this.cell = prefs('cell') || 92;
    this.space = el('div.fg-space');
    this.canvas = el('canvas.fg-canvas', { 'aria-hidden': 'true' });
    this.live = el('div.sr-only', { 'aria-live': 'polite' });
    this.empty = el('div.fg-empty', { hidden: true });
    this.root = el('div.fgrid', { tabindex: 0, role: 'listbox', 'aria-label': t('Glyph overview'), 'aria-multiselectable': 'true' }, this.space, this.canvas, this.empty, this.live);
    root.append(this.root);
    this.list = []; this.focus = 0; this.anchor = 0;
    this.root.addEventListener('scroll', () => this.draw());
    this.root.addEventListener('pointerdown', e => this.down(e));
    this.root.addEventListener('pointerup', e => { if (this.tap && Math.hypot(e.clientX - this.tap.x, e.clientY - this.tap.y) < 8 && Date.now() - this.tap.at < 500) this.pick(e, true); this.tap = null; });
    this.root.addEventListener('dblclick', e => { const i = this.at(e); if (i >= 0) this.actions.openGlyph(this.list[i].id); });
    this.root.addEventListener('contextmenu', e => { e.preventDefault(); const i = this.at(e); if (i < 0) return; if (!state.picked.has(this.list[i].id)) this.select(i); showMenu(this.actions.glyphMenu(), e.clientX, e.clientY); });
    this.root.addEventListener('keydown', e => this.key(e));
    new ResizeObserver(() => this.layout()).observe(this.root);
    on('filter', () => { this.refresh(); this.root.scrollTop = 0; });
    on('theme', () => this.draw());
  }

  setDoc(doc) { this.doc = doc; this.focus = this.anchor = 0; this.refresh(); this.root.scrollTop = 0; }
  refresh() {
    if (!this.doc) return;
    this.list = filterGlyphs(this.doc, state.category, state.query);
    this.pos = null;
    this.empty.hidden = this.list.length > 0;
    if (!this.list.length) this.empty.textContent = state.query ? t('Nothing found for “{q}”.', { q: state.query }) : t('Nothing in this group.');
    this.layout();
  }
  setCell(px) { this.cell = Math.max(56, Math.min(200, px)); prefs('cell', this.cell); this.layout(); emit('zoom'); }

  layout() {
    const w = this.root.clientWidth;
    if (!w) return;
    const pad = 12;
    this.cols = Math.max(1, Math.floor((w - pad * 2) / this.cell));
    this.cw = (w - pad * 2) / this.cols; this.ch = this.cw * 1.12 + 6; this.pad = pad;
    this.space.style.height = `${Math.ceil(this.list.length / this.cols) * this.ch + pad * 2}px`;
    this.draw();
  }

  draw() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); }); }
  paint() {
    const { root, doc } = this, w = root.clientWidth, h = root.clientHeight;
    if (!w || !h || !doc) return;
    const ctx = fitCanvas(this.canvas, w, h), top = root.scrollTop;
    const c = { ink: cssVar('--text'), dim: cssVar('--text-3'), line: cssVar('--border-soft'), card: cssVar('--surface'), sel: cssVar('--accent-soft'), acc: cssVar('--accent'), text2: cssVar('--text-2') };
    const m = doc.metrics, first = Math.max(0, Math.floor((top - this.pad) / this.ch)) * this.cols, last = Math.min(this.list.length, (Math.ceil((top + h) / this.ch) + 1) * this.cols);
    const label = this.cw < 76 ? 10 : 11, font = getComputedStyle(document.body).fontFamily;
    for (let i = first; i < last; i++) {
      const g = this.list[i], x = this.pad + (i % this.cols) * this.cw + 3, y = this.pad + Math.floor(i / this.cols) * this.ch - top + 3, W = this.cw - 6, H = this.ch - 6;
      const on_ = state.picked.has(g.id);
      ctx.beginPath(); ctx.roundRect(x, y, W, H, 8);
      ctx.fillStyle = c.card; ctx.fill();
      if (on_) { ctx.fillStyle = c.sel; ctx.fill(); }
      ctx.lineWidth = on_ ? 2 : 1; ctx.strokeStyle = on_ ? c.acc : c.line; ctx.stroke();
      const u = g.unicodes[0];
      ctx.font = `${label}px ${font}`; ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = on_ ? c.acc : c.text2; ctx.textAlign = 'left';
      const name = u !== undefined && u > 0x20 && !(u >= 0x7f && u <= 0xa0) && !/\p{M}|\p{Cf}|\p{Z}|\p{Co}/u.test(String.fromCodePoint(u)) ? String.fromCodePoint(u) : g.name;
      let s = name; while (s.length > 2 && ctx.measureText(s).width > W - 46) s = `${s.slice(0, -2)}…`;
      ctx.fillText(s, x + 8, y + label + 6);
      if (u !== undefined && W > 70) { ctx.textAlign = 'right'; ctx.fillStyle = c.dim; ctx.font = `${label - 2}px ${font}`; ctx.fillText(u.toString(16).toUpperCase().padStart(4, '0'), x + W - 7, y + label + 5); }
      // glyph, on a common baseline
      const boxTop = y + label + 14, boxH = H - label - 20, sc = Math.min(boxH / (m.ascender - m.descender), (W - 14) / Math.max(m.upm * 0.4, g.width)) * 0.96;
      const { path, box } = doc.path(g);
      if (box) {
        ctx.save(); ctx.beginPath(); ctx.rect(x + 1, boxTop - 6, W - 2, boxH + 10); ctx.clip();
        const wide = Math.max(g.width, 1);
        ctx.translate(x + W / 2 - (g.width ? wide / 2 : (box.x0 + box.x1) / 2) * sc, boxTop + m.ascender * sc);
        ctx.scale(sc, -sc); ctx.fillStyle = c.ink; ctx.fill(path); ctx.restore();
      } else if (!g.unicodes.some(v => /\p{Z}|\p{Cf}|\p{Cc}/u.test(String.fromCodePoint(v))) && u !== undefined) {
        ctx.textAlign = 'center'; ctx.fillStyle = c.line; ctx.font = `${Math.round(boxH * 0.62)}px ${font}`; ctx.fillText(/\p{M}/u.test(String.fromCodePoint(u)) ? `◌${String.fromCodePoint(u)}` : String.fromCodePoint(u), x + W / 2, boxTop + boxH * 0.72);
      }
    }
    ctx.textAlign = 'left';
  }

  at(e) {
    const r = this.root.getBoundingClientRect(), x = e.clientX - r.left - this.pad, y = e.clientY - r.top + this.root.scrollTop - this.pad;
    if (x < 0 || y < 0 || x > this.cols * this.cw) return -1;
    const i = Math.floor(y / this.ch) * this.cols + Math.floor(x / this.cw);
    return i < this.list.length ? i : -1;
  }
  down(e) {
    if (e.button !== 0 || e.clientX > this.root.getBoundingClientRect().left + this.root.clientWidth) return;
    if (e.pointerType === 'touch') { this.tap = { x: e.clientX, y: e.clientY, at: Date.now() }; return; }
    this.pick(e);
  }
  pick(e, touch = false) {
    const i = this.at(e);
    if (i < 0) { if (!e.shiftKey) this.actions.pick([]); return; }
    // On phones a second tap on the same glyph opens it.
    if (touch && state.picked.size === 1 && state.picked.has(this.list[i].id)) { this.actions.openGlyph(this.list[i].id); return; }
    this.select(i, e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'one');
  }
  select(i, how = 'one') {
    this.focus = i;
    const g = this.list[i];
    if (!g) return;
    if (how === 'range') { const [a, b] = [Math.min(this.anchor, i), Math.max(this.anchor, i)]; this.actions.pick(this.list.slice(a, b + 1).map(x => x.id)); }
    else if (how === 'toggle') { this.anchor = i; const s = new Set(state.picked); s.has(g.id) ? s.delete(g.id) : s.add(g.id); this.actions.pick([...s]); }
    else { this.anchor = i; this.actions.pick([g.id]); }
    this.live.textContent = `${g.name} ${g.unicodes.map(hex).join(' ')}`;
    this.reveal(i);
  }
  reveal(i) {
    const y = this.pad + Math.floor(i / this.cols) * this.ch, r = this.root;
    if (y < r.scrollTop) r.scrollTop = y - 6; else if (y + this.ch > r.scrollTop + r.clientHeight) r.scrollTop = y + this.ch - r.clientHeight + 6;
  }
  show(id) { const i = this.list.findIndex(g => g.id === id); if (i >= 0) { this.focus = this.anchor = i; this.reveal(i); this.draw(); } }
  key(e) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -this.cols, ArrowDown: this.cols, Home: -1e9, End: 1e9, PageUp: -this.cols * Math.floor(this.root.clientHeight / this.ch), PageDown: this.cols * Math.floor(this.root.clientHeight / this.ch) }[e.key];
    if (step !== undefined && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); this.select(Math.max(0, Math.min(this.list.length - 1, this.focus + step)), e.shiftKey ? 'range' : 'one'); return; }
    if (e.key === 'Enter' && this.list[this.focus]) { e.preventDefault(); this.actions.openGlyph(this.list[this.focus].id); }
  }
}
