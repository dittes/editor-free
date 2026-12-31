// recorder.js
// Recording: a microphone or instrument onto audio tracks, and notes from a MIDI keyboard,
// the computer keyboard or the on-screen keys onto instrument and drum tracks.

import { state, emit, prefs } from './store.js';
import { audioContext } from './lib.js';
import { click } from './engine.js';
import { toBuffer, nearestPad } from './kits.js';
import { encodeWav } from './files.js';
import { uid } from './doc.js';
import { clamp, mod } from './theory.js';
import { takeStore } from '../../shared/takes.js';

// ─── Microphone ───────────────────────────────────────────────────────────────

let loaded = null;
/** A running recording is written to this browser every second, see shared/takes.js. */
export const takes = takeStore('musicstudio');

/** Puts the pieces from the worklet together: n samples from the time `from` on, null when there is only silence. */
function assemble(chunks, from, n, sr) {
  const count = Math.max(...chunks.map(c => c.chs.length)), chs = Array.from({ length: count }, () => new Float32Array(n));
  for (const { at, chs: x } of chunks) { const o = Math.round((at - from) * sr); for (let c = 0; c < count; c++) { const y = x[c] || x[0], a = Math.max(0, -o), z = Math.min(y.length, n - o); if (z > a) chs[c].set(y.subarray(a, z), o + a); } }
  // A microphone on one side of a stereo input, or the same signal twice, becomes mono
  const pk = chs.map(x => { let v = 0; for (let i = 0; i < x.length; i += 3) v = Math.max(v, Math.abs(x[i])); return v; }); let out = chs;
  if (count === 2) { if (pk[1] < pk[0] * .01) out = [chs[0]]; else if (pk[0] < pk[1] * .01) out = [chs[1]]; else { let d = 0; for (let i = 0; i < n; i += 7) d = Math.max(d, Math.abs(chs[0][i] - chs[1][i])); if (d < 1e-4) out = [chs[0]]; } }
  return Math.max(...pk) < 1e-5 ? null : { chs: out, peak: Math.max(...pk) };
}
const sourceOf = (name, chs, sr) => ({ id: uid('a'), name, buffer: toBuffer(chs, sr), bytes: encodeWav(chs, sr, { bits: 24 }), ext: 'wav', bpm: 0 });
/** The sound of a recording that a crash or a closed window cut off, or null. */
export function rebuild({ info, chunks }) {
  const last = chunks.at(-1), n = Math.round((last.at - info.from) * info.rate) + last.chs[0].length; if (n < info.rate * .15) return null;
  const r = assemble(chunks, info.from, n, info.rate); return r && sourceOf(info.name, r.chs, info.rate);
}
export class Recorder {
  constructor(player) { this.player = player; this.stream = null; this.node = null; this.chunks = []; this.level = 0; this.notes = new Map(); this.taken = []; }
  static get supported() { return !!navigator.mediaDevices?.getUserMedia && 'AudioWorkletNode' in window; }

