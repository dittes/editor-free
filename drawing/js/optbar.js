// optbar.js
// The floating bar at the top of the canvas with the options of the current tool.

import { state, on, setOpt } from './store.js';
import { el, segmented, checkboxEl, slider } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';

export class OptBar {
  constructor(root, viewer, actions) {
    Object.assign(this, { root, viewer, actions });
    for (const n of ['tool', 'opts', 'transform', 'guides']) on(n, () => this.render());
    on('xfchange', () => this.syncTransform());
    this.render();
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => { const s = !!doc.selection; if (s !== this.hadSel) this.render(); };
    doc?.addEventListener('change', this.onChange);
    this.render();
  }

  render() {
    const { viewer, actions: A } = this, tool = state.tool, o = state.opts[tool] || {}, sel = this.hadSel = !!this.doc?.selection;
    const btn = (label, fn, cls = '', ic = null) => el(`button.btn.sm${cls}`, { onclick: fn }, ic ? el('span', { html: icon(ic, 14) }) : null, t(label));
    const ib = (ic, tip, fn) => el('button.icon-btn.sm', { 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 16), onclick: fn });
    const sep = () => el('span.ob-sep');
    const tol = v => el('label.ob-field', el('span', t('Tolerance')), slider(0, 100, 1, v, n => setOptQuiet(tool, 'tolerance', n)));
    const setOptQuiet = (a, k, v) => { this.quiet = true; setOpt(a, k, v); this.quiet = false; };
    if (this.quiet) return;
    let kids = null;
    if (tool === 'fill') kids = [tol(o.tolerance), checkboxEl('All layers', o.allLayers, v => setOptQuiet('fill', 'allLayers', v)), checkboxEl('Only connected', o.contiguous !== false, v => setOptQuiet('fill', 'contiguous', v)), checkboxEl('Fill under lines', o.grow > 0, v => setOptQuiet('fill', 'grow', v ? 1 : 0))];
    if (tool === 'gradient') kids = [segmented([['linear', 'Linear'], ['radial', 'Radial']], o.kind, v => setOptQuiet('gradient', 'kind', v)), segmented([['transparent', 'To transparent'], ['second', 'To second colour']], o.to, v => setOptQuiet('gradient', 'to', v))];
    if (tool === 'shape') kids = [segmented([['line', 'Line', 'line'], ['rect', 'Rectangle', 'rect'], ['ellipse', 'Ellipse', 'ellipse'], ['triangle', 'Triangle', 'triangle']], o.kind, v => setOpt('shape', 'kind', v)), o.kind !== 'line' ? segmented([['outline', 'Outline'], ['filled', 'Filled']], o.mode, v => setOptQuiet('shape', 'mode', v)) : null];
    if (tool === 'select') kids = [
      segmented([['lasso', 'Lasso', 'lasso'], ['rect', 'Rectangle', 'selRect'], ['ellipse', 'Ellipse', 'selEllipse'], ['wand', 'Magic wand', 'wand']], o.kind, v => setOpt('select', 'kind', v)),
      segmented([['new', 'New selection', 'selNew'], ['add', 'Add to selection (Shift)', 'selAdd'], ['sub', 'Subtract from selection (Alt)', 'selSub'], ['cross', 'Keep the overlap', 'selCross']], o.mode, v => setOptQuiet('select', 'mode', v)),
      o.kind === 'wand' ? tol(o.tolerance) : null,
      sel ? sep() : null,
      sel ? btn('Transform', () => A.setTool('transform'), '', 'move') : null,
      sel ? ib('invertSel', 'Invert selection', () => viewer.invertSelection()) : null,
      sel ? btn('Change', () => A.changeSelection()) : null,
      sel ? btn('Deselect', () => viewer.deselect()) : null];
    if (tool === 'transform' && viewer.xf) {
      this.info = el('span.ob-info');
      kids = [this.info, ib('flipH', 'Flip horizontally', () => viewer.flipTransform('x')), ib('flipV', 'Flip vertically', () => viewer.flipTransform('y')), ib('rotateRight', 'Rotate 90° right', () => viewer.setTransform({ rot: viewer.xf.rot + Math.PI / 2 })), sep(),
        btn('Cancel', () => viewer.cancelTransform({ leave: true })), btn('Apply', () => viewer.applyTransform({ leave: true }), '.primary')];
    }
    if (tool === 'text') kids = [el('span.ob-info', t('Click where the text should go.'))];
    this.root.hidden = !kids || !this.doc;
    this.root.replaceChildren(...(kids || []).filter(Boolean));
    this.syncTransform();
  }

  syncTransform() {
    const x = this.viewer.xf;
    if (!x || !this.info?.isConnected) return;
    this.info.textContent = `${Math.round(Math.abs(x.sx) * x.sw)} × ${Math.round(Math.abs(x.sy) * x.sh)} px · ${Math.round(((x.rot * 180 / Math.PI) % 360 + 360) % 360)}°`;
  }
}
