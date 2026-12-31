// tools.js
// Dialogs for whole-song tasks: new project, save as MIDI (type 0 or 1),
// export as MP3 or WAV with a progress bar, quantize & humanize, transpose & tempo,
// split / merge tracks and song info. Dialogs collect options; the work is
// done by pure functions in ops.js and each change is one undo step.

import { state, saveToolOpts } from './store.js';
import { el, dialog, field, selectEl, segmented, checkboxEl, toast, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { fmtTime } from './doc.js';
import { renderSong } from './player.js';
import { TEMPLATES } from './templates.js';
import * as ops from './ops.js';

let app;
export function initTools(a) { app = a; }

export const stem = name => name.replace(/\.(mid|midi|kar|rmi|smf)$/i, '').replace(/\.[^.]{1,5}$/, '');
const safe = s => (s || 'song').replace(/[\\/:*?"<>|]+/g, '-');

// ─── New project ──────────────────────────────────────────────────────────────

export async function newProjectTool() {
  let pick = 'blank';
  let bpm = 120, sig = '4/4', program = 0;
  const choice = (id, ic, title, desc) => {
    const input = el('input', { type: 'radio', name: 'newp', value: id, checked: id === pick, autofocus: id === pick, onchange: () => { pick = id; extra.hidden = id !== 'blank'; } });
    return el('label.choice', input, el('span.choice-ico', { html: icon(ic, 20) }), el('div.grow', el('strong', t(title)), el('span', t(desc))));
  };
  const bpmIn = el('input.input', { type: 'number', min: 20, max: 300, value: bpm, 'aria-label': t('Tempo (BPM)') });
  const instSel = el('select.input', { 'aria-label': t('Instrument') }, ...[[0, 'Acoustic Grand Piano'], [4, 'Electric Piano 1'], [24, 'Acoustic Guitar (nylon)'], [33, 'Electric Bass (finger)'], [48, 'String Ensemble 1'], [81, 'Lead 2 (sawtooth)'], [89, 'Pad 2 (warm)'], ['drums', '🥁 GM Drum Kit']].map(([v, l]) => el('option', { value: v }, l)));
  const extra = el('div.row.three',
    field('Tempo (BPM)', bpmIn),
    field('Time signature', selectEl([['4/4', '4/4'], ['3/4', '3/4'], ['6/8', '6/8'], ['2/4', '2/4'], ['5/4', '5/4'], ['7/8', '7/8']], sig, v => { sig = v; })),
    field('Instrument', instSel));
  const body = el('div.stack',
    el('div.choice-list.compact', choice('blank', 'filePlus', 'Blank piano roll', 'An empty song with one track'), ...TEMPLATES.map(tp => choice(tp.id, tp.icon, tp.name, tp.desc))),
    extra);
  const ok = await dialog({ title: 'New MIDI project', body, width: 560, buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }] });
  if (!ok) return null;
  if (pick !== 'blank') return app.newFromTemplate(pick);
  bpm = Math.max(20, Math.min(300, +bpmIn.value || 120));
  program = instSel.value;
  const [num, den] = sig.split('/').map(Number);
  return app.newProject({ bpm, num, den, program: program === 'drums' ? 0 : +program, drums: program === 'drums' });
}

// ─── Save as MIDI ─────────────────────────────────────────────────────────────

export function midiBytes(doc, format = doc.format) {
  return ops.writeSMF(doc.song, { format });
}

export async function exportMidiTool({ title = 'Save as MIDI file' } = {}) {
  const doc = app.doc;
  let format = doc.format;
  const nameInput = el('input.input', { value: stem(doc.name), 'aria-label': t('File name') });
  const size = el('span.choice-size');
  const upd = () => { size.textContent = `≈ ${formatBytes(midiBytes(doc, format).length)}`; };
  const body = el('div.stack',
    el('div.choice-list',
      ...[[1, 'Type 1 · one track per instrument', 'The usual choice. Keeps track names and lets other apps edit each part.'],
        [0, 'Type 0 · one single track', 'All channels in one track, for older keyboards, players and some games.']].map(([v, l, d]) =>
        el('label.choice', el('input', { type: 'radio', name: 'smf', value: v, checked: v === format, onchange: () => { format = v; upd(); } }), el('div.grow', el('strong', t(l)), el('span', t(d)))))),
    el('div.row', field('File name', nameInput), size),
    el('p.scope', t('{n} notes in {k} tracks · {ppq} ticks per quarter note · {time}', { n: doc.noteCount.toLocaleString(), k: doc.tracks.length, ppq: doc.ppq, time: fmtTime(doc.duration) })));
  upd();
  const ok = await dialog({ title, body, width: 520, buttons: [{ label: 'Cancel', value: null }, { label: 'Save', value: true, primary: true }] });
  if (!ok) return null;
  const bytes = midiBytes(doc, format);
  const name = `${safe(nameInput.value.trim() || stem(doc.name))}.mid`;
  const handle = await app.saveBytesAs(bytes, name, 'audio/midi');
  if (handle === false) return null;
  doc.format = format;
  return { handle, name, bytes };
}

// ─── Export as MP3 or WAV ─────────────────────────────────────────────────────

/** The song as sound: { channels, seconds, peak }, scaled down if anything would clip. */
async function renderAudio(doc, { sampleRate = 44100, tail = 2, range = 'song', onProgress } = {}) {
  const loop = doc.loop;
  const startTick = range === 'loop' ? loop.startTick : 0;
  const endTick = range === 'loop' ? loop.endTick : doc.endTick;
  if (!(endTick > startTick)) throw new Error(t('There are no notes to export yet.'));
  const r = await renderSong(doc, { sampleRate, startTick, endTick, tail: range === 'loop' ? 0 : tail, onProgress });
  const peak = ops.peakOf(r.channels);
  if (peak > 0.98) for (const ch of r.channels) for (let i = 0; i < ch.length; i++) ch[i] *= 0.98 / peak;
  return { channels: r.channels, seconds: r.seconds, peak };
}

export async function renderWav(doc, opts = {}) {
  const r = await renderAudio(doc, opts);
  return { bytes: ops.encodeWav(r.channels, opts.sampleRate || 44100), seconds: r.seconds, peak: r.peak };
}

export async function renderMp3(doc, { kbps = 192, onProgress = () => {}, ...opts } = {}) {
  const r = await renderAudio(doc, { ...opts, onProgress: p => onProgress(p * 0.6) });
  const { encodeMp3 } = await import('../../audio/js/ops.js');   // the encoder of Audio Studio
  const bytes = await encodeMp3(r.channels, opts.sampleRate || 44100, { kbps, meta: { title: doc.title || stem(doc.name) }, onProgress: p => onProgress(0.6 + p * 0.4) });
  return { bytes, seconds: r.seconds, peak: r.peak };
}

export async function exportAudioTool() {
  const doc = app.doc;
  if (!doc.noteCount) { toast(t('There are no notes to export yet.'), { kind: 'warn' }); return null; }
  const o = state.opts.audio;
  let range = doc.loop.enabled && doc.loop.endTick > doc.loop.startTick ? o.range : 'song';
  let { format, kbps, sampleRate: rate, tail } = o;
  const seconds = () => (range === 'loop' ? doc.tickToSec(doc.loop.endTick) - doc.tickToSec(doc.loop.startTick) : doc.duration + tail);
  const est = el('span.choice-size'), desc = el('p.scope');
  const nameInput = el('input.input', { value: stem(doc.name), 'aria-label': t('File name') });
  const quality = field('Quality', selectEl([[128, '128 kbit/s'], [192, '192 kbit/s'], [256, '256 kbit/s'], [320, '320 kbit/s']], kbps, v => { kbps = +v; upd(); }));
  const upd = () => {
    est.replaceChildren(el('b', `≈ ${formatBytes(format === 'mp3' ? seconds() * kbps * 125 : 44 + seconds() * rate * 4)}`), el('span', fmtTime(seconds(), { ms: false })));
    desc.textContent = t(format === 'mp3' ? 'Small and plays everywhere, good for sharing.' : 'Uncompressed, 16-bit stereo, for further work in other programs.');
    quality.hidden = format !== 'mp3';
  };
  const body = el('div.stack',
    el('div.row', segmented([['mp3', 'MP3'], ['wav', 'WAV']], format, v => { format = v; upd(); }), el('div.grow'), est),
    desc,
    doc.loop.enabled ? field('Range', segmented([['song', 'Whole song'], ['loop', 'Loop range']], range, v => { range = v; upd(); })) : null,
    el('div.row.three', quality,
      field('Sample rate', selectEl([[44100, '44.1 kHz'], [48000, '48 kHz']], rate, v => { rate = +v; upd(); })),
      field('Release tail', selectEl([[0, 'None'], [1, '1 s'], [2, '2 s'], [4, '4 s']], tail, v => { tail = +v; upd(); }))),
    field('File name', nameInput),
    el('p.scope', t('Muted tracks stay silent; solo, volume and pan are applied.')));
  upd();
  const ok = await dialog({ title: 'Export as MP3 or WAV', body, width: 520, buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] });
  if (!ok) return null;
  Object.assign(o, { format, kbps, sampleRate: rate, tail, range }); saveToolOpts();
  const opts = { sampleRate: rate, tail, range, kbps };
  const out = await app.withBusy('Rendering audio…', p => (format === 'mp3' ? renderMp3 : renderWav)(doc, { ...opts, onProgress: p }));
  const name = `${safe(nameInput.value.trim() || stem(doc.name))}.${format}`;
  await app.saveBytesAs(out.bytes, name, format === 'mp3' ? 'audio/mpeg' : 'audio/wav');
  return out;
}

