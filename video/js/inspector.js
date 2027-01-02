// inspector.js
// Right-hand properties panel: the selected clip's properties (timing, speed,
// audio, transform, crop, colour, text style), or the project settings and
// the current tool's help when nothing is selected.

import { state, emit, on, select } from './store.js';
import { el, colorRow, slider, selectEl, segmented, checkboxEl } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { clipDur, clipEnd, timecode, parseTime, ASPECTS, DEFAULT_COLOR, trimClipStart, trimClipEnd, isPicture } from './doc.js';
import { MOTIONS } from './render.js';
import { EASES, READY_PATHS, hasPath } from './path.js';
import { BACKDROPS } from './backdrops.js';
import { LOOK_OPTIONS, ANIMS, DESIGN_ANIM } from './titles.js';
import { TRANSITIONS } from './transitions.js';
import { LOOKS, NO_FX, applyEffects } from './effects.js';

const TOOL_NAMES = { select: 'Select', razor: 'Razor', crop: 'Crop', text: 'Add text', pick: 'Pick a colour', path: 'Movement path' };
const TOOL_HELP = {
  select: 'Click a clip on the timeline or on the video to select it. Drag clips to move them, drag their edges to trim. On the video, drag to move, use the corners to scale and the round handle to rotate.',
  razor: 'Click a clip on the timeline to cut it in two at that point. Press S to cut at the playhead.',
  crop: 'Select a video or image clip, then drag the edges of its box on the video to crop it.',
  text: 'Click on the video where the text should go, then type.',
  pick: 'Click the colour in the video that should become transparent.',
  path: 'Select a picture, video or text, then click or draw on the video where it should go.',
};

const FONT_OPTIONS = [['sans', 'Sans serif'], ['serif', 'Serif'], ['mono', 'Monospace'], ['impact', 'Impact'], ['rounded', 'Rounded'], ['hand', 'Handwriting']];
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

export class Inspector {
  constructor(root, viewer, actions) {
    this.root = root; this.viewer = viewer; this.actions = actions;
    this.doc = null;
    on('selection', () => this.render());
    on('tool', () => this.render());
    on('clipedit', id => { if (id === state.selection) this.refreshValues(); });
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => { if (!this.busy) this.render(); };
    doc?.addEventListener('change', this.onChange);
    this.render();
  }

  /** A slider/handler that edits live and records one undo step when released. */
  live(label, apply) {
    let before = null;
    return (v, final) => {
      const doc = this.doc;
      if (!before) before = doc.snapshot();
      apply(v);
      this.viewer.player.render();
      this.viewer.drawOverlay();
      if (final) {
        this.busy = true;
        doc.commitFrom(label, before);
        this.busy = false;
        before = null;
        this.viewer.timeline.render();
      }
    };
  }

  change(label, fn) {
    this.doc.change(label, fn);
  }

  render() {
    const doc = this.doc;
    if (!doc) { this.root.replaceChildren(); return; }
    const many = state.selected.map(id => doc.clip(id)).filter(Boolean);
    if (many.length > 1) return this.renderGroup(many);
    const c = many[0];
    if (!c) return this.renderProject();
    const title = { video: 'Video clip', image: 'Image', color: c.slot ? 'Empty slot' : 'Background', audio: 'Audio clip', text: doc.track(c.trackId)?.role === 'subs' ? 'Subtitle' : 'Text' }[c.kind];
    const ic = { video: 'video', image: 'image', color: 'palette', audio: 'music', text: 'title' }[c.kind];
    const secs = [];
    if (c.kind === 'text') secs.push(this.textSection(c), this.animSection(c));
    if (c.kind === 'color') secs.push(this.backdropSection(c));
    secs.push(this.timingSection(c));
    if (c.kind === 'video' || c.kind === 'audio') secs.push(this.speedSection(c));
    if (c.kind === 'video' || c.kind === 'audio') secs.push(this.audioSection(c));
    if (isPicture(c)) secs.push(this.transitionSection(c));
    if (c.kind === 'video' || c.kind === 'image') secs.push(this.looksSection(c), this.colorSection(c), this.keySection(c), this.transformSection(c), this.cropSection(c));
    if (c.kind === 'text') secs.push(this.textPosSection(c));
    if (c.transform) secs.push(this.pathSection(c));
    if (c.kind !== 'audio' && c.kind !== 'video') secs.push(this.fadeSection(c));
    secs.push(this.actionsSection(c));
    this.root.replaceChildren(...[
      el('div.insp-title', el('span', { html: icon(ic, 18) }), el('span.grow', t(title)),
        el('button.icon-btn.sm', { 'data-tip': 'Deselect', html: icon('close', 14), onclick: () => select(null) })),
      ...secs].filter(Boolean));
  }

