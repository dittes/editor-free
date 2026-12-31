// player.js
// Real-time preview. Each video or audio clip near the playhead gets its own
// <video>/<audio> element; a master clock keeps them in sync, and their sound
// runs through Web Audio gain nodes for volume and fades. Every frame is drawn
// by the same compositor the export uses (render.js).

import { emit } from './store.js';
import { clipEnd } from './doc.js';
import { stillBitmap } from './media.js';
import { drawFrame } from './render.js';

const PREROLL = 1.2;     // seconds ahead that upcoming clips get ready
const KEEP = 8;          // seconds around the playhead that elements are kept

export class Player {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.doc = null;
    this.time = 0;
    this.playing = false;
    this.loop = false;
    this.silent = false;       // no sound while a voice-over is recorded
    this.els = new Map();      // clipId → {el, gain, sourceId}
    this.images = new Map();   // sourceId → ImageBitmap
    this.loading = new Map();  // sourceId → promise of that picture
    this.actx = null;
    this.raf = 0;
    this.renderQueued = false;
    this.skipId = null;        // text clip being edited on the stage (drawn by the editor instead)
  }

  setDoc(doc) {
    this.pause();
    for (const id of [...this.els.keys()]) this.dropEl(id);
    this.doc = doc;
    this.time = 0;
    this.render();
    emit('time', 0);
  }

  get duration() { return this.doc?.duration || 0; }

  // ─── Transport ─────────────────────────────────────────────────────────────

  async play() {
    if (!this.doc || this.playing) return;
    if (this.time >= this.duration - 1e-3) this.time = 0;
    this.ensureAudio();
    this.playing = true;
    this.t0 = this.time;
    this.p0 = performance.now();
    this.waiting = false;
    emit('playstate', true);
    this.sync();
    const loop = () => {
      if (!this.playing) return;
      this.tick();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.stopAt = 0;
    cancelAnimationFrame(this.raf);
    for (const { el } of this.els.values()) el.pause();
    emit('playstate', false);
    this.render();
  }

  toggle() { this.playing ? this.pause() : this.play(); }

  seek(t, { scrub = false } = {}) {
    if (!this.doc) return;
    const fps = this.doc.settings.fps;
    this.time = Math.max(0, Math.round(t * fps) / fps);
    if (this.playing) { this.t0 = this.time; this.p0 = performance.now(); }
    this.sync(scrub);
    this.render();
    emit('time', this.time);
  }

  step(frames) {
    this.pause();
    this.seek(this.time + frames / this.doc.settings.fps);
  }

  tick() {
    // While a clip is still loading, hold the clock instead of skipping frames
    const now = performance.now();
    if (this.waiting) { this.p0 = now - (this.time - this.t0) * 1000; }
    this.time = this.t0 + (now - this.p0) / 1000;
    const end = this.duration;
    if (this.stopAt && this.time >= this.stopAt) { this.pause(); return; }
    if (this.time >= end) {
      if (this.loop && end > 0) { this.time = 0; this.t0 = 0; this.p0 = now; }
      else { this.time = end; this.pause(); emit('time', this.time); return; }
    }
    this.sync();
    this.draw();
    emit('time', this.time);
  }

  // ─── Media elements ────────────────────────────────────────────────────────

  ensureAudio() {
    if (this.actx) { if (this.actx.state === 'suspended') this.actx.resume(); return; }
    try {
      this.actx = new AudioContext({ latencyHint: 'playback' });
      for (const rec of this.els.values()) this.connect(rec);
    } catch { this.actx = null; }
  }

  connect(rec) {
    if (!this.actx || rec.gain) return;
    try {
      const node = this.actx.createMediaElementSource(rec.el);
      rec.gain = this.actx.createGain();
      node.connect(rec.gain).connect(this.actx.destination);
    } catch { /* element may already be connected */ }
  }

  ensureEl(c) {
    let rec = this.els.get(c.id);
    const src = this.doc.source(c.sourceId);
    if (rec && rec.sourceId === c.sourceId && rec.url === src?.url) return rec;
    if (rec) this.dropEl(c.id);
    if (!src?.url || src.playable === false) return null;
    const el = document.createElement(c.kind === 'audio' ? 'audio' : 'video');
    el.preload = 'auto';
    el.playsInline = true;
    el.src = src.url;
    el.addEventListener('seeked', () => this.queueRender());
    el.addEventListener('loadeddata', () => this.queueRender());
    el.addEventListener('waiting', () => { if (this.playing) rec.waiting = true; });
    el.addEventListener('playing', () => { rec.waiting = false; });
    rec = { el, gain: null, sourceId: c.sourceId, url: src.url, waiting: false };
    this.els.set(c.id, rec);
    this.connect(rec);
    return rec;
  }

  dropEl(id) {
    const rec = this.els.get(id);
    if (!rec) return;
    rec.el.pause();
    try { rec.gain?.disconnect(); } catch { /* ignore */ }
    const el = rec.el, free = () => { el.removeAttribute('src'); el.load(); };
    // Unloading a video that is still opening can freeze WebKit
    if (el.readyState < 2 && !el.error) el.addEventListener('loadeddata', free, { once: true }); else free();
    this.els.delete(id);
  }

  /** Bring every element in line with the clock: play, pause, seek, volume. */
  sync(scrub = false) {
    const doc = this.doc;
    if (!doc) return;
    const t = this.time;
    const live = new Set();
    let waiting = false;
    const mutedTracks = new Set(doc.tracks.filter(tr => tr.muted).map(tr => tr.id));
    for (const c of doc.clips) {
      if (c.kind !== 'video' && c.kind !== 'audio') continue;
      const s = c.timelineStart, cut = clipEnd(c), e = cut + doc.tailOf(c);
      const active = t >= s - 1e-4 && t < e - 1e-4;
      const soon = !active && s > t && s - t < PREROLL;
      const near = t > s - KEEP && t < e + KEEP;
      if (!active && !soon) {
        const rec = this.els.get(c.id);
        if (rec && !rec.el.paused) rec.el.pause();
        if (rec && !near) this.dropEl(c.id);
        continue;
      }
      const rec = this.ensureEl(c);
      if (!rec) continue;
      live.add(c.id);
      const el = rec.el;
      const want = active ? doc.sourceTime(c, t) : c.inSec;
      // Past its end a clip may have no footage left: then its last picture is held
      const held = active && t >= cut && want >= doc.sourceEnd(c) - 1e-3;
      const rate = c.speed || 1;
      if (el.playbackRate !== rate) el.playbackRate = rate;
      if (el.preservesPitch !== !!c.keepPitch) el.preservesPitch = !!c.keepPitch;   // the export does the same
      // Volume: clip volume × fades × track mute; through Web Audio when available (allows > 100 %)
      const vol = this.silent || c.muted || mutedTracks.has(c.trackId) ? 0 : (c.volume ?? 1) * doc.soundLevel(c, t);
      if (rec.gain) { rec.gain.gain.value = vol; el.volume = 1; if (el.muted) el.muted = false; }
      else {
        el.volume = Math.min(1, vol);
        // Only while playing: in WebKit a seek can hang when the element is muted at the same moment
        if (this.playing && el.muted !== (vol === 0)) el.muted = vol === 0;
      }
      if (this.playing && active && !held) {
        if (el.paused) {
          if (Math.abs(el.currentTime - want) > 0.05) el.currentTime = want;
          el.play().catch(() => {});
        } else if (Math.abs(el.currentTime - want) > 0.25) {
          el.currentTime = want;
        }
        if (rec.waiting || el.readyState < 3) waiting = true;
      } else {
        if (!el.paused) el.pause();
        const tol = scrub ? 1 / doc.settings.fps : 0.5 / doc.settings.fps;
        const resting = held && this.playing && el.currentTime > want - 0.2;   // a seek would blank the picture
        if (!resting && Math.abs(el.currentTime - want) > tol && !(scrub && el.seeking)) {
          if (scrub && el.fastSeek && Math.abs(el.currentTime - want) > 2) el.fastSeek(want);
          else el.currentTime = want;
        }
      }
    }
    this.waiting = this.playing && waiting;
    for (const id of [...this.els.keys()]) if (!live.has(id) && !doc.clip(id)) this.dropEl(id);
  }

  // ─── Drawing ───────────────────────────────────────────────────────────────

  image(src) {
    let bmp = this.images.get(src.id);
    if (bmp === undefined) {
      this.images.set(src.id, null);
      this.loading.set(src.id, stillBitmap(src.file, 2560).then(b => { this.images.set(src.id, b); this.queueRender(); }).catch(() => {}));
      return null;
    }
    return bmp;
  }

  frameFor = (c, st) => {
    const src = this.doc.source(c.sourceId);
    if (!src) return null;
    if (c.kind === 'image') return this.image(src);
    const rec = this.els.get(c.id);
    if (!rec || !rec.el.videoWidth || rec.el.readyState < 2) return null;
    void st;
    return { img: rec.el, w: rec.el.videoWidth, h: rec.el.videoHeight };
  };

  queueRender() {
    if (this.renderQueued || this.playing) return;
    this.renderQueued = true;
    requestAnimationFrame(() => { this.renderQueued = false; this.draw(); });
  }

  render() { this.sync(); this.queueRender(); }

  resize(w, h) {
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.draw();
  }

  draw() {
    const doc = this.doc;
    if (!doc) return;
    drawFrame(this.ctx, doc, this.time, this.canvas.width, this.canvas.height, this.frameFor, { skipId: this.skipId, hints: true });
    emit('frame');
  }

  /** A still of the current frame at full project resolution (PNG blob). */
  async snapshot() {
    const { width, height } = this.doc.settings;
    // Pictures that were not on the screen yet have to be loaded first
    await Promise.all(this.doc.clips.filter(c => c.kind === 'image').map(c => { const s = this.doc.source(c.sourceId); if (s) this.image(s); return s && this.loading.get(s.id); }));
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    drawFrame(c.getContext('2d'), this.doc, this.time, width, height, this.frameFor);
    return new Promise(r => c.toBlob(r, 'image/png'));
  }
}
