// app.js
// Application shell: menus, toolbar with transport, tabs, file handling,
// recording, shortcuts and the actions every part of the interface calls.

import { state, emit, on, setTool, saveToolOpts, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { MidiDoc, uid, fmtTime } from './doc.js';
import { Player } from './player.js';
import { PianoRoll, CC_NAMES } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector } from './inspector.js';
import { NoteInput } from './input.js';
import { TEMPLATES, DRUM_PATTERNS, blankSong, drumNotes } from './templates.js';
import * as tools from './tools.js';
import * as ops from './ops.js';
import * as recent from './recent.js';
import { fflate } from './lib.js';
import * as sounds from './sounds.js';
import { keeper } from '../../shared/keep.js';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const player = new Player();
const roll = new PianoRoll($('#viewer'), player);
const actions = {};
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), actions });
const inspector = new Inspector($('#inspector'), roll, actions);
const input = new NoteInput(onLiveNote);

const app = {
  roll, player, actions,
  get doc() { return state.active; },
  withBusy, saveBytesAs, openFiles, newProject, newFromTemplate, undo,
  pickFiles: pick,
};
tools.initTools(app);

// Unsaved work is kept in this browser until it is saved or closed
const kept = keeper('midistudio', { write: doc => ({ data: structuredClone({ ...doc.song, gridSnap: doc.gridSnap, loop: doc.loop }), thumb: thumbnail(doc) }), busy: () => state.recording });

applyTheme(getTheme());
initTooltips();
document.body.classList.toggle('mac', isMac);
if (prefs('inspector') === false) document.body.classList.add('insp-collapsed');
if (prefs('lane') === false) roll.showLane = false;
state.metronome = !!prefs('metronome');
player.metronome = state.metronome;

// ─── Phones and small tablets ─────────────────────────────────────────────────

const mobileQuery = matchMedia('(max-width: 760px)');
const isMobile = () => document.body.classList.contains('mobile');
function applyMobile() {
  const m = mobileQuery.matches;
  document.body.classList.toggle('mobile', m);
  document.body.classList.remove('side-open', 'insp-open');
  if ($('#toolbar').childElementCount) updateToolbar();
}
mobileQuery.addEventListener('change', () => { applyMobile(); emit('layout'); });
applyMobile();
function closeSheets() {
  if (!document.body.classList.contains('side-open') && !document.body.classList.contains('insp-open')) return;
  document.body.classList.remove('side-open', 'insp-open');
  updateToolbar();
}

// ─── Documents & tabs ─────────────────────────────────────────────────────────

function activate(doc) {
  if (state.active === doc && doc) return renderChrome();
  if (state.recording) stopRecording();
  if (state.active) state.active._pos = player.time();
  player.stop(true);
  state.active = doc;
  player.setDoc(doc);
  roll.setDoc(doc);
  sidebar.setDoc(doc);
  inspector.setDoc(doc);
  document.body.classList.toggle('has-doc', !!doc);
  if (!doc) renderStart();
  else setTimeout(() => { if (doc === state.active) player.warm(); }, 300);
  renderChrome();
}

function renderChrome() {
  renderTabs();
  const doc = state.active;
  $('#docTitle').textContent = doc ? `${doc.name}${doc.dirty ? ' •' : ''}` : 'MIDI Studio';
  document.title = doc ? `${doc.dirty ? '• ' : ''}${doc.name} – MIDI Studio` : (window.__seoTitle ??= document.title);
  renderStatus();
  updateToolbar();
}

function renderTabs() {
  const strip = $('#tabstrip');
  strip.replaceChildren(...state.docs.map(doc => {
    const tab = el(`div.tab${doc === state.active ? '.on' : ''}`, { role: 'tab', title: doc.name },
      el('span.tab-icon', { html: icon('midiFile', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New project', 'data-key': 'Mod+Alt+N', html: icon('plus', 16), onclick: () => tools.newProjectTool() }));
}

let resyncTimer = 0;
function addDoc(doc) {
  state.docs.push(doc);
  doc.addEventListener('change', e => {
    if (doc !== state.active) return;
    const reason = e.detail?.reason;
    roll.invalidate();
    if (reason !== 'live') renderChrome();
    else renderStatus();
    if (reason !== 'select') {
      clearTimeout(resyncTimer);
      resyncTimer = setTimeout(() => player.resync(), reason === 'live' ? 150 : 10);
      if (reason !== 'live') scheduleRecentThumb(doc);
    }
  });
  doc.addEventListener('saved', () => renderChrome());
  kept.watch(doc);
  activate(doc);
}

async function closeDoc(doc, { force = false } = {}) {
  if (doc.dirty && !force) {
    if (doc !== state.active) activate(doc);
    const res = await dialog({
      title: 'Save changes?', width: 440,
      body: el('p.dlg-text', t('Do you want to save the changes to "{name}" before closing?', { name: doc.name })),
      buttons: [{ label: "Don't save", value: 'discard' }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Save', value: 'save', primary: true }],
    });
    if (!res) return false;
    if (res === 'save' && !(await save())) return false;
  }
  const i = state.docs.indexOf(doc);
  state.docs.splice(i, 1);
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  doc.destroy();
  kept.drop(doc.id).then(renderStartIfVisible);
  return true;
}

function newProject(opts = {}) {
  const song = blankSong(opts);
  const doc = MidiDoc.fromSong(`${t('Untitled')}.mid`, song);
  if (opts.drums) { doc.gridSnap = '1/16'; doc.tracks[0].name = t('Drums'); } else doc.tracks[0].name = opts.program ? ops.GM_PROGRAMS[opts.program] : t('Piano');
  doc.dirty = false;
  addDoc(doc);
  roll.fit(true);
  return doc;
}

function newFromTemplate(id) {
  const tp = TEMPLATES.find(x => x.id === id);
  if (!tp) return null;
  const doc = MidiDoc.fromSong(`${t(tp.name)}.mid`, tp.make());
  for (const tr of doc.tracks) tr.name = t(tr.name);
  doc.title = t(tp.name);
  addDoc(doc);
  roll.fit(true);
  if (isMobile()) closeSheets();
  toast(t('“{name}” is ready. Press Space to play it.', { name: t(tp.name) }), { kind: 'success' });
  return doc;
}

function drumMaker() {
  const doc = newProject({ drums: true, bpm: 100 });
  doc.loop = { enabled: true, startTick: 0, endTick: doc.ticksPerBar() * 2 };
  roll.fit(true);
  setTool('draw');
  toast(t('Click the grid to place drum hits. Each row is one drum sound.'), { timeout: 6000 });
  return doc;
}

// ─── Opening files ────────────────────────────────────────────────────────────

function songFromBytes(bytes) {
  const smf = ops.parseSMF(bytes);
  return ops.smfToSong(smf, { uid });
}

async function openBytes(bytes, name, { handle = null, recentId = null } = {}) {
  let song;
  try { song = songFromBytes(bytes); } catch (err) {
    console.warn(err);
    toast(t('"{name}" could not be read as a MIDI file.', { name }), { kind: 'error', timeout: 6000 });
    return null;
  }
  const doc = MidiDoc.fromSong(name, song);
  doc.fileHandle = handle;
  doc.recentId = recentId || uid('r');
  addDoc(doc);
  roll.fit(true);
  if (song.splitByChannel && song.format === 0) toast(t('Type 0 file: split into {n} tracks by channel.', { n: doc.tracks.length }), { kind: 'success', timeout: 5000 });
  recent.remember({ id: doc.recentId, name, size: bytes.length, handle, bytes: handle ? null : bytes }).then(id => {
    doc.recentId = id;
    renderStartIfVisible();
    scheduleRecentThumb(doc, 300);
  });
  return doc;
}

const isMidiName = n => /\.(mid|midi|kar|rmi|smf)$/i.test(n);

async function openFiles(files, handles = []) {
  let last = null;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!isMidiName(f.name) && !ops.isMidiFile(bytes)) { toast(t('"{name}" is not a MIDI file.', { name: f.name }), { kind: 'warn' }); continue; }
    last = await openBytes(bytes, f.name, { handle: handles[i] || null });
  }
  return last;
}

const MIDI_TYPES = [{ description: 'MIDI', accept: { 'audio/midi': ['.mid', '.midi', '.kar', '.rmi'] } }];

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: MIDI_TYPES });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles);
    } catch (err) { if (err.name === 'AbortError') return null; }
  }
  const files = await pick({ accept: '.mid,.midi,.kar,.rmi,audio/midi,audio/x-midi', multiple: true });
  return files.length ? openFiles(files) : null;
}

/** Add the tracks of other MIDI files to the open song (merge files). */
async function importFiles(files) {
  const doc = state.active;
  if (!doc) return openFiles(files);
  let added = 0;
  const songs = [];
  for (const f of files) {
    try { songs.push({ name: tools.stem(f.name), song: songFromBytes(new Uint8Array(await f.arrayBuffer())) }); } catch { toast(t('"{name}" could not be read as a MIDI file.', { name: f.name }), { kind: 'error' }); }
  }
  if (!songs.length) return;
  doc.change(songs.length > 1 ? 'Merge MIDI files' : 'Merge MIDI file', () => {
    for (const { name, song } of songs) {
      const k = doc.ppq / song.ppq;
      for (const tr of song.tracks) {
        const nt = doc.newTrack(`${tr.name} (${name})`.slice(0, 60), { channel: tr.channel, program: tr.program, volume: tr.volume, pan: tr.pan });
        nt.notes = tr.notes.map(n => ({ ...n, id: uid('n'), startTick: Math.round(n.startTick * k), durationTick: Math.max(1, Math.round(n.durationTick * k)) }));
        nt.cc = tr.cc.map(c => ({ ...c, tick: Math.round(c.tick * k) }));
        nt.events = (tr.events || []).map(e => ({ ...e, tick: Math.round(e.tick * k) }));
        added++;
      }
    }
  });
  toast(t('{n} tracks added.', { n: added }), { kind: 'success' });
}

async function mergeFilesDialog() {
  const files = await pick({ accept: '.mid,.midi,.kar,audio/midi', multiple: true });
  if (!files.length) return;
  if (!state.active) { const first = await openFiles([files[0]]); if (first && files.length > 1) await importFiles(files.slice(1)); return; }
  await importFiles(files);
}

