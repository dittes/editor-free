// inspector.js
// Right-hand properties panel: the selection's properties, the current tool's
// options, or the artboard when nothing is selected.

import { state, emit, on, saveToolOpts } from './store.js';
import { el, colorRow, slider, selectEl, segmented } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { describe, TYPE_ICONS, box, unionBounds, moveBy, scaleAbout, refit, normAngle } from './objects.js';
import { FONTS, FAMILIES, fontDef, familyFonts, fontFor, cssFamily, ensureFont, fitText, fitCurved } from './text.js';
import { docColors } from './ops.js';
import { recolor } from './recolor.js';

export const LOGO_PALETTE = ['#18181b', '#ffffff', '#64748b', '#e11d48', '#f97316', '#facc15', '#16a34a', '#0d9488', '#2563eb', '#7c3aed', '#db2777'];

const TOOL_NAMES = {
  select: 'Select', hand: 'Hand', rect: 'Rectangle', circle: 'Ellipse', polygon: 'Polygon', star: 'Star', line: 'Line',
  pen: 'Pen', text: 'Text', curvedText: 'Curved text',
};
const TOOL_HELP = {
  rect: 'Drag on the artboard to draw. Hold Shift for a square, Alt to draw from the centre. Click once for a default size.',
  circle: 'Drag to draw. Hold Shift for a circle, Alt to draw from the centre.',
  polygon: 'Drag to draw a polygon. Change the number of sides below or later in the properties.',
  star: 'Drag to draw a star. Change the points and depth below.',
  line: 'Drag to draw a line. Hold Shift to snap to 45°.',
  pen: 'Click to add corners, drag to add curves. Click the first point to close the shape. Press Enter or double-click to finish an open path.',
  text: 'Click on the artboard and start typing. Double-click text later to change it.',
  curvedText: 'Click where the centre of the circle should be. The text follows the circle; change the radius and side in the properties.',
  hand: 'Drag to move around. Hold Space with any tool to pan, use Ctrl or ⌘ with the mouse wheel to zoom.',
};

const SIZE_PRESETS = [
  ['1000x1000', 'Square · 1000 × 1000'],
  ['1024x1024', 'App icon · 1024 × 1024'],
  ['1200x400', 'Horizontal · 1200 × 400'],
  ['1400x500', 'Wide · 1400 × 500'],
  ['800x1000', 'Stacked · 800 × 1000'],
  ['1200x630', 'Social card · 1200 × 630'],
  ['1500x500', 'Banner · 1500 × 500'],
];

export class Inspector {
  constructor(root, viewer, actions) {
    this.root = root; this.viewer = viewer; this.actions = actions;
    this.doc = null;
    this.pending = null;
    on('selection', () => this.render());
    on('tool', () => this.render());
    on('editing', () => this.render());
    on('nodes', () => this.render());
    on('objchange', () => this.updateGeometry?.());
    on('fonts', () => this.render());
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => { if (!this.busy) this.render(); else this.updateGeometry?.(); };
    doc?.addEventListener('change', this.onChange);
    this.render();
  }

  sel() { return this.viewer.selectedObjects(); }

  // ─── Edits ──────────────────────────────────────────────────────────────────

  /** Apply fn to the doc; live edits are merged into one undo step until final. */
  edit(label, fn, final = true) {
    const doc = this.doc;
    if (!doc) return;
    if (!this.pending || this.pending.label !== label) {
      if (this.pending) this.flush();
      this.pending = { label, before: doc.snapshot() };
    }
    fn();
    this.busy = true;
    try {
      if (final) this.flush(); else { doc.emitChange({ live: true }); emit('objchange'); }
    } finally { this.busy = false; }
  }

  flush() {
    const p = this.pending;
    this.pending = null;
    if (p) this.doc.commitFrom(p.label, p.before);
  }

  /** Apply fn to every selected leaf object (group members included). */
  eachLeaf(fn) {
    const walk = o => { if (o.type === 'group') o.children.forEach(walk); else fn(o); };
    this.sel().forEach(walk);
  }

  // ─── Rendering ──────────────────────────────────────────────────────────────

  section(title, ...children) { return el('section.insp-sec', title ? el('h3', t(title)) : null, ...children); }
  prop(label, control) { return el('div.prop', el('span.prop-label', t(label)), control); }

