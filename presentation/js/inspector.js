// inspector.js
// Right panel. With nothing selected: the slide (layout, background, transition,
// visibility) and the deck (aspect ratio, theme). With objects selected: position
// and size, alignment and order, typography, fill, outline and shadow, plus the
// table editor and the chart data editor.

import { state, emit, on } from './store.js';
import { el, selectEl, plainSelect, segmented, checkboxEl, slider } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { LAYOUTS } from './layouts.js';
import { FONTS, THEME_KEYS, resolveColor } from './themes.js';
import { SHAPES } from './shapes.js';
import { EFFECTS, STARTS, animated } from './anim.js';
import { CHART_TYPES, PALETTES } from './charts.js';
import { mediaUrl, getMedia, frameOf } from './media.js';

export const FONT_SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 72, 88, 96];
const EXTRA_COLORS = ['#ffffff', '#000000', '#64748b', '#dc2626', '#f97316', '#eab308', '#16a34a', '#0ea5e9', '#2563eb', '#7c3aed', '#db2777'];
const THEME_NAMES = { bg: 'Background', surface: 'Surface', text: 'Text', muted: 'Muted', accent: 'Accent', accent2: 'Accent 2' };

export class Inspector {
  constructor(root, viewer, actions) {
    this.root = root; this.viewer = viewer; this.actions = actions;
    this.doc = null;
    on('selection', () => this.schedule());
    on('slide', () => this.schedule());
    on('editing', () => this.schedule());
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = e => { if (!e.detail?.fromEdit || e.detail?.merge?.startsWith('notes')) this.schedule(); };
    doc?.addEventListener('change', this.onChange);
    this.render();
  }

  schedule() {
    if (this.pending) return;
    this.pending = requestAnimationFrame(() => { this.pending = 0; this.render(); });
  }

  section(title, ...children) { return el('section.insp-sec', title ? el('h3', t(title)) : null, ...children); }
  tog(ic, tip, fn, on = false, key) {
    const b = el('button.tog', { type: 'button', 'data-tip': tip, 'data-key': key || null, 'aria-label': t(tip), 'aria-pressed': String(!!on), html: icon(ic, 16) });
    b.addEventListener('pointerdown', e => e.preventDefault()); // keep the text selection while editing
    b.addEventListener('click', fn);
    return b;
  }

