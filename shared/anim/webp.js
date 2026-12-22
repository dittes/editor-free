// webp.js
// Animated WebP container: joins pictures the browser has encoded, and splits animations into pictures.

const tag = s => Uint8Array.from(s, c => c.charCodeAt(0));
const le = (v, n) => Uint8Array.from({ length: n }, (_, i) => Math.floor(v / 256 ** i) & 255);
function join(parts) { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; }
const chunk = (type, data) => join([tag(type), le(data.length, 4), data, new Uint8Array(data.length & 1)]);

function* chunks(b, p = 12, end = b.length) {
  while (p + 8 <= end) {
    const type = String.fromCharCode(...b.subarray(p, p + 4)), len = (b[p + 4] | (b[p + 5] << 8) | (b[p + 6] << 16) | (b[p + 7] << 24)) >>> 0;
    yield { type, data: b.subarray(p + 8, Math.min(end, p + 8 + len)) };
    p += 8 + len + (len & 1);
  }
}

/** frames: [{ x, y, w, h, delay, bytes }] with x and y even; bytes is a still WebP file. */
export function muxWebp({ width, height, loop = 0, frames }) {
  let alpha = false, clock = 0, written = 0;
  const body = frames.map(f => {
    const keep = [];
    for (const c of chunks(f.bytes)) if (/^(ALPH|VP8 |VP8L)$/.test(c.type)) { if (c.type !== 'VP8 ') alpha = true; keep.push(chunk(c.type, c.data)); }
    clock += f.delay;
    const ms = Math.max(1, Math.round(clock - written));
    written += ms;
    return chunk('ANMF', join([le(f.x / 2, 3), le(f.y / 2, 3), le(f.w - 1, 3), le(f.h - 1, 3), le(ms, 3), Uint8Array.of(2), ...keep]));   // 2: replace, do not blend
  });
  const inner = join([tag('WEBP'), chunk('VP8X', join([Uint8Array.of(2 | (alpha ? 16 : 0), 0, 0, 0), le(width - 1, 3), le(height - 1, 3)])), chunk('ANIM', join([new Uint8Array(4), le(loop, 2)])), ...body]);
  return join([tag('RIFF'), le(inner.length, 4), inner]);
}

/** Splits an animated WebP into still WebP files. null when it does not move. */
export function readWebp(b) {
  const u24 = (d, p) => d[p] | (d[p + 1] << 8) | (d[p + 2] << 16);
  let width = 0, height = 0, loop = 0;
  const frames = [];
  for (const c of chunks(b)) {
    const d = c.data;
    if (c.type === 'VP8X') { width = u24(d, 4) + 1; height = u24(d, 7) + 1; }
    else if (c.type === 'ANIM') loop = d[4] | (d[5] << 8);
    else if (c.type === 'ANMF') {
      const w = u24(d, 6) + 1, h = u24(d, 9) + 1, inner = [...chunks(d, 16)].filter(k => /^(ALPH|VP8 |VP8L)$/.test(k.type));
      const file = join([tag('WEBP'), chunk('VP8X', join([Uint8Array.of(inner.some(k => k.type !== 'VP8 ') ? 16 : 0, 0, 0, 0), le(w - 1, 3), le(h - 1, 3)])), ...inner.map(k => chunk(k.type, k.data))]);
      frames.push({ x: u24(d, 0) * 2, y: u24(d, 3) * 2, w, h, delay: u24(d, 12) || 100, dispose: d[15] & 1, blend: d[15] & 2 ? 0 : 1, blob: new Blob([tag('RIFF'), le(file.length, 4), file], { type: 'image/webp' }) });
    }
  }
  return frames.length ? { width, height, loop, frames } : null;
}