  render() {
    const root = this.root;
    this.updateGeometry = null;
    if (this.pending) this.flush();
    if (!this.doc) { root.replaceChildren(); return; }
    if (this.viewer.nodes) return this.renderNodes(this.viewer.nodes);
    const sel = this.sel();
    if (sel.length) return this.renderSelection(sel);
    if (!['select', 'hand'].includes(state.tool)) return this.renderTool(state.tool);
    this.renderArtboard();
  }

  renderNodes(n) {
    const some = n.selected(), closed = (some[0]?.c || n.cs[0])?.closed;
    const b = (ic, label, fn, off, key) => el('button.quick-btn', { onclick: fn, disabled: off, 'data-tip': key ? label : null, 'data-key': key || null }, el('span', { html: icon(ic, 16) }), el('span', t(label)));
    this.root.replaceChildren(
      this.title('nodes', t('Edit points'), el('button.btn.primary.sm', { onclick: () => this.viewer.endNodes() }, t('Done'))),
      el('p.insp-help', t('Drag points and handles to change the shape. Double-click the outline to add a point, double-click a point to switch between corner and curve.')),
      this.section(some.length === 1 ? '1 point selected' : some.length ? t('{n} points selected', { n: some.length }) : 'Points', el('div.quick',
        b('line', 'Corner', () => n.corner(), !some.length),
        b('ellipse', 'Curve', () => n.smooth(), !some.length),
        b('plus', 'Add point', () => n.add(), !some.length),
        b('trash', 'Delete point', () => n.remove(), !some.length, 'Delete'),
        b('toPath', closed ? 'Open the outline' : 'Close the outline', () => n.toggleClosed()),
        b('selectAll', 'Select all points', () => n.selectAll(), false, 'Mod+A'))),
      el('p.insp-help', t('Hold Shift to select several points, Alt to move one handle on its own.')));
  }

  combineSection() {
    const b = (ic, label, op) => el('button.quick-btn', { onclick: () => this.actions.combine(op) }, el('span', { html: icon(ic, 16) }), el('span', t(label)));
    return this.section('Combine shapes', el('div.quick', b('unite', 'Join', 'unite'), b('subtract', 'Cut out', 'subtract'), b('intersect', 'Keep the overlap', 'intersect'), b('exclude', 'Remove the overlap', 'exclude')),
      el('p.field-hint', t('Cut out removes the shapes on top from the lowest one.')));
  }

  /** The colours in use; picking a new one changes it everywhere. */
  colorsSection(colors) {
    const row = el('div.doc-colors', ...colors.map(c => {
      const input = el('input.sw-any', { type: 'color', value: c, style: { '--c': c }, 'data-tip': c, 'aria-label': c });
      // Every step starts from the logo as it was, so passing another colour on the way does not pick that one up too
      let from = c, before = null;
      const set = fin => {
        const to = input.value;
        input.style.setProperty('--c', to);
        this.edit('Change colour', () => {
          before ||= structuredClone({ objects: this.doc.objects, bg: this.doc.artboard.bgColors });
          const base = structuredClone(before);
          this.doc.objects = base.objects;
          if (base.bg) this.doc.artboard.bgColors = base.bg;
          recolor(this.doc, { [from]: to });
        }, fin);
        if (fin) { from = to; before = null; }
      };
      input.addEventListener('input', () => set(false));
      input.addEventListener('change', () => set(true));
      return input;
    }));
    return this.section('Document colours', row, el('p.field-hint', t('Click a colour to change it everywhere in the logo.')),
      el('div.row.wrap', el('button.btn.sm', { onclick: () => this.actions.recolor() }, el('span', { html: icon('recolor', 15) }), t('Recolour logo…')),
        el('button.btn.sm', { onclick: () => { navigator.clipboard?.writeText(docColors(this.doc).join(' ')).catch(() => {}); this.actions.status(t('Copied {c}', { c: docColors(this.doc).join(' ') })); } }, el('span', { html: icon('copy', 15) }), t('Copy colours'))));
  }

  title(ic, text, extra) {
    return el('div.insp-title', el('span', { html: icon(ic, 18) }), el('span.grow', text), extra || null);
  }