// ─── Saving ───────────────────────────────────────────────────────────────────

async function withBusy(label, fn) {
  const p = progress(label);
  try { return await fn(f => p.set(f)); } finally { p.done(); }
}

/** Save back to the opened .mid file when we can; otherwise ask where. */
async function save() {
  const doc = state.active;
  if (!doc) return false;
  if (state.recording) stopRecording();
  const bytes = tools.midiBytes(doc);
  if (doc.fileHandle?.createWritable && /\.(mid|midi)$/i.test(doc.fileHandle.name || '')) {
    try {
      const w = await doc.fileHandle.createWritable();
      await w.write(bytes); await w.close();
      doc.markSaved();
      toast(t('Saved'), { kind: 'success', timeout: 1600 });
      return true;
    } catch (err) { if (err.name === 'AbortError') return false; console.warn(err); }
  }
  const name = `${tools.stem(doc.name)}.mid`;
  const handle = await saveBytesAs(bytes, name, 'audio/midi');
  if (handle === false) return false;
  if (handle) doc.fileHandle = handle;
  doc.name = handle?.name || name;
  doc.markSaved();
  return true;
}

async function saveAs() {
  const doc = state.active;
  if (!doc) return false;
  if (state.recording) stopRecording();
  const res = await tools.exportMidiTool({ title: 'Save as MIDI file' });
  if (!res) return false;
  if (res.handle) doc.fileHandle = res.handle;
  doc.name = res.handle?.name || res.name;
  doc.markSaved();
  return true;
}

async function exportAudio() {
  if (!state.active) return;
  try { await tools.exportAudioTool(); } catch (err) { console.error(err); toast(t('The audio could not be rendered: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); }
}

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveBytesAs(bytes, name, mime = 'application/octet-stream') {
  const ext = name.split('.').pop().toLowerCase();
  if (window.showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: ext.toUpperCase(), accept: { [mime]: [`.${ext}`] } }] });
      const w = await handle.createWritable();
      await w.write(bytes); await w.close();
      toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' });
      return handle;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    }
  }
  download(new Blob([bytes], { type: mime }), name);
  toast(t('Saved as {name}', { name }), { kind: 'success' });
  return null;
}

async function exportTracksZip() {
  const doc = state.active; if (!doc) return;
  const { zipSync } = await fflate();
  const entries = {};
  for (const tr of doc.tracks.filter(x => x.notes.length)) {
    const one = { ...doc.song, tracks: [tr] };
    entries[`${tools.stem(doc.name)} - ${tr.name.replace(/[\\/:*?"<>|]+/g, '-')}.mid`] = [ops.writeSMF(one, { format: 1 }), { level: 0 }];
  }
  if (!Object.keys(entries).length) { toast(t('There are no notes to export yet.'), { kind: 'warn' }); return; }
  const name = `${tools.stem(doc.name)} - tracks.zip`;
  download(new Blob([zipSync(entries)], { type: 'application/zip' }), name);
  toast(t('{n} files saved as {name}', { n: Object.keys(entries).length, name }), { kind: 'success' });
}

// ─── Transport ────────────────────────────────────────────────────────────────

function togglePlay() {
  if (!state.active) return;
  if (state.recording) { stopRecording(); return; }
  if (player.playing || player.waiting) player.pause(); else player.play();
}

function stop() {
  if (state.recording) { stopRecording(); return; }
  const was = player.playing;
  player.stop(true);
  if (!was) player.seek(state.active?.loop.enabled ? state.active.tickToSec(state.active.loop.startTick) : 0);
}

function toggleLoop() {
  const doc = state.active; if (!doc) return;
  doc.change(doc.loop.enabled ? 'Loop off' : 'Loop on', () => {
    if (!doc.loop.enabled && !(doc.loop.endTick > doc.loop.startTick)) {
      const bar = doc.ticksPerBar();
      const s = Math.floor(player.tick() / bar) * bar;
      doc.loop = { enabled: true, startTick: s, endTick: s + bar * 4 };
    } else doc.loop.enabled = !doc.loop.enabled;
  }, 'select');
  if (player.playing) player.resync();
}

function toggleMetronome() {
  state.metronome = !state.metronome;
  player.metronome = state.metronome;
  prefs('metronome', state.metronome);
  updateToolbar();
}

on('sounds', ({ busy, progress = 0, missing }) => {
  updateToolbar();
  if (busy) toastStatus(t('Loading the instruments… {n} %', { n: Math.round(progress * 100) }));
  else $('#statusMsg')?.classList.remove('show');
  if (missing) toast(t('Some instruments could not be loaded. The simple synthesizer plays instead.'), { kind: 'warn', timeout: 6000 });
});
function setSounds(studio) {
  sounds.setStudio(studio);
  player.resync();
}
on('transport', () => { state.playing = player.playing; updateToolbar(); });
on('playhead', sec => updateClock(sec));
on('toggleloop', toggleLoop);

// ─── Live input and recording ─────────────────────────────────────────────────

const rec = { pending: new Map(), before: null, trackId: null, count: 0 };

function onLiveNote(pitch, velocity, src) {
  const doc = state.active;
  const tr = doc?.activeTrack || { id: 'kbd', channel: 0, program: 0, muted: false };
  const key = `${src}${pitch}`;
  if (velocity > 0) {
    player.noteOn(key, tr, pitch, velocity);
    roll.lit.add(pitch);
    if (state.recording && doc) rec.pending.set(pitch, { tick: Math.max(0, Math.round(player.tick())), velocity });
  } else {
    player.noteOff(key);
    roll.lit.delete(pitch);
    const p = rec.pending.get(pitch);
    if (state.recording && doc && p) {
      rec.pending.delete(pitch);
      const end = Math.round(player.tick());
      doc.addNote(rec.trackId, { pitch, startTick: p.tick, durationTick: Math.max(doc.ppq / 32, end - p.tick), velocity: p.velocity });
      rec.count++;
      doc.live();
    }
  }
  roll.invalidate();
}

async function toggleRecord() {
  if (state.recording) return stopRecording();
  let doc = state.active;
  if (!doc) doc = newProject({});
  // A MIDI keyboard if there is one; the computer keyboard always works too
  let names = [];
  if (NoteInput.midiSupported) { try { names = await input.connectMidi(); } catch (err) { console.warn(err); } }
  if (!state.qwerty) { state.qwerty = true; updateToolbar(); }
  rec.before = doc.snapshot();
  rec.trackId = doc.activeTrack.id;
  rec.pending.clear();
  rec.count = 0;
  state.recording = true;
  player.recording = true;
  document.body.classList.add('recording');
  if (!player.playing) await player.play();
  updateToolbar();
  toast(names.length ? t('Recording from {device}. Press R or Space to stop.', { device: names[0] }) : t('Recording… Play the keys A to L on your keyboard. Press R or Space to stop.'), { timeout: 5000 });
}

function stopRecording() {
  if (!state.recording) return;
  const doc = state.active;
  // Close notes that are still held
  for (const [pitch, p] of rec.pending) doc.addNote(rec.trackId, { pitch, startTick: p.tick, durationTick: Math.max(doc.ppq / 32, Math.round(player.tick()) - p.tick), velocity: p.velocity });
  rec.pending.clear();
  state.recording = false;
  player.recording = false;
  document.body.classList.remove('recording');
  player.pause();
  input.releaseAll();
  player.allNotesOff();
  roll.lit.clear();
  doc.sortNotes();
  const n = (doc.track(rec.trackId)?.notes.length || 0) - (rec.before.tracks.find(x => x.id === rec.trackId)?.notes.length || 0);
  if (doc.commitFrom('Record', rec.before) && n > 0) toast(t('Recorded {n} notes.', { n }), { kind: 'success' });
  else toast(t('Nothing was recorded.'), { kind: 'warn' });
  updateToolbar();
}

async function connectMidiKeyboard() {
  if (!NoteInput.midiSupported) { toast(t('This browser has no Web MIDI. Use Chrome or Edge, or play with the computer keyboard.'), { kind: 'warn', timeout: 6000 }); return; }
  try {
    const names = await input.connectMidi();
    toast(names.length ? t('Connected: {device}', { device: names.join(', ') }) : t('No MIDI keyboard found. Plug one in and try again.'), { kind: names.length ? 'success' : 'warn', timeout: 5000 });
  } catch (err) { toast(t('MIDI access was blocked: {msg}', { msg: err.message }), { kind: 'error' }); }
}

function toggleQwerty() {
  state.qwerty = !state.qwerty;
  if (!state.qwerty) { input.releaseAll(); player.allNotesOff(); roll.lit.clear(); roll.invalidate(); }
  else toast(t('Computer keyboard piano on: A W S E D F T G Y H U J K. Z and X change the octave.'), { timeout: 5000 });
  updateToolbar();
}

on('mididevices', names => { midiNames = names; renderStatus(); });
on('kbdoctave', () => renderStatus());
let midiNames = [];

// ─── Editing actions ──────────────────────────────────────────────────────────

const docOrNull = () => state.active;
const hasSel = () => !!state.active?.selectedNoteIds.length;
let clipboard = null;

function transformTarget(scope) {
  const doc = state.active;
  if (scope === 'all') return doc.tracks.filter(x => !ops.isDrumTrack(x)).flatMap(x => x.notes);
  if (scope === 'track') return doc.activeTrack.notes;
  return doc.targetNotes().notes;
}

