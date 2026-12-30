// tools.js
// Dialogs for whole-project tasks: export (also used by Compress and Convert),
// trim & cut, merge, crop & resize, audio, speed and subtitles. They gather
// options, show honest estimates, and hand the work to the pure functions in ops.js.

import { state, select, emit } from './store.js';
import { el, dialog, field, selectEl, segmented, checkboxEl, slider, toast, formatBytes, pickFiles } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { VideoDoc, clipEnd, clipDur, timecode, parseTime, ASPECTS } from './doc.js';
import { drawFrame } from './render.js';
import * as ops from './ops.js';

let app = null;
export function initTools(a) { app = a; }

const MB = 1024 * 1024;
const fmtMB = bytes => (bytes < 10 * MB ? `${(bytes / MB).toFixed(1)} MB` : `${Math.round(bytes / MB)} MB`);

/** A copy of a project that shares its sources (for previews and one-off renders). */
export function cloneDoc(doc) {
  const d = new VideoDoc(doc.name);
  d.sources = doc.sources;
  d.restore(doc.snapshot());
  return d;
}

// ─── Progress with cancel ─────────────────────────────────────────────────────

export async function withCancel(label, fn) {
  const ctrl = new AbortController();
  const bar = el('div.progress-bar', el('div.progress-fill'));
  const pct = el('span.progress-pct', '');
  const text = el('div.progress-label', t(label));
  const cancel = el('button.btn', { onclick: () => ctrl.abort() }, t('Cancel'));
  const started = performance.now();
  const eta = el('div.progress-eta');
  const node = el('div.backdrop.show.progress-backdrop', el('div.progress-box', el('div.spinner'), text, bar, el('div.row.spread', eta, pct), cancel));
  document.body.append(node);
  const set = f => {
    f = Math.max(0, Math.min(1, f));
    bar.firstChild.style.width = `${Math.round(f * 100)}%`;
    bar.classList.toggle('determinate', f > 0);
    pct.textContent = `${Math.round(f * 100)} %`;
    const el_ = (performance.now() - started) / 1000;
    if (f > 0.03 && el_ > 2) eta.textContent = t('About {s} left', { s: timecode((el_ / f) * (1 - f), 0) });
  };
  try { return await fn(set, ctrl.signal); }
  catch (err) {
    if (err?.name === 'AbortError' || ctrl.signal.aborted) { toast(t('Cancelled'), { kind: 'warn' }); return null; }
    throw err;
  } finally { node.remove(); }
}

// ─── Export ───────────────────────────────────────────────────────────────────

const QUALITIES = [
  ['high', 'High quality', 'Best for archiving and editing later', 1],
  ['standard', 'Standard', 'Good quality, smaller file (recommended)', 0.6],
  ['small', 'Small file', 'For e-mail, chat and quick sharing', 0.32],
];

/**
 * The export dialog. mode: 'export' | 'compress' | 'convert'. preset: an export preset from the sidebar.
 */
