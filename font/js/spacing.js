// spacing.js
// Spacing and kerning on a line of text: click between two letters, then drag or use the
// arrow keys. Side bearings are changed in the properties panel.

import { options, setOption, on, emit } from './store.js';
import { el, showMenu } from './ui.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { fitCanvas, cssVar } from './grid.js';
import { drawLine } from './line.js';
import { recipe } from './ops.js';
import { KERN_PAIRS } from './samples.js';

/** The glyph itself plus accented letters built on it, so É kerns like E. */
export function family(doc, id) {
  const u = doc.byId(id)?.unicodes[0];
  if (u === undefined) return [id];
  return [id, ...doc.glyphs.filter(g => g.id !== id && g.unicodes.length && recipe(g.unicodes[0])?.base === u).map(g => g.id)];
}
export function setPairKerning(doc, l, r, v, accents = true) {
  const L = accents ? family(doc, l) : [l], R = accents ? family(doc, r) : [r];
  doc.change('Kerning', d => { for (const a of L) for (const b of R) d.setKern(a, b, v); }, { merge: true });
}

export class Spacing {
  constructor(root, actions) {
    this.actions = actions; this.size = 150; this.at = 1; this.scroll = 0;
    this.input = el('input.input', { type: 'text', value: options.text, spellcheck: 'false', 'aria-label': t('Text for spacing') });
    this.input.addEventListener('input', () => setOption('text', this.input.value));
    const pairs = el('button.btn.sm', { type: 'button', 'data-menu-trigger': '' }, t('Critical pairs'), el('span', { html: icon('chevronDown', 12) }));
    pairs.addEventListener('click', () => { const r = pairs.getBoundingClientRect(); const words = KERN_PAIRS.split(' '); showMenu([0, 1, 2, 3].map(i => words.slice(i * 9, i * 9 + 9).join(' ')).filter(Boolean).map(s => ({ label: s, raw: true, action: () => setOption('text', s) })), r.left, r.bottom + 4); });
    this.canvas = el('canvas');
    this.view = el('div.sp-view', { tabindex: 0, role: 'application', 'aria-label': t('Spacing and kerning') }, this.canvas);
    this.root = el('div.sp', el('div.sp-bar', this.input, pairs), this.view, el('div.sp-help', t('Click between two letters, then drag or press ← → to kern. Shift moves in bigger steps.')));
    root.append(this.root);
    on('options', k => { if (k !== 'text') return; if (this.input.value !== options.text) this.input.value = options.text; this.at = Math.max(1, Math.min(this.at, [...options.text].length - 1)); this.draw(); emit('pair'); });
    on('theme', () => this.draw());
    new ResizeObserver(() => this.draw()).observe(this.view);
    this.view.addEventListener('pointerdown', e => this.down(e));
    this.view.addEventListener('pointermove', e => this.move(e));
    this.view.addEventListener('pointerup', () => this.up());
    this.view.addEventListener('pointercancel', () => this.up());
    this.view.addEventListener('dblclick', e => { const it = this.glyphAt(e.offsetX); if (it?.g) this.actions.openGlyph(it.g.id); });
    this.view.addEventListener('wheel', e => { e.preventDefault(); if (e.ctrlKey || e.metaKey) this.zoom(this.size * Math.exp(-e.deltaY * 0.004)); else { this.scroll += e.deltaX || e.deltaY; this.draw(); } }, { passive: false });
    this.view.addEventListener('keydown', e => {
      const p = this.pair(); if (!p) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); if (e.altKey || e.ctrlKey || e.metaKey) return this.go(e.key === 'ArrowLeft' ? -1 : 1); const d = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 20 : 5); this.set(p.value + d); }
      else if (e.key === 'Tab' && !e.shiftKey && this.at < this.items().length - 1) { e.preventDefault(); this.go(1); }
      else if (e.key === 'Tab' && e.shiftKey && this.at > 1) { e.preventDefault(); this.go(-1); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.set(0); }
    });
  }
  setDoc(doc) { this.doc = doc; this.at = 1; this.scroll = 0; this.draw(); }
  items() { return this.doc ? this.doc.layout(options.text).items : []; }
  go(d) { this.at = Math.max(1, Math.min(this.items().length - 1, this.at + d)); this.draw(); emit('pair'); }
  zoom(px) { this.size = Math.max(24, Math.min(600, px)); this.draw(); emit('zoom'); }
  /** The selected pair: { l, r, value } */
  pair() { const it = this.items(), a = it[this.at - 1], b = it[this.at]; return a?.g && b?.g ? { l: a.g, r: b.g, value: this.doc.kerning(a.g.id, b.g.id) } : null; }
  set(v) { const p = this.pair(); if (p) setPairKerning(this.doc, p.l.id, p.r.id, Math.max(-2000, Math.min(2000, v)), options.kernAccents !== false); }
  show(l, r) {
    const a = this.doc.byId(l)?.unicodes[0], b = this.doc.byId(r)?.unicodes[0];
    if (a === undefined || b === undefined) return;
    const s = String.fromCodePoint(a, b);
    if (!options.text.includes(s)) setOption('text', `n${s}n`);
    this.at = [...options.text.slice(0, options.text.indexOf(s))].length + 1;
    this.draw(); emit('pair');
  }

  draw() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); }); }
  paint() {
    const w = this.view.clientWidth, h = this.view.clientHeight, { doc } = this;
    if (!w || !h || !doc) return;
    const ctx = fitCanvas(this.canvas, w, h), m = doc.metrics, line = doc.layout(options.text), s = this.s = this.size / m.upm;
    const total = line.width * s;
    this.scroll = Math.max(0, Math.min(this.scroll, Math.max(0, total - w + 80)));
    const x0 = this.x0 = total + 80 > w ? 40 - this.scroll : (w - total) / 2, base = this.base = Math.round(h / 2 + (m.capHeight / 2) * s) + 0.5;
    const C = { line: cssVar('--ed-line'), acc: cssVar('--accent'), soft: cssVar('--accent-soft'), dim: cssVar('--text-3'), bg: cssVar('--surface') };
    const font = getComputedStyle(document.body).fontFamily;
    ctx.strokeStyle = C.line; ctx.lineWidth = 1;
    for (const y of [0, m.xHeight, m.capHeight]) { ctx.beginPath(); ctx.moveTo(0, base - Math.round(y * s)); ctx.lineTo(w, base - Math.round(y * s)); ctx.stroke(); }
    const top = base - m.ascender * s, bottom = base - m.descender * s;
    line.items.forEach((it, i) => {
      if (!it.g) return;
      const x = Math.round(x0 + it.x * s) + 0.5;
      ctx.strokeStyle = C.line; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom + 6); ctx.stroke();
      if (it.kern) { ctx.fillStyle = it.kern < 0 ? '#e0a100' : '#3b82f6'; ctx.globalAlpha = 0.18; ctx.fillRect(Math.min(x, x - it.kern * s), top, Math.abs(it.kern * s), bottom - top); ctx.globalAlpha = 1; }
      if (this.size > 60) { ctx.font = `10px ${font}`; ctx.textAlign = 'center'; ctx.fillStyle = i === this.at ? C.acc : C.dim; if (it.kern || i === this.at) ctx.fillText(String(it.kern), x, bottom + 20); ctx.fillStyle = C.dim; ctx.fillText(String(it.g.width), x + it.g.width * s / 2, top - 8); }
    });
    const a = line.items[this.at];
    if (a?.g && line.items[this.at - 1]?.g) { const x = Math.round(x0 + a.x * s) + 0.5; ctx.fillStyle = C.soft; ctx.fillRect(x - 9, top, 18, bottom - top); ctx.strokeStyle = C.acc; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom + 6); ctx.stroke(); }
    drawLine(ctx, doc, line.items, x0, base, this.size, cssVar('--text'));
    ctx.textAlign = 'left';
  }
  glyphAt(px) { return this.items().find(i => { const x = this.x0 + i.x * this.s; return px >= x && px < x + (i.g?.width || 0) * this.s; }); }
  down(e) {
    if (e.button !== 0) return;
    this.view.focus({ preventScroll: true });
    const items = this.items();
    let best = -1, d = Infinity;
    items.forEach((it, i) => { if (i && it.g && items[i - 1].g) { const v = Math.abs(this.x0 + it.x * this.s - e.offsetX); if (v < d) { d = v; best = i; } } });
    if (best < 0) return;
    this.at = best;
    this.drag = { x: e.clientX, v: this.pair().value, before: this.doc.snapshot() };
    try { this.view.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
    this.draw(); emit('pair');
  }
  move(e) {
    if (!this.drag) return;
    const dx = Math.round((e.clientX - this.drag.x) / this.s);
    if (!this.drag.on && Math.abs(e.clientX - this.drag.x) < 4) return;
    this.drag.on = true;
    const p = this.pair(), acc = options.kernAccents !== false;
    const L = acc ? family(this.doc, p.l.id) : [p.l.id], R = acc ? family(this.doc, p.r.id) : [p.r.id];
    for (const a of L) for (const b of R) this.doc.setKern(a, b, this.drag.v + dx);
    this.doc.emitChange({ live: true });
  }
  up() { const d = this.drag; this.drag = null; if (d?.on) this.doc.commitFrom('Kerning', d.before); }
}
