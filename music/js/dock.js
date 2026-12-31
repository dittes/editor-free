// dock.js
// The area below the timeline: the editor for the selected clip, the mixer and the
// on-screen keys.

import { state, emit, on, prefs } from './store.js';
import { tint } from './lib.js';
import { el, showMenu, selectEl, segmented, checkboxEl } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { NoteEditor, gridChoices } from './noteedit.js';
import { peaks, stretchOf } from './process.js';
import { roleOf, GROUP_OF } from './automix.js';
import { MASTER_STYLES } from './effects.js';
import { PADS } from './kits.js';
import { volPos, posVol, trackIcon } from './timeline.js';
import { clamp, isBlack, noteName, inKey } from './theory.js';

const TABS = [['edit', 'pencil', 'Editor'], ['mixer', 'sliders', 'Mixer'], ['keys', 'piano', 'Keys']];
const GROUPS = [['voice', 'Voice', 'mic'], ['drums', 'Drums', 'drum'], ['bass', 'Bass', 'bassClef'], ['chords', 'Chords', 'chord'], ['melody', 'Melody', 'wave']];
const db = v => (v <= -60 ? '−∞' : `${v > 0 ? '+' : ''}${v.toFixed(1)}`);

export class Dock {
  constructor(node, { player, actions, play }) {
    Object.assign(this, { node, player, actions, play }); this.notes = new NoteEditor(player, actions); this.tools = el('div.dock-tools'); this.body = el('div.dock-body'); this.mode = prefs('mixMode') || 'easy'; this.keyLow = 48;
    this.tabs = el('div.dock-tabs', { role: 'tablist' }, TABS.map(([id, ic, label]) => el('button.dock-tab', { role: 'tab', dataset: { id }, onclick: () => this.show(state.dock === id ? null : id) }, el('span', { html: icon(ic, 15) }), el('span', t(label)))));
    node.replaceChildren(el('div.dock-bar', this.tabs, this.tools, el('button.icon-btn.sm.dock-x', { 'data-tip': 'Hide', html: icon('chevronDown', 16), onclick: () => this.show(null) })), this.body);
    on('opendock', id => this.show(id)); on('meters', l => this.meters(l)); on('playhead', b => this.moveWave(b)); on('theme', () => this.drawWave()); on('keys', () => { if (state.dock === 'keys') this.renderTools(); });
    new ResizeObserver(() => this.drawWave()).observe(this.body);
  }
  setSong(song) { this.song = song; this.sig = null; this.update(); }
  show(id) { state.dock = id; prefs('dock', id || 'none'); this.sig = null; this.update(); emit('layout'); }

  update(reason) {
    const s = this.song; document.body.classList.toggle('dock-closed', !state.dock || state.dock === 'none'); for (const b of this.tabs.children) { const o = b.dataset.id === state.dock; b.classList.toggle('on', o); b.setAttribute('aria-selected', String(o)); } if (!s || !state.dock || state.dock === 'none' || this.busy) return;
    if (state.dock === 'edit') {
      const c = s.clip, sig = `edit:${c?.id}:${c?.type}`; if (sig !== this.sig) { this.sig = sig; this.body.replaceChildren(!c ? this.hint() : c.type === 'notes' ? this.notes.node : this.audio(c)); }
      if (c?.type === 'notes') this.notes.set(s, c); else if (c) { this.drawWave(); if (reason !== 'live') this.fillAudio(c); } if (reason !== 'live') this.renderTools();
    } else if (state.dock === 'mixer') {
      const sig = `mixer:${this.mode}:${JSON.stringify([s.tracks.map(tr => [tr.id, tr.name, tr.color, tr.mute, tr.solo, tr.inst, tr.kit, tr.fx, tr.vol, tr.pan]), s.master, s.trackId])}`; if (sig === this.sig || reason === 'live') return; this.sig = sig; const x = this.body.firstChild?.scrollLeft; this.body.replaceChildren(this.mode === 'easy' ? this.easy() : this.full()); if (x) this.body.firstChild.scrollLeft = x; this.renderTools();
    } else { const tr = s.track, sig = `keys:${tr?.id}:${tr?.kind}:${this.keyLow}:${s.key.root}${s.key.mode}`; if (sig === this.sig) return; this.sig = sig; this.body.replaceChildren(this.keys(tr)); this.renderTools(); }
  }
  hint() { const s = this.song; return el('div.dock-hint', el('span', { html: icon('pencil', 26) }), el('p', t(s.sel.length > 1 ? 'Several clips are selected. Select one to edit it here.' : 'Select a clip above to edit its notes or its sound here.'))); }