  // ─── Tool options ───────────────────────────────────────────────────────────

  renderTool(tool) {
    const o = state.opts;
    const parts = [this.title(TYPE_ICONS[tool] || 'select', t(TOOL_NAMES[tool] || tool)), el('p.insp-help', t(TOOL_HELP[tool] || ''))];
    const save = () => { saveToolOpts(); emit('toolopts'); };
    if (['rect', 'circle', 'polygon', 'star'].includes(tool)) {
      parts.push(this.section('Fill', colorRow(o.shape.fill, c => { o.shape.fill = c; save(); }, { allowNone: true, palette: LOGO_PALETTE })));
      if (tool === 'polygon') parts.push(this.section('Shape', this.prop('Sides', slider(3, 12, 1, o.polygon.sides, v => { o.polygon.sides = v; save(); }))));
      if (tool === 'star') parts.push(this.section('Shape',
        this.prop('Points', slider(3, 16, 1, o.star.points, v => { o.star.points = v; save(); })),
        this.prop('Depth', slider(10, 90, 1, Math.round(o.star.inner * 100), v => { o.star.inner = v / 100; save(); }, v => `${v} %`))));
    }
    if (tool === 'line' || tool === 'pen') {
      parts.push(this.section('Stroke', colorRow(o.line.stroke, c => { o.line.stroke = c || '#1f2328'; save(); }, { palette: LOGO_PALETTE }),
        this.prop('Width', slider(1, 40, 1, Math.round(o.line.sw * 1000), v => { o.line.sw = v / 1000; save(); }, v => `${v}`))));
      if (tool === 'pen') parts.push(this.section('Closed shapes', colorRow(o.shape.fill, c => { o.shape.fill = c; save(); }, { allowNone: true, palette: LOGO_PALETTE })));
    }
    if (tool === 'text' || tool === 'curvedText') {
      const to = o[tool];
      parts.push(this.section('Typography',
        this.prop('Font', this.fontPicker(to.font, id => { to.font = id; save(); })),
        el('div', colorRow(typeof to.fill === 'string' ? to.fill : '#1f2328', c => { to.fill = c || '#1f2328'; save(); }, { palette: LOGO_PALETTE }))));
    }
    this.root.replaceChildren(...parts);
  }

  fontPicker(value, onChange) {
    const def = fontDef(value);
    const fam = el('select.input.font-select', FAMILIES.map(f => el('option', { value: f, selected: f === def.family, style: { fontFamily: `${cssFamily(familyFonts(f)[0].id)}, var(--font)` } }, f)));
    fam.style.fontFamily = `${cssFamily(def.id)}, var(--font)`;
    const weights = familyFonts(def.family);
    const weight = weights.length > 1 ? selectEl(weights.map(f => [f.id, weightName(f.weight)]), def.id, id => onChange(id)) : null;
    fam.addEventListener('change', () => {
      const next = fontFor(fam.value, def.weight);
      ensureFont(next.id).then(() => onChange(next.id));
    });
    // load the families for nicer previews in the list
    fam.addEventListener('focus', () => FAMILIES.forEach(f => ensureFont(familyFonts(f)[0].id).catch(() => {})), { once: true });
    return el('div.font-row', fam, weight);
  }

  // ─── Artboard (nothing selected) ────────────────────────────────────────────