export async function exportDialog(mode = 'export', preset = null) {
  const doc = app.doc;
  if (!doc) return;
  if (!doc.clips.length) { toast(t('The timeline is empty. Add some media first.'), { kind: 'warn' }); return; }
  const s = doc.settings;
  const sel = state.selection && doc.clip(state.selection);
  const opts = {
    format: preset?.format || (mode === 'convert' ? 'mp4' : 'mp4'),
    short: preset?.short ?? Math.min(s.width, s.height),
    fps: s.fps,
    quality: mode === 'compress' ? 'standard' : 'high',
    target: preset?.target ? preset.target * MB : null,
    audio: true,
    range: 'all',
    engine: 'auto',
    gifWidth: preset?.gifWidth || 480,
    gifFps: preset?.gifFps || 12,
    fast: false,
  };
  if (mode === 'compress' && !opts.target) opts.short = Math.min(opts.short, 1080);
  const plain = doc.plainSingleSource();
  const range = () => opts.range === 'sel' && sel ? [sel.timelineStart, clipEnd(sel)] : [0, doc.duration];
  const duration = () => { const [a, b] = range(); return Math.max(0.1, b - a); };
  const size = () => ops.outputSize(doc, opts.short);
  // Never spend more bits than needed: a size target is capped at "High quality" for the
  // output size, and compressing a single video never aims above 85% of its own bitrate.
  const srcBps = (() => {
    if (mode !== 'compress' || !plain?.src?.file?.size || !plain.src.duration) return Infinity;
    return Math.max(150e3, plain.src.file.size * 8 / plain.src.duration * 0.85 - (opts.audio ? ops.AUDIO_BITRATE : 0));
  })();
  const capBps = (b, w, h) => Math.min(b, srcBps, ops.videoBitrate(w, h, opts.fps, 1, opts.format));
  const vbps = () => {
    const { width, height } = size();
    if (opts.target) return capBps(ops.bitrateForSize(opts.target, duration(), opts.audio ? ops.AUDIO_BITRATE : 0), width, height);
    return capBps(ops.videoBitrate(width, height, opts.fps, QUALITIES.find(q => q[0] === opts.quality)[3], opts.format), width, height);
  };

  const body = el('div.stack.export-dlg');
  const render = () => {
    const isVideo = opts.format === 'mp4' || opts.format === 'webm';
    const isGif = opts.format === 'gif';
    const shorts = [2160, 1440, 1080, 720, 480, 360];
    const resOptions = shorts.map(v => { const o = ops.outputSize(doc, v); return [v, `${v}p · ${o.width}×${o.height}`]; });
    const fmtSeg = segmented([['mp4', 'MP4'], ['webm', 'WebM'], ['gif', 'GIF'], ['mp3', 'MP3'], ['wav', 'WAV']], opts.format, v => { opts.format = v; render(); });
    const nodes = [field('Format', fmtSeg, {
      mp4: 'H.264 video with AAC sound. Plays everywhere.',
      webm: 'VP9 video with Opus sound. Open format for the web.',
      gif: 'Animated image without sound. Best for short loops.',
      mp3: 'Only the sound, compressed.',
      wav: 'Only the sound, uncompressed.',
    }[opts.format])];
    if (isVideo) {
      nodes.push(el('div.row', field('Resolution', selectEl(resOptions, opts.short, v => { opts.short = +v; render(); })),
        field('Frame rate', selectEl([[24, '24 fps'], [25, '25 fps'], [30, '30 fps'], [50, '50 fps'], [60, '60 fps']].concat([24, 25, 30, 50, 60].includes(s.fps) ? [] : [[s.fps, `${s.fps} fps`]]), opts.fps, v => { opts.fps = +v; render(); }))));
      // Quality / size cards with estimates
      const { width, height } = size();
      const cards = QUALITIES.map(([id, title, desc, q]) => {
        const b = ops.estimateBytes(duration(), capBps(ops.videoBitrate(width, height, opts.fps, q, opts.format), width, height), opts.audio ? ops.AUDIO_BITRATE : 0);
        return choice('quality', id, title, desc, !opts.target && opts.quality === id, () => { opts.quality = id; opts.target = null; render(); }, fmtMB(b));
      });
      const targets = [8, 25, 50].map(mb => {
        const ok = ops.bitrateForSize(mb * MB, duration(), opts.audio ? ops.AUDIO_BITRATE : 0) > 150e3;
        const est = ops.estimateBytes(duration(), capBps(ops.bitrateForSize(mb * MB, duration(), opts.audio ? ops.AUDIO_BITRATE : 0), width, height), opts.audio ? ops.AUDIO_BITRATE : 0);
        return choice('quality', `t${mb}`, t('Fit into {n} MB', { n: mb }), ok ? t('Bitrate is chosen to land just under the limit') : t('Too short a limit for this length'), opts.target === mb * MB, () => { opts.target = mb * MB; render(); }, est < mb * MB * 0.9 ? fmtMB(est) : `≤ ${mb} MB`, !ok);
      });
      nodes.push(field(mode === 'compress' ? 'Compression' : 'Quality', el('div.choice-list', ...cards, ...targets)));
      if (mode === 'compress') {
        // The same video at other sizes, so the effect of resolution is clear
        const srcShort = Math.min(s.width, s.height);
        let resList = [1080, 720, 480, 360].filter(v => v <= srcShort).slice(0, 3);
        if (!resList.length) resList = [srcShort];
        nodes.push(el('div.res-est', ...resList.map(v => {
          const o = ops.outputSize(doc, v);
          const b = ops.estimateBytes(duration(), opts.target ? capBps(ops.bitrateForSize(opts.target, duration(), opts.audio ? ops.AUDIO_BITRATE : 0), o.width, o.height) : capBps(ops.videoBitrate(o.width, o.height, opts.fps, QUALITIES.find(q => q[0] === opts.quality)[3], opts.format), o.width, o.height), opts.audio ? ops.AUDIO_BITRATE : 0);
          return el(`button.res-card${opts.short === v ? '.on' : ''}`, { onclick: () => { opts.short = v; render(); } }, el('strong', `${v}p`), el('span', `${o.width}×${o.height}`), el('em', `≈ ${fmtMB(b)}`));
        })));
      }
      nodes.push(checkboxEl('Include sound', opts.audio, v => { opts.audio = v; render(); }));
    }
    if (isGif) {
      nodes.push(el('div.row',
        field('Width', selectEl([[320, '320 px'], [480, '480 px'], [640, '640 px'], [800, '800 px'], [1080, '1080 px']], opts.gifWidth, v => { opts.gifWidth = +v; render(); })),
        field('Frames per second', slider(5, 30, 1, opts.gifFps, v => { opts.gifFps = v; }, v => `${v} fps`))));
      if (duration() > 30) nodes.push(el('p.dlg-hint.warn', t('GIFs longer than 30 seconds get very large. Consider MP4, or export only the selected clip.')));
    }
    if (sel) nodes.push(field('Range', segmented([['all', 'Whole video'], ['sel', 'Selected clip only']], opts.range, v => { opts.range = v; render(); })));
    // Summary
    const [a, b] = range();
    const est = isVideo ? fmtMB(ops.estimateBytes(duration(), vbps(), opts.audio ? ops.AUDIO_BITRATE : 0)) : opts.format === 'mp3' ? fmtMB(duration() * 192000 / 8) : opts.format === 'wav' ? fmtMB(duration() * 44100 * 4) : '';
    nodes.push(el('div.export-sum',
      el('span', { html: icon('film', 16) }),
      el('span', `${timecode(a, s.fps)} – ${timecode(b, s.fps)} · ${timecode(duration(), 0)}`),
      el('div.grow'),
      est ? el('strong', `≈ ${est}`) : null));
    if (isVideo) {
      const adv = el('details.adv', el('summary', t('Advanced')),
        el('div.stack',
          field('Encoder', segmented([['auto', 'Automatic'], ['ffmpeg', 'Compatibility (ffmpeg.wasm)']], opts.engine, v => { opts.engine = v; }), 'Automatic uses the hardware video encoder of this device. Compatibility mode is slower but works in every browser.'),
          plain && opts.format === 'mp4' ? checkboxEl('Fast: copy without re-encoding (cuts at key frames)', opts.fast, v => { opts.fast = v; }) : null));
      if (opts.advOpen) adv.open = true;
      adv.addEventListener('toggle', () => { opts.advOpen = adv.open; });
      nodes.push(adv);
    }
    body.replaceChildren(...nodes);
  };
  render();
  const title = { export: 'Export video', compress: 'Compress video', convert: 'Convert format' }[mode];
  const ok = await dialog({ title, body, width: 560, buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] });
  if (!ok) return;
  const [start, end] = range();
  return runExport(doc, { ...opts, start, end, ...size(), bitrate: vbps() });
}

