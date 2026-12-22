// doc.js
// The document model of Video Studio. A VideoDoc is one project (one tab):
//   sources[]  imported files (File/Blob kept by reference, never copied into undo snapshots)
//   settings   {width, height, fps, aspect, background}
//   tracks[]   video, text (titles and subtitles) and audio tracks, top to bottom
//   clips[]    pieces of sources (or text) placed on a track at timelineStart
// Geometry (transform, crop) is stored in fractions (0–1) of the frame or source,
// so the preview, thumbnails and every export resolution use the same numbers.
// Every edit goes through doc.change(label, fn), which records a snapshot for undo.

import { probeFile } from './media.js';

export const uid = () => Math.random().toString(36).slice(2, 10);

export const clipDur = c => Math.max(0, (c.outSec - c.inSec) / (c.speed || 1));
export const clipEnd = c => c.timelineStart + clipDur(c);
export const isVisual = c => c.kind === 'video' || c.kind === 'image' || c.kind === 'text';
export const hasSound = (c, src) => (c.kind === 'audio' || (c.kind === 'video' && src?.hasAudio));

export const ASPECTS = {
  '16:9': [1920, 1080],
  '9:16': [1080, 1920],
  '1:1': [1080, 1080],
  '4:5': [1080, 1350],
  '4:3': [1440, 1080],
  '21:9': [2560, 1080],
};

export function aspectOf(w, h) {
  const r = w / h;
  let best = null, bestD = Infinity;
  for (const [k, [aw, ah]] of Object.entries(ASPECTS)) {
    const d = Math.abs(aw / ah - r);
    if (d < bestD) { bestD = d; best = k; }
  }
  return bestD < 0.02 ? best : 'custom';
}

export const DEFAULT_COLOR = { brightness: 1, contrast: 1, saturation: 1 };
const FULL = { x: 0, y: 0, w: 1, h: 1 };

export class VideoDoc extends EventTarget {
  constructor(name = 'Untitled project') {
    super();
    this.id = uid();
    this.name = name;
    this.sources = [];
    this.settings = { width: 1920, height: 1080, fps: 30, aspect: '16:9', background: '#000000' };
    this.tracks = [
      { id: 'text1', kind: 'text', name: 'Text', muted: false, hidden: false, locked: false },
      { id: 'video1', kind: 'video', name: 'Video', muted: false, hidden: false, locked: false },
      { id: 'audio1', kind: 'audio', name: 'Audio', muted: false, hidden: false, locked: false },
    ];
    this.clips = [];
    this.undoStack = [];
    this.redoStack = [];
    this.version = 0;
    this.savedVersion = 0;
    this.fileHandle = null;
    this.recentId = null;
    this.projectFile = false;   // saved as a .vstudio project before
  }

  get dirty() { return this.version !== this.savedVersion; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  get duration() { return this.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0); }
  get frame() { return 1 / this.settings.fps; }

  // ─── Snapshots & undo ──────────────────────────────────────────────────────

  snapshot() {
    return JSON.stringify({ settings: this.settings, tracks: this.tracks, clips: this.clips });
  }

  restore(snap) {
    const s = JSON.parse(snap);
    this.settings = s.settings; this.tracks = s.tracks; this.clips = s.clips;
  }

  /** Run fn as one undoable step called label. */
  change(label, fn, detail = {}) {
    const before = this.snapshot();
    const res = fn();
    this.commitFrom(label, before, detail);
    return res;
  }

  /** Record an edit that was already applied live (drags), starting from snapshot before. */
  commitFrom(label, before, detail = {}) {
    if (before === this.snapshot()) { this.emitChange(detail); return; }
    this.undoStack.push({ label, snap: before });
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.version++;
    this.emitChange({ label, ...detail });
  }

  undo() {
    const step = this.undoStack.pop();
    if (!step) return null;
    this.redoStack.push({ label: step.label, snap: this.snapshot() });
    this.restore(step.snap);
    this.version++;
    this.emitChange({ label: step.label, undo: true });
    return step.label;
  }

  redo() {
    const step = this.redoStack.pop();
    if (!step) return null;
    this.undoStack.push({ label: step.label, snap: this.snapshot() });
    this.restore(step.snap);
    this.version++;
    this.emitChange({ label: step.label, redo: true });
    return step.label;
  }

  emitChange(detail = {}) { this.dispatchEvent(new CustomEvent('change', { detail })); }
  markSaved() { this.savedVersion = this.version; this.dispatchEvent(new Event('saved')); }

