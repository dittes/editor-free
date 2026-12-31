// noise.js
// Takes background noise out of a recording. The result is a new source, so undo brings the old one back.

import { prefs } from './store.js';
import { el, dialog, field, segmented } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { uid } from './doc.js';
import { audioContext } from './lib.js';
import { denoise } from '../../shared/denoise.js';

const channelsOf = (b, from = 0, to = b.length) => Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, i) => b.getChannelData(i).slice(from, to));
const bufferOf = (chs, sr) => { const b = new AudioBuffer({ length: Math.max(1, chs[0].length), numberOfChannels: chs.length, sampleRate: sr }); chs.forEach((d, i) => b.copyToChannel(d, i)); return b; };

/** Asks how strongly to clean. "from" is the second in the recording where the comparison starts. Resolves to 0–1 or null. */
export async function noiseDialog(src, from = 0) {
  const sr = src.buffer.sampleRate, at0 = Math.max(0, Math.min(src.buffer.length - sr, Math.round(from * sr))), before = channelsOf(src.buffer, at0, at0 + 15 * sr);
  let amount = prefs('noise') || 0.6, playing = null, clean = null, closed = false, turn = 0;
  const buttons = Object.fromEntries([['before', 'Before'], ['after', 'After']].map(([id, label]) => [id, el('button.btn', { type: 'button', 'aria-pressed': 'false', dataset: { listen: id }, onclick: () => listen(id) }, el('span', { html: icon('play', 14) }), t(label))]));
  const mark = () => { for (const [id, b] of Object.entries(buttons)) { const on = playing?.id === id; b.setAttribute('aria-pressed', String(on)); b.querySelector('span').innerHTML = icon(on ? 'pause' : 'play', 14); } };
  const stop = () => { if (playing) { playing.node.onended = null; playing.node.stop(); playing = null; } mark(); };
  async function listen(id, again = false) {
    const mine = ++turn, ctx = audioContext(), pos = playing ? ctx.currentTime - playing.t0 + playing.pos : 0;
    if (playing?.id === id && !again) { stop(); return; }
    ctx.resume().catch(() => {});
    if (id === 'after' && clean?.amount !== amount) { const a = amount; clean = { amount: a, chs: await denoise(before, sr, { amount: a }) }; }
    if (closed || mine !== turn) return;
    stop();
    // Switching goes on at the same place, so the two are easy to compare
    const node = ctx.createBufferSource(); node.buffer = bufferOf(id === 'after' ? clean.chs : before, sr);
    const at = pos < node.buffer.duration - .2 ? pos : 0; node.connect(ctx.destination); node.start(0, at);
    playing = { id, node, t0: ctx.currentTime, pos: at }; node.onended = () => { playing = null; mark(); }; mark();
  }
  const ok = await dialog({
    title: 'Remove background noise', width: 460, buttons: [{ label: 'Cancel', value: null }, { label: 'Remove noise', value: true, primary: true }],
    body: el('div.stack', el('p.dlg-text', t('Takes steady noise out of a recorded voice or instrument: hiss, hum, fans and traffic.')),
      field('Strength', segmented([[.3, 'Gentle'], [.6, 'Medium'], [1, 'Strong']], amount, v => { amount = v; if (playing?.id === 'after') listen('after', true); })),
      field('Listen', el('div.row', buttons.before, buttons.after))),
  });
  closed = true; stop(); prefs('noise', amount); return ok ? amount : null;
}

/** The cleaned recording as a new source, kept as FLAC (lossless, half the size of WAV). */
export async function cleaned(src, amount, onProgress) {
  const sr = src.buffer.sampleRate, chs = await denoise(channelsOf(src.buffer), sr, { amount, onProgress: f => onProgress?.(f * .9) }), { process } = await import('../../audio/js/ops.js');
  return { ...src, id: uid('a'), buffer: bufferOf(chs, sr), bytes: await process('flac', chs, sr, { bits: 24, tags: {} }), ext: 'flac', done: null, peaks: null };
}
