// doc.js
// The document model of Audio Studio. A document (one tab) is a small
// multi-track timeline: decoded sources (AudioBuffers, kept by id and never
// changed), tracks, clips that point into the sources, a master effect chain
// and markers. Every edit goes through doc.change(label, fn), which snapshots
// the tracks/clips/effects/markers (a few KB, the audio itself is shared), so
// undo and redo are cheap and exact.

import { computePeaks } from './ops.js';

export const uid = (p = 'c') => p + Math.random().toString(36).slice(2, 9);

export const TRACK_COLORS = ['#d97706', '#2563eb', '#059669', '#db2777', '#7c3aed', '#0891b2', '#65a30d', '#dc2626'];

export const DEFAULT_EFFECTS = Object.freeze({
  highPassHz: 0,          // 0 = off; 80 = rumble filter
  eqLowDb: 0,             // low shelf at 120 Hz
  eqMidDb: 0,             // peaking at 1 kHz
  eqHighDb: 0,            // high shelf at 6 kHz
  compressor: false,      // gentle voice compression
  normalizePeakDb: null,  // null = off, otherwise the output peak in dBFS
});

const MIN_CLIP = 0.005;   // seconds

export class AudioDoc extends EventTarget {
  constructor(name, { sampleRate = 48000, channels = 2 } = {}) {
    super();
    this.id = uid('d');
    this.name = name;
    this.sampleRate = sampleRate;
    this.channels = channels;
    this.sources = new Map();       // id -> { id, name, buffer, peaks, bytes, format }
    this.tracks = [];
    this.clips = [];
    this.effects = { ...DEFAULT_EFFECTS };
    this.markers = [];              // { id, timeSec, label }
    this.meta = { title: '', artist: '', album: '', year: '', comment: '' };
    this.selection = null;          // { startSec, endSec } — not part of undo
    this.format = null;             // format of the file it was opened from
    this.fileHandle = null;
    this.recentId = null;
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.version = 0;
  }

  // ─── Sources ───────────────────────────────────────────────────────────────

  /** extra: { blob } the opened file, { base } what a sound with a changed speed was made from. */
  addSource(buffer, name, { id = uid('s'), ...extra } = {}) {
    this.sources.set(id, { id, name, buffer, peaks: computePeaks(buffer), ...extra });
    return id;
  }

  source(id) { return this.sources.get(id); }

  // ─── Queries ───────────────────────────────────────────────────────────────

  q(t) { return Math.round(t * this.sampleRate) / this.sampleRate; }
  track(id) { return this.tracks.find(t => t.id === id); }
  trackIndex(id) { return this.tracks.findIndex(t => t.id === id); }
  clip(id) { return this.clips.find(c => c.id === id); }
  clipsOn(trackId) { return this.clips.filter(c => c.trackId === trackId).sort((a, b) => a.startSec - b.startSec); }
  end(c) { return c.startSec + c.durationSec; }
  get duration() { return this.clips.reduce((m, c) => Math.max(m, c.startSec + c.durationSec), 0); }
  /** Seconds of source audio a clip can still reach past its end. */
  sourceLeft(c) { const s = this.source(c.sourceId); return s ? s.buffer.duration - c.offsetSec - c.durationSec * c.speed : 0; }

  newTrack(name) {
    const n = this.tracks.length;
    const tr = { id: uid('t'), name: name || `Track ${n + 1}`, gain: 0, pan: 0, muted: false, solo: false, color: TRACK_COLORS[n % TRACK_COLORS.length] };
    this.tracks.push(tr);
    return tr;
  }

  newClip(trackId, sourceId, startSec = 0, extra = {}) {
    const src = this.source(sourceId);
    const c = {
      id: uid('c'), trackId, sourceId, name: src?.name || '',
      startSec: this.q(startSec), offsetSec: 0, durationSec: src ? src.buffer.duration : 1,
      fadeInSec: 0, fadeOutSec: 0, fadeCurve: 'linear', gain: 0, speed: 1, ...extra,
    };
    this.clips.push(c);
    return c;
  }

