// lib.js
// Lazy loader for Mediabunny (reading, muxing and encoding through WebCodecs).
// The self-hosted copy belongs to Video Studio; both apps are always deployed together.

const V = new URL('../../video/vendor', import.meta.url).href;

function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

export const mediabunny = once(() => import(`${V}/mediabunny/mediabunny.min.mjs`));

/** AAC encoder in WebAssembly for browsers without a native one (Chrome on Linux, Firefox). */
export const aacEncoder = once(async () => {
  const mb = await mediabunny();
  if (!(await mb.canEncodeAudio('aac'))) (await import(`${V}/mediabunny/aac-encoder.min.mjs`)).registerAacEncoder();
  return mb;
});
export const mp3Encoder = once(async () => {
  const mb = await mediabunny();
  if (!(await mb.canEncodeAudio('mp3'))) (await import(`${V}/mediabunny/mp3-encoder.min.mjs`)).registerMp3Encoder();
  return mb;
});
