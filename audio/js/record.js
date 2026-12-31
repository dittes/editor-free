// record.js
// Microphone recording with MediaRecorder. A live level is read from the
// microphone through an AnalyserNode so the timeline can draw the take as it
// grows; when recording stops the take is decoded into an AudioBuffer.

import { audioContext } from './lib.js';
import { decodeAudio } from './ops.js';

export class Recorder {
  constructor() { this.active = false; }

  static supported() { return !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder); }

  async start({ onTick, onChunk } = {}) {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const ctx = audioContext();
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    this.src = ctx.createMediaStreamSource(this.stream);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.src.connect(this.analyser);
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    const mimeType = types.find(m => MediaRecorder.isTypeSupported?.(m));
    this.mr = new MediaRecorder(this.stream, mimeType ? { mimeType, audioBitsPerSecond: 256000 } : undefined);
    this.chunks = [];
    this.mr.ondataavailable = e => { if (e.data.size) { this.chunks.push(e.data); onChunk?.(e.data); } };
    this.peaks = [];
    this.rate = 50;            // level values per second
    this.level = 0;
    this.mr.start(200);
    this.t0 = performance.now();
    this.active = true;
    const buf = new Float32Array(this.analyser.fftSize);
    const tick = () => {
      if (!this.active) return;
      this.analyser.getFloatTimeDomainData(buf);
      let p = 0;
      for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > p) p = a; }
      this.level = p;
      const idx = Math.floor(this.seconds * this.rate);
      for (let i = this.peaks.length; i <= idx; i++) this.peaks[i] = 0;
      this.peaks[idx] = Math.max(this.peaks[idx], p);
      onTick?.(this);
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  get seconds() { return (performance.now() - this.t0) / 1000; }

  /** Stop and return { buffer, blob }. */
  async stop(sampleRate) {
    if (!this.active) return null;
    this.active = false;
    cancelAnimationFrame(this.raf);
    const done = new Promise(r => { this.mr.onstop = r; });
    this.mr.stop();
    await done;
    this.stream.getTracks().forEach(tr => tr.stop());
    try { this.src.disconnect(); } catch { /* ignore */ }
    const blob = new Blob(this.chunks, { type: this.mr.mimeType || 'audio/webm' });
    if (!blob.size) return null;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const buffer = await decodeAudio(bytes, sampleRate);
    return { buffer, blob };
  }

  cancel() {
    if (!this.active) return;
    this.active = false;
    cancelAnimationFrame(this.raf);
    try { this.mr.stop(); } catch { /* ignore */ }
    this.stream?.getTracks().forEach(tr => tr.stop());
  }
}
