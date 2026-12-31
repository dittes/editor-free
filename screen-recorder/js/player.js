// player.js
// Plays a finished recording: its files run in sync in hidden media elements and are drawn by
// the same compositor as the export. The voice leads the clock, so lips and sound stay together.

import { emit } from './store.js';
import { drawFrame } from './compose.js';
import { audioContext } from './capture.js';

export class Player {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.doc = null;
    this.els = {};
    this.time = 0;
    this.playing = false;
    this.whole = false;      // show the whole picture while the zoom at this moment is being placed
  }

  setDoc(doc) {
    this.pause();
    for (const { el, gain } of Object.values(this.els)) { el.removeAttribute('src'); el.load(); gain?.disconnect(); }
    this.els = {};
    this.doc = doc;
    if (!doc) return;
    for (const [kind, tr] of Object.entries(doc.tracks)) {
      const el = document.createElement(kind === 'mic' ? 'audio' : 'video');
      el.preload = 'auto'; el.playsInline = true; el.src = tr.url;
      el.addEventListener('seeked', () => { if (!this.playing) this.draw(); });
      el.addEventListener('loadeddata', () => { if (!this.playing) this.draw(); });
      this.els[kind] = { el, gain: null, duration: tr.duration };
    }
    this.seek(doc.trimStart);
  }

  connect() {
    const ctx = audioContext();
    for (const r of Object.values(this.els)) {
      if (r.gain) continue;
      r.gain = ctx.createGain();
      ctx.createMediaElementSource(r.el).connect(r.gain).connect(ctx.destination);
    }
    this.applyVolume();
  }
  applyVolume() {
    const v = this.doc?.edit.volume;
    if (!v) return;
    for (const [k, r] of Object.entries(this.els)) if (r.gain) r.gain.gain.value = k === 'screen' ? v.system : v.voice;
  }

  play() {
    const doc = this.doc;
    if (!doc || this.playing) return;
    this.connect();
    if (this.time >= doc.trimEnd - 0.03 || this.time < doc.trimStart) this.time = doc.trimStart;
    this.playing = true;
    this.t0 = this.time;
    this.p0 = performance.now();
    for (const r of Object.values(this.els)) { r.el.currentTime = Math.min(this.time, r.duration); r.el.play().catch(() => {}); }
    emit('playstate', true);
    const loop = () => { if (!this.playing) return; this.tick(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
  pause() {
    if (!this.playing) return;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    for (const r of Object.values(this.els)) r.el.pause();
    emit('playstate', false);
  }
  toggle() { this.playing ? this.pause() : this.play(); }

  seek(time) {
    const doc = this.doc;
    if (!doc) return;
    this.time = Math.max(0, Math.min(doc.duration, time));
    this.t0 = this.time; this.p0 = performance.now();
    for (const r of Object.values(this.els)) r.el.currentTime = Math.min(this.time, Math.max(0, r.duration - 0.01));
    this.draw();
    emit('time', this.time);
  }

  tick() {
    const now = performance.now();
    const lead = this.els.mic || this.els.camera || this.els.screen;
    let time = this.t0 + (now - this.p0) / 1000;
    if (lead && !lead.el.paused && !lead.el.ended && lead.el.readyState > 2) {
      const lt = lead.el.currentTime;
      if (Math.abs(lt - time) > 0.05) { time = lt; this.t0 = lt; this.p0 = now; }
    } else if (lead && !lead.el.ended && time < lead.duration - 0.1) { this.t0 = this.time; this.p0 = now; time = this.time; }   // still loading
    this.time = time;
    // Leap over what was cut out
    const gap = this.doc.edit.cuts.find(c => time >= c.start && time < c.end - 0.02);
    if (gap && gap.end < this.doc.trimEnd) {
      this.time = this.t0 = gap.end; this.p0 = now;
      for (const r of Object.values(this.els)) if (gap.end < r.duration) r.el.currentTime = gap.end;
      return;
    }
    if (gap || time >= this.doc.trimEnd) { this.time = this.doc.trimEnd; this.pause(); this.draw(); emit('time', this.time); return; }
    for (const r of Object.values(this.els)) {
      if (r === lead || r.el.ended || time > r.duration - 0.05) continue;
      if (Math.abs(r.el.currentTime - time) > 0.15 && !r.el.seeking) r.el.currentTime = time;
      if (r.el.paused) r.el.play().catch(() => {});
    }
    this.draw();
    emit('time', this.time);
  }

  draw() {
    const doc = this.doc;
    if (!doc || doc.phase !== 'ready') return;
    const f = k => (this.els[k]?.el.readyState >= 2 ? this.els[k].el : null);
    drawFrame(this.ctx, doc.look, doc.tracks, { screen: f('screen'), camera: f('camera') }, this.canvas.width, this.canvas.height, { ...doc.extras(this.time), ...(this.whole && !this.playing ? { zoom: null } : {}) });
  }
}
