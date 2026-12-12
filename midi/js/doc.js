// doc.js
// The document model. A MidiDoc is one open tab: ticks per quarter note, the
// tempo map, time signatures and tracks of notes and controller data. Every
// edit goes through doc.change(label, fn), which snapshots the song for undo
// and redo; drags and sliders edit live and then call commitFrom().

import * as ops from './ops.js';

let n = 0;
export const uid = p => `${p}${Date.now().toString(36).slice(-4)}${(++n).toString(36)}`;
export const TRACK_COLORS = ops.TRACK_COLORS;

export class MidiDoc extends EventTarget {
  constructor(name, { ppq = 480, bpm = 120, num = 4, den = 4 } = {}) {
    super();
    this.id = uid('d');
    this.name = name;
    this.ppq = ppq;
    this.format = 1;
    this.tempoMap = [{ tick: 0, bpm }];
    this.timeSignatures = [{ tick: 0, num, den }];
    this.tracks = [];
    this.activeTrackId = null;
    this.selectedNoteIds = [];
    this.gridSnap = '1/16';
    this.loop = { enabled: false, startTick: 0, endTick: ppq * 4 * 4 };
    this.title = '';
    this.fileHandle = null;
    this.recentId = null;
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.version = 0;
    this._tl = null; this._tlKey = '';
  }

  /** Build a document from parsed song data (ops.smfToSong or a template). */
  static fromSong(name, song) {
    const d = new MidiDoc(name, { ppq: song.ppq });
    d.format = song.format ?? 1;
    d.tempoMap = song.tempoMap.map(x => ({ ...x }));
    d.timeSignatures = song.timeSignatures.map(x => ({ ...x }));
    d.tracks = song.tracks.map((t, i) => ({
      id: t.id || uid('t'), name: t.name, channel: t.channel ?? 0, program: t.program ?? 0, muted: !!t.muted, solo: !!t.solo,
      volume: t.volume ?? 100, pan: t.pan ?? 64, color: t.color || TRACK_COLORS[i % TRACK_COLORS.length],
      notes: t.notes.map(x => ({ ...x, id: x.id || uid('n') })), cc: (t.cc || []).map(x => ({ ...x })), events: (t.events || []).map(x => ({ ...x })),
    }));
    if (!d.tracks.length) d.newTrack('Piano');
    d.title = song.name || '';
    d.activeTrackId = (d.tracks.find(t => t.notes.length) || d.tracks[0]).id;
    if (song.gridSnap) d.gridSnap = song.gridSnap;
    const end = d.endTick;
    const bar = d.ticksPerBar(0);
    d.loop = { enabled: false, startTick: 0, endTick: Math.max(bar, Math.ceil(end / bar) * bar) };
    return d;
  }

  // ─── Song data for ops ─────────────────────────────────────────────────────

  get song() { return { ppq: this.ppq, format: this.format, tempoMap: this.tempoMap, timeSignatures: this.timeSignatures, tracks: this.tracks, name: this.title }; }

  // ─── Queries ───────────────────────────────────────────────────────────────

  track(id) { return this.tracks.find(t => t.id === id); }
  trackIndex(id) { return this.tracks.findIndex(t => t.id === id); }
  get activeTrack() { return this.track(this.activeTrackId) || this.tracks[0] || null; }
  note(id) {
    for (const t of this.tracks) { const x = t.notes.find(n => n.id === id); if (x) return x; }
    return null;
  }
  trackOfNote(id) { return this.tracks.find(t => t.notes.some(n => n.id === id)) || null; }
  get selectedNotes() {
    const set = new Set(this.selectedNoteIds);
    const out = [];
    for (const t of this.tracks) for (const n of t.notes) if (set.has(n.id)) out.push(n);
    return out;
  }
  get endTick() {
    let m = 0;
    for (const t of this.tracks) {
      for (const x of t.notes) m = Math.max(m, x.startTick + x.durationTick);
      for (const c of t.cc) m = Math.max(m, c.tick);
    }
    return m;
  }
  get noteCount() { return this.tracks.reduce((s, t) => s + t.notes.length, 0); }

