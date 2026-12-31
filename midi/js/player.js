// player.js
// Playback: a look-ahead scheduler that turns the song's ticks into Web Audio
// times through the tempo map, with loop, metronome and live notes from the
// piano keys, the computer keyboard or a MIDI keyboard. renderSong() plays the
// same song with the same sounds into an OfflineAudioContext.

import { emit } from './store.js';
import { audioContext } from './lib.js';
import { Mixer, click } from './synth.js';
import * as sounds from './sounds.js';
import * as ops from './ops.js';

const LOOKAHEAD = 0.15;     // seconds scheduled ahead
const TICK_MS = 25;

/** Ticks where the sustain pedal (CC64) goes down and up again: [[on, off], …]. */
function sustainSpans(tr) {
  const spans = [];
  let on = null;
  for (const c of [...(tr.cc || [])].filter(c => c.controller === 64).sort((a, b) => a.tick - b.tick)) {
    if (c.value >= 64 && on === null) on = c.tick;
    else if (c.value < 64 && on !== null) { spans.push([on, c.tick]); on = null; }
  }
  if (on !== null) spans.push([on, Infinity]);
  return spans;
}

/**
 * Flatten the song into note events sorted by start second. A note released while
 * the sustain pedal is down keeps sounding until the pedal comes up.
 */
export function flatten(doc) {
  const tl = doc.time;
  const out = [];
  for (const tr of doc.tracks) {
    const spans = sustainSpans(tr);
    for (const n of tr.notes) {
      let end = n.startTick + n.durationTick;
      const held = spans.find(([a, b]) => end >= a && end < b);
      if (held) end = Math.min(held[1], Number.isFinite(held[1]) ? held[1] : end + doc.ppq * 8);
      const s = tl.toSec(n.startTick);
      out.push({ s, d: Math.max(0.01, tl.toSec(end) - s), tr, n });
    }
  }
  out.sort((a, b) => a.s - b.s);
  // Drums: hits take turns between several sounds, and a closed hi-hat ends an open one
  const turns = new Map(), openHat = new Map();
  for (const e of out) {
    if (e.tr.channel !== ops.DRUM_CH) continue;
    const key = `${e.tr.id}:${e.n.pitch}`;
    e.turn = turns.get(key) || 0; turns.set(key, e.turn + 1);
    if (![42, 44, 46].includes(e.n.pitch)) continue;
    const o = openHat.get(e.tr);
    if (o && e.s > o.s + 0.005) { o.cut = e.s - o.s; openHat.delete(e.tr); }
    if (e.n.pitch === 46) openHat.set(e.tr, e);
  }
  return out;
}

const MIX_CC = new Set([7, 10, 11]);
/** Volume, pan and expression changes sorted by second, for the mixer. */
export function flattenCC(doc) {
  const tl = doc.time;
  const out = [];
  for (const tr of doc.tracks) for (const c of tr.cc || []) if (MIX_CC.has(c.controller)) out.push({ s: tl.toSec(c.tick), tr, controller: c.controller, value: c.value });
  out.sort((a, b) => a.s - b.s);
  return out;
}

/** Metronome beats between two song seconds. */
function beatsBetween(doc, s0, s1) {
  const tl = doc.time;
  const t0 = Math.max(0, Math.floor(tl.toTick(s0))), t1 = Math.ceil(tl.toTick(s1));
  const out = [];
  for (const b of ops.bars(doc.timeSignatures, doc.ppq, t1 + doc.ppq * 8)) {
    if (b.tick > t1) break;
    for (let k = 0; k < b.num; k++) {
      const tk = b.tick + k * b.ticksPerBeat;
      if (tk >= t0 && tk < t1) { const s = tl.toSec(tk); if (s >= s0 && s < s1) out.push({ s, accent: k === 0 }); }
    }
  }
  return out;
}

export class Player {
  constructor() {
    this.doc = null;
    this.playing = false;
    this.position = 0;            // song seconds while stopped
    this.metronome = false;
    this.timer = 0;
    this.voices = new Set();
    this.live = new Map();        // key -> voice (held notes)
    this.mixer = null;
  }

  get ctx() { return audioContext(); }

  ensureMixer() {
    if (!this.mixer || this.mixer.ctx !== this.ctx) this.mixer = new Mixer(this.ctx);
    if (this.doc) this.mixer.update(this.doc.tracks, this.tick());
    return this.mixer;
  }

  setDoc(doc) {
    this.stop();
    this.doc = doc;
    this.position = doc?._pos || 0;
    this.events = null;
    this.ccEvents = null;
    if (doc && this.mixer) this.mixer.update(doc.tracks, doc.secToTick(this.position));
  }

  /** The song changed: rebuild the event list and keep playing from where we are. */
  resync() {
    if (!this.doc) return;
    this.events = null;
    this.ccEvents = null;
    if (this.mixer) this.mixer.update(this.doc.tracks, this.tick());
    if (this.playing) {
      const now = this.time();
      this.killScheduled();
      this.startAt(now);
    }
    this.warm();
  }