function choice(name, value, title, desc, checked, onPick, side, disabled) {
  const input = el('input', { type: 'radio', name, value, checked, disabled });
  input.addEventListener('change', onPick);
  const n = el('label.choice', input, el('div', el('strong', t(title)), el('span', t(desc))), side ? el('div.choice-size', el('b', side)) : null);
  if (disabled) n.classList.add('disabled');
  return n;
}

/** The video or its sound without asking, to hand it to another editor. Null when stopped. */
export async function quickFile(doc, format) {
  const size = ops.outputSize(doc), { fps } = doc.settings;
  const blob = await renderBlob(doc, { format, start: 0, end: doc.duration, ...size, fps, bitrate: ops.videoBitrate(size.width, size.height, fps), audio: true });
  return blob && { blob, name: `${(doc.name || 'video').replace(/\.[^.]+$/, '')}.${format}` };
}

/** Renders with a progress window; null when it was stopped. */
async function renderBlob(doc, o) {
  const fmt = o.format;
  return withCancel(fmt === 'gif' ? 'Creating GIF…' : fmt === 'mp3' || fmt === 'wav' ? 'Exporting audio…' : 'Exporting video…', async (p, signal) => {
      if (fmt === 'mp3' || fmt === 'wav') return ops.renderAudio(doc, { format: fmt, start: o.start, end: o.end }, p, signal);
      if (fmt === 'gif') return ops.renderGif(doc, { width: o.gifWidth, fps: o.gifFps, start: o.start, end: o.end }, p, signal);
      if (o.fast) {
        const pl = doc.plainSingleSource();
        if (pl) return (await ops.trimFast(pl.src.file, pl.clip.inSec + o.start, pl.clip.inSec + o.end, p, signal)).blob;
      }
      const opts = { format: fmt, width: o.width, height: o.height, fps: o.fps, bitrate: o.bitrate, audio: o.audio, start: o.start, end: o.end };
      if (o.engine !== 'ffmpeg') {
        try { return await ops.renderVideo(doc, opts, p, signal); }
        catch (err) {
          if (err?.code !== 'no-webcodecs') throw err;
          toast(t('This browser has no hardware encoder for this format. Using the compatibility encoder.'), { kind: 'warn', timeout: 5000 });
        }
      }
      return ops.renderFfmpeg(doc, opts, p, signal);
    });
}

