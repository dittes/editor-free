// sound.js
// Voice-overs recorded while the video plays, and taking background noise out of a clip.
// Both give a FLAC file (lossless, half the size of WAV) that becomes an ordinary source.

import { bus, prefs } from './store.js';
import { el, dialog, field, selectEl, segmented, checkboxEl, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { timecode } from './doc.js';
import { decodeAudio } from './media.js';
import { withCancel } from './tools.js';
import { denoise } from '../../shared/denoise.js';

const RATE = 48000;
let actx = null;
const audio = () => { actx ||= new AudioContext(); if (actx.state === 'suspended') actx.resume().catch(() => {}); return actx; };
const bufferOf = chs => { const b = new AudioBuffer({ length: Math.max(1, chs[0].length), numberOfChannels: chs.length, sampleRate: RATE }); chs.forEach((d, i) => b.copyToChannel(d, i)); return b; };
async function flacFile(chs, name) {
  const { process } = await import('../../audio/js/ops.js');
  return new File([await process('flac', chs, RATE, { bits: 16, tags: {} })], `${name}.flac`, { type: 'audio/flac' });
}

// ─── Background noise ───────────────────────────────────────────────────────

/** Asks how strongly to clean the sound of clip c. Resolves to { file, from } (from: where the file starts in the source) or null. */
export async function noiseDialog(src, c) {
  const from = Math.max(0, c.inSec - 1), buf = await decodeAudio(src, RATE);
  if (!buf) { toast(t('This clip has no sound.'), { kind: 'warn' }); return null; }
  const cut = (a, b) => Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => buf.getChannelData(i).slice(Math.round(a * RATE), Math.round(b * RATE)));
  let amount = prefs('noise') || 0.6, playing = null, clean = null, closed = false, turn = 0;
  // Compare on the first seconds of the clip
  const before = cut(c.inSec, Math.min(c.outSec, c.inSec + 15));
  const stop = () => { if (playing) { playing.node.onended = null; playing.node.stop(); playing = null; } mark(); };
  const buttons = Object.fromEntries([['before', 'Before'], ['after', 'After']].map(([id, label]) => [id, el('button.btn', { type: 'button', 'aria-pressed': 'false', dataset: { listen: id }, onclick: () => listen(id) }, el('span', { html: icon('play', 14) }), t(label))]));
  const mark = () => { for (const [id, b] of Object.entries(buttons)) { const on = playing?.id === id; b.setAttribute('aria-pressed', String(on)); b.querySelector('span').innerHTML = icon(on ? 'pause' : 'play', 14); } };
  async function listen(id, again = false) {
    const mine = ++turn, ctx = audio(), was = playing, pos = was ? ctx.currentTime - was.t0 + was.pos : 0;
    if (was?.id === id && !again) { stop(); return; }
    if (id === 'after' && clean?.amount !== amount) { const a = amount; clean = { amount: a, chs: await denoise(before, RATE, { amount: a }) }; }
    if (closed || mine !== turn) return;
    stop();
    // Switching goes on at the same place, so the two are easy to compare
    const node = ctx.createBufferSource();
    node.buffer = bufferOf(id === 'after' ? clean.chs : before);
    const at = pos < node.buffer.duration - 0.2 ? pos : 0;
    node.connect(ctx.destination);
    node.start(0, at);
    playing = { id, node, t0: ctx.currentTime, pos: at };
    node.onended = () => { playing = null; mark(); };
    mark();
  }
  const body = el('div.stack',
    el('p.dlg-text', t('Takes steady background noise out of recorded speech: hiss, hum, fans and traffic.')),
    field('Strength', segmented([[0.3, 'Gentle'], [0.6, 'Medium'], [1, 'Strong']], amount, v => { amount = v; if (playing?.id === 'after') listen('after', true); })),
    field('Listen', el('div.row', buttons.before, buttons.after)));
  const ok = await dialog({ title: 'Remove background noise', body, width: 460, buttons: [{ label: 'Cancel', value: null }, { label: 'Remove noise', value: true, primary: true }] });
  closed = true; stop(); prefs('noise', amount);
  if (!ok) return null;
  try {
    return await withCancel('Removing noise…', async (set, signal) => {
      const chs = await denoise(cut(from, Math.min(buf.duration, c.outSec + 1)), RATE, { amount, onProgress: f => set(f * 0.9), signal });
      return { from, file: await flacFile(chs, src.name.replace(/\.[^.]+$/, '')) };
    });
  } catch (err) { console.error(err); toast(t('The noise could not be removed: {msg}', { msg: err.message }), { kind: 'error' }); return null; }
}

// ─── Voice-over ─────────────────────────────────────────────────────────────

