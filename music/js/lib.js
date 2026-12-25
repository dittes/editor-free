// lib.js
// Lazy loaders for the self-hosted libraries (ZIP and MP3) and the one AudioContext.
// Nothing here touches the network beyond this origin.

const V = new URL('../vendor', import.meta.url).href;

function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}

export const fflate = once(() => import(`${V}/fflate/fflate.js`));

/** A fresh MP3 encoder worker (lamejs). The caller terminates it when done. */
export const mp3Worker = () => new Worker(new URL('./mp3-worker.js', import.meta.url));

let ctx = null;
export function audioContext() {
  if (!ctx || ctx.state === 'closed') {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
  }
  return ctx;
}

/** Colours a slider up to its value (from the middle for left/right), in the track's colour. */
export function tint(input, centered = false) {
  const draw = () => { const p = (input.value - input.min) / (input.max - input.min) * 100; input.style.setProperty('--from', `${centered ? Math.min(50, p) : 0}%`); input.style.setProperty('--to', `${centered ? Math.max(50, p) : p}%`); };
  input.classList.add('tint'); input.addEventListener('input', draw); input.addEventListener('tint', draw); draw(); return input;
}