  refreshValues() {
    // Cheap refresh while dragging on the stage/timeline: rebuild only when not typing
    if (this.root.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    clearTimeout(this.rt);
    this.rt = setTimeout(() => this.render(), 60);
  }

  sec(title, ...children) { return el('div.insp-sec', el('h3', t(title)), ...children); }
  prop(label, control) { return el('div.prop', el('span.prop-label', t(label)), control); }

  timeInput(value, onCommit, label) {
    const fps = this.doc.settings.fps;
    const input = el('input.input.tc', { value: timecode(value, fps), 'aria-label': t(label), spellcheck: false });
    input.addEventListener('change', () => {
      const v = parseTime(input.value, fps);
      if (Number.isFinite(v)) onCommit(v); else input.value = timecode(value, fps);
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); e.stopPropagation(); });
    return input;
  }

  // ─── Sections ──────────────────────────────────────────────────────────────

  timingSection(c) {
    const doc = this.doc;
    const src = doc.source(c.sourceId);
    const media = c.kind === 'video' || c.kind === 'audio';
    const rows = [
      el('div.geo2',
        this.prop('Start', this.timeInput(c.timelineStart, v => this.change('Move clip', () => { c.timelineStart = Math.max(0, v); doc.resolveOverlaps(c); }), 'Start')),
        this.prop('Duration', this.timeInput(clipDur(c), v => this.change('Change duration', () => { trimClipEnd(c, src, c.timelineStart + Math.max(0.05, v)); doc.resolveOverlaps(c); }), 'Duration'))),
    ];
    if (media) {
      rows.push(el('div.geo2',
        this.prop('In point', this.timeInput(c.inSec, v => this.change('Trim clip', () => { trimClipStart(c, src, c.timelineStart + (Math.max(0, v) - c.inSec) / (c.speed || 1)); }), 'In point')),
        this.prop('Out point', this.timeInput(c.outSec, v => this.change('Trim clip', () => { c.outSec = Math.max(c.inSec + 0.05, Math.min(src?.duration ?? v, v)); doc.resolveOverlaps(c); }), 'Out point'))));
      rows.push(el('div.row.wrap',
        el('button.btn.sm', { onclick: () => this.actions.setInOut(c, 'in'), 'data-tip': 'Trim the start to the playhead', 'data-key': 'Q' }, t('Start at playhead')),
        el('button.btn.sm', { onclick: () => this.actions.setInOut(c, 'out'), 'data-tip': 'Trim the end to the playhead', 'data-key': 'W' }, t('End at playhead'))));
      if (src) rows.push(el('dl.info.small', el('dt', t('Source')), el('dd', { title: src.name }, src.name), el('dt', t('Length')), el('dd', timecode(src.duration, 0))));
    }
    return this.sec('Timing', ...rows);
  }

  speedSection(c) {
    const doc = this.doc;
    const val = el('span.speed-val', `${+c.speed.toFixed(2)}×`);
    const sl = slider(-2, 2, 0.01, Math.log2(c.speed), (v, final) => {
      const sp = Math.round(Math.pow(2, v) * 100) / 100;
      val.textContent = `${sp}×`;
      if (final) this.change('Change speed', () => doc.setSpeed(c, sp));
    }, v => `${Math.round(Math.pow(2, v) * 100) / 100}×`);
    const chips = el('div.chips', ...SPEEDS.map(s => el('button.chip', { 'aria-pressed': String(Math.abs(c.speed - s) < 1e-3), onclick: () => this.change('Change speed', () => doc.setSpeed(c, s)) }, `${s}×`)));
    void val;
    return this.sec('Speed', sl, chips, c.speed !== 1 && doc.source(c.sourceId)?.hasAudio ? checkboxEl('Keep the pitch of voices', !!c.keepPitch, v => this.change('Keep the pitch', () => { c.keepPitch = v; })) : null,
      el('p.insp-note', t('Faster or slower clips change length; the clips after them move along.')));
  }

  audioSection(c) {
    const doc = this.doc;
    const src = doc.source(c.sourceId);
    if (c.kind === 'video' && !src?.hasAudio) return this.sec('Audio', el('p.insp-note', t('This clip has no sound.')));
    return this.sec('Audio',
      this.prop('Volume', slider(0, 2, 0.01, c.volume, this.live('Change volume', v => { c.volume = v; }), v => `${Math.round(v * 100)} %`)),
      checkboxEl('Mute this clip', c.muted, v => this.change(v ? 'Mute clip' : 'Unmute clip', () => { c.muted = v; })),
      this.prop('Fade in', slider(0, Math.min(10, clipDur(c) / 2), 0.1, c.fadeIn, this.live('Fade in', v => { c.fadeIn = v; }), v => `${v.toFixed(1)} s`)),
      this.prop('Fade out', slider(0, Math.min(10, clipDur(c) / 2), 0.1, c.fadeOut, this.live('Fade out', v => { c.fadeOut = v; }), v => `${v.toFixed(1)} s`)),
      el('button.btn.sm', { onclick: () => this.actions.removeNoise(c), 'data-tip': 'Takes hiss, hum and fans out of speech', dataset: { act: 'denoise' } }, el('span', { html: icon('wand', 14) }), t('Remove background noise…')),
      c.kind === 'video' ? el('button.btn.sm', { onclick: () => this.actions.detachAudio(c), 'data-tip': 'Put the sound on its own audio track' }, el('span', { html: icon('detach', 14) }), t('Detach audio')) : null,
      c.kind === 'video' ? el('p.insp-note', t('Video fades also fade the picture to the background colour.')) : null);
  }