  renderTools() {
    const s = this.song, a = this.actions, n = this.notes, c = s?.clip, btn = (ic, tip, run, label, extra = {}) => el(`button.${label ? `btn.sm${ic === 'dice' ? '' : '.spare'}` : 'icon-btn.sm'}`, { 'data-tip': tip, 'aria-label': t(tip), onclick: run, ...extra }, el('span', { html: icon(ic, 16) }), label ? el('span.label', t(label)) : null); let out = [];
    if (state.dock === 'edit' && c?.type === 'notes') {
      const drums = s.trackById(c.trackId)?.kind === 'drums', bars = c.size / s.beatsPerBar;
      out = [segmented([['draw', 'Draw notes', 'pencil'], ['select', 'Select notes', 'select']], state.noteTool, v => { state.noteTool = v; }), el('label.mini', el('span', t('Grid')), selectEl(gridChoices, gridChoices.reduce((x, y) => (Math.abs(y[0] - n.grid) < Math.abs(x[0] - n.grid) ? y : x))[0], v => { prefs('noteGrid', +v); n.draw(); })),
        el('label.mini', el('span', t('Bars')), selectEl([...new Set([1, 2, 4, 8, 16, bars])].sort((x, y) => x - y).map(v => [v, String(+v.toFixed(2))]), bars, v => n.resizeClip(+v))), btn('dice', 'A new idea for this part', () => a.newIdea([c.id]), 'New idea'), btn('quantize', 'Move the notes onto the grid', () => n.quantize(), 'Straighten'), btn('humanize', 'Tiny differences, as if played by hand', () => n.humanize(), 'Human'),
        ...(drums ? [] : [btn('transpose', 'Move all notes that are out of key', () => n.toKey(), 'Into key'), btn('chevronUp', 'An octave up', () => n.transpose(12)), btn('chevronDown', 'An octave down', () => n.transpose(-12))]), btn('duplicate', 'Twice as long, notes repeated', () => n.double())];
    } else if (state.dock === 'edit' && c) out = [el('b.dock-name', c.name)];
    else if (state.dock === 'mixer') out = [segmented([['easy', 'Easy'], ['full', 'All tracks']], this.mode, v => { this.mode = v; prefs('mixMode', v); this.sig = null; this.update(); }), el('button.btn.sm.primary', { id: 'mixIt', 'data-tip': 'Measures every track and sets its volume', onclick: () => a.autoMix() }, el('span', { html: icon('wand', 15) }), t('Mix it for me'))];
    else if (state.dock === 'keys') out = [btn('chevronLeft', 'Octave down', () => this.moveKeys(-12)), btn('chevronRight', 'Octave up', () => this.moveKeys(12)), el('span.pc-only', checkboxEl('Computer keyboard plays notes', state.keys, () => a.toggleKeys())), btn('midi', 'Connect a MIDI keyboard', () => a.connectMidi(), 'MIDI keyboard')];
    this.tools.replaceChildren(...out);
  }

  // ─── Audio clip ────────────────────────────────────────────────────────────