  renderArtboard() {
    const doc = this.doc, ab = doc.artboard;
    const presetVal = `${ab.width}x${ab.height}`;
    const presets = SIZE_PRESETS.some(p => p[0] === presetVal) ? SIZE_PRESETS : [...SIZE_PRESETS, [presetVal, `${t('Custom')} · ${ab.width} × ${ab.height}`]];
    const sizeSel = selectEl(presets, presetVal, v => { const [w, h] = v.split('x').map(Number); this.actions.resizeArtboard(w, h); });
    const wIn = numInput(ab.width, v => this.actions.resizeArtboard(Math.round(v), ab.height), { min: 16, max: 8000 });
    const hIn = numInput(ab.height, v => this.actions.resizeArtboard(ab.width, Math.round(v)), { min: 16, max: 8000 });
    const bg = this.bgEditor(ab);
    const colors = docColors(doc);
    const parts = [
      this.title('artboard', t('Artboard')),
      this.section('Size', sizeSel, el('div.geo', geoField('W', wIn, 'px'), geoField('H', hIn, 'px')),
        el('p.field-hint', t('Everything scales with the artboard, so you can export at any size later.'))),
      this.section('Background', bg),
      colors.length ? this.colorsSection(colors) : null,
      this.section('Quick export', el('div.quick',
        quick('png', 'Transparent PNG', () => this.actions.run('exportPng')),
        quick('favicon', 'Favicon pack', () => this.actions.run('favicon')),
        quick('variants', 'Colour variants', () => this.actions.run('variants')),
        quick('zip', 'Brand kit', () => this.actions.run('brandKit')),
        quick('exportFile', 'SVG file', () => this.actions.run('exportSvg')),
        quick('outlineText', 'Outline text', () => this.actions.outlineText()))),
      el('p.insp-help', t('Tip: select an object to change its colours, or drag icons and templates in from the sidebar.')),
    ];
    this.root.replaceChildren(...parts.filter(Boolean));
  }

  bgEditor(ab) {
    const wrap = el('div.stack.tight');
    const draw = () => {
      const type = ab.bgType || 'transparent';
      const seg = segmented([['transparent', 'None'], ['solid', 'Solid'], ['linear', 'Linear'], ['radial', 'Radial']], type, v => {
        this.edit('Background', () => { this.doc.artboard.bgType = v; }, true);
      });
      wrap.replaceChildren(seg);
      if (type === 'transparent') { wrap.append(el('p.field-hint', t('Transparent: PNG exports keep see-through corners.'))); return; }
      const colors = this.doc.artboard.bgColors;
      wrap.append(colorRow(colors[0], c => this.edit('Background', () => { this.doc.artboard.bgColors[0] = c || '#ffffff'; }, true), { palette: LOGO_PALETTE }));
      if (type !== 'solid') {
        wrap.append(colorRow(colors[1], c => this.edit('Background', () => { this.doc.artboard.bgColors[1] = c || '#ffffff'; }, true), { palette: LOGO_PALETTE }));
        if (type === 'linear') wrap.append(this.prop('Angle', slider(0, 360, 1, this.doc.artboard.bgAngle ?? 90, (v, fin) => this.edit('Background', () => { this.doc.artboard.bgAngle = v; }, fin), v => `${v}°`)));
      }
    };
    draw();
    return wrap;
  }

  // ─── Selection ──────────────────────────────────────────────────────────────

  renderSelection(sel) {
    const single = sel.length === 1 ? sel[0] : null;
    const name = single ? t(describe(single)) : t('{n} objects', { n: sel.length });
    const parts = [this.title(single ? TYPE_ICONS[single.type] : 'selectAll', name,
      el('div.row', el('button.icon-btn.sm', { 'data-tip': 'Duplicate', 'data-key': 'Mod+D', html: icon('duplicate', 16), onclick: () => this.actions.duplicate() }),
        el('button.icon-btn.sm', { 'data-tip': 'Delete', 'data-key': 'Delete', html: icon('trash', 16), onclick: () => this.actions.deleteSelection() })))];
    if (single?.locked) parts.push(el('p.insp-help', t('This layer is locked. Unlock it in the Layers panel to move it.')));
    parts.push(this.geometrySection(sel));
    parts.push(this.alignSection(sel));
    if (sel.length > 1) parts.push(this.combineSection());
    if (single && (single.type === 'text' || single.type === 'curvedText')) parts.push(this.typeSection(single));
    if (single && ['rect', 'polygon', 'star'].includes(single.type)) parts.push(this.shapeSection(single));
    const leaves = [];
    const walk = o => { if (o.type === 'group') o.children.forEach(walk); else leaves.push(o); };
    sel.forEach(walk);
    const first = leaves[0];
    if (leaves.some(o => o.type !== 'line')) parts.push(this.section('Fill', this.paintEditor(leaves.find(o => o.type !== 'line')?.fill ?? null, (p, fin) => this.edit('Fill', () => this.eachLeaf(o => { if (o.type !== 'line') o.fill = clone(p); }), fin))));
    if (first) parts.push(this.strokeSection(leaves));
    parts.push(this.section('Opacity', slider(0, 100, 1, Math.round((single?.opacity ?? first?.opacity ?? 1) * 100), (v, fin) => this.edit('Opacity', () => this.sel().forEach(o => { o.opacity = v / 100; if (o.opacity >= 1) delete o.opacity; }), fin), v => `${v} %`)));
    parts.push(this.arrangeSection(sel));
    this.root.replaceChildren(...parts.filter(Boolean));
  }

