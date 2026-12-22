// viewer.js
// The work area: a bar with four views (overview, glyph editor, spacing, preview) and the
// zoom commands the shell calls, passed on to whichever view is showing.

import { state, emit, options, setOption } from './store.js';
import { el } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { hex } from './charsets.js';
import { Grid, filterGlyphs } from './grid.js';
import { GlyphEditor } from './editor.js';
import { Spacing } from './spacing.js';
import { Preview } from './preview.js';
import { Strip } from './line.js';

export const MODES = [['glyphs', 'Overview', 'grid'], ['edit', 'Draw', 'nib'], ['spacing', 'Spacing', 'kerning'], ['preview', 'Preview', 'eye']];

export class Viewer {
  constructor(root, actions) {
    this.root = root; this.actions = actions;
    const pane = id => el(`div.vw-pane.p-${id}`);
    this.panes = Object.fromEntries(MODES.map(([id]) => [id, pane(id)]));
    this.tabs = el('div.vw-tabs', { role: 'tablist' }, MODES.map(([id, label, ic], i) => {
      const b = el('button.vw-tab', { role: 'tab', type: 'button', dataset: { mode: id }, 'data-tip': label, 'data-key': `Alt+${i + 1}` }, el('span', { html: icon(ic, 16) }), el('span.vw-label', t(label)));
      b.addEventListener('click', () => this.setMode(id));
      return b;
    }));
    this.crumb = el('div.vw-crumb');
    root.replaceChildren(el('div.vw-bar', this.tabs, el('div.grow'), this.crumb), el('div.vw-panes', ...Object.values(this.panes)));
    this.grid = new Grid(this.panes.glyphs, actions);
    this.editor = new GlyphEditor(this.panes.edit, actions);
    this.strip = new Strip(actions);
    this.panes.edit.append(this.strip.root);
    this.spacing = new Spacing(this.panes.spacing, actions);
    this.preview = new Preview(this.panes.preview);
    this.onChange = e => this.changed(e.detail || {});
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    if (this.doc) this.doc.view = { mode: state.mode, glyph: state.glyph, picked: new Set(state.picked) };
    this.doc = doc;
    doc?.addEventListener('change', this.onChange);
    const v = doc?.view || { mode: 'glyphs', glyph: null, picked: new Set() };
    state.glyph = v.glyph; state.picked = v.picked;
    this.grid.setDoc(doc); this.spacing.setDoc(doc); this.preview.setDoc(doc);
    this.setMode(doc ? v.mode : 'glyphs');
  }

  changed(detail) {
    if (state.glyph !== null && !this.doc.byId(state.glyph)) { state.glyph = null; if (state.mode === 'edit') this.setMode('glyphs'); }
    for (const id of [...state.picked]) if (!this.doc.byId(id)) state.picked.delete(id);
    if (state.mode === 'glyphs') this.grid.refresh();
    if (state.mode === 'edit') { detail.live ? this.editor.draw() : this.editor.sync(); this.strip.draw(); }
    if (state.mode === 'spacing') this.spacing.draw();
    this.preview.changed();
    if (!detail.live) this.renderCrumb();
  }

  setMode(mode) {
    if (mode !== 'edit' && state.mode === 'edit') this.actions.leaveGlyph?.();
    if (mode === 'edit' && state.glyph === null && this.doc) state.glyph = ([...state.picked].map(i => this.doc.byId(i)).find(Boolean) || this.doc.byUnicode(65) || this.doc.glyphs.find(g => g.unicodes.length) || this.doc.glyphs[0]).id;
    const was = state.mode;
    state.mode = mode;
    for (const [id, p] of Object.entries(this.panes)) p.hidden = id !== mode;
    for (const b of this.tabs.children) { const on_ = b.dataset.mode === mode; b.classList.toggle('on', on_); b.setAttribute('aria-selected', String(on_)); }
    document.body.dataset.mode = mode;
    if (!this.doc) { this.crumb.replaceChildren(); emit('mode', mode); return; }
    if (mode === 'glyphs') { this.grid.refresh(); if (was === 'edit' && state.glyph !== null) { state.picked = new Set([state.glyph]); this.grid.show(state.glyph); } }
    if (mode === 'edit') { this.editor.open(); this.strip.draw(); }
    if (mode === 'spacing') { if (!this.doc.spacingSize) { this.doc.spacingSize = true; this.fit(); } this.spacing.draw(); }
    this.preview.show(mode === 'preview');
    this.renderCrumb();
    emit('mode', mode); emit('zoom');
  }

  openGlyph(id) {
    if (state.mode === 'edit' && state.glyph !== id) this.actions.leaveGlyph?.();
    state.glyph = id;
    if (state.mode !== 'edit') { this.setMode('edit'); return; }
    this.editor.open(); this.strip.draw(); this.renderCrumb();
    emit('glyph', id); emit('nodes');
  }
  /** Previous or next glyph of the current overview filter. */
  step(d) {
    let list = filterGlyphs(this.doc, state.category, state.query);
    let i = list.findIndex(g => g.id === state.glyph);
    if (i < 0) { list = this.doc.glyphs; i = list.findIndex(g => g.id === state.glyph); }
    const g = list[(i + d + list.length) % list.length];
    if (g) this.openGlyph(g.id);
  }

  renderCrumb() {
    const g = state.mode === 'edit' && state.glyph !== null ? this.doc.byId(state.glyph) : null;
    if (!g) { this.crumb.replaceChildren(); return; }
    const u = g.unicodes[0];
    this.crumb.replaceChildren(
      el('button.icon-btn.sm', { 'data-tip': 'Previous glyph', 'data-key': 'PageUp', 'aria-label': t('Previous glyph'), html: icon('chevronLeft', 16), onclick: () => this.step(-1) }),
      el('div.vw-name', u !== undefined && u > 32 ? el('strong', String.fromCodePoint(u)) : null, el('span', g.name), u !== undefined ? el('span.muted', hex(u)) : null),
      el('button.icon-btn.sm', { 'data-tip': 'Next glyph', 'data-key': 'PageDown', 'aria-label': t('Next glyph'), html: icon('chevronRight', 16), onclick: () => this.step(1) }));
  }

  // ─── Zoom ──────────────────────────────────────────────────────────────────

  get zoomText() {
    return state.mode === 'edit' ? `${Math.round(this.editor.view.s * 100)} %` : state.mode === 'glyphs' ? `${Math.round(this.grid.cell / 92 * 100)} %` : state.mode === 'spacing' ? `${Math.round(this.spacing.size)} px` : `${options.preview.size} px`;
  }
  zoomStep(d) {
    if (state.mode === 'edit') this.editor.zoomStep(d);
    else if (state.mode === 'glyphs') this.grid.setCell(this.grid.cell * (d > 0 ? 1.18 : 0.85));
    else if (state.mode === 'spacing') this.spacing.zoom(this.spacing.size * (d > 0 ? 1.2 : 0.83));
    else { setOption('preview', { size: Math.max(8, Math.min(400, Math.round(options.preview.size * (d > 0 ? 1.15 : 0.87)))) }); emit('zoom'); }
  }
  fit() {
    if (state.mode === 'edit') { this.editor.view.mode = 'fit'; this.editor.fit(); }
    else if (state.mode === 'glyphs') this.grid.setCell(92);
    else if (state.mode === 'spacing') { const w = this.spacing.view.clientWidth - 80, L = this.doc.layout(options.text).width; this.spacing.zoom(Math.min(this.spacing.view.clientHeight * 0.55, w * this.doc.metrics.upm / Math.max(1, L))); }
    else { setOption('preview', { size: 72 }); emit('zoom'); }
  }
}
