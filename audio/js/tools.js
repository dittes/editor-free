// tools.js
// Dialogs for whole-project tasks: export/convert, merge, normalize & boost,
// fades, voice cleanup, remove silence, generate tone/silence, tags, and
// splitting at markers. The dialogs only collect options; the work happens in
// engine.js/ops.js and every change to the project is one undo step.

import { state, emit, saveToolOpts } from './store.js';
import { el, dialog, field, selectEl, segmented, checkboxEl, slider, toast, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { fmtTime } from './doc.js';
import { renderMix, analyzeMix } from './engine.js';
import * as ops from './ops.js';
import * as project from './project.js';
import { denoise } from '../../shared/denoise.js';
import { audioContext } from './lib.js';
import { fmtDb } from './viewer.js';

let app;
export function initTools(a) { app = a; }

export const stem = name => name.replace(/\.[^.]+$/, '');

// ─── Export (shared by Save, Save as, Convert and the tests) ─────────────────

export const FORMATS = [
  { id: 'mp3-128', ext: 'mp3', label: 'MP3 · 128 kbps', desc: 'Small files for voice, podcasts and sharing.', kbps: 128 },
  { id: 'mp3-192', ext: 'mp3', label: 'MP3 · 192 kbps', desc: 'Good quality for music at a moderate size.', kbps: 192 },
  { id: 'mp3-320', ext: 'mp3', label: 'MP3 · 320 kbps', desc: 'Highest MP3 quality.', kbps: 320 },
  { id: 'wav16', ext: 'wav', label: 'WAV · 16-bit PCM', desc: 'Lossless. Plays everywhere, best for editing and CDs.', bits: 16 },
  { id: 'wav24', ext: 'wav', label: 'WAV · 24-bit PCM', desc: 'Lossless studio quality with more headroom.', bits: 24 },
  { id: 'm4a-128', ext: 'm4a', label: 'M4A · AAC 128 kbps', desc: 'Small, and clearer than MP3 at the same size.', kbps: 128 },
  { id: 'm4a-192', ext: 'm4a', label: 'M4A · AAC 192 kbps', desc: 'Good for music on iPhone, Mac and in video editors.', kbps: 192 },
  { id: 'm4a-256', ext: 'm4a', label: 'M4A · AAC 256 kbps', desc: 'Highest AAC quality.', kbps: 256 },
  { id: 'ogg-64', ext: 'ogg', label: 'OGG · Opus 64 kbps', desc: 'Very small files for speech.', kbps: 64 },
  { id: 'ogg-128', ext: 'ogg', label: 'OGG · Opus 128 kbps', desc: 'Very good quality for music on the web and in games.', kbps: 128 },
  { id: 'flac16', ext: 'flac', label: 'FLAC · 16-bit', desc: 'Lossless like WAV, at about half the size.', bits: 16 },
  { id: 'flac24', ext: 'flac', label: 'FLAC · 24-bit', desc: 'Lossless studio quality for archives.', bits: 24 },
];
export const PROJECT = { id: 'project', ext: project.EXT, label: 'Audio Studio project', desc: 'Keeps all tracks, clips and effects, so you can go on editing later.' };
const MIMES = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac', [project.EXT]: project.MIME };

/** The rate a format is written at: not every format takes every rate. */
const fileRate = (ext, rate) => (ext === 'ogg' ? 48000 : ['mp3', 'm4a'].includes(ext) ? ops.mp3Rate(rate) : rate);

export function estimateSize(fmt, seconds, sampleRate, channels, doc) {
  if (fmt.ext === project.EXT) return [...new Set(doc.clips.map(c => c.sourceId))].reduce((s, id) => { const x = doc.source(id); return s + (x?.blob?.size || (x ? x.buffer.length * x.buffer.numberOfChannels * 4 : 0)); }, 1000);
  if (fmt.bits) return ops.wavSize(seconds, sampleRate, channels, fmt.bits) * (fmt.ext === 'flac' ? 0.55 : 1);
  return ops.mp3Size(seconds, fmt.kbps);
}

/** Render and encode. Returns { bytes, mime, ext, bits }. */
export async function exportAudio(doc, { format = 'wav16', from = 0, to = doc.duration, sampleRate = 0, channels = 0, onProgress = () => {} } = {}) {
  const fmt = [...FORMATS, PROJECT].find(f => f.id === format) || FORMATS[0], ext = fmt.ext;
  const done = bytes => { onProgress(1); return { bytes, mime: MIMES[ext], ext, bits: fmt.bits }; };
  if (ext === project.EXT) return done(await project.packProject(doc));
  const rate = fileRate(ext, sampleRate || doc.sampleRate);
  const nch = channels || doc.channels;
  if (!(to - from > 0)) throw new Error(t('There is nothing to export yet.'));
  onProgress(0.02);
  const buf = await renderMix(doc, { from, to, sampleRate: rate, channels: Math.min(2, Math.max(nch, doc.channels)) });
  onProgress(ext === 'wav' ? 0.6 : 0.15);
  const data = ops.channelData(buf, nch), meta = doc.meta, step = p => onProgress(0.15 + 0.85 * p);
  if (ext === 'wav') return done(ops.encodeWav(data, rate, { bits: fmt.bits, meta }));
  if (ext === 'mp3') return done(await ops.encodeMp3(data, rate, { kbps: fmt.kbps, meta, onProgress: step }));
  if (ext === 'flac') return done(await ops.process('flac', data, rate, { bits: fmt.bits, tags: { TITLE: meta.title, ARTIST: meta.artist, ALBUM: meta.album, DATE: meta.year, COMMENT: meta.comment } }, step));
  return done(await ops.encodeCompressed(data, rate, { format: ext, kbps: fmt.kbps, meta, onProgress: step }));
}

const usable = async () => ((await ops.canEncodeOpus()) ? FORMATS : FORMATS.filter(f => f.ext !== 'ogg'));

/** format: the one to suggest ('project' when Save asks where to keep several tracks). */
export async function exportTool({ selectionOnly = false, title = 'Export audio', format: wanted = null } = {}) {
  const doc = app.doc;
  if (!doc.duration) { toast(t('There is nothing to export yet.'), { kind: 'warn' }); return; }
  const opts = state.opts.export, formats = [...await usable(), ...(selectionOnly ? [] : [PROJECT])], known = id => formats.some(f => f.id === id);
  const own = { wav: 'wav16', mp3: 'mp3-192', flac: 'flac16', mp4: 'm4a-192', ogg: 'ogg-128', [project.EXT]: 'mp3-192' }[doc.format];
  let format = [wanted, opts.formatId, own, 'mp3-192'].find(known);
  const sel = doc.selection && doc.selection.endSec - doc.selection.startSec > 0.001 ? doc.selection : null;
  let range = sel && selectionOnly ? 'sel' : 'all';
  let rate = 0, chans = 0;
  const fmt = () => formats.find(f => f.id === format), extOf = id => formats.find(f => f.id === id).ext;
  const seconds = () => (range === 'sel' && fmt().ext !== project.EXT ? sel.endSec - sel.startSec : doc.duration);
  const sizeEls = {}, last = {};
  const updateSizes = () => {
    for (const f of formats) {
      sizeEls[f.id].replaceChildren(el('b', `≈ ${formatBytes(estimateSize(f, seconds(), fileRate(f.ext, rate || doc.sampleRate), chans || doc.channels, doc))}`), el('span', fmtTime(seconds(), { ms: false })));
    }
  };
  const pickFormat = id => { format = id; last[extOf(id)] = id; show(); };
  const cards = formats.map(f => {
    const input = el('input', { type: 'radio', name: 'fmt', value: f.id, checked: f.id === format, onchange: () => pickFormat(f.id) });
    sizeEls[f.id] = el('span.choice-size');
    return el('label.choice', { dataset: { ext: f.ext } }, input, el('div.grow', el('strong', t(f.label)), el('span', t(f.desc))), sizeEls[f.id]);
  });
  const NAMES = { mp3: 'MP3', wav: 'WAV', m4a: 'M4A', ogg: 'OGG', flac: 'FLAC', [project.EXT]: 'Project' };
  const START = { mp3: 'mp3-192', wav: 'wav16', m4a: 'm4a-192', ogg: 'ogg-128', flac: 'flac16', [project.EXT]: 'project' };
  const types = segmented([...new Set(formats.map(f => f.ext))].map(x => [x, NAMES[x]]), extOf(format), x => { pickFormat(last[x] || START[x]); cards[formats.indexOf(fmt())].querySelector('input').checked = true; });
  types.classList.add('fmt-types');
  const nameInput = el('input.input', { value: stem(doc.name), 'aria-label': t('File name') });
  const warn = el('div.peak-note', t('Checking levels…'));
  analyzeMix(doc).then(a => {
    if (doc.effects.normalizePeakDb != null) { warn.replaceChildren(el('span', { html: icon('check', 14) }), t('Output is normalized to {db}.', { db: fmtDb(doc.effects.normalizePeakDb) })); warn.className = 'peak-note ok'; return; }
    if (a.peak > 1) {
      warn.className = 'peak-note bad';
      warn.replaceChildren(el('span', t('The mix peaks at {db} and will clip (distort).', { db: fmtDb(a.peakDb) })),
        el('button.link-btn', { onclick: () => { doc.change('Normalize output', () => { doc.effects.normalizePeakDb = -1; }); warn.className = 'peak-note ok'; warn.textContent = t('Output is normalized to {db}.', { db: fmtDb(-1) }); } }, t('Fix by normalizing to −1 dB')));
    } else { warn.className = 'peak-note ok'; warn.replaceChildren(el('span', { html: icon('check', 14) }), t('Peak level {db}. No clipping.', { db: fmtDb(a.peakDb) })); }
  });
  // Hz figures are not words; only the "same as project" entry is translated.
  const hzLabel = hz => hz.toLocaleString(LANG) + ' Hz';
  const rateSelect = selectEl([[0, 'Same as project ({hz} Hz)']], rate, v => { rate = +v; updateSizes(); });
  rateSelect.options[0].textContent = t('Same as project ({hz} Hz)', { hz: hzLabel(doc.sampleRate).replace(' Hz', '') });
  for (const hz of [48000, 44100, 32000, 22050]) rateSelect.append(el('option', { value: hz, selected: hz === rate }, hzLabel(hz)));
  const soundOnly = [
    sel ? field('Range', segmented([['all', 'Whole project'], ['sel', 'Selection only']], range, v => { range = v; updateSizes(); })) : null,
    el('div.row.three',
      field('Sample rate', rateSelect),
      field('Channels', selectEl([[0, doc.channels === 1 ? 'Mono (same as project)' : 'Stereo (same as project)'], [2, 'Stereo'], [1, 'Mono']], chans, v => { chans = +v; updateSizes(); }))),
    warn].filter(Boolean);
  const body = el('div.stack', types, el('div.choice-list', ...cards), soundOnly.length > 2 ? soundOnly[0] : null, soundOnly.at(-2), field('File name', nameInput), warn);
  // Only the qualities of the chosen kind; a project has no range, rate or level to choose
  const show = () => { const x = fmt().ext; for (const c of cards) c.hidden = c.dataset.ext !== x; for (const n of soundOnly) n.hidden = x === project.EXT; };
  show();
  updateSizes();
  const ok = await dialog({ title, body, width: 540, buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] });
  if (!ok) return null;
  if (format !== 'project') { opts.formatId = format; saveToolOpts(); }
  const from = range === 'sel' ? sel.startSec : 0, to = range === 'sel' ? sel.endSec : doc.duration;
  const out = await app.withBusy(format === 'project' ? 'Saving…' : 'Exporting…', p => exportAudio(doc, { format, from, to, sampleRate: rate, channels: chans, onProgress: p }));
  const name = `${(nameInput.value.trim() || stem(doc.name)).replace(/[\\/:*?"<>|]+/g, '-')}.${out.ext}`;
  const handle = await app.saveBytesAs(out.bytes, name, out.mime);
  return { ...out, handle, name, whole: range === 'all' };
}

