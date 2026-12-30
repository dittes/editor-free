// inspector.js
// Right-hand properties panel: the time selection (millisecond-accurate
// start/end/duration), the selected clip, volume and normalize, fades, the
// master sound chain (3-band EQ, voice cleanup) and speed/pitch. Sliders work
// live while the audio plays; each finished move is one undo step.

import { state, emit, on, saveToolOpts } from './store.js';
import { el, segmented, checkboxEl, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { fmtTime, parseTime } from './doc.js';
import { fmtDb } from './viewer.js';
import { semitones } from './tools.js';

const TOOL_HELP = {
  select: 'Drag over the waveform to select a range. Drag a clip by its title bar, drag its edges to trim, and drag the small squares at the top to fade in or out.',
  split: 'Click a clip to cut it in two at that point.',
  hand: 'Drag to scroll. Hold Space with any tool to pan, or pinch with two fingers.',
};

export class Inspector {
  constructor(root, timeline, player, actions) {
    this.root = root; this.timeline = timeline; this.player = player; this.actions = actions;
    this.doc = null;
    on('selection', () => this.render());
    on('tool', () => this.render());
    on('selrange', () => this.updateRange());
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    if (!doc) { this.root.replaceChildren(); return; }
    this.onChange = e => { if (e.detail?.reason === 'live') this.updateLive(); else this.render(); };
    doc.addEventListener('change', this.onChange);
    this.render();
  }

  /** A slider that edits live and records one undo step when released. */
  liveSlider({ min, max, step, value, fmt, apply, label, key, reset = 0 }) {
    const doc = this.doc;
    let before = null;
    const out = el('span.slider-val', fmt(value));
    const input = el('input.slider', { type: 'range', min, max, step, value, 'aria-label': t(label), dataset: { key } });
    const set = v => { before ??= doc.snapshot(); apply(v); out.textContent = fmt(v); doc.live(); };
    const commit = () => { if (before) doc.commitFrom(label, before); before = null; };
    input.addEventListener('input', () => set(+input.value));
    input.addEventListener('change', commit);
    input.addEventListener('dblclick', () => { input.value = reset; set(reset); commit(); });
    return el('div.prop', el('span.prop-label', t(label)), el('div.slider-row', input, out));
  }

  timeInput(value, onCommit, key, label) {
    const input = el('input.input.time-in', { value: fmtTime(value), 'aria-label': t(label), dataset: { key }, inputmode: 'decimal', spellcheck: false });
    const commit = () => {
      const v = parseTime(input.value);
      if (isNaN(v) || v < 0) { input.classList.add('bad'); return; }
      input.classList.remove('bad');
      onCommit(v);
    };
    input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { commit(); input.select(); }
      if (e.key === 'Escape') { input.value = fmtTime(value); input.blur(); }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const v = parseTime(input.value);
        if (isNaN(v)) return;
        const d = (e.shiftKey ? 1 : e.altKey ? 0.001 : 0.01) * (e.key === 'ArrowUp' ? 1 : -1);
        input.value = fmtTime(Math.max(0, v + d));
        commit();
      }
    });
    input.addEventListener('change', commit);
    input.addEventListener('focus', () => input.select());
    return el('label.tfield', el('span', t(label)), input);
  }

  render() {
    const doc = this.doc;
    if (!doc) return;
    const keep = document.activeElement?.closest?.('.inspector') ? document.activeElement.dataset.key : null;
    const clip = state.selection && doc.clip(state.selection.objId);
    const secs = [];

    // Title
    const title = clip ? [icon('wave', 18), clip.name || t('Clip')] : state.tool !== 'select' ? [icon(state.tool === 'split' ? 'scissors' : 'hand', 18), t(state.tool === 'split' ? 'Split' : 'Hand')] : [icon('sliders', 18), t('Properties')];
    secs.push(el('div.insp-title', el('span', { html: title[0] }), el('span', title[1])));
    if (state.tool !== 'select' && !clip) secs.push(el('p.insp-help', t(TOOL_HELP[state.tool])));

    // Selection
    this.rangeBox = el('div');
    secs.push(el('div.insp-sec', el('h3', t('Selection')), this.rangeBox));
    this.fillRange();

    // Clip
    if (clip) {
      const c = clip;
      const name = el('input.input', { value: c.name || '', 'aria-label': t('Clip name'), dataset: { key: 'cname' } });
      name.addEventListener('change', () => doc.change('Rename clip', () => { doc.clip(c.id).name = name.value.trim(); }));
      name.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });
      secs.push(el('div.insp-sec', el('h3', t('Clip')),
        el('div.prop', el('span.prop-label', t('Name')), name),
        el('div.tgrid',
          this.timeInput(c.startSec, v => doc.change('Move clip', () => { doc.clip(c.id).startSec = doc.q(v); }), 'cstart', 'Position'),
          this.timeInput(c.durationSec, v => doc.change('Trim clip', () => doc.trimEnd(doc.clip(c.id), c.startSec + v)), 'clen', 'Length')),
        el('div.row.wrap.btn-row',
          el('button.btn.sm', { onclick: () => this.actions.selectClipRange(c.id) }, t('Select clip')),
          el('button.btn.sm', { onclick: () => this.actions.run('reverse') }, el('span', { html: icon('reverse', 14) }), t('Reverse')),
          el('button.btn.sm', { onclick: () => this.actions.deleteClip(c.id) }, el('span', { html: icon('trash', 14) }), t('Delete')))));
    }

    // Volume
    const tg = doc.target(clip?.id);
    const scope = { clip: 'Applies to the selected clip', range: 'Applies to the selection', all: 'Applies to the whole project' }[tg.kind];
    const volSec = el('div.insp-sec', el('h3', t('Volume')), el('p.scope', el('span', { html: icon(tg.kind === 'clip' ? 'wave' : tg.kind === 'range' ? 'trim' : 'tracks', 13) }), t(scope)));
    if (clip) {
      volSec.append(this.liveSlider({ min: -36, max: 24, step: 0.5, value: clip.gain, fmt: fmtDb, label: 'Clip gain', key: 'cgain', apply: v => { doc.clip(clip.id).gain = v; } }));
    } else {
      const amt = el('input.input.num', { type: 'number', step: 0.5, value: 3, 'aria-label': t('Change volume by'), dataset: { key: 'vamt' } });
      volSec.append(el('div.prop', el('span.prop-label', t('Change volume by')),
        el('div.row', amt, el('span.unit', 'dB'), el('div.grow'), el('button.btn.sm', { onclick: () => this.actions.changeGain(+amt.value || 0) }, t('Apply')))));
    }
    const target = el('input.input.num', { type: 'number', step: 0.5, max: 0, value: state.opts.normalize.targetDb, 'aria-label': t('Normalize to'), dataset: { key: 'ntarget' } });
    target.addEventListener('change', () => { state.opts.normalize.targetDb = Math.min(0, +target.value || -1); saveToolOpts(); });
    volSec.append(el('div.prop', el('span.prop-label', t('Normalize peak to')),
      el('div.row', target, el('span.unit', 'dBFS'), el('div.grow'), el('button.btn.sm', { onclick: () => this.actions.normalize(Math.min(0, +target.value || -1)) }, el('span', { html: icon('normalize', 14) }), t('Normalize')))));
    secs.push(volSec);

    // Fades
    const fadeSec = el('div.insp-sec', el('h3', t('Fade in / out')));
    const curveOf = clip ? clip.fadeCurve : state.opts.fade.curve;
    const curveSeg = segmented([['linear', 'Linear'], ['exp', 'Exponential'], ['scurve', 'S-curve']], curveOf, v => {
      if (clip) doc.change('Fade curve', () => { doc.clip(clip.id).fadeCurve = v; });
      state.opts.fade.curve = v; saveToolOpts();
    });
    if (clip) {
      const fadeIn = el('input.input.num', { type: 'number', min: 0, step: 0.1, value: +clip.fadeInSec.toFixed(3), 'aria-label': t('Fade in'), dataset: { key: 'fin' } });
      const fadeOut = el('input.input.num', { type: 'number', min: 0, step: 0.1, value: +clip.fadeOutSec.toFixed(3), 'aria-label': t('Fade out'), dataset: { key: 'fout' } });
      const setF = (k, v, label) => doc.change(label, () => { const c = doc.clip(clip.id); c[k] = Math.max(0, v || 0); if (k === 'fadeInSec') c.fadeOutSec = Math.min(c.fadeOutSec, c.durationSec - c.fadeInSec); doc.fixFades(c); });
      fadeIn.addEventListener('change', () => setF('fadeInSec', +fadeIn.value, 'Fade in'));
      fadeOut.addEventListener('change', () => setF('fadeOutSec', +fadeOut.value, 'Fade out'));
      [fadeIn, fadeOut].forEach(i => i.addEventListener('keydown', e => e.stopPropagation()));
      fadeSec.append(el('div.row.three',
        el('label.field', el('span.field-label', t('Fade in')), el('div.row', fadeIn, el('span.unit', 's'))),
        el('label.field', el('span.field-label', t('Fade out')), el('div.row', fadeOut, el('span.unit', 's')))));
    } else {
      const fin = el('input.input.num', { type: 'number', min: 0, step: 0.1, value: state.opts.fade.inSec, 'aria-label': t('Fade in'), dataset: { key: 'gfin' } });
      const fout = el('input.input.num', { type: 'number', min: 0, step: 0.1, value: state.opts.fade.outSec, 'aria-label': t('Fade out'), dataset: { key: 'gfout' } });
      fin.addEventListener('change', () => { state.opts.fade.inSec = Math.max(0, +fin.value || 0); saveToolOpts(); });
      fout.addEventListener('change', () => { state.opts.fade.outSec = Math.max(0, +fout.value || 0); saveToolOpts(); });
      [fin, fout].forEach(i => i.addEventListener('keydown', e => e.stopPropagation()));
      if (tg.kind === 'range') {
        fadeSec.append(el('div.row.wrap.btn-row',
          el('button.btn.sm', { onclick: () => this.actions.fade('in') }, el('span', { html: icon('fadeIn', 14) }), t('Fade in selection')),
          el('button.btn.sm', { onclick: () => this.actions.fade('out') }, el('span', { html: icon('fadeOut', 14) }), t('Fade out selection'))));
      } else {
        fadeSec.append(el('div.row.three',
          el('label.field', el('span.field-label', t('At the start')), el('div.row', fin, el('span.unit', 's'))),
          el('label.field', el('span.field-label', t('At the end')), el('div.row', fout, el('span.unit', 's')))),
        el('button.btn.sm.block', { onclick: () => this.actions.fade('both', { inSec: +fin.value || 0, outSec: +fout.value || 0 }) }, t('Apply fades')));
      }
    }
    fadeSec.append(el('div.prop', el('span.prop-label', t('Curve')), curveSeg));
    secs.push(fadeSec);

    // Speed & pitch: of the clip, or of everything the action applies to
    const speedOf = clip || doc.clips[0], now = speedOf ? doc.soundOf(speedOf) : { speed: 1, pitch: 0 };
    let speed = now.speed, pitch = now.pitch;
    const set = () => { if (clip) this.actions.setSound({ speed, pitch }); };
    const keepPitch = checkboxEl('Keep the pitch when the speed changes', state.opts.speed.keepPitch, v => { state.opts.speed.keepPitch = v; saveToolOpts(); if (clip && now.speed !== 1) this.actions.setSound(); });
    secs.push(el('div.insp-sec', el('h3', t('Speed & pitch')),
      this.stepSlider('Speed', 50, 200, Math.round(speed * 100), 100, 'speed', v => `${v} %`, v => { speed = v / 100; set(); }),
      this.stepSlider('Pitch', -12, 12, pitch, 0, 'pitch', semitones, v => { pitch = v; set(); }),
      keepPitch,
      clip ? null : el('button.btn.sm.block', { onclick: () => this.actions.setSound({ speed, pitch }) }, t('Apply'))));

    // Master sound
    const fx = doc.effects;
    const fxSlider = (label, k, key) => this.liveSlider({ min: -12, max: 12, step: 0.5, value: fx[k], fmt: fmtDb, label, key, apply: v => { doc.effects[k] = v; } });
    const hp = checkboxEl('Rumble filter (high-pass)', fx.highPassHz > 0, v => doc.change('Rumble filter', () => { doc.effects.highPassHz = v ? 80 : 0; }));
    const comp = checkboxEl('Gentle compression', fx.compressor, v => doc.change('Compression', () => { doc.effects.compressor = v; }));
    const norm = checkboxEl('Normalize output', fx.normalizePeakDb != null, v => doc.change('Normalize output', () => { doc.effects.normalizePeakDb = v ? state.opts.normalize.targetDb : null; }));
    const hpHz = fx.highPassHz > 0 ? this.liveSlider({ min: 40, max: 200, step: 5, value: fx.highPassHz, fmt: v => `${v} Hz`, label: 'Cut below', key: 'hphz', reset: 80, apply: v => { doc.effects.highPassHz = v; } }) : null;
    secs.push(el('div.insp-sec', el('h3', t('Equalizer')),
      fxSlider('Bass', 'eqLowDb', 'eql'), fxSlider('Mids', 'eqMidDb', 'eqm'), fxSlider('Treble', 'eqHighDb', 'eqh')));
    secs.push(el('div.insp-sec', el('h3', t('Voice cleanup')),
      el('p.scope', t('Removes low rumble and evens out loud and quiet parts. Ideal for podcasts and voice memos.')),
      hp, hpHz, comp, norm,
      el('button.btn.sm.block', { onclick: () => this.actions.run('voice') }, el('span', { html: icon('voice', 14) }), t('One-click voice cleanup')),
      el('button.btn.sm.block', { onclick: () => this.actions.run('noise') }, el('span', { html: icon('noise', 14) }), t('Remove noise…'))));

    this.root.replaceChildren(...secs);
    if (keep) this.root.querySelector(`[data-key="${keep}"]`)?.focus();
  }

  /** A slider for a calculation: it runs once, when the slider is let go. */
  stepSlider(label, min, max, value, reset, key, fmt, onSet) {
    const out = el('span.slider-val', fmt(value));
    const input = el('input.slider', { type: 'range', min, max, step: 1, value, 'aria-label': t(label), dataset: { key } });
    input.addEventListener('input', () => { out.textContent = fmt(+input.value); });
    input.addEventListener('change', () => onSet(+input.value));
    input.addEventListener('dblclick', () => { input.value = reset; out.textContent = fmt(reset); onSet(reset); });
    return el('div.prop', el('span.prop-label', t(label)), el('div.slider-row', input, out));
  }

  fillRange() {
    const doc = this.doc, box = this.rangeBox;
    if (!box) return;
    const sel = doc.selection;
    const s = sel?.startSec ?? this.player.time(), e = sel?.endSec ?? s;
    const setSel = (a, b) => {
      a = Math.max(0, a); b = Math.max(a, b);
      doc.selection = b - a > 0 ? { startSec: doc.q(a), endSec: doc.q(b) } : null;
      if (!doc.selection) this.player.seek(a);
      emit('selrange');
      this.timeline.invalidate();
    };
    const has = !!sel;
    box.replaceChildren(
      el('div.tgrid.three',
        this.timeInput(s, v => setSel(v, Math.max(v, e)), 'ss', 'Start'),
        this.timeInput(e, v => setSel(Math.min(s, v), v), 'se', 'End'),
        this.timeInput(e - s, v => setSel(s, s + v), 'sd', 'Length')),
      el('div.btn-grid',
        el('button.btn.sm', { disabled: !has, onclick: () => this.actions.keepSelection(), 'data-tip': 'Keep only the selection' }, el('span', { html: icon('trim', 14) }), t('Trim')),
        el('button.btn.sm', { disabled: !has, onclick: () => this.actions.deleteSelection(), 'data-tip': 'Delete the selection and close the gap' }, el('span', { html: icon('scissors', 14) }), t('Delete')),
        el('button.btn.sm', { disabled: !has, onclick: () => this.actions.silenceSelection() }, el('span', { html: icon('silence', 14) }), t('Silence')),
        el('button.btn.sm', { onclick: () => this.actions.split() }, el('span', { html: icon('splitClip', 14) }), t('Split'))),
      el('div.btn-grid.three',
        el('button.btn.sm', { onclick: () => this.actions.selectAll() }, t('Select all')),
        el('button.btn.sm', { disabled: !has, onclick: () => { doc.selection = null; emit('selrange'); this.timeline.invalidate(); } }, t('Clear')),
        el('button.btn.sm', { disabled: !has, 'aria-pressed': String(state.loop), onclick: () => this.actions.toggleLoop(), 'data-key': 'L', 'data-tip': 'Loop the selection' }, el('span', { html: icon('loop', 14) }), t('Loop'))),
    );
  }

  updateRange() {
    if (!this.doc) return;
    const keep = document.activeElement?.closest?.('.inspector') ? document.activeElement.dataset.key : null;
    // A new range changes what Volume/Fade apply to, so redraw those too (but not while typing)
    if (keep && ['ss', 'se', 'sd'].includes(keep)) { this.fillRange(); this.root.querySelector(`[data-key="${keep}"]`)?.focus(); return; }
    this.render();
  }

  updateLive() {
    // Drags on the timeline: keep the clip numbers in step without rebuilding the panel
    const clip = state.selection && this.doc.clip(state.selection.objId);
    if (!clip) return;
    const set = (key, v) => { const n = this.root.querySelector(`[data-key="${key}"]`); if (n && document.activeElement !== n) n.value = v; };
    set('cstart', fmtTime(clip.startSec)); set('clen', fmtTime(clip.durationSec));
    set('fin', +clip.fadeInSec.toFixed(3)); set('fout', +clip.fadeOutSec.toFixed(3));
  }
}

export { toast };