  render() {
    const d = this.doc;
    if (!d) { this.root.replaceChildren(); return; }
    const ae = document.activeElement;
    if (this.root.contains(ae) && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName) && this.lastKey === this.key()) return;
    this.lastKey = this.key();
    const scroll = this.root.querySelector('.insp-scroll')?.scrollTop || 0;
    const sel = d.selected;
    const body = sel.length ? this.objectPanel(sel) : this.slidePanel();
    const title = sel.length ? (sel.length > 1 ? t('{n} objects', { n: sel.length }) : t(typeName(sel[0]))) : `${t('Slide')} ${d.slideIndex + 1}`;
    const head = el('div.insp-title', el('span', title), el('div.grow'),
      el('button.icon-btn.sm.m-only', { 'data-tip': 'Close', 'aria-label': t('Close'), html: icon('close', 16), onclick: () => emit('close-sheets') }));
    const sc = el('div.insp-scroll', ...body);
    this.root.replaceChildren(head, sc);
    sc.scrollTop = scroll;
  }

  key() { const d = this.doc; return d ? `${d.slideId}|${d.selection.join(',')}` : ''; }

  /** Colour swatches: theme colours first (so they follow theme changes), then fixed colours. */
  colors(value, onChange, { none = false } = {}) {
    const theme = this.doc.theme;
    const wrap = el('div.swatches');
    const mark = v => wrap.querySelectorAll('.sw').forEach(s => s.classList.toggle('on', s.dataset.v === String(v)));
    if (none) wrap.append(el('button.sw.none', { type: 'button', 'data-v': 'null', 'data-tip': 'No colour', onclick: () => { mark(null); onChange(null); } }));
    for (const k of THEME_KEYS) wrap.append(el('button.sw.theme', { type: 'button', 'data-v': k, 'data-tip': THEME_NAMES[k], style: { '--c': theme.colors[k] }, onclick: () => { mark(k); onChange(k); } }));
    wrap.append(el('span.sw-sep'));
    for (const c of EXTRA_COLORS) wrap.append(el('button.sw', { type: 'button', 'data-v': c, 'aria-label': c, style: { '--c': c }, onclick: () => { mark(c); onChange(c); } }));
    const cur = resolveColor(value, theme);
    const custom = el('input.sw-custom', { type: 'color', value: cur && /^#[0-9a-f]{6}$/i.test(cur) ? cur : '#000000', 'data-tip': 'Custom colour' });
    custom.addEventListener('change', () => { mark(custom.value); onChange(custom.value); });
    wrap.append(custom);
    mark(value ?? null);
    return wrap;
  }

  // ─── Slide ─────────────────────────────────────────────────────────────────

  slidePanel() {
    const d = this.doc, s = d.slide, a = this.actions;
    const bg = s.background;
    const bgType = bg?.type || 'theme';
    const bgCtl = [];
    if (bgType === 'color') bgCtl.push(this.colors(bg.color, c => a.setBackground({ type: 'color', color: c || 'bg' })));
    if (bgType === 'gradient') bgCtl.push(
      el('div.field', el('span.field-label', t('From')), this.colors(bg.from, c => a.setBackground({ ...bg, from: c }))),
      el('div.field', el('span.field-label', t('To')), this.colors(bg.to, c => a.setBackground({ ...bg, to: c }))),
      el('div.field', el('span.field-label', t('Angle')), slider(0, 360, 15, bg.angle ?? 135, (v, done) => done && a.setBackground({ ...bg, angle: v }), v => `${v}°`)));
    if (bgType === 'image') bgCtl.push(el('div.bg-img', { style: { backgroundImage: `url("${bg.src}")` } }), el('button.btn.sm', { onclick: () => a.pickBackgroundImage() }, t('Replace image…')));
    return [
      this.section('Layout', selectEl(LAYOUTS.map(l => [l.id, l.name]), s.layout, v => a.applyLayout(v))),
      this.section('Background',
        segmented([['theme', 'Theme'], ['color', 'Colour'], ['gradient', 'Gradient'], ['image', 'Image']], bgType, v => {
          if (v === 'theme') a.setBackground(null);
          if (v === 'color') a.setBackground({ type: 'color', color: 'surface' });
          if (v === 'gradient') a.setBackground({ type: 'gradient', from: 'accent', to: 'accent2', angle: 135 });
          if (v === 'image') a.pickBackgroundImage();
        }),
        ...bgCtl,
        el('button.link-btn', { onclick: () => a.backgroundToAll() }, t('Apply background to all slides'))),
      this.section('Transition',
        selectEl([['none', 'None'], ['fade', 'Fade'], ['slide', 'Slide'], ['zoom', 'Zoom']], s.transition || 'none', v => a.setTransition(v)),
        el('button.link-btn', { onclick: () => a.setTransition(s.transition || 'none', d.slides.map(x => x.id)) }, t('Apply to all slides'))),
      this.section('Visibility', checkboxEl('Hide in the slideshow', !!s.hidden, () => a.toggleHidden(s.id))),
      this.section('Presentation',
        el('div.field', el('span.field-label', t('Slide size')), segmented([['16:9', 'Widescreen 16:9'], ['4:3', 'Standard 4:3']], d.aspect, v => a.setAspect(v))),
        el('div.field', el('span.field-label', t('Theme')), el('div.theme-pill', el('span.th-dots', ...['accent', 'accent2', 'text', 'bg'].map(k => el('i', { style: { background: d.theme.colors[k] } }))), el('span', t(d.theme.name)))),
        el('button.btn.block', { onclick: () => a.footerDialog() }, el('span', { html: icon('listNumber', 16) }), t('Slide numbers & footer…')),
        el('button.btn.block', { onclick: () => a.brandDialog() }, el('span', { html: icon('palette', 16) }), t('Theme & brand colours…'))),
      this.section('Speaker notes', this.notesBox()),
    ];
  }

  notesBox() {
    const d = this.doc, s = d.slide;
    const ta = el('textarea.input.notes-ta', { rows: 4, placeholder: t('Click to add speaker notes') });
    ta.value = s.notes || '';
    ta.addEventListener('input', () => d.change('Edit notes', () => { s.notes = ta.value; }, { merge: `notes-${s.id}`, fromEdit: true }));
    ta.addEventListener('change', () => this.viewer.render());
    return ta;
  }

  // ─── Objects ───────────────────────────────────────────────────────────────

  objectPanel(sel) {
    const d = this.doc, a = this.actions;
    const one = sel.length === 1 ? sel[0] : null;
    const { w: W, h: H } = d.size;
    const out = [];
    // Position & size (design pixels)
    if (one) {
      const num = (label, v, set) => {
        const i = el('input.input.sm', { type: 'number', value: Math.round(v), step: 1, 'aria-label': t(label) });
        i.addEventListener('change', () => { if (i.value !== '') set(+i.value); });
        return el('label.xy', el('span', label), i);
      };
      const isLine = one.type === 'shape' && (one.shape === 'line' || one.shape === 'arrow');
      out.push(this.section('Position & size',
        el('div.xywh',
          num('X', one.x * W, v => a.patch({ x: v / W }, 'Move')),
          num('Y', one.y * H, v => a.patch({ y: v / H }, 'Move')),
          num('W', one.w * W, v => a.resizeTo(Math.max(1, v) / W, null)),
          num('H', one.h * H, v => a.resizeTo(null, Math.max(isLine ? 0 : 1, v) / H))),
        isLine ? null : el('div.field', el('span.field-label', t('Rotation')), slider(0, 359, 1, one.rot || 0, (v, done) => a.patch({ rot: v }, 'Rotate', !done), v => `${v}°`)),
        one.type === 'image' || one.type === 'chart' ? null : null));
    }
    // Arrange
    out.push(this.section(sel.length > 1 ? 'Align objects' : 'Align to slide',
      el('div.tog-row',
        this.tog('alignObjLeft', 'Align left', () => a.align('left')),
        this.tog('alignObjCenter', 'Align centre', () => a.align('center')),
        this.tog('alignObjRight', 'Align right', () => a.align('right')),
        el('span.tog-gap'),
        this.tog('alignObjTop', 'Align top', () => a.align('top')),
        this.tog('alignObjMiddle', 'Align middle', () => a.align('middle')),
        this.tog('alignObjBottom', 'Align bottom', () => a.align('bottom'))),
      sel.length > 1 || one?.group ? el('div.tog-row',
        el('button.btn.sm', { disabled: d.units(d.selection).length < 2, onclick: () => a.group() }, el('span', { html: icon('group', 14) }), t('Group')),
        el('button.btn.sm', { disabled: !sel.some(o => o.group), onclick: () => a.ungroup() }, el('span', { html: icon('ungroup', 14) }), t('Ungroup'))) : null,
      sel.length > 2 ? el('div.tog-row',
        this.tog('distributeH', 'Distribute horizontally', () => a.distribute('h')),
        this.tog('distributeV', 'Distribute vertically', () => a.distribute('v'))) : null,
      el('div.tog-row',
        this.tog('bringFront', 'Bring to front', () => a.zOrder('front'), false, 'Mod+Shift+]'),
        this.tog('bringForward', 'Bring forward', () => a.zOrder('forward'), false, 'Mod+]'),
        this.tog('sendBackward', 'Send backward', () => a.zOrder('backward'), false, 'Mod+['),
        this.tog('sendBack', 'Send to back', () => a.zOrder('back'), false, 'Mod+Shift+['),
        el('span.tog-gap'),
        this.tog('duplicate', 'Duplicate', () => a.duplicate(), false, 'Mod+D'),
        this.tog('trash', 'Delete', () => a.deleteObjects(), false, 'Delete'))));

    const texty = sel.filter(o => o.type === 'text' || (o.type === 'shape' && o.shape !== 'line' && o.shape !== 'arrow'));
    if (texty.length === sel.length) out.push(this.typography(sel));
    if (one?.type === 'table') out.push(...this.tableEditor(one));
    if (one?.type === 'chart') out.push(...this.chartEditor(one));
    if (one?.type === 'image') out.push(this.section('Image',
      el('div.field', el('span.field-label', t('Fit')), segmented([['cover', 'Fill box'], ['contain', 'Fit inside'], ['fill', 'Stretch']], one.fit || 'cover', v => a.patch({ fit: v }, 'Image fit'))),
      el('button.btn.sm', { onclick: () => emit('insert', { kind: 'image', replace: one.id }) }, el('span', { html: icon('image', 14) }), t('Replace image…'))));
    if (one?.type === 'video') out.push(...this.videoPanel(one));
    out.push(this.appearance(sel), this.animation(sel));
    return out;
  }

  // ─── Animation ─────────────────────────────────────────────────────────────

  animation(sel) {
    const a = this.actions, an = sel[0].anim, texts = sel.filter(o => o.paras && o.paras.length > 1);
    return this.section('Animation',
      selectEl(EFFECTS, an?.type || 'none', v => a.setAnim({ type: v })),
      an ? el('div.field', el('span.field-label', t('Start')), selectEl(STARTS, an.start || 'click', v => a.setAnim({ start: v }))) : null,
      an && texts.length ? checkboxEl('One paragraph at a time', texts[0].anim?.by === 'para', v => a.setAnim({ by: v ? 'para' : null })) : null,
      an ? this.animOrder() : null);
  }

  /** The slide's effects in playing order, to rearrange and try out. */
  animOrder() {
    const a = this.actions, d = this.doc, list = animated(d.slide);
    let click = 0;
    return el('div.anim-list',
      ...list.map((o, i) => {
        const text = (o.paras || []).map(p => p.runs.map(r => r.t).join('')).join(' ').trim();
        return el(`div.anim-item${d.selection.includes(o.id) ? '.on' : ''}`,
          el('span.anim-n', o.anim.start === 'click' ? String(++click) : ''),
          el('button.anim-name', { type: 'button', onclick: () => d.select(d.withGroups([o.id])) }, text || t(typeName(o))),
          el('button.icon-btn.sm', { type: 'button', 'aria-label': t('Move up'), 'data-tip': 'Move up', disabled: i === 0, html: icon('chevronUp', 14), onclick: () => a.moveAnim(o.id, -1) }),
          el('button.icon-btn.sm', { type: 'button', 'aria-label': t('Move down'), 'data-tip': 'Move down', disabled: i === list.length - 1, html: icon('chevronDown', 14), onclick: () => a.moveAnim(o.id, 1) }));
      }),
      el('button.btn.sm', { type: 'button', onclick: () => a.presentFrom(d.slideIndex) }, el('span', { html: icon('present', 14) }), t('Try it in the slideshow')));
  }

  // ─── Video ─────────────────────────────────────────────────────────────────

  /** One player per video, kept across redraws so it stays at the same moment. */
  clip(o) {
    if (this.clipFor !== o.media) {
      this.clipNode?.pause();
      this.clipFor = o.media;
      this.clipNode = el('video.vid-clip', { controls: true, playsInline: true, preload: 'metadata', src: mediaUrl(o.media) });
    }
    return this.clipNode;
  }

  videoPanel(o) {
    const a = this.actions;
    const replace = el('button.btn.sm', { onclick: () => emit('insert', { kind: 'video', replace: o.id }) }, el('span', { html: icon('video', 14) }), t('Replace video…'));
    const playback = [
      el('div.field', el('span.field-label', t('Start in the slideshow')), segmented([['click', 'On click'], ['auto', 'Automatically']], o.play || 'click', v => a.patch({ play: v }, 'Video playback'))),
      el('div.check-col',
        checkboxEl('Repeat until the next slide', !!o.loop, v => a.patch({ loop: v }, 'Video playback')),
        checkboxEl('No sound', !!o.muted, v => a.patch({ muted: v }, 'Video playback'))),
    ];
    if (!o.playable || !mediaUrl(o.media)) return [this.section('Video',
      el('p.dlg-hint', t('This browser cannot play this video. It stays in the file, and PowerPoint can still play it.')), ...playback, replace)];

    const clip = this.clip(o);
    const end = o.end || o.dur;
    const round = v => Math.round(v * 100) / 100;
    const setTrim = (from, to) => {
      from = Math.max(0, Math.min(round(from), o.dur - 0.1)); to = Math.min(o.dur, round(to));
      if (to - from < 0.1) { emit('status', t('The end must come after the start.')); this.render(); return; }
      a.patch({ start: from, end: to >= o.dur - 0.02 ? null : to }, 'Trim video');
    };
    const num = (label, v, set) => {
      const i = el('input.input.sm', { type: 'number', min: 0, max: round(o.dur), step: 0.1, value: round(v), 'aria-label': t(label) });
      i.addEventListener('change', () => { if (i.value !== '') { i.blur(); set(+i.value); } });
      return el('label.field', el('span.field-label', t(label)), i);
    };
    const crop = { x: 0.5, y: 0.5, zoom: 1, ...o.crop };
    const cropSlider = (label, key, min, max, k, fmt) => el('div.field', el('span.field-label', t(label)),
      slider(min, max, 1, Math.round(crop[key] * k), (v, done) => { crop[key] = v / k; a.patch({ crop: { ...crop } }, 'Crop video', !done); }, fmt));
    return [
      this.section('Video', clip,
        el('div.row2', num('Start (seconds)', o.start || 0, v => setTrim(v, end)), num('End (seconds)', end, v => setTrim(o.start || 0, v))),
        el('div.row2',
          el('button.btn.sm', { 'data-tip': 'Start at the moment shown above', onclick: () => setTrim(clip.currentTime, end) }, t('Start here')),
          el('button.btn.sm', { 'data-tip': 'End at the moment shown above', onclick: () => setTrim(o.start || 0, clip.currentTime) }, t('End here'))),
        el('button.btn.sm', { 'data-tip': 'The picture shown before the video starts, and in PDFs', onclick: () => { if (clip.readyState > 1) a.patch({ poster: frameOf(clip) }, 'Preview picture'); } }, el('span', { html: icon('image', 14) }), t('Use this frame as preview picture')),
        ...playback,
        /mp4|m4v|quicktime/.test(getMedia(o.media).mime) ? null : el('p.dlg-hint', t('PowerPoint may not play this video. MP4 (H.264) works there.'))),
      this.section('Crop',
        el('div.field', el('span.field-label', t('Fit')), segmented([['cover', 'Fill box'], ['contain', 'Fit inside'], ['fill', 'Stretch']], o.fit || 'cover', v => a.patch({ fit: v }, 'Crop video'))),
        ...((o.fit || 'cover') === 'cover' ? [
          cropSlider('Zoom', 'zoom', 100, 400, 100, v => `${v} %`),
          cropSlider('Horizontal position', 'x', 0, 100, 100, v => `${v} %`),
          cropSlider('Vertical position', 'y', 0, 100, 100, v => `${v} %`)] : []),
        replace),
    ];
  }

  typography(sel) {
    const a = this.actions;
    const o = sel[0];
    const runs = sel.flatMap(x => (x.paras || []).flatMap(p => p.runs));
    const all = k => runs.length > 0 && runs.every(r => (k === 'b' ? r.b === true || (o.font === 'heading' && r.b !== false) : r[k]));
    const p0 = o.paras?.[0] || {};
    const fontOpts = [['heading', 'Theme heading'], ['body', 'Theme body'], ...FONTS.map(f => [f, f])];
    const fontSel = el('select.input', fontOpts.map(([v, l]) => el('option', { value: v, selected: (o.font || 'body') === v }, FONTS.includes(v) ? l : t(l))));
    fontSel.addEventListener('change', () => a.patch({ font: fontSel.value }, 'Font'));
    const sizes = [...new Set([...FONT_SIZES, o.size || 24])].sort((x, y) => x - y);
    const sizeSel = plainSelect(sizes.map(n => [n, `${n} pt`]), o.size || 24, v => a.patch({ size: +v }, 'Font size'));
    const bullets = p0.bullet || 'none';
    const lh = o.lineHeight || 1.2;
    return this.section('Text',
      el('div.row2', fontSel, sizeSel),
      el('div.tog-row',
        this.tog('bold', 'Bold', () => a.textStyle('bold'), all('b'), 'Mod+B'),
        this.tog('italic', 'Italic', () => a.textStyle('italic'), all('i'), 'Mod+I'),
        this.tog('underline', 'Underline', () => a.textStyle('underline'), all('u'), 'Mod+U'),
        this.tog('strike', 'Strikethrough', () => a.textStyle('strikeThrough'), all('s')),
        el('span.tog-gap'),
        this.tog('fontDown', 'Smaller text', () => a.fontStep(-1)),
        this.tog('fontUp', 'Larger text', () => a.fontStep(1))),
      el('div.tog-row',
        this.tog('alignLeft', 'Align left', () => a.paraAlign('left'), p0.align === 'left' || !p0.align),
        this.tog('alignCenter', 'Align centre', () => a.paraAlign('center'), p0.align === 'center'),
        this.tog('alignRight', 'Align right', () => a.paraAlign('right'), p0.align === 'right'),
        this.tog('alignJustify', 'Justify', () => a.paraAlign('justify'), p0.align === 'justify'),
        el('span.tog-gap'),
        this.tog('valignTop', 'Top', () => a.patch({ valign: 'top' }, 'Vertical alignment'), (o.valign || 'top') === 'top'),
        this.tog('valignMid', 'Middle', () => a.patch({ valign: 'middle' }, 'Vertical alignment'), o.valign === 'middle'),
        this.tog('valignBottom', 'Bottom', () => a.patch({ valign: 'bottom' }, 'Vertical alignment'), o.valign === 'bottom')),
      el('div.tog-row',
        this.tog('listBullet', 'Bullets', () => a.bullets('bullet'), bullets === 'bullet'),
        this.tog('listNumber', 'Numbering', () => a.bullets('number'), bullets === 'number'),
        this.tog('outdent', 'Decrease indent', () => a.indent(-1), false, 'Shift+Tab'),
        this.tog('indent', 'Increase indent', () => a.indent(1), false, 'Tab'),
        el('span.tog-gap'),
        plainSelect([[1, '1.0'], [1.1, '1.1'], [1.2, '1.2'], [1.35, '1.35'], [1.5, '1.5'], [1.75, '1.75'], [2, '2.0']].map(([v, l]) => [v, `↕ ${l}`]), [1, 1.1, 1.2, 1.35, 1.5, 1.75, 2].reduce((b, v) => (Math.abs(v - lh) < Math.abs(b - lh) ? v : b), 1.2), v => a.patch({ lineHeight: +v }, 'Line spacing'))),
      el('div.field', el('span.field-label', t('Text colour')), this.colors(o.color, c => a.textColor(c))));
  }

  appearance(sel) {
    const a = this.actions;
    const o = sel[0];
    const isLine = o.type === 'shape' && (o.shape === 'line' || o.shape === 'arrow');
    const canFill = o.type === 'text' || (o.type === 'shape' && !isLine);
    const canRadius = o.type === 'image' || o.type === 'video' || o.type === 'text' || (o.type === 'shape' && (o.shape === 'rect' || o.shape === 'roundRect'));
    const kids = [];
    if (canFill) kids.push(el('div.field', el('span.field-label', t('Fill')), this.colors(o.fill, c => a.patch({ fill: c }, 'Fill colour'), { none: true })));
    if (o.type !== 'chart' && o.type !== 'table') {
      kids.push(el('div.field', el('span.field-label', t(isLine ? 'Line colour' : 'Outline')), this.colors(o.stroke, c => a.patch(isLine ? { stroke: c || 'text' } : { stroke: c, strokeW: c ? (o.strokeW || 2) : 0 }, 'Outline'), { none: !isLine })));
      kids.push(el('div.field', el('span.field-label', t(isLine ? 'Line width' : 'Outline width')), slider(0, 24, 0.5, o.strokeW || 0, (v, done) => a.patch({ strokeW: v, ...(v && !o.stroke && !isLine ? { stroke: 'text' } : {}) }, 'Outline', !done), v => `${v} px`)));
    }
    if (isLine) kids.push(el('div.field', el('span.field-label', t('Ends')), segmented([['line', 'Plain line'], ['arrow', 'Arrow'], ['both', 'Both ends']], o.shape === 'arrow' && o.heads === 'both' ? 'both' : o.shape, v => a.patch({ shape: v === 'line' ? 'line' : 'arrow', heads: v === 'both' ? 'both' : undefined }, 'Line ends'))));
    if (o.type === 'shape' && (isLine || o.stroke)) kids.push(el('div.field', el('span.field-label', t('Line style')), segmented([['solid', 'Solid'], ['dash', 'Dashed'], ['dot', 'Dotted']], o.dash || 'solid', v => a.patch({ dash: v === 'solid' ? undefined : v }, 'Line style'))));
    if (o.type === 'shape' && !isLine) kids.push(el('div.field', el('span.field-label', t('Shape')), plainSelect([...(o.shape === 'outline' ? [['outline', t('From PowerPoint')]] : []), ...SHAPES.map(([id, label]) => [id, t(label)])], o.shape, v => a.patch({ shape: v }, 'Change shape'))));
    if (canRadius) kids.push(el('div.field', el('span.field-label', t('Corner radius')), slider(0, 100, 5, Math.round((o.radius ?? (o.shape === 'roundRect' ? 0.15 : 0)) * 100), (v, done) => a.patch({ radius: v / 100 }, 'Corner radius', !done), v => `${v} %`)));
    kids.push(el('div.field', el('span.field-label', t('Opacity')), slider(10, 100, 5, Math.round((o.opacity ?? 1) * 100), (v, done) => a.patch({ opacity: v / 100 }, 'Opacity', !done), v => `${v} %`)));
    kids.push(checkboxEl('Shadow', !!o.shadow, v => a.patch({ shadow: v }, 'Shadow')));
    return this.section('Appearance', ...kids);
  }

  // ─── Table editor ──────────────────────────────────────────────────────────

  tableEditor(o) {
    const a = this.actions;
    const rows = o.rows || [];
    const set = (fn, label = 'Edit table') => a.patchFn(x => { const r = JSON.parse(JSON.stringify(x.rows)); fn(r, x); return { rows: r }; }, label);
    const grid = el('div.tb-grid', { style: { gridTemplateColumns: `repeat(${rows[0]?.length || 1}, minmax(64px, 1fr))` } },
      ...rows.flatMap((r, i) => r.map((c, j) => {
        const inp = el(`input.input.sm${o.header && i === 0 ? '.head' : ''}`, { value: c, 'aria-label': `${i + 1}, ${j + 1}` });
        inp.addEventListener('input', () => a.patchFn(x => { const rr = JSON.parse(JSON.stringify(x.rows)); rr[i][j] = inp.value; return { rows: rr }; }, 'Edit table', `cell-${o.id}-${i}-${j}`));
        return inp;
      })));
    return [
      this.section('Table',
        el('div.tog-row',
          el('button.btn.sm', { onclick: () => set(r => r.push(r[0].map(() => '')), 'Add row') }, el('span', { html: icon('rowInsert', 14) }), t('Row')),
          el('button.btn.sm', { onclick: () => set(r => r.forEach(x => x.push('')), 'Add column') }, el('span', { html: icon('colInsert', 14) }), t('Column')),
          el('button.btn.sm', { 'data-tip': 'Delete row', disabled: rows.length < 2, onclick: () => set(r => r.pop(), 'Delete row') }, el('span', { html: icon('rowDelete', 14) })),
          el('button.btn.sm', { 'data-tip': 'Delete column', disabled: (rows[0]?.length || 0) < 2, onclick: () => set(r => r.forEach(x => x.pop()), 'Delete column') }, el('span', { html: icon('colDelete', 14) }))),
        el('div.tb-wrap', grid),
        el('div.check-col',
          checkboxEl('Header row', !!o.header, v => a.patch({ header: v }, 'Table style')),
          checkboxEl('Banded rows', !!o.banded, v => a.patch({ banded: v }, 'Table style'))),
        el('div.row2',
          el('div.field', el('span.field-label', t('Text size')), plainSelect(FONT_SIZES.slice(0, 10).map(n => [n, `${n} pt`]), o.size || 16, v => a.patch({ size: +v }, 'Font size')))),
        el('div.field', el('span.field-label', t('Header colour')), this.colors(o.headerFill || 'accent', c => a.patch({ headerFill: c || 'accent' }, 'Table style')))),
    ];
  }

  // ─── Chart editor ──────────────────────────────────────────────────────────

  chartEditor(o) {
    const a = this.actions;
    const set = (p, label = 'Edit chart') => a.patch(p, label);
    const titleIn = el('input.input', { value: o.title || '', placeholder: t('Chart title') });
    titleIn.addEventListener('input', () => a.patch({ title: titleIn.value }, 'Edit chart', true));
    return [
      this.section('Chart',
        el('div.tog-row', ...CHART_TYPES.map(([v, label, ic]) => this.tog(ic, label, () => set({ chart: v }), o.chart === v))),
        el('label.field', el('span.field-label', t('Title')), titleIn),
        el('div.check-col',
          checkboxEl('Legend', !!o.legend, v => set({ legend: v })),
          checkboxEl('Data labels', !!o.labels, v => set({ labels: v })),
          ['column', 'bar', 'area'].includes(o.chart) ? checkboxEl('Stacked', !!o.stacked, v => set({ stacked: v })) : null),
        el('div.field', el('span.field-label', t('Colours')), selectEl([['theme', 'Theme colours'], ...Object.keys(PALETTES).map(k => [k, k[0].toUpperCase() + k.slice(1)])], o.palette || 'theme', v => set({ palette: v })))),
      this.section('Chart data',
        dataGrid(o.data, data => a.patch({ data }, 'Edit chart data', true)),
        el('button.btn.sm', { onclick: () => emit('chart-edit', o.id) }, el('span', { html: icon('table', 14) }), t('Larger data editor…'))),
    ];
  }
}

function typeName(o) {
  if (o.type === 'text') return 'Text box';
  if (o.type === 'image') return 'Image';
  if (o.type === 'video') return 'Video';
  if (o.type === 'table') return 'Table';
  if (o.type === 'chart') return 'Chart';
  if (o.shape === 'line') return 'Line';
  if (o.shape === 'arrow') return 'Arrow';
  return 'Shape';
}

/** An editable grid for chart data: first column categories, one column per series. */
export function dataGrid(data, onChange) {
  const d = JSON.parse(JSON.stringify(data || { categories: [], series: [] }));
  const wrap = el('div.dg');
  const emitChange = () => onChange(JSON.parse(JSON.stringify(d)));
  const draw = () => {
    const cols = d.series.length + 1;
    const cells = [el('div.dg-corner', '')];
    d.series.forEach((s, j) => {
      const i = el('input.input.sm.dg-head', { value: s.name, 'aria-label': t('Series name') });
      i.addEventListener('input', () => { s.name = i.value; emitChange(); });
      cells.push(i);
    });
    d.categories.forEach((c, r) => {
      const ci = el('input.input.sm.dg-cat', { value: c, 'aria-label': t('Category') });
      ci.addEventListener('input', () => { d.categories[r] = ci.value; emitChange(); });
      cells.push(ci);
      d.series.forEach(s => {
        const vi = el('input.input.sm.dg-val', { value: s.values[r] ?? '', inputmode: 'decimal', 'aria-label': `${s.name} ${c}` });
        vi.addEventListener('input', () => { const v = parseFloat(vi.value.replace(',', '.')); s.values[r] = Number.isFinite(v) ? v : 0; emitChange(); });
        cells.push(vi);
      });
    });
    wrap.replaceChildren(
      el('div.dg-scroll', el('div.dg-grid', { style: { gridTemplateColumns: `minmax(70px, 1.2fr) repeat(${cols - 1}, minmax(58px, 1fr))` } }, ...cells)),
      el('div.tog-row',
        el('button.btn.sm', { type: 'button', onclick: () => { d.categories.push(`${t('Item')} ${d.categories.length + 1}`); d.series.forEach(s => s.values.push(0)); draw(); emitChange(); } }, '+ ', t('Category')),
        el('button.btn.sm', { type: 'button', onclick: () => { d.series.push({ name: `${t('Series')} ${d.series.length + 1}`, values: d.categories.map(() => 0) }); draw(); emitChange(); } }, '+ ', t('Series')),
        el('button.btn.sm', { type: 'button', disabled: d.categories.length < 2, onclick: () => { d.categories.pop(); d.series.forEach(s => s.values.pop()); draw(); emitChange(); } }, '− ', t('Category')),
        el('button.btn.sm', { type: 'button', disabled: d.series.length < 2, onclick: () => { d.series.pop(); draw(); emitChange(); } }, '− ', t('Series'))));
  };
  draw();
  return wrap;
}

void state;