export async function runExport(doc, o) {
  const base = (doc.name || 'video').replace(/\.[^.]+$/, '');
  const fmt = o.format;
  let blob = null;
  try { blob = await renderBlob(doc, o); } catch (err) {
    console.error(err);
    toast(t('Export failed: {msg}', { msg: err?.message || String(err) }), { kind: 'error', timeout: 9000 });
    return null;
  }
  if (!blob) return null;
  const ext = fmt;
  await app.saveBlob(blob, `${base}.${ext}`);
  toast(t('Exported {name} ({size})', { name: `${base}.${ext}`, size: formatBytes(blob.size) }), { kind: 'success', timeout: 4000 });
  window.__lastExport = blob;
  return blob;
}

// ─── Trim & cut ───────────────────────────────────────────────────────────────

export async function trimDialog() {
  const doc = app.doc;
  if (!doc) return;
  const sel = state.selection && doc.clip(state.selection);
  const c = sel && (sel.kind === 'video' || sel.kind === 'audio') ? sel : doc.clips.find(x => x.kind === 'video') || doc.clips.find(x => x.kind === 'audio');
  if (!c) { toast(t('Add a video first.'), { kind: 'warn' }); return; }
  const src = doc.source(c.sourceId);
  const fps = src.fps || doc.settings.fps;
  let a = c.inSec, b = c.outSec, mode = 'keep', how = 'exact';
  const video = el(src.kind === 'audio' ? 'audio' : 'video', { src: src.url, preload: 'auto', muted: false, playsInline: true, className: 'trim-video', controls: false });
  const strip = el('div.trim-strip', ...(src.thumbs || []).map(th => el('img', { src: th.url, alt: '' })));
  const selBox = el('div.trim-sel');
  const hA = el('div.trim-h.a'), hB = el('div.trim-h.b');
  const ph = el('div.trim-ph');
  const track = el('div.trim-track', strip, selBox, hA, hB, ph);
  const inA = el('input.input.tc', { 'aria-label': t('Start') }), inB = el('input.input.tc', { 'aria-label': t('End') });
  const lenOut = el('strong');
  const update = () => {
    const D = src.duration;
    selBox.style.left = `${a / D * 100}%`; selBox.style.width = `${(b - a) / D * 100}%`;
    hA.style.left = `${a / D * 100}%`; hB.style.left = `${b / D * 100}%`;
    track.classList.toggle('cut', mode === 'cut');
    inA.value = timecode(a, fps, { frames: true }); inB.value = timecode(b, fps, { frames: true });
    lenOut.textContent = timecode(mode === 'keep' ? b - a : D - (b - a), 0);
  };
  const seekTo = v => { video.currentTime = v; ph.style.left = `${v / src.duration * 100}%`; };
  video.addEventListener('timeupdate', () => { ph.style.left = `${video.currentTime / src.duration * 100}%`; if (!video.paused && mode === 'keep' && video.currentTime >= b) video.pause(); });
  const dragH = (which, e) => {
    e.preventDefault();
    const r = track.getBoundingClientRect();
    const mv = ev => {
      const v = Math.max(0, Math.min(src.duration, (ev.clientX - r.left) / r.width * src.duration));
      if (which === 'a') a = Math.min(v, b - 0.1); else b = Math.max(v, a + 0.1);
      seekTo(which === 'a' ? a : b);
      update();
    };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
    mv(e);
  };
  hA.addEventListener('pointerdown', e => dragH('a', e));
  hB.addEventListener('pointerdown', e => dragH('b', e));
  track.addEventListener('pointerdown', e => {
    if (e.target.closest('.trim-h')) return;
    const r = track.getBoundingClientRect();
    seekTo(Math.max(0, Math.min(src.duration, (e.clientX - r.left) / r.width * src.duration)));
  });
  const commitInputs = () => {
    const va = parseTime(inA.value, fps, { frames: true }), vb = parseTime(inB.value, fps, { frames: true });
    if (va >= 0 && vb > va && vb <= src.duration + 0.01) { a = va; b = Math.min(src.duration, vb); }
    update();
  };
  inA.addEventListener('change', commitInputs); inB.addEventListener('change', commitInputs);
  const playBtn = el('button.btn.sm', { onclick: () => { if (video.paused) { if (video.currentTime < a || video.currentTime >= b) video.currentTime = a; video.play(); } else video.pause(); } }, el('span', { html: icon('play', 14) }), t('Play selection'));
  const body = el('div.stack.trim-dlg',
    src.kind === 'video' ? el('div.trim-view', video) : el('div', video),
    track,
    el('div.row.wrap',
      field('Start', el('div.row', inA, el('button.icon-btn.sm', { 'data-tip': 'Set to current frame', html: icon('marker', 14), onclick: () => { a = Math.min(video.currentTime, b - 0.1); update(); } }))),
      field('End', el('div.row', inB, el('button.icon-btn.sm', { 'data-tip': 'Set to current frame', html: icon('marker', 14), onclick: () => { b = Math.max(video.currentTime, a + 0.1); update(); } }))),
      el('div.grow'), playBtn),
    field('What to do with the selection', segmented([['keep', 'Keep it (trim)'], ['cut', 'Cut it out']], mode, v => { mode = v; update(); })),
    el('div.row.spread', el('span.muted', t('Resulting length')), lenOut),
    field('Saving a copy', el('div.choice-list',
      choice('how', 'exact', 'Exact', 'Frame-accurate. The video is re-encoded.', true, () => { how = 'exact'; }),
      choice('how', 'fast', 'Fast, no quality loss', 'Copies the video without re-encoding. Cuts land on the nearest key frame, which can be up to a few seconds early.', false, () => { how = 'fast'; }, null, mode === 'cut'))),
  );
  update();
  const res = await dialog({ title: 'Trim & cut video', body, width: 640, buttons: [{ label: 'Cancel', value: null }, { spacer: true }, { label: 'Apply to timeline', value: 'apply' }, { label: 'Save trimmed copy', value: 'save', primary: true }] });
  video.pause(); video.removeAttribute('src'); video.load();
  if (!res) return;
  const applyTo = (d, clip) => {
    if (mode === 'keep') {
      clip.inSec = a; clip.outSec = b;
    } else {
      // Cut out [a, b]: split into two clips and close the gap
      const right = structuredClone(clip);
      right.id = Math.random().toString(36).slice(2, 10);
      const leftOut = a, rightIn = b;
      const origOut = clip.outSec;
      clip.outSec = Math.max(clip.inSec + 0.04, leftOut);
      right.inSec = rightIn; right.outSec = origOut;
      right.timelineStart = clipEnd(clip);
      right.fadeIn = 0; clip.fadeOut = 0;
      if (right.outSec - right.inSec > 0.04) d.clips.splice(d.clips.indexOf(clip) + 1, 0, right);
      if (clip.outSec <= clip.inSec + 0.05 && a <= clip.inSec + 0.01) d.clips.splice(d.clips.indexOf(clip), 1);
    }
    d.closeGaps(clip.trackId);
  };
  if (res === 'apply') {
    doc.change(mode === 'keep' ? 'Trim clip' : 'Cut out part', () => applyTo(doc, c));
    select(null);
    app.viewer.timeline.fit();
    return;
  }
  const base = src.name.replace(/\.[^.]+$/, '');
  if (how === 'fast' && mode === 'keep' && src.kind === 'video') {
    try {
      const out = await withCancel('Trimming…', (p, signal) => ops.trimFast(src.file, a, b, p, signal));
      if (out) { await app.saveBlob(out.blob, `${base}-trimmed.${out.ext}`); toast(t('Saved {name} ({size})', { name: `${base}-trimmed.${out.ext}`, size: formatBytes(out.blob.size) }), { kind: 'success' }); window.__lastExport = out.blob; }
    } catch (err) { console.error(err); toast(t('Export failed: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); }
    return;
  }
  // Exact: render just this clip, trimmed, through the normal export
  const tmp = cloneDoc(doc);
  tmp.name = `${base}-trimmed`;
  const tc = tmp.clip(c.id);
  tmp.clips = tmp.clips.filter(x => x.id === c.id);
  tc.timelineStart = 0;
  applyTo(tmp, tc);
  const fmt = src.kind === 'audio' ? 'mp3' : 'mp4';
  const short = Math.min(tmp.settings.width, tmp.settings.height);
  const sz = ops.outputSize(tmp, short);
  return runExport(tmp, { format: fmt, ...sz, fps: tmp.settings.fps, bitrate: ops.videoBitrate(sz.width, sz.height, tmp.settings.fps, 1), audio: true, start: 0, end: tmp.duration, engine: 'auto' });
}

// ─── Merge ────────────────────────────────────────────────────────────────────

export async function mergeDialog(initial) {
  let files = initial?.length ? [...initial] : await pickFiles({ accept: 'video/*,audio/*,image/*,.mkv,.mov', multiple: true });
  if (!files.length) return;
  let fit = 'contain';
  const list = el('div.merge-list');
  const renderList = () => {
    list.replaceChildren(...files.map((f, i) => el('div.merge-item',
      el('span.merge-n', String(i + 1)), el('span', { html: icon(/^audio/.test(f.type) ? 'music' : /^image/.test(f.type) ? 'image' : 'video', 16) }),
      el('span.merge-name', f.name), el('span.muted', formatBytes(f.size)),
      el('button.icon-btn.xs', { 'data-tip': 'Move up', disabled: i === 0, html: icon('chevronUp', 14), onclick: () => { [files[i - 1], files[i]] = [files[i], files[i - 1]]; renderList(); } }),
      el('button.icon-btn.xs', { 'data-tip': 'Move down', disabled: i === files.length - 1, html: icon('chevronDown', 14), onclick: () => { [files[i + 1], files[i]] = [files[i], files[i + 1]]; renderList(); } }),
      el('button.icon-btn.xs', { 'data-tip': 'Remove', html: icon('close', 14), onclick: () => { files.splice(i, 1); renderList(); } }))));
  };
  renderList();
  const body = el('div.stack',
    el('p.dlg-text', t('The files are joined one after another, in this order.')),
    list,
    el('button.btn.sm', { onclick: async () => { files.push(...await pickFiles({ accept: 'video/*,audio/*,image/*', multiple: true })); renderList(); } }, el('span', { html: icon('plus', 14) }), t('Add files…')),
    field('Videos with a different shape', segmented([['contain', 'Fit with bars'], ['cover', 'Fill and crop'], ['blur', 'Blurred background']], fit, v => { fit = v; })));
  const res = await dialog({ title: 'Merge videos', body, width: 540, buttons: [{ label: 'Cancel', value: null }, { spacer: true }, { label: 'Edit on timeline', value: 'edit' }, { label: 'Merge and export', value: 'export', primary: true }] });
  if (!res || !files.length) return;
  const doc = await app.newProjectFromFiles(files, { sequential: true, fit });
  if (doc && res === 'export') return exportDialog('export');
}

// ─── Crop & resize (project format) ───────────────────────────────────────────

export async function resizeDialog() {
  const doc = app.doc;
  if (!doc) return;
  const first = doc.clips.find(c => c.kind === 'video' || c.kind === 'image');
  const src = first && doc.source(first.sourceId);
  const original = src ? `${src.width}:${src.height}` : null;
  let aspect = doc.settings.aspect, mode = first?.blurBg ? 'blur' : first?.fit === 'cover' ? 'cover' : 'contain';
  const canvas = el('canvas.rs-canvas');
  const preview = el('div.rs-preview', canvas);
  const draw = () => {
    const tmp = cloneDoc(doc);
    apply(tmp);
    const W = tmp.settings.width, H = tmp.settings.height;
    const box = 300;
    const sc = Math.min(box / W, box / H);
    canvas.width = Math.round(W * sc); canvas.height = Math.round(H * sc);
    drawFrame(canvas.getContext('2d'), tmp, app.viewer.player.time, canvas.width, canvas.height, app.viewer.player.frameFor);
  };
  const apply = d => {
    if (aspect === 'original' && src) {
      const short = Math.min(d.settings.width, d.settings.height);
      const s = short / Math.min(src.width, src.height);
      d.setAspect('custom', [Math.round(src.width * s / 2) * 2, Math.round(src.height * s / 2) * 2]);
    } else d.setAspect(aspect, scaledSize(d, aspect));
    for (const c of d.clips) if (c.kind === 'video' || c.kind === 'image') { c.blurBg = mode === 'blur'; d.fitClip(c, mode === 'cover' ? 'cover' : 'contain'); }
  };
  const cards = el('div.aspect-cards');
  const renderCards = () => {
    const items = [['16:9', 'Landscape', 'YouTube, TV'], ['9:16', 'Vertical', 'Reels, Shorts, TikTok'], ['1:1', 'Square', 'Instagram, Facebook'], ['4:5', 'Portrait', 'Instagram feed'], ['4:3', 'Classic', 'Presentations'], ['21:9', 'Cinema', 'Widescreen']];
    if (original) items.unshift(['original', 'Original', original.replace(':', ' × ')]);
    cards.replaceChildren(...items.map(([k, l, d]) => {
      const [w, h] = k === 'original' ? [src.width, src.height] : ASPECTS[k];
      const r = w / h;
      return el(`button.aspect-card${aspect === k ? '.on' : ''}`, { onclick: () => { aspect = k; renderCards(); draw(); }, dataset: { aspect: k } },
        el('span.ac-shape', el('i', { style: { width: `${r >= 1 ? 30 : 30 * r}px`, height: `${r >= 1 ? 30 / r : 30}px` } })),
        el('strong', k === 'original' ? t(l) : k), el('span', t(k === 'original' ? 'Same as the video' : l)), el('span.muted', k === 'original' ? d : t(d)));
    }));
  };
  renderCards();
  const body = el('div.rs-dlg',
    el('div.stack', cards,
      field('Fill the frame', segmented([['contain', 'Fit with bars'], ['cover', 'Fill and crop'], ['blur', 'Blurred background']], mode, v => { mode = v; draw(); })),
      el('p.dlg-hint', t('Fine-tune any clip afterwards: select it and drag it on the video, or use Crop in the properties.'))),
    preview);
  const ok = await dialog({ title: 'Crop & resize', body, width: 760, onOpen: () => draw(), buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] });
  if (!ok) return;
  doc.change('Change format', () => apply(doc));
  app.viewer.refresh();
}

function scaledSize(doc, aspect) {
  const [w, h] = ASPECTS[aspect];
  const short = Math.min(doc.settings.width, doc.settings.height);
  const s = short / Math.min(w, h);
  return [Math.round(w * s / 2) * 2, Math.round(h * s / 2) * 2];
}
export { scaledSize };

// ─── Audio: extract, mute, replace ────────────────────────────────────────────

export async function audioDialog() {
  const doc = app.doc;
  if (!doc) return;
  let what = 'extract', fmt = 'mp3', keep = false;
  const body = el('div.stack');
  const render = () => body.replaceChildren(
    el('div.choice-list',
      choice('aud', 'extract', 'Extract the sound', 'Save the soundtrack as an MP3 or WAV file.', what === 'extract', () => { what = 'extract'; render(); }),
      choice('aud', 'mute', 'Mute the video', 'Remove the sound from every clip (you can undo this).', what === 'mute', () => { what = 'mute'; render(); }),
      choice('aud', 'replace', 'Replace the sound', 'Pick a music or voice file to use instead of the original sound.', what === 'replace', () => { what = 'replace'; render(); })),
    what === 'extract' ? field('Format', segmented([['mp3', 'MP3'], ['wav', 'WAV']], fmt, v => { fmt = v; })) : null,
    what === 'replace' ? checkboxEl('Keep the original sound quietly in the background', keep, v => { keep = v; }) : null);
  render();
  const ok = await dialog({ title: 'Extract, mute or replace audio', body, width: 500, buttons: [{ label: 'Cancel', value: null }, { label: 'Continue', value: true, primary: true }] });
  if (!ok) return;
  if (what === 'extract') return runExport(doc, { format: fmt, start: 0, end: doc.duration });
  if (what === 'mute') { doc.change('Mute video', () => { for (const c of doc.clips) if (c.kind === 'video') c.muted = true; }); toast(t('All video clips are muted.'), { kind: 'success' }); return; }
  const [file] = await pickFiles({ accept: 'audio/*,video/*' });
  if (!file) return;
  const src = await app.importSource(file);
  if (!src) return;
  doc.change('Replace audio', () => {
    for (const c of doc.clips) if (c.kind === 'video') { if (keep) c.volume = 0.2; else c.muted = true; }
    const tr = doc.trackFor('audio');
    for (const c of doc.clipsOn(tr.id)) doc.removeClip(c);
    const end = doc.duration || src.duration;
    const clip = doc.makeClip(src, { trackId: tr.id, start: 0, outSec: Math.min(src.duration, end) });
    if (clip.kind === 'video') { clip.kind = 'audio'; delete clip.transform; delete clip.crop; delete clip.color; }
    clip.fadeOut = Math.min(2, clipDur(clip) / 4);
    doc.clips.push(clip);
  });
  toast(t('The sound was replaced. Adjust its volume in the properties.'), { kind: 'success' });
}

// ─── Speed ────────────────────────────────────────────────────────────────────

export async function speedDialog() {
  const doc = app.doc;
  if (!doc) return;
  const sel = state.selection && doc.clip(state.selection);
  const target = sel && (sel.kind === 'video' || sel.kind === 'audio') ? sel : null;
  let speed = target?.speed || 1, scope = target ? 'clip' : 'all', mute = false;
  const presets = [[0.25, 'Super slow motion'], [0.5, 'Slow motion'], [0.75, 'Slightly slower'], [1, 'Normal'], [1.5, 'Faster'], [2, 'Double speed'], [4, 'Time-lapse']];
  const body = el('div.stack');
  const lenOut = el('strong');
  const media = () => doc.clips.filter(c => c.kind === 'video' || c.kind === 'audio');
  const newLen = () => {
    const list = scope === 'clip' ? [target] : media();
    return doc.duration + list.reduce((acc, c) => acc + ((c.outSec - c.inSec) / speed - clipDur(c)), 0);
  };
  const render = () => {
    lenOut.textContent = `${timecode(doc.duration, 0)} → ${timecode(Math.max(0, newLen()), 0)}`;
    body.replaceChildren(
      el('div.speed-cards', ...presets.map(([v, l]) => el(`button.speed-card${Math.abs(speed - v) < 1e-3 ? '.on' : ''}`, { onclick: () => { speed = v; render(); } }, el('strong', `${v}×`), el('span', t(l))))),
      field('Custom speed', slider(-2, 2, 0.01, Math.log2(speed), (v, final) => { speed = Math.round(Math.pow(2, v) * 100) / 100; if (final) render(); else lenOut.textContent = `${timecode(doc.duration, 0)} → ${timecode(Math.max(0, newLen()), 0)}`; }, v => `${Math.round(Math.pow(2, v) * 100) / 100}×`)),
      target ? field('Apply to', segmented([['clip', 'Selected clip'], ['all', 'Whole video']], scope, v => { scope = v; render(); })) : null,
      checkboxEl('Mute the sound', mute, v => { mute = v; }),
      el('div.row.spread', el('span.muted', t('Length')), lenOut));
  };
  render();
  const ok = await dialog({ title: 'Change speed', body, width: 520, buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] });
  if (!ok) return;
  doc.change('Change speed', () => {
    const list = scope === 'clip' ? [target] : media();
    // Work from right to left so ripple shifts do not move clips twice
    for (const c of [...list].sort((a, b) => b.timelineStart - a.timelineStart)) { doc.setSpeed(c, speed, true); if (mute) c.muted = true; }
  });
  app.viewer.timeline.fit();
}

// ─── Subtitles ────────────────────────────────────────────────────────────────

export async function subtitlesDialog() {
  const doc = app.doc;
  if (!doc) return;
  app.showSidebar('subs');
  if (doc.subtitleTrack() && doc.clipsOn(doc.subtitleTrack().id).length) return;
  const res = await dialog({
    title: 'Add subtitles', width: 580,
    body: el('div.stack', el('p.dlg-text', t('Let them be written from the speech in the video, import an SRT or WebVTT file, or type them yourself. Subtitles are burned into the exported video and can also be saved as a separate file.'))),
    buttons: [{ label: 'Cancel', value: null }, { spacer: true }, { label: 'Type them myself', value: 'type' }, { label: 'Import SRT or VTT…', value: 'import' }, { label: 'Create automatically…', value: 'auto', primary: true }],
  });
  if (res === 'auto') return app.actions.autoSubtitles();
  if (res === 'import') return app.actions.importSubtitles();
  if (res === 'type') return app.actions.addCue();
}

export async function subtitleStyleDialog() {
  const doc = app.doc;
  const tr = doc.subtitleTrack();
  if (!tr) return;
  const cues = doc.clipsOn(tr.id);
  const st = { ...(cues[0]?.style || state.opts.subtitle) };
  let y = cues[0]?.transform.y ?? 0.86;
  const { colorRow } = await import('./ui.js');
  const body = el('div.stack',
    el('div.row', field('Font', selectEl([['sans', 'Sans serif'], ['serif', 'Serif'], ['rounded', 'Rounded'], ['impact', 'Impact'], ['mono', 'Monospace']], st.font, v => { st.font = v; })),
      field('Size', slider(0.025, 0.12, 0.005, st.size, v => { st.size = v; }, v => `${Math.round(v * 1000) / 10} %`))),
    field('Text colour', colorRow(st.color, v => { st.color = v || '#ffffff'; })),
    field('Background', colorRow(st.bg, v => { st.bg = v; }, { allowNone: true })),
    checkboxEl('Outline', !!st.outline, v => { st.outline = v; }),
    field('Position', segmented([[0.1, 'Top'], [0.5, 'Middle'], [0.86, 'Bottom']], y < 0.3 ? 0.1 : y > 0.7 ? 0.86 : 0.5, v => { y = v; })));
  const ok = await dialog({ title: 'Subtitle style', body, width: 460, buttons: [{ label: 'Cancel', value: null }, { label: 'Apply to all subtitles', value: true, primary: true }] });
  if (!ok) return;
  state.opts.subtitle = { ...st };
  doc.change('Subtitle style', () => { for (const c of cues) { c.style = { ...st }; c.transform.y = y; c.transform.x = 0.5; } });
}

export { emit };