  audio() { this.wave = el('canvas.wave-cv'); this.waveLine = el('div.tl-line'); this.ctl = el('div.audio-ctl'); const box = el('div.wave-box', this.wave, this.waveLine); box.addEventListener('pointerdown', e => { const c = this.song.clip; if (c && !e.button) this.player.seek(clamp(c.start + ((e.clientX - box.getBoundingClientRect().left) / box.clientWidth) * this.fullBeats - c.off, c.start, c.start + c.len)); }); return el('div.audio-ed', box, this.ctl); }
  get fullBeats() { const c = this.song.clip, s = this.song.sources.get(c.sourceId); return s.buffer.duration * stretchOf(this.song, c) / this.song.spb; }
  drawWave() {
    const c = this.song?.clip; if (state.dock !== 'edit' || c?.type !== 'audio' || !this.wave?.isConnected) return; const src = this.song.sources.get(c.sourceId); if (!src) return;
    const box = this.wave.parentNode, w = box.clientWidth, h = box.clientHeight, d = devicePixelRatio || 1; if (!w || !h) return; this.wave.width = w * d; this.wave.height = h * d; const g = this.wave.getContext('2d'); g.scale(d, d); const p = peaks(src), n = p.length, k = 10 ** (c.gain / 20), color = this.song.trackById(c.trackId).color, full = this.fullBeats;
    g.fillStyle = color; for (let x = 0; x < w; x++) { let a = Math.floor(x / w * n), z = Math.max(a + 1, Math.floor((x + 1) / w * n)); if (c.reverse) [a, z] = [n - z, n - a]; let v = 0; for (let i = a; i < z; i++) v = Math.max(v, p[i]); v = Math.max(1, Math.min(1, v * k) * (h - 12)); const b = x / w * full, inside = c.loop || (b >= c.off && b <= c.off + c.len); g.globalAlpha = inside ? .95 : .22; g.fillRect(x, h / 2 - v / 2, 1, v); }
    g.globalAlpha = 1; g.strokeStyle = color; g.lineWidth = 1.5; if (!c.loop) { const x0 = c.off / full * w, x1 = (c.off + c.len) / full * w, fi = c.fadeIn / this.song.spb / full * w, fo = c.fadeOut / this.song.spb / full * w; g.beginPath(); g.moveTo(x0, h - 3); g.lineTo(x0 + fi, 4); g.lineTo(x1 - fo, 4); g.lineTo(x1, h - 3); g.stroke(); } this.moveWave();
  }
  moveWave(b = this.player.beat()) { const c = this.song?.clip; if (state.dock !== 'edit' || c?.type !== 'audio' || !this.waveLine?.isConnected) return; const on = b >= c.start && b <= c.start + c.len; this.waveLine.style.visibility = on ? 'visible' : 'hidden'; if (on) { let at = b - c.start + c.off; if (c.loop) at %= c.size; this.waveLine.style.transform = `translateX(${at / this.fullBeats * this.wave.parentNode.clientWidth}px)`; } }
  fillAudio(c) {
    const s = this.song, C = () => s.clipById(c.id);
    const sl = (label, min, max, step, value, set, fmt, { fast = false, zero = 0 } = {}) => { const out = el('span.slider-val', fmt(value)), inp = tint(el('input.slider', { type: 'range', min, max, step, value, 'aria-label': t(label) }), min < 0); let before = null; inp.addEventListener('input', () => { this.busy = true; before ||= s.snapshot(); out.textContent = fmt(+inp.value); if (fast) { set(+inp.value); s.live(); this.drawWave(); } }); const done = () => { this.busy = false; before ||= s.snapshot(); set(+inp.value); const b = before; before = null; s.commit('Change clip', b); }; inp.addEventListener('change', done); inp.addEventListener('dblclick', () => { inp.value = zero; inp.dispatchEvent(new Event('tint')); done(); }); return el('div.prop', el('span.prop-label', t(label)), el('div.slider-row', inp, out)); };
    const bpm = el('input.input.num', { type: 'number', min: 40, max: 240, step: .1, value: c.srcBpm || '', placeholder: '–', 'aria-label': t('Tempo of the recording') }); bpm.addEventListener('keydown', e => e.stopPropagation()); bpm.addEventListener('change', () => this.actions.setWarp(c.id, true, +bpm.value || 0));
    this.ctl.replaceChildren(
      sl('Pitch', -12, 12, 1, c.pitch, v => { C().pitch = v; }, v => (v > 0 ? `+${v}` : `${v}`)), sl('Correct the pitch', 0, 100, 5, c.tune, v => { C().tune = v; }, v => (v ? `${v} %` : t('Off'))), sl('Loudness', -24, 18, .5, c.gain, v => { C().gain = v; }, v => `${v > 0 ? '+' : ''}${v} dB`, { fast: true }),
      sl('Fade in', 0, Math.min(10, c.len * s.spb), .05, c.fadeIn, v => { C().fadeIn = Math.min(v, C().len * s.spb - C().fadeOut); }, v => `${v.toFixed(1)} s`, { fast: true }), sl('Fade out', 0, Math.min(10, c.len * s.spb), .05, c.fadeOut, v => { C().fadeOut = Math.min(v, C().len * s.spb - C().fadeIn); }, v => `${v.toFixed(1)} s`, { fast: true }),
      el('div.audio-row', checkboxEl('Follow the song’s tempo', c.warp && !!c.srcBpm, v => this.actions.setWarp(c.id, v)), el('label.mini', bpm, el('span', 'BPM'))),
      el('div.audio-row', checkboxEl('Repeat', c.loop, v => s.change('Change clip', () => { const x = C(); x.loop = v; if (!v) { x.off = x.off % x.size; x.len = Math.min(x.len, x.size - x.off); } })), checkboxEl('Backwards', c.reverse, v => s.change('Change clip', () => { C().reverse = v; }))),
      el('div.audio-row', el('button.btn.sm', { type: 'button', dataset: { act: 'denoise' }, onclick: () => this.actions.removeNoise(c.id) }, el('span', { html: icon('wand', 14) }), t('Remove noise…'))));
  }

  // ─── Mixer ─────────────────────────────────────────────────────────────────