  /** Tick ↔ second converter, cached until the tempo map changes. */
  get time() {
    const key = JSON.stringify(this.tempoMap) + this.ppq;
    if (key !== this._tlKey) { this._tl = ops.timeline(this.tempoMap, this.ppq); this._tlKey = key; }
    return this._tl;
  }
  tickToSec(t) { return this.time.toSec(t); }
  secToTick(s) { return this.time.toTick(s); }
  get duration() { return this.tickToSec(this.endTick); }
  bpmAt(tick = 0) { return [...this.tempoMap].sort((a, b) => a.tick - b.tick).filter(x => x.tick <= tick).pop()?.bpm ?? this.tempoMap[0].bpm; }
  sigAt(tick = 0) { return [...this.timeSignatures].sort((a, b) => a.tick - b.tick).filter(x => x.tick <= tick).pop() || this.timeSignatures[0]; }
  ticksPerBeat(tick = 0) { return (this.ppq * 4) / this.sigAt(tick).den; }
  ticksPerBar(tick = 0) { const s = this.sigAt(tick); return ((this.ppq * 4) / s.den) * s.num; }
  get grid() { return ops.gridTicks(this.gridSnap, this.ppq); }
  snap(tick, grid = this.grid) { return grid ? Math.round(tick / grid) * grid : Math.round(tick); }
  snapDown(tick, grid = this.grid) { return grid ? Math.floor(tick / grid) * grid : Math.round(tick); }
  bbt(tick) { return ops.fmtBBT(tick, this.timeSignatures, this.ppq); }
  parseBBT(s) { return ops.fromBBT(s, this.timeSignatures, this.ppq); }

  newTrack(name, extra = {}) {
    const i = this.tracks.length;
    const used = new Set(this.tracks.map(t => t.channel));
    let channel = extra.channel;
    if (channel === undefined) { channel = 0; while ((used.has(channel) || channel === ops.DRUM_CH) && channel < 15) channel++; }
    const tr = { id: uid('t'), name: name || `Track ${i + 1}`, channel, program: 0, muted: false, solo: false, volume: 100, pan: 64, color: TRACK_COLORS[i % TRACK_COLORS.length], notes: [], cc: [], ...extra };
    this.tracks.push(tr);
    if (!this.activeTrackId) this.activeTrackId = tr.id;
    return tr;
  }

  // ─── Undo / redo ───────────────────────────────────────────────────────────

  snapshot() {
    return structuredClone({ ppq: this.ppq, format: this.format, tempoMap: this.tempoMap, timeSignatures: this.timeSignatures, tracks: this.tracks, loop: this.loop, title: this.title, activeTrackId: this.activeTrackId, selectedNoteIds: this.selectedNoteIds });
  }

  restore(s) {
    const c = structuredClone(s);
    Object.assign(this, { ppq: c.ppq, format: c.format, tempoMap: c.tempoMap, timeSignatures: c.timeSignatures, tracks: c.tracks, loop: c.loop, title: c.title });
    this.activeTrackId = this.track(c.activeTrackId) ? c.activeTrackId : this.tracks[0]?.id || null;
    const ids = new Set(); for (const t of this.tracks) for (const x of t.notes) ids.add(x.id);
    this.selectedNoteIds = c.selectedNoteIds.filter(id => ids.has(id));
  }

  /** Run a change as one undoable step. */
  change(label, fn, reason) {
    const before = this.snapshot();
    const res = fn();
    this.undoStack.push({ label, state: before });
    if (this.undoStack.length > 300) this.undoStack.shift();
    this.redoStack = [];
    this.touch(reason);
    return res;
  }

  /** Record a step whose changes were already made live (drags, sliders). */
  commitFrom(label, before) {
    const now = this.snapshot();
    if (JSON.stringify({ ...before, selectedNoteIds: 0 }) === JSON.stringify({ ...now, selectedNoteIds: 0 })) { this.touch('select'); return false; }
    this.undoStack.push({ label, state: before });
    if (this.undoStack.length > 300) this.undoStack.shift();
    this.redoStack = [];
    this.touch();
    return true;
  }

