// capture.js
// Live sources and recording. Each source gets its own MediaRecorder: the browser keeps those
// running at full speed when this tab is in the background, which a canvas would not.

import { SETTINGS } from './store.js';
import * as library from './library.js';

const md = navigator.mediaDevices;
export const can = {
  screen: !!md?.getDisplayMedia && !/Android|iPhone|iPad/i.test(navigator.userAgent),
  media: !!md?.getUserMedia,
  record: typeof MediaRecorder !== 'undefined',
  floating: 'documentPictureInPicture' in window,
};

const isSafari = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);
const VIDEO_TYPES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
const AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
function mimeFor(kind) {
  let types = kind === 'mic' ? AUDIO_TYPES : VIDEO_TYPES;
  // The camera is small: VP8 looks the same and leaves the processor to the screen
  if (kind === 'camera') types = ['video/webm;codecs=vp8,opus', ...types];
  if (isSafari) types = [...types].sort((a, b) => /mp4/.test(b) - /mp4/.test(a));
  return types.find(m => MediaRecorder.isTypeSupported?.(m)) || '';
}

export async function devices() {
  try {
    const all = await md.enumerateDevices();
    const pick = k => all.filter(d => d.kind === k && d.deviceId);
    return { cameras: pick('videoinput'), mics: pick('audioinput') };
  } catch { return { cameras: [], mics: [] }; }
}

let actx = null;
export function audioContext() {
  actx ||= new AudioContext();
  if (actx.state === 'suspended') actx.resume().catch(() => {});
  return actx;
}

/** Loudness of a stream, 0–1. */
class Meter {
  constructor(stream) {
    this.node = audioContext().createMediaStreamSource(stream);
    this.an = audioContext().createAnalyser();
    this.an.fftSize = 1024;
    this.node.connect(this.an);
    this.buf = new Float32Array(this.an.fftSize);
  }
  read() {
    this.an.getFloatTimeDomainData(this.buf);
    let p = 0;
    for (const v of this.buf) { const a = Math.abs(v); if (a > p) p = a; }
    return p;
  }
  close() { this.node.disconnect(); }
}

/**
 * Events: sources (something was added, removed or ended), error ({ kind, name }),
 * nosystemaudio, ended (the person stopped sharing while recording), storage (chunks can't be stored)
 */
export class Session extends EventTarget {
  constructor(doc) {
    super();
    this.doc = doc;
    this.streams = { screen: null, camera: null, mic: null };
    this.videos = { screen: null, camera: null };   // <video> elements for the live view
    this.meters = {};
    this.recorders = [];
    this.elapsed = 0;
    this.runningSince = null;
  }

  get dims() {
    const out = {};
    for (const k of ['screen', 'camera']) {
      const v = this.videos[k];
      if (!v) continue;
      const s = this.streams[k].getVideoTracks()[0]?.getSettings?.() || {};
      out[k] = { width: v.videoWidth || s.width || 1280, height: v.videoHeight || s.height || 720 };
    }
    return out;
  }
  get frames() {
    const f = k => (this.videos[k]?.readyState >= 2 ? this.videos[k] : null);
    return { screen: f('screen'), camera: f('camera') };
  }
  get hasSystemAudio() { return SETTINGS.systemAudio && !!this.streams.screen?.getAudioTracks().length; }
  get seconds() { return (this.elapsed + (this.runningSince ? performance.now() - this.runningSince : 0)) / 1000; }
  get any() { return !!(this.streams.screen || this.streams.camera || this.streams.mic); }
  level(kind) { return this.meters[kind]?.read() ?? 0; }

  fire(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  /** Must run directly in a click: browsers only show the screen picker then. */
  async pickScreen() {
    const options = {
      video: { frameRate: { ideal: SETTINGS.fps, max: SETTINGS.fps } },
      audio: SETTINGS.systemAudio ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false,
      systemAudio: SETTINGS.systemAudio ? 'include' : 'exclude',
      selfBrowserSurface: 'exclude', surfaceSwitching: 'include', monitorTypeSurfaces: 'include',
    };
    if (SETTINGS.systemAudio) options.windowAudio = 'system';
    if ('CaptureController' in window) {
      // Stay on this page after choosing, so the preview can be checked before recording
      options.controller = new CaptureController();
      try { options.controller.setFocusBehavior?.('no-focus-change'); } catch { /* only for tabs and windows */ }
    }
    let stream;
    try { stream = await md.getDisplayMedia(options); }
    catch (err) {
      if (err.name === 'TypeError' || err.name === 'OverconstrainedError') {
        try { stream = await md.getDisplayMedia({ video: true, audio: SETTINGS.systemAudio }); } catch (e) { this.fire('error', { kind: 'screen', name: e.name }); return false; }
      } else { this.fire('error', { kind: 'screen', name: err.name }); return false; }
    }
    if (this.closed) { stream.getTracks().forEach(tr => tr.stop()); return false; }
    const track = stream.getVideoTracks()[0];
    try { track.contentHint = 'detail'; } catch { /* optional */ }
    this.setStream('screen', stream);
    track.addEventListener('ended', () => {
      if (this.streams.screen !== stream) return;
      if (this.recording) this.fire('ended'); else this.drop('screen');
    });
    if (SETTINGS.systemAudio && !stream.getAudioTracks().length) this.fire('nosystemaudio');
    return true;
  }

  /** Camera and microphone. Asks for both at once when both are missing, so there is one prompt. */
  async openMedia({ camera = false, mic = false }) {
    const ideal = id => (id ? { deviceId: { ideal: id } } : {});
    const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: 'user', ...ideal(SETTINGS.cameraId) };
    const audio = { echoCancellation: SETTINGS.denoise, noiseSuppression: SETTINGS.denoise, autoGainControl: SETTINGS.denoise, ...ideal(SETTINGS.micId) };
    const get = async want => {
      const s = await md.getUserMedia(want);
      if (this.closed) { s.getTracks().forEach(tr => tr.stop()); return; }
      if (want.video) this.setStream('camera', new MediaStream(s.getVideoTracks()));
      if (want.audio) this.setStream('mic', new MediaStream(s.getAudioTracks()));
    };
    if (camera && mic) {
      try { return await get({ video, audio }); } catch { /* one of them is missing or blocked: find out which */ }
    }
    for (const [kind, want] of [['camera', camera && { video }], ['mic', mic && { audio }]]) {
      if (!want) continue;
      try { await get(want); } catch (err) { this.fire('error', { kind, name: err.name }); }
    }
  }