Object.assign(actions, {
  newFromTemplate,

  quantize({ grid = state.active?.gridSnap !== 'off' ? state.active.gridSnap : state.opts.quantize.grid, strength = state.opts.quantize.strength, ends = state.opts.quantize.ends, swing = state.opts.quantize.swing } = {}) {
    const doc = docOrNull(); if (!doc) return;
    const notes = doc.targetNotes().notes;
    if (!notes.length) { toast(t('There are no notes on this track yet.'), { kind: 'warn' }); return; }
    const g = ops.gridTicks(grid, doc.ppq);
    doc.change('Quantize', () => doc.applyNotes(ops.quantize(notes, g, { strength: strength / 100, ends, swing: swing / 100 })));
    toastStatus(t('Quantized {n} notes to {grid}.', { n: notes.length, grid }));
  },

  humanize(o = state.opts.humanize) {
    const doc = docOrNull(); if (!doc) return;
    const notes = doc.targetNotes().notes;
    if (!notes.length) return;
    doc.change('Humanize', () => doc.applyNotes(ops.humanize(notes, { ...o, seed: (Date.now() & 0xffff) + 1 })));
    toastStatus(t('Humanized {n} notes.', { n: notes.length }));
  },

  transpose(semis, scope) {
    const doc = docOrNull(); if (!doc || !semis) return;
    const notes = transformTarget(scope);
    if (!notes.length) return;
    doc.change('Transpose', () => doc.applyNotes(ops.transpose(notes, semis)));
    toastStatus(t('Transposed by {n} semitones.', { n: semis > 0 ? `+${semis}` : semis }));
  },

  snapToScale() {
    const doc = docOrNull(); const sc = state.opts.scale;
    if (!doc || sc.name === 'off') return;
    const notes = doc.targetNotes().notes;
    doc.change('Move notes into the scale', () => doc.applyNotes(ops.snapToScale(notes, sc.root, sc.name)));
  },

  deleteNotes() {
    const doc = docOrNull(); if (!doc || !hasSel()) return;
    const n = doc.selectedNoteIds.length;
    doc.change(n > 1 ? 'Delete notes' : 'Delete note', () => doc.removeNotes(doc.selectedNoteIds));
  },

  duplicate() {
    const doc = docOrNull(); if (!doc || !hasSel()) return;
    const notes = doc.selectedNotes;
    const tr = doc.trackOfNote(notes[0].id);
    const a = Math.min(...notes.map(n => n.startTick)), b = Math.max(...notes.map(n => n.startTick + n.durationTick));
    const bar = doc.ticksPerBar(a);
    const span = Math.max(doc.grid || 1, Math.ceil((b - a) / (doc.grid || 1)) * (doc.grid || 1));
    const shift = span % bar === 0 || span > bar / 2 ? Math.ceil(span / bar) * bar : span;
    doc.change('Duplicate notes', () => { doc.selectedNoteIds = notes.map(n => doc.addNote(tr.id, { ...n, id: undefined, startTick: n.startTick + shift }).id); doc.sortNotes(); });
  },

  selectAll() {
    const doc = docOrNull(); if (!doc?.activeTrack) return;
    doc.select(doc.activeTrack.notes.map(n => n.id));
  },

  selectNone() { state.active?.select([]); },

  nudge(dPitch, dTick) {
    const doc = docOrNull(); if (!doc || !hasSel()) return false;
    const notes = doc.selectedNotes;
    if (dTick < 0) dTick = Math.max(dTick, -Math.min(...notes.map(n => n.startTick)));
    if (dPitch) dPitch = Math.max(-Math.min(...notes.map(n => n.pitch)), Math.min(127 - Math.max(...notes.map(n => n.pitch)), dPitch));
    if (!dPitch && !dTick) return true;
    doc.change(dPitch ? 'Transpose' : 'Move notes', () => { for (const n of doc.selectedNotes) { n.pitch += dPitch; n.startTick += dTick; } doc.sortNotes(); });
    const first = doc.selectedNotes[0];
    if (dPitch && first) player.preview(doc.trackOfNote(first.id), first.pitch, first.velocity, 0.2);
    if (first) roll.scrollToNote(first);
    return true;
  },

  loopSelection() {
    const doc = docOrNull(); if (!doc) return;
    const notes = doc.selectedNotes;
    const bar = doc.ticksPerBar();
    let s, e;
    if (notes.length) { s = Math.floor(Math.min(...notes.map(n => n.startTick)) / bar) * bar; e = Math.ceil(Math.max(...notes.map(n => n.startTick + n.durationTick)) / bar) * bar; }
    else { s = Math.floor(player.tick() / bar) * bar; e = s + bar; }
    doc.change('Set loop', () => { doc.loop = { enabled: true, startTick: s, endTick: Math.max(e, s + bar) }; }, 'select');
    player.seek(doc.tickToSec(s));
  },

  insertChord(root, type, beats = 4, at = null) {
    const doc = docOrNull(); if (!doc) return;
    const tr = doc.activeTrack;
    if (ops.isDrumTrack(tr)) { toast(t('Chords need a melodic track. Pick a piano or synth track first.'), { kind: 'warn' }); return; }
    const start = at ?? doc.snapDown(player.tick(), doc.grid || doc.ppq);
    const len = doc.ticksPerBeat() * beats;
    doc.change('Insert chord', () => {
      doc.selectedNoteIds = ops.CHORDS[type].map(iv => doc.addNote(tr.id, { pitch: root + iv, startTick: start, durationTick: len - Math.round(doc.ppq / 32), velocity: 88 }).id);
      doc.sortNotes();
    });
    for (const iv of ops.CHORDS[type]) player.preview(tr, root + iv, 80, 0.6);
    player.seek(doc.tickToSec(start + len));
    roll.scrollToTick(start);
  },

  insertProgression(pg, root, beats = 4) {
    const doc = docOrNull(); if (!doc) return;
    const tr = doc.activeTrack;
    if (ops.isDrumTrack(tr)) { toast(t('Chords need a melodic track. Pick a piano or synth track first.'), { kind: 'warn' }); return; }
    const start = doc.snapDown(player.tick(), doc.grid || doc.ppq);
    const len = doc.ticksPerBeat() * beats;
    doc.change('Insert chords', () => {
      const ids = [];
      pg.steps.forEach(([deg, type], i) => { for (const iv of ops.CHORDS[type]) ids.push(doc.addNote(tr.id, { pitch: root + deg + iv - (deg > 6 ? 12 : 0), startTick: start + i * len, durationTick: len - Math.round(doc.ppq / 32), velocity: 84 }).id); });
      doc.selectedNoteIds = ids;
      doc.sortNotes();
    });
    player.seek(doc.tickToSec(start));
    roll.scrollToTick(start);
  },

  /** A drum pattern from the playhead's bar on, on the drum track (a new one if the song has none). */
  insertDrums(id, bars = 2) {
    const doc = docOrNull(); if (!doc) return;
    const pattern = DRUM_PATTERNS.find(p => p.id === id);
    let tr = ops.isDrumTrack(doc.activeTrack) ? doc.activeTrack : doc.tracks.find(x => ops.isDrumTrack(x));
    const bar = pattern.beats ? pattern.beats * doc.ppq : doc.ticksPerBar(), start = Math.floor(player.tick() / doc.ticksPerBar()) * doc.ticksPerBar();
    doc.change('Insert drum pattern', () => {
      tr ||= doc.newTrack(t('Drums'), { channel: ops.DRUM_CH });
      doc.activeTrackId = tr.id;
      const notes = drumNotes(pattern, { start, beats: bar * bars / doc.ppq, ppq: doc.ppq });
      const taken = new Set(tr.notes.map(n => `${n.pitch}:${n.startTick}`));
      doc.selectedNoteIds = notes.filter(n => !taken.has(`${n.pitch}:${n.startTick}`)).map(n => doc.addNote(tr.id, n).id);
      doc.sortNotes();
    });
    player.seek(doc.tickToSec(start));
    roll.scrollToTick(start);
    if (doc.selectedNotes[0]) roll.scrollToNote(doc.selectedNotes.find(n => n.pitch < 40) || doc.selectedNotes[0]);
  },

  splitByPitch(at) {
    const doc = docOrNull(); const tr = doc?.activeTrack; if (!tr) return;
    doc.change('Split track', () => {
      const low = doc.newTrack(`${tr.name} (${t('left hand')})`, { program: tr.program, volume: tr.volume, pan: tr.pan });
      low.notes = tr.notes.filter(n => n.pitch < at);
      tr.notes = tr.notes.filter(n => n.pitch >= at);
      tr.name = `${tr.name} (${t('right hand')})`;
      doc.tracks.splice(doc.tracks.indexOf(low), 1);
      doc.tracks.splice(doc.trackIndex(tr.id) + 1, 0, low);
    });
    toast(t('Split into two tracks.'), { kind: 'success' });
  },

  splitDrums() {
    const doc = docOrNull(); const tr = doc?.activeTrack; if (!tr || !ops.isDrumTrack(tr)) return;
    const keys = [...new Set(tr.notes.map(n => n.pitch))].sort((a, b) => a - b);
    if (keys.length < 2) { toast(t('This drum track uses only one sound.')); return; }
    doc.change('Split drums', () => {
      const i = doc.trackIndex(tr.id);
      const made = keys.map(k => {
        const x = doc.newTrack(ops.GM_DRUMS[k] || ops.noteName(k), { channel: ops.DRUM_CH, volume: tr.volume, pan: tr.pan });
        x.notes = tr.notes.filter(n => n.pitch === k);
        return x;
      });
      doc.tracks = doc.tracks.filter(x => !made.includes(x) && x.id !== tr.id);
      doc.tracks.splice(i, 0, ...made);
      doc.activeTrackId = made[0].id;
    });
    toast(t('{n} drum tracks created.', { n: keys.length }), { kind: 'success' });
  },

  mergeTracks(ids) {
    const doc = docOrNull(); if (!doc || ids.length < 2) return;
    doc.change('Merge tracks', () => {
      const [first, ...rest] = ids.map(id => doc.track(id));
      for (const x of rest) { first.notes.push(...x.notes); first.cc.push(...x.cc); (first.events ||= []).push(...(x.events || [])); }
      first.cc.sort((a, b) => a.tick - b.tick);
      first.events?.sort((a, b) => a.tick - b.tick);
      doc.tracks = doc.tracks.filter(x => !rest.includes(x));
      doc.activeTrackId = first.id;
      doc.sortNotes();
    });
    toast(t('{n} tracks merged.', { n: ids.length }), { kind: 'success' });
  },

  gotoEvent(r) {
    const doc = docOrNull(); if (!doc) return;
    if (r.trackId && r.trackId !== doc.activeTrackId) setActiveTrack(r.trackId);
    if (r.noteId) { doc.select([r.noteId]); const n = doc.note(r.noteId); if (n) roll.scrollToNote(n); }
    else roll.scrollToTick(r.tick);
    player.seek(doc.tickToSec(r.tick));
    if (isMobile()) closeSheets();
  },

  run: name => runTool(name),
});

