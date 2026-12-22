// line.js
// A line of text drawn straight from the document's outlines (no font file involved), so it
// updates on every pen move. Used by the strip under the glyph editor and the spacing view.

import { state, options, setOption, on } from './store.js';
import { el } from './ui.js';
import { t } from './i18n.js';
import { fitCanvas, cssVar } from './grid.js';

/** Draw items (from doc.layout) at size px. */
export function drawLine(ctx, doc, items, x, baseline, size, color, current = null, accent = color) {
  const s = size / doc.metrics.upm;
  for (const it of items) {
    if (!it.g) continue;
    ctx.save();
    ctx.translate(x + it.x * s, baseline); ctx.scale(s, -s);
    ctx.fillStyle = it.g.id === current ? accent : color;
    ctx.fill(doc.path(it.g).path);
    ctx.restore();
  }
}

export class Strip {
  constructor(actions) {
    this.canvas = el('canvas.strip-canvas');
    this.input = el('input.input.strip-input', { type: 'text', value: options.text, spellcheck: 'false', 'aria-label': t('Preview text'), placeholder: t('Preview text') });
    this.input.addEventListener('input', () => { setOption('text', this.input.value); });
    this.root = el('div.strip', this.input, el('div.strip-view', this.canvas));
    on('options', k => { if (k === 'text') { if (this.input.value !== options.text) this.input.value = options.text; this.draw(); } });
    this.canvas.addEventListener('click', e => { const it = this.hit(e.offsetX); if (it?.g) actions.openGlyph(it.g.id); });
    new ResizeObserver(() => this.draw()).observe(this.canvas.parentElement);
  }
  draw() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); }); }
  paint() {
    const doc = state.active, box = this.canvas.parentElement;
    if (!doc || !box.clientWidth) return;
    const w = box.clientWidth, h = box.clientHeight, ctx = fitCanvas(this.canvas, w, h), m = doc.metrics;
    let line = doc.layout(options.text || 'Aa');
    // Nothing of the sample text is drawn yet: show the letter being worked on instead.
    const cur = doc.byId(state.glyph);
    if (cur?.unicodes.length && line.items.every(i => !i.g || doc.isEmpty(i.g))) line = doc.layout(String.fromCodePoint(cur.unicodes[0]).repeat(3));
    const size = Math.min(h * 0.86 * m.upm / (m.ascender - m.descender), (w - 24) * m.upm / Math.max(1, line.width));
    this.s = size / m.upm; this.x = 12; this.line = line;
    drawLine(ctx, doc, line.items, 12, h / 2 + (m.ascender + m.descender) / 2 * this.s, size, cssVar('--text'), state.glyph, cssVar('--accent'));
  }
  hit(px) { return this.line?.items.find(i => { const x = this.x + i.x * this.s; return px >= x && px < x + (i.g?.width || 0) * this.s; }); }
}