  /** Opens the input. Browsers "improve" voices for calls; for music all of that is switched off. */
  async open() {
    const id = prefs('input'), want = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } };
    if (this.stream?.active && this.openId === id) return this.stream;
    this.close();
    try { this.stream = await navigator.mediaDevices.getUserMedia({ audio: { ...want, ...(id ? { deviceId: { exact: id } } : {}) } }); } catch (err) { if (!id || err.name === 'NotAllowedError') throw err; prefs('input', null); this.stream = await navigator.mediaDevices.getUserMedia({ audio: want }); }
    this.openId = prefs('input'); const ctx = audioContext(); await ctx.resume();
    await (loaded ||= ctx.audioWorklet.addModule(new URL('./record-worklet.js', import.meta.url)));
    this.src = ctx.createMediaStreamSource(this.stream); this.node = new AudioWorkletNode(ctx, 'capture', { numberOfOutputs: 1 });
    const mute = ctx.createGain(); mute.gain.value = 0; this.src.connect(this.node); this.node.connect(mute); mute.connect(ctx.destination); this.mute = mute;
    this.node.port.onmessage = e => { let p = 0; for (const x of e.data.chs) for (let i = 0; i < x.length; i += 4) p = Math.max(p, Math.abs(x[i])); this.level = p; if (this.taking) { this.chunks.push(e.data); this.take?.add(e.data); const sr = ctx.sampleRate; for (let i = 0; i < e.data.chs[0].length; i += 512) { let v = 0; for (let k = i; k < i + 512 && k < e.data.chs[0].length; k += 4) v = Math.max(v, Math.abs(e.data.chs[0][k])); this.onpeak?.(e.data.at + i / sr, v); } } emit('inputlevel', p); };
    return this.stream;
  }
  close() { this.src?.disconnect(); if (this.node) { this.node.port.postMessage('stop'); this.node.disconnect(); this.mute.disconnect(); } this.stream?.getTracks().forEach(x => x.stop()); this.stream = this.node = this.src = null; this.level = 0; emit('inputlevel', null); }
  async inputs() { const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'); return list.map((d, i) => ({ id: d.deviceId, name: d.label || `${i + 1}` })); }
  /** Seconds between a sound leaving the speakers and the same sound arriving in a recording. */
  get latency() { const c = audioContext(), inp = this.stream?.getAudioTracks()[0]?.getSettings?.().latency || 0; return (c.outputLatency || c.baseLatency || 0) + inp + state.latency / 1000; }

  // ─── Recording ─────────────────────────────────────────────────────────────

  /** Starts at the playhead after the count-in. */
  async start(track) {
    const p = this.player, s = p.song, audio = track.kind === 'audio'; if (audio) await this.open();
    const ctx = audioContext(); await ctx.resume(); p.stop(); this.track = track; this.chunks = []; this.taken = []; this.notes.clear(); this.beatStart = Math.max(0, Math.floor(p.pos / s.beatsPerBar + 1e-6) * s.beatsPerBar);
    const lead = state.countIn * s.beatsPerBar * s.spb; p.recording = true; state.recording = true; this.taking = audio;
    await p.play(this.beatStart, { lead }); this.t0 = p.segs[0].t; this.spb = s.spb; this.offsetLat = audio ? this.latency : 0;
    const unit = 4 / s.sig[1]; for (let k = 0; k < Math.round(lead / (unit * s.spb)); k++) click(ctx, p.clicks, this.t0 - lead + k * unit * s.spb, k % s.sig[0] === 0);
    this.take = audio ? takes.start({ name: track.name, from: this.t0 + this.offsetLat, rate: ctx.sampleRate }) : null;
    this.lead = lead; emit('recording');
  }
  beatAt(t) { return this.beatStart + (t - this.t0) / this.spb; }
  counting() { return state.recording && audioContext().currentTime < this.t0; }

  /** Ends the recording: { source } for audio, { notes, start } for notes, null when there is nothing. */
  async stop() {
    const p = this.player, ctx = audioContext(), now = ctx.currentTime; for (const id of [...this.notes.keys()]) this.up(id, now);
    if (this.taking) { await new Promise(r => setTimeout(r, Math.min(400, this.offsetLat * 1000 + 60))); this.taking = false; }
    p.recording = false; state.recording = false; const end = this.beatAt(now); p.stop(); emit('recording');
    if (this.track.kind !== 'audio') return this.taken.length ? { notes: this.taken, start: this.beatStart, end } : null;
    const sr = ctx.sampleRate, from = this.t0 + this.offsetLat, n = Math.round((now - this.t0) * sr); if (n < sr * .15 || !this.chunks.length) return null;
    const r = assemble(this.chunks, from, n, sr); this.chunks = []; if (!r) return { silent: true };
    return { source: sourceOf(this.track.name, r.chs, sr), start: this.beatStart, peak: r.peak };
  }

  /** Notes played while recording. t: context time. */
  down(id, pitch, v) { if (!state.recording || this.track.kind === 'audio') return; const t = audioContext().currentTime; if (t < this.t0 - .15) return; this.notes.set(id, { t, p: this.track.kind === 'drums' ? nearestPad(pitch) : pitch, v }); }
  up(id, t = audioContext().currentTime) { const n = this.notes.get(id); if (!n) return; this.notes.delete(id); const b = Math.max(0, (n.t - this.t0) / this.spb); this.taken.push({ id: uid('n'), b, d: Math.max(.06, (t - n.t) / this.spb), p: n.p, v: n.v }); }
}