function copyNotes(cut = false) {
  const doc = docOrNull(); if (!doc || !hasSel()) return false;
  const notes = doc.selectedNotes;
  const a = Math.min(...notes.map(n => n.startTick));
  clipboard = { ppq: doc.ppq, notes: notes.map(n => ({ ...n, startTick: n.startTick - a })) };
  if (cut) doc.change('Cut', () => doc.removeNotes(doc.selectedNoteIds));
  else toastStatus(t('{n} notes copied', { n: notes.length }));
  return true;
}

function paste() {
  const doc = docOrNull(); if (!doc || !clipboard || !doc.activeTrack) return false;
  const k = doc.ppq / clipboard.ppq;
  const at = doc.snapDown(player.tick(), doc.grid || 1);
  const tr = doc.activeTrack;
  doc.change('Paste', () => {
    doc.selectedNoteIds = clipboard.notes.map(n => doc.addNote(tr.id, { pitch: n.pitch, velocity: n.velocity, startTick: at + n.startTick * k, durationTick: n.durationTick * k }).id);
    doc.sortNotes();
  });
  const end = Math.max(...doc.selectedNotes.map(n => n.startTick + n.durationTick));
  player.seek(doc.tickToSec(end));
  roll.scrollToTick(at);
  return true;
}

// ─── Tracks ───────────────────────────────────────────────────────────────────

function setActiveTrack(id) {
  const doc = docOrNull(); if (!doc?.track(id)) return;
  if (doc.activeTrackId === id) return;
  const wasDrums = ops.isDrumTrack(doc.activeTrack);
  doc.activeTrackId = id;
  doc.selectedNoteIds = doc.selectedNoteIds.filter(nid => doc.track(id).notes.some(n => n.id === nid));
  doc.touch('select');
  sounds.prepareTrack(doc.activeTrack);
  if (wasDrums !== ops.isDrumTrack(doc.activeTrack)) roll.centerPitch();
  roll.invalidate();
}
on('activetrack', setActiveTrack);
on('mixer', () => player.mixer?.update(state.active?.tracks || [], player.tick()));

on('trackcmd', ({ id, cmd }) => {
  const doc = docOrNull(); if (!doc) return;
  if (cmd === 'add' || cmd === 'addDrums') {
    let tr;
    doc.change('Add track', () => {
      tr = cmd === 'addDrums' ? doc.newTrack(t('Drums'), { channel: ops.DRUM_CH }) : doc.newTrack(t('Track {n}', { n: doc.tracks.length + 1 }));
      doc.activeTrackId = tr.id;
      doc.selectedNoteIds = [];
    });
    roll.centerPitch();
    return;
  }
  const tr = doc.track(id); if (!tr) return;
  if (cmd === 'mute') doc.change(tr.muted ? 'Unmute' : 'Mute', () => { doc.track(id).muted = !tr.muted; });
  if (cmd === 'solo') doc.change('Solo', () => { doc.track(id).solo = !tr.solo; });
  if (cmd === 'delete') {
    if (doc.tracks.length === 1) { toast(t('A song needs at least one track.'), { kind: 'warn' }); return; }
    doc.change('Delete track', () => {
      doc.selectedNoteIds = doc.selectedNoteIds.filter(nid => !tr.notes.some(n => n.id === nid));
      doc.tracks = doc.tracks.filter(x => x.id !== id);
      if (doc.activeTrackId === id) doc.activeTrackId = doc.tracks[0].id;
    });
  }
  if (cmd === 'up' || cmd === 'down') {
    const i = doc.trackIndex(id), j = i + (cmd === 'up' ? -1 : 1);
    if (j < 0 || j >= doc.tracks.length) return;
    doc.change('Move track', () => { [doc.tracks[i], doc.tracks[j]] = [doc.tracks[j], doc.tracks[i]]; });
  }
  if (cmd === 'duplicate') {
    doc.change('Duplicate track', () => {
      const copy = { ...structuredClone(tr), id: uid('t'), name: `${tr.name} 2` };
      copy.notes = copy.notes.map(n => ({ ...n, id: uid('n') }));
      doc.tracks.splice(doc.trackIndex(id) + 1, 0, copy);
      doc.activeTrackId = copy.id;
    });
  }
  if (cmd === 'clear') doc.change('Clear track', () => { const x = doc.track(id); doc.selectedNoteIds = []; x.notes = []; x.cc = []; x.events = []; });
  if (cmd === 'rename') {
    sidebar.show('tracks');
    if (isMobile()) document.body.classList.add('side-open');
    requestAnimationFrame(() => { const n = document.querySelector(`.track-card[data-id="${id}"] .tc-name`); n?.focus(); n?.select(); });
  }
});

on('trackmenu', ({ id, x, y }) => {
  const doc = docOrNull(); const tr = doc?.track(id); if (!tr) return;
  const i = doc.trackIndex(id);
  showMenu([
    { label: 'Rename…', action: () => emit('trackcmd', { id, cmd: 'rename' }) },
    { label: tr.muted ? 'Unmute' : 'Mute', icon: 'mute', action: () => emit('trackcmd', { id, cmd: 'mute' }) },
    { label: 'Solo', icon: 'headphones', checked: tr.solo, action: () => emit('trackcmd', { id, cmd: 'solo' }) },
    '-',
    { label: 'Move up', icon: 'chevronUp', disabled: i === 0, action: () => emit('trackcmd', { id, cmd: 'up' }) },
    { label: 'Move down', icon: 'chevronDown', disabled: i === doc.tracks.length - 1, action: () => emit('trackcmd', { id, cmd: 'down' }) },
    { label: 'Duplicate track', icon: 'duplicate', action: () => emit('trackcmd', { id, cmd: 'duplicate' }) },
    { label: 'Clear notes', icon: 'eraser', disabled: !tr.notes.length, action: () => emit('trackcmd', { id, cmd: 'clear' }) },
    '-',
    { label: 'Delete track', icon: 'trash', disabled: doc.tracks.length < 2, action: () => emit('trackcmd', { id, cmd: 'delete' }) },
  ], x, y);
});

// ─── Tools ────────────────────────────────────────────────────────────────────

function chooseTool(name) {
  if (!state.active) return;
  setTool(name);
}

async function runTool(name) {
  if (!state.active && !['new', 'merge'].includes(name)) return;
  const map = {
    new: tools.newProjectTool, quantize: () => tools.quantizeTool('quantize'), humanize: () => tools.quantizeTool('humanize'),
    transpose: tools.transposeTempoTool, splitMerge: tools.splitMergeTool, wav: exportAudio, midi: saveAs, info: tools.songInfoTool, merge: mergeFilesDialog,
  };
  try { await map[name]?.(); } catch (err) {
    console.error(err);
    toast(t('Something went wrong: {msg}', { msg: err.message || String(err) }), { kind: 'error', timeout: 8000 });
  }
}

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() {
  const doc = state.active; if (!doc) return;
  const label = doc.undo();
  if (label) toastStatus(t('Undo: {what}', { what: t(label) }));
}

function redo() {
  const doc = state.active; if (!doc) return;
  const label = doc.redo();
  if (label) toastStatus(t('Redo: {what}', { what: t(label) }));
}

let statusTimer = 0;
function toastStatus(text) {
  const s = $('#statusMsg');
  if (!s) return;
  s.textContent = text;
  s.classList.add('show');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => s.classList.remove('show'), 2500);
}

// ─── Menus ────────────────────────────────────────────────────────────────────

const noDoc = () => !state.active;
const noSel = () => !hasSel();
const GRIDS = [['1/4', '1/4'], ['1/8', '1/8'], ['1/16', '1/16'], ['1/32', '1/32'], ['1/8T', '1/8 triplet'], ['1/16T', '1/16 triplet'], ['off', 'Off']];
function setGrid(v) { const doc = state.active; if (!doc) return; doc.gridSnap = v; doc.touch('select'); }