  /** An empty slot asks for the visitor's own file; any other backdrop can be recoloured. */
  backdropSection(c) {
    const pick = el('button.btn' + (c.slot ? '.primary' : ''), { onclick: () => this.actions.chooseMedia(c.id) }, el('span', { html: icon('image', 14) }), t('Choose a picture or video…'));
    return this.sec(c.slot ? 'Your picture or video' : 'Background',
      c.slot ? el('p.insp-note', t('Drop a file on this clip, or choose one here. Until then a coloured background is shown.')) : null,
      c.slot ? pick : null,
      this.prop('Pattern', selectEl(BACKDROPS.map(b => [b.id, b.label]), c.look, v => this.change('Background', () => { c.look = v; }))),
      ...c.colors.slice(0, c.look === 'plain' ? 1 : 2).map((col, i) => this.prop(i ? 'Second colour' : 'Colour', colorRow(col, v => this.change('Background colour', () => { c.colors[i] = v || col; })))),
      c.slot ? null : pick);
  }

  transitionSection(c) {
    const doc = this.doc, into = doc.transitionInto(c), prev = doc.clipBefore(c), next = doc.clipAfter(c);
    if (!prev && !(next && isPicture(next))) return null;
    return this.sec('Transition', el('button.btn.sm', { onclick: () => this.actions.editCut(prev ? c.id : next.id), dataset: { act: 'transition' } }, el('span', { html: icon('transition', 14) }),
      into ? `${t(TRANSITIONS.find(x => x.id === into.type)?.label || 'Transition')} · ${into.dur.toFixed(1)} s` : t(prev ? 'Add before this clip…' : 'Add after this clip…')));
  }

  transformSection(c) {
    const doc = this.doc;
    const tr = c.transform;
    const fit = segmented([['contain', 'Fit'], ['cover', 'Fill'], ['custom', 'Custom']], c.fit, v => {
      if (v === 'custom') return;
      this.change(v === 'contain' ? 'Fit to frame' : 'Fill frame', () => doc.fitClip(c, v));
    });
    const scale = Math.round(Math.max(tr.w, tr.h) * 100);
    return this.sec('Position & size',
      fit,
      this.prop('Movement', selectEl(MOTIONS, c.motion || '', v => this.change('Movement', () => { c.motion = v || null; }))),
      checkboxEl('Blurred background', !!c.blurBg, v => this.change('Blurred background', () => { c.blurBg = v; })),
      this.prop('Scale', slider(5, 300, 1, scale, this.live('Resize', v => {
        const f = (v / 100) / Math.max(tr.w, tr.h);
        const cx = tr.x + tr.w / 2, cy = tr.y + tr.h / 2;
        tr.w *= f; tr.h *= f; tr.x = cx - tr.w / 2; tr.y = cy - tr.h / 2; c.fit = 'custom';
      }), v => `${v} %`)),
      this.prop('Rotation', slider(-180, 180, 1, tr.rotation, this.live('Rotate', v => { tr.rotation = v; }), v => `${v}°`)),
      this.prop('Opacity', slider(0, 1, 0.01, tr.opacity, this.live('Opacity', v => { tr.opacity = v; }), v => `${Math.round(v * 100)} %`)),
      this.prop('Round corners', slider(0, 0.5, 0.01, c.radius || 0, this.live('Round corners', v => { c.radius = v; }), v => `${Math.round(v * 200)} %`)),
      el('div.row.wrap',
        el('button.btn.sm', { onclick: () => this.change('Rotate', () => { tr.rotation = ((Math.round(tr.rotation / 90) * 90 + 90 + 180) % 360) - 180; doc.keepAspect(c); }) }, el('span', { html: icon('rotateRight', 14) }), t('Rotate 90°')),
        el('button.btn.sm', { 'aria-pressed': String(!!tr.flipH), onclick: () => this.change('Flip', () => { tr.flipH = !tr.flipH; }) }, el('span', { html: icon('flipH', 14) }), t('Flip')),
        el('button.btn.sm', { onclick: () => this.change('Flip', () => { tr.flipV = !tr.flipV; }) }, el('span', { html: icon('flipV', 14) }), t('Flip vertically')),
        el('button.btn.sm', { onclick: () => this.change('Center', () => { tr.x = (1 - tr.w) / 2; tr.y = (1 - tr.h) / 2; }) }, t('Center'))));
  }