// ─── Merge ────────────────────────────────────────────────────────────────────

export async function mergeTool(initial = []) {
  let files = [...initial];
  if (!files.length) files = await app.pickFiles({ accept: 'audio/*,video/*', multiple: true });
  if (!files.length) return;
  const list = el('div.merge-list');
  const render = () => list.replaceChildren(...files.map((f, i) => el('div.merge-row',
    el('span.merge-n', String(i + 1)), el('span', { html: icon('audioFile', 16) }),
    el('span.merge-name', { title: f.name }, f.name), el('span.merge-size', formatBytes(f.size)),
    el('button.icon-btn.xs', { 'data-tip': 'Move up', disabled: i === 0, html: icon('chevronUp', 14), onclick: () => { [files[i - 1], files[i]] = [files[i], files[i - 1]]; render(); } }),
    el('button.icon-btn.xs', { 'data-tip': 'Move down', disabled: i === files.length - 1, html: icon('chevronDown', 14), onclick: () => { [files[i + 1], files[i]] = [files[i], files[i + 1]]; render(); } }),
    el('button.icon-btn.xs', { 'data-tip': 'Remove', html: icon('close', 14), onclick: () => { files.splice(i, 1); render(); } }))));
  render();
  let xf = state.opts.merge.crossfade;
  let into = app.doc ? 'current' : 'new';
  const body = el('div.stack',
    el('p.dlg-text', t('The files are joined one after another in this order.')),
    list,
    el('button.btn.sm', { onclick: async () => { files.push(...await app.pickFiles({ accept: 'audio/*,video/*', multiple: true })); render(); } }, el('span', { html: icon('plus', 14) }), t('Add files…')),
    field('Crossfade between files', slider(0, 5, 0.1, xf, v => { xf = v; }, v => `${v.toFixed(1)} s`)),
    app.doc ? field('Merge into', segmented([['current', 'The open project'], ['new', 'A new project']], into, v => { into = v; })) : null);
  const ok = await dialog({ title: 'Merge audio files', body, width: 500, buttons: [{ label: 'Cancel', value: null }, { label: 'Merge', value: true, primary: true }] });
  if (!ok || !files.length) return;
  state.opts.merge.crossfade = xf; saveToolOpts();
  const decoded = [];
  await app.withBusy('Decoding audio…', async p => {
    for (let i = 0; i < files.length; i++) {
      try { decoded.push(await app.decodeFile(files[i], into === 'current' ? app.doc.sampleRate : undefined)); } catch { toast(t('"{name}" could not be read as audio.', { name: files[i].name }), { kind: 'error' }); }
      p((i + 1) / files.length);
    }
  });
  if (!decoded.length) return;
  let doc = app.doc;
  if (into === 'new' || !doc) doc = app.newProject(t('Merged audio'), decoded[0].buffer.sampleRate, Math.max(...decoded.map(d => Math.min(2, d.buffer.numberOfChannels))));
  const ids = decoded.map(d => doc.addSource(d.buffer, d.name, { size: d.size, blob: d.blob }));
  doc.change('Merge files', () => {
    const tr = doc.track(state.trackId) || doc.tracks[0] || doc.newTrack();
    if (doc.channels < 2 && decoded.some(d => d.buffer.numberOfChannels > 1)) doc.channels = 2;
    doc.appendSources(tr.id, ids, xf);
  });
  app.timeline.fit();
  toast(t('{n} files merged.', { n: ids.length }), { kind: 'success' });
}