function menus() {
  return [
    ['File', [
      { label: 'New project…', icon: 'filePlus', key: 'Mod+Alt+N', action: () => runTool('new') },
      { label: 'New from template', icon: 'template', submenu: TEMPLATES.map(tp => ({ label: tp.name, icon: tp.icon, action: () => newFromTemplate(tp.id) })) },
      { label: 'Drum & beat maker', icon: 'drum', action: drumMaker },
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      { label: 'Merge MIDI files…', icon: 'mergeTracks', action: () => runTool('merge') },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as MIDI…', key: 'Mod+Shift+S', action: saveAs, disabled: noDoc },
      { label: 'Export as MP3 or WAV…', icon: 'download', key: 'Mod+E', action: exportAudio, disabled: noDoc },
      { label: 'Export each track as MIDI (ZIP)', icon: 'download', action: exportTracksZip, disabled: noDoc },
      ...pdfPrintItems(),
      '-',
      { label: 'Song info…', icon: 'info', key: 'Mod+Alt+I', action: () => runTool('info'), disabled: noDoc },
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      { label: 'Cut', icon: 'scissors', key: 'Mod+X', action: () => copyNotes(true), disabled: noSel },
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copyNotes(), disabled: noSel },
      { label: 'Paste at playhead', key: 'Mod+V', action: paste, disabled: () => !clipboard || noDoc() },
      { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: actions.duplicate, disabled: noSel },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: actions.deleteNotes, disabled: noSel },
      '-',
      { label: 'Select all notes', key: 'Mod+A', action: actions.selectAll, disabled: noDoc },
      { label: 'Select none', action: actions.selectNone, disabled: noSel },
      '-',
      { label: 'Snap to grid', icon: 'grid', submenu: GRIDS.map(([v, l]) => ({ label: l, checked: () => state.active?.gridSnap === v, action: () => setGrid(v) })), disabled: noDoc },
      { label: 'Language', icon: 'globe', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => roll.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => roll.zoomStep(-1), disabled: noDoc },
      { label: 'Fit song', icon: 'fitWidth', key: 'Mod+0', action: () => roll.fit(), disabled: noDoc },
      { label: 'Taller rows', action: () => roll.zoomY(1.25), disabled: noDoc },
      { label: 'Shorter rows', action: () => roll.zoomY(0.8), disabled: noDoc },
      '-',
      { label: 'Velocity / controller lane', icon: 'velocity', checked: () => roll.showLane, action: toggleLane },
      { label: 'Lane shows', submenu: laneItems() },
      { label: 'Follow playhead', checked: () => roll.followPlayhead, action: () => { roll.followPlayhead = !roll.followPlayhead; } },
      '-',
      { label: 'Sidebar', icon: 'panelLeft', key: 'F4', action: toggleSidebar, checked: () => !document.body.classList.contains('side-collapsed') },
      { label: 'Properties panel', icon: 'panelRight', key: 'F6', action: toggleInspector, checked: () => !document.body.classList.contains('insp-collapsed') },
      '-',
      { label: 'Theme', icon: 'palette', submenu: [
        { label: 'Light', checked: () => getTheme() === 'light', action: () => applyTheme('light') },
        { label: 'Dark', checked: () => getTheme() === 'dark', action: () => applyTheme('dark') },
        { label: 'Same as system', checked: () => getTheme() === 'system', action: () => applyTheme('system') },
      ] },
      { label: 'Full screen', icon: 'fullscreen', key: 'F11', action: toggleFullscreen },
    ]],
    ['Play', [
      { label: player.playing ? 'Pause' : 'Play', icon: player.playing ? 'pause' : 'play', key: 'Space', action: togglePlay, disabled: noDoc },
      { label: 'Stop', icon: 'stop', key: 'Enter', action: stop, disabled: noDoc },
      { label: state.recording ? 'Stop recording' : 'Record', icon: 'record', key: 'R', action: toggleRecord },
      { label: 'Loop', icon: 'loop', key: 'L', checked: () => !!state.active?.loop.enabled, action: toggleLoop, disabled: noDoc },
      { label: 'Loop selected notes', icon: 'loop', action: actions.loopSelection, disabled: noDoc },
      { label: 'Metronome', icon: 'metronome', key: 'K', checked: () => state.metronome, action: toggleMetronome },
      { label: 'Instruments', icon: 'piano', submenu: [
        { label: 'Studio instruments', checked: () => sounds.studio, action: () => setSounds(true) },
        { label: 'Simple synthesizer', checked: () => !sounds.studio, action: () => setSounds(false) },
      ] },
      '-',
      { label: 'Go to start', icon: 'toStart', key: 'Home', action: () => player.seek(0), disabled: noDoc },
      { label: 'Go to end', icon: 'toEnd', key: 'End', action: () => player.seek(state.active.duration), disabled: noDoc },
      '-',
      { label: 'Computer keyboard piano', icon: 'keyboard', key: 'Mod+K', checked: () => state.qwerty, action: toggleQwerty },
      { label: 'Connect MIDI keyboard…', icon: 'midi', action: connectMidiKeyboard },
    ]],
    ['Notes', [
      { label: 'Quantize to grid', icon: 'quantize', key: 'Q', action: () => actions.quantize(), disabled: noDoc },
      { label: 'Quantize & humanize…', icon: 'humanize', key: 'Mod+Shift+Q', action: () => runTool('quantize'), disabled: noDoc },
      { label: 'Humanize', icon: 'humanize', action: () => actions.humanize(), disabled: noDoc },
      '-',
      { label: 'Semitone up', icon: 'chevronUp', key: '↑', action: () => actions.transpose(1), disabled: noDoc },
      { label: 'Semitone down', icon: 'chevronDown', key: '↓', action: () => actions.transpose(-1), disabled: noDoc },
      { label: 'Octave up', key: 'Shift+↑', action: () => actions.transpose(12), disabled: noDoc },
      { label: 'Octave down', key: 'Shift+↓', action: () => actions.transpose(-12), disabled: noDoc },
      { label: 'Transpose & change tempo…', icon: 'transpose', key: 'Mod+Shift+T', action: () => runTool('transpose'), disabled: noDoc },
      '-',
      { label: 'Velocity', icon: 'velocity', disabled: noDoc, submenu: [
        { label: 'Softer (−10)', action: () => velocityBy(-10) }, { label: 'Louder (+10)', action: () => velocityBy(10) },
        { label: 'All to 100', action: () => velocitySet(100) }, { label: 'All to 64', action: () => velocitySet(64) }] },
      { label: 'Move notes into the scale', action: actions.snapToScale, disabled: () => noDoc() || state.opts.scale.name === 'off' },
    ]],
    ['Tracks', [
      { label: 'Add track', icon: 'addTrack', key: 'Mod+Shift+N', action: () => emit('trackcmd', { cmd: 'add' }), disabled: noDoc },
      { label: 'Add drum track', icon: 'drum', action: () => emit('trackcmd', { cmd: 'addDrums' }), disabled: noDoc },
      { label: 'Split / merge tracks…', icon: 'splitTracks', action: () => runTool('splitMerge'), disabled: noDoc },
      '-',
      ...(state.active ? state.active.tracks.slice(0, 16).map(tr => ({ label: tr.name, raw: true, checked: tr.id === state.active.activeTrackId, action: () => setActiveTrack(tr.id) })) : []),
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About MIDI Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}

function laneItems() {
  return [{ label: 'Velocity', checked: () => state.lane === 'velocity', action: () => setLane('velocity') },
    ...Object.entries(CC_NAMES).map(([cc, name]) => ({ label: name, checked: () => state.lane === cc, action: () => setLane(cc) }))];
}
function setLane(v) { state.lane = v; if (!roll.showLane) toggleLane(); roll.invalidate(); }
function toggleLane() { roll.showLane = !roll.showLane; prefs('lane', roll.showLane); roll.clampScroll(); roll.invalidate(); }
on('lanemenu', ({ x, y }) => showMenu(laneItems(), x, y));

function velocityBy(d) {
  const doc = state.active; const ns = doc.targetNotes().notes;
  doc.change('Change velocity', () => doc.applyNotes(ns.map(n => ({ ...n, velocity: Math.max(1, Math.min(127, n.velocity + d)) }))));
}
function velocitySet(v) {
  const doc = state.active; const ns = doc.targetNotes().notes;
  doc.change('Change velocity', () => doc.applyNotes(ns.map(n => ({ ...n, velocity: v }))));
}

function buildMenubar() {
  const mb = $('#menuBtn');
  if (!mb.firstChild) {
    mb.innerHTML = icon('menu', 20);
    mb.setAttribute('aria-label', t('Menu'));
    mb.addEventListener('click', () => {
      closeSheets();
      const r = mb.getBoundingClientRect();
      showMenu(menus().map(([label, items]) => ({ label, submenu: items })), r.left, r.bottom + 2);
    });
  }
  const bar = $('#menubar');
  bar.replaceChildren(...menus().map(([label], k) => {
    const b = el('button.menubar-item', { role: 'menuitem', 'data-menu-trigger': '' }, t(label));
    const open = () => {
      const r = b.getBoundingClientRect();
      bar.querySelectorAll('.open').forEach(n => n.classList.remove('open'));
      showMenu(menus()[k][1], r.left, r.bottom + 2, { onClose: () => b.classList.remove('open') });
      b.classList.add('open');
    };
    b.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (b.classList.contains('open')) { closeMenus(); return; }
      open();
    });
    b.addEventListener('pointerenter', () => { if (bar.querySelector('.open') && !b.classList.contains('open')) open(); });
    return b;
  }));
}

function recentMenuItems() {
  return recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'midiFile', action: () => openRecent(r) }));
}

// ─── Toolbar ──────────────────────────────────────────────────────────────────

const TOOLBAR = [
  { id: 'sidebar', icon: 'panelLeft', tip: 'Sidebar', run: () => toggleSidebar(), mobile: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { tool: 'select', icon: 'select', tip: 'Select', key: 'V' },
  { tool: 'draw', icon: 'pencil', tip: 'Draw notes', key: 'B' },
  { tool: 'erase', icon: 'eraser', tip: 'Erase', key: 'E' },
  { tool: 'hand', icon: 'hand', tip: 'Hand', key: 'H' },
  '|',
  { id: 'toStart', icon: 'toStart', tip: 'Go to start', key: 'Home', run: () => player.seek(0) },
  { id: 'play', icon: 'play', tip: 'Play / pause', key: 'Space', run: togglePlay, cls: 'transport' },
  { id: 'stop', icon: 'stop', tip: 'Stop', key: 'Enter', run: stop },
  { id: 'record', icon: 'record', tip: 'Record', key: 'R', run: toggleRecord, always: true, cls: 'rec' },
  { id: 'loop', icon: 'loop', tip: 'Loop', key: 'L', run: toggleLoop },
  { id: 'metronome', icon: 'metronome', tip: 'Metronome', key: 'K', run: toggleMetronome, always: true },
  'clock',
  '|',
  { id: 'qwerty', icon: 'keyboard', tip: 'Computer keyboard piano', key: 'Mod+K', run: toggleQwerty, always: true },
  { id: 'quantize', icon: 'quantize', tip: 'Quantize to grid', key: 'Q', run: () => actions.quantize(), label: 'Quantize' },
  '~',
  { id: 'notes', icon: 'wand', tip: 'Note tools', menu: () => menus().find(m => m[0] === 'Notes')[1], label: 'Notes' },
  { id: 'wav', icon: 'download', tip: 'Export as MP3 or WAV', key: 'Mod+E', run: exportAudio, label: 'Audio' },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: toggleInspector },
];

function buildToolbar() {
  const bar = $('#toolbar');
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only.m-first')); continue; }
    if (item === 'clock') { nodes.push(buildLcd()); continue; }
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, dataset: { id: item.id || '', tool: item.tool || '' } });
    b.innerHTML = icon(item.icon, 20);
    if (item.cls) b.classList.add(item.cls);
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    if (item.menu) { b.classList.add('has-menu'); b.append(el('span.tb-caret', { html: icon('chevronDown', 10) })); b.dataset.menuTrigger = ''; }
    b.addEventListener('click', () => {
      if (!state.active && !item.always) return;
      if (item.menu) { const r = b.getBoundingClientRect(); showMenu(item.menu(), r.left, r.bottom + 4); return; }
      if (item.tool) chooseTool(item.tool === state.tool && item.tool !== 'select' ? 'select' : item.tool);
      else item.run?.();
    });
    nodes.push(b);
  }
  bar.replaceChildren(...nodes);
  updateToolbar();
}

