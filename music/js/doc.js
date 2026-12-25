// doc.js
// The song: tempo, key, chords, tracks and clips. Every position and length is counted in
// beats (quarter notes), so a tempo change moves everything together. Recordings and
// imported audio live in doc.sources and never change; clips only point to them.
// Edits go through doc.change(label, fn), which keeps the undo history.

import { clamp, mod, PROGRESSIONS } from './theory.js';
import { instrumentById } from './instruments.js';
import { loopNotes } from './loops.js';
import { FX_DEFAULTS, MASTER_DEFAULTS } from './effects.js';

let n = 0;
export const uid = p => `${p}${Date.now().toString(36).slice(-5)}${(++n).toString(36)}`;
export const COLORS = ['#8b5cf6', '#ec4899', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#6366f1', '#14b8a6', '#d946ef', '#84cc16'];
export const LANES = { vol: { name: 'Volume', def: 1, min: 0, max: 1 }, pan: { name: 'Pan', def: 0, min: -1, max: 1 }, filter: { name: 'Filter', def: 1, min: 0, max: 1 } };

export class Song extends EventTarget {
  constructor(name = 'Untitled') {
    super();
    this.id = uid('d');
    this.name = name;
    this.bpm = 100;
    this.sig = [4, 4];
    this.key = { root: 9, mode: 'minor' };
    this.chords = [...PROGRESSIONS.minor[0]];
    this.swing = 0;
    this.tracks = [];
    this.clips = [];
    this.sections = [];           // { id, name, start, len }
    this.master = structuredClone(MASTER_DEFAULTS);
    this.loop = { on: false, s: 0, e: 16 };
    this.meta = { title: '', artist: '' };
    this.grid = 'auto';
    this.sources = new Map();     // id -> { id, name, buffer, bytes, ext, bpm }
    this.trackId = null;          // the selected track
    this.sel = [];                // selected clip ids
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.fileHandle = null;
    this.recentId = null;
  }

  // ─── Questions ─────────────────────────────────────────────────────────────

  get beatsPerBar() { return this.sig[0] * 4 / this.sig[1]; }
  get spb() { return 60 / this.bpm; }                      // seconds per beat
  get end() { return this.clips.reduce((m, c) => Math.max(m, c.start + c.len), 0); }
  get track() { return this.tracks.find(t => t.id === this.trackId) || this.tracks[0] || null; }
  trackById(id) { return this.tracks.find(t => t.id === id); }
  clipById(id) { return this.clips.find(c => c.id === id); }
  clipsOf(trackId) { return this.clips.filter(c => c.trackId === trackId).sort((a, b) => a.start - b.start); }
  get selected() { const s = new Set(this.sel); return this.clips.filter(c => s.has(c.id)); }
  /** The one clip the editor below the timeline shows. */
  get clip() { return this.sel.length === 1 ? this.clipById(this.sel[0]) : null; }
  barsOf(beats) { return Math.max(1, Math.ceil(beats / this.beatsPerBar - 1e-6)); }
  position(beat) {
    const b = Math.floor(beat / this.beatsPerBar + 1e-9), unit = 4 / this.sig[1], rest = beat - b * this.beatsPerBar, k = Math.floor(rest / unit + 1e-9);
    return `${b + 1}.${k + 1}.${Math.floor((rest - k * unit) / unit * 4 + 1e-6) + 1}`;
  }

  // ─── Undo ──────────────────────────────────────────────────────────────────

  snapshot() {
    return structuredClone({ bpm: this.bpm, sig: this.sig, key: this.key, chords: this.chords, swing: this.swing, tracks: this.tracks, clips: this.clips, sections: this.sections, master: this.master, loop: this.loop, meta: this.meta, trackId: this.trackId, sel: this.sel });
  }
  restore(s) { Object.assign(this, structuredClone(s)); }

  change(label, fn) {
    const before = this.snapshot(), res = fn();
    this.push(label, before);
    return res;
  }
  /** Closes a change that was made live (dragging, sliders). */
  commit(label, before) {
    const strip = s => JSON.stringify({ ...s, sel: 0, trackId: 0 });
    if (strip(before) === strip(this.snapshot())) { this.touch('select'); return false; }
    this.push(label, before);
    return true;
  }
  push(label, before) {
    this.undoStack.push({ label, state: before });
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.touch('edit');
  }
  undo() { return this.step(this.undoStack, this.redoStack); }
  redo() { return this.step(this.redoStack, this.undoStack); }
  step(from, to) {
    const s = from.pop(); if (!s) return null;
    to.push({ label: s.label, state: { ...this.snapshot(), ...(s.state.name ? { name: this.name, made: this.made } : {}) } });
    this.restore(s.state); this.touch('edit');
    return s.label;
  }
  touch(reason) {
    if (reason === 'edit') this.dirty = true;
    this.dispatchEvent(new CustomEvent('change', { detail: { reason } }));
  }
  live() { this.touch('live'); }
  select(ids, { add = false } = {}) {
    this.sel = add ? [...new Set([...this.sel, ...ids])] : [...new Set(ids)];
    const c = this.clipById(this.sel.at(-1)); if (c) this.trackId = c.trackId;
    this.touch('select');
  }
  selectTrack(id) { if (this.trackId !== id) { this.trackId = id; this.touch('select'); } }
  saved() { this.dirty = false; this.touch('saved'); }

  // ─── Building blocks (call inside change) ──────────────────────────────────

  addTrack({ kind = 'inst', name, inst = 'piano', kit = 'studio', index, fx = {}, ...rest } = {}) {
    const used = this.tracks.map(t => t.color), color = COLORS.find(c => !used.includes(c)) || COLORS[this.tracks.length % COLORS.length];
    const tr = {
      id: uid('t'), kind, name: name || '', color, vol: kind === 'audio' ? 0 : kind === 'drums' ? -3 : -6, pan: 0, mute: false, solo: false,
      ...(kind === 'inst' ? { inst, sound: { tone: 0, attack: 0, release: 0, octave: 0 }, sample: null } : {}),
      ...(kind === 'drums' ? { kit, pads: {} } : {}),
      fx: mergeFx(fx), auto: { vol: [], pan: [], filter: [] }, lane: null, ...rest,
    };
    this.tracks.splice(index ?? this.tracks.length, 0, tr);
    this.trackId = tr.id;
    return tr;
  }

  addNoteClip(trackId, start, { len = this.beatsPerBar * 4, notes = [], name = '', lib = null } = {}) {
    const c = { id: uid('c'), trackId, type: 'notes', name, start, len, off: 0, size: len, loop: true, mute: false, notes: notes.map(x => ({ id: uid('n'), v: 96, ...x })), lib };
    this.clips.push(c); return c;
  }
  addAudioClip(trackId, start, source, { name = source.name, loop = false, warp = false, ...rest } = {}) {
    const beats = warp && source.bpm ? source.buffer.duration * source.bpm / 60 : source.buffer.duration / this.spb;
    const c = { id: uid('c'), trackId, type: 'audio', name, sourceId: source.id, start, len: beats, off: 0, size: beats, loop, mute: false, gain: 0, fadeIn: 0, fadeOut: 0, pitch: 0, reverse: false, warp, srcBpm: source.bpm || 0, tune: 0, ...rest };
    this.clips.push(c); return c;
  }
  /** A clip from the loop library. It follows the song's key and chords until its notes are edited. */
  addLoop(trackId, start, loop) {
    const { notes, size } = loopNotes(loop.id, this);
    return this.addNoteClip(trackId, start, { len: size, notes, name: loop.name, lib: loop.id });
  }

  removeClips(ids) { const s = new Set(ids); this.clips = this.clips.filter(c => !s.has(c.id)); this.sel = this.sel.filter(id => !s.has(id)); }
  removeTrack(id) {
    const i = this.tracks.findIndex(t => t.id === id);
    this.removeClips(this.clips.filter(c => c.trackId === id).map(c => c.id));
    this.tracks.splice(i, 1);
    for (const t of this.tracks) if (t.fx.duck.src === id) { t.fx.duck.on = false; t.fx.duck.src = null; }
    this.trackId = (this.tracks[i] || this.tracks[i - 1])?.id || null;
  }

  copyClip(c, patch = {}) { const x = structuredClone(c); x.id = uid('c'); x.notes?.forEach(m => { m.id = uid('n'); }); return Object.assign(x, patch); }

  /** Cut a clip in two at a position in the song. */
  splitClip(c, beat) {
    if (beat <= c.start + .01 || beat >= c.start + c.len - .01) return null;
    const d = beat - c.start, right = this.copyClip(c, { start: beat, len: c.len - d, off: c.loop ? mod(c.off + d, c.size) : c.off + d, fadeIn: 0 });
    c.len = d; if (c.type === 'audio') c.fadeOut = 0;
    this.clips.push(right);
    return right;
  }

  /** New clips push away what they are dropped on: overlapped parts of other clips on the track are cut off. */
  makeRoom(ids) {
    const mine = new Set(ids);
    for (const c of this.clips.filter(x => mine.has(x.id))) {
      const s = c.start, e = c.start + c.len;
      for (const o of [...this.clips]) {
        if (mine.has(o.id) || o.trackId !== c.trackId || o.start >= e - 1e-6 || o.start + o.len <= s + 1e-6) continue;
        const oe = o.start + o.len;
        if (o.start >= s - 1e-6 && oe <= e + 1e-6) { this.removeClips([o.id]); continue; }
        if (oe > e + 1e-6) {
          const right = o.start < s - 1e-6 ? this.copyClip(o) : o, d = e - o.start;
          right.off = right.loop ? mod(o.off + d, o.size) : o.off + d; right.len = oe - e; right.start = e;
          if (right !== o) { this.clips.push(right); o.len = s - o.start; }
        } else o.len = s - o.start;
      }
    }
  }

  /** Changes the tempo. Recordings that don't follow the tempo keep their length in seconds. */
  setTempo(bpm) {
    bpm = clamp(Math.round(bpm * 100) / 100, 30, 300);
    const k = bpm / this.bpm;
    for (const c of this.clips) if (c.type === 'audio' && !(c.warp && c.srcBpm)) { c.len *= k; c.off *= k; c.size *= k; }
    this.bpm = bpm;
  }

  /** Makes every loop from the library play the song's current key and chords. */
  refreshLoops() {
    for (const c of this.clips) if (c.lib) { const r = loopNotes(c.lib, this); if (r) c.notes = r.notes.map(x => ({ id: uid('n'), ...x })); }
  }
  setKey(root, mode) {
    const d = mod(root - this.key.root + 6, 12) - 6, modeChanged = mode !== this.key.mode;
    this.key = { root, mode };
    if (modeChanged) this.chords = [...PROGRESSIONS[mode][0]];
    if (d) for (const c of this.clips) if (c.notes && !c.lib && this.trackById(c.trackId)?.kind === 'inst') for (const x of c.notes) x.p = clamp(x.p + d, 0, 127);
    this.refreshLoops();
  }

  /** Room for "beats" more at a position (positive), or takes them out (negative): everything behind moves. */
  shiftFrom(beat, beats) {
    const all = [...this.clips];
    for (const c of all) if (c.start < beat - 1e-6 && c.start + c.len > beat + 1e-6) this.splitClip(c, beat);
    if (beats < 0) {
      const e = beat - beats;
      for (const c of [...this.clips]) if (c.start < e - 1e-6 && c.start + c.len > e + 1e-6) this.splitClip(c, e);
      this.removeClips(this.clips.filter(c => c.start >= beat - 1e-6 && c.start < e - 1e-6).map(c => c.id));
    }
    for (const c of this.clips) if (c.start >= beat - 1e-6) c.start += beats;
    for (const t of this.tracks) for (const k of Object.keys(t.auto)) {
      if (beats < 0) t.auto[k] = t.auto[k].filter(p => p.b < beat || p.b >= beat - beats);
      for (const p of t.auto[k]) if (p.b >= beat - 1e-6) p.b += beats;
    }
    if (beats < 0) this.sections = this.sections.filter(s => s.start < beat - 1e-6 || s.start >= beat - beats - 1e-6);
    for (const s of this.sections) if (s.start >= beat - 1e-6) s.start += beats;
  }
  duplicateSection(s) {
    const from = s.start, len = s.len, at = from + len;
    for (const b of [from, at]) for (const c of [...this.clips]) this.splitClip(c, b);
    const part = this.clips.filter(c => c.start >= from - 1e-6 && c.start < at - 1e-6).map(c => this.copyClip(c, { start: c.start + len }));
    this.shiftFrom(at, len);
    this.clips.push(...part);
    const copy = { ...s, id: uid('s'), start: at };
    this.sections.push(copy); this.sections.sort((a, b) => a.start - b.start);
    return copy;
  }
  /** Swaps a section with its neighbour. */
  moveSection(s, dir) {
    const list = [...this.sections].sort((a, b) => a.start - b.start), i = list.indexOf(s), o = list[i + dir]; if (!o) return;
    const [a, b] = dir < 0 ? [o, s] : [s, o]; if (Math.abs(a.start + a.len - b.start) > 1e-6) return;
    const s0 = a.start, s1 = b.start, end = b.start + b.len;
    for (const x of [s0, s1, end]) for (const c of [...this.clips]) this.splitClip(c, x);
    for (const c of this.clips) {
      if (c.start >= s0 - 1e-6 && c.start < s1 - 1e-6) c.start += b.len;
      else if (c.start >= s1 - 1e-6 && c.start < end - 1e-6) c.start -= a.len;
    }
    a.start = s0 + b.len; b.start = s0;
    this.sections.sort((x, y) => x.start - y.start);
  }

  soundName(tr) { return tr.kind === 'inst' ? instrumentById(tr.inst).name : ''; }
}

export function mergeFx(fx = {}) {
  const out = structuredClone(FX_DEFAULTS);
  for (const [k, v] of Object.entries(fx)) out[k] = { ...out[k], ...v, on: v.on ?? true };
  return out;
}
export const isDrums = tr => tr?.kind === 'drums';