  // ─── Undo / redo ───────────────────────────────────────────────────────────

  snapshot() {
    return structuredClone({ tracks: this.tracks, clips: this.clips, effects: this.effects, markers: this.markers, meta: this.meta, channels: this.channels });
  }

  restore(s) {
    const c = structuredClone(s);
    this.tracks = c.tracks; this.clips = c.clips; this.effects = c.effects; this.markers = c.markers; this.meta = c.meta; this.channels = c.channels;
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
    if (JSON.stringify(before) === JSON.stringify(this.snapshot())) return;
    this.undoStack.push({ label, state: before });
    if (this.undoStack.length > 300) this.undoStack.shift();
    this.redoStack = [];
    this.touch();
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
    this.dirty = true;
    this.version++;
    this.dispatchEvent(new CustomEvent('change', { detail: { reason } }));
  }

  /** Live update during a drag: redraw and re-sync playback without an undo step. */
  live() {
    this.version++;
    this.dispatchEvent(new CustomEvent('change', { detail: { reason: 'live' } }));
  }

  markSaved() { this.dirty = false; this.dispatchEvent(new CustomEvent('saved')); }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  destroy() { this.sources.clear(); }

  // ─── Edit primitives (call these inside change()) ─────────────────────────

  /** Keep fades inside the clip. */
  fixFades(c) {
    c.fadeInSec = Math.max(0, Math.min(c.fadeInSec, c.durationSec));
    c.fadeOutSec = Math.max(0, Math.min(c.fadeOutSec, c.durationSec - c.fadeInSec));
  }

  /** Split one clip at timeline time t. Returns the right-hand part, or null. */
  splitClip(c, t) {
    t = this.q(t);
    const cs = c.startSec, ce = this.end(c);
    if (t <= cs + 1e-9 || t >= ce - 1e-9) return null;
    const right = { ...structuredClone(c), id: uid('c') };
    c.durationSec = t - cs;
    right.startSec = t;
    right.offsetSec = c.offsetSec + (t - cs) * c.speed;
    right.durationSec = ce - t;
    c.fadeOutSec = 0;
    right.fadeInSec = 0;
    this.fixFades(c); this.fixFades(right);
    this.clips.splice(this.clips.indexOf(c) + 1, 0, right);
    return right;
  }

  /** Split every clip (on the given tracks) that crosses t. */
  splitAt(t, trackIds = null) {
    const out = [];
    for (const c of [...this.clips]) {
      if (trackIds && !trackIds.includes(c.trackId)) continue;
      const r = this.splitClip(c, t);
      if (r) out.push(r);
    }
    return out;
  }

  /** Split at both ends of a range and return the clips that lie inside it. */
  pieces(s, e, trackIds = null) {
    s = this.q(s); e = this.q(e);
    this.splitAt(s, trackIds);
    this.splitAt(e, trackIds);
    return this.clips.filter(c => (!trackIds || trackIds.includes(c.trackId)) && c.startSec >= s - 1e-9 && this.end(c) <= e + 1e-9);
  }

  /** Remove the audio between s and e. With ripple, everything after closes the gap. */
  removeRange(s, e, { ripple = true, trackIds = null } = {}) {
    s = this.q(s); e = this.q(e);
    if (e <= s) return;
    const inside = this.pieces(s, e, trackIds);
    this.clips = this.clips.filter(c => !inside.includes(c));
    if (ripple) {
      const len = e - s;
      for (const c of this.clips) if ((!trackIds || trackIds.includes(c.trackId)) && c.startSec >= e - 1e-9) c.startSec = this.q(c.startSec - len);
      this.markers = this.markers.filter(m => m.timeSec < s || m.timeSec >= e).map(m => (m.timeSec >= e ? { ...m, timeSec: this.q(m.timeSec - len) } : m));
    }
  }