/** Position display plus tempo and time signature fields. */
function buildLcd() {
  const bpm = el('input.lcd-bpm', { id: 'bpmIn', type: 'number', min: 20, max: 300, step: 1, 'aria-label': t('Tempo (BPM)'), 'data-tip': 'Tempo (BPM)' });
  bpm.addEventListener('change', () => {
    const doc = state.active; if (!doc) return;
    const v = Math.max(20, Math.min(300, +bpm.value || doc.bpmAt(0)));
    doc.change('Change tempo', () => doc.setTempo(v, 0));
  });
  bpm.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') bpm.blur(); });
  const sig = el('select.lcd-sig', { id: 'sigIn', 'aria-label': t('Time signature'), 'data-tip': 'Time signature' },
    ...['2/4', '3/4', '4/4', '5/4', '6/8', '7/8', '9/8', '12/8'].map(s => el('option', { value: s }, s)));
  sig.addEventListener('change', () => {
    const doc = state.active; if (!doc) return;
    const [n, d] = sig.value.split('/').map(Number);
    doc.change('Change time signature', () => doc.setTimeSignature(n, d, 0));
  });
  return el('div.lcd', { id: 'lcd' },
    el('div.lcd-pos', { 'data-tip': 'Position (bar:beat:tick)' }, el('span.lcd-bbt', { id: 'lcdBbt' }, '1:1:000'), el('span.lcd-time', { id: 'lcdTime' }, '0:00.0')),
    el('label.lcd-field', bpm, el('span', 'BPM')),
    el('label.lcd-field', sig));
}

function updateToolbar() {
  const doc = state.active;
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const tool = b.dataset.tool, id = b.dataset.id;
    b.disabled = !doc && !['open', 'record', 'metronome', 'qwerty', 'sidebar', 'inspector'].includes(id);
    if (tool) { b.classList.toggle('on', state.tool === tool); b.setAttribute('aria-pressed', String(state.tool === tool)); }
    if (id === 'undo') b.disabled = !doc?.canUndo;
    if (id === 'redo') b.disabled = !doc?.canRedo;
    if (id === 'play') { const svg = b.querySelector('svg'); const want = player.playing || player.waiting ? 'pause' : 'play'; if (b.dataset.ic !== want) { svg.outerHTML = icon(want, 20); b.dataset.ic = want; } b.classList.toggle('on', player.playing); b.classList.toggle('waiting', !!player.waiting); }
    if (id === 'record') b.classList.toggle('on', state.recording);
    if (id === 'loop') b.classList.toggle('on', !!doc?.loop.enabled);
    if (id === 'metronome') b.classList.toggle('on', state.metronome);
    if (id === 'qwerty') b.classList.toggle('on', state.qwerty);
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
  const bpm = $('#bpmIn'), sig = $('#sigIn');
  if (bpm && document.activeElement !== bpm) { bpm.value = doc ? Math.round(doc.bpmAt(0) * 100) / 100 : 120; bpm.disabled = !doc; }
  if (sig) {
    const s = doc ? `${doc.timeSignatures[0].num}/${doc.timeSignatures[0].den}` : '4/4';
    if (![...sig.options].some(o => o.value === s)) sig.append(el('option', { value: s }, s));
    sig.value = s; sig.disabled = !doc;
  }
}

on('tool', updateToolbar);
on('layout', () => requestAnimationFrame(() => roll.resize()));

function updateClock(sec) {
  const doc = state.active;
  const s = sec ?? player.time();
  const n = $('#lcdTime'), b = $('#lcdBbt');
  if (n) n.textContent = fmtTime(s);
  if (b && doc) b.textContent = doc.bbt(Math.max(0, Math.round(doc.secToTick(s))));
}

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const zoomVal = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' });
  zoomVal.addEventListener('click', () => {
    const r = zoomVal.getBoundingClientRect();
    showMenu([
      { label: 'Fit song', icon: 'fitWidth', action: () => roll.fit() },
      '-',
      ...[[1, '1 bar'], [4, '4 bars'], [8, '8 bars'], [16, '16 bars'], [32, '32 bars']].map(([n, l]) => ({ label: t('{len} visible', { len: t(l) }), raw: true, action: () => { roll.pxPerTick = roll.gridW / (state.active.ticksPerBar() * n); roll.clampScroll(); emit('zoom'); roll.invalidate(); } })),
    ], r.left, r.top - 8 - 200);
  });
  const gridBtn = el('button.zoom-val.sb-grid', { id: 'sbGrid', 'data-menu-trigger': '', 'data-tip': 'Snap to grid' });
  gridBtn.addEventListener('click', () => { const r = gridBtn.getBoundingClientRect(); showMenu(GRIDS.map(([v, l]) => ({ label: l, checked: () => state.active?.gridSnap === v, action: () => setGrid(v) })), r.left, r.top - 8 - 220); });
  $('#statusbar').replaceChildren(
    el('div.sb-group.sb-pos', el('span', { html: icon('piano', 14) }), el('span', { id: 'sbPos' })),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('div.sb-rate', { id: 'sbInput' }),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group',
      el('span.sb-label', { html: icon('grid', 14) }), gridBtn,
      el('div.tb-sep'),
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', html: icon('zoomOut', 16), onclick: () => roll.zoomStep(-1) }),
      zoomVal,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', html: icon('zoomIn', 16), onclick: () => roll.zoomStep(1) }),
      el('div.tb-sep'),
      el('button.icon-btn.sm', { id: 'fitW', 'data-tip': 'Fit song', 'data-key': 'Mod+0', html: icon('fitWidth', 16), onclick: () => roll.fit() })),
  );
}

function renderStatus() {
  const doc = state.active;
  document.body.classList.toggle('no-doc', !doc);
  if (!$('#zoomVal')) return;
  if (!doc) { $('#zoomVal').textContent = ''; $('#sbPos').textContent = ''; $('#sbInput').textContent = ''; $('#sbGrid').textContent = ''; return; }
  $('#zoomVal').textContent = `${roll.zoomPercent} %`;
  $('#sbGrid').textContent = doc.gridSnap === 'off' ? t('Off') : doc.gridSnap;
  const tr = doc.activeTrack;
  const sel = doc.selectedNoteIds.length;
  $('#sbPos').textContent = [tr ? tr.name : '', sel ? t('{n} selected', { n: sel }) : t('{n} notes', { n: doc.noteCount.toLocaleString() }), `${doc.bpmAt(0)} BPM`].filter(Boolean).join(' · ');
  const k = state.opts.keyboard;
  $('#sbInput').textContent = [midiNames.length ? `MIDI: ${midiNames[0]}` : '', state.qwerty ? t('Keys: octave {o}', { o: k.octave }) : ''].filter(Boolean).join(' · ');
  updateClock();
}

on('zoom', renderStatus);

// ─── Context menus ────────────────────────────────────────────────────────────

on('gridmenu', ({ x, y, tick, pitch, note }) => {
  const doc = state.active;
  const sel = hasSel();
  showMenu([
    { label: 'Add note here', icon: 'pencil', action: () => { doc.change('Draw note', () => { const n = doc.addNote(doc.activeTrack.id, { pitch, startTick: doc.snapDown(tick), durationTick: doc.grid || doc.ppq / 4, velocity: state.opts.newNote.velocity }); doc.selectedNoteIds = [n.id]; doc.sortNotes(); }); } },
    { label: 'Paste here', key: 'Mod+V', disabled: !clipboard, action: () => { player.seek(doc.tickToSec(doc.snapDown(tick))); paste(); } },
    { label: 'Insert chord here', icon: 'chord', disabled: ops.isDrumTrack(doc.activeTrack), submenu: Object.keys(ops.CHORDS).map(k => ({ label: `${ops.noteName(pitch)} ${k}`, raw: true, action: () => actions.insertChord(pitch, k, 4, doc.snapDown(tick, doc.ticksPerBeat())) })) },
    '-',
    { label: 'Cut', icon: 'scissors', key: 'Mod+X', disabled: !sel, action: () => copyNotes(true) },
    { label: 'Copy', icon: 'copy', key: 'Mod+C', disabled: !sel, action: () => copyNotes() },
    { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', disabled: !sel, action: actions.duplicate },
    { label: 'Quantize to grid', icon: 'quantize', key: 'Q', action: () => actions.quantize() },
    { label: 'Loop selected notes', icon: 'loop', disabled: !sel, action: actions.loopSelection },
    '-',
    { label: 'Select all notes', key: 'Mod+A', action: actions.selectAll },
    { label: note ? 'Delete note' : 'Delete', icon: 'trash', key: 'Delete', disabled: !sel, action: actions.deleteNotes },
  ], x, y);
});

on('rulermenu', ({ x, y, tick }) => {
  const doc = state.active;
  const bar = doc.ticksPerBar(tick);
  const s = Math.floor(tick / bar) * bar;
  showMenu([
    { label: 'Play from here', icon: 'play', action: () => player.play(doc.tickToSec(doc.snap(tick))) },
    { label: 'Loop this bar', icon: 'loop', action: () => doc.change('Set loop', () => { doc.loop = { enabled: true, startTick: s, endTick: s + bar }; }, 'select') },
    { label: 'Loop 4 bars from here', icon: 'loop', action: () => doc.change('Set loop', () => { doc.loop = { enabled: true, startTick: s, endTick: s + bar * 4 }; }, 'select') },
    { label: doc.loop.enabled ? 'Loop off' : 'Loop on', key: 'L', action: toggleLoop },
    '-',
    { label: 'Tempo change here…', icon: 'tempo', action: () => tempoChangeAt(s) },
  ], x, y);
});

async function tempoChangeAt(tick) {
  const doc = state.active;
  const inp = el('input.input', { type: 'number', min: 20, max: 300, value: doc.bpmAt(tick), 'aria-label': t('Tempo (BPM)') });
  const ok = await dialog({ title: 'Tempo change', body: el('div.stack', el('p.dlg-text', t('From bar {bar}', { bar: doc.bbt(tick).split(':')[0] })), el('label.field', el('span.field-label', t('Tempo (BPM)')), inp)), width: 360 });
  if (!ok) return;
  doc.change('Change tempo', () => doc.setTempo(Math.max(20, Math.min(300, +inp.value || 120)), tick));
}

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'tracks');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'tracks'); else sidebar.show(null);
}