// ─── Normalize & boost ───────────────────────────────────────────────────────

/** Peak of a clip's own audio (gain included, fades ignored). */
export function clipPeak(doc, c) {
  const src = doc.source(c.sourceId);
  if (!src) return 0;
  const b = src.buffer, sr = b.sampleRate;
  const s0 = Math.max(0, Math.floor(c.offsetSec * sr)), s1 = Math.min(b.length, Math.ceil((c.offsetSec + c.durationSec * c.speed) * sr));
  let p = 0;
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const d = b.getChannelData(ch);
    for (let i = s0; i < s1; i++) { const a = d[i] < 0 ? -d[i] : d[i]; if (a > p) p = a; }
  }
  return p * ops.db2lin(c.gain || 0);
}

/** Peak of the clips an action would affect, without changing the document. */
export function targetPeak(doc, clipId) {
  const snap = doc.snapshot();
  const clips = doc.targetClips(clipId);
  const p = clips.reduce((m, c) => Math.max(m, clipPeak(doc, c)), 0);
  doc.restore(snap);
  return p;
}

export async function normalizeTool() {
  const doc = app.doc;
  const clipId = state.selection?.objId;
  const tg = doc.target(clipId);
  const peak = targetPeak(doc, clipId);
  if (!(peak > 0)) { toast(t('There is no sound to normalize here.'), { kind: 'warn' }); return; }
  const peakDb = ops.lin2db(peak);
  let mode = 'normalize', target = state.opts.normalize.targetDb, boost = 6, guard = true;
  const result = el('div.peak-note');
  const gainFor = () => {
    if (mode === 'normalize') return target - peakDb;
    return guard ? Math.min(boost, -0.1 - peakDb) : boost;
  };
  const update = () => {
    const g = gainFor(), after = peakDb + g;
    result.className = `peak-note ${after > 0 ? 'bad' : 'ok'}`;
    result.replaceChildren(el('span', t('Volume change {g}. New peak {p}.', { g: fmtDb(g), p: fmtDb(after) })),
      mode === 'boost' && guard && g < boost - 0.05 ? el('span.muted', ` ${t('Limited to avoid clipping.')}`) : null,
      after > 0 ? el('span', ` ${t('This will clip.')}`) : null);
  };
  const normBox = field('Peak level', slider(-12, 0, 0.1, target, v => { target = v; update(); }, v => `${v.toFixed(1)} dB`));
  const boostBox = el('div.stack', field('Boost by', slider(-20, 30, 0.5, boost, v => { boost = v; update(); }, v => fmtDb(v))),
    checkboxEl('Clipping guard: never go above 0 dB', guard, v => { guard = v; update(); }));
  boostBox.style.display = 'none';
  const body = el('div.stack',
    el('div.compress-now', el('span', t({ clip: 'Selected clip', range: 'Selection', all: 'Whole project' }[tg.kind])), el('strong', t('Peak {db}', { db: fmtDb(peakDb) }))),
    segmented([['normalize', 'Normalize'], ['boost', 'Boost or lower']], mode, v => { mode = v; normBox.style.display = v === 'normalize' ? '' : 'none'; boostBox.style.display = v === 'boost' ? '' : 'none'; update(); }),
    normBox, boostBox, result);
  update();
  const ok = await dialog({ title: 'Normalize & boost volume', body, width: 460, buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] });
  if (!ok) return;
  if (mode === 'normalize') { state.opts.normalize.targetDb = target; saveToolOpts(); }
  app.actions.changeGain(gainFor(), mode === 'normalize' ? 'Normalize' : 'Change volume');
}