  cropSection(c) {
    const doc = this.doc;
    const ratios = [['free', 'Free'], ['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1'], ['4:5', '4:5'], ['4:3', '4:3']];
    const cur = c.cropRatioName || 'free';
    const cropped = c.crop.x > 0.001 || c.crop.y > 0.001 || c.crop.w < 0.999 || c.crop.h < 0.999;
    return this.sec('Crop',
      el('div.chips', ...ratios.map(([k, l]) => el('button.chip', { 'aria-pressed': String(cur === k), onclick: () => this.actions.cropToRatio(c, k) }, t(l)))),
      el('div.row.wrap',
        el('button.btn.sm', { 'aria-pressed': String(state.tool === 'crop'), onclick: () => this.actions.chooseTool(state.tool === 'crop' ? 'select' : 'crop') }, el('span', { html: icon('crop', 14) }), t(state.tool === 'crop' ? 'Done cropping' : 'Crop on the video')),
        cropped ? el('button.btn.sm', { onclick: () => this.change('Reset crop', () => { Object.assign(c.crop, { x: 0, y: 0, w: 1, h: 1 }); c.cropRatio = null; c.cropRatioName = null; doc.keepAspect(c); }) }, t('Reset crop')) : null),
      cropped ? el('p.insp-note', t('Cropped to {w} × {h} %', { w: Math.round(c.crop.w * 100), h: Math.round(c.crop.h * 100) })) : null);
  }