function toggleInspector() {
  if (isMobile()) {
    const open = !document.body.classList.contains('insp-open');
    document.body.classList.remove('side-open');
    document.body.classList.toggle('insp-open', open);
    updateToolbar();
    return;
  }
  document.body.classList.toggle('insp-collapsed');
  prefs('inspector', !document.body.classList.contains('insp-collapsed'));
  updateToolbar();
  emit('layout');
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.();
}

function applyTheme(theme) {
  setTheme(theme);
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const btn = $('#themeBtn');
  if (btn) { btn.innerHTML = icon(dark ? 'sun' : 'moon', 16); btn.dataset.tip = dark ? 'Light mode' : 'Dark mode'; }
  emit('theme');
}
onThemeChange(applyTheme);
$('#themeBtn').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));

(() => {
  const split = $('#sideSplitter');
  const saved = prefs('sideWidth');
  if (saved) document.documentElement.style.setProperty('--side-w', `${saved}px`);
  split.addEventListener('pointerdown', e => {
    e.preventDefault();
    split.setPointerCapture(e.pointerId);
    const panel = $('#sidePanel');
    const start = panel.getBoundingClientRect().width, sx = e.clientX;
    const mv = ev => { const w = Math.max(200, Math.min(480, start + ev.clientX - sx)); document.documentElement.style.setProperty('--side-w', `${w}px`); };
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); emit('layout'); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();

// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Playback', [['Space', 'Play / pause'], ['Enter', 'Stop'], ['R', 'Record'], ['L', 'Loop'], ['K', 'Metronome'], ['Home', 'Go to start'], ['End', 'Go to end'], ['Mod+K', 'Computer keyboard piano'], ['Z / X', 'Keyboard octave down / up']]],
    ['Editing', [['V', 'Select'], ['B', 'Draw notes'], ['E', 'Erase'], ['H', 'Hand (or hold Space and drag)'], ['↑ ↓', 'Move notes a semitone (Shift: octave)'], ['← →', 'Move notes by the grid (Shift: a bar)'], ['Q', 'Quantize to grid'], ['Delete', 'Delete notes'], ['Mod+A', 'Select all notes'], ['Mod+D', 'Duplicate'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Mod+X', 'Cut'], ['Mod+C', 'Copy'], ['Mod+V', 'Paste at playhead'], ['Alt', 'Drag without snapping, or copy notes']]],
    ['Project', [['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as MIDI'], ['Mod+E', 'Export as MP3 or WAV'], ['Mod+Shift+Q', 'Quantize & humanize'], ['Mod+Shift+T', 'Transpose & change tempo'], ['Mod+=', 'Zoom in'], ['Mod+-', 'Zoom out'], ['Mod+0', 'Fit song'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 760, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', k.includes('+') || k.length <= 6 ? keyLabel(k) : t(k))), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About MIDI Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', 'MIDI Studio'),
      el('p', t('A piano-roll MIDI editor that runs entirely in your browser. Your songs are opened, edited and saved on this computer and are never uploaded anywhere.')),
      el('p.muted', t('The instruments are our own, calculated from scratch and shared with Music Studio. Works offline once loaded.'))),
  });
}

// ─── Start screen & recent files ──────────────────────────────────────────────

let recentCache = [];

async function openRecent(r) {
  try {
    if (r.handle) {
      if ((await r.handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
        const res = await r.handle.requestPermission?.({ mode: 'readwrite' });
        if (res !== 'granted' && (await r.handle.requestPermission?.({ mode: 'read' })) !== 'granted') return;
      }
      const f = await r.handle.getFile();
      return openBytes(new Uint8Array(await f.arrayBuffer()), f.name, { handle: r.handle, recentId: r.id });
    }
    if (r.bytes) return openBytes(r.bytes, r.name, { recentId: r.id });
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  } catch (err) {
    console.warn(err);
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  }
}

const thumbTimers = new Map();
function scheduleRecentThumb(doc, delay = 2500) {
  if (!doc.recentId) return;
  clearTimeout(thumbTimers.get(doc.id));
  thumbTimers.set(doc.id, setTimeout(() => {
    const pic = thumbnail(doc);
    if (pic) recent.setThumb(doc.recentId, pic, doc.duration);
  }, delay));
}

/** A small picture of the notes, or null without notes. */
function thumbnail(doc) {
  const c = document.createElement('canvas');
  c.width = 240; c.height = 120;
  const g = c.getContext('2d');
  g.fillStyle = '#fdf4ff'; g.fillRect(0, 0, 240, 120);
  const notes = doc.tracks.flatMap(tr => tr.notes.map(n => [n, tr.color]));
  if (!notes.length) return null;
  const end = Math.max(1, doc.endTick);
  const lo = Math.min(...notes.map(([n]) => n.pitch)), hi = Math.max(...notes.map(([n]) => n.pitch));
  const rows = Math.max(12, hi - lo + 3);
  for (const [n, col] of notes) {
    g.fillStyle = col;
    g.fillRect((n.startTick / end) * 232 + 4, 116 - ((n.pitch - lo + 1) / rows) * 112, Math.max(1.5, (n.durationTick / end) * 232), Math.max(2, 112 / rows - 1));
  }
  return c.toDataURL('image/jpeg', 0.8);
}

async function renderStartIfVisible() {
  recentCache = await recent.list();
  if (!state.active) renderStart();
}

async function withFile(then) {
  const doc = await openDialog();
  if (doc) then(doc);
}

async function restoreKept(r) {
  const doc = MidiDoc.fromSong(r.name, r.data);
  if (r.data.loop) doc.loop = r.data.loop;
  Object.assign(doc, { id: r.id, dirty: true });
  addDoc(doc);
  roll.fit(true);
}

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), kept.list()]);
  recentCache = list;
  const start = $('#start');
  if (state.active) return;
  const card = (ic, title, desc, fn) => el('button.start-card', { onclick: fn },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const tile = (r, meta, open, tip, drop) => el('button.recent', { title: r.name, onclick: open },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('midiFile', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', meta),
    el('span.recent-x', { 'data-tip': tip, html: icon('close', 12), onclick: async e => { e.stopPropagation(); await drop(); renderStart(); } }));
  const recentEls = recentCache.slice(0, 12).map(r => tile(r, [r.pages ? fmtTime(r.pages, { ms: false }) : '', new Date(r.date).toLocaleDateString(LANG)].filter(Boolean).join(' · '), () => openRecent(r), 'Remove from list', () => recent.forget(r.id)));
  const lostEls = lost.map(r => tile(r, new Date(r.date).toLocaleString(LANG, { dateStyle: 'short', timeStyle: 'short' }), () => restoreKept(r), 'Discard', () => kept.discard([r])));
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', 'MIDI Studio'), el('p', t('Write, edit, play and convert MIDI files in a piano roll. Everything happens on your computer; nothing is uploaded.')))),
    lostEls.length ? el('div.start-lost', el('div.start-h', el('span', { html: icon('undo', 16) }), el('span', t('Unsaved work from your last visit')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { if (await kept.discard(lost)) renderStart(); } }, t('Discard all'))), el('div.recent-grid', ...lostEls)) : null,
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('piano', 34) }),
      el('div.sd-title', t('Drop MIDI files here')),
      el('div.sd-sub', t('or')),
      el('div.row', el('button.btn.primary.lg', { onclick: openDialog }, t('Open a file…')), el('button.btn.lg', { onclick: () => runTool('new') }, el('span', { html: icon('plus', 16) }), t('New project'))),
      el('div.sd-keys', `${keyLabel('Mod+O')} · ${t('MID, MIDI, KAR · Type 0 and Type 1')}`),
      el('div.sd-privacy', el('span', { html: icon('shield', 14) }), t('Offline · private: your music never leaves this device.'), checkNote())),
    el('div.start-grid',
      card('filePlus', 'New MIDI project', 'Blank piano roll or one of 14 starter songs', () => runTool('new')),
      card('midiFile', 'Open & edit a .mid file', 'Type 0 and Type 1 MIDI files, every track and channel', openDialog),
      card('drum', 'Drum & beat maker', 'A General MIDI drum grid on channel 10', drumMaker),
      card('quantize', 'Quantize & humanize', 'Snap notes to the grid or add a natural groove', () => withFile(() => runTool('quantize'))),
      card('transpose', 'Transpose & change tempo', 'Shift the key or octave, speed up or slow down', () => withFile(() => runTool('transpose'))),
      card('splitTracks', 'Split / merge MIDI tracks', 'Type 0 ↔ Type 1, split by key or drum sound', () => withFile(() => runTool('splitMerge'))),
      card('download', 'Convert MIDI to MP3 or WAV', 'Played by studio instruments and drum kits', () => withFile(() => exportAudio())),
      card('record', 'Record MIDI or keyboard', 'Play a MIDI keyboard or your computer keys', toggleRecord)),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent files')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
  ));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = state.active ? t('Drop on the piano roll to add the tracks to this song, or elsewhere to open it in a new tab.') : t('Drop to open'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0; document.body.classList.remove('dragging-files');
    const files = [...e.dataTransfer.files];
    const onRoll = state.active && document.elementFromPoint(e.clientX, e.clientY)?.closest('#viewer');
    if (onRoll) return importFiles(files);
    const handles = [];
    for (const item of e.dataTransfer.items || []) {
      try { handles.push(item.getAsFileSystemHandle ? await item.getAsFileSystemHandle() : null); } catch { handles.push(null); }
    }
    openFiles(files, handles.length === files.length ? handles : []);
  });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName) && !['range', 'checkbox', 'radio', 'button'].includes(n.type)));

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase();
  const typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show')) return;
  if (e.key === 'Escape' && document.querySelector('.menu')) { closeMenus(); return; }

  if (mod && !e.altKey) {
    const handled = {
      o: () => openDialog(),
      s: () => (e.shiftKey ? saveAs() : save()),
      e: () => exportAudio(),
      k: () => toggleQwerty(),
      '=': () => roll.zoomStep(1), '+': () => roll.zoomStep(1), '-': () => roll.zoomStep(-1),
      0: () => roll.fit(),
      w: () => isMac && state.active && closeDoc(state.active),
    }[k];
    if (handled && !(typing && ['=', '+', '-', '0', 'e', 'k'].includes(k))) { if (k !== 'w' || isMac) { e.preventDefault(); handled(); return; } }
    if (typing) return;
    if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (k === 'y') { e.preventDefault(); redo(); return; }
    if (!state.active) return;
    if (k === 'a') { e.preventDefault(); actions.selectAll(); return; }
    if (k === 'd') { e.preventDefault(); actions.duplicate(); return; }
    if (k === 'c') { if (copyNotes()) e.preventDefault(); return; }
    if (k === 'x') { if (copyNotes(true)) e.preventDefault(); return; }
    if (k === 'v') { if (paste()) e.preventDefault(); return; }
    if (e.shiftKey && k === 'q') { e.preventDefault(); runTool('quantize'); return; }
    if (e.shiftKey && k === 't') { e.preventDefault(); runTool('transpose'); return; }
    if (e.shiftKey && k === 'n') { e.preventDefault(); emit('trackcmd', { cmd: 'add' }); return; }
  }
  if (mod && e.altKey) {
    if (k === 'n' || e.code === 'KeyN') { e.preventDefault(); runTool('new'); return; }
    if (k === 'i' || e.code === 'KeyI') { e.preventDefault(); runTool('info'); return; }
  }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (!isMac && e.ctrlKey && e.key === 'F4' && state.active) { e.preventDefault(); closeDoc(state.active); return; }
  if (typing) return;
  // Computer keyboard piano takes the letter keys while it is on
  if (!mod && input.keydown(e)) { e.preventDefault(); renderStatus(); return; }
  if (e.key === '?') { showShortcuts(); return; }
  if (k === 'r' && !mod && !e.altKey) { e.preventDefault(); toggleRecord(); return; }
  if (k === 'k' && !mod && !e.altKey) { e.preventDefault(); toggleMetronome(); return; }
  if (!state.active) return;

  if (e.key === ' ') {
    e.preventDefault();
    if (e.target.closest?.('button') && e.target.closest('.dialog')) return;
    if (!window.__midiSpaceDown) { window.__midiSpaceDown = true; spaceUsed = false; }
    return;
  }
  if (e.key === 'Enter') { e.preventDefault(); stop(); return; }
  if (e.key === 'Escape') {
    if (state.recording) { stopRecording(); return; }
    if (state.tool !== 'select') setTool('select');
    else actions.selectNone();
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); actions.deleteNotes(); return; }
  if (e.key === 'Home') { e.preventDefault(); player.seek(0); roll.scrollToTick(0); return; }
  if (e.key === 'End') { e.preventDefault(); player.seek(state.active.duration); roll.scrollToTick(state.active.endTick); return; }
  const doc = state.active;
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    const d = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1);
    if (!actions.nudge(d, 0)) { roll.scrollY -= d * roll.rowH * 3; roll.clampScroll(); roll.invalidate(); }
    return;
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    const step = e.shiftKey ? doc.ticksPerBar() : (doc.grid || doc.ppq / 4);
    const d = (e.key === 'ArrowLeft' ? -1 : 1) * step;
    if (!actions.nudge(0, d)) { const tk = Math.max(0, doc.snap(player.tick() + d, step)); player.seek(doc.tickToSec(tk)); roll.scrollToTick(tk); }
    return;
  }
  if (mod || e.altKey) return;
  const keys = { v: () => chooseTool('select'), b: () => chooseTool('draw'), d: () => chooseTool('draw'), e: () => chooseTool('erase'), h: () => chooseTool('hand'), l: toggleLoop, q: () => actions.quantize() };
  if (keys[k]) { e.preventDefault(); keys[k](); }
});

