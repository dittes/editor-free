// tools.js
// The export dialog.

import { el, dialog, selectEl, segmented, field, progress, toast, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { frameSize } from './compose.js';
import * as ops from './ops.js';

/** A progress box with a Cancel button. run(onProgress, signal) → result, or null when cancelled. */
export async function withCancel(label, run) {
  const p = progress(label);
  const ac = new AbortController();
  document.querySelector('.progress-box:last-child')?.append(el('button.btn', { onclick: () => ac.abort() }, t('Cancel')));
  try { return await run(f => p.set(f), ac.signal); }
  catch (err) { if (err.name === 'AbortError' || ac.signal.aborted) return null; throw err; }
  finally { p.done(); }
}

const FORMATS = [
  ['mp4', 'film', 'MP4 video', 'H.264. Plays everywhere.'],
  ['webm', 'video', 'WebM video', 'VP9. Small and sharp, for the web.'],
  ['mp3', 'music', 'MP3 sound', 'Only the sound, small file.'],
  ['wav', 'music', 'WAV sound', 'Only the sound, uncompressed.'],
  ['original', 'download', 'Original recordings', 'Screen, camera and voice as separate files, unedited.'],
];

export async function exportDialog(app, preset = null) {
  const doc = app.doc;
  if (doc?.phase !== 'ready') return;
  app.viewer.player.pause();
  const can = await ops.videoFormats(doc).catch(() => ({ mp4: false, webm: false }));
  const sound = ops.hasSound(doc);
  const enabled = { mp4: can.mp4, webm: can.webm, mp3: sound, wav: sound, original: true };
  let format = preset && enabled[preset] ? preset : !doc.hasPicture && sound ? 'mp3' : ['mp4', 'webm', 'original'].find(f => enabled[f]);
  const maxFps = Math.max(30, ...Object.values(doc.tracks).map(tr => tr.fps || 0));
  const opts = { short: '', fps: maxFps, quality: 'standard' };
  const name = el('input.input', { value: ops.safeName(doc.name), spellcheck: false, 'aria-label': t('File name') });
  const settings = el('div.stack');
  const size = el('p.dlg-text.export-size', { 'aria-live': 'polite' });
  const update = () => {
    const video = format === 'mp4' || format === 'webm';
    settings.hidden = !video;
    const short = opts.short ? +opts.short : null;
    if (video) {
      const s = frameSize(doc.look, doc.tracks, short);
      const same = ops.untouched(doc, format, short);
      const bytes = same ? same.size : (ops.videoBitrate(s.width, s.height, opts.fps, opts.quality) + (sound ? 160000 : 0)) / 8 * doc.length;
      size.textContent = same ? t('{w} × {h} · {size} · saved without re-encoding', { w: s.width, h: s.height, size: formatBytes(bytes) })
        : t('{w} × {h} · about {size} at most', { w: s.width, h: s.height, size: formatBytes(bytes) });
    } else size.textContent = format === 'mp3' ? t('About {size}', { size: formatBytes(24000 * doc.length) }) : format === 'wav' ? t('About {size}', { size: formatBytes(192000 * doc.length) }) : t('{n} files', { n: Object.keys(doc.tracks).length });
  };
  const m = Math.min(...Object.values(frameSize(doc.look, doc.tracks)));
  settings.append(
    el('div.row',
      field('Resolution', selectEl([['', 'Original'], ...[1080, 720, 480].filter(r => r < m).map(r => [r, `${r}p`])], '', v => { opts.short = v; update(); })),
      maxFps > 30 ? field('Frames per second', selectEl([[60, '60'], [30, '30']], opts.fps, v => { opts.fps = +v; update(); })) : null),
    el('div.field', el('span.field-label', t('Quality')), segmented([['small', 'Small file'], ['standard', 'Standard'], ['high', 'High']], opts.quality, v => { opts.quality = v; update(); })));
  const list = el('div.choice-list', ...FORMATS.map(([id, ic, label, desc]) => {
    const radio = el('input', { type: 'radio', name: 'fmt', value: id, checked: id === format, disabled: !enabled[id] });
    radio.addEventListener('change', () => { format = id; update(); });
    const off = !enabled[id] ? (id === 'mp3' || id === 'wav' ? 'This recording has no sound.' : 'This browser cannot write this format. Video Studio can convert the recording.') : null;
    return el('label.choice', { dataset: { fmt: id }, class: `choice${off ? ' off' : ''}` }, radio, el('span.choice-ic', { html: icon(ic, 20) }), el('div', el('strong', t(label)), el('span', t(off || desc))));
  }));
  update();
  const go = await dialog({
    title: 'Export', width: 520, className: 'export-dlg',
    body: el('div.stack', list, settings, field('File name', name), size),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }],
  });
  if (!go) return;
  await runExport(app, format, { ...opts, short: opts.short ? +opts.short : null, name: ops.safeName(name.value || doc.name) });
}

/** The finished recording without asking, to hand it to another editor. Null when stopped. */
export async function quickFile(app, format) {
  const doc = app.doc;
  const blob = await withCancel('Exporting…', (onProgress, signal) => (format === 'mp3' ? ops.renderSound(doc, { format, onProgress, signal }) : ops.renderVideo(doc, { format, onProgress, signal })));
  return blob && { blob, name: `${ops.safeName(doc.name)}.${format}` };
}

export async function runExport(app, format, { short = null, fps = 30, quality = 'standard', name = ops.safeName(app.doc.name) } = {}) {
  const doc = app.doc;
  try {
    if (format === 'original') {
      for (const f of ops.originals(doc, app.trackLabels())) if ((await app.saveBlob(f.blob, f.name)) === false) return;
      toast(t('Saved'), { kind: 'success' });
      return;
    }
    const blob = await withCancel('Exporting…', (onProgress, signal) => (format === 'mp3' || format === 'wav'
      ? ops.renderSound(doc, { format, onProgress, signal })
      : ops.renderVideo(doc, { format, short, fps, quality, onProgress, signal })));
    if (!blob) return;
    if ((await app.saveBlob(blob, `${name}.${format}`)) === false) return;
    toast(t('Saved {name} ({size})', { name: `${name}.${format}`, size: formatBytes(blob.size) }), { kind: 'success', timeout: 5000 });
  } catch (err) {
    console.error(err);
    toast(t('The export failed: {msg}', { msg: err.message }), { kind: 'error', timeout: 9000 });
  }
}
