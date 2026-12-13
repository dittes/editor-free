// lib.js
// Lazy loaders for the self-hosted libraries. Nothing here touches the network
// beyond this origin. Sound comes from the browser's own Web Audio API; only
// ZIP (fflate) is vendored.

const V = new URL('../vendor', import.meta.url).href;

function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

export const fflate = once(() => import(`${V}/fflate/fflate.js`));

/** One shared AudioContext for playback, created on first use. */
let ctx = null;
export function audioContext() {
  if (!ctx || ctx.state === 'closed') {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
  }
  return ctx;
}
