// tools.js
// Dialogs: export (still and moving), many memes from a list, and choosing a part of a video.

import { state } from './store.js';
import { el, dialog, toast, progress, formatBytes, field, slider, selectEl, segmented } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { anim, fflate } from './lib.js';
import { MemeDoc, U } from './doc.js';
import { timing } from './render.js';
import { openVideo, closeVideo, seek, MAX_SECONDS } from './media.js';
import { stillBlob, movingBlob, schedule } from './files.js';

let app = null;
export function initTools(a) { app = a; }

export const stem = name => String(name || 'meme').replace(/\.[^.\/]{1,5}$/, '') || 'meme';
const safe = s => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '') || 'meme';
const EXT = { png: 'png', jpg: 'jpg', webp: 'webp', gif: 'gif', apng: 'png', awebp: 'webp' };
const oops = err => { if (err.name === 'AbortError') return; console.error(err); toast(t('The export failed: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); };
const clampW = v => Math.max(100, Math.min(4096, Math.round(+v) || 1200));

/** Export in one format without a dialog: a still picture, or the animation as a GIF. */
export async function quickExport(format) {
  const doc = state.active;
  if (!doc) return;
  app.viewer.stopEdit();
  if (format === 'gif') { await makeMoving(doc, 'gif', { width: Math.min(480, doc.out) }); return; }
  const p = progress('Exporting…');
  try { const blob = await stillBlob(doc, format, { time: app.viewer.time }); await app.saveFile(blob, `${safe(stem(doc.name))}.${blob.type === 'image/png' ? 'png' : format}`, blob.type); }
  catch (err) { oops(err); } finally { p.done(); }
}

export async function exportTool({ format } = {}) {
  const doc = state.active;
  if (!doc) return;
  app.viewer.stopEdit();
  const moving = timing(doc).dur > 0, canWebp = moving && await (await anim()).canEncodeWebp();
  const canStillWebp = await canWriteWebp();
  const OPTS = [
    moving && ['gif', 'GIF', 'Works in every chat and forum.'],
    canWebp && ['awebp', 'Animated WebP', 'Smaller and sharper than GIF, for Discord and websites.'],
    moving && ['apng', 'Animated PNG', 'All colours, large file.'],
    ['png', moving ? 'PNG of this moment' : 'PNG', 'Best quality, for text and drawings.'],
    ['jpg', 'JPG', 'Small file, for photos.'],
    canStillWebp && ['webp', 'WebP', 'Smallest file for websites.'],
  ].filter(Boolean);
  let choice = OPTS.some(o => o[0] === format) ? format : OPTS[0][0];
  const isMoving = () => ['gif', 'awebp', 'apng'].includes(choice);
  const widthIn = el('input.input.num', { type: 'number', min: 100, max: 4096, step: 10, value: doc.out });
  const heightOut = el('span.muted');
  const sizeOf = {};
  let quality = 0.9, fps = 0, colors = 256, dither = 'smooth';
  const cards = OPTS.map(([v, title, desc]) => el('label.choice', { dataset: { fmt: v } }, el('input', { type: 'radio', name: 'fmt', value: v, checked: v === choice, onchange: () => { choice = v; toggle(); } }),
    el('div', el('strong', t(title)), el('span', t(desc))), sizeOf[v] = el('span.mm-size')));
  const chips = el('div.chips');
  const qRow = field('Quality', slider(30, 100, 1, 90, (v, done) => { quality = v / 100; if (done) refresh(); }, v => `${v} %`));
  const { fps: native } = timing(doc);
  const gRow = el('div.row.wrap', field('Pictures per second', selectEl([[0, t('Original ({n})', { n: Math.round(schedule(doc, 0).count / Math.max(1, timing(doc).dur) * 1000) })], ...[25, 20, 15, 12, 10, 8].filter(n => n < native - 0.5).map(n => [n, String(n)])], 0, v => { fps = +v; info(); })));
  const cRow = field('Colours', selectEl([[256, '256'], [128, '128'], [64, '64'], [32, '32']], 256, v => { colors = +v; }));
  const dRow = field('Colour transitions', selectEl([['smooth', 'Smooth'], ['pattern', 'Pattern (smaller file)'], ['none', 'Flat (smallest file)']], 'smooth', v => { dither = v; }));
  gRow.append(cRow, dRow);
  const note = el('p.dlg-hint');
  const info = () => {
    const w = clampW(widthIn.value);
    heightOut.textContent = `× ${Math.round(doc.height * w / U)} px`;
    note.textContent = isMoving() ? t('{n} pictures, {s} seconds, repeats forever.', { n: schedule(doc, fps).count, s: (timing(doc).dur / 1000).toFixed(1) }) : t('No watermark, no hidden data.');
    chips.replaceChildren(...(isMoving() ? [320, 480, 640, 800] : [600, 1080, 1200, 2048]).map(n => el('button.chip', { type: 'button', 'aria-pressed': String(n === w), onclick: () => { widthIn.value = n; refresh(); } }, `${n} px`)));
  };
  let wasMoving = null;
  const toggle = () => {
    if (wasMoving !== isMoving()) { wasMoving = isMoving(); widthIn.value = wasMoving ? Math.min(480, doc.out) : doc.out; }
    qRow.hidden = !['jpg', 'webp', 'awebp'].includes(choice);
    gRow.hidden = !isMoving(); cRow.hidden = dRow.hidden = choice !== 'gif';
    refresh();
  };
  let seq = 0;
  const refresh = async () => {
    info();
    const id = ++seq;
    for (const [v] of OPTS) {
      if (['gif', 'awebp', 'apng'].includes(v)) continue;
      try { const blob = await stillBlob(doc, v, { width: clampW(widthIn.value), quality, time: app.viewer.time }); if (id !== seq) return; sizeOf[v].textContent = formatBytes(blob.size); }
      catch { sizeOf[v].textContent = '–'; }
    }
  };
  widthIn.addEventListener('change', () => { widthIn.value = clampW(widthIn.value); refresh(); });
  toggle();
  const ok = await dialog({ title: 'Export meme', width: 520, className: 'mm-export', body: el('div.stack', el('div.choice-list', ...cards), field('Width in pixels', el('div.row.wrap', widthIn, heightOut, chips)), qRow, gRow, note),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] });
  seq++;
  if (!ok) return;
  const width = clampW(widthIn.value);
  if (isMoving()) { await makeMoving(doc, choice, { width, fps, colors, dither, quality }); return; }
  const p = progress('Exporting…');
  try { await app.saveFile(await stillBlob(doc, choice, { width, quality, time: app.viewer.time }), `${safe(stem(doc.name))}.${EXT[choice]}`); }
  catch (err) { oops(err); } finally { p.done(); }
}

let webp = null;
export function canWriteWebp() {
  return webp ||= new Promise(res => { const c = document.createElement('canvas'); c.width = c.height = 1; c.toBlob(b => res(b?.type === 'image/webp'), 'image/webp'); });
}

/** Encode an animation with progress and a stop button, then show it with its size. */
async function makeMoving(doc, format, opts) {
  const ctl = new AbortController(), p = progress('Creating the animation…');
  const box = document.querySelector('.progress-backdrop:last-of-type .progress-box');
  box?.append(el('button.btn.sm', { type: 'button', onclick: () => ctl.abort() }, t('Cancel')));
  let blob;
  try { blob = await movingBlob(doc, format, { ...opts, signal: ctl.signal, onProgress: f => p.set(Math.max(0.01, f)) }); }
  catch (err) { oops(err); return; } finally { p.done(); }
  const url = URL.createObjectURL(blob);
  const big = blob.size > 8e6 && opts.width > 320;
  const res = await dialog({ title: 'Your animation is ready', width: 520, body: el('div.stack', el('div.mm-result', el('img', { src: url, alt: '' })), el('p.dlg-hint', `${opts.width} × ${Math.round(doc.height * opts.width / U)} px · ${formatBytes(blob.size)}`),
    big ? el('p.dlg-hint', t('Some chats only take files up to 8 MB. A smaller width or fewer pictures per second make it smaller.')) : null),
  buttons: [...(big ? [{ label: 'Make it smaller', value: 'smaller' }] : []), { spacer: true }, { label: 'Close', value: null }, ...(shareable(blob, format) ? [{ label: 'Share…', value: 'share' }] : []), { label: 'Save', value: 'save', primary: true }] });
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  const name = `${safe(stem(doc.name))}.${EXT[format]}`;
  if (res === 'save') await app.saveFile(blob, name);
  if (res === 'share') await shareBlob(blob, name);
  if (res === 'smaller') await makeMoving(doc, format, { ...opts, width: Math.max(320, Math.round(opts.width * 0.75 / 10) * 10), fps: Math.min(12, opts.fps || 12) });
}

// ─── Sharing ──────────────────────────────────────────────────────────────────

const shareable = (blob, format) => !!navigator.canShare?.({ files: [new File([blob], `meme.${EXT[format]}`, { type: blob.type })] });
export const canShare = () => { try { return shareable(new Blob(['x'], { type: 'image/png' }), 'png'); } catch { return false; } };
async function shareBlob(blob, name) {
  try { await navigator.share({ files: [new File([blob], name, { type: blob.type })] }); }
  catch (err) { if (err.name !== 'AbortError') { console.warn(err); toast(t('Sharing did not work. Save the picture instead.'), { kind: 'warn' }); } }
}
export async function shareTool() {
  const doc = state.active;
  if (!doc) return;
  if (timing(doc).dur) { await makeMoving(doc, 'gif', { width: Math.min(480, doc.out) }); return; }
  await shareBlob(await stillBlob(doc, 'png', { time: app.viewer.time }), `${safe(stem(doc.name))}.png`);
}

// ─── Many memes from a list ───────────────────────────────────────────────────

export const parseList = text => text.split(/\r?\n/).map(l => l.split(/\s*[|\t]\s*/).map(s => s.replaceAll('\\n', '\n').trim())).filter(l => l.some(Boolean));

export async function bulkTool() {
  const doc = state.active;
  if (!doc) return;
  app.viewer.stopEdit();
  const texts = doc.objects.filter(o => o.type === 'text' && o.style !== 'emoji' && !o.hidden);
  if (!texts.length) { toast(t('Add at least one caption first.'), { kind: 'warn' }); return; }
  const hint = texts.map(o => o.ph.replace(/\n/g, ' ')).join(' | ');
  const area = el('textarea.input', { rows: 8, placeholder: `${hint}\n${hint}`, spellcheck: 'false' });
  const count = el('span.muted', t('{n} memes', { n: 0 }));
  area.addEventListener('input', () => { count.textContent = t('{n} memes', { n: parseList(area.value).length }); });
  let format = 'png';
  const ok = await dialog({ title: 'Many memes from a list', width: 560, body: el('div.stack', el('p.dlg-text', t('Write one meme per line and separate the captions with |. This meme has {n} captions. You get a ZIP with one picture per line.', { n: texts.length })), area,
    el('div.row.spread', segmented([['png', 'PNG'], ['jpg', 'JPG']], 'png', v => { format = v; }), count)),
  validate: () => { if (parseList(area.value).length) return true; toast(t('Write at least one line.'), { kind: 'warn' }); return false; },
  buttons: [{ label: 'Cancel', value: null }, { label: 'Create ZIP', value: true, primary: true }] });
  if (!ok) return;
  const list = parseList(area.value).slice(0, 500), p = progress('Creating the memes…');
  try {
    const { zip } = await fflate(), files = {};
    for (const [i, line] of list.entries()) {
      const copy = new MemeDoc(doc.name, doc.data());
      copy.assets = doc.assets;
      copy.objects.filter(o => texts.some(q => q.id === o.id)).forEach((o, k) => { o.text = line[k] || ''; });
      const blob = await stillBlob(copy, format);
      files[`${String(i + 1).padStart(3, '0')}-${safe(line.find(Boolean)).slice(0, 40)}.${format}`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
      p.set((i + 1) / list.length);
    }
    const out = await new Promise((res, rej) => zip(files, (err, z) => (err ? rej(err) : res(z))));
    p.done();
    await app.saveFile(new Blob([out], { type: 'application/zip' }), `${safe(stem(doc.name))}.zip`);
  } catch (err) { oops(err); } finally { p.done(); }
}

// ─── Part of a video ──────────────────────────────────────────────────────────

/** Ask for the part of a video to use. Resolves with { start, len, fps, width } or null. */
export async function clipDialog(file) {
  const v = await openVideo(file);
  const total = v.duration;
  let start = 0, len = Math.min(total, 3), fps = 12, width = 480, stop = false;
  v.className = 'mm-clip-video';
  const clampTo = () => { len = Math.min(len, MAX_SECONDS, total - start); };
  const sec = s => `${s.toFixed(1)} s`;
  const startRow = slider(0, Math.max(0.1, total - 0.3), 0.1, 0, x => { start = x; clampTo(); seek(v, start).catch(() => {}); }, sec);
  const lenRow = slider(0.3, Math.max(0.3, Math.min(MAX_SECONDS, total)), 0.1, len, x => { len = x; clampTo(); }, sec);
  const loop = () => { if (stop) return; if (!v.paused && (v.currentTime >= start + len || v.currentTime < start - 0.2)) v.currentTime = start; requestAnimationFrame(loop); };
  const play = el('button.btn.sm', { type: 'button', onclick: () => { if (v.paused) { v.currentTime = start; v.play().catch(() => {}); } else v.pause(); } }, el('span', { html: icon('play', 14) }), t('Play the part'));
  loop();
  try {
    const ok = await dialog({ title: 'Choose a part of the video', width: 560, body: el('div.stack', el('div.mm-clip', v), play, field('Start', startRow), field('Length', lenRow),
      el('div.row', field('Pictures per second', selectEl([[8, '8'], [12, '12'], [15, '15'], [20, '20']], 12, x => { fps = +x; })), field('Sharpness', selectEl([[360, 'Small file'], [480, 'Normal'], [720, 'High']], 480, x => { width = +x; }))),
      el('p.dlg-hint', t('Up to {n} seconds. The sound is not used.', { n: MAX_SECONDS }))),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Use this part', value: true, primary: true }] });
    return ok ? { start, len, fps, width } : null;
  } finally { stop = true; closeVideo(v); }
}