  geometrySection(sel) {
    const doc = this.doc, W = doc.artboard.width, H = doc.artboard.height;
    const single = sel.length === 1 ? sel[0] : null;
    const direct = single && single.type !== 'group' && single.type !== 'line';
    const get = () => {
      const s = this.sel();
      return s.length === 1 && s[0].type !== 'group' && s[0].type !== 'line' ? box(s[0], W, H) : unionBounds(s, W, H);
    };
    const b = get();
    const lockAspect = { on: single?.type === 'text' || single?.type === 'curvedText' || !!this.keepRatio };
    const apply = (key, v) => {
      this.edit(key === 'x' || key === 'y' ? 'Move' : 'Resize', () => {
        const s = this.sel();
        const cur = get();
        if (key === 'x' || key === 'y') {
          const du = key === 'x' ? (v - cur.x) / W : 0, dv = key === 'y' ? (v - cur.y) / H : 0;
          s.forEach(o => moveBy(o, du, dv));
          return;
        }
        let sx = key === 'w' ? Math.max(1, v) / cur.w : 1, sy = key === 'h' ? Math.max(1, v) / cur.h : 1;
        if (lockAspect.on) { if (key === 'w') sy = sx; else sx = sy; }
        if (s.length === 1 && s[0].type !== 'group' && s[0].type !== 'line' && !(s[0].type === 'text' || s[0].type === 'curvedText')) {
          const o = s[0];
          o.w = (cur.w * sx) / W; o.h = (cur.h * sy) / H;
        } else s.forEach(o => { scaleAbout(o, cur.x, cur.y, sx, sy, W, H); refit(o, W, H); });
      });
    };
    const fields = {};
    const mk = (k, label) => { fields[k] = numInput(round(b[k]), v => apply(k, v), { step: 1 }); return geoField(label, fields[k], ''); };
    const rot = single && single.type !== 'group' && single.type !== 'line'
      ? numInput(round(single.rot || 0), v => this.edit('Rotate', () => { this.sel()[0].rot = normAngle(v); }), { step: 1 })
      : null;
    if (rot) fields.rot = rot;
    const lockBtn = el(`button.icon-btn.xs${lockAspect.on ? '.on' : ''}`, { 'data-tip': 'Keep proportions', html: icon(lockAspect.on ? 'lock' : 'unlock', 13) });
    lockBtn.addEventListener('click', () => { this.keepRatio = !this.keepRatio; lockAspect.on = !lockAspect.on; lockBtn.classList.toggle('on', lockAspect.on); lockBtn.innerHTML = icon(lockAspect.on ? 'lock' : 'unlock', 13); });
    this.updateGeometry = () => {
      const s = this.sel();
      if (!s.length) return;
      const nb = get();
      for (const k of ['x', 'y', 'w', 'h']) if (fields[k] && document.activeElement !== fields[k]) fields[k].value = round(nb[k]);
      if (fields.rot && s[0] && document.activeElement !== fields.rot) fields.rot.value = round(s[0].rot || 0);
    };
    void direct;
    return this.section('Position and size',
      el('div.geo', mk('x', 'X'), mk('y', 'Y'), mk('w', 'W'), mk('h', 'H')),
      el('div.geo', rot ? geoField('°', rot, '') : el('span'), el('div.row', lockBtn, el('span.prop-label', t('Keep proportions')))));
  }

  alignSection(sel) {
    const many = sel.length > 1;
    const a = (ic, where, tip) => el('button.icon-btn.sm', { 'data-tip': tip, html: icon(ic, 17), onclick: () => this.actions.align(where) });
    return this.section(many ? 'Align selection' : 'Align to artboard',
      el('div.align-row',
        a('alignL', 'left', 'Align left'), a('alignCH', 'hcenter', 'Align centres horizontally'), a('alignR', 'right', 'Align right'),
        el('div.tb-sep'),
        a('alignT', 'top', 'Align top'), a('alignCV', 'vcenter', 'Align centres vertically'), a('alignB', 'bottom', 'Align bottom')),
      sel.length > 2 ? el('div.align-row',
        el('button.btn.sm', { onclick: () => this.actions.distribute('x') }, el('span', { html: icon('distH', 15) }), t('Distribute horizontally')),
        el('button.btn.sm', { onclick: () => this.actions.distribute('y') }, el('span', { html: icon('distV', 15) }), t('Distribute vertically'))) : null);
  }