  destroy() {
    for (const s of this.sources) if (s.url) URL.revokeObjectURL(s.url);
  }

  // ─── Lookup ─────────────────────────────────────────────────────────────────

  track(id) { return this.tracks.find(t => t.id === id); }
  clip(id) { return this.clips.find(c => c.id === id); }
  source(id) { return this.sources.find(s => s.id === id); }
  clipsOn(trackId) { return this.clips.filter(c => c.trackId === trackId).sort((a, b) => a.timelineStart - b.timelineStart); }
  trackEnd(trackId) { return this.clipsOn(trackId).reduce((m, c) => Math.max(m, clipEnd(c)), 0); }
  usesSource(id) { return this.clips.some(c => c.sourceId === id); }
  subtitleTrack() { return this.tracks.find(t => t.role === 'subs'); }
  firstTrack(kind) { return this.tracks.find(t => t.kind === kind && !t.role); }

  /** Clips under time t, in drawing order (bottom track first). */
  clipsAt(t) {
    const order = [...this.tracks].reverse();
    const out = [];
    for (const tr of order) {
      for (const c of this.clips) {
        if (c.trackId !== tr.id) continue;
        if (t >= c.timelineStart - 1e-6 && t < clipEnd(c) - 1e-6) out.push(c);
      }
    }
    return out;
  }

  // ─── Sources ────────────────────────────────────────────────────────────────

  /** Import a file into the media bin (not undoable; bins keep their files). */
  async addSource(file, name = file.name) {
    const meta = await probeFile(file);
    const src = { id: uid(), name, type: file.type, size: file.size, file, url: URL.createObjectURL(file), thumbs: [], peaks: null, ...meta };
    this.sources.push(src);
    this.dispatchEvent(new CustomEvent('sources'));
    return src;
  }

  replaceSourceFile(src, file, meta) {
    if (src.url) URL.revokeObjectURL(src.url);
    Object.assign(src, meta, { file, size: file.size, type: file.type, url: URL.createObjectURL(file), thumbs: [], peaks: null, converted: true });
    this.dispatchEvent(new CustomEvent('sources'));
  }

  // ─── Building clips ─────────────────────────────────────────────────────────

  trackFor(kind) {
    const want = kind === 'audio' ? 'audio' : kind === 'text' ? 'text' : 'video';
    let tr = this.firstTrack(want);
    if (!tr) tr = this.addTrack(want);
    return tr;
  }

  addTrack(kind, { role, name } = {}) {
    const n = this.tracks.filter(t => t.kind === kind && !t.role).length + 1;
    const tr = { id: `${kind}${uid()}`, kind, name: name || (kind === 'video' ? `Video ${n}` : kind === 'audio' ? `Audio ${n}` : `Text ${n}`), muted: false, hidden: false, locked: false };
    if (role) tr.role = role;
    // Video and text tracks go above the existing visual tracks, audio tracks at the bottom
    if (kind === 'audio') this.tracks.push(tr);
    else if (role === 'subs') this.tracks.unshift(tr);
    else {
      const firstVisual = this.tracks.findIndex(t => t.kind !== 'audio' && t.role !== 'subs');
      this.tracks.splice(firstVisual < 0 ? 0 : firstVisual, 0, tr);
    }
    return tr;
  }

  makeClip(src, { trackId, start = 0, inSec = 0, outSec } = {}) {
    const kind = src.kind === 'image' ? 'image' : src.kind === 'audio' ? 'audio' : 'video';
    const dur = src.kind === 'image' ? 5 : src.duration;
    const c = {
      id: uid(), kind, sourceId: src.id, name: src.name,
      trackId: trackId || this.trackFor(kind).id,
      inSec, outSec: outSec ?? dur, timelineStart: Math.max(0, start),
      speed: 1, volume: 1, muted: false, fadeIn: 0, fadeOut: 0,
    };
    if (kind !== 'audio') {
      Object.assign(c, { crop: { ...FULL }, fit: 'contain', blurBg: false, color: { ...DEFAULT_COLOR }, transform: { x: 0, y: 0, w: 1, h: 1, rotation: 0, opacity: 1, flipH: false, flipV: false } });
      this.fitClip(c);
    }
    return c;
  }

