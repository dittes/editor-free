// lib.js
// Lazy loaders for the self-hosted media libraries. Nothing here touches the
// network beyond this origin, and nothing needs SharedArrayBuffer, so the app
// runs on any plain static server (no COOP/COEP headers).

const V = new URL('../vendor', import.meta.url).href;

export function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

/** Mediabunny: demuxing and decoding of the source files (WebCodecs), fast stream-copy trims, MP3. */
export const mediabunny = once(() => import(`${V}/mediabunny/mediabunny.min.mjs`));
export const mp3Encoder = once(async () => {
  const mb = await mediabunny();
  // Always the encoder that comes with the app: the few browsers that have their own lose the end of the sound
  const { registerMp3Encoder } = await import(`${V}/mediabunny/mp3-encoder.min.mjs`);
  registerMp3Encoder();
  return mb;
});

/** AAC encoder in WebAssembly for browsers without a native one (Chrome on Linux, Firefox). */
export const aacEncoder = once(async () => {
  const mb = await mediabunny();
  if (!(await mb.canEncodeAudio('aac'))) {
    const { registerAacEncoder } = await import(`${V}/mediabunny/aac-encoder.min.mjs`);
    registerAacEncoder();
  }
  return mb;
});

/** Muxers for the hardware WebCodecs fast path. */
export const mp4Muxer = once(() => import(`${V}/mp4-muxer/mp4-muxer.mjs`));
export const webmMuxer = once(() => import(`${V}/webm-muxer/webm-muxer.mjs`));

export const fflate = once(() => import(`${V}/fflate/fflate.js`));

/**
 * Single-threaded ffmpeg.wasm in its own Web Worker. Used as the universal
 * fallback (formats or codecs the browser cannot handle) and for GIF palettes.
 */
let ffPromise = null;
export function ffmpeg() {
  return (ffPromise ||= (async () => {
    const { FFmpeg } = await import(`${V}/ffmpeg/index.js`);
    const ff = new FFmpeg();
    await ff.load({ coreURL: `${V}/ffmpeg/ffmpeg-core.js`, wasmURL: `${V}/ffmpeg/ffmpeg-core.wasm` });
    return ff;
  })().catch(err => { ffPromise = null; throw err; }));
}

/**
 * Run one ffmpeg command on in-memory files.
 * @param {{name:string, data?:Uint8Array, file?:Blob}[]} inputs  data is copied into memory; a file is read from disk bit by bit as /files/<name>
 * @param {string[]} args  command line without the leading "ffmpeg"
 * @param {string} outName file to read back
 * @param {(f:number)=>void} [onProgress]
 */
export async function runFfmpeg(inputs, args, outName, onProgress, signal) {
  const ff = await ffmpeg();
  const progress = ({ progress }) => onProgress?.(Math.max(0, Math.min(1, progress)));
  const log = [];
  const logger = ({ message }) => { log.push(message); if (log.length > 60) log.shift(); };
  ff.on('progress', progress);
  ff.on('log', logger);
  const abort = () => { ff.terminate(); ffPromise = null; };
  signal?.addEventListener('abort', abort);
  try {
    for (const f of inputs) if (f.data) await ff.writeFile(f.name, f.data);
    const big = inputs.filter(f => f.file).map(f => new File([f.file], f.name));
    if (big.length) { await ff.createDir('/files').catch(() => {}); await ff.mount('WORKERFS', { files: big }, '/files'); }
    const code = await ff.exec(args);
    if (code !== 0) throw new Error(log.slice(-6).join('\n') || `ffmpeg exited with ${code}`);
    const out = await ff.readFile(outName);
    for (const f of inputs) if (f.data) await ff.deleteFile(f.name).catch(() => {});
    if (big.length) await ff.unmount('/files').catch(() => {});
    await ff.deleteFile(outName).catch(() => {});
    return out;
  } catch (err) {
    // A crashed wasm instance cannot be reused: start a fresh one next time
    if (!signal?.aborted) { try { ff.terminate(); } catch {} ffPromise = null; }
    throw err;
  } finally {
    ff.off('progress', progress);
    ff.off('log', logger);
    signal?.removeEventListener('abort', abort);
  }
}