  /** Get the sounds of the song ready ahead of time. */
  warm() {
    if (!this.doc) return Promise.resolve(true);
    this.events ??= flatten(this.doc);
    return sounds.prepare(this.events).then(ok => { sounds.prepareTrack(this.doc?.activeTrack); return ok; });
  }

  get loopRange() {
    const l = this.doc?.loop;
    if (!l?.enabled || l.endTick <= l.startTick) return null;
    return { s: this.doc.tickToSec(l.startTick), e: this.doc.tickToSec(l.endTick) };
  }

  /** Current song position in seconds. */
  time() {
    if (!this.playing) return this.position;
    const now = this.ctx.currentTime;
    // The segment that contains "now" (a loop adds a new segment each time round)
    let seg = this.segs[0];
    for (const s of this.segs) if (s.ctx <= now) seg = s;
    return Math.max(0, seg.song + (now - seg.ctx));
  }

  tick() { return this.doc ? this.doc.secToTick(this.time()) : 0; }

  async play(from = this.position) {
    if (!this.doc) return;
    const ctx = this.ctx;
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch {} }
    this.ensureMixer();
    // The first time a song plays, its instruments may still be on their way; a second press gives up waiting
    this.events ??= flatten(this.doc);
    const wait = this.waiting = {};
    const slow = setTimeout(() => emit('sounds', { busy: true }), 150);
    const ok = await Promise.race([sounds.prepare(this.events, p => this.waiting === wait && emit('sounds', { busy: true, progress: p })), new Promise(r => setTimeout(r, 20000, false))]);
    clearTimeout(slow);
    if (this.waiting !== wait) return;
    this.waiting = null;
    emit('sounds', { busy: false, missing: !ok });
    const loop = this.loopRange;
    if (loop && (from < loop.s || from >= loop.e)) from = loop.s;
    if (!loop && from >= this.doc.duration - 0.01 && this.doc.duration > 0 && !this.recording) from = 0;
    this.playing = true;
    this.startAt(from);
    emit('transport', { playing: true });
    const frame = () => {
      if (!this.playing) return;
      const s = this.time();
      emit('playhead', s);
      // Stop at the end of the song unless looping or recording
      if (!this.loopRange && !this.recording && s > this.doc.duration + 0.4) { this.stop(); this.seek(this.doc.duration); return; }
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  startAt(from) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + 0.06;
    this.segs = [{ ctx: t0, song: from }];
    this.cursor = from;            // song seconds scheduled so far
    this.cursorCtx = t0;
    this.events ??= flatten(this.doc);
    this.ccEvents ??= flattenCC(this.doc);
    this.idx = lowerBound(this.events, from);
    this.ccIdx = lowerBound(this.ccEvents, from);
    // Controller state (volume, pan, expression) as it is at the start point
    this.mixer.update(this.doc.tracks, this.doc.secToTick(from), t0);
    clearInterval(this.timer);
    this.timer = setInterval(() => this.schedule(), TICK_MS);
    this.schedule();
  }

  schedule() {
    if (!this.playing) return;
    const ctx = this.ctx;
    const horizon = ctx.currentTime + LOOKAHEAD;
    this.events ??= flatten(this.doc);
    this.ccEvents ??= flattenCC(this.doc);
    let guard = 0;
    while (this.cursorCtx < horizon && guard++ < 8) {
      const loop = this.loopRange;
      const span = horizon - this.cursorCtx;
      let a = this.cursor, b = this.cursor + span;
      let wrap = false;
      if (loop && b >= loop.e && a < loop.e) { b = loop.e; wrap = true; }
      const base = this.cursorCtx - a;          // ctx time = base + song seconds
      // Notes that start in [a, b)
      while (this.idx < this.events.length && this.events[this.idx].s < b) {
        const ev = this.events[this.idx++];
        if (ev.s < a - 1e-6) continue;
        let d = ev.d;
        if (loop && ev.s + d > loop.e) d = Math.max(0.02, loop.e - ev.s);
        this.voice(ev.tr, ev.n.pitch, ev.n.velocity, base + ev.s, d, ev);
      }
      while (this.ccIdx < this.ccEvents.length && this.ccEvents[this.ccIdx].s < b) {
        const c = this.ccEvents[this.ccIdx++];
        if (c.s >= a - 1e-6) this.mixer.automate(c.tr, c.controller, c.value, base + c.s);
      }
      if (this.metronome) for (const bt of beatsBetween(this.doc, a, b)) click(ctx, this.mixer.master, base + bt.s, bt.accent);
      this.cursorCtx = base + b;
      this.cursor = b;
      if (wrap) {
        this.cursor = loop.s;
        this.segs.push({ ctx: this.cursorCtx, song: loop.s });
        if (this.segs.length > 8) this.segs.splice(0, this.segs.length - 8);
        this.idx = lowerBound(this.events, loop.s);
        this.ccIdx = lowerBound(this.ccEvents, loop.s);
        this.mixer.update(this.doc.tracks, this.doc.secToTick(loop.s), this.cursorCtx);
      }
    }
  }