  /** Keep only s…e and move it to the start. */
  keepRange(s, e) {
    s = this.q(s); e = this.q(e);
    const keep = new Set(this.pieces(s, e));
    this.clips = this.clips.filter(c => keep.has(c));
    for (const c of this.clips) c.startSec = this.q(c.startSec - s);
    this.markers = this.markers.filter(m => m.timeSec >= s && m.timeSec <= e).map(m => ({ ...m, timeSec: this.q(m.timeSec - s) }));
  }

  /** Open a gap of len seconds at t on the given tracks (all by default). */
  insertGap(t, len, trackIds = null) {
    t = this.q(t);
    this.splitAt(t, trackIds);
    for (const c of this.clips) if ((!trackIds || trackIds.includes(c.trackId)) && c.startSec >= t - 1e-9) c.startSec = this.q(c.startSec + len);
    this.markers = this.markers.map(m => (m.timeSec >= t ? { ...m, timeSec: this.q(m.timeSec + len) } : m));
  }

  /** Copy s…e of all tracks: clip pieces relative to s, by track index. */
  copyRange(s, e) {
    const snap = this.snapshot();
    const items = [];
    this.pieces(s, e).forEach(c => items.push({ track: this.trackIndex(c.trackId), clip: { ...structuredClone(c), startSec: c.startSec - s } }));
    this.restore(snap);
    return { len: e - s, items };
  }

  /** Paste a copied range at t, pushing later audio back (ripple insert). */
  pasteRange(t, data, { ripple = true } = {}) {
    t = this.q(t);
    const ids = [];
    while (this.tracks.length <= Math.max(-1, ...data.items.map(i => i.track))) this.newTrack();
    if (ripple) this.insertGap(t, data.len, data.items.length ? [...new Set(data.items.map(i => this.tracks[i.track].id))] : null);
    for (const it of data.items) {
      const c = { ...structuredClone(it.clip), id: uid('c'), trackId: this.tracks[it.track].id, startSec: this.q(t + it.clip.startSec) };
      this.clips.push(c);
      ids.push(c.id);
    }
    return ids;
  }

  /** Trim a clip's left edge to timeline time t. */
  trimStart(c, t) {
    const end = this.end(c);
    const minT = c.startSec - c.offsetSec / c.speed;
    t = this.q(Math.max(minT, Math.min(end - MIN_CLIP, t)));
    const d = t - c.startSec;
    c.startSec = t;
    c.offsetSec = Math.max(0, c.offsetSec + d * c.speed);
    c.durationSec = end - t;
    this.fixFades(c);
  }

  /** Trim a clip's right edge to timeline time t. */
  trimEnd(c, t) {
    const maxEnd = this.end(c) + this.sourceLeft(c) / c.speed;
    t = this.q(Math.max(c.startSec + MIN_CLIP, Math.min(maxEnd, t)));
    c.durationSec = t - c.startSec;
    this.fixFades(c);
  }

  /** How fast a clip plays compared with the recording, and by how many semitones it is moved. */
  soundOf(c) {
    const b = this.source(c.sourceId)?.base;
    return { speed: c.speed * (b?.tempo || 1), pitch: b?.pitch || 0, keepPitch: !!b && b.tempo !== 1, baseId: b?.sourceId || c.sourceId };
  }