// ─── Fades ───────────────────────────────────────────────────────────────────

export async function fadeTool() {
  const doc = app.doc;
  const o = state.opts.fade;
  let inSec = o.inSec, outSec = o.outSec, curve = o.curve;
  const sel = doc.selection && doc.selection.endSec > doc.selection.startSec;
  const body = el('div.stack',
    el('p.dlg-text', t(sel ? 'The selection fades in or out over its whole length.' : 'Fade the start and the end of the whole project.')),
    sel ? null : field('Fade in', slider(0, 15, 0.1, inSec, v => { inSec = v; }, v => `${v.toFixed(1)} s`)),
    sel ? null : field('Fade out', slider(0, 15, 0.1, outSec, v => { outSec = v; }, v => `${v.toFixed(1)} s`)),
    field('Curve', segmented([['linear', 'Linear'], ['exp', 'Exponential'], ['scurve', 'S-curve']], curve, v => { curve = v; })));
  const buttons = sel
    ? [{ label: 'Cancel', value: null }, { label: 'Fade out', value: 'out' }, { label: 'Fade in', value: 'in', primary: true }]
    : [{ label: 'Cancel', value: null }, { label: 'Apply fades', value: 'both', primary: true }];
  const res = await dialog({ title: 'Fade in / out', body, width: 440, buttons });
  if (!res) return;
  Object.assign(o, { curve, ...(sel ? {} : { inSec, outSec }) }); saveToolOpts();
  app.actions.fade(res, { inSec, outSec, curve });
}

