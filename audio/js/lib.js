// lib.js
// Lazy loaders for the self-hosted libraries. Nothing here touches the network
// beyond this origin. Audio decoding, mixing and effects use the browser's own
// Web Audio API; only MP3 encoding (lamejs, in a worker) and ZIP (fflate) are vendored.

const V = new URL('../vendor', import.meta.url).href;

function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

export const fflate = once(() => import(`${V}/fflate/fflate.js`));

const MB = new URL('../../video/vendor/mediabunny', import.meta.url).href;
export const mediabunny = once(() => import(`${MB}/mediabunny.min.mjs`));
/** Mediabunny, with its own AAC encoder where the browser has none (Chrome on Linux, Firefox). */
export const aacEncoder = once(async () => {
  const mb = await mediabunny();
  if (!(await mb.canEncodeAudio('aac'))) (await import(`${MB}/aac-encoder.min.mjs`)).registerAacEncoder();
  return mb;
});

/** A fresh MP3 encoder worker (lamejs). The caller terminates it when done. */
export function mp3Worker() {
  return new Worker(new URL('./mp3-worker.js', import.meta.url));
}

/** One shared AudioContext for decoding and playback, created on first use. */
let ctx = null;
export function audioContext() {
  if (!ctx || ctx.state === 'closed') {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
  }
  return ctx;
}
