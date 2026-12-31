// inspector.js
// Right panel. Before and during a recording: sources, recording options and the look.
// Afterwards: the look, volumes and details of the finished recording.

import { on, SETTINGS, setSetting } from './store.js';
import { el, slider, selectEl, segmented, checkboxEl, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { BACKGROUNDS, frameSize, sceneOf } from './compose.js';
import { can, devices } from './capture.js';
import { clock, parseClock } from './doc.js';

const SCENES = [['bubble', 'sceneBubble', 'Camera in the corner'], ['side', 'sceneSide', 'Side by side'], ['screen', 'sceneScreen', 'Screen only'], ['camera', 'sceneCamera', 'Camera only']];

export class Inspector {
  constructor(root, viewer, actions) {
    this.root = root; this.viewer = viewer; this.actions = actions; this.doc = null;
    on('regionselect', () => { if (this.doc?.phase === 'ready') this.render(); });
    on('settings', key => { if (key !== 'notes' && this.doc?.live) this.render(); });
  }

  setDoc(doc) { this.doc = doc; this.render(); }

  /** A control that changes the look live and records one undo step when released. */
  live(label, apply) {
    let before = null;
    return (v, final = true) => {
      const doc = this.doc;
      before ??= doc.snapshot();
      apply(doc.edit, v);
      this.viewer.placeCamBox();
      this.viewer.placeZoomBox();
      if (doc.phase === 'ready') { this.viewer.player.applyVolume(); this.viewer.player.draw(); } else this.viewer.drawLive();
      if (final) { this.quiet = true; doc.commitFrom(label, before); this.quiet = false; before = null; }
    };
  }
  sec(title, ...children) { return el('div.insp-sec', el('h3', t(title)), ...children); }
  prop(label, control) { return el('div.prop', el('span.prop-label', t(label)), control); }

  render() {
    const doc = this.doc;
    if (this.quiet) return;
    if (!doc || doc.phase === 'processing') { this.root.replaceChildren(); return; }
    const top = this.root.scrollTop;
    const ready = doc.phase === 'ready';
    const head = el('div.insp-title', el('span', { html: icon(ready ? 'video' : 'recordDot', 18) }), el('span.grow', t(ready ? 'Recording' : 'New recording')));
    this.root.replaceChildren(...[head,
      ready ? this.nextSection() : null,
      ready ? this.editSection() : null,
      ready && this.doc.voiceTrack || ready && this.doc.systemTrack ? this.subtitleSection() : null,
      ...this.lookSections(),
      ready ? this.soundSection() : this.sourceSection(),
      ready ? this.infoSection() : this.optionSection()].filter(Boolean));
    this.root.scrollTop = top;
  }

  nextSection() {
    return el('div.insp-sec.next',
      el('button.btn.primary.block', { id: 'exportBtn', onclick: () => this.actions.exportDialog() }, el('span', { html: icon('export', 16) }), t(this.doc.hasPicture ? 'Export video…' : 'Export sound…')),
      el('button.btn.block', { id: 'toVideo', onclick: () => this.actions.toVideoStudio() }, el('span', { html: icon('film', 16) }), t('Edit in Video Studio')));
  }

  editSection() {
    const doc = this.doc, z = this.viewer.zoom, cut = this.viewer.sel?.kind === 'cuts' && doc.edit.cuts.find(c => c.id === this.viewer.sel.id);
    const btn = (ic, label, fn, id) => el('button.btn.sm', { id, onclick: fn }, el('span', { html: icon(ic, 14) }), t(label));
    return this.sec('Edit', el('div.insp-btns',
      btn('scissors', 'Cut out a part', () => this.actions.addCut(), 'addCut'),
      doc.voiceTrack ? btn('speed', 'Cut out pauses', () => this.actions.cutPauses(), 'cutPauses') : null,
      doc.hasPicture ? btn('zoomIn', 'Zoom in', () => this.actions.addZoom(), 'addZoom') : null),
    cut ? el('p.insp-note', t('The hatched part is left out. Drag its ends on the strip below, or remove it to get the part back.')) : null,
    z ? this.prop('Zoom', slider(1.2, 4, 0.1, z.scale, this.live('Change zoom', (e, v) => { const q = e.zooms.find(x => x.id === z.id); if (q) q.scale = v; }), v => `${(+v).toFixed(1)}×`)) : null,
    z ? el('p.insp-note', t('Drag the frame in the picture to what should be enlarged. Press Play to see it.')) : null);
  }

  subtitleSection() {
    const { subs } = this.doc.edit;
    const set = (label, k, v) => this.doc.change(label, e => { e.subs[k] = v; });
    if (!subs.cues.length) {
      return this.sec('Subtitles', el('button.btn.sm', { id: 'autoSubs', onclick: () => this.actions.autoSubtitles() }, el('span', { html: icon('subtitles', 14) }), t('Create automatically…')),
        el('p.insp-note', t('Written from the speech on this device, or typed in the panel on the left.')));
    }
    return this.sec('Subtitles',
      checkboxEl('Show in the video', subs.show, v => set('Show subtitles', 'show', v)),
      this.prop('Size', segmented([['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']], subs.size, v => set('Subtitle size', 'size', v))),
      this.prop('Position', segmented([['bottom', 'Bottom'], ['top', 'Top']], subs.place, v => set('Subtitle position', 'place', v))),
      el('button.btn.sm', { onclick: () => this.actions.showSubtitles() }, el('span', { html: icon('editText', 14) }), t('Edit text…')));
  }

  // ─── Look ───────────────────────────────────────────────────────────────────

  lookSections() {
    const doc = this.doc, look = doc.look;
    const dims = this.viewer.dims;
    const scene = sceneOf(look, dims);
    const out = [];
    const change = (label, fn) => doc.change(label, e => fn(e.look));
    if (dims.screen && dims.camera) {
      out.push(this.sec('Layout', el('div.scene-grid', { role: 'radiogroup', 'aria-label': t('Layout') }, ...SCENES.map(([id, ic, label]) =>
        el('button.scene', { role: 'radio', 'aria-checked': String(look.scene === id), dataset: { scene: id }, onclick: () => change('Layout', l => { l.scene = id; if (id === 'side' && l.bg === 'none') l.bg = 'graphite'; }) }, el('span', { html: icon(ic, 26) }), el('span', t(label)))))));
    }
    if (scene === 'bubble' || scene === 'side' || scene === 'camera') {
      const cam = look.cam;
      const place = (l, x, y) => {
        const s = frameSize(l, dims), m = Math.min(s.width, s.height);
        const h = l.cam.size * m, w = l.cam.shape === 'wide' ? h * 16 / 9 : h, edge = 0.04 * m;
        const dx = (w / 2 + edge) / s.width, dy = (h / 2 + edge) / s.height;
        return { x: x ? 1 - dx : dx, y: y ? 1 - dy : dy };
      };
      const corner = (x, y) => {
        const p = place(look, x, y);
        const here = Math.abs(p.x - cam.x) < 0.05 && Math.abs(p.y - cam.y) < 0.05;
        return el('button', { 'aria-label': t({ '0,0': 'Top left', '1,0': 'Top right', '0,1': 'Bottom left', '1,1': 'Bottom right' }[`${x},${y}`]), 'aria-pressed': String(here), dataset: { corner: `${x}${y}` }, onclick: () => change('Move camera', l => { Object.assign(l.cam, place(l, x, y)); }) });
      };
      out.push(this.sec('Camera',
        scene === 'bubble' ? this.prop('Shape', segmented([['circle', 'Circle'], ['rounded', 'Square'], ['wide', 'Wide']], cam.shape, v => change('Camera shape', l => { l.cam.shape = v; }))) : null,
        scene === 'bubble' ? this.prop('Size', slider(12, 80, 1, Math.round(cam.size * 100), this.live('Resize camera', (e, v) => { e.look.cam.size = v / 100; }), v => `${v} %`)) : null,
        scene === 'bubble' ? this.prop('Position', el('div.corners', corner(0, 0), corner(1, 0), corner(0, 1), corner(1, 1))) : null,
        checkboxEl('Mirror the camera', cam.mirror, v => change('Mirror camera', l => { l.cam.mirror = v; }))));
    }
    const shown = scene === 'voice' && look.bg === 'none' ? 'graphite' : look.bg;   // the waveform always has a background
    const sw = (id, css, label) => el('button.bg-sw', { 'aria-label': label, 'aria-pressed': String(shown === id), dataset: { bg: id }, style: { background: css }, onclick: () => change('Background', l => { l.bg = id; }) });
    const custom = el('input.sw-custom', { type: 'color', value: /^#/.test(look.bg) ? look.bg : '#ffffff', 'aria-label': t('Custom colour') });
    custom.addEventListener('change', () => change('Background', l => { l.bg = custom.value; }));
    out.push(this.sec('Background',
      el('div.bg-row', scene === 'voice' ? null : sw('none', 'transparent', t('None')), ...Object.entries(BACKGROUNDS).map(([id, [a, b]]) => sw(id, `linear-gradient(135deg, ${a}, ${b})`, t('Gradient'))), custom),
      look.bg !== 'none' && scene !== 'voice' ? this.prop('Margin', slider(0, 15, 0.5, look.padding * 100, this.live('Margin', (e, v) => { e.look.padding = v / 100; }), v => `${v} %`)) : null,
      look.bg !== 'none' && scene !== 'voice' ? this.prop('Round corners', slider(0, 8, 0.5, look.radius * 100, this.live('Round corners', (e, v) => { e.look.radius = v / 100; }), v => `${v} %`)) : null,
      scene !== 'voice' && (look.bg !== 'none' || scene === 'bubble') ? checkboxEl('Shadow', look.shadow, v => change('Shadow', l => { l.shadow = v; })) : null,
      this.prop('Format', selectEl([['source', 'As recorded'], ['16:9', '16:9 · YouTube, slides'], ['9:16', '9:16 · Reels, Shorts'], ['1:1', '1:1 · Square'], ['4:5', '4:5 · Feed']], look.aspect, v => change('Format', l => { l.aspect = v; if (v !== 'source' && l.bg === 'none') l.bg = 'graphite'; })))));
    return out;
  }

  // ─── Before recording ───────────────────────────────────────────────────────

  sourceSection() {
    const setup = this.doc.phase === 'setup';
    const box = this.sec('Sources');
    const pick = (kind, label, list, key) => {
      if (!list.length || !list.some(d => d.label)) return null;
      const s = el('select.input', { disabled: !setup, 'aria-label': t(label) }, ...list.map(d => el('option', { value: d.deviceId, selected: d.deviceId === this.actions.currentDevice(kind) }, d.label || t(label))));
      s.addEventListener('change', () => { setSetting(key, s.value); this.actions.toggleSource(kind, true); });
      return this.prop(label, s);
    };
    devices().then(({ cameras, mics }) => {
      const denoise = checkboxEl('Reduce background noise', SETTINGS.denoise, v => { setSetting('denoise', v); if (this.doc.session?.streams.mic) this.actions.toggleSource('mic', true); });
      const sound = checkboxEl('Record the computer’s sound', SETTINGS.systemAudio, v => setSetting('systemAudio', v));
      denoise.input.disabled = sound.input.disabled = !setup;
      box.append(...[pick('camera', 'Camera', cameras, 'cameraId'), pick('mic', 'Microphone', mics, 'micId'), denoise,
        can.screen ? sound : null,
        can.screen ? el('p.insp-note', t('Works in Chrome and Edge. Turn on sharing the sound in the browser’s own dialog when you choose the screen.')) : null].filter(Boolean));
    });
    return box;
  }

  optionSection() {
    const locked = this.doc.phase !== 'setup';
    const sec = this.sec('Recording options',
      this.prop('Countdown', selectEl([[0, 'No countdown'], [3, '3 s'], [5, '5 s'], [10, '10 s']], SETTINGS.countdown, v => setSetting('countdown', +v))),
      can.screen ? this.prop('Frames per second', segmented([[30, '30'], [60, '60']], SETTINGS.fps, v => { setSetting('fps', v); this.actions.applyFps(); })) : null,
      this.prop('Quality', segmented([['standard', 'Standard'], ['high', 'High']], SETTINGS.quality, v => setSetting('quality', v))),
      can.floating ? checkboxEl('Floating controls while recording', SETTINGS.floating, v => setSetting('floating', v)) : null,
      el('button.btn.sm', { onclick: () => this.actions.showNotes() }, el('span', { html: icon('teleprompter', 14) }), t('Speaker notes…')));
    if (locked) sec.querySelectorAll('input, select, button').forEach(n => { n.disabled = true; });
    return sec;
  }

  // ─── Afterwards ─────────────────────────────────────────────────────────────

  soundSection() {
    const doc = this.doc, v = doc.edit.volume;
    const vol = (label, key) => this.prop(label, slider(0, 200, 5, Math.round(v[key] * 100), this.live('Volume', (e, x) => { e.volume[key] = x / 100; }), x => `${x} %`));
    return this.sec('Sound',
      doc.voiceTrack ? vol('Voice', 'voice') : null,
      doc.systemTrack ? vol('Computer sound', 'system') : null,
      !doc.voiceTrack && !doc.systemTrack ? el('p.insp-note', t('This recording has no sound.')) : null);
  }

  infoSection() {
    const doc = this.doc;
    const time = (label, get, side) => {
      const i = el('input.input', { value: clock(get(), true), 'aria-label': t(label), spellcheck: false });
      i.addEventListener('change', () => { const x = parseClock(i.value); if (Number.isFinite(x)) this.viewer.trimTo(side, x, true); else i.value = clock(get(), true); });
      i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') i.blur(); });
      return this.prop(label, i);
    };
    const size = frameSize(doc.look, doc.tracks);
    const bytes = Object.values(doc.tracks).reduce((n, tr) => n + tr.blob.size, 0);
    return el('div',
      this.sec('Trim', el('div.geo', time('Start', () => doc.trimStart, 'start'), time('End', () => doc.trimEnd, 'end')),
        doc.trimmed ? el('button.btn.sm', { onclick: () => doc.change('Reset trim', e => { e.trim = { start: 0, end: null }; }) }, t('Reset trim')) : null),
      this.sec('Details', el('dl.info',
        el('dt', t('Length')), el('dd', clock(doc.length, true)),
        doc.hasPicture ? el('dt', t('Picture')) : null, doc.hasPicture ? el('dd', `${size.width} × ${size.height}`) : null,
        el('dt', t('Recorded')), el('dd', new Date(doc.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })),
        el('dt', t('Size')), el('dd', formatBytes(bytes)),
        el('dt', t('Kept in')), el('dd', t(doc.stored ? 'This browser' : 'This tab only')))));
  }
}