// ─── Noise, speed and pitch: new versions of the sounds ─────────────────────

/** The clips an action would change, without cutting anything yet. */
export function clipsOf(doc, clipId) {
  const snap = doc.snapshot(), clips = structuredClone(doc.targetClips(clipId));
  doc.restore(snap);
  return clips;
}

const bufferOf = (channels, rate) => { const b = ops.makeBuffer(channels.length, channels[0].length, rate); channels.forEach((c, i) => b.copyToChannel(c, i)); return b; };

/**
 * Make every sound that is needed at another tempo or pitch. wanted: [{ base, tempo, pitch }].
 * Returns a function from such an entry to the id of its sound. A version that exists is used again.
 */
export async function versions(doc, wanted) {
  const find = w => (w.tempo === 1 && !w.pitch ? w.base : [...doc.sources.values()].find(s => s.base && s.base.sourceId === w.base && s.base.tempo === w.tempo && s.base.pitch === w.pitch)?.id);
  const todo = wanted.filter((w, i) => !find(w) && wanted.findIndex(o => o.base === w.base && o.tempo === w.tempo && o.pitch === w.pitch) === i);
  if (todo.length) await app.withBusy('Calculating…', async p => {
    for (const [i, w] of todo.entries()) {
      const src = doc.source(w.base), rate = src.buffer.sampleRate;
      const out = await ops.process('change', ops.channelData(src.buffer), rate, { ratio: 1 / w.tempo, pitch: w.pitch });
      doc.addSource(bufferOf(out, rate), src.name, { base: { sourceId: w.base, tempo: w.tempo, pitch: w.pitch } });
      p((i + 1) / todo.length);
    }
  });
  return find;
}

/** Sounds with the background noise taken out: Map(id → id of the clean one). */
export async function cleaned(doc, ids, amount) {
  const out = new Map();
  await app.withBusy('Removing noise…', async p => {
    for (const [i, id] of ids.entries()) {
      const src = doc.source(id), rate = src.buffer.sampleRate;
      const data = await denoise(ops.channelData(src.buffer), rate, { amount, onProgress: f => p((i + f) / ids.length) });
      out.set(id, doc.addSource(bufferOf(data, rate), src.name));
    }
  });
  return out;
}

