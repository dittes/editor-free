// inspector.js
// Right panel: everything about the selected track: its sound, its effects and, for
// recordings, the input.

import { on, prefs } from './store.js';
import { el, showMenu, selectEl, checkboxEl, field } from './ui.js';
import { icon } from './icons.js';
import { tint } from './lib.js';
import { t } from './i18n.js';
import { FX_INFO, FX_PRESETS, FX_DEFAULTS, DELAY_TIMES, ROOMS } from './effects.js';
import { instrumentById } from './instruments.js';
import { PADS, kitById } from './kits.js';
import { noteName } from './theory.js';
import { mergeFx } from './doc.js';
import { trackIcon } from './timeline.js';
import { Recorder } from './recorder.js';

const FX_ICONS = { eq: 'sliders', comp: 'compress', drive: 'guitar', lofi: 'wave', chorus: 'layers', delay: 'comments', reverb: 'headphones', duck: 'drum' };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export class Inspector {
  constructor(node, player, actions, recorder) {
    this.node = node; this.player = player; this.actions = actions; this.recorder = recorder; this.open = new Set();
    on('inputlevel', v => { const b = this.node.querySelector('.in-meter i'); if (b) b.style.transform = `scaleX(${v ? Math.min(1, Math.max(0, 1 + 20 * Math.log10(v) / 54)) : 0})`; });
  }
  setSong(song) { this.song = song; this.sig = null; this.update(); }
  /** The panel is rebuilt only when something other than its own sliders changed it. */
  update() {
    const s = this.song, tr = s?.track; if (!s) return; if (this.busy) return;
    const sig = tr ? JSON.stringify([tr.id, tr.name, tr.inst, tr.kit, tr.sound, tr.sample, tr.pads, tr.fx, tr.lane, tr.color, s.tracks.map(x => [x.id, x.name, x.kind])]) : 'none'; if (sig === this.sig) return; this.sig = sig; const y = this.node.scrollTop;
    this.node.replaceChildren(...(tr ? this.build(tr) : [el('p.insp-help', t('Add a track to begin.'))])); this.node.scrollTop = y;
  }
  slider(label, min, max, step, value, set, fmt, name = 'Change sound') {
    const s = this.song, out = el('span.slider-val', fmt(value)), inp = tint(el('input.slider', { type: 'range', min, max, step, value, 'aria-label': t(label) }), min < 0); let before = null;
    inp.addEventListener('input', () => { this.busy = true; before ||= s.snapshot(); set(+inp.value); out.textContent = fmt(+inp.value); s.live(); });
    const done = () => { if (before) { const b = before; before = null; s.commit(name, b); } this.busy = false; this.sig = null; };
    inp.addEventListener('change', done); inp.addEventListener('dblclick', () => { const d = Math.min(max, Math.max(min, 0)); inp.value = d; inp.dispatchEvent(new Event('tint')); before ||= s.snapshot(); set(d); out.textContent = fmt(d); done(); });
    return el('div.prop', el('span.prop-label', t(label)), el('div.slider-row', inp, out));
  }

  build(tr) {
    const s = this.song, a = this.actions, T = () => s.trackById(tr.id), pct = v => `${Math.round(v * 100)} %`, signed = v => (v > 0 ? `+${Math.round(v * 100)}` : `${Math.round(v * 100)}`);
    const out = [el('div.insp-title', el('span', { html: icon(trackIcon(tr), 18) }), el('span.insp-name', tr.name || t('Track')), el('div.grow'), el('button.icon-btn.sm', { 'data-tip': 'More', 'data-menu-trigger': '', html: icon('more', 16), onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(a.trackMenu(tr), r.right, r.bottom + 4, { align: 'right' }); } }))];
    if (tr.kind === 'inst') {
      const inst = instrumentById(tr.inst), snd = tr.sound; let sam = null;
      if (tr.inst === 'sampler') { const src = tr.sample && s.sources.get(tr.sample.sourceId); sam = el('div.stack', el('button.btn.block', { onclick: () => a.pickSample(tr.id) }, el('span', { html: icon('open', 16) }), src ? src.name : t('Choose a sound file…')), src ? field('Note of the recording', selectEl(Array.from({ length: 73 }, (_, i) => [i + 24, noteName(i + 24)]), tr.sample.root, v => s.change('Change sound', () => { T().sample.root = +v; }))) : null, src ? this.slider('Start', 0, Math.max(.01, src.buffer.duration * .9), .005, tr.sample.start || 0, v => { T().sample.start = v; }, v => `${v.toFixed(2)} s`) : null, src ? checkboxEl('Higher keys play it higher', tr.sample.pitched !== false, v => s.change('Change sound', () => { T().sample.pitched = v; })) : null); }
      out.push(el('div.insp-sec', el('h3', t('Sound')), el('button.pick-sound', { 'data-menu-trigger': '', onclick: e => a.pickSound(tr, e.currentTarget) }, el('span', { html: icon(trackIcon(tr), 18) }), el('b', t(inst.name)), el('span', { html: icon('chevronDown', 14) })), sam,
        this.slider('Brightness', -1, 1, .02, snd.tone, v => { T().sound.tone = v; }, signed), this.slider('Slow start', 0, 1, .01, snd.attack, v => { T().sound.attack = v; }, pct), this.slider('Fade away', 0, 1, .01, snd.release, v => { T().sound.release = v; }, pct), this.slider('Octave', -2, 2, 1, snd.octave, v => { T().sound.octave = v; }, v => (v > 0 ? `+${v}` : v))));
    } else if (tr.kind === 'drums') {
      out.push(el('div.insp-sec', el('h3', t('Drum kit')), el('button.pick-sound', { 'data-menu-trigger': '', onclick: e => a.pickSound(tr, e.currentTarget) }, el('span', { html: icon('drum', 18) }), el('b', t(kitById(tr.kit).name)), el('span', { html: icon('chevronDown', 14) })),
        el('div.pads', PADS.map(p => { const own = tr.pads[p.key], b = el(`button.pad${own ? '.own' : ''}`, { title: own?.name || t(p.name) }, own?.name || t(p.name)); b.addEventListener('pointerdown', e => { if (!e.button) this.player.blip(T(), p.key, 105); }); b.addEventListener('contextmenu', e => { e.preventDefault(); showMenu(a.padMenu(tr, p.key), e.clientX, e.clientY); }); return b; })), el('p.hint', t('Click a pad to hear it. Right-click to use a sound of your own.'))));
    } else out.push(this.input(tr));
    out.push(this.effects(tr));
    return out;
  }

  input(tr) {
    const a = this.actions; if (!Recorder.supported) return el('div.insp-sec', el('h3', t('Recording')), el('p.hint', t('This browser cannot record here.')));
    const sel = el('select.input', { 'aria-label': t('Input') }, el('option', { value: '' }, t('Standard input'))); const fill = async () => { const list = await this.recorder.inputs().catch(() => []); sel.replaceChildren(el('option', { value: '' }, t('Standard input')), ...list.filter(d => d.id && d.id !== 'default').map(d => el('option', { value: d.id, selected: d.id === prefs('input') }, d.name))); }; fill();
    sel.addEventListener('change', async () => { prefs('input', sel.value || null); if (this.recorder.stream) await a.openInput(); });
    return el('div.insp-sec', el('h3', t('Recording')), sel, el('div.in-meter', { 'data-tip': 'Input level' }, el('i')), el('div.row.wrap', el('button.btn.grow', { onclick: async () => { await a.openInput(); fill(); } }, el('span', { html: icon('mic', 16) }), t('Test the input')), el('button.btn.danger-soft', { onclick: () => a.record(tr.id) }, el('span', { html: icon('record', 16) }), t('Record'))), el('p.hint', t('Wear headphones, so the song is not recorded along with you.')));
  }

  effects(tr) {
    const s = this.song, T = () => s.trackById(tr.id), presets = FX_PRESETS.filter(p => p.for === 'all' || p.for === tr.kind), others = s.tracks.filter(x => x.id !== tr.id), cur = presets.find(p => same(mergeFx(p.fx), tr.fx));
    return el('div.insp-sec', el('h3', t('Effects')), selectEl([...(cur ? [] : [['', 'Your own setting']]), ...presets.map(p => [p.id, p.name])], cur?.id || '', v => { if (v) s.change('Change effects', () => { const d = T().fx.duck; T().fx = mergeFx(presets.find(p => p.id === v).fx); if (d.on) T().fx.duck = d; }); }),
      ...Object.keys(FX_DEFAULTS).filter(k => k !== 'duck' || others.length).map(k => this.effect(tr, k, others)));
  }
  effect(tr, k, others) {
    const s = this.song, fx = tr.fx[k], info = FX_INFO[k], F = () => s.trackById(tr.id).fx[k], change = (key, v) => s.change('Change effects', () => { F()[key] = v; });
    const sw = el('input.switch', { type: 'checkbox', checked: fx.on, 'aria-label': t(info.name) }); sw.addEventListener('change', () => s.change(sw.checked ? 'Switch on effect' : 'Switch off effect', () => { F().on = sw.checked; if (k === 'duck' && !F().src) F().src = (others.find(x => x.kind === 'drums') || others[0]).id; }));
    const param = ([key, label, min, max, step, unit]) => {
      if (unit === 'beats') return field(label, selectEl(DELAY_TIMES.map(([v, l]) => [v, l]), DELAY_TIMES.reduce((a, b) => (Math.abs(b[0] - fx.time) < Math.abs(a[0] - fx.time) ? b : a))[0], v => change('time', +v)));
      if (unit === 'room') return field(label, selectEl(Object.entries(ROOMS).map(([id, r]) => [id, r.name]), fx.room, v => change('room', v)));
      if (unit === 'track') { const e = el('select.input', others.map(x => el('option', { value: x.id, selected: x.id === fx.src }, x.name))); e.addEventListener('change', () => change('src', e.value)); return field(label, e); }
      return this.slider(label, min, max, step, fx[key], v => { F()[key] = v; }, v => (unit === '%' ? `${Math.round(v * 100)} %` : unit === 'dB' ? `${v > 0 ? '+' : ''}${v} dB` : `${Math.round(v)} Hz`), 'Change effects');
    };
    return el(`div.fx${fx.on ? '.on' : ''}`, el('label.fx-head', el('span', { html: icon(FX_ICONS[k], 16) }), el('b', t(info.name)), sw), fx.on ? el('div.fx-body', info.params.map(param)) : null);
  }
}