  setStream(kind, stream) {
    this.release(kind);
    this.streams[kind] = stream;
    if (stream.getVideoTracks().length) {
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.autoplay = true;
      v.srcObject = new MediaStream(stream.getVideoTracks());
      v.play().catch(() => {});
      v.addEventListener('resize', () => this.fire('sources'));
      this.videos[kind] = v;
    }
    if (stream.getAudioTracks().length) { try { this.meters[kind] = new Meter(stream); } catch { /* the meter is optional */ } }
    if (kind !== 'screen') for (const tr of stream.getTracks()) tr.addEventListener('ended', () => { if (this.streams[kind] === stream && !this.recording) { this.drop(kind); this.fire('error', { kind, name: 'Unplugged' }); } });
    this.fire('sources');
  }

  release(kind) {
    this.streams[kind]?.getTracks().forEach(tr => tr.stop());
    this.streams[kind] = null;
    if (this.videos[kind]) { this.videos[kind].srcObject = null; this.videos[kind] = null; }
    this.meters[kind]?.close();
    delete this.meters[kind];
  }
  drop(kind) { this.release(kind); this.fire('sources'); }

  // ─── Recording ──────────────────────────────────────────────────────────────

  get recording() { return this.recorders.length > 0; }

  start() {
    const { screen, camera, mic } = this.streams;
    const plan = {};
    if (screen) plan.screen = this.hasSystemAudio ? screen.getTracks() : screen.getVideoTracks();   // the option can change after sharing
    if (camera) plan.camera = [...camera.getTracks(), ...(mic?.getTracks() || [])];
    else if (mic) plan.mic = mic.getTracks();
    const boost = SETTINGS.quality === 'high' ? 1.8 : 1;
    const dims = this.dims;
    this.info = {};
    const made = Object.entries(plan).map(([kind, tracks]) => {
      const mimeType = mimeFor(kind);
      const opts = { audioBitsPerSecond: 160000 };
      if (mimeType) opts.mimeType = mimeType;
      if (kind === 'screen') opts.videoBitsPerSecond = Math.round(Math.max(3e6, Math.min(40e6, dims.screen.width * dims.screen.height * (SETTINGS.fps > 30 ? 0.16 : 0.1) * 30 * boost)));
      if (kind === 'camera') opts.videoBitsPerSecond = Math.round(4e6 * boost);
      const mr = new MediaRecorder(new MediaStream(tracks), opts);
      const rec = { kind, mr, chunks: [], n: 0 };
      rec.done = new Promise(r => { mr.addEventListener('stop', r, { once: true }); });
      mr.addEventListener('dataavailable', e => {
        if (!e.data.size) return;
        rec.chunks.push(e.data);
        library.addChunk(this.doc.id, kind, rec.n++, e.data).catch(err => { if (!this.storageFailed) { this.storageFailed = true; console.warn(err); this.fire('storage'); } });
      });
      mr.addEventListener('error', e => { console.warn('recorder', kind, e.error); this.fire('recordererror', { kind }); });
      if (dims[kind]) this.info[kind] = { ...dims[kind], fps: kind === 'screen' ? SETTINGS.fps : 30 };
      return rec;
    });
    for (const r of made) r.mr.start(1000);
    this.recorders = made;
    this.elapsed = 0;
    this.runningSince = performance.now();
  }

  pause() {
    if (!this.runningSince) return;
    this.elapsed += performance.now() - this.runningSince;
    this.runningSince = null;
    for (const r of this.recorders) if (r.mr.state === 'recording') r.mr.pause();
  }
  resume() {
    for (const r of this.recorders) if (r.mr.state === 'paused') r.mr.resume();
    this.runningSince = performance.now();
  }

  /** Stops every recorder and returns { screen?, camera?, mic? } as Blobs. */
  async stop() {
    this.pause();
    const list = this.recorders;
    for (const r of list) if (r.mr.state !== 'inactive') r.mr.stop();
    await Promise.all(list.map(r => r.done));
    this.recorders = [];
    const out = {};
    for (const r of list) if (r.chunks.length) out[r.kind] = new Blob(r.chunks, { type: (r.mr.mimeType || r.chunks[0].type).split(';')[0] });
    return out;
  }

  close() {
    this.closed = true;
    for (const k of ['screen', 'camera', 'mic']) this.release(k);
  }
}