  makeText(text, style, { start = 0, dur = 4, trackId, y = 0.5 } = {}) {
    return {
      id: uid(), kind: 'text', text, style: { ...style },
      trackId: trackId || this.trackFor('text').id,
      inSec: 0, outSec: dur, timelineStart: Math.max(0, start), speed: 1, fadeIn: 0, fadeOut: 0,
      transform: { x: 0.5, y, w: 0.86, h: 0, rotation: 0, opacity: 1 },
    };
  }

  /** Display aspect (w/h) of the cropped source. */
  clipAspect(c) {
    const src = this.source(c.sourceId);
    const sw = (src?.width || 16) * (c.crop?.w ?? 1), sh = (src?.height || 9) * (c.crop?.h ?? 1);
    return sw / sh;
  }

  /** Set a visual clip's transform to fit (contain) or fill (cover) the frame. */
  fitClip(c, mode = c.fit) {
    if (!c.transform || c.kind === 'text') return;
    c.fit = mode;
    if (mode === 'custom') return;
    const frameA = this.settings.width / this.settings.height;
    const a = this.clipAspect(c);
    let w, h;
    if ((mode === 'contain') === (a > frameA)) { w = 1; h = frameA / a; } else { h = 1; w = a / frameA; }
    Object.assign(c.transform, { x: (1 - w) / 2, y: (1 - h) / 2, w, h });
  }

  /** After a crop or aspect change, keep a custom clip's centre and width and fix its height. */
  keepAspect(c) {
    if (c.fit !== 'custom') return this.fitClip(c);
    const frameA = this.settings.width / this.settings.height;
    const tr = c.transform;
    const cy = tr.y + tr.h / 2;
    tr.h = tr.w * frameA / this.clipAspect(c);
    tr.y = cy - tr.h / 2;
  }

  setAspect(aspect, size) {
    const [w, h] = size || ASPECTS[aspect] || [this.settings.width, this.settings.height];
    Object.assign(this.settings, { aspect, width: w, height: h });
    for (const c of this.clips) if (c.transform && c.kind !== 'text') this.keepAspect(c);
  }

  // ─── Timeline edits (call inside change()) ──────────────────────────────────

  /** Overwrite: anything else on the clip's track that overlaps it is trimmed, split or removed. */
  resolveOverlaps(keep) {
    const s = keep.timelineStart, e = clipEnd(keep);
    for (const o of this.clipsOn(keep.trackId)) {
      if (o.id === keep.id) continue;
      const os = o.timelineStart, oe = clipEnd(o);
      if (oe <= s + 1e-6 || os >= e - 1e-6) continue;
      if (os >= s - 1e-6 && oe <= e + 1e-6) { this.clips.splice(this.clips.indexOf(o), 1); continue; }
      if (os < s && oe > e) {
        const tail = this.splitAt(o, e);
        trimEnd(o, s);
        void tail;
        continue;
      }
      if (os < s) trimEnd(o, s);
      else trimStart(o, e);
    }
  }

  /** Split clip c at timeline time t. Returns the new right-hand clip, or null. */
  splitAt(c, t) {
    if (t <= c.timelineStart + 1e-3 || t >= clipEnd(c) - 1e-3) return null;
    const right = structuredClone(c);
    right.id = uid();
    const srcT = c.inSec + (t - c.timelineStart) * (c.speed || 1);
    c.outSec = srcT;
    right.inSec = srcT;
    right.timelineStart = t;
    // Fades belong to the outer ends
    right.fadeIn = 0;
    c.fadeOut = 0;
    this.clips.splice(this.clips.indexOf(c) + 1, 0, right);
    return right;
  }

  removeClip(c, ripple = false) {
    const i = this.clips.indexOf(c);
    if (i < 0) return;
    this.clips.splice(i, 1);
    if (ripple) this.shiftAfter(c.trackId, c.timelineStart, -clipDur(c));
  }

  shiftAfter(trackId, t, delta) {
    for (const o of this.clips) if (o.trackId === trackId && o.timelineStart >= t - 1e-6) o.timelineStart = Math.max(0, o.timelineStart + delta);
  }

  setSpeed(c, speed, ripple = true) {
    const before = clipDur(c), end = clipEnd(c);
    c.speed = Math.max(0.25, Math.min(4, speed));
    const delta = clipDur(c) - before;
    if (ripple && Math.abs(delta) > 1e-6) this.shiftAfter(c.trackId, end - 1e-6, delta);
    this.resolveOverlaps(c);
  }

  /** Remove empty space before clips on a track (used by Merge and ripple actions). */
  closeGaps(trackId) {
    let t = 0;
    for (const c of this.clipsOn(trackId)) { c.timelineStart = t; t = clipEnd(c); }
  }