  colorSection(c) {
    const col = c.color;
    const isDefault = Object.entries(DEFAULT_COLOR).every(([k, v]) => col[k] === v);
    const fx = { ...NO_FX, ...c.fx }, set = (k, v) => { c.fx = { ...NO_FX, ...c.fx, [k]: v }; };
    const all = isDefault && !fx.warmth && !fx.vignette;
    return this.sec('Colour',
      this.prop('Brightness', slider(0.2, 2, 0.01, col.brightness, this.live('Brightness', v => { col.brightness = v; }), v => `${Math.round(v * 100)} %`)),
      this.prop('Contrast', slider(0.2, 2, 0.01, col.contrast, this.live('Contrast', v => { col.contrast = v; }), v => `${Math.round(v * 100)} %`)),
      this.prop('Saturation', slider(0, 2, 0.01, col.saturation, this.live('Saturation', v => { col.saturation = v; }), v => `${Math.round(v * 100)} %`)),
      this.prop('Warmth', slider(-1, 1, 0.01, fx.warmth, this.live('Warmth', v => set('warmth', v)), v => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`)),
      this.prop('Dark edges', slider(0, 1, 0.01, fx.vignette, this.live('Dark edges', v => set('vignette', v)), v => `${Math.round(v * 100)} %`)),
      all ? null : el('div.row.wrap', el('button.btn.sm', { onclick: () => this.change('Reset colour', () => { Object.assign(col, DEFAULT_COLOR); if (c.fx) Object.assign(c.fx, { warmth: 0, vignette: 0 }); }) }, t('Reset'))));
  }

  /** Small pictures of the clip itself in every look. */
  looksSection(c) {
    const fx = { ...NO_FX, ...c.fx };
    const tiles = LOOKS.map(l => {
      const cv = el('canvas', { width: 112, height: 70 });
      return el('button.look', { 'aria-pressed': String(fx.look === l.id), dataset: { look: l.id }, onclick: () => this.change('Look', () => { c.fx = { ...NO_FX, ...c.fx, look: l.id }; }) }, cv, el('span', t(l.label)));
    });
    const thumb = this.doc.source(c.sourceId)?.thumbs?.at(0);
    if (thumb) {
      const img = new Image();
      img.onload = () => {
        const s = Math.max(112 / img.width, 70 / img.height), sw = 112 / s, sh = 70 / s;
        tiles.forEach((n, i) => {
          const done = applyEffects(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 112, 70, { fx: { ...NO_FX, look: LOOKS[i].id } });
          const g = n.firstChild.getContext('2d');
          if (done) g.drawImage(done, 0, 0, 112, 70); else g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, 112, 70);
        });
      };
      img.src = thumb.url;
    }
    return this.sec('Look', el('div.looks', ...tiles),
      fx.look ? this.prop('Strength', slider(0, 1, 0.01, fx.amount, this.live('Look strength', v => { c.fx = { ...NO_FX, ...c.fx, amount: v }; }), v => `${Math.round(v * 100)} %`)) : null,
      this.doc.clips.some(o => o !== c && (o.kind === 'video' || o.kind === 'image')) && (fx.look || c.fx?.warmth || c.fx?.vignette) ? el('button.btn.sm', { onclick: () => this.actions.lookEverywhere(c) }, t('Use for all clips')) : null);
  }

  keySection(c) {
    const k = c.key;
    return this.sec('Green screen',
      checkboxEl('Make one colour transparent', !!k, v => this.actions.setKey(c, v)),
      ...(k ? [
        this.prop('Colour', el('div.row', colorRow(k.color, v => this.change('Transparent colour', () => { k.color = v || '#00b140'; }), { palette: ['#00b140', '#0047bb'] }))),
        el('button.btn.sm', { 'aria-pressed': String(state.tool === 'pick'), dataset: { act: 'pick' }, onclick: () => this.actions.chooseTool(state.tool === 'pick' ? 'select' : 'pick') }, el('span', { html: icon('adjust', 14) }), t('Pick it in the video')),
        this.prop('Range', slider(0, 1, 0.01, k.range, this.live('Range', v => { k.range = v; }), v => `${Math.round(v * 100)} %`)),
        this.prop('Soft edges', slider(0, 1, 0.01, k.soft, this.live('Soft edges', v => { k.soft = v; }), v => `${Math.round(v * 100)} %`)),
        el('button.btn.sm', { dataset: { act: 'behind' }, onclick: () => this.actions.chooseBehind(c) }, el('span', { html: icon('image', 14) }), t('Put a picture or video behind it…')),
      ] : [el('p.insp-note', t('For a person in front of a green or blue cloth: the cloth disappears and shows what lies on the track below.'))]));
  }

  textSection(c) {
    const doc = this.doc;
    const st = c.style, subs = doc.track(c.trackId)?.role === 'subs';
    const ta = el('textarea.input.text-input', { rows: 3, 'aria-label': t('Text'), spellcheck: true });
    ta.value = c.text;
    let before = null;
    ta.addEventListener('focus', () => { before = doc.snapshot(); });
    ta.addEventListener('input', () => { c.text = ta.value; this.viewer.player.render(); this.viewer.drawOverlay(); emit('clipedit-text', c.id); });
    ta.addEventListener('change', () => { if (before) { this.busy = true; doc.commitFrom('Edit text', before); this.busy = false; this.viewer.timeline.render(); } before = null; });
    ta.addEventListener('keydown', e => e.stopPropagation());
    this.textArea = ta;
    const tog = (ic, prop, tip) => el('button.tog', { 'aria-pressed': String(!!st[prop]), 'data-tip': tip, html: icon(ic, 16), onclick: () => this.change(tip, () => { st[prop] = !st[prop]; }) });
    return this.sec('Text', ta,
      el('div.row', selectEl(FONT_OPTIONS, st.font, v => this.change('Font', () => { st.font = v; })),
        el('div.tog-group', tog('bold', 'bold', 'Bold'), tog('italic', 'italic', 'Italic'))),
      subs ? null : this.prop('Design', selectEl(LOOK_OPTIONS, st.look || '', v => this.change('Design', () => this.setLook(c, v)))),
      st.look ? el('p.insp-note', t('The first line is the headline, the lines below it are the small print.')) : null,
      this.prop('Size', slider(0.02, 0.6, 0.005, st.size, this.live('Text size', v => { st.size = v; }), v => `${Math.round(v * 1000) / 10} %`)),
      this.prop('Colour', colorRow(st.color, v => this.change('Text colour', () => { st.color = v || '#ffffff'; }))),
      st.look ? this.prop('Accent colour', colorRow(st.accent, v => this.change('Accent colour', () => { st.accent = v || '#7c3aed'; }))) : null,
      !st.look || ['pill', 'card', 'slant', 'news', 'bubble'].includes(st.look) ? this.prop('Background', colorRow(st.bg, v => this.change('Text background', () => { st.bg = v; }), { allowNone: true })) : null,
      el('div.row.spread',
        segmented([['left', 'Align left', 'alignLeft'], ['center', 'Center', 'alignCenter'], ['right', 'Align right', 'alignRight']], st.align, v => this.change('Align', () => { st.align = v; })),
        st.look ? null : checkboxEl('Outline', !!st.outline, v => this.change('Outline', () => { st.outline = v; }))));
  }

  animSection(c) {
    const a = c.anim || {}, list = c.style.look ? [ANIMS[0], DESIGN_ANIM, ...ANIMS.slice(1).filter(x => x[0] !== 'type' && x[0] !== 'words')] : ANIMS;
    const set = patch => this.change('Animation', () => { c.anim = { in: 'none', out: 'none', dur: 0.6, ...a, ...patch }; });
    return this.sec('Animation',
      el('div.geo2', this.prop('Appears', selectEl(list, a.in || 'none', v => set({ in: v }))),
        this.prop('Disappears', selectEl(list, a.out || 'none', v => set({ out: v })))),
      (a.in && a.in !== 'none') || (a.out && a.out !== 'none') ? this.prop('Duration', slider(0.1, 3, 0.1, a.dur ?? 0.7, this.live('Animation', v => { c.anim.dur = v; }), v => `${v.toFixed(1)} s`)) : null);
  }

  /** Changing the design brings its own colours and animation along. */
  setLook(c, look) {
    const st = c.style;
    if (!look) { delete st.look; if (c.anim?.in === 'design') c.anim.in = 'fade'; if (c.anim?.out === 'design') c.anim.out = 'fade'; return; }
    if (!st.look) c.anim = { in: 'design', out: 'design', dur: 0.8 };
    st.look = look;
    st.accent ||= '#7c3aed';
    if ((look === 'card' || look === 'pill' || look === 'news') && !st.bg) st.bg = '#ffffff';
    st.outline = false;
  }

  textPosSection(c) {
    const tr = c.transform;
    const pos = [['top', 'Top', 0.12], ['middle', 'Middle', 0.5], ['bottom', 'Bottom', 0.86]];
    return this.sec('Position',
      el('div.chips', ...pos.map(([k, l, y]) => el('button.chip', { 'aria-pressed': String(Math.abs(tr.y - y) < 0.02), onclick: () => this.change('Move', () => { tr.y = y; tr.x = 0.5; }), dataset: { pos: k } }, t(l)))),
      this.prop('Width', slider(0.1, 1, 0.01, Math.min(1, tr.w), this.live('Text width', v => { tr.w = v; }), v => `${Math.round(v * 100)} %`)),
      this.prop('Rotation', slider(-180, 180, 1, tr.rotation || 0, this.live('Rotate', v => { tr.rotation = v; }), v => `${v}°`)),
      this.prop('Opacity', slider(0, 1, 0.01, tr.opacity ?? 1, this.live('Opacity', v => { tr.opacity = v; }), v => `${Math.round(v * 100)} %`)));
  }

  fadeSection(c) {
    return this.sec('Fade',
      this.prop('Fade in', slider(0, Math.min(5, clipDur(c) / 2), 0.1, c.fadeIn || 0, this.live('Fade in', v => { c.fadeIn = v; }), v => `${v.toFixed(1)} s`)),
      this.prop('Fade out', slider(0, Math.min(5, clipDur(c) / 2), 0.1, c.fadeOut || 0, this.live('Fade out', v => { c.fadeOut = v; }), v => `${v.toFixed(1)} s`)));
  }

  /** Movement along a line that is drawn on the video, or one of the ready-made ones. */
  pathSection(c) {
    const p = c.path, on_ = hasPath(c), len = clipDur(c), drawing = state.tool === 'path';
    const draw = el(`button.btn.sm${on_ ? '' : '.primary'}`, { 'aria-pressed': String(drawing), dataset: { act: 'path' }, 'data-key': 'P', onclick: () => this.actions.editPath(c) }, el('span', { html: icon('path', 14) }), t(drawing ? 'Done' : on_ ? 'Add points' : 'Draw a path on the video'));
    const set = (label, fn) => this.change(label, fn), least = Math.min(0.2, len);
    return this.sec('Movement path',
      on_ ? null : el('p.insp-note', t('The clip moves along a line that you draw.')),
      el('div.row.wrap', draw, on_ ? el('button.btn.sm', { dataset: { act: 'path-play' }, onclick: () => this.actions.playPath(c) }, el('span', { html: icon('play', 14) }), t('Play the movement')) : null),
      on_ ? null : this.prop('Ready-made', el('div.chips', ...READY_PATHS.map(([id, label]) => el('button.chip', { dataset: { path: id }, onclick: () => this.actions.usePath(c, id) }, t(label))))),
      ...(on_ ? [
        this.prop('Pace', selectEl(EASES, p.ease, v => set('Path', () => { p.ease = v; }))),
        this.prop('Starts after', slider(0, Math.max(0.1, Math.floor((len - least) * 10) / 10), 0.1, Math.max(0, p.start), this.live('Path', v => { p.start = v; }), v => `${v.toFixed(1)} s`)),
        // At the right end the way takes as long as the clip, whatever its length becomes
        this.prop('Takes', slider(least, Math.ceil(len * 10) / 10, 0.1, p.dur ?? len, this.live('Path', v => { p.dur = v >= len - 0.05 ? null : v; }), v => `${v.toFixed(1)} s`)),
        this.prop('Size at the end', slider(10, 300, 1, Math.round((p.size ?? 1) * 100), this.live('Path', v => { p.size = v / 100; }), v => `${v} %`)),
        checkboxEl('Round curves', p.curve, v => set('Path', () => { p.curve = v; })),
        checkboxEl('Turn along the path', p.turn, v => set('Path', () => { p.turn = v; })),
        el('div.row.wrap',
          el('button.btn.sm', { onclick: () => set('Path', () => { p.pts.reverse(); }) }, el('span', { html: icon('reverse', 14) }), t('Other direction')),
          el('button.btn.sm', { dataset: { act: 'path-remove' }, onclick: () => set('Remove the path', () => { delete c.path; }) }, el('span', { html: icon('trash', 14) }), t('Remove the path'))),
      ] : []));
  }

  /** Several clips: what they have in common is set for all of them at once. */
  renderGroup(all) {
    const doc = this.doc, list = all.filter(c => !doc.track(c.trackId)?.locked), of = test => list.filter(test), secs = [];
    const first = (cs, get) => get(cs[0]), each = (label, cs, fn) => this.change(label, () => cs.forEach(fn)), same = (cs, get) => (cs.every(c => get(c) === get(cs[0])) ? get(cs[0]) : null);
    const slide = (label, cs, min, max, step, get, put, fmt) => this.prop(label, slider(min, max, step, first(cs, get), this.live(label, v => cs.forEach(c => put(c, v))), fmt));
    const choice = (label, options, cs, get, put) => { const now = same(cs, get); return this.prop(label, selectEl(now === null ? [['?', 'Different'], ...options] : options, now ?? '?', v => { if (v !== '?') each(label, cs, c => put(c, v)); })); };
    const pct = v => `${Math.round(v * 100)} %`;
    const sound = of(c => c.kind === 'audio' || (c.kind === 'video' && doc.source(c.sourceId)?.hasAudio)), timed = of(c => c.kind === 'video' || c.kind === 'audio');
    const framed = of(c => c.kind === 'video' || c.kind === 'image'), seen = of(c => c.transform), texts = of(c => c.kind === 'text');
    if (texts.length) secs.push(this.sec('Text',
      choice('Font', FONT_OPTIONS, texts, c => c.style.font, (c, v) => { c.style.font = v; }),
      slide('Text size', texts, 0.02, 0.6, 0.005, c => c.style.size, (c, v) => { c.style.size = v; }, v => `${Math.round(v * 1000) / 10} %`),
      this.prop('Text colour', colorRow(texts[0].style.color, v => each('Text colour', texts, c => { c.style.color = v || '#ffffff'; })))));
    if (timed.length) secs.push(this.sec('Speed', el('div.chips', ...SPEEDS.map(s => el('button.chip', { 'aria-pressed': String(timed.every(c => Math.abs(c.speed - s) < 1e-3)), onclick: () => this.actions.setSpeed(s) }, `${s}×`)))));
    if (sound.length) secs.push(this.sec('Audio',
      slide('Volume', sound, 0, 2, 0.01, c => c.volume, (c, v) => { c.volume = v; }, pct),
      checkboxEl('Mute these clips', sound.every(c => c.muted), v => each(v ? 'Mute clip' : 'Unmute clip', sound, c => { c.muted = v; }))));
    if (framed.length) secs.push(this.sec('Picture',
      el('div.row.wrap', ...[['contain', 'Fit', 'Fit to frame'], ['cover', 'Fill', 'Fill frame']].map(([m, l, name]) => el('button.btn.sm', { 'aria-pressed': String(framed.every(c => c.fit === m)), onclick: () => each(name, framed, c => doc.fitClip(c, m)) }, t(l)))),
      choice('Look', LOOKS.map(l => [l.id, l.label]), framed, c => c.fx?.look || '', (c, v) => { c.fx = { ...NO_FX, ...c.fx, look: v }; }),
      choice('Movement', MOTIONS, framed, c => c.motion || '', (c, v) => { c.motion = v || null; }),
      ...[['Brightness', 'brightness', 0.2], ['Contrast', 'contrast', 0.2], ['Saturation', 'saturation', 0]].map(([label, k, min]) => slide(label, framed, min, 2, 0.01, c => c.color[k], (c, v) => { c.color[k] = v; }, pct))));
    if (seen.length) secs.push(this.sec('Visibility', slide('Opacity', seen, 0, 1, 0.01, c => c.transform.opacity ?? 1, (c, v) => { c.transform.opacity = v; }, pct)));
    const b = (ic, label, fn, tip) => el('button.quick-btn', { onclick: fn, 'data-tip': tip || null }, el('span', { html: icon(ic, 16) }), t(label));
    this.root.replaceChildren(
      el('div.insp-title', el('span', { html: icon('several', 18) }), el('span.grow', t('{n} clips selected', { n: all.length })), el('button.icon-btn.sm', { 'data-tip': 'Deselect', html: icon('close', 14), onclick: () => select(null) })),
      el('p.insp-help', t('Drag one of them to move them all, on the timeline or on the video. Changes here apply to all of them.')),
      ...secs,
      el('div.insp-sec', el('div.quick', b('merge', 'Close gaps', () => this.actions.closeGapsBetween()), b('duplicate', 'Duplicate', () => this.actions.duplicateClip()), b('scissors', 'Split', () => this.actions.split(), 'Split at playhead'),
        b('trash', 'Delete', () => this.actions.deleteSelected(false)), b('rippleDelete', 'Ripple delete', () => this.actions.deleteSelected(true), 'Delete and close the gap'))));
  }

  actionsSection(c) {
    const media = c.kind === 'video' || c.kind === 'image';
    return el('div.insp-sec', el('div.quick',
      el('button.quick-btn', { onclick: () => this.actions.split(), 'data-tip': 'Split at playhead', 'data-key': 'S' }, el('span', { html: icon('scissors', 16) }), t('Split')),
      media ? el('button.quick-btn', { onclick: () => this.actions.chooseMedia(c.id), 'data-tip': 'Use another file here, keep length and position' }, el('span', { html: icon('image', 16) }), t('Replace')) : null,
      el('button.quick-btn', { onclick: () => this.actions.duplicateClip(c) }, el('span', { html: icon('duplicate', 16) }), t('Duplicate')),
      el('button.quick-btn', { onclick: () => this.actions.deleteSelected(false) }, el('span', { html: icon('trash', 16) }), t('Delete')),
      el('button.quick-btn', { onclick: () => this.actions.deleteSelected(true), 'data-tip': 'Delete and close the gap' }, el('span', { html: icon('rippleDelete', 16) }), t('Ripple delete'))));
  }

  // ─── Project (nothing selected) ────────────────────────────────────────────

  renderProject() {
    const doc = this.doc;
    const s = doc.settings;
    const tool = state.tool;
    const aspects = Object.keys(ASPECTS).map(k => [k, k]);
    const res = [[2160, '2160p (4K)'], [1440, '1440p'], [1080, '1080p (Full HD)'], [720, '720p (HD)'], [480, '480p']];
    const short = Math.min(s.width, s.height);
    const resSel = selectEl(res.some(r => r[0] === short) ? res : [[short, `${short}p`], ...res], short, v => this.actions.setResolution(+v));
    const fpsSel = selectEl([[24, '24 fps'], [25, '25 fps'], [30, '30 fps'], [50, '50 fps'], [60, '60 fps']].concat([24, 25, 30, 50, 60].includes(s.fps) ? [] : [[s.fps, `${s.fps} fps`]]), s.fps, v => this.change('Frame rate', () => { s.fps = +v; }));
    this.root.replaceChildren(...[
      el('div.insp-title', el('span', { html: icon(tool === 'select' ? 'film' : tool === 'razor' ? 'scissors' : tool === 'crop' ? 'crop' : 'title', 18) }), el('span', t(tool === 'select' ? 'Project' : TOOL_NAMES[tool] || 'Project'))),
      tool !== 'select' ? el('p.insp-help', t(TOOL_HELP[tool] || '')) : null,
      this.sec('Format',
        this.prop('Aspect ratio', el('div.chips.aspects', ...aspects.map(([k]) => el('button.chip', { 'aria-pressed': String(s.aspect === k), onclick: () => this.actions.setAspect(k), dataset: { aspect: k } }, k)))),
        el('div.geo2', this.prop('Resolution', resSel), this.prop('Frame rate', fpsSel)),
        el('dl.info.small', el('dt', t('Size')), el('dd', `${s.width} × ${s.height}`), el('dt', t('Length')), el('dd', timecode(doc.duration, s.fps, { frames: true })), el('dt', t('Clips')), el('dd', String(doc.clips.length))),
        this.prop('Background', colorRow(s.background, v => this.change('Background colour', () => { s.background = v || '#000000'; }), { palette: ['#000000', '#ffffff', '#1f2328', '#7c3aed', '#1c7ed6', '#2f9e44', '#f76707', '#e03131'] }))),
      tool === 'select' ? el('p.insp-help', t(TOOL_HELP.select)) : null,
      el('div.insp-sec', el('div.quick',
        el('button.quick-btn', { onclick: () => this.actions.importDialog() }, el('span', { html: icon('plus', 16) }), t('Import')),
        el('button.quick-btn', { onclick: () => this.actions.addText({}) }, el('span', { html: icon('title', 16) }), t('Add text')),
        el('button.quick-btn', { onclick: () => this.actions.runTool('subtitles') }, el('span', { html: icon('subtitles', 16) }), t('Subtitles')),
        el('button.quick-btn', { onclick: () => this.actions.exportDialog() }, el('span', { html: icon('export', 16) }), t('Export')))),
    ].filter(Boolean));
  }
}

export { clipEnd };