// ─── Quantize & humanize ──────────────────────────────────────────────────────

export async function quantizeTool(mode = 'quantize') {
  const doc = app.doc;
  const tg = doc.targetNotes();
  if (!tg.notes.length) { toast(t('There are no notes on this track yet.'), { kind: 'warn' }); return; }
  const q = state.opts.quantize, h = state.opts.humanize;
  let grid = q.grid, strength = q.strength, ends = q.ends, swing = q.swing;
  const scopeText = tg.kind === 'selection' ? t('{n} selected notes', { n: tg.notes.length }) : t('All {n} notes of “{track}”', { n: tg.notes.length, track: doc.activeTrack.name });
  const offGrid = el('span.choice-size');
  const updQ = () => {
    const g = ops.gridTicks(grid, doc.ppq);
    const off = tg.notes.filter(n => n.startTick % g !== 0).length;
    offGrid.textContent = t('{n} off the grid', { n: off });
  };
  const num = (v, min, max, onChange, label) => { const i = el('input.input', { type: 'number', min, max, value: v, 'aria-label': t(label) }); i.addEventListener('input', () => onChange(Math.max(min, Math.min(max, +i.value || 0)))); return i; };
  const qBox = el('div.stack',
    el('div.row.three',
      field('Grid', selectEl([['1/4', '1/4'], ['1/8', '1/8'], ['1/16', '1/16'], ['1/32', '1/32'], ['1/8T', '1/8 triplet'], ['1/16T', '1/16 triplet']], grid, v => { grid = v; updQ(); })),
      field('Strength (%)', num(strength, 10, 100, v => { strength = v; }, 'Strength (%)')),
      field('Swing (%)', num(swing, 0, 75, v => { swing = v; }, 'Swing (%)'))),
    checkboxEl('Also snap note ends', ends, v => { ends = v; }),
    el('div.peak-note', el('span', { html: icon('quantize', 14) }), offGrid));
  let timing = h.timing, vel = h.velocity, len = h.length;
  const hBox = el('div.stack',
    el('div.row.three',
      field('Timing ± (ticks)', num(timing, 0, doc.ppq / 2, v => { timing = v; }, 'Timing ± (ticks)')),
      field('Velocity ±', num(vel, 0, 64, v => { vel = v; }, 'Velocity ±')),
      field('Length ± (%)', num(len, 0, 50, v => { len = v; }, 'Length ± (%)'))),
    el('p.scope', t('Small random changes make programmed parts sound played by hand.')));
  const seg = segmented([['quantize', 'Quantize'], ['humanize', 'Humanize']], mode, v => { mode = v; qBox.hidden = v !== 'quantize'; hBox.hidden = v !== 'humanize'; });
  qBox.hidden = mode !== 'quantize'; hBox.hidden = mode !== 'humanize';
  updQ();
  const body = el('div.stack', seg, el('p.scope', el('span', { html: icon(tg.kind === 'selection' ? 'piano' : 'tracks', 13) }), scopeText), qBox, hBox);
  const ok = await dialog({ title: 'Quantize & humanize', body, width: 520, buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] });
  if (!ok) return;
  if (mode === 'quantize') {
    Object.assign(q, { grid, strength, ends, swing }); saveToolOpts();
    app.actions.quantize({ grid, strength, ends, swing });
  } else {
    Object.assign(h, { timing, velocity: vel, length: len }); saveToolOpts();
    app.actions.humanize({ timing, velocity: vel, length: len });
  }
}

