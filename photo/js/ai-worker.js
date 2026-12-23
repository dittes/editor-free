// ai-worker.js
// Runs the two image models off the main thread with ONNX Runtime Web: on the graphics
// card (WebGPU) where the browser offers it, otherwise on the processor (WebAssembly).
// The page sends pixels and gets pixels back; nothing here talks to a server.

let ort = null;
const sessions = {};

async function init({ gpu, wasm }) {
  const dir = new URL('../vendor/ort/', import.meta.url).href;
  ort = await import(dir + (gpu ? 'ort.webgpu.min.mjs' : 'ort.wasm.min.mjs'));
  ort.env.logLevel = 'error';
  ort.env.wasm.numThreads = 1;            // more threads need special server headers
  ort.env.wasm.wasmBinary = wasm;
  ort.env.wasm.wasmPaths = { mjs: `${dir}ort-wasm-simd-threaded${gpu ? '.asyncify' : ''}.mjs` };
}

async function run(kind, data, dims) {
  const s = sessions[kind];
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', data, dims) });
  const v = out[s.outputNames[0]].data;
  // A broken graphics driver gives empty or invalid numbers; the page then retries without it
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < v.length; i += 7) { const x = v[i]; if (x !== x) throw new Error('Invalid model output'); if (x < lo) lo = x; if (x > hi) hi = x; }
  if (!(hi > lo)) throw new Error('Empty model output');
  return v;
}

self.onmessage = async e => {
  const { id, type, ...m } = e.data;
  try {
    let result = null, transfer = [];
    if (type === 'init') await init(m);
    if (type === 'model') {
      sessions[m.kind] = await ort.InferenceSession.create(new Uint8Array(m.bytes), { executionProviders: [m.gpu ? 'webgpu' : 'wasm'], graphOptimizationLevel: 'all' });
    }
    if (type === 'cutout') { result = await cutout(m); transfer = [result.buffer]; }
    if (type === 'erase') { result = await erase(m); transfer = [result.buffer]; }
    self.postMessage({ id, result }, transfer);
  } catch (err) { self.postMessage({ id, error: err?.message || String(err) }); }
};

// ─── Background removal (IS-Net) ──────────────────────────────────────────────

const N = 1024;

/**
 * @param {Uint8ClampedArray} small  the photo squeezed to 1024 × 1024, RGBA
 * @param {Uint8ClampedArray} guide  the photo at the size the mask is wanted, RGBA
 * @returns {Uint8ClampedArray} opacity per pixel of guide, 255 = keep
 */
async function cutout({ small, guide, width, height }) {
  const n = N * N;
  let max = 1;
  for (let i = 0; i < small.length; i++) if ((i & 3) !== 3 && small[i] > max) max = small[i];
  const input = new Float32Array(3 * n), grey = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = small[i * 4], g = small[i * 4 + 1], b = small[i * 4 + 2];
    input[i] = r / max - 0.5; input[n + i] = g / max - 0.5; input[2 * n + i] = b / max - 0.5;
    grey[i] = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }
  const raw = await run('cutout', input, [1, 3, N, N]);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { if (raw[i] < lo) lo = raw[i]; if (raw[i] > hi) hi = raw[i]; }
  const mask = new Float32Array(n);
  for (let i = 0; i < n; i++) mask[i] = (raw[i] - lo) / (hi - lo);

  // Guided filter: line the soft model edge up with the real edges of the larger photo
  const { a, b } = guided(grey, mask, N, 4, 2e-4);
  const out = new Uint8ClampedArray(width * height);
  const kx = N / width, ky = N / height;
  for (let y = 0; y < height; y++) {
    const fy = Math.min(N - 1, Math.max(0, (y + 0.5) * ky - 0.5)), y0 = fy | 0, y1 = Math.min(N - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = Math.min(N - 1, Math.max(0, (x + 0.5) * kx - 0.5)), x0 = fx | 0, x1 = Math.min(N - 1, x0 + 1), tx = fx - x0;
      const p = y0 * N + x0, q = y0 * N + x1, r = y1 * N + x0, s = y1 * N + x1;
      const w0 = (1 - tx) * (1 - ty), w1 = tx * (1 - ty), w2 = (1 - tx) * ty, w3 = tx * ty;
      const j = (y * width + x) * 4;
      const I = (0.299 * guide[j] + 0.587 * guide[j + 1] + 0.114 * guide[j + 2]) / 255;
      const v = (a[p] * w0 + a[q] * w1 + a[r] * w2 + a[s] * w3) * I + b[p] * w0 + b[q] * w1 + b[r] * w2 + b[s] * w3;
      out[y * width + x] = (v - 0.08) / 0.84 * 255;      // clean up faint haze and pinholes
    }
  }
  return out;
}

/** Coefficients of a grey-guided filter (He et al.): mask ≈ a · grey + b around every pixel. */
function guided(I, p, n, r, eps) {
  const len = I.length, Ip = new Float32Array(len), II = new Float32Array(len);
  for (let i = 0; i < len; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i]; }
  const mI = mean(I, n, r), mp = mean(p, n, r), mIp = mean(Ip, n, r), mII = mean(II, n, r);
  const a = new Float32Array(len), b = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    a[i] = (mIp[i] - mI[i] * mp[i]) / (mII[i] - mI[i] * mI[i] + eps);
    b[i] = mp[i] - a[i] * mI[i];
  }
  return { a: mean(a, n, r), b: mean(b, n, r) };
}

/** Box mean over (2r + 1)² pixels of an n × n field. */
function mean(src, n, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (const [from, to, step, line] of [[src, tmp, 1, n], [tmp, out, n, 1]]) {
    for (let l = 0; l < n; l++) {
      const base = l * line;
      let sum = 0, count = 0;
      for (let i = 0; i <= r; i++) { sum += from[base + i * step]; count++; }
      for (let i = 0; i < n; i++) {
        to[base + i * step] = sum / count;
        if (i + r + 1 < n) { sum += from[base + (i + r + 1) * step]; count++; }
        if (i - r >= 0) { sum -= from[base + (i - r) * step]; count--; }
      }
    }
  }
  return out;
}

// ─── Object removal (MI-GAN) ──────────────────────────────────────────────────

/** Fill the hole (hole[i] > 0) in a 512 × 512 RGBA picture. Returns RGBA. */
async function erase({ pixels, hole }) {
  const n = 512 * 512;
  const input = new Float32Array(4 * n);
  for (let i = 0; i < n; i++) {
    const known = hole[i] ? 0 : 1;
    input[i] = known - 0.5;
    for (let c = 0; c < 3; c++) input[(c + 1) * n + i] = known * (pixels[i * 4 + c] / 127.5 - 1);
  }
  const v = await run('erase', input, [1, 4, 512, 512]);
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) out[i * 4 + c] = (v[c * n + i] + 1) * 127.5;
    out[i * 4 + 3] = 255;
  }
  return out;
}