  typeSection(o) {
    const W = this.doc.artboard.width, H = this.doc.artboard.height;
    const curved = o.type === 'curvedText';
    const refitO = x => { if (curved) fitCurved(x, W, H); else fitText(x, W, H); };
    const text = el(curved ? 'input.input' : 'textarea.input', { value: o.text, rows: curved ? null : Math.min(4, String(o.text).split('\n').length + 1), 'aria-label': t('Text') });
    if (!curved) text.value = o.text;
    text.addEventListener('input', () => this.edit('Edit text', () => { const x = this.sel()[0]; x.text = text.value; refitO(x); }, false));
    text.addEventListener('change', () => this.flush());
    text.addEventListener('keydown', e => e.stopPropagation());
    const size = numInput(round(o.size * W), v => this.edit('Font size', () => { const x = this.sel()[0]; x.size = Math.max(2, v) / W; refitO(x); }), { step: 1, min: 2 });
    const parts = [
      this.prop('Text', text),
      this.prop('Font', this.fontPicker(o.font, id => this.edit('Font', () => { const x = this.sel()[0]; x.font = id; refitO(x); }))),
      this.prop('Font size', el('label.size-field', size, el('span.unit', 'px'))),
      this.prop('Letter spacing', slider(-10, 60, 1, Math.round((o.ls || 0) * 100), (v, fin) => this.edit('Letter spacing', () => { const x = this.sel()[0]; x.ls = v / 100; refitO(x); }, fin), v => `${v} %`)),
    ];
    if (!curved) {
      parts.push(this.prop('Line height', slider(80, 200, 5, Math.round((o.lh || 1.2) * 100), (v, fin) => this.edit('Line height', () => { const x = this.sel()[0]; x.lh = v / 100; refitO(x); }, fin), v => `${v} %`)));
      parts.push(this.prop('Alignment', segmented([['left', 'Left', 'alignLeft'], ['center', 'Centre', 'alignCenter'], ['right', 'Right', 'alignRight']], o.align || 'left', v => this.edit('Align text', () => { this.sel()[0].align = v; }))));
      parts.push(el('button.btn.sm', { onclick: () => this.actions.toCurved() }, el('span', { html: icon('curvedText', 15) }), t('Bend into a circle')));
    } else {
      parts.push(this.prop('Curve radius', slider(20, 900, 1, Math.round(o.radius * W), (v, fin) => this.edit('Curve radius', () => { const x = this.sel()[0]; x.radius = v / W; refitO(x); }, fin), v => `${v} px`)));
      parts.push(this.prop('Position on the circle', segmented([['top', 'Top'], ['bottom', 'Bottom']], o.side || 'top', v => this.edit('Curve side', () => { const x = this.sel()[0]; x.side = v; refitO(x); }))));
      parts.push(this.prop('Turn along the circle', slider(-180, 180, 1, Math.round(o.arc || 0), (v, fin) => this.edit('Turn text', () => { this.sel()[0].arc = v; }, fin), v => `${v}°`)));
    }
    parts.push(el('button.btn.sm', { onclick: () => this.actions.outlineText(true) }, el('span', { html: icon('outlineText', 15) }), t('Convert to outlines')));
    return this.section('Typography', ...parts);
  }