  /** Is every clip a plain, unaltered piece of one source? Then trims can be stream-copied. */
  plainSingleSource() {
    const visual = this.clips.filter(c => c.kind !== 'audio');
    if (this.clips.length !== 1 || visual.length !== 1) return null;
    const c = visual[0];
    const src = this.source(c.sourceId);
    if (!src || c.kind !== 'video') return null;
    const plain = c.speed === 1 && !c.muted && c.volume === 1 && !c.fadeIn && !c.fadeOut && !c.radius && c.timelineStart === 0
      && c.crop.x === 0 && c.crop.y === 0 && c.crop.w === 1 && c.crop.h === 1 && !c.blurBg
      && c.color.brightness === 1 && c.color.contrast === 1 && c.color.saturation === 1
      && c.transform.rotation === 0 && c.transform.opacity === 1 && !c.transform.flipH && !c.transform.flipV
      && Math.abs(c.transform.w - 1) < 1e-3 && Math.abs(c.transform.h - 1) < 1e-3
      && src.width === this.settings.width && src.height === this.settings.height
      && !this.tracks.some(t => t.muted || t.hidden);
    return plain ? { clip: c, src } : null;
  }

  toJSON() {
    return {
      app: 'Video Studio', version: 1, name: this.name,
      settings: this.settings, tracks: this.tracks, clips: this.clips,
      sources: this.sources.map(s => ({ id: s.id, name: s.name, type: s.type, size: s.size, kind: s.kind, duration: s.duration, width: s.width, height: s.height, fps: s.fps, hasAudio: s.hasAudio, hasVideo: s.hasVideo, removed: s.removed || false })),
    };
  }
}

function trimEnd(c, t) { c.outSec = c.inSec + (t - c.timelineStart) * (c.speed || 1); }
function trimStart(c, t) {
  const d = (t - c.timelineStart) * (c.speed || 1);
  c.inSec += d;
  c.timelineStart = t;
}

export function trimClipStart(c, src, t) {
  // Move the in point so the clip starts at timeline time t (clamped to the source)
  const minStart = c.timelineStart - (c.kind === 'video' || c.kind === 'audio' ? c.inSec / (c.speed || 1) : Infinity);
  t = Math.max(minStart, Math.max(0, Math.min(t, clipEnd(c) - 0.05)));
  trimStart(c, t);
  if (c.kind === 'image' || c.kind === 'text') { const d = c.outSec - c.inSec; c.inSec = 0; c.outSec = d; }
}

export function trimClipEnd(c, src, t) {
  const maxEnd = c.kind === 'video' || c.kind === 'audio' ? c.timelineStart + ((src?.duration ?? Infinity) - c.inSec) / (c.speed || 1) : Infinity;
  t = Math.min(maxEnd, Math.max(t, c.timelineStart + 0.05));
  trimEnd(c, t);
}

/** "01:02.25" style timecode, or with frames when fps is given (hh:mm:ss:ff). */
export function timecode(sec, fps, { frames = false, hours = false } = {}) {
  sec = Math.max(0, sec || 0);
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = Math.floor(sec) % 60;
  const pad = n => String(n).padStart(2, '0');
  const head = (hours || h ? `${pad(h)}:` : '') + `${pad(m)}:${pad(s)}`;
  if (frames && fps) return `${head}:${pad(Math.floor((sec - Math.floor(sec)) * fps + 1e-6))}`;
  return `${head}.${pad(Math.floor((sec - Math.floor(sec)) * 100 + 1e-6))}`;
}

/** Parse "1:02.5", "62.5", "00:01:02:12" (frames with fps) into seconds, or NaN. */
export function parseTime(str, fps = 30, { frames = false } = {}) {
  str = String(str).trim().replace(',', '.');
  if (!str) return NaN;
  const parts = str.split(':');
  if (parts.some(p => p === '' || isNaN(+p))) return NaN;
  if (parts.length === 4) return (+parts[0]) * 3600 + (+parts[1]) * 60 + (+parts[2]) + (+parts[3]) / fps;
  // "mm:ss:ff" when the field shows frames (and the last part has no decimal point)
  if (frames && parts.length === 3 && !parts[2].includes('.')) return (+parts[0]) * 60 + (+parts[1]) + (+parts[2]) / fps;
  return parts.reduce((acc, p) => acc * 60 + (+p), 0);
}