  /**
   * Give clips new speeds. set: Map(clip → { speed, sourceId, tempo }), speed as in clip.speed, tempo that of the new source.
   * range: { s, e } if the clips are everything between two times; whatever comes later moves along.
   */
  retime(set, range = null) {
    const plan = [...set].map(([c, n]) => {
      const t0 = this.source(c.sourceId)?.base?.tempo || 1, t1 = n.tempo || 1;
      return { c, n, k: (c.speed * t0) / (n.speed * t1), at: c.offsetSec * t0 / t1 };
    }).sort((a, b) => a.c.startSec - b.c.startSec);
    const swap = ({ c, n, k, at }) => {
      Object.assign(c, { sourceId: n.sourceId || c.sourceId, speed: n.speed, offsetSec: at, durationSec: c.durationSec * k, fadeInSec: c.fadeInSec * k, fadeOutSec: c.fadeOutSec * k });
      c.durationSec = this.q(Math.min(c.durationSec, (this.source(c.sourceId).buffer.duration - at) / c.speed));
      this.fixFades(c);
    };
    if (!plan.length) return;
    const k = plan[0].k;
    if (range && plan.every(p => Math.abs(p.k - k) < 1e-6)) {
      // One factor for a stretch of time: gaps, overlaps and markers in it keep their proportions
      const { s, e } = range, map = x => (x <= s ? x : this.q(x < e ? s + (x - s) * k : x + (e - s) * (k - 1)));
      for (const c of this.clips) c.startSec = map(c.startSec);
      for (const m of this.markers) m.timeSec = map(m.timeSec);
      plan.forEach(swap);
      return;
    }
    for (const p of plan) {
      const start = p.c.startSec, len = p.c.durationSec;
      swap(p);
      for (const o of this.clips) if (o !== p.c && o.trackId === p.c.trackId && o.startSec > start) o.startSec = this.q(Math.max(start, o.startSec + len * (p.k - 1)));
    }
  }

  /** True once there is more to keep than one sound file can hold: several tracks in use. */
  get layered() { return new Set(this.clips.map(c => c.trackId)).size > 1; }

  /** The clips an action applies to: the selected clip, the time selection, or everything. */
  target(selectedClipId) {
    if (selectedClipId && this.clip(selectedClipId)) return { kind: 'clip', clips: [this.clip(selectedClipId)] };
    const sel = this.selection;
    if (sel && sel.endSec - sel.startSec > 1e-4) return { kind: 'range', clips: null, s: sel.startSec, e: sel.endSec };
    return { kind: 'all', clips: this.clips };
  }

  /** Resolve target() into concrete clips (splits at a range's edges). Call inside change(). */
  targetClips(selectedClipId) {
    const tg = this.target(selectedClipId);
    return tg.kind === 'range' ? this.pieces(tg.s, tg.e) : tg.clips;
  }

  /** Append sources one after another on a track, overlapping by `crossfade` seconds. */
  appendSources(trackId, sourceIds, crossfade = 0, at = null) {
    let t = at ?? this.clipsOn(trackId).reduce((m, c) => Math.max(m, this.end(c)), 0);
    const added = [];
    for (const sid of sourceIds) {
      const prev = added[added.length - 1] || this.clipsOn(trackId).filter(c => Math.abs(this.end(c) - t) < 1e-6).pop();
      const xf = prev ? Math.min(crossfade, prev.durationSec / 2, this.source(sid).buffer.duration / 2) : 0;
      const c = this.newClip(trackId, sid, t - xf);
      if (xf > 0) { prev.fadeOutSec = xf; c.fadeInSec = xf; c.fadeCurve = prev.fadeCurve = 'linear'; this.fixFades(prev); }
      added.push(c);
      t = this.end(c);
    }
    return added;
  }
}

/** Seconds → "m:ss.mmm" (or "h:mm:ss.mmm"). */
export function fmtTime(sec, { ms = true } = {}) {
  if (!isFinite(sec)) sec = 0;
  const neg = sec < 0; sec = Math.abs(sec);
  let total = Math.round(sec * 1000);
  const msPart = total % 1000; total = (total - msPart) / 1000;
  const s = total % 60; total = (total - s) / 60;
  const m = total % 60; const h = (total - m) / 60;
  const core = h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  return (neg ? '-' : '') + core + (ms ? `.${String(msPart).padStart(3, '0')}` : '');
}

/** "1:02.5", "62.5", "1:02:03.250", "500ms" → seconds (NaN if unreadable). */
export function parseTime(str) {
  str = String(str).trim().replace(',', '.');
  if (!str) return NaN;
  if (/ms$/i.test(str)) return parseFloat(str) / 1000;
  const parts = str.replace(/s$/i, '').split(':');
  if (parts.some(p => p === '' || isNaN(+p))) return NaN;
  return parts.reduce((acc, p) => acc * 60 + parseFloat(p), 0);
}