  /** A vertical fader with a meter beside it. */
  fader(value, set, label, id) {
    const s = this.song, out = el('span.fd-val', db(value)), inp = tint(el('input.fd', { type: 'range', min: 0, max: 1, step: .002, value: volPos(value), 'aria-label': `${t('Volume')} ${label}`, orient: 'vertical' })); let before = null;
    inp.addEventListener('input', () => { this.busy = true; before ||= s.snapshot(); const v = posVol(+inp.value); set(v); out.textContent = db(v); s.live(); }); const done = () => { this.busy = false; if (before) { const b = before; before = null; this.sig = null; s.commit('Change volume', b); } }; inp.addEventListener('change', done); inp.addEventListener('dblclick', () => { before ||= s.snapshot(); set(0); this.sig = null; done(); });
    return el('div.fd-wrap', el('div.fd-col', inp, el('div.fd-meter', { dataset: { id } }, el('i'))), out);
  }
  easy() {
    const s = this.song, groups = new Map(); for (const tr of s.tracks) { const g = GROUP_OF[roleOf(tr, s)] || 'chords'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(tr.id); }
    const one = (id, name, ic, ids) => { const mean = () => ids.reduce((a, i) => a + s.trackById(i).vol, 0) / ids.length; let base = null; return el('div.ez', el('span.ez-ic', { html: icon(ic, 20) }), el('b', t(name)), this.fader(mean(), v => { if (!base) base = { m: mean(), v: ids.map(i => s.trackById(i).vol) }; ids.forEach((i, k) => { s.trackById(i).vol = v <= -60 ? -60 : clamp(base.v[k] + v - base.m, -60, 6); }); clearTimeout(this.ezT); this.ezT = setTimeout(() => { base = null; }, 1200); }, t(name), ids.join(' ')), el('span.ez-n', ids.map(i => s.trackById(i).name).join(', '))); };
    const space = tint(el('input.fd', { type: 'range', min: 0, max: 2, step: .02, value: s.master.space ?? 1, 'aria-label': t('Reverb') })), out = el('span.fd-val', `${Math.round((s.master.space ?? 1) * 100)} %`); let before = null; space.addEventListener('input', () => { this.busy = true; before ||= s.snapshot(); s.master.space = +space.value; out.textContent = `${Math.round(space.value * 100)} %`; s.live(); }); space.addEventListener('change', () => { this.busy = false; this.sig = null; const b = before; before = null; if (b) s.commit('Change space', b); });
    return el('div.mix-easy', GROUPS.filter(([id]) => groups.has(id)).map(([id, name, ic]) => one(id, name, ic, groups.get(id))), el('div.ez', { 'data-tip': 'Echo and reverb of all tracks together' }, el('span.ez-ic', { html: icon('headphones', 20) }), el('b', t('Reverb')), el('div.fd-wrap', el('div.fd-col', space), out)), el('div.ez.master', el('span.ez-ic', { html: icon('volume', 20) }), el('b', t('Whole song')), this.fader(s.master.vol, v => { s.master.vol = v; }, t('Whole song'), 'master')), this.finish());
  }
  finish() { const s = this.song; return el('div.finish', el('b', t('Finishing')), el('div.finish-list', Object.entries(MASTER_STYLES).map(([id, m]) => el('button.chip', { 'aria-pressed': String(s.master.style === id), onclick: () => s.change('Change finishing', () => { s.master.style = id; }) }, t(m.name)))), el('p.hint', t('The last polish on the whole song: evens out the volume and keeps it from distorting.'))); }
  full() {
    const s = this.song, a = this.actions;
    return el('div.mix-full', s.tracks.map(tr => {
      const T = () => s.trackById(tr.id), pan = tint(el('input.slider', { type: 'range', min: -1, max: 1, step: .02, value: tr.pan, 'aria-label': `${t('Pan')} ${tr.name}`, 'data-tip': 'Left or right' }), true); let before = null; pan.addEventListener('input', () => { this.busy = true; before ||= s.snapshot(); const v = +pan.value; T().pan = Math.abs(v) < .05 ? 0 : v; s.live(); }); const done = () => { this.busy = false; this.sig = null; const b = before; before = null; if (b) s.commit('Change pan', b); }; pan.addEventListener('change', done); pan.addEventListener('dblclick', () => { before = s.snapshot(); T().pan = 0; done(); });
      const n = el(`div.ch${tr.id === s.trackId ? '.on' : ''}`, { style: { '--c': tr.color } }, el('div.ch-top', el('span', { html: icon(trackIcon(tr), 16) })), el('div.ch-fx', { 'data-tip': 'Effects' }, Object.entries(tr.fx).filter(([, f]) => f.on).map(([k]) => el('i', { title: k }))), pan, this.fader(tr.vol, v => { T().vol = v; }, tr.name, tr.id), el('div.ch-ms', el(`button.th-btn.mute${tr.mute ? '.on' : ''}`, { 'data-tip': 'Mute', 'aria-pressed': String(tr.mute), onclick: () => a.toggleTrack(tr.id, 'mute') }, 'M'), el(`button.th-btn.solo${tr.solo ? '.on' : ''}`, { 'data-tip': 'Solo', 'aria-pressed': String(tr.solo), onclick: e => a.toggleTrack(tr.id, 'solo', e.altKey) }, 'S')), el('div.ch-name', { title: tr.name }, tr.name));
      n.querySelector('.ch-top').addEventListener('click', () => s.selectTrack(tr.id)); n.querySelector('.ch-name').addEventListener('click', () => s.selectTrack(tr.id)); n.addEventListener('contextmenu', e => { e.preventDefault(); showMenu(a.trackMenu(tr), e.clientX, e.clientY); }); return n;
    }), el('div.ch.master', el('div.ch-top', el('span', { html: icon('volume', 16) })), el('div.ch-fx'), el('div.ch-gap'), this.fader(s.master.vol, v => { s.master.vol = v; }, t('Whole song'), 'master'), el('div.ch-name', t('Whole song'))), this.finish());
  }
  meters(l) {
    if (state.dock !== 'mixer') return; for (const m of this.body.querySelectorAll('.fd-meter')) { const id = m.dataset.id, v = !l ? 0 : id === 'master' ? Math.max(...l.master) : Math.max(0, ...id.split(' ').map(i => l.tracks[i] || 0)), k = v > .0015 ? clamp(1 + 20 * Math.log10(v) / 54, 0, 1) : 0; m.firstChild.style.transform = `scaleY(${k})`; m.classList.toggle('hot', v > .99); }
  }