  shapeSection(o) {
    const W = this.doc.artboard.width;
    const b = box(o, W, this.doc.artboard.height);
    const parts = [];
    const maxR = Math.round(Math.min(b.w, b.h) / 2);
    parts.push(this.prop('Corner radius', slider(0, Math.max(1, maxR), 1, Math.min(maxR, Math.round((o.r || 0) * W)), (v, fin) => this.edit('Corner radius', () => { const x = this.sel()[0]; x.r = v / W; if (!v) delete x.r; }, fin), v => `${v} px`)));
    if (o.type === 'polygon') parts.push(this.prop('Sides', slider(3, 12, 1, o.sides || 6, (v, fin) => this.edit('Sides', () => { this.sel()[0].sides = v; }, fin))));
    if (o.type === 'star') {
      parts.push(this.prop('Points', slider(3, 16, 1, o.points || 5, (v, fin) => this.edit('Points', () => { this.sel()[0].points = v; }, fin))));
      parts.push(this.prop('Depth', slider(10, 90, 1, Math.round((o.inner ?? 0.48) * 100), (v, fin) => this.edit('Depth', () => { this.sel()[0].inner = v / 100; }, fin), v => `${v} %`)));
    }
    return this.section('Shape', ...parts);
  }

  strokeSection(leaves) {
    const o = leaves.find(x => x.stroke) || leaves[0];
    const W = this.doc.artboard.width;
    const color = typeof o.stroke === 'string' ? o.stroke : o.stroke?.colors?.[0] || null;
    const parts = [colorRow(color, c => this.edit('Stroke', () => this.eachLeaf(x => {
      x.stroke = c;
      if (c && !(x.sw > 0)) x.sw = 0.006;
      if (!c && x.type === 'line') x.stroke = '#1f2328';
    })), { allowNone: !leaves.every(x => x.type === 'line'), palette: LOGO_PALETTE })];
    if (o.stroke) {
      parts.push(this.prop('Width', slider(1, 80, 1, Math.max(1, Math.round((o.sw || 0) * W)), (v, fin) => this.edit('Stroke width', () => this.eachLeaf(x => { if (x.stroke) x.sw = v / W; }), fin), v => `${v} px`)));
      parts.push(el('div.row.wrap',
        this.prop('Ends', segmented([['butt', 'Flat'], ['round', 'Round'], ['square', 'Square']], o.cap || 'butt', v => this.edit('Line ends', () => this.eachLeaf(x => { x.cap = v; }))),),
        this.prop('Dashes', segmented([['solid', 'Solid'], ['dash', 'Dashed'], ['dot', 'Dotted']], o.dash || 'solid', v => this.edit('Dashes', () => this.eachLeaf(x => { if (v === 'solid') delete x.dash; else x.dash = v; }))))));
      parts.push(this.prop('Corners', segmented([['miter', 'Sharp'], ['round', 'Round'], ['bevel', 'Bevel']], o.join || 'miter', v => this.edit('Corners', () => this.eachLeaf(x => { x.join = v; })))));
      parts.push(el('button.btn.sm', { onclick: () => this.actions.strokeToShape() }, el('span', { html: icon('strokeShape', 15) }), t('Outline stroke')));
    }
    return this.section('Stroke', ...parts);
  }

  arrangeSection(sel) {
    const single = sel.length === 1 ? sel[0] : null;
    const b = (ic, label, fn, key) => el('button.quick-btn', { onclick: fn, 'data-tip': key ? label : null, 'data-key': key || null }, el('span', { html: icon(ic, 16) }), el('span', t(label)));
    return this.section('Arrange',
      el('div.quick',
        b('bringFront', 'Bring to front', () => this.actions.arrange('front'), 'Mod+Shift+]'),
        b('sendBack', 'Send to back', () => this.actions.arrange('back'), 'Mod+Shift+['),
        b('bringForward', 'Bring forward', () => this.actions.arrange('forward'), 'Mod+]'),
        b('sendBackward', 'Send backward', () => this.actions.arrange('backward'), 'Mod+['),
        b('flipH', 'Flip horizontally', () => this.actions.flip('x'), 'Shift+H'),
        b('flipV', 'Flip vertically', () => this.actions.flip('y'), 'Shift+V'),
        sel.length > 1 ? b('group', 'Group', () => this.actions.group(), 'Mod+G') : null,
        single?.type === 'group' ? b('ungroup', 'Ungroup', () => this.actions.ungroup(), 'Mod+Shift+G') : null,
        single && !['group', 'text', 'curvedText'].includes(single.type) && !single.locked ? b('nodes', 'Edit points', () => this.actions.editPoints()) : null,
        single?.type === 'path' ? b('split', 'Split into parts', () => this.actions.splitParts()) : null,
        single && single.type !== 'group' && single.type !== 'path' ? b('toPath', 'Convert to path', () => this.actions.toPath()) : null,
      ));
  }

