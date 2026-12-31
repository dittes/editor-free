// doc.js
// One recording (one tab). It starts in phase "setup" with live sources, runs through
// "countdown", "recording" and "processing", and ends as "ready" with its tracks:
//   tracks.screen  picture of the screen, with the computer's sound when it was shared
//   tracks.camera  picture of the camera, with the voice (same file, so lips stay in sync)
//   tracks.mic     the voice alone, when no camera was recorded
// Sources are recorded separately and composed afterwards, so the look (camera position,
// background, trim, volumes) stays editable. edit holds everything undo covers.

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const DEFAULT_LOOK = {
  scene: 'bubble',            // bubble | side | screen | camera
  aspect: 'source',           // source | 16:9 | 9:16 | 1:1 | 4:5
  cam: { x: 0.88, y: 0.82, size: 0.28, shape: 'circle', mirror: true },
  bg: 'none',                 // none | a gradient name | #rrggbb
  padding: 0.05, radius: 0.02, shadow: true,
};
/** The edits a recording starts with. All times are seconds in the recording, not in the finished video. */
const NO_EDITS = {
  trim: { start: 0, end: null },   // end null = to the end
  cuts: [],                        // parts left out: { id, start, end }
  zooms: [],                       // { id, start, end, x, y, scale }: x and y are the middle, as fractions of the picture
  subs: { cues: [], show: true, size: 'medium', place: 'bottom' },   // cues: { id, start, end, text }
  volume: { voice: 1, system: 1 },
};
const RAMP = 0.7;                  // seconds a zoom takes to move in and out

export class RecDoc extends EventTarget {
  constructor({ id = uid(), name = '', want = {}, look = {}, edit = {} } = {}) {
    super();
    this.id = id;
    this.name = name;
    this.phase = 'setup';
    this.want = { screen: false, camera: false, mic: false, ...want };
    this.date = Date.now();
    this.duration = 0;
    this.tracks = {};           // kind -> { blob, url, type, width, height, fps, duration, hasAudio }
    this.setEdit({ ...edit, look });
    this.undoStack = [];
    this.redoStack = [];
    this.stored = false;        // saved in this browser's recordings list
    this.wave = null;           // { perSecond, data } peaks of the voice (or the computer sound)
    this.thumbs = [];
  }

  /** Takes over stored edits; what an older recording does not have yet starts empty. */
  setEdit(edit) {
    const { look = {}, ...rest } = structuredClone(edit);
    this.edit = {
      look: { ...structuredClone(DEFAULT_LOOK), ...look, cam: { ...DEFAULT_LOOK.cam, ...(look.cam || {}) } },
      ...structuredClone(NO_EDITS), ...rest,
      subs: { ...structuredClone(NO_EDITS.subs), ...(rest.subs || {}) },
    };
  }