  voice(tr, pitch, velocity, when, dur, { turn, cut } = {}) {
    const solo = this.doc.tracks.some(t => t.solo);
    if (tr.muted || (solo && !tr.solo)) return;
    const v = sounds.startVoice(this.mixer, tr, { pitch, velocity, when, dur, turn, cut });
    this.voices.add(v);
    setTimeout(() => this.voices.delete(v), Math.max(0, (v.end - this.ctx.currentTime) * 1000) + 200);
    emit('noteplay', { trackId: tr.id, pitch, when, dur });
  }

  killScheduled() {
    const at = this.ctx.currentTime;
    for (const v of this.voices) v.kill(at);
    this.voices.clear();
  }

  pause() {
    if (this.waiting) { this.waiting = null; emit('sounds', { busy: false }); }
    if (!this.playing) return;
    this.position = this.time();
    this.halt();
  }

  stop(keepPosition = false) {
    if (this.waiting) { this.waiting = null; emit('sounds', { busy: false }); }
    if (this.playing) {
      const p = this.time();
      this.halt();
      if (keepPosition) this.position = p;
    }
  }

  halt() {
    this.playing = false;
    clearInterval(this.timer);
    cancelAnimationFrame(this.raf);
    if (this.mixer) this.killScheduled();
    emit('transport', { playing: false });
    emit('playhead', this.position);
  }

  seek(sec) {
    sec = Math.max(0, sec);
    if (this.playing) { this.killScheduled(); this.startAt(sec); }
    else this.position = sec;
    if (this.doc) this.doc._pos = sec;
    emit('playhead', sec);
  }

  // ─── Live notes (piano keys, QWERTY, MIDI input) ───────────────────────────

  async noteOn(key, tr, pitch, velocity = 100) {
    const ctx = this.ctx;
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch {} }
    this.ensureMixer();
    this.noteOff(key);
    const v = sounds.liveVoice(this.mixer, { ...tr, muted: false }, { pitch, velocity, when: ctx.currentTime + 0.005 });
    this.live.set(key, v);
  }

  noteOff(key) {
    const v = this.live.get(key);
    if (!v) return;
    this.live.delete(key);
    v.release(this.ctx.currentTime);
  }

  allNotesOff() { for (const k of [...this.live.keys()]) this.noteOff(k); }

  /** Short preview of a note (clicking a piano key or drawing a note). */
  preview(tr, pitch, velocity = 96, dur = 0.35) {
    const ctx = this.ctx;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    this.ensureMixer();
    sounds.liveVoice(this.mixer, tr, { pitch, velocity, when: ctx.currentTime + 0.01, dur });
  }
}

function lowerBound(events, s) {
  let lo = 0, hi = events.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (events[m].s < s - 1e-6) lo = m + 1; else hi = m; }
  return lo;
}

// ─── Offline render (audio export) ──────────────────────────────────────────────

/**
 * Render the song (or a tick range) to PCM with the same sounds.
 * opts: { sampleRate, startTick, endTick, tail, onProgress }
 * Returns { channels: [Float32Array, Float32Array], sampleRate, seconds }.
 */
export async function renderSong(doc, { sampleRate = 44100, startTick = 0, endTick = doc.endTick, tail = 2, onProgress = () => {} } = {}) {
  const s0 = doc.tickToSec(startTick), s1 = doc.tickToSec(endTick);
  const seconds = Math.max(0.1, s1 - s0 + tail);
  const length = Math.ceil(seconds * sampleRate);
  const ctx = new OfflineAudioContext(2, length, sampleRate);
  const mixer = new Mixer(ctx);
  // Mute/solo/volume/pan as set, plus the controller values in force at the start
  const solo = doc.tracks.some(t => t.solo);
  mixer.update(doc.tracks, startTick, 0);
  for (const c of flattenCC(doc)) if (c.s > s0 && c.s < s1) mixer.automate(c.tr, c.controller, c.value, c.s - s0);
  const events = flatten(doc).filter(e => e.s >= s0 - 1e-6 && e.s < s1 && !e.tr.muted && (!solo || e.tr.solo));
  await sounds.prepare(events, p => onProgress(p * 0.3));
  // Schedule in slices with suspend() so the progress bar moves and memory stays flat
  const slice = 2;
  let i = 0;
  const scheduleUntil = sec => {
    while (i < events.length && events[i].s - s0 < sec) {
      const e = events[i++];
      const d = Math.min(e.d, s1 - e.s + 0.001);
      sounds.startVoice(mixer, e.tr, { pitch: e.n.pitch, velocity: e.n.velocity, when: Math.max(0, e.s - s0), dur: d, turn: e.turn, cut: e.cut });
    }
  };
  const steps = !!ctx.suspend;       // Firefox has no suspend() here: the whole song is scheduled up front
  scheduleUntil(steps ? slice + 0.5 : Infinity);
  for (let t = slice; steps && t < seconds; t += slice) {
    const at = t;
    ctx.suspend(at).then(() => {
      scheduleUntil(at + slice + 0.5);
      onProgress(0.3 + 0.69 * Math.min(1, at / seconds));
      ctx.resume();
    });
  }
  const buf = await ctx.startRendering();
  onProgress(1);
  return { channels: [buf.getChannelData(0), buf.getChannelData(1)], sampleRate, seconds };
}