let spaceUsed = false;
document.addEventListener('keyup', e => {
  if (input.keyup(e)) return;
  if (e.key !== ' ' || !window.__midiSpaceDown) return;
  window.__midiSpaceDown = false;
  if (!spaceUsed && !isTyping(e.target) && !document.querySelector('.backdrop.show')) togglePlay();
});
document.addEventListener('pointerdown', () => { if (window.__midiSpaceDown) spaceUsed = true; }, true);
addEventListener('blur', () => { input.releaseAll(); window.__midiSpaceDown = false; });

addEventListener('beforeunload', e => {
  if (state.docs.some(d => d.dirty)) { e.preventDefault(); e.returnValue = ''; }
});

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async params => {
    for (const handle of params.files || []) {
      const f = await handle.getFile();
      await openBytes(new Uint8Array(await f.arrayBuffer()), f.name, { handle });
    }
  });
}

if ('serviceWorker' in navigator && location.protocol !== 'file:' && !navigator.webdriver) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ─── Start ────────────────────────────────────────────────────────────────────

buildMenubar();
buildToolbar();
$('#mBackdrop').addEventListener('click', closeSheets);
$('#sidebar').addEventListener('click', e => {
  if (!isMobile()) return;
  if (e.target.closest('.ev-row, .tpl-card')) setTimeout(closeSheets, 120);
});
buildStatus();
activate(null);

// Expose for debugging and tests
window.midiStudio = { state, app, sounds, kept, roll, player, sidebar, inspector, actions, tools, ops, openBytes, openFiles, importFiles, save, saveAs, undo, redo, setTool, toggleRecord, stopRecording, onLiveNote, newFromTemplate, newProject, drumMaker, formatBytes, setActiveTrack };

document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);

// ─── Export button (shared title-bar button; Save as PDF and Print in every app) ───
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {
    can: () => state.active.noteCount > 0,
    mid: () => ({ bytes: tools.midiBytes(state.active), name: `${tools.stem(state.active.name)}.mid` }),
    wav: async () => ({ bytes: (await withBusy('Rendering audio…', p => tools.renderWav(state.active, { onProgress: p }))).bytes, name: `${tools.stem(state.active.name)}.wav` }),
  },
  enabled: () => !!state.active,
  items: () => [
    { label: 'MIDI file (.mid)…', icon: 'midiFile', key: 'Mod+Shift+S', action: saveAs },
    { label: 'Audio (MP3, WAV)…', icon: 'download', key: 'Mod+E', action: exportAudio },
    { label: 'Each track as MIDI (ZIP)', icon: 'download', action: exportTracksZip },
  ],
  // PDF and print: a piano-roll sheet per 16 bars, every track in its colour.
  pages: async () => {
    const doc = state.active;
    const W = 2339, H = 1654, m = 90;   // A4 landscape at 200 dpi
    const bars = ops.bars(doc.timeSignatures, doc.ppq, Math.max(doc.endTick - 1, 0));
    const perPage = 16;
    const pages = [];
    const notes = doc.tracks.flatMap(tr => tr.notes.map(n => [n, tr]));
    const lo = notes.length ? Math.min(...notes.map(([n]) => n.pitch)) - 1 : 48, hi = notes.length ? Math.max(...notes.map(([n]) => n.pitch)) + 1 : 72;
    for (let p = 0; p < Math.max(1, Math.ceil(bars.length / perPage)); p++) {
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#18181b'; g.font = '600 40px system-ui, sans-serif';
      g.fillText(doc.title || doc.name, m, m + 30);
      g.fillStyle = '#71717a'; g.font = '26px system-ui, sans-serif';
      g.fillText(`${fmtTime(doc.duration)} · ${doc.bpmAt(0)} BPM · ${doc.timeSignatures[0].num}/${doc.timeSignatures[0].den} · ${doc.tracks.map(x => x.name).join(', ')}`.slice(0, 140), m, m + 76);
      const b0 = bars[p * perPage] || { tick: 0 }, b1 = bars[(p + 1) * perPage];
      const t0 = b0.tick, t1 = b1 ? b1.tick : Math.max(doc.endTick, t0 + doc.ticksPerBar());
      const top = m + 140, left = m + 70, right = W - m, bottom = H - m;
      const px = tk => left + ((tk - t0) / (t1 - t0)) * (right - left);
      const rowH = (bottom - top) / (hi - lo + 1);
      const py = pitch => top + (hi - pitch) * rowH;
      for (let pitch = lo; pitch <= hi; pitch++) {
        if (ops.isBlack(pitch)) { g.fillStyle = '#f4f4f5'; g.fillRect(left, py(pitch), right - left, rowH); }
        if (pitch % 12 === 0) { g.fillStyle = '#71717a'; g.font = `${Math.min(22, rowH)}px system-ui, sans-serif`; g.fillText(ops.noteName(pitch), m, py(pitch) + rowH * 0.8); }
      }
      g.font = '22px system-ui, sans-serif';
      for (const b of bars.slice(p * perPage, (p + 1) * perPage)) {
        g.strokeStyle = '#a1a1aa'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(px(b.tick), top - 24); g.lineTo(px(b.tick), bottom); g.stroke();
        g.fillStyle = '#52525b'; g.fillText(String(b.bar), px(b.tick) + 6, top - 6);
      }
      for (const [n, tr] of notes) {
        if (n.startTick >= t1 || n.startTick + n.durationTick <= t0) continue;
        g.fillStyle = tr.color;
        g.fillRect(px(n.startTick), py(n.pitch) + 1, Math.max(3, px(n.startTick + n.durationTick) - px(n.startTick)), Math.max(2, rowH - 2));
      }
      pages.push({ canvas: c, width: 841.89, height: 595.28 });
    }
    return { name: doc.name, images: pages };
  },
});

// Links to one template: ?new=<id>
{
  const id = new URLSearchParams(location.search).get('new');
  if (id) newFromTemplate(id);
}

// ─── Entry pages, main page and "Open in…": ?task=<name>, with files (see shared/entry.js) ───
registerEntry({ active: () => !!state.active, tasks: { open: files => openFiles(files) } });