export async function noiseTool() {
  const doc = app.doc, clipId = state.selection?.objId, tg = doc.target(clipId);
  if (!doc.clips.length) { toast(t('There is no sound here yet.'), { kind: 'warn' }); return; }
  const o = state.opts.noise;
  // Compare on a few seconds from the playhead
  const from = tg.kind === 'range' ? tg.s : tg.kind === 'clip' ? tg.clips[0].startSec : 0, to = tg.kind === 'range' ? tg.e : tg.kind === 'clip' ? doc.end(tg.clips[0]) : doc.duration;
  const at = app.player.time(), start = at >= from && at < to - 1 ? at : from, end = Math.min(to, start + 12);
  app.player.stop?.(true);
  let playing = null, clean = null, before = null, closed = false;
  const stop = () => { if (playing) { playing.node.onended = null; playing.node.stop(); playing = null; } mark(); };
  const buttons = Object.fromEntries([['before', 'Before'], ['after', 'After']].map(([id, label]) => [id, el('button.btn', { type: 'button', 'aria-pressed': 'false', onclick: () => listen(id) }, el('span', { html: icon('play', 14) }), t(label))]));
  const mark = () => { for (const [id, b] of Object.entries(buttons)) { const on = playing?.id === id; b.setAttribute('aria-pressed', String(on)); b.querySelector('span').innerHTML = icon(on ? 'stop' : 'play', 14); } };
  async function listen(id) {
    const was = playing, ctx = audioContext(), pos = was ? (ctx.currentTime - was.t0 + was.pos) : 0;
    stop();
    if (was?.id === id) return;
    before ||= await renderMix(doc, { from: start, to: end, normalize: false });
    if (id === 'after' && clean?.amount !== o.amount) { const amount = o.amount; clean = { amount, buffer: bufferOf(await denoise(ops.channelData(before), before.sampleRate, { amount }), before.sampleRate) }; }
    if (closed) return;
    await ctx.resume();
    stop();
    // Switching goes on at the same place, so the two are easy to compare
    const node = ctx.createBufferSource(), at0 = pos < before.duration - 0.2 ? pos : 0;
    node.buffer = id === 'after' ? clean.buffer : before;
    node.connect(ctx.destination);
    node.start(0, at0);
    playing = { id, node, t0: ctx.currentTime, pos: at0 };
    node.onended = () => { playing = null; mark(); };
    mark();
  }
  const body = el('div.stack',
    el('p.dlg-text', t('Takes steady background noise out of recorded speech: hiss, hum, fans and traffic.')),
    el('div.compress-now', el('span', t({ clip: 'Selected clip', range: 'Selection', all: 'Whole project' }[tg.kind])), el('strong', fmtTime(to - from, { ms: false }))),
    field('Strength', segmented([[0.3, 'Gentle'], [0.6, 'Medium'], [1, 'Strong']], o.amount, v => { o.amount = v; if (playing?.id === 'after') listen('after').then(() => listen('after')); })),
    field('Listen', el('div.row.btn-row', buttons.before, buttons.after)));
  const ok = await dialog({ title: 'Remove noise', body, width: 460, buttons: [{ label: 'Cancel', value: null }, { label: 'Remove noise', value: true, primary: true }] });
  closed = true; stop(); saveToolOpts();
  if (ok && await app.actions.removeNoise(o.amount)) toast(t('Noise removed.'), { kind: 'success', action: { label: t('Undo'), run: () => app.undo() } });
}

export const semitones = v => (v ? `${v > 0 ? '+' : '−'}${Math.abs(v)}` : '0');