  // ─── Keys ──────────────────────────────────────────────────────────────────

  moveKeys(d) { this.keyLow = clamp(this.keyLow + d, 12, 84); this.update(); }
  keys(tr) {
    if (!tr || tr.kind === 'audio') return el('div.dock-hint', el('span', { html: icon('piano', 26) }), el('p', t('Select an instrument or drum track to play it here.')));
    const press = (node, p) => { const id = e => `p${e.pointerId}`; node.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); try { node.releasePointerCapture(e.pointerId); } catch { /* none held */ } const r = node.getBoundingClientRect(), v = tr.kind === 'drums' ? 105 : clamp(Math.round(55 + (e.clientY - r.top) / r.height * 65), 40, 120); this.down = true; this.play(id(e), p, v); node.classList.add('lit'); }); node.addEventListener('pointerenter', e => { if (e.buttons && this.down && tr.kind !== 'drums') { this.play(id(e), p, 90); node.classList.add('lit'); } }); for (const n of ['pointerup', 'pointerleave', 'pointercancel']) node.addEventListener(n, e => { if (node.classList.contains('lit')) { node.classList.remove('lit'); this.play(id(e), p, 0); } }); return node; };
    if (tr.kind === 'drums') return el('div.big-pads', PADS.map(p => press(el('button.big-pad', { style: { '--c': tr.color }, dataset: { p: p.key } }, tr.pads[p.key]?.name || t(p.name)), p.key)));
    const wide = this.node.clientWidth || 900, count = clamp(Math.floor(wide / 40), 8, 28), out = []; let p = this.keyLow, white = 0; while (white < count && p < 109) { if (!isBlack(p)) { out.push([p, white]); white++; } else out.push([p, white]); p++; } const w = 100 / white;
    return el('div.piano', { style: { '--c': tr.color } }, out.filter(([q]) => !isBlack(q)).map(([q, i]) => press(el(`button.wk${inKey(q, this.song.key) ? '' : '.off'}`, { style: { left: `${i * w}%`, width: `${w}%` }, dataset: { p: q }, 'aria-label': noteName(q) }, q % 12 === 0 || q % 12 === this.song.key.root ? el('span', noteName(q)) : null), q)), out.filter(([q, i]) => isBlack(q) && i > 0 && i < white).map(([q, i]) => press(el(`button.bk${inKey(q, this.song.key) ? '' : '.off'}`, { style: { left: `${i * w - w * .3}%`, width: `${w * .6}%` }, dataset: { p: q }, 'aria-label': noteName(q) }), q)));
  }
  light(p, on) { const n = this.body.querySelector(`[data-p="${p}"]`); if (n) n.classList.toggle('held', on); }
}
