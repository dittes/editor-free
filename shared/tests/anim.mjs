// Checks shared/anim against other decoders. Usage (server at the repo root on 8140):
//   node shared/tests/anim.mjs [origin] [outDir] && python3 shared/tests/anim_verify.py [outDir]
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const origin = process.argv[2] || 'http://localhost:8140', out = process.argv[3] || '/tmp/anim-out';
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(), p = await b.newPage();
p.on('pageerror', e => { console.log('✗', e.message); process.exitCode = 1; });
await p.goto(`${origin}/404.html`);
const res = await p.evaluate(async origin => {
  const A = await import(`${origin}/shared/anim/index.js`);
  const W = 120, H = 80, N = 12;
  const draw = (kind, i) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    if (kind === 'photo') { for (let y = 0; y < H; y++) for (let q = 0; q < W; q++) { x.fillStyle = `rgb(${(q * 2 + i * 4) & 255},${y * 3},${(q + y + i * 9) & 255})`; x.fillRect(q, y, 1, 1); } }
    else { if (kind === 'flat') { x.fillStyle = '#db2777'; x.fillRect(0, 0, W, H); } x.fillStyle = '#12805c'; x.beginPath(); x.arc(15 + i * 8, 40, 14, 0, 7); x.fill(); x.fillStyle = 'rgba(30,60,220,.5)'; x.fillRect(50, 5, 20, 20); }
    return c;
  };
  const b64 = async bl => { const u = new Uint8Array(await bl.arrayBuffer()); let s = ''; for (const v of u) s += String.fromCharCode(v); return btoa(s); };
  const px = c => c.getContext('2d').getImageData(0, 0, W, H).data;
  const files = {}, report = [];
  for (const kind of ['flat', 'clear', 'photo']) {
    const src = Array.from({ length: N }, (_, i) => draw(kind, i)), base = { width: W, height: H, count: N, frame: async i => ({ canvas: src[i], delay: 100 / 3 }) };
    const jobs = { 'smooth.gif': () => A.encodeGif({ ...base, transparent: kind === 'clear' }), 'frame.gif': () => A.encodeGif({ ...base, palette: 'frame', dither: 'none', transparent: kind === 'clear' }), 'pattern.gif': () => A.encodeGif({ ...base, colors: 16, dither: 'pattern', transparent: kind === 'clear', loop: 3 }), 'two.gif': () => A.encodeGif({ ...base, colors: 2, transparent: kind === 'clear' }), 'full.png': () => A.encodeApng(base), 'pal.png': () => A.encodeApng({ ...base, colors: 64 }), 'q80.webp': () => A.encodeWebp(base), 'max.webp': () => A.encodeWebp({ ...base, quality: 1 }) };
    for (const [name, run] of Object.entries(jobs)) {
      const blob = await run(), back = await A.decodeAnimation(blob);
      let err = 0, alpha = 0;
      back.frames.forEach((f, i) => { const a = px(f.canvas), s = px(src[i]); for (let k = 0; k < a.length; k += 4) { if ((a[k + 3] > 127) !== (s[k + 3] > 127)) alpha++; if (s[k + 3] === 255) err += Math.abs(a[k] - s[k]) + Math.abs(a[k + 1] - s[k + 1]) + Math.abs(a[k + 2] - s[k + 2]); } });
      report.push({ file: `${kind}-${name}`, size: blob.size, frames: back.frames.length, ms: back.frames.reduce((n, f) => n + f.delay, 0), loop: back.loop, err: +(err / (W * H * N * 3)).toFixed(2), alpha });
      files[`${kind}-${name}`] = await b64(blob);
    }
    files[`${kind}.src`] = await b64(new Blob(src.map(px)));
  }
  // Holds longer than one frame of the format can last
  const holds = [];
  for (const delays of [[120000], [500, 120000, 700], [500, 1500000, 700]]) for (const name of ['encodeGif', 'encodeApng', 'encodeWebp']) {
    const back = await A.decodeAnimation(await A[name]({ width: W, height: H, count: delays.length, frame: async i => ({ canvas: draw('flat', i), delay: delays[i] }) }));
    const want = delays.reduce((n, d) => n + d, 0), ms = back ? back.frames.reduce((n, f) => n + f.delay, 0) : 0;
    holds.push({ name, want, ms, frames: back?.frames.length });
  }
  return { files, report, holds };
}, origin);
for (const [n, d] of Object.entries(res.files)) fs.writeFileSync(`${out}/${n}`, Buffer.from(d, 'base64'));
for (const r of res.report) { const ok = r.frames === 12 && Math.abs(r.ms - 400) <= 10 && (r.alpha === 0 || r.file.startsWith('flat')) && r.err < (/two|pattern/.test(r.file) ? 80 : r.file.startsWith("photo") ? 12 : 6); if (!ok) process.exitCode = 1; console.log(ok ? '✓' : '✗', JSON.stringify(r)); }
for (const h of res.holds) { const ok = Math.abs(h.want - h.ms) <= 10; if (!ok) process.exitCode = 1; console.log(ok ? '✓' : '✗', 'long hold', JSON.stringify(h)); }
await b.close();