export async function speedTool() {
  const doc = app.doc, clipId = state.selection?.objId, tg = doc.target(clipId);
  if (!doc.clips.length) { toast(t('There is no sound here yet.'), { kind: 'warn' }); return; }
  const now = doc.soundOf(clipsOf(doc, clipId)[0]), from = Math.round(now.speed * 100);
  let speed = from, pitch = now.pitch, keep = now.keepPitch || state.opts.speed.keepPitch;
  const seconds = tg.kind === 'range' ? tg.e - tg.s : tg.kind === 'clip' ? tg.clips[0].durationSec : doc.duration;
  const note = el('div.peak-note');
  const update = () => { note.textContent = t('New length: {a} instead of {b}', { a: fmtTime(seconds * from / speed), b: fmtTime(seconds) }); };
  const slow = slider(50, 200, 1, speed, v => { speed = v; update(); }, v => `${v} %`), high = slider(-12, 12, 1, pitch, v => { pitch = v; }, semitones);
  const body = el('div.stack',
    el('div.compress-now', el('span', t({ clip: 'Selected clip', range: 'Selection', all: 'Whole project' }[tg.kind])), el('strong', fmtTime(seconds, { ms: false }))),
    field('Speed', slow),
    checkboxEl('Keep the pitch when the speed changes', keep, v => { keep = v; }),
    field('Pitch in semitones', high, '12 semitones are one octave.'),
    note);
  update();
  const ok = await dialog({ title: 'Speed & pitch', body, width: 460, buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] });
  if (!ok) return;
  state.opts.speed.keepPitch = keep; saveToolOpts();
  await app.actions.setSound({ speed: speed / 100, pitch, keepPitch: keep });
}

// ─── Voice cleanup ───────────────────────────────────────────────────────────

export async function voiceTool() {
  const doc = app.doc;
  let hp = true, comp = true, norm = true;
  const body = el('div.stack',
    el('p.dlg-text', t('Three gentle steps that make recorded speech clearer. You can switch each one off later in the properties panel.')),
    el('div.choice-list',
      choiceCheck('Rumble filter (80 Hz)', 'Removes traffic, wind and handling noise below the voice.', hp, v => { hp = v; }),
      choiceCheck('Gentle compression', 'Evens out loud and quiet words so everything is easy to follow.', comp, v => { comp = v; }),
      choiceCheck('Normalize to −1 dB', 'Makes the result as loud as possible without distortion.', norm, v => { norm = v; })));
  const ok = await dialog({ title: 'Voice cleanup', body, width: 480, buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] });
  if (!ok) return;
  doc.change('Voice cleanup', () => {
    doc.effects.highPassHz = hp ? 80 : 0;
    doc.effects.compressor = comp;
    doc.effects.normalizePeakDb = norm ? -1 : null;
  });
  toast(t('Voice cleanup is on. Press Space to listen.'), { kind: 'success' });
}

function choiceCheck(title, desc, checked, onChange) {
  const input = el('input', { type: 'checkbox', checked });
  input.addEventListener('change', () => onChange(input.checked));
  return el('label.choice', input, el('div', el('strong', t(title)), el('span', t(desc))));
}

// ─── Remove silence ──────────────────────────────────────────────────────────

export async function removeSilenceTool() {
  const doc = app.doc;
  const o = state.opts.silence;
  const mix = await app.withBusy('Analysing…', () => renderMix(doc, { normalize: false, sampleRate: Math.min(doc.sampleRate, 22050) }));
  let found = [];
  const info = el('div.peak-note');
  const update = () => {
    found = ops.findSilences(mix, o);
    const total = found.reduce((s, r) => s + r.e - r.s, 0);
    info.className = `peak-note ${found.length ? 'ok' : ''}`;
    info.textContent = found.length ? t(found.length === 1 ? '1 quiet part found, {s} in total.' : '{n} quiet parts found, {s} in total.', { n: found.length, s: fmtTime(total) }) : t('No quiet parts found with these settings.');
  };
  const body = el('div.stack',
    el('p.dlg-text', t('Cuts out pauses and dead air on all tracks, and closes the gaps.')),
    field('Quieter than', slider(-70, -20, 1, o.thresholdDb, v => { o.thresholdDb = v; update(); }, v => `${v} dB`)),
    field('Longer than', slider(0.2, 5, 0.1, o.minSec, v => { o.minSec = v; update(); }, v => `${v.toFixed(1)} s`)),
    field('Keep a short pause of', slider(0, 0.5, 0.05, o.keepSec, v => { o.keepSec = v; update(); }, v => `${v.toFixed(2)} s`)),
    info);
  update();
  const ok = await dialog({ title: 'Remove silence', body, width: 460, buttons: [{ label: 'Cancel', value: null }, { label: 'Remove', value: true, primary: true }] });
  saveToolOpts();
  if (!ok || !found.length) return;
  doc.change('Remove silence', () => { for (const r of [...found].reverse()) doc.removeRange(r.s, r.e); });
  doc.selection = null; emit('selrange');
  toast((found.length === 1 ? t('1 quiet part removed.') : t('{n} quiet parts removed.', { n: found.length })), { kind: 'success', action: { label: t('Undo'), run: () => app.undo() } });
}

// ─── Generate ────────────────────────────────────────────────────────────────

