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
import { fmtDb } from './viewer.js';

let app;
export function initTools(a) { app = a; }

export const stem = name => name.replace(/\.[^.]+$/, '');

// ─── Export (shared by Save, Save as, Convert and the tests) ─────────────────

export const FORMATS = [
  { id: 'wav16', ext: 'wav', label: 'WAV · 16-bit PCM', desc: 'Lossless. Plays everywhere, best for editing and CDs.', bits: 16 },
  { id: 'wav24', ext: 'wav', label: 'WAV · 24-bit PCM', desc: 'Lossless studio quality with more headroom.', bits: 24 },
  { id: 'mp3-128', ext: 'mp3', label: 'MP3 · 128 kbps', desc: 'Small files for voice, podcasts and sharing.', kbps: 128 },
  { id: 'mp3-192', ext: 'mp3', label: 'MP3 · 192 kbps', desc: 'Good quality for music at a moderate size.', kbps: 192 },
  { id: 'mp3-320', ext: 'mp3', label: 'MP3 · 320 kbps', desc: 'Highest MP3 quality.', kbps: 320 },
];

export function estimateSize(fmt, seconds, sampleRate, channels) {
  return fmt.ext === 'wav' ? ops.wavSize(seconds, sampleRate, channels, fmt.bits) : ops.mp3Size(seconds, fmt.kbps);
}

/** Render and encode. Returns { bytes, mime, ext }. */
export async function exportAudio(doc, { format = 'wav16', from = 0, to = doc.duration, sampleRate = 0, channels = 0, onProgress = () => {} } = {}) {
  const fmt = FORMATS.find(f => f.id === format) || FORMATS[0];
  let rate = sampleRate || doc.sampleRate;
  if (fmt.ext === 'mp3') rate = ops.mp3Rate(rate);
  const nch = channels || doc.channels;
  if (!(to - from > 0)) throw new Error(t('There is nothing to export yet.'));
  onProgress(0.02);
  const buf = await renderMix(doc, { from, to, sampleRate: rate, channels: Math.min(2, Math.max(nch, doc.channels)) });
  onProgress(fmt.ext === 'mp3' ? 0.15 : 0.6);
  const data = ops.channelData(buf, nch);
  if (fmt.ext === 'wav') {
    const bytes = ops.encodeWav(data, rate, { bits: fmt.bits, meta: doc.meta });
    onProgress(1);
    return { bytes, mime: 'audio/wav', ext: 'wav' };
  }
  const bytes = await ops.encodeMp3(data, rate, { kbps: fmt.kbps, meta: doc.meta, onProgress: p => onProgress(0.15 + 0.85 * p) });
  return { bytes, mime: 'audio/mpeg', ext: 'mp3' };
}

export async function exportTool({ selectionOnly = false, title = 'Export audio' } = {}) {
  const doc = app.doc;
  if (!doc.duration) { toast(t('There is nothing to export yet.'), { kind: 'warn' }); return; }
  const opts = state.opts.export;
  let format = FORMATS.some(f => f.id === opts.formatId) ? opts.formatId : (doc.format === 'wav' ? 'wav16' : 'mp3-192');
  const sel = doc.selection && doc.selection.endSec - doc.selection.startSec > 0.001 ? doc.selection : null;
  let range = sel && selectionOnly ? 'sel' : 'all';
  let rate = 0, chans = 0;
  const seconds = () => (range === 'sel' ? sel.endSec - sel.startSec : doc.duration);
  const sizeEls = {};
  const updateSizes = () => {
    for (const f of FORMATS) {
      const r = f.ext === 'mp3' ? ops.mp3Rate(rate || doc.sampleRate) : (rate || doc.sampleRate);
      sizeEls[f.id].replaceChildren(el('b', `≈ ${formatBytes(estimateSize(f, seconds(), r, chans || doc.channels))}`), el('span', fmtTime(seconds(), { ms: false })));
    }
  };
  const cards = el('div.choice-list', ...FORMATS.map(f => {
    const input = el('input', { type: 'radio', name: 'fmt', value: f.id, checked: f.id === format, onchange: () => { format = f.id; } });
    sizeEls[f.id] = el('span.choice-size');
    return el('label.choice', input, el('div.grow', el('strong', t(f.label)), el('span', t(f.desc))), sizeEls[f.id]);
  }));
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
  const body = el('div.stack',
    sel ? field('Range', segmented([['all', 'Whole project'], ['sel', 'Selection only']], range, v => { range = v; updateSizes(); })) : null,
    cards,
    el('div.row.three',
      field('Sample rate', rateSelect),
      field('Channels', selectEl([[0, doc.channels === 1 ? 'Mono (same as project)' : 'Stereo (same as project)'], [2, 'Stereo'], [1, 'Mono']], chans, v => { chans = +v; updateSizes(); }))),
    field('File name', nameInput),
    warn);
  updateSizes();
  const ok = await dialog({ title, body, width: 540, buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] });
  if (!ok) return null;
  opts.formatId = format; saveToolOpts();
  const from = range === 'sel' ? sel.startSec : 0, to = range === 'sel' ? sel.endSec : doc.duration;
  const out = await app.withBusy('Exporting…', p => exportAudio(doc, { format, from, to, sampleRate: rate, channels: chans, onProgress: p }));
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
  const ids = decoded.map(d => doc.addSource(d.buffer, d.name, { size: d.size }));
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
    field('Format', selectEl(FORMATS.map(f => [f.id, f.label]), format, v => { format = v; })));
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