  undo() {
    const step = this.undoStack.pop();
    if (!step) return null;
    this.redoStack.push({ label: step.label, state: this.snapshot() });
    this.restore(step.state);
    this.touch('undo');
    return step.label;
  }

  redo() {
    const step = this.redoStack.pop();
    if (!step) return null;
    this.undoStack.push({ label: step.label, state: this.snapshot() });
    this.restore(step.state);
    this.touch('redo');
    return step.label;
  }

  touch(reason) {
    if (reason !== 'select') this.dirty = true;
    this.version++;
    this.dispatchEvent(new CustomEvent('change', { detail: { reason } }));
  }

  /** Live update during a drag: redraw without an undo step. */
  live() {
    this.version++;
    this.dispatchEvent(new CustomEvent('change', { detail: { reason: 'live' } }));
  }

  /** Selection changes are not undo steps. */
  select(ids, { add = false } = {}) {
    const next = add ? [...new Set([...this.selectedNoteIds, ...ids])] : [...new Set(ids)];
    this.selectedNoteIds = next;
    this.touch('select');
  }

  markSaved() { this.dirty = false; this.dispatchEvent(new CustomEvent('saved')); }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  destroy() {}

  // ─── Edit primitives (call these inside change()) ─────────────────────────

  addNote(trackId, note) {
    const tr = this.track(trackId);
    const n = { id: uid('n'), pitch: 60, startTick: 0, durationTick: this.ppq, velocity: 96, ...note };
    n.pitch = clampPitch(n.pitch);
    n.velocity = Math.max(1, Math.min(127, Math.round(n.velocity)));
    n.startTick = Math.max(0, Math.round(n.startTick));
    n.durationTick = Math.max(1, Math.round(n.durationTick));
    tr.notes.push(n);
    return n;
  }

  removeNotes(ids) {
    const set = new Set(ids);
    for (const t of this.tracks) t.notes = t.notes.filter(n => !set.has(n.id));
    this.selectedNoteIds = this.selectedNoteIds.filter(id => !set.has(id));
  }

  sortNotes() { for (const t of this.tracks) t.notes.sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch); }

  /** Replace notes (by id) with transformed copies. */
  applyNotes(list) {
    const map = new Map(list.map(n => [n.id, n]));
    for (const t of this.tracks) t.notes = t.notes.map(n => (map.has(n.id) ? { ...n, ...map.get(n.id), pitch: clampPitch(map.get(n.id).pitch) } : n));
    this.sortNotes();
  }

  /** The notes a transform should act on: the selection, otherwise every note of the active track. */
  targetNotes() {
    const sel = this.selectedNotes;
    if (sel.length) return { kind: 'selection', notes: sel };
    const tr = this.activeTrack;
    return { kind: 'track', notes: tr ? tr.notes : [] };
  }

  /** Scale tempo: every tempo change multiplied by factor (note positions stay in ticks). */
  scaleTempo(factor) {
    this.tempoMap = this.tempoMap.map(x => ({ ...x, bpm: Math.max(10, Math.min(400, Math.round(x.bpm * factor * 100) / 100)) }));
  }

  setTempo(bpm, tick = 0) {
    bpm = Math.max(10, Math.min(400, +bpm));
    const at = this.tempoMap.find(x => x.tick === tick);
    if (at) at.bpm = bpm; else { this.tempoMap.push({ tick, bpm }); this.tempoMap.sort((a, b) => a.tick - b.tick); }
  }

  setTimeSignature(num, den, tick = 0) {
    const at = this.timeSignatures.find(x => x.tick === tick);
    if (at) Object.assign(at, { num, den }); else { this.timeSignatures.push({ tick, num, den }); this.timeSignatures.sort((a, b) => a.tick - b.tick); }
  }
}

const clampPitch = p => Math.max(0, Math.min(127, Math.round(p)));

/** "1:23.4" style clock for seconds. */
export function fmtTime(sec, { ms = true } = {}) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60), s = sec - m * 60;
  return ms ? `${m}:${s.toFixed(1).padStart(4, '0')}` : `${m}:${String(Math.floor(s)).padStart(2, '0')}`;
}