export async function toneTool() {
  const doc = app.doc;
  const o = state.opts.tone;
  const body = el('div.stack',
    field('Waveform', segmented([['sine', 'Sine'], ['square', 'Square'], ['saw', 'Sawtooth'], ['noise', 'Noise']], o.wave, v => { o.wave = v; })),
    field('Frequency', slider(20, 8000, 1, o.freq, v => { o.freq = v; }, v => `${v} Hz`)),
    field('Length', slider(0.1, 30, 0.1, o.seconds, v => { o.seconds = v; }, v => `${v.toFixed(1)} s`)),
    field('Level', slider(-40, 0, 1, o.levelDb, v => { o.levelDb = v; }, v => `${v} dB`)));
  const ok = await dialog({ title: 'Generate tone', body, width: 420, buttons: [{ label: 'Cancel', value: null }, { label: 'Insert', value: true, primary: true }] });
  saveToolOpts();
  if (!ok) return;
  const buf = ops.toneBuffer({ ...o, sampleRate: doc.sampleRate, channels: doc.channels });
  const label = o.wave === 'noise' ? t('Noise') : `${t('Tone')} ${o.freq} Hz`;
  app.actions.placeBuffer(buf, label);
}

export async function silenceTool() {
  const doc = app.doc;
  let seconds = 1;
  const body = el('div.stack', el('p.dlg-text', t('Inserts silence at the playhead on all tracks and moves everything after it.')),
    field('Length', slider(0.1, 30, 0.1, seconds, v => { seconds = v; }, v => `${v.toFixed(1)} s`)));
  const ok = await dialog({ title: 'Insert silence', body, width: 400, buttons: [{ label: 'Cancel', value: null }, { label: 'Insert', value: true, primary: true }] });
  if (!ok) return;
  doc.change('Insert silence', () => doc.insertGap(app.player.time(), seconds));
}

// ─── Tags ────────────────────────────────────────────────────────────────────

export async function propertiesTool() {
  const doc = app.doc;
  const fields = [['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'], ['year', 'Year'], ['comment', 'Comment']];
  const inputs = Object.fromEntries(fields.map(([k]) => [k, k === 'comment' ? el('textarea.input', { rows: 3 }, doc.meta[k] || '') : el('input.input', { value: doc.meta[k] || '' })]));
  const body = el('div.stack',
    el('p.dlg-text', t('Saved as ID3 tags in MP3 files and as INFO tags in WAV files.')),
    ...fields.map(([k, l]) => field(l, inputs[k])));
  const ok = await dialog({ title: 'Title, artist and tags', body, width: 440, buttons: [{ label: 'Cancel', value: null }, { label: 'Save', value: true, primary: true }] });
  if (!ok) return;
  doc.change('Edit tags', () => { for (const [k] of fields) doc.meta[k] = inputs[k].value.trim(); });
}

// ─── Split at markers ────────────────────────────────────────────────────────

export async function splitMarkersTool() {
  const doc = app.doc;
  const cuts = [...new Set(doc.markers.map(m => m.timeSec).filter(x => x > 0.01 && x < doc.duration - 0.01))].sort((a, b) => a - b);
  if (!cuts.length) { toast(t('Add markers first (press M at each point), then split.'), { kind: 'warn', timeout: 5000 }); return; }
  const bounds = [0, ...cuts, doc.duration];
  let format = 'mp3-192';
  const body = el('div.stack',
    el('p.dlg-text', t('Saves {n} files, cut at the markers, as one ZIP.', { n: bounds.length - 1 })),
    field('Format', selectEl((await usable()).map(f => [f.id, f.label]), format, v => { format = v; })));
  const ok = await dialog({ title: 'Split at markers', body, width: 420, buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] });
  if (!ok) return;
  const files = [];
  await app.withBusy('Exporting…', async p => {
    for (let i = 0; i < bounds.length - 1; i++) {
      const m = doc.markers.find(mm => Math.abs(mm.timeSec - bounds[i]) < 1e-6);
      const out = await exportAudio(doc, { format, from: bounds[i], to: bounds[i + 1], onProgress: f => p((i + f) / (bounds.length - 1)) });
      const label = (m?.label || `${stem(doc.name)} ${String(i + 1).padStart(2, '0')}`).replace(/[\\/:*?"<>|]+/g, '-');
      files.push({ name: `${String(i + 1).padStart(2, '0')} ${label}.${out.ext}`.replace(/^(\d\d) (\d\d) /, '$1 '), bytes: out.bytes });
    }
  });
  await app.downloadMany(files, `${stem(doc.name)}.zip`);
}
