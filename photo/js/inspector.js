// inspector.js
// Right-hand properties panel. With nothing selected it shows the photo's
// adjustments, filters and transform; with the crop tool, the crop options;
// with a drawing tool, that tool's options; with an overlay selected, its properties.

import { state, emit, on, saveToolOpts, select, setTool } from './store.js';
import { el, colorRow, slider, selectEl, segmented, checkboxEl, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { describe, FONTS, bounds } from './objects.js';
import { ADJUST_KEYS } from './doc.js';
import { PRESETS } from './pixels.js';
import { renderDoc, FORMATS, formatFromMime } from './ops.js';
import { ASPECTS } from './viewer.js';

const TOOL_NAMES = {
  select: 'Select', hand: 'Hand', crop: 'Crop & rotate', text: 'Text', rect: 'Rectangle', ellipse: 'Ellipse',
  arrow: 'Arrow', pen: 'Draw', redact: 'Blur & pixelate',
};

const TOOL_HELP = {
  text: 'Click on the photo to start typing. Click existing text to change it.',
  rect: 'Drag to draw. Hold Shift for a square.',
  ellipse: 'Drag to draw. Hold Shift for a circle.',
  arrow: 'Drag from the tail to the tip. Hold Shift to snap to 45°.',
  pen: 'Draw freehand on the photo.',
  redact: 'Drag a box over faces, number plates or anything private. The pixels are really scrambled in the saved file, not just covered.',
  crop: 'Drag the corners or edges, or drag inside the box to move it. Press Enter to apply, Escape to cancel.',
};

const ADJUST_LABELS = {
  exposure: ['Exposure', 'Change exposure', 'sun'], contrast: ['Contrast', 'Change contrast', 'grayscale'],
  saturation: ['Saturation', 'Change saturation', 'palette'], temperature: ['Temperature', 'Change temperature', 'sun'],
  sharpness: ['Sharpness', 'Change sharpness', 'sparkle'], vignette: ['Vignette', 'Change vignette', 'canvas'],
};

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

    const sliders = ADJUST_KEYS.map(k => {
      const [label, undoLabel] = ADJUST_LABELS[k];
      const min = k === 'sharpness' || k === 'vignette' ? 0 : -100;
      const row = this.liveSlider(min, 100, 1, a[k], undoLabel, v => { doc.adjustments[k] = v; }, v => (v > 0 && min < 0 ? `+${v}` : `${v}`));
      const lab = el('span.prop-label.resettable', { 'data-tip': 'Double-click to reset', ondblclick: () => this.actions.setAdjust(k, 0) }, t(label));
      return el('div.prop.adj', lab, row);
    });

    this.root.replaceChildren(
      this.title('Photo', 'photo'),
      this.section('Filters', presetGrid),
      this.section('Adjust',
        el('div.row.gap.adj-head',
          el('button.btn.sm', { onclick: () => this.actions.autoEnhance() }, el('span', { html: icon('wand', 15) }), t('Auto-enhance')),
          el('div.grow'),
          el('button.link-btn', { onclick: () => this.actions.resetAdjustments(), disabled: !doc.hasAdjustments }, t('Reset'))),
        ...sliders),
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
          el('dt', t('Original')), el('dd', `${doc.naturalWidth} × ${doc.naturalHeight} px`),
          el('dt', t('Output')), el('dd', `${out.w} × ${out.h} px`),
          el('dt', t('Format')), el('dd', fmt ? FORMATS[fmt].label : (doc.mime.split('/')[1] || '?').toUpperCase()),
          el('dt', t('File size')), el('dd', formatBytes(doc.sourceBytes.length)),
          doc.gps ? el('dt', t('Location')) : null, doc.gps ? el('dd.warn-text', t('Included')) : null),
        el('div.quick',
          qbtn('compress', 'Compress', () => this.actions.run('compress'), true),
          qbtn('convert', 'Convert', () => this.actions.run('convert'), true),
          qbtn('watermark', 'Watermark', () => this.actions.run('watermark'), true),
          qbtn('shield', 'Strip EXIF', () => this.actions.stripExif(), true))),
    );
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
    this.root.replaceChildren(
      this.title('Crop & rotate', 'crop'),
      el('p.insp-help', t(TOOL_HELP.crop)),
      this.section('Aspect ratio', aspects),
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
    );
  }

  // ─── Tool options ───────────────────────────────────────────────────────────

  renderTool(tool) {
    const key = tool === 'redact' ? 'redact' : tool;
    const opts = state.opts[key];
    const set = (k, v) => { opts[k] = v; saveToolOpts(); emit('toolopts'); };
    const body = [];
    if (opts) body.push(...this.styleControls(key, opts, (k, v) => set(k, v), true));
    this.root.replaceChildren(
      this.title(TOOL_NAMES[tool] || tool, tool === 'redact' ? 'pixelate' : tool),
      TOOL_HELP[tool] ? el('p.insp-help', t(TOOL_HELP[tool])) : null,
      body.length ? this.section('Options', ...body) : null,
    );
  }

  /** Controls shared by tool options and selected overlays. */
  styleControls(type, o, set, forTool = false) {
    const doc = this.doc;
    const px = f => `${Math.max(1, Math.round(f * doc.unit * doc.scale.x))} px`;
    const live = (label, k, min, max, step, fmt) => (forTool
      ? slider(min, max, step, o[k], v => set(k, v), fmt)
      : this.liveSlider(min, max, step, o[k], label, v => { o[k] = v; if (o.type === 'text') o.h = bounds(o, doc).h; }, fmt));
    const out = [];
    switch (type) {
      case 'text':
        out.push(this.prop('Font', selectEl(FONTS.map(f => [f[0], f[1]]), o.font, v => set('font', v))));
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
    if (o.type === 'text') {
      parts.push(this.section('Text',
        el('button.btn.block', { onclick: () => this.viewer.startEditing(o.id) }, el('span', { html: icon('text', 15) }), t('Edit text'))));
    }
    parts.push(this.section('Style', ...this.styleControls(o.type, o, set)));
    parts.push(this.section('Arrange',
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
  return { text: 'text', rect: 'rect', ellipse: 'ellipse', arrow: 'arrow', pen: 'pen', redactBlur: 'blur', redactPixelate: 'pixelate', watermark: 'watermark' }[o.type] || 'layers';
}

function qbtn(ic, label, fn, withLabel = false) {
  return el('button.quick-btn', { type: 'button', 'data-tip': withLabel ? null : label, 'aria-label': t(label), onclick: fn },
    el('span', { html: icon(ic, 20) }), withLabel ? el('span', t(label)) : null);
}

function aspectIcon(id, doc) {
  let r = 1;
  if (id === 'free') return el('span.asp-ic', { html: icon('crop', 18) });
  if (id === 'orig') { const { W, H } = doc.oriented; r = W / H; } else { const [a, b] = id.split(':').map(Number); r = a / b; }
  const w = r >= 1 ? 18 : 18 * r, h = r >= 1 ? 18 / r : 18;
  return el('span.asp-ic', el('i', { style: { width: `${w}px`, height: `${h}px` } }));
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
        const adj = { ...keep, filterPreset: preset === 'auto' ? 'none' : preset };
        if (preset === 'none') Object.assign(adj, { levels: null });
        if (preset === 'auto') Object.assign(adj, doc.autoParams || {});
        doc.adjustments = adj;
        try { renderDoc(doc, { width: s.w * k, height: s.h * k, overlays: false, canvas }); } finally { doc.adjustments = keep; }
      }
    } catch { /* ignore */ }
    pumpThumbs();
  });
}