const openMic = id => navigator.mediaDevices.getUserMedia({ audio: { ...(id ? { deviceId: { exact: id } } : {}), echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
const wait = ms => new Promise(r => setTimeout(r, ms));

/** A level meter for a microphone. */
function meter(stream) {
  const ctx = audio(), node = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser(), data = new Float32Array(1024), fill = el('span');
  an.fftSize = 1024; node.connect(an);
  let raf = 0, shown = 0;
  const tick = () => {
    an.getFloatTimeDomainData(data);
    const peak = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0), db = 20 * Math.log10(peak + 1e-5);
    shown = Math.max(shown * 0.9, Math.max(0, Math.min(1, (db + 55) / 55)));
    fill.style.width = `${Math.round(shown * 100)}%`;
    raf = requestAnimationFrame(tick);
  };
  tick();
  return { bar: el('span.voice-level', { 'aria-hidden': 'true' }, fill), stop: () => { cancelAnimationFrame(raf); node.disconnect(); } };
}

/**
 * Sets up the microphone, then records while the video plays from the playhead.
 * Resolves to { start, file(name) } or null.
 */
export async function voiceDialog(player) {
  if (voiceDialog.recording) return null;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { toast(t('This browser cannot record a microphone.'), { kind: 'error' }); return null; }
  player.pause();
  let stream, level, mic = prefs('mic') || '', hear = prefs('voiceHear') === true;
  const release = () => { level?.stop(); stream?.getTracks().forEach(x => x.stop()); };
  try { stream = await openMic(mic).catch(err => { if (!mic || err.name === 'NotAllowedError') throw err; mic = ''; return openMic(''); }); }
  catch (err) {
    toast(t(err.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it in the address bar of the browser and try again.' : 'No microphone was found.'), { kind: 'error', timeout: 7000 });
    return null;
  }
  level = meter(stream);
  const slot = el('div.voice-slot', level.bar);
  const mics = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId);
  const micMenu = selectEl([], '', async id => {
    const next = await openMic(id).catch(() => null);
    if (!next) return;
    release(); stream = next; mic = id; prefs('mic', id); level = meter(stream); slot.replaceChildren(level.bar);
  });
  micMenu.append(...mics.map(d => el('option', { value: d.deviceId }, d.label || d.deviceId.slice(0, 6))));
  micMenu.value = mic || stream.getAudioTracks()[0].getSettings().deviceId;
  const doc = player.doc, start = Math.max(0, player.time), plays = doc.duration - start > 0.3;
  const ok = await dialog({
    title: 'Record a voice-over', width: 460,
    body: el('div.stack',
      el('p.dlg-text', plays ? t('The video plays from the playhead ({time}) while you speak. Recording ends with the video, or when you press Stop.', { time: timecode(start, 0) }) : t('Recording runs until you press Stop.')),
      mics.length > 1 ? field('Microphone', micMenu) : null,
      field('Level', slot, 'Speak at your normal volume. The bar should move well past the middle.'),
      plays ? checkboxEl('Hear the video while recording (use headphones)', hear, v => { hear = v; prefs('voiceHear', v); }) : null),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Record', value: true, primary: true }],
  });
  if (!ok) { release(); return null; }

  // The bar over the video: countdown, then time, level and the two ways to end
  const time = el('b.voice-time', '3'), done = {};
  const ended = new Promise(r => { done.end = r; });
  const bar = el('div.voice-bar', { role: 'group', 'aria-label': t('Voice-over') }, el('span.voice-dot'), time, level.bar,
    el('button.btn.sm', { onclick: () => done.end(false) }, t('Discard')), el('button.btn.sm.primary', { onclick: () => done.end(true) }, el('span', { html: icon('check', 14) }), t('Stop')));
  document.querySelector('.vs-preview').append(bar);
  voiceDialog.recording = true;
  const loop = player.loop, chunks = [];
  let mr = null, keep = null, timer = 0, late = 0;
  try {
    keep = await Promise.race([ended, (async () => { for (const n of [3, 2, 1]) { time.textContent = String(n); await wait(700); } return 'go'; })()]);
    if (keep !== 'go') return null;
    const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(m => MediaRecorder.isTypeSupported(m));
    mr = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 192000 });
    mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    const began = new Promise(r => { mr.onstart = () => r(performance.now()); });
    mr.start(500);
    const t0 = await began;
    bar.classList.add('on');
    timer = setInterval(() => { time.textContent = timecode((performance.now() - t0) / 1000, 0).slice(0, 5); }, 200);
    time.textContent = '00:00';
    if (plays) {
      player.loop = false; player.silent = !hear;
      // The picture may start a moment after the recording: that much is cut off its beginning
      const first = () => { if (player.time <= start) return; late = Math.max(0, (performance.now() - t0) / 1000 - (player.time - start)); bus.removeEventListener('time', first); };
      bus.addEventListener('time', first);
      const paused = e => { if (e.detail === false) { bus.removeEventListener('playstate', paused); setTimeout(() => done.end(true), 250); } };
      bus.addEventListener('playstate', paused);
      await player.play();
    }
    keep = await ended;
  } finally {
    clearInterval(timer);
    voiceDialog.recording = false;
    if (mr && mr.state !== 'inactive') { const stopped = new Promise(r => { mr.onstop = r; }); mr.stop(); await stopped; }
    player.pause(); player.loop = loop; player.silent = false;
    release(); bar.remove();
  }
  if (!keep) return null;
  const buf = await decodeAudio({ hasAudio: true, file: new Blob(chunks, { type: mr.mimeType }) }, RATE);
  const skip = Math.round(late * RATE);
  if (!buf || buf.length - skip < RATE * 0.2) { toast(t('Nothing was recorded.'), { kind: 'warn' }); return null; }
  // One microphone is one channel, even if the browser stores two
  const file = await flacFile([buf.getChannelData(0).slice(skip)], 'voice');
  return { start, file: name => new File([file], `${name}.flac`, { type: file.type }) };
}
voiceDialog.recording = false;