// ─── Transpose & tempo ────────────────────────────────────────────────────────

export async function transposeTempoTool() {
  const doc = app.doc;
  const tg = doc.targetNotes();
  let semis = 0, scope = tg.kind === 'selection' ? 'selection' : 'all';
  const bpm0 = doc.bpmAt(0);
  let bpm = bpm0;
  const semisIn = el('input.input', { type: 'number', min: -48, max: 48, value: 0, 'aria-label': t('Semitones') });
  const range = el('span.choice-size');
  const notesFor = () => (scope === 'selection' ? tg.notes : scope === 'track' ? doc.activeTrack.notes : doc.tracks.filter(x => !ops.isDrumTrack(x)).flatMap(x => x.notes));
  const upd = () => {
    const ns = notesFor();
    if (!ns.length) { range.textContent = ''; return; }
    const lo = Math.min(...ns.map(n => n.pitch)) + semis, hi = Math.max(...ns.map(n => n.pitch)) + semis;
    range.textContent = `${ops.noteName(Math.max(0, lo))} – ${ops.noteName(Math.min(127, hi))}`;
    range.classList.toggle('warn-text', lo < 0 || hi > 127);
  };
  semisIn.addEventListener('input', () => { semis = Math.round(+semisIn.value || 0); upd(); });
  const quick = el('div.row.wrap.btn-row', ...[[-12, 'Octave down'], [-1, '−1'], [1, '+1'], [12, 'Octave up']].map(([d, l]) =>
    el('button.btn.sm', { type: 'button', onclick: () => { semis = Math.max(-48, Math.min(48, semis + d)); semisIn.value = semis; upd(); } }, t(l))));
  const bpmIn = el('input.input', { type: 'number', min: 10, max: 400, step: 0.1, value: bpm0, 'aria-label': t('New tempo (BPM)') });
  const pct = el('input.input', { type: 'number', min: 25, max: 400, step: 1, value: 100, 'aria-label': t('Speed (%)') });
  const durOut = el('span.choice-size');
  const updT = () => { durOut.textContent = `${fmtTime(doc.duration)} → ${fmtTime(doc.duration * (bpm0 / bpm))}`; };
  bpmIn.addEventListener('input', () => { bpm = Math.max(10, Math.min(400, +bpmIn.value || bpm0)); pct.value = Math.round((bpm / bpm0) * 100); updT(); });
  pct.addEventListener('input', () => { bpm = Math.max(10, Math.min(400, (bpm0 * (+pct.value || 100)) / 100)); bpmIn.value = Math.round(bpm * 10) / 10; updT(); });
  const scopeOpts = [...(tg.kind === 'selection' ? [['selection', 'Selected notes']] : []), ['track', 'This track'], ['all', 'All tracks (not drums)']];
  const body = el('div.stack',
    el('h4.dlg-h', t('Transpose')),
    field('Apply to', segmented(scopeOpts, scope, v => { scope = v; upd(); })),
    el('div.row', field('Semitones', semisIn), quick),
    el('div.peak-note', el('span', { html: icon('transpose', 14) }), t('Range after transposing:'), range),
    el('h4.dlg-h', t('Tempo')),
    el('div.row.three', field('New tempo (BPM)', bpmIn), field('Speed (%)', pct)),
    el('div.peak-note', el('span', { html: icon('tempo', 14) }), t('Length:'), durOut),
    doc.tempoMap.length > 1 ? el('p.scope', t('Every tempo change in the song is scaled by the same amount.')) : null);
  upd(); updT();
  const ok = await dialog({ title: 'Transpose & change tempo', body, width: 540, buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] });
  if (!ok) return;
  if (semis) app.actions.transpose(semis, scope);
  if (Math.abs(bpm - bpm0) > 1e-3) doc.change('Change tempo', () => doc.scaleTempo(bpm / bpm0));
  if (!semis && Math.abs(bpm - bpm0) <= 1e-3) toast(t('Nothing changed.'));
}