  // ─── Paint editor ───────────────────────────────────────────────────────────

  paintEditor(value, onChange) {
    const wrap = el('div.stack.tight');
    let p = clone(value);
    const kind = () => (!p ? 'none' : typeof p === 'string' ? 'solid' : p.type);
    const draw = () => {
      const seg = segmented([['none', 'None'], ['solid', 'Solid'], ['linear', 'Linear'], ['radial', 'Radial']], kind(), v => {
        const c0 = !p ? '#e11d48' : typeof p === 'string' ? p : p.colors[0];
        const c1 = p && typeof p === 'object' ? p.colors[1] : shade(c0);
        p = v === 'none' ? null : v === 'solid' ? c0 : { type: v, colors: [c0, c1], angle: p?.angle ?? 90 };
        onChange(p, true);
        draw();
      });
      wrap.replaceChildren(seg);
      if (!p) return;
      if (typeof p === 'string') {
        wrap.append(colorRow(p, c => { p = c; onChange(p, true); if (!c) draw(); }, { allowNone: false, palette: LOGO_PALETTE }));
        return;
      }
      wrap.append(
        el('div.grad-preview', { style: { background: p.type === 'radial' ? `radial-gradient(circle, ${p.colors[0]}, ${p.colors[1]})` : `linear-gradient(${(p.angle ?? 90) + 90}deg, ${p.colors[0]}, ${p.colors[1]})` } }),
        el('div.prop', el('span.prop-label', t('Start colour')), colorRow(p.colors[0], c => { p.colors[0] = c || '#000000'; onChange(clone(p), true); draw(); }, { palette: LOGO_PALETTE })),
        el('div.prop', el('span.prop-label', t('End colour')), colorRow(p.colors[1], c => { p.colors[1] = c || '#000000'; onChange(clone(p), true); draw(); }, { palette: LOGO_PALETTE })));
      if (p.type === 'linear') wrap.append(this.prop('Angle', slider(0, 360, 1, p.angle ?? 90, (v, fin) => { p.angle = v; onChange(clone(p), fin); if (fin) draw(); }, v => `${v}°`)));
    };
    draw();
    return wrap;
  }
}

// ─── helpers ──────────────────────────────────────────────────────────────────

const clone = v => (v && typeof v === 'object' ? structuredClone(v) : v);
const round = v => Math.round(v * 10) / 10;

function weightName(w) {
  return { 400: 'Regular', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' }[w] || String(w); // translated by selectEl
}

function shade(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  if (Number.isNaN(n)) return '#000000';
  const f = v => Math.max(0, Math.min(255, Math.round(v * 0.55)));
  return '#' + [f((n >> 16) & 255), f((n >> 8) & 255), f(n & 255)].map(v => v.toString(16).padStart(2, '0')).join('');
}

function quick(ic, label, fn) {
  return el('button.quick-btn', { onclick: fn }, el('span', { html: icon(ic, 16) }), el('span', t(label)));
}

export function numInput(value, onCommit, { step = 1, min = -1e9, max = 1e9 } = {}) {
  const input = el('input.input.num', { type: 'text', inputmode: 'decimal', value: String(value) });
  let last = value, dirty = false;
  input.addEventListener('input', () => { dirty = true; });
  const commit = () => {
    const v = parseFloat(String(input.value).replace(',', '.'));
    if (!Number.isFinite(v)) { input.value = String(last); dirty = false; return; }
    const c = Math.max(min, Math.min(max, v));
    if (dirty) { last = c; dirty = false; onCommit(c); }
    input.value = String(c);
  };
  input.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { commit(); input.select(); }
    if (e.key === 'Escape') { input.value = String(last); input.blur(); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const v = (parseFloat(input.value) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
      input.value = String(Math.round(v * 10) / 10);
      dirty = true;
      commit();
    }
  });
  input.addEventListener('blur', commit);
  input.addEventListener('focus', () => input.select());
  return input;
}

function geoField(label, input, unit) {
  return el('label.geo-field', el('span', label), input, unit ? el('span.unit', unit) : null);
}

export { FONTS };