  get look() { return this.edit.look; }
  get live() { return this.phase === 'setup' || this.phase === 'countdown' || this.phase === 'recording' || this.phase === 'paused'; }
  get capturing() { return this.phase === 'countdown' || this.phase === 'recording' || this.phase === 'paused' || this.phase === 'processing'; }
  get dirty() { return this.phase === 'ready' && !this.stored; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  get trimStart() { return Math.min(this.edit.trim.start, Math.max(0, this.duration - 0.1)); }
  get trimEnd() { return Math.min(this.edit.trim.end ?? this.duration, this.duration); }
  get length() { return this.parts.reduce((n, p) => n + p.end - p.start, 0); }
  /** What stays of the recording, in order: [{ start, end }]. */
  get parts() {
    const out = [];
    let at = this.trimStart;
    const end = this.trimEnd;
    for (const c of [...this.edit.cuts].sort((a, b) => a.start - b.start)) {
      if (c.end <= at) continue;
      if (c.start >= end) break;
      if (c.start - at > 0.04) out.push({ start: at, end: c.start });
      at = Math.max(at, c.end);
    }
    if (end - at > 0.04 || !out.length) out.push({ start: Math.min(at, end - 0.04), end });
    return out;
  }
  /** Seconds in the recording → seconds in the finished video. A moment that is cut out gives the place of the cut. */
  toOut(time) {
    let n = 0;
    for (const p of this.parts) { if (time < p.end) return n + Math.max(0, time - p.start); n += p.end - p.start; }
    return n;
  }
  /** Seconds in the finished video → seconds in the recording. */
  toSrc(time) {
    const parts = this.parts;
    for (const p of parts) { const d = p.end - p.start; if (time < d) return p.start + Math.max(0, time); time -= d; }
    return parts.at(-1).end;
  }
  /** The zoom at a moment, moving gently in and out: { scale, x, y } or null. */
  zoomAt(time) {
    const z = this.edit.zooms.find(q => time > q.start && time < q.end);
    if (!z) return null;
    const ramp = Math.min(RAMP, (z.end - z.start) / 3);
    const p = Math.min(1, (time - z.start) / ramp, (z.end - time) / ramp), e = p * p * (3 - 2 * p);
    return { scale: z.scale ** e, x: z.x, y: z.y };
  }
  cueAt(time) { return this.edit.subs.cues.find(c => time >= c.start && time < c.end) || null; }
  /** Subtitles with the times of the finished video, without those that were cut out. */
  get outCues() {
    return this.edit.subs.cues.filter(c => c.text.trim()).map(c => ({ start: this.toOut(c.start), end: this.toOut(c.end), text: c.text.trim() })).filter(c => c.end - c.start > 0.15);
  }
  /** Everything besides the pictures that the compositor needs for a moment. */
  extras(time) {
    const { subs } = this.edit, cue = subs.show && this.cueAt(time);
    return { wave: this.wave && { ...this.wave, time }, zoom: this.zoomAt(time), sub: cue ? { text: cue.text, size: subs.size, place: subs.place } : null };
  }
  /** Something was cut away. */
  get shortened() { return this.trimmed || this.edit.cuts.length > 0; }
  get trimmed() { return this.trimStart > 0.01 || this.trimEnd < this.duration - 0.01; }

  /** The track that carries the voice, and the one with the computer's sound. */
  get voiceTrack() { return this.tracks.mic || (this.tracks.camera?.hasAudio ? this.tracks.camera : null); }
  get systemTrack() { return this.tracks.screen?.hasAudio ? this.tracks.screen : null; }
  get hasPicture() { return !!(this.tracks.screen || this.tracks.camera); }

  setPhase(phase) { this.phase = phase; this.dispatchEvent(new Event('phase')); }

  // ─── Undo ───────────────────────────────────────────────────────────────────
  snapshot() { return JSON.stringify(this.edit); }

  change(label, fn) {
    const before = this.snapshot();
    fn(this.edit);
    this.commitFrom(label, before);
  }
  /** Records an edit that was already applied live (drags, sliders). */
  commitFrom(label, before) {
    if (before !== this.snapshot()) {
      this.undoStack.push({ label, snap: before });
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.redoStack = [];
    }
    this.dispatchEvent(new Event('change'));
  }
  undo() { return this.step(this.undoStack, this.redoStack); }
  redo() { return this.step(this.redoStack, this.undoStack); }
  step(from, to) {
    const s = from.pop();
    if (!s) return null;
    to.push({ label: s.label, snap: this.snapshot() });
    this.edit = JSON.parse(s.snap);
    this.dispatchEvent(new Event('change'));
    return s.label;
  }

  setTrack(kind, track) {
    if (this.tracks[kind]?.url) URL.revokeObjectURL(this.tracks[kind].url);
    this.tracks[kind] = { ...track, url: URL.createObjectURL(track.blob) };
  }

  /** What the recordings list stores (the media itself is stored next to it). */
  toMeta() {
    const tracks = {};
    for (const [k, { type, width, height, fps, duration, hasAudio, blob }] of Object.entries(this.tracks)) tracks[k] = { type, width, height, fps, duration, hasAudio, size: blob.size };
    return { id: this.id, name: this.name, date: this.date, duration: this.duration, tracks, edit: this.edit, thumb: this.thumb || null, status: 'ready' };
  }

  destroy() { for (const tr of Object.values(this.tracks)) if (tr.url) URL.revokeObjectURL(tr.url); }
}

/** 75.3 → "01:15" (or "01:15.3" with tenths). */
export function clock(sec, tenths = false) {
  sec = Math.max(0, sec || 0);
  if (tenths) sec = Math.floor(sec * 10 + 1e-6) / 10;
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = Math.floor(sec) % 60;
  const p = n => String(n).padStart(2, '0');
  return `${h ? `${h}:` : ''}${p(m)}:${p(s)}${tenths ? `.${Math.floor((sec * 10 + 1e-6) % 10)}` : ''}`;
}

/** "1:02.5" or "62.5" → seconds, or NaN. */
export function parseClock(str) {
  const parts = String(str).trim().replace(',', '.').split(':');
  if (!parts[0] || parts.some(p => p === '' || isNaN(+p))) return NaN;
  return parts.reduce((a, p) => a * 60 + +p, 0);
}
