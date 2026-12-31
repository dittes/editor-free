// inspector.js
// Right-hand properties panel. With nothing selected it shows the photo's
// adjustments, filters and transform; with the crop tool, the crop options;
// with a drawing tool, that tool's options; with an overlay selected, its properties.

import { state, emit, on, saveToolOpts, select, setTool } from './store.js';
import { el, colorRow, slider, selectEl, segmented, checkboxEl, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { describe, FONTS, bounds, loadFonts } from './objects.js';
import { ADJUST_GROUPS } from './doc.js';
import { curveEditor } from '../../shared/curves.js';
import { PRESETS } from './pixels.js';
import { renderDoc, FORMATS, formatFromMime } from './ops.js';
import { ASPECTS } from './viewer.js';
import { emptySlots } from './templates.js';

const TOOL_NAMES = {
  select: 'Select', hand: 'Hand', crop: 'Crop & rotate', text: 'Text', rect: 'Rectangle', ellipse: 'Ellipse',
  arrow: 'Arrow', pen: 'Draw', redact: 'Blur & pixelate', erase: 'Remove objects', refine: 'Refine cutout',
};

const TOOL_HELP = {
  text: 'Click on the photo to start typing. Click existing text to change it.',
  rect: 'Drag to draw. Hold Shift for a square.',
  ellipse: 'Drag to draw. Hold Shift for a circle.',
  arrow: 'Drag from the tail to the tip. Hold Shift to snap to 45°.',
  pen: 'Draw freehand on the photo.',
  redact: 'Drag a box over faces, number plates or anything private. The pixels are really scrambled in the saved file, not just covered.',
  erase: 'Paint over a person, a cable or a stain and press Remove. The area is filled in to match its surroundings. Small areas work best; for large ones, go step by step.',
  refine: 'Erase what is left of the background, or bring back parts of the subject that are missing.',
  crop: 'Drag the corners or edges, or drag inside the box to move it. Press Enter to apply, Escape to cancel.',
  straighten: 'Text, shapes and blur boxes turn with the photo.',
};

const ADJUST_LABELS = {
  exposure: ['Exposure', 'Change exposure', 'sun'], contrast: ['Contrast', 'Change contrast', 'grayscale'],
  saturation: ['Saturation', 'Change saturation', 'palette'], temperature: ['Temperature', 'Change temperature', 'sun'],
  highlights: ['Highlights', 'Change highlights', 'sun'], shadows: ['Shadows', 'Change shadows', 'sun'],
  vibrance: ['Vibrance', 'Change vibrance', 'palette'], tint: ['Tint', 'Change tint', 'palette'],
  clarity: ['Clarity', 'Change clarity', 'sparkle'], grain: ['Grain', 'Change grain', 'canvas'],
  sharpness: ['Sharpness', 'Change sharpness', 'sparkle'], vignette: ['Vignette', 'Change vignette', 'canvas'],
};

// Backgrounds behind a cutout or a design
const BACK_COLORS = ['#ffffff', '#f1f3f5', '#1f2328', '#ffd43b', '#fde8e4', '#d1fae5', '#dbeafe', '#e9d5ff', '#0d9488', '#e03131'];
const BACK_GRADIENTS = [['#fafafa', '#c9ced6', 90], ['#ffe4e6', '#fdba74', 90], ['#d1fae5', '#a7d8f0', 135], ['#dbeafe', '#818cf8', 135], ['#fde68a', '#f97316', 135], ['#f5d0fe', '#a855f7', 135], ['#0f172a', '#2563eb', 135], ['#1a1040', '#5b21b6', 100]];

export class Inspector {
  constructor(root, viewer, actions) {
    this.root = root; this.viewer = viewer; this.actions = actions;
    this.doc = null;
    on('selection', () => this.render());
    on('tool', () => this.render());
    on('editing', () => this.render());
    on('cropdraft', () => this.updateCropSize?.());
    on('exif', () => this.render());
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = e => { if (e.detail?.reason !== 'live' && !this.busy) this.render(); };
    doc?.addEventListener('change', this.onChange);
    this.render();
  }

  render() {
    const doc = this.doc;
    this.updateCropSize = null;
    if (!doc) { this.root.replaceChildren(); return; }
    const keepScroll = this.root.scrollTop;
    const found = state.selection && doc.findObject(state.selection.objId);
    if (found) this.renderObject(found.obj);
    else if (state.tool === 'crop') this.renderCrop();
    else if (!['select', 'hand'].includes(state.tool)) this.renderTool(state.tool === 'shape' ? state.sub.shape : state.tool);
    else this.renderPhoto();
    this.root.scrollTop = keepScroll;
  }

  section(title, ...children) { return el('section.insp-sec', title ? el('h3', t(title)) : null, ...children); }
  prop(label, control) { return el('div.prop', el('span.prop-label', t(label)), control); }
  title(text, ic, ...extra) { return el('div.insp-title', el('span', { html: icon(ic, 18) }), el('span', t(text)), el('div.grow'), ...extra); }

  /** A slider that previews live and records one undo step when released. */
  liveSlider(min, max, step, value, label, apply, fmt) {
    let before = null;
    return slider(min, max, step, value, (v, final) => {
      const doc = this.doc;
      if (!before) before = doc.snapshot();
      apply(v);
      if (final) { this.busy = true; doc.commitFrom(label, before); this.busy = false; before = null; }
      else doc.live();
    }, fmt);
  }

  // ─── Nothing selected: the photo ────────────────────────────────────────────

  renderPhoto() {
    const doc = this.doc;
    const a = doc.adjustments;
    const out = doc.outputSize;
    const fmt = formatFromMime(doc.mime);

    const presetGrid = el('div.presets');
    for (const [id, label] of PRESETS) {
      const active = id === 'auto' ? (a.filterPreset === 'none' && !!a.levels) : (a.filterPreset === id && (id !== 'none' || !a.levels));
      const c = el('canvas');
      const tile = el(`button.preset${active ? '.on' : ''}`, { type: 'button', onclick: () => this.actions.applyPreset(id) }, c, el('span', t(label)));
      presetGrid.append(tile);
      queueThumb(doc, id, c);
    }
    const design = !!doc.template;

    const sliders = ADJUST_GROUPS.flatMap(([group, keys]) => [el('h4.adj-group', t(group)), ...keys.map(k => {
      const [label, undoLabel] = ADJUST_LABELS[k];
      const min = ['sharpness', 'vignette', 'grain'].includes(k) ? 0 : -100;
      const row = this.liveSlider(min, 100, 1, a[k], undoLabel, v => { doc.adjustments[k] = v; }, v => (v > 0 && min < 0 ? `+${v}` : `${v}`));
      const lab = el('span.prop-label.resettable', { 'data-tip': 'Double-click to reset', ondblclick: () => this.actions.setAdjust(k, 0) }, t(label));
      row.firstChild.setAttribute('aria-label', t(label));
      row.firstChild.classList.add(`adj-${k}`);
      return el('div.prop.adj', lab, row);
    })]);
    let curveBefore = null;
    const curve = curveEditor({
      get: () => doc.adjustments.curve,
      histogram: () => histogram(doc),
      live: c => { curveBefore ||= doc.snapshot(); doc.adjustments.curve = c; doc.live(); },
      commit: c => { curveBefore ||= doc.snapshot(); doc.adjustments.curve = c; this.busy = true; doc.commitFrom('Change tone curve', curveBefore); this.busy = false; curveBefore = null; },
    });

    this.root.replaceChildren(
      this.title(design ? 'Design' : 'Photo', design ? 'templates' : 'photo'),
      ...(design ? this.designSections() : [this.cutoutSection()]),
      this.section('Filters', presetGrid,
        a.filterPreset === 'none' ? null : this.prop('Strength', this.liveSlider(5, 100, 5, a.filterStrength ?? 100, 'Change filter strength', v => { doc.adjustments.filterStrength = v; }, v => `${v} %`))),
      this.section('Adjust',
        el('div.row.gap.adj-head',
          el('button.btn.sm', { onclick: () => this.actions.autoEnhance() }, el('span', { html: icon('wand', 15) }), t('Auto-enhance')),
          el('div.grow'),
          el('button.link-btn', { onclick: () => this.actions.resetAdjustments(), disabled: !doc.hasAdjustments }, t('Reset'))),
        ...sliders),
      this.section('Tone curve', curve),
      this.section('Transform',
        el('div.quick.q4',
          qbtn('rotateLeft', 'Rotate left', () => this.actions.rotate(-1)),
          qbtn('rotateRight', 'Rotate right', () => this.actions.rotate(1)),
          qbtn('flipH', 'Flip horizontal', () => this.actions.flip(true)),
          qbtn('flipV', 'Flip vertical', () => this.actions.flip(false))),
        el('div.quick',
          qbtn('crop', 'Crop', () => setTool('crop'), true),
          qbtn('resize', 'Resize', () => this.actions.run('resize'), true))),
      this.section('Image',
        el('dl.info.small',
          design ? null : el('dt', t('Original')), design ? null : el('dd', `${doc.naturalWidth} × ${doc.naturalHeight} px`),
          el('dt', t('Output')), el('dd', `${out.w} × ${out.h} px`),
          doc.dpi ? el('dt', t('Print size')) : null, doc.dpi ? el('dd', printSize(doc)) : null,
          design ? null : el('dt', t('Format')), design ? null : el('dd', fmt ? FORMATS[fmt].label : (doc.mime.split('/')[1] || '?').toUpperCase()),
          design ? null : el('dt', t('File size')), design ? null : el('dd', formatBytes(doc.sourceBytes.length)),
          doc.gps ? el('dt', t('Location')) : null, doc.gps ? el('dd.warn-text', t('Included')) : null),
        el('div.quick',
          qbtn('compress', 'Compress', () => this.actions.run('compress'), true),
          qbtn('convert', 'Convert', () => this.actions.run('convert'), true),
          qbtn('watermark', 'Watermark', () => this.actions.run('watermark'), true),
          design ? null : qbtn('shield', 'Strip EXIF', () => this.actions.stripExif(), true))),
    );
  }

  // ─── Cutout, retouching and backgrounds ─────────────────────────────────────

  cutoutSection() {
    const doc = this.doc;
    if (!doc.cutout) {
      return this.section('Cut out & retouch', el('div.quick',
        qbtn('cutout', 'Remove background', () => this.actions.removeBackground(), true),
        qbtn('eraser', 'Remove objects', () => setTool('erase'), true)));
    }
    return el('div', this.section('Background', ...this.backdropControls(),
      checkboxEl('Shadow around the subject', !!doc.cutout.shadow, v => doc.change('Change shadow', () => { doc.cutout.shadow = v; })),
      el('div.quick',
        qbtn('pen', 'Refine cutout', () => setTool('refine'), true),
        qbtn('eraser', 'Remove objects', () => setTool('erase'), true),
        qbtn('history', 'Restore background', () => this.actions.restoreBackground(), true))));
  }

  /** None, colour, gradient, own picture, or the blurred photo itself. */
  backdropControls() {
    const doc = this.doc, b = doc.backdrop, set = v => this.actions.setBackdrop(v);
    const kinds = [['none', 'None'], ['color', 'Colour'], ['gradient', 'Gradient'], ...(doc.template ? [] : [['blur', 'Blur']]), ['image', 'Picture']];
    const pick = v => {
      if (v === 'none') set(null);
      if (v === 'color') set({ type: 'color', color: '#ffffff' });
      if (v === 'gradient') { const [from, to, angle] = BACK_GRADIENTS[2]; set({ type: 'gradient', from, to, angle }); }
      if (v === 'blur') set({ type: 'blur', amount: 0.4 });
      if (v === 'image') { this.render(); this.actions.backdropImage(); }
    };
    const out = [selectEl(kinds, b?.type || 'none', pick)];
    if (b?.type === 'color') out.push(colorRow(b.color, color => { this.busy = true; set({ type: 'color', color }); this.busy = false; }, { palette: BACK_COLORS }));
    if (b?.type === 'gradient') {
      out.push(el('div.grads', ...BACK_GRADIENTS.map(([from, to, angle]) => el(`button.grad${b.from === from && b.to === to ? '.on' : ''}`, { type: 'button', 'aria-label': `${from} ${to}`, style: { background: `linear-gradient(135deg, ${from}, ${to})` }, onclick: () => set({ type: 'gradient', from, to, angle }) }))));
    }
    if (b?.type === 'blur') out.push(this.prop('Strength', this.liveSlider(0.05, 1, 0.05, b.amount, 'Change background', v => { doc.backdrop = { ...doc.backdrop, amount: v }; }, v => `${Math.round(v * 100)} %`)));
    if (b?.type === 'image') out.push(el('button.btn.block', { onclick: () => this.actions.backdropImage() }, t('Choose another picture…')));
    return out;
  }

  designSections() {
    const doc = this.doc, out = [], empty = emptySlots(doc);
    const passport = doc.guide && doc.objects.find(o => o.type === 'image' && o.slot);
    if (empty.length) out.push(this.section(null, el('button.btn.primary.block', { onclick: () => this.actions.choosePhoto(empty[0].id) }, el('span', { html: icon('photo', 15) }), t(empty.length > 1 ? 'Choose photos…' : 'Choose photo…'))));
    if (passport?.asset) {
      out.push(this.section('Passport photo',
        el('p.insp-help.flush', t(doc.guide.max ? 'Drag the photo and set the zoom so that the head fills the oval, with crown and chin on the lines.' : 'Drag the photo and set the zoom.')),
        this.prop('Zoom', this.zoomSlider(passport)),
        el('button.btn.primary.block', { onclick: () => this.actions.printSheet() }, el('span', { html: icon('print', 15) }), t('Print sheet…'))));
    }
    if (doc.collage) {
      const pct = v => `${Math.round(v * 100)} %`;
      out.push(this.section('Collage',
        this.prop('Spacing', this.liveSlider(0, 0.1, 0.002, doc.collage.gap, 'Change spacing', v => { doc.collage.gap = v; this.actions.relayout(); }, v => `${(v * 100).toFixed(1)} %`)),
        this.prop('Round corners', this.liveSlider(0, 1, 0.02, doc.collage.radius, 'Change corners', v => { doc.collage.radius = v; this.actions.relayout(); }, pct))));
    }
    out.push(this.section('Background', ...this.backdropControls()));
    return out;
  }

  zoomSlider(o) {
    return this.liveSlider(o.fit === 'contain' ? 0.3 : 1, 4, 0.01, o.zoom || 1, 'Zoom photo', v => { o.zoom = v; }, v => `${Math.round(v * 100)} %`);
  }

  /** Controls of a picture or photo frame. */
  imageSections(o) {
    const doc = this.doc, set = (label, fn) => doc.change(label, fn);
    if (o.copy) return [];
    const pick = el('button.btn.block', { onclick: () => this.actions.choosePhoto(o.id) }, el('span', { html: icon('photo', 15) }), t(o.asset ? 'Replace photo…' : 'Choose photo…'));
    if (!o.asset) return [this.section('Photo', el('p.insp-help.flush', t('This frame is empty. Choose a photo, or drop one on it.')), pick)];
    const turn = dir => set(dir > 0 ? 'Rotate right' : 'Rotate left', () => { o.rot = (((o.rot || 0) + (!!o.flipH !== !!o.flipV ? -dir : dir) * 90) % 360 + 360) % 360; o.px = o.py = 0; });
    return [
      this.section('Photo', pick,
        o.slot ? el('p.insp-help.flush', t('Drag to choose the part that shows.')) : null,
        this.prop('Zoom', this.zoomSlider(o)),
        el('div.quick.q4',
          qbtn('rotateLeft', 'Rotate left', () => turn(-1)), qbtn('rotateRight', 'Rotate right', () => turn(1)),
          qbtn('flipH', 'Flip horizontal', () => set('Flip horizontal', () => { o.flipH = !o.flipH; o.px = -(o.px || 0); })),
          qbtn('flipV', 'Flip vertical', () => set('Flip vertical', () => { o.flipV = !o.flipV; o.py = -(o.py || 0); }))),
        el('div.quick', o.original
          ? qbtn('history', 'Restore background', () => this.actions.restorePicture(o.id), true)
          : qbtn('cutout', 'Remove background', () => this.actions.removeBackground(), true))),
      doc.guide ? null : this.section('Frame',
        o.polaroid ? null : this.prop('Shape', segmented([['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['arch', 'Arch']], o.shape || 'rect', v => set('Change shape', () => { o.shape = v; }))),
        o.polaroid || (o.shape && o.shape !== 'rect') ? null : this.prop('Round corners', this.liveSlider(0, 1, 0.02, o.radius || 0, 'Change corners', v => { o.radius = v; }, v => `${Math.round(v * 100)} %`)),
        this.prop('Tilt', this.liveSlider(-45, 45, 1, o.angle || 0, 'Tilt photo', v => { o.angle = v; }, v => `${v}°`)),
        checkboxEl('Drop shadow', !!o.shadow, v => set('Change shadow', () => { o.shadow = v; })),
        doc.template ? checkboxEl('Move the frame when dragging', !o.slot, v => set('Change frame', () => { o.slot = !v; })) : null),
    ];
  }

  // ─── Crop tool ──────────────────────────────────────────────────────────────

  renderCrop() {
    const v = this.viewer;
    const doc = this.doc;
    const sizeEl = el('div.crop-readout');
    this.updateCropSize = () => {
      const d = v.cropDraft;
      if (!d) return;
      const { W, H } = doc.oriented;
      sizeEl.textContent = `${Math.round(d.w * W * doc.scale.x)} × ${Math.round(d.h * H * doc.scale.y)} px`;
    };
    this.updateCropSize();
    const aspects = el('div.aspects', ...ASPECTS.map(([id, label]) => el(`button.aspect${state.cropAspect === id ? '.on' : ''}`, {
      type: 'button', onclick: () => { v.setCropAspect(id); this.render(); },
    }, aspectIcon(id, doc), el('span', t(label)))));
    const custom = /^\d+:\d+$/.test(state.cropAspect) ? state.cropAspect.split(':') : ['', ''];
    const [aw, ah] = custom.map((n, i) => el('input.input', { type: 'number', min: 1, max: 9999, step: 1, value: n, inputmode: 'numeric', 'aria-label': t(i ? 'Height' : 'Width') }));
    const setCustom = () => { const w = Math.round(+aw.value), h = Math.round(+ah.value); if (w > 0 && h > 0) { v.setCropAspect(`${w}:${h}`); this.render(); } };
    aw.addEventListener('change', setCustom); ah.addEventListener('change', setCustom);
    let from = null;
    const straighten = slider(-45, 45, 0.1, doc.straighten || 0, (value, final) => {
      from ||= doc.snapshot();
      doc.setStraighten(value, from);
      if (final) { this.busy = true; doc.commitFrom('Straighten', from, { reason: 'crop-rotate' }); this.busy = false; from = null; } else doc.live();
    }, n => `${(+n).toFixed(1)}°`);
    straighten.firstChild.setAttribute('aria-label', t('Straighten'));
    this.root.replaceChildren(...[
      this.title('Crop & rotate', 'crop'),
      el('p.insp-help', t(TOOL_HELP.crop)),
      this.section('Aspect ratio', aspects,
        el('div.row.gap.ratio-row', aw, el('span', ':'), ah, el('div.grow'),
          el('button.btn.sm', { type: 'button', onclick: () => { v.turnAspect(); this.render(); } }, el('span', { html: icon('rotateRight', 14) }), t('Turn')))),
      doc.template ? null : this.section('Straighten', straighten, el('p.insp-help.flush', t(TOOL_HELP.straighten))),
      this.section('Rotate & flip',
        el('div.quick.q4',
          qbtn('rotateLeft', 'Rotate left', () => this.actions.rotate(-1)),
          qbtn('rotateRight', 'Rotate right', () => this.actions.rotate(1)),
          qbtn('flipH', 'Flip horizontal', () => this.actions.flip(true)),
          qbtn('flipV', 'Flip vertical', () => this.actions.flip(false)))),
      this.section('Size', sizeEl),
      el('div.insp-actions',
        el('button.btn', { onclick: () => v.cropReset() }, t('Reset')),
        el('div.grow'),
        el('button.btn', { onclick: () => v.cropCancel() }, t('Cancel')),
        el('button.btn.primary', { onclick: () => v.cropApply() }, t('Apply'))),
    ].filter(Boolean));
  }

  // ─── Tool options ───────────────────────────────────────────────────────────

  renderTool(tool) {
    const key = tool === 'redact' ? 'redact' : tool;
    const opts = state.opts[key];
    const set = (k, v) => { opts[k] = v; saveToolOpts(); emit('toolopts'); };
    const body = [];
    if (opts) body.push(...this.styleControls(key, opts, (k, v) => set(k, v), true));
    this.root.replaceChildren(
      this.title(TOOL_NAMES[tool] || tool, { redact: 'pixelate', erase: 'eraser', refine: 'cutout' }[tool] || tool),
      TOOL_HELP[tool] ? el('p.insp-help', t(TOOL_HELP[tool])) : null,
      ...(body.length ? [this.section('Options', ...body)] : []),
    );
  }

  /** Controls shared by tool options and selected overlays. */
  styleControls(type, o, set, forTool = false) {
    const doc = this.doc;
    if (type === 'image') return [this.prop('Opacity', this.liveSlider(0.1, 1, 0.05, o.opacity ?? 1, 'Change opacity', v => { o.opacity = v; }, v => `${Math.round(v * 100)} %`))];
    const px = f => `${Math.max(1, Math.round(f * doc.unit * doc.scale.x))} px`;
    const live = (label, k, min, max, step, fmt) => (forTool
      ? slider(min, max, step, o[k], v => set(k, v), fmt)
      : this.liveSlider(min, max, step, o[k], label, v => { o[k] = v; if (o.type === 'text') o.h = bounds(o, doc).h; }, fmt));
    const out = [];
    switch (type) {
      case 'text':
        out.push(this.prop('Font', selectEl(FONTS.map(f => [f[0], f[1]]), o.font, async v => { await loadFonts([v]); set('font', v); })));
        out.push(this.prop('Size', live('Change size', 'size', 0.01, 0.3, 0.002, px)));
        out.push(el('div.row.gap',
          segmented([['b', 'Bold', 'bold']], o.bold ? 'b' : '', () => set('bold', !o.bold)),
          segmented([['i', 'Italic', 'italic']], o.italic ? 'i' : '', () => set('italic', !o.italic)),
          el('div.grow'),
          segmented([['left', 'Align left', 'alignLeft'], ['center', 'Centre', 'alignCenter'], ['right', 'Align right', 'alignRight']], o.align, v => set('align', v))));
        out.push(this.prop('Colour', colorRow(o.color, v => set('color', v))));
        out.push(this.prop('Outline', colorRow(o.outline, v => set('outline', v), { allowNone: true })));
        out.push(this.prop('Background (callout)', colorRow(o.bg, v => set('bg', v), { allowNone: true })));
        out.push(checkboxEl('Drop shadow', !!o.shadow, v => set('shadow', v)));
        break;
      case 'rect':
      case 'ellipse':
        out.push(this.prop('Outline', colorRow(o.stroke, v => set('stroke', v), { allowNone: true })));
        out.push(this.prop('Fill', colorRow(o.fill, v => set('fill', v), { allowNone: true })));
        out.push(this.prop('Line width', live('Change line width', 'width', 0.001, 0.05, 0.001, px)));
        break;
      case 'arrow':
      case 'pen':
        out.push(this.prop('Colour', colorRow(o.stroke, v => set('stroke', v))));
        out.push(this.prop('Line width', live('Change line width', 'width', 0.001, 0.05, 0.001, px)));
        break;
      case 'redact':
        out.push(this.prop('Effect', segmented([['redactPixelate', 'Pixelate'], ['redactBlur', 'Blur']], o.mode, v => set('mode', v))));
        out.push(this.prop('Strength', slider(0.1, 1, 0.05, o.strength, v => set('strength', v), v => `${Math.round(v * 100)} %`)));
        break;
      case 'redactBlur':
      case 'redactPixelate':
        out.push(this.prop('Effect', segmented([['redactPixelate', 'Pixelate'], ['redactBlur', 'Blur']], o.type, v => set('type', v))));
        out.push(this.prop('Strength', live('Change strength', 'strength', 0.1, 1, 0.05, v => `${Math.round(v * 100)} %`)));
        break;
    }
    if (!forTool && 'opacity' in o && !o.type.startsWith('redact')) out.push(this.prop('Opacity', live('Change opacity', 'opacity', 0.1, 1, 0.05, v => `${Math.round(v * 100)} %`)));
    else if (forTool && 'opacity' in o) out.push(this.prop('Opacity', slider(0.1, 1, 0.05, o.opacity, v => set('opacity', v), v => `${Math.round(v * 100)} %`)));
    return out;
  }

  // ─── Selected overlay ───────────────────────────────────────────────────────

  renderObject(o) {
    const doc = this.doc;
    const set = (k, v) => {
      this.busy = true;
      doc.change(`Change ${k === 'type' ? 'effect' : 'style'}`, () => { o[k] = v; if (o.type === 'text') o.h = bounds(o, doc).h; });
      this.busy = false;
      state.opts[o.type.startsWith('redact') ? 'redact' : o.type] && remember(o, k, v);
      this.render();
    };
    const head = this.title(describe(o), iconFor(o),
      el('button.icon-btn.sm', { 'data-tip': 'Duplicate', 'data-key': 'Mod+D', html: icon('duplicate', 16), onclick: () => this.actions.duplicateObject() }),
      el('button.icon-btn.sm', { 'data-tip': 'Delete', 'data-key': 'Delete', html: icon('trash', 16), onclick: () => this.actions.deleteObject(o.id) }));
    if (o.type === 'watermark') return this.renderWatermark(o, head);
    const parts = [head];
    if (o.type === 'image') parts.push(...this.imageSections(o).filter(Boolean));
    if (o.type === 'text') {
      parts.push(this.section('Text',
        el('button.btn.block', { onclick: () => this.viewer.startEditing(o.id) }, el('span', { html: icon('text', 15) }), t('Edit text'))));
    }
    if (o.type !== 'image' || (o.asset && !doc.guide)) parts.push(this.section('Style', ...this.styleControls(o.type, o, set)));
    if (!(doc.guide && o.slot)) parts.push(this.section('Arrange',
      el('div.quick',
        qbtn('bringFront', 'Bring to front', () => this.actions.arrange('front'), true),
        qbtn('sendBack', 'Send to back', () => this.actions.arrange('back'), true))));
    this.root.replaceChildren(...parts);
  }

  renderWatermark(o, head) {
    const doc = this.doc;
    const set = (k, v, label = 'Change watermark') => { this.busy = true; doc.change(label, () => { o[k] = v; }); this.busy = false; this.render(); };
    const textInput = el('input.input', { value: o.text || '', placeholder: t('© Your name') });
    let before = null;
    textInput.addEventListener('input', () => { before ||= doc.snapshot(); o.text = textInput.value; doc.live(); });
    textInput.addEventListener('change', () => { if (before) { doc.commitFrom('Change watermark', before); before = null; } });
    const posGrid = el('div.pos-grid', ...['tl', 'tc', 'tr', 'cl', 'cc', 'cr', 'bl', 'bc', 'br'].map(p => el('button', {
      type: 'button', 'aria-pressed': String(!o.tiled && (o.pos || 'br') === p), 'aria-label': p, onclick: () => { this.busy = true; doc.change('Move watermark', () => { o.pos = p; o.tiled = false; }); this.busy = false; this.render(); },
    })));
    this.root.replaceChildren(head,
      this.section('Watermark',
        o.asset ? null : this.prop('Text', textInput),
        o.asset ? null : this.prop('Colour', colorRow(o.color, v => set('color', v))),
        this.prop('Size', this.liveSlider(0.02, 0.25, 0.005, o.size, 'Change watermark', v => { o.size = v; }, v => `${Math.round(v * 100)} %`)),
        this.prop('Opacity', this.liveSlider(0.05, 1, 0.05, o.opacity, 'Change watermark', v => { o.opacity = v; }, v => `${Math.round(v * 100)} %`)),
        this.prop('Angle', this.liveSlider(-90, 90, 1, o.angle || 0, 'Change watermark', v => { o.angle = v; }, v => `${v}°`)),
        this.prop('Placement', el('div.row.gap', posGrid, checkboxEl('Tile across the photo', !!o.tiled, v => set('tiled', v))))));
  }
}

function remember(o, k, v) {
  const key = o.type.startsWith('redact') ? 'redact' : o.type;
  const opts = state.opts[key];
  if (!opts) return;
  if (key === 'redact' && k === 'type') opts.mode = v;
  else if (k in opts) opts[k] = v;
  saveToolOpts();
}

function iconFor(o) {
  return { image: 'photo', text: 'text', rect: 'rect', ellipse: 'ellipse', arrow: 'arrow', pen: 'pen', redactBlur: 'blur', redactPixelate: 'pixelate', watermark: 'watermark' }[o.type] || 'layers';
}

function qbtn(ic, label, fn, withLabel = false) {
  return el('button.quick-btn', { type: 'button', 'data-tip': withLabel ? null : label, 'aria-label': t(label), onclick: fn },
    el('span', { html: icon(ic, 20) }), withLabel ? el('span', t(label)) : null);
}

/** Real size on paper, for documents with a print resolution. */
function printSize(doc) {
  const c = doc.cropPx(), mm = v => (v / doc.dpi * 25.4).toFixed(1).replace(/\.0$/, '');
  return `${mm(c.w)} × ${mm(c.h)} mm`;
}

function aspectIcon(id, doc) {
  let r = 1;
  if (id === 'free') return el('span.asp-ic', { html: icon('crop', 18) });
  if (id === 'orig') { const { W, H } = doc.oriented; r = W / H; } else { const [a, b] = id.split(':').map(Number); r = a / b; }
  const w = r >= 1 ? 18 : 18 * r, h = r >= 1 ? 18 / r : 18;
  return el('span.asp-ic', el('i', { style: { width: `${w}px`, height: `${h}px` } }));
}

/** How often each brightness occurs, before the curves are applied: 64 steps for the whole and each channel. */
function histogram(doc) {
  const keep = doc.adjustments, s = doc.outputSize, k = Math.min(1, 160 / Math.max(s.w, s.h));
  const key = JSON.stringify([{ ...keep, curve: null }, doc.crop, doc.straighten, doc.patches.length, !!doc.cutout, doc.rotation]);
  if (doc.histogram?.key === key) return doc.histogram.counts;
  doc.adjustments = { ...keep, curve: null };
  try {
    const c = renderDoc(doc, { width: s.w * k, height: s.h * k, overlays: !!doc.template });
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    const counts = { rgb: new Uint32Array(64), r: new Uint32Array(64), g: new Uint32Array(64), b: new Uint32Array(64) };
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      counts.r[data[i] >> 2]++; counts.g[data[i + 1] >> 2]++; counts.b[data[i + 2] >> 2]++;
      counts.rgb[(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) >> 2]++;
    }
    doc.histogram = { key, counts };
    return counts;
  } catch { return null; } finally { doc.adjustments = keep; }
}

// Filter preview tiles are rendered one per frame so the panel appears instantly
const thumbQueue = [];
let thumbBusy = false;
function queueThumb(doc, preset, canvas) {
  thumbQueue.push({ doc, preset, canvas });
  if (!thumbBusy) pumpThumbs();
}
function pumpThumbs() {
  const job = thumbQueue.shift();
  if (!job) { thumbBusy = false; return; }
  thumbBusy = true;
  requestAnimationFrame(() => {
    try {
      const { doc, preset, canvas } = job;
      if (canvas.isConnected) {
        const s = doc.outputSize;
        const k = 120 / Math.max(s.w, s.h);
        const keep = doc.adjustments;
        const adj = { ...keep, filterPreset: preset === 'auto' ? 'none' : preset, filterStrength: 100 };
        if (preset === 'none') Object.assign(adj, { levels: null });
        if (preset === 'auto') Object.assign(adj, doc.autoParams || {});
        doc.adjustments = adj;
        try { renderDoc(doc, { width: s.w * k, height: s.h * k, overlays: !!doc.template, canvas }); } finally { doc.adjustments = keep; }
      }
    } catch { /* ignore */ }
    pumpThumbs();
  });
}
