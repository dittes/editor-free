// mp3-worker.js
// Encodes PCM to MP3 with lamejs off the main thread and reports progress per chunk.
// In:  { channels: Float32Array[], sampleRate, kbps, id3: Uint8Array|null }
// Out: { progress: 0..1 } … then { done: Uint8Array }  or  { error }

importScripts('../vendor/lamejs/lame.min.js');

function toInt16(f32) {
  const out = new Int16Array(f32.length);
  for (let i = 0; i < f32.length; i++) {
    const s = Math.max(-1, Math.min(1, f32[i]));
    out[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
  }
  return out;
}

self.onmessage = e => {
  try {
    const { channels, sampleRate, kbps, id3 } = e.data;
    const n = channels.length > 1 ? 2 : 1;
    const enc = new lamejs.Mp3Encoder(n, sampleRate, kbps);
    const left = toInt16(channels[0]);
    const right = n > 1 ? toInt16(channels[1]) : null;
    const parts = id3 ? [id3] : [];
    const BLOCK = 1152 * 64;
    let last = 0;
    for (let i = 0; i < left.length; i += BLOCK) {
      const l = left.subarray(i, i + BLOCK);
      const buf = n > 1 ? enc.encodeBuffer(l, right.subarray(i, i + BLOCK)) : enc.encodeBuffer(l);
      if (buf.length) parts.push(new Uint8Array(buf));
      const p = i / left.length;
      if (p - last > 0.02) { last = p; self.postMessage({ progress: p }); }
    }
    const end = enc.flush();
    if (end.length) parts.push(new Uint8Array(end));
    const total = parts.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(total);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    self.postMessage({ progress: 1 });
    self.postMessage({ done: out }, [out.buffer]);
  } catch (err) {
    self.postMessage({ error: String(err?.message || err) });
  }
};