// ─── Split / merge tracks ─────────────────────────────────────────────────────

export async function splitMergeTool() {
  const doc = app.doc;
  let action = 'split-pitch';
  let format = doc.format;
  let splitAt = 60;
  const picks = new Set(doc.tracks.slice(0, 2).map(x => x.id));
  const tr = doc.activeTrack;
  const splitSel = el('select.input', { 'aria-label': t('Split point') }, ...Array.from({ length: 49 }, (_, i) => 36 + i).map(p => el('option', { value: p, selected: p === splitAt }, ops.noteName(p))));
  splitSel.addEventListener('change', () => { splitAt = +splitSel.value; updInfo(); });
  const info = el('div.peak-note');
  const updInfo = () => {
    if (action === 'split-pitch') { const hi = tr.notes.filter(n => n.pitch >= splitAt).length; info.textContent = t('{a} notes go to the upper track, {b} to the lower one.', { a: hi, b: tr.notes.length - hi }); }
    if (action === 'split-drums') info.textContent = t('{n} drum sounds become {n} tracks.', { n: new Set(tr.notes.map(n => n.pitch)).size });
    if (action === 'merge') info.textContent = t('{n} tracks will be merged into the first one.', { n: picks.size });
    if (action === 'format') info.textContent = format === 0 ? t('Saved as one track. Each part keeps its own channel.') : t('Saved with one track per instrument.');
  };
  const pickList = el('div.merge-list', ...doc.tracks.map(x => {
    const input = el('input', { type: 'checkbox', checked: picks.has(x.id) });
    input.addEventListener('change', () => { if (input.checked) picks.add(x.id); else picks.delete(x.id); updInfo(); });
    const cb = el('label.check', input, el('span', x.name));
    return el('div.merge-row', cb, el('span.merge-size', t('Channel {n}', { n: x.channel + 1 })));
  }));
  const panes = {
    'split-pitch': el('div.stack', el('p.scope', t('Split “{track}” into a left-hand and a right-hand track at a key.', { track: tr.name })), field('Split point', splitSel)),
    'split-drums': el('div.stack', el('p.scope', t('One track per drum sound (kick, snare, hi-hat…), all on channel 10.'))),
    merge: el('div.stack', el('p.scope', t('Pick the tracks to combine. The notes take the sound and channel of the first one.')), pickList),
    format: el('div.stack', field('MIDI file type', segmented([[1, 'Type 1 (multitrack)'], [0, 'Type 0 (single track)']], format, v => { format = +v; updInfo(); }))),
  };
  const choices = [['split-pitch', 'splitTracks', 'Split by key', 'Left and right hand from one piano part'],
    ['split-drums', 'drum', 'Split drums by sound', 'Each drum sound on its own track'],
    ['merge', 'mergeTracks', 'Merge tracks', 'Combine several tracks into one'],
    ['format', 'midiFile', 'Type 0 ↔ Type 1', 'Choose single-track or multitrack for saving']];
  const show = () => { for (const [k, p] of Object.entries(panes)) p.hidden = k !== action; updInfo(); };
  const list = el('div.choice-list.compact', ...choices.map(([id, ic, title, desc]) => el('label.choice',
    el('input', { type: 'radio', name: 'sm', value: id, checked: id === action, disabled: (id === 'split-drums' && !ops.isDrumTrack(tr)) || (id === 'split-pitch' && ops.isDrumTrack(tr)) || (id === 'merge' && doc.tracks.length < 2), onchange: () => { action = id; show(); } }),
    el('span.choice-ico', { html: icon(ic, 20) }), el('div.grow', el('strong', t(title)), el('span', t(desc))))));
  if (ops.isDrumTrack(tr)) action = 'split-drums';
  list.querySelector(`input[value="${action}"]`).checked = true;
  const body = el('div.stack', el('p.scope', t('This file: Type {f}, {n} tracks.', { f: doc.format, n: doc.tracks.length })), list, ...Object.values(panes), info);
  show();
  const ok = await dialog({ title: 'Split / merge MIDI tracks', body, width: 540, buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] });
  if (!ok) return;
  if (action === 'split-pitch') app.actions.splitByPitch(splitAt);
  if (action === 'split-drums') app.actions.splitDrums();
  if (action === 'merge') { if (picks.size < 2) { toast(t('Pick at least two tracks.'), { kind: 'warn' }); return; } app.actions.mergeTracks([...doc.tracks.filter(x => picks.has(x.id)).map(x => x.id)]); }
  if (action === 'format') { doc.change('Change file type', () => { doc.format = format; }); toast(format === 0 ? t('The file will be saved as Type 0.') : t('The file will be saved as Type 1.'), { kind: 'success' }); }
}

// ─── Song info ────────────────────────────────────────────────────────────────

export async function songInfoTool() {
  const doc = app.doc;
  const title = el('input.input', { value: doc.title, 'aria-label': t('Title') });
  const rows = [
    ['File type', `Type ${doc.format}`], ['Ticks per quarter note', String(doc.ppq)], ['Tracks', String(doc.tracks.length)],
    ['Notes', doc.noteCount.toLocaleString()], ['Length', `${fmtTime(doc.duration)} · ${doc.bbt(doc.endTick)}`],
    ['Tempo', doc.tempoMap.map(x => `${x.bpm}`).join(' → ') + ' BPM'], ['Time signature', doc.timeSignatures.map(x => `${x.num}/${x.den}`).join(' → ')],
  ];
  const body = el('div.stack', field('Title', title), el('dl.info-dl', ...rows.flatMap(([k, v]) => [el('dt', t(k)), el('dd', v)])));
  const ok = await dialog({ title: 'Song info', body, width: 440, buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: true, primary: true }] });
  if (ok && title.value !== doc.title) doc.change('Song title', () => { doc.title = title.value.trim(); });
}