/** Puts recorded notes on the track: into the clip that is already there, otherwise into a new one. */
export function placeNotes(song, track, rec, { snap = 0 } = {}) {
  const bar = song.beatsPerBar, notes = rec.notes.map(n => ({ ...n, b: snap ? Math.round(n.b / snap) * snap : n.b })), first = n => rec.start + n.b, end = rec.start + Math.max(...notes.map(n => n.b + n.d)), onset = Math.max(...notes.map(first));
  const there = song.clips.find(c => c.trackId === track.id && c.notes && c.start <= rec.start + 1e-6 && c.start + c.len > onset + 1e-6);
  if (there) {
    // A note held past the end makes the clip longer, up to the next one. Repeating clips keep their length.
    const next = Math.min(Infinity, ...song.clips.filter(c => c.trackId === track.id && c.start > there.start + 1e-6).map(c => c.start)), long = Math.min(next - there.start, Math.ceil((end - there.start - .25) / bar) * bar);
    if (long > there.len + 1e-6 && there.off === 0 && Math.abs(there.size - there.len) < 1e-6) there.size = there.len = long;
    for (const n of notes) there.notes.push({ ...n, b: mod(rec.start + n.b - there.start + there.off, there.size) }); for (const n of there.notes) n.d = clamp(n.d, .05, there.size - n.b); there.lib = null; return there;
  }
  // Up to a sixteenth over the bar line is a late release, not another bar
  const len = Math.ceil(Math.max(end - rec.start - .25, onset - rec.start + .01) / bar) * bar; for (const n of notes) n.d = Math.min(n.d, len - n.b);
  const c = song.addNoteClip(track.id, rec.start, { len, notes, name: track.name }); song.makeRoom([c.id]); return c;
}

// ─── MIDI keyboard and computer keyboard ──────────────────────────────────────

const ROW = { KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16 };
const DRUM_ROW = { KeyA: 36, KeyS: 38, KeyD: 42, KeyF: 46, KeyG: 39, KeyH: 45, KeyJ: 47, KeyK: 50, KeyL: 49, KeyW: 37, KeyE: 70, KeyT: 56, KeyY: 63, KeyU: 51 };
export class Keys {
  /** play(id, pitch, velocity) starts a note, play(id, pitch, 0) ends it. track() is the track being played. */
  constructor(play, track) { this.play = play; this.track = track; this.held = new Map(); this.midi = null; this.names = []; this.sustain = false; this.kept = new Set(); }
  keydown(e) {
    if (!state.keys || e.ctrlKey || e.metaKey || e.altKey) return false; const drums = this.track()?.kind === 'drums';
    if (e.code === 'KeyZ' || e.code === 'KeyX') { if (!e.repeat) { state.octave = clamp(state.octave + (e.code === 'KeyX' ? 1 : -1), 0, 8); emit('keys'); } return true; }
    const n = drums ? DRUM_ROW[e.code] : ROW[e.code]; if (n === undefined) return false; if (e.repeat || this.held.has(e.code)) return true;
    const p = drums ? n : clamp(n + (state.octave + 1) * 12, 0, 127); this.held.set(e.code, p); this.play(`k${e.code}`, p, state.velocity); return true;
  }
  keyup(e) { const p = this.held.get(e.code); if (p === undefined) return false; this.held.delete(e.code); this.play(`k${e.code}`, p, 0); return true; }
  release() { for (const [c, p] of this.held) this.play(`k${c}`, p, 0); this.held.clear(); for (const p of this.kept) this.play(`m${p}`, p, 0); this.kept.clear(); }
  static get midiSupported() { return !!navigator.requestMIDIAccess; }
  async connect() {
    if (!this.midi) { this.midi = await navigator.requestMIDIAccess(); this.midi.onstatechange = () => this.bind(); } this.bind(); return this.names;
  }
  bind() {
    this.names = []; for (const i of this.midi.inputs.values()) { this.names.push(i.name); i.onmidimessage = e => this.message(e.data); } emit('keys');
  }
  message([st, a, b]) {
    const cmd = st & 0xf0; if (cmd === 0x90 && b) { this.kept.delete(a); this.play(`m${a}`, a, b); } else if (cmd === 0x80 || cmd === 0x90) { if (this.sustain) this.kept.add(a); else this.play(`m${a}`, a, 0); } else if (cmd === 0xb0 && a === 64) { this.sustain = b >= 64; if (!this.sustain) { for (const p of this.kept) this.play(`m${p}`, p, 0); this.kept.clear(); } }
  }
}
