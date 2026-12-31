// app.js
// Application shell: menus, toolbar with transport, tabs, file handling,
// recording, shortcuts and the actions every part of the interface calls.

import { state, emit, on, setTool, select, saveToolOpts, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { AudioDoc, uid, fmtTime } from './doc.js';
import { Player, analyzeMix } from './engine.js';
import { Timeline, fmtDb } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector } from './inspector.js';
import { Recorder } from './record.js';
import * as tools from './tools.js';
import * as ops from './ops.js';
import * as engine from './engine.js';
import * as recent from './recent.js';
import * as project from './project.js';
import { keeper } from '../../shared/keep.js';
import { takeStore } from '../../shared/takes.js';
import { askRaw } from '../../shared/safety.js';
import { fflate } from './lib.js';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const player = new Player();
const timeline = new Timeline($('#viewer'), player);
const actions = {};
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), player, actions });
const inspector = new Inspector($('#inspector'), timeline, player, actions);
const recorder = new Recorder();
// Unsaved work is kept in this browser until it is saved or closed
const kept = keeper('audiostudio', { write: doc => ({ ...project.describe(doc), thumb: thumbnail(doc) }), busy: () => state.recording });

const app = {
  timeline, player, actions,
  get doc() { return state.active; },
  withBusy, saveBytesAs, downloadMany, openFiles, decodeFile, newProject, undo,
  pickFiles: pick,
};
tools.initTools(app);

applyTheme(getTheme());
initTooltips();
document.body.classList.toggle('mac', isMac);
if (prefs('inspector') === false) document.body.classList.add('insp-collapsed');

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
  if (state.recording) stopRecording(false);
  if (state.active) state.active._playhead = player.time();
  player.stop(true);
  select(null);
  state.active = doc;
  state.trackId = doc?.tracks[0]?.id || null;
  player.setDoc(doc);
  timeline.setDoc(doc);
  sidebar.setDoc(doc);
  inspector.setDoc(doc);
  document.body.classList.toggle('has-doc', !!doc);
  if (!doc) renderStart();
  renderChrome();
}

function renderChrome() {
  renderTabs();
  const doc = state.active;
  $('#docTitle').textContent = doc ? `${doc.name}${doc.dirty ? ' •' : ''}` : 'Audio Studio';
  document.title = doc ? `${doc.dirty ? '• ' : ''}${doc.name} – Audio Studio` : (window.__seoTitle ??= document.title);
  renderStatus();
  updateToolbar();
}

function renderTabs() {
  const strip = $('#tabstrip');
  strip.replaceChildren(...state.docs.map(doc => {
    const tab = el(`div.tab${doc === state.active ? '.on' : ''}`, { role: 'tab', title: doc.name },
      el('span.tab-icon', { html: icon('audioFile', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'Open audio', 'data-key': 'Mod+O', html: icon('plus', 16), onclick: () => openDialog() }));
}

let resyncTimer = 0;
function addDoc(doc) {
  state.docs.push(doc);
  doc.addEventListener('change', e => {
    if (doc !== state.active) return;
    if (e.detail?.reason !== 'live') { renderChrome(); timeline.renderHeads(); }
    timeline.invalidate();
    renderStatus();
    clearTimeout(resyncTimer);
    resyncTimer = setTimeout(() => player.resync(), e.detail?.reason === 'live' ? 120 : 10);
    if (e.detail?.reason !== 'live') scheduleRecentThumb(doc);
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
  kept.drop(doc.id).then(renderStartIfVisible);
  doc.destroy();
  return true;
}

function newProject(name = t('Untitled'), sampleRate = 48000, channels = 2) {
  const doc = new AudioDoc(name, { sampleRate, channels });
  doc.newTrack(t('Track {n}', { n: 1 }));
  addDoc(doc);
  return doc;
}

// ─── Opening files ────────────────────────────────────────────────────────────

async function decodeFile(file, sampleRate) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  // At the project's rate, so it lines up sample for sample
  const buffer = await ops.decodeAudio(bytes, sampleRate || 48000, sampleRate || 0);
  return { buffer, name: tools.stem(file.name), size: file.size, format: ops.detectFormat(bytes), blob: ops.isVideoFile(file) ? null : new Blob([bytes]) };
}

async function openProject(bytes, name, { handle = null, recentId = null } = {}) {
  let doc;
  try { doc = await withBusy('Opening…', p => project.readProject(bytes, p)); } catch (err) {
    console.warn(err);
    toast(t('"{name}" could not be read as a project.', { name }), { kind: 'error', timeout: 6000 });
    return null;
  }
  Object.assign(doc, { name, format: project.EXT, fileHandle: handle });
  addDoc(doc);
  rememberProject(doc, bytes, recentId);
  return doc;
}

function rememberProject(doc, bytes, id = doc.recentId) {
  doc.recentId = id || uid('r');
  recent.remember({ id: doc.recentId, name: doc.name, size: bytes.length, handle: doc.fileHandle, bytes: doc.fileHandle ? null : bytes }).then(rid => { doc.recentId = rid; renderStartIfVisible(); scheduleRecentThumb(doc, 300); });
}

async function openBytes(bytes, name, { handle = null, recentId = null, video = false } = {}) {
  if (project.isProject(bytes, name)) return openProject(bytes, name, { handle, recentId });
  const p = progress(video ? 'Extracting audio…' : 'Opening…');
  try {
    let buffer;
    try { buffer = await ops.decodeAudio(bytes); } catch {
      toast(video ? t('"{name}" has no audio track this browser can read.', { name }) : t('"{name}" could not be read as audio.', { name }), { kind: 'error', timeout: 6000 });
      return null;
    }
    const doc = new AudioDoc(name, { sampleRate: buffer.sampleRate, channels: Math.min(2, buffer.numberOfChannels) });
    doc.format = ops.detectFormat(bytes);
    doc.bits = ops.sniffBits(bytes);
    const sid = doc.addSource(buffer, tools.stem(name), { size: bytes.length, blob: video ? null : new Blob([bytes]) });
    const tr = doc.newTrack(tools.stem(name).slice(0, 40) || t('Track {n}', { n: 1 }));
    doc.newClip(tr.id, sid, 0);
    doc.fileHandle = handle && SAVES[doc.format] ? handle : null;
    doc.recentId = recentId || uid('r');
    p.done();
    addDoc(doc);
    if (video) {
      doc.name = `${tools.stem(name)}.mp3`;
      doc.dirty = true;
      renderChrome();
      toast(t('Audio extracted from the video. Export it as MP3 or WAV.'), { kind: 'success', timeout: 5000 });
    }
    recent.remember({ id: doc.recentId, name, size: bytes.length, handle, bytes: handle ? null : bytes }).then(id => {
      doc.recentId = id;
      renderStartIfVisible();
      scheduleRecentThumb(doc, 300);
    });
    return doc;
  } finally { p.done(); }
}

async function openFiles(files, handles = []) {
  let last = null;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (!ops.isMediaFile(f) && !/\.(wav|mp3|flac|ogg|m4a|aac|opus|webm|mp4|mov|audioproj)$/i.test(f.name)) {
      toast(t('"{name}" is not an audio or video file.', { name: f.name }), { kind: 'warn' });
      continue;
    }
    const bytes = new Uint8Array(await f.arrayBuffer());
    last = await openBytes(bytes, f.name, { handle: handles[i] || null, video: ops.isVideoFile(f) });
  }
  return last;
}

const AUDIO_TYPES = [{ description: t('Audio'), accept: { [project.MIME]: ['.audioproj'], 'audio/*': ['.wav', '.mp3', '.flac', '.ogg', '.oga', '.opus', '.m4a', '.aac', '.aif', '.aiff', '.weba'] } }, { description: t('Video'), accept: { 'video/*': ['.mp4', '.mov', '.webm', '.mkv', '.m4v'] } }];

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: AUDIO_TYPES });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles);
    } catch (err) { if (err.name === 'AbortError') return null; }
  }
  const files = await pick({ accept: 'audio/*,video/*,.wav,.mp3,.flac,.ogg,.m4a,.opus,.audioproj', multiple: true });
  return files.length ? openFiles(files) : null;
}

async function openVideo() {
  const files = await pick({ accept: 'video/*,.mp4,.mov,.webm,.mkv,.m4v', multiple: false });
  if (!files.length) return;
  const doc = await openFiles(files);
  if (doc) tools.exportTool({ title: 'Save the audio' });
}

/** Add audio files to the open project as new clips at time `at` on a track. */
async function importFiles(files, { trackId = null, at = null } = {}) {
  const doc = state.active;
  if (!doc) return openFiles(files);
  const projects = [...files].filter(f => /\.audioproj$/i.test(f.name));
  if (projects.length) { await openFiles(projects); files = [...files].filter(f => !projects.includes(f)); if (!files.length) return; }
  const decoded = [];
  await withBusy('Decoding audio…', async p => {
    for (let i = 0; i < files.length; i++) {
      try { decoded.push(await decodeFile(files[i], doc.sampleRate)); } catch { toast(t('"{name}" could not be read as audio.', { name: files[i].name }), { kind: 'error' }); }
      p((i + 1) / files.length);
    }
  });
  if (!decoded.length) return;
  const ids = decoded.map(d => doc.addSource(d.buffer, d.name, { size: d.size, blob: d.blob }));
  let added = [];
  doc.change(ids.length > 1 ? 'Add audio files' : 'Add audio file', () => {
    if (decoded.some(d => d.buffer.numberOfChannels > 1)) doc.channels = 2;
    const start = at ?? player.time();
    let tr = trackId && doc.track(trackId);
    // A track is free if nothing overlaps where the new audio goes
    const total = decoded.reduce((s, d) => s + d.buffer.duration, 0);
    const free = tr2 => !doc.clips.some(c => c.trackId === tr2.id && c.startSec < start + total && doc.end(c) > start);
    if (!tr || !free(tr)) tr = doc.tracks.find(free) || doc.newTrack(decoded[0].name.slice(0, 40));
    added = doc.appendSources(tr.id, ids, 0, start);
  });
  if (added[0]) select(added[0].trackId, added[0].id);
  timeline.invalidate();
  toast(ids.length === 1 ? t('1 file added.') : t('{n} files added.', { n: ids.length }), { kind: 'success' });
}

// ─── Saving ───────────────────────────────────────────────────────────────────

async function withBusy(label, fn) {
  const p = progress(label);
  try { return await fn(f => p.set(f)); } finally { p.done(); }
}

// The formats Save writes back to the opened file
const SAVES = { wav: doc => (doc.bits > 16 ? 'wav24' : 'wav16'), mp3: () => 'mp3-192', flac: doc => (doc.bits > 16 ? 'flac24' : 'flac16'), [project.EXT]: () => 'project' };

/** Save back to the opened file in its own format when we can; otherwise ask. Several tracks go into a project. */
async function save() {
  const doc = state.active;
  if (!doc) return false;
  if (state.recording) await stopRecording(true);
  const isProject = doc.format === project.EXT;
  if (!isProject && (doc.layered || !doc.format)) return saveAs('project');
  if (!SAVES[doc.format] || !/\.(wav|mp3|flac|audioproj)$/i.test(doc.name)) return saveAs();
  const format = SAVES[doc.format](doc);
  let out;
  try { out = await withBusy('Saving…', p => tools.exportAudio(doc, { format, onProgress: p })); } catch (err) {
    toast(t('The audio could not be saved: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); return false;
  }
  if (doc.fileHandle?.createWritable) {
    try {
      const w = await doc.fileHandle.createWritable();
      await w.write(out.bytes); await w.close();
      doc.markSaved();
      toast(t('Saved'), { kind: 'success', timeout: 1600 });
      return true;
    } catch (err) { if (err.name === 'AbortError') return false; console.warn(err); }
  }
  const handle = await saveBytesAs(out.bytes, doc.name, out.mime);
  if (handle === false) return false;
  if (handle) { doc.fileHandle = handle; doc.name = handle.name; }
  if (isProject) rememberProject(doc, out.bytes);
  doc.markSaved();
  return true;
}

async function saveAs(format) {
  const doc = state.active;
  if (!doc) return false;
  if (state.recording) await stopRecording(true);
  let res;
  try { res = await tools.exportTool({ title: 'Save as', format: typeof format === 'string' ? format : null }); } catch (err) {
    console.error(err);
    toast(t('The audio could not be saved: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 });
    return false;
  }
  if (!res || res.handle === false) return false;
  // A sound file made from a project, or from several tracks, is a copy: the project itself is still unsaved
  if (res.ext !== project.EXT && (doc.format === project.EXT || doc.layered)) return true;
  if (res.whole) {
    doc.format = res.ext; doc.bits = res.bits || 0;
    doc.name = res.handle?.name || res.name;
    doc.fileHandle = res.handle || null;
    if (res.ext === project.EXT) rememberProject(doc, res.bytes, null);
    doc.markSaved();
  }
  return true;
}

async function exportSelection() {
  if (!state.active?.selection) { toast(t('Select a range on the waveform first.'), { kind: 'warn' }); return; }
  try { await tools.exportTool({ selectionOnly: true, title: 'Export selection' }); } catch (err) { toast(t('Something went wrong: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); }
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

async function downloadMany(files, zipName) {
  if (files.length === 1) { download(new Blob([files[0].bytes]), files[0].name); return; }
  const { zipSync } = await fflate();
  const entries = Object.fromEntries(files.map(f => [f.name, [f.bytes, { level: 0 }]]));
  download(new Blob([zipSync(entries)], { type: 'application/zip' }), zipName);
  toast(t('{n} files saved as {name}', { n: files.length, name: zipName }), { kind: 'success' });
}

// ─── Transport ────────────────────────────────────────────────────────────────

function togglePlay() {
  if (!state.active) return;
  if (state.recording) { stopRecording(true); return; }
  if (player.playing) player.pause(); else play();
}

function play(from) {
  const sel = state.active?.selection;
  player.loop = state.loop && sel && sel.endSec - sel.startSec > 0.05 ? { s: sel.startSec, e: sel.endSec } : null;
  const at = from ?? (sel && !player.loop && Math.abs(player.position - sel.startSec) > 1e-3 && player.position < sel.startSec ? player.position : player.position);
  player.play(at);
}

function stop() {
  if (state.recording) { stopRecording(true); return; }
  const was = player.playing;
  player.stop(true);
  if (!was) player.seek(0);
}

function toggleLoop() {
  state.loop = !state.loop;
  const sel = state.active?.selection;
  if (state.loop && !(sel && sel.endSec > sel.startSec)) toast(t('Select a range to loop it.'));
  if (player.playing) play(player.time());
  updateToolbar();
  timeline.invalidate();
  inspector.updateRange();
}

on('transport', () => { state.playing = player.playing; updateToolbar(); });
on('playhead', tm => updateClock(tm));

// ─── Recording ────────────────────────────────────────────────────────────────

// A running recording is written to this browser every second, see shared/takes.js
const takes = takeStore('audiostudio');
let take = null;
const clockTime = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
/** Recordings that a crash or a closed tab cut off become unsaved projects on the start screen. */
async function recoverTakes() {
  let n = 0;
  for (const { info, chunks, forget } of await takes.lost()) {
    const blob = new Blob(chunks, { type: chunks[0].type });
    try {
      const buffer = await ops.decodeAudio(new Uint8Array(await blob.arrayBuffer()), 48000);
      const doc = new AudioDoc(info.name, { sampleRate: 48000, channels: 2 }), tr = doc.newTrack(info.name);
      const sid = doc.addSource(buffer, info.name, { size: blob.size });
      doc.change('Record', () => doc.newClip(tr.id, sid, 0));
      if (await kept.now(doc)) { await forget(); n++; }
    } catch (err) {
      console.warn('take', err);
      const answer = await askRaw(info.name);
      if (answer === 'save') download(blob, `${info.name.replace(/[\\/:]/g, '-')}.${/mp4/.test(blob.type) ? 'm4a' : /ogg/.test(blob.type) ? 'ogg' : 'webm'}`);
      if (answer) await forget();
    }
  }
  if (n) renderStartIfVisible();
}

async function toggleRecord() {
  if (state.recording) return stopRecording(true);
  if (!Recorder.supported()) { toast(t('Recording is not supported in this browser.'), { kind: 'error' }); return; }
  let doc = state.active;
  if (!doc) doc = newProject(t('Recording'));
  player.stop(true);
  const start = doc.q(player.time());
  // Record onto the focused track if it is free from the playhead on, otherwise a new track
  let tr = doc.track(state.trackId);
  if (!tr || doc.clips.some(c => c.trackId === tr.id && doc.end(c) > start)) tr = null;
  const takeNo = doc.tracks.filter(x => /\d+$/.test(x.name)).length + 1;
  try {
    kept.flush();
    take = takes.start({ name: t('Recording {time}', { time: clockTime() }) });
    await recorder.start({ onChunk: c => take.add(c), onTick: r => { if (!timeline.rec) return; timeline.rec = { trackId: timeline.rec.trackId, start, seconds: r.seconds, peaks: r.peaks, rate: r.rate }; timeline.invalidate(false); updateClock(start + r.seconds); emit('meter', { peaks: [r.level, r.level], hold: [r.level, r.level] }); } });
  } catch (err) {
    take.end();
    console.warn(err);
    toast(err.name === 'NotAllowedError' ? t('Microphone access was blocked. Allow it in the browser to record.') : t('No microphone was found.'), { kind: 'error', timeout: 6000 });
    return;
  }
  if (!tr) doc.change('Add track', () => { tr = doc.newTrack(t('Recording {n}', { n: takeNo })); });
  state.trackId = tr.id;
  timeline.rec = { trackId: tr.id, start, seconds: 0, peaks: [], rate: 50 };
  state.recording = true;
  document.body.classList.add('recording');
  updateToolbar();
  timeline.renderHeads();
  toast(t('Recording… Press R or Space to stop.'));
}

async function stopRecording(keep) {
  if (!state.recording) return;
  state.recording = false;
  document.body.classList.remove('recording');
  const rec = timeline.rec;
  const doc = state.active;
  updateToolbar();
  const done = take;
  if (!keep) { recorder.cancel(); done.end(); timeline.rec = null; timeline.invalidate(); return; }
  try {
    const res = await withBusy('Finishing recording…', () => recorder.stop(doc.sampleRate));
    timeline.rec = null;
    if (!res) { done.end(); toast(t('Nothing was recorded.'), { kind: 'warn' }); timeline.invalidate(); return; }
    const sid = doc.addSource(res.buffer, t('Recording {time}', { time: clockTime() }), { size: res.blob.size });
    let clip;
    doc.change('Record', () => {
      clip = doc.newClip(rec.trackId, sid, rec.start);
      if (doc.format === null && doc.clips.length === 1) doc.format = null;
    });
    select(rec.trackId, clip.id);
    player.seek(rec.start + clip.durationSec);
    if (timeline.fitted || doc.clips.length === 1) timeline.fit();
    toast(t('Recorded {time}.', { time: fmtTime(clip.durationSec) }), { kind: 'success' });
    kept.now(doc).then(() => done.end());
  } catch (err) {
    console.error(err);
    timeline.rec = null;
    toast(t('The recording could not be read: {msg}', { msg: err.message }), { kind: 'error', timeout: 6000 });
  }
  timeline.invalidate();
}

// ─── Editing actions ──────────────────────────────────────────────────────────

const docOrNull = () => state.active;
const selRange = () => { const s = state.active?.selection; return s && s.endSec - s.startSec > 1e-4 ? s : null; };

function clearSel() { if (state.active) { state.active.selection = null; emit('selrange'); } }

Object.assign(actions, {
  split() {
    const doc = docOrNull(); if (!doc) return;
    const sel = selRange();
    const tm = player.time();
    const n = doc.change('Split', () => {
      let c = 0;
      if (sel) { c += doc.splitAt(sel.startSec).length; c += doc.splitAt(sel.endSec).length; }
      else c += doc.splitAt(tm).length;
      return c;
    });
    if (!n) { doc.undoStack.pop(); toast(t('Put the playhead over a clip to split it.')); renderChrome(); }
  },

  deleteSelection() {
    const doc = docOrNull(); const sel = selRange();
    if (!doc || !sel) return;
    doc.change('Delete selection', () => doc.removeRange(sel.startSec, sel.endSec));
    select(null);
    player.seek(sel.startSec);
    clearSel();
  },

  keepSelection() {
    const doc = docOrNull(); const sel = selRange();
    if (!doc || !sel) return;
    doc.change('Trim to selection', () => doc.keepRange(sel.startSec, sel.endSec));
    select(null);
    clearSel();
    player.seek(0);
    timeline.fit();
  },

  silenceSelection() {
    const doc = docOrNull(); const sel = selRange();
    if (!doc || !sel) return;
    doc.change('Silence', () => doc.removeRange(sel.startSec, sel.endSec, { ripple: false }));
    select(null);
  },

  selectAll() {
    const doc = docOrNull(); if (!doc || !doc.duration) return;
    doc.selection = { startSec: 0, endSec: doc.duration };
    emit('selrange'); timeline.invalidate();
  },

  selectClipRange(id) {
    const doc = docOrNull(); const c = doc?.clip(id);
    if (!c) return;
    doc.selection = { startSec: c.startSec, endSec: doc.end(c) };
    emit('selrange'); timeline.invalidate();
  },

  toggleLoop,

  changeGain(db, label = 'Change volume') {
    const doc = docOrNull(); if (!doc || !db) return;
    const clipId = state.selection?.objId;
    doc.change(label, () => { for (const c of doc.targetClips(clipId)) c.gain = Math.round((c.gain + db) * 100) / 100; });
    toast(`${t(label)}: ${fmtDb(db)}`, { kind: 'success', timeout: 1800 });
  },

  normalize(targetDb = -1) {
    const doc = docOrNull(); if (!doc) return;
    const clipId = state.selection?.objId;
    const peak = tools.targetPeak(doc, clipId);
    if (!(peak > 0)) { toast(t('There is no sound to normalize here.'), { kind: 'warn' }); return; }
    actions.changeGain(targetDb - ops.lin2db(peak), 'Normalize');
  },

  fade(kind, { inSec = state.opts.fade.inSec, outSec = state.opts.fade.outSec, curve = state.opts.fade.curve } = {}) {
    const doc = docOrNull(); if (!doc) return;
    const sel = selRange();
    if ((kind === 'in' || kind === 'out') && sel) {
      doc.change(kind === 'in' ? 'Fade in' : 'Fade out', () => {
        for (const c of doc.pieces(sel.startSec, sel.endSec)) {
          c.fadeCurve = curve;
          if (kind === 'in') { c.fadeInSec = c.durationSec; c.fadeOutSec = 0; } else { c.fadeOutSec = c.durationSec; c.fadeInSec = 0; }
        }
      });
      return;
    }
    // Whole project: the first clip(s) fade in, the last clip(s) fade out
    doc.change('Fade in / out', () => {
      const dur = doc.duration;
      for (const c of doc.clips) {
        if ((kind === 'in' || kind === 'both') && inSec > 0 && c.startSec < 1e-3) { c.fadeInSec = Math.min(inSec, c.durationSec); c.fadeCurve = curve; }
        if ((kind === 'out' || kind === 'both') && outSec > 0 && Math.abs(doc.end(c) - dur) < 1e-3) { c.fadeOutSec = Math.min(outSec, c.durationSec - c.fadeInSec); c.fadeCurve = curve; }
        doc.fixFades(c);
      }
    });
  },

  /** Speed 0.25…4 and pitch in semitones; what is left out stays. Without keepPitch the pitch follows the speed, like a tape. */
  async setSound({ speed = null, pitch = null, keepPitch = state.opts.speed.keepPitch } = {}) {
    const doc = docOrNull(); if (!doc?.clips.length) return;
    const clipId = state.selection?.objId;
    const wanted = c => {
      const now = doc.soundOf(c), v = Math.max(0.25, Math.min(4, speed ?? now.speed)), p = Math.max(-12, Math.min(12, pitch ?? now.pitch));
      return keepPitch ? { base: now.baseId, speed: 1, tempo: v, pitch: p } : { base: now.baseId, speed: v, tempo: 1, pitch: p };
    };
    const clips = tools.clipsOf(doc, clipId);
    if (clips.every(c => { const a = wanted(c), b = doc.source(c.sourceId).base; return Math.abs(a.speed - c.speed) < 1e-6 && Math.abs(a.tempo - (b?.tempo || 1)) < 1e-6 && a.pitch === (b?.pitch || 0); })) return;
    const made = await tools.versions(doc, clips.map(wanted));
    if (!made) return;
    doc.change('Speed & pitch', () => {
      const tg = doc.target(clipId), clips = doc.targetClips(clipId);
      doc.retime(new Map(clips.map(c => { const w = wanted(c); return [c, { ...w, sourceId: made(w) }]; })), tg.kind === 'all' ? { s: 0, e: doc.duration } : tg.kind === 'range' ? { s: tg.s, e: tg.e } : null);
      if (tg.kind === 'range') doc.selection = null;
    });
    if (timeline.fitted) timeline.fit(true);
  },

  setSpeed: (speed, options) => actions.setSound({ speed, ...options }),

  /** Take steady background noise out of the clips the action applies to. */
  async removeNoise(amount = state.opts.noise.amount) {
    const doc = docOrNull(); if (!doc?.clips.length) return false;
    const clipId = state.selection?.objId, sounds = tools.clipsOf(doc, clipId).map(c => ({ ...doc.soundOf(c), sourceId: c.sourceId }));
    const clean = await tools.cleaned(doc, [...new Set(sounds.map(s => s.baseId))], amount);
    if (!clean) return false;
    const again = c => { const b = doc.source(c.sourceId).base; return { base: clean.get(b?.sourceId || c.sourceId), tempo: b?.tempo || 1, pitch: b?.pitch || 0 }; };
    const made = await tools.versions(doc, tools.clipsOf(doc, clipId).map(again));
    if (!made) return false;
    doc.change('Remove noise', () => { for (const c of doc.targetClips(clipId)) c.sourceId = made(again(c)); });
    return true;
  },

  addMarker(at) {
    const doc = docOrNull(); if (!doc) return;
    const tm = doc.q(at ?? player.time());
    if (doc.markers.some(m => Math.abs(m.timeSec - tm) < 0.01)) return;
    doc.change('Add marker', () => doc.markers.push({ id: uid('m'), timeSec: tm, label: '' }));
    toastStatus(t('Marker added at {time}', { time: fmtTime(tm) }));
  },

  deleteMarker(id) {
    const doc = docOrNull(); if (!doc) return;
    doc.change('Delete marker', () => { doc.markers = doc.markers.filter(m => m.id !== id); });
  },

  jumpTo(tm) { player.seek(tm); timeline.scrollIntoView(tm); },

  deleteClip(id) {
    const doc = docOrNull(); if (!doc?.clip(id)) return;
    doc.change('Delete clip', () => { doc.clips = doc.clips.filter(c => c.id !== id); });
    select(null);
  },

  duplicateClip() {
    const doc = docOrNull(); const c = state.selection && doc?.clip(state.selection.objId);
    if (!c) return;
    const copy = { ...structuredClone(c), id: uid('c'), startSec: doc.end(c) };
    doc.change('Duplicate clip', () => doc.clips.push(copy));
    select(copy.trackId, copy.id);
  },

  /** Put a generated buffer at the playhead on the focused track (or a new one). */
  placeBuffer(buf, name) {
    const doc = docOrNull(); if (!doc) return;
    const sid = doc.addSource(buf, name);
    const at = doc.q(player.time());
    let clip;
    doc.change('Insert', () => {
      let tr = doc.track(state.trackId);
      if (!tr || doc.clips.some(c => c.trackId === tr.id && c.startSec < at + buf.duration && doc.end(c) > at)) tr = doc.newTrack(name);
      clip = doc.newClip(tr.id, sid, at);
    });
    select(clip.trackId, clip.id);
  },

  reverse() {
    const doc = docOrNull(); if (!doc) return;
    const clipId = state.selection?.objId;
    if (doc.target(clipId).kind === 'all' && !doc.clips.length) return;
    doc.change('Reverse', () => {
      for (const c of doc.targetClips(clipId)) {
        const src = doc.source(c.sourceId);
        const rev = ops.reversedSlice(src.buffer, c.offsetSec, c.durationSec * c.speed);
        c.sourceId = doc.addSource(rev, `${src.name} (${t('reversed')})`);
        c.offsetSec = 0;
        [c.fadeInSec, c.fadeOutSec] = [c.fadeOutSec, c.fadeInSec];
      }
    });
  },

  run: name => runTool(name),
});

// ─── Clipboard (time ranges and clips) ────────────────────────────────────────

let clipboard = null;

function copy(cut = false) {
  const doc = docOrNull(); if (!doc) return false;
  const sel = selRange();
  if (sel) {
    clipboard = { kind: 'range', data: doc.copyRange(sel.startSec, sel.endSec), sources: doc.sources };
    if (cut) actions.deleteSelection();
    else toastStatus(t('Copied {time}', { time: fmtTime(sel.endSec - sel.startSec) }));
    return true;
  }
  const c = state.selection && doc.clip(state.selection.objId);
  if (!c) return false;
  clipboard = { kind: 'range', data: { len: c.durationSec, items: [{ track: doc.trackIndex(c.trackId), clip: { ...structuredClone(c), startSec: 0 } }] }, sources: doc.sources, single: true };
  if (cut) actions.deleteClip(c.id); else toastStatus(t('Clip copied'));
  return true;
}

function paste() {
  const doc = docOrNull(); if (!doc || !clipboard) return false;
  // Clips from another tab bring their audio along
  for (const it of clipboard.data.items) {
    if (!doc.source(it.clip.sourceId)) {
      const s = clipboard.sources.get(it.clip.sourceId);
      if (s) doc.sources.set(s.id, s);
    }
  }
  const at = player.time();
  let ids;
  doc.change('Paste', () => {
    if (clipboard.single) {
      const it = clipboard.data.items[0];
      const ti = doc.trackIndex(state.trackId) >= 0 ? doc.trackIndex(state.trackId) : Math.min(it.track, doc.tracks.length - 1);
      ids = doc.pasteRange(at, { len: it.clip.durationSec, items: [{ track: Math.max(0, ti), clip: it.clip }] }, { ripple: false });
    } else ids = doc.pasteRange(at, clipboard.data);
  });
  const c = doc.clip(ids?.[0]);
  if (c) select(c.trackId, c.id);
  player.seek(at + clipboard.data.len);
  return true;
}

// ─── Tracks ───────────────────────────────────────────────────────────────────

on('trackcmd', ({ id, cmd }) => {
  const doc = docOrNull(); if (!doc) return;
  if (cmd === 'add') {
    let tr;
    doc.change('Add track', () => { tr = doc.newTrack(t('Track {n}', { n: doc.tracks.length + 1 })); });
    state.trackId = tr.id;
    timeline.renderHeads();
    return;
  }
  const tr = doc.track(id); if (!tr) return;
  if (cmd === 'mute') doc.change(tr.muted ? 'Unmute' : 'Mute', () => { doc.track(id).muted = !tr.muted; });
  if (cmd === 'solo') doc.change('Solo', () => { doc.track(id).solo = !tr.solo; });
  if (cmd === 'delete') {
    if (doc.tracks.length === 1) { toast(t('A project needs at least one track.'), { kind: 'warn' }); return; }
    doc.change('Delete track', () => { doc.tracks = doc.tracks.filter(x => x.id !== id); doc.clips = doc.clips.filter(c => c.trackId !== id); });
    if (state.trackId === id) state.trackId = doc.tracks[0].id;
    select(null);
  }
  if (cmd === 'up' || cmd === 'down') {
    const i = doc.trackIndex(id), j = i + (cmd === 'up' ? -1 : 1);
    if (j < 0 || j >= doc.tracks.length) return;
    doc.change('Move track', () => { [doc.tracks[i], doc.tracks[j]] = [doc.tracks[j], doc.tracks[i]]; });
  }
  if (cmd === 'duplicate') {
    doc.change('Duplicate track', () => {
      const copy = { ...structuredClone(tr), id: uid('t'), name: `${tr.name} 2` };
      doc.tracks.splice(doc.trackIndex(id) + 1, 0, copy);
      for (const c of doc.clips.filter(x => x.trackId === id)) doc.clips.push({ ...structuredClone(c), id: uid('c'), trackId: copy.id });
    });
  }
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
    { label: 'Add track', icon: 'addTrack', action: () => emit('trackcmd', { cmd: 'add' }) },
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
  if (!state.active && !['merge', 'video'].includes(name)) return;
  const map = {
    export: () => tools.exportTool(), merge: () => tools.mergeTool(), normalize: tools.normalizeTool, fade: tools.fadeTool,
    voice: tools.voiceTool, noise: tools.noiseTool, speed: tools.speedTool, silence: tools.removeSilenceTool, tone: tools.toneTool, insertSilence: tools.silenceTool,
    properties: tools.propertiesTool, splitMarkers: tools.splitMarkersTool, reverse: actions.reverse, video: openVideo,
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
  if (state.selection && !doc.clip(state.selection.objId)) select(null);
  if (label) toastStatus(t('Undo: {what}', { what: t(label) }));
}

function redo() {
  const doc = state.active; if (!doc) return;
  const label = doc.redo();
  if (state.selection && !doc.clip(state.selection.objId)) select(null);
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
const noSel = () => !selRange();
const noClip = () => !(state.selection && state.active?.clip(state.selection.objId));

function menus() {
  return [
    ['File', [
      { label: 'New project', icon: 'filePlus', key: 'Mod+Alt+N', action: () => newProject() },
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      { label: 'Extract audio from video…', icon: 'video', action: openVideo },
      { label: 'Merge files…', icon: 'merge', action: () => runTool('merge') },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as / Convert…', key: 'Mod+Shift+S', action: saveAs, disabled: noDoc },
      { label: 'Save as project…', action: () => saveAs('project'), disabled: noDoc },
      { label: 'Export selection…', icon: 'download', key: 'Mod+E', action: exportSelection, disabled: () => noDoc() || noSel() },
      { label: 'Split at markers…', icon: 'marker', action: () => runTool('splitMarkers'), disabled: noDoc },
      ...pdfPrintItems(),
      '-',
      { label: 'Title, artist and tags…', icon: 'info', key: 'Mod+Alt+I', action: () => runTool('properties'), disabled: noDoc },
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      { label: 'Cut', icon: 'scissors', key: 'Mod+X', action: () => copy(true), disabled: () => noSel() && noClip() },
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copy(), disabled: () => noSel() && noClip() },
      { label: 'Paste', key: 'Mod+V', action: paste, disabled: () => !clipboard || noDoc() },
      { label: 'Duplicate clip', icon: 'duplicate', key: 'Mod+D', action: actions.duplicateClip, disabled: noClip },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: deleteKey, disabled: () => noSel() && noClip() },
      '-',
      { label: 'Select all', key: 'Mod+A', action: actions.selectAll, disabled: noDoc },
      { label: 'Select none', action: () => { clearSel(); select(null); timeline.invalidate(); }, disabled: noDoc },
      '-',
      { label: 'Split at playhead', icon: 'splitClip', key: 'S', action: actions.split, disabled: noDoc },
      { label: 'Trim to selection', icon: 'trim', key: 'Mod+T', action: actions.keepSelection, disabled: noSel },
      { label: 'Silence selection', icon: 'silence', key: 'Mod+L', action: actions.silenceSelection, disabled: noSel },
      '-',
      { label: 'Snap to clips and markers', icon: 'snap', checked: () => state.opts.snap.on, action: () => { state.opts.snap.on = !state.opts.snap.on; saveToolOpts(); } },
      { label: 'Language', icon: 'globe', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => timeline.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => timeline.zoomStep(-1), disabled: noDoc },
      { label: 'Zoom to selection', key: 'Mod+3', action: () => { const s = selRange(); if (s) timeline.zoomToRange(s.startSec, s.endSec); }, disabled: () => noDoc() || noSel() },
      { label: 'Fit project', icon: 'fitWidth', key: 'Mod+0', action: () => timeline.fit(), disabled: noDoc },
      { label: 'Track height', disabled: noDoc, submenu: [
        { label: 'Small', checked: () => timeline.H <= 72, action: () => timeline.setTrackHeight(72) },
        { label: 'Medium', checked: () => timeline.H > 72 && timeline.H <= 120, action: () => timeline.setTrackHeight(112) },
        { label: 'Large', checked: () => timeline.H > 120, action: () => timeline.setTrackHeight(180) },
      ] },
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
      { label: 'Stop', icon: 'stop', action: stop, disabled: noDoc },
      { label: state.recording ? 'Stop recording' : 'Record', icon: 'record', key: 'R', action: toggleRecord },
      { label: 'Loop selection', icon: 'loop', key: 'L', checked: () => state.loop, action: toggleLoop, disabled: noDoc },
      '-',
      { label: 'Go to start', icon: 'toStart', key: 'Home', action: () => actions.jumpTo(0), disabled: noDoc },
      { label: 'Go to end', icon: 'toEnd', key: 'End', action: () => actions.jumpTo(state.active.duration), disabled: noDoc },
      { label: 'Back 5 seconds', key: '←', action: () => nudgePlayhead(-5), disabled: noDoc },
      { label: 'Forward 5 seconds', key: '→', action: () => nudgePlayhead(5), disabled: noDoc },
      '-',
      { label: 'Add marker', icon: 'marker', key: 'M', action: () => actions.addMarker(), disabled: noDoc },
      { label: 'Previous marker', key: 'Mod+←', action: () => jumpMarker(-1), disabled: noDoc },
      { label: 'Next marker', key: 'Mod+→', action: () => jumpMarker(1), disabled: noDoc },
    ]],
    ['Insert', [
      { label: 'Audio file…', icon: 'audioFile', key: 'Mod+I', action: insertFile, disabled: noDoc },
      { label: 'Recording', icon: 'mic', key: 'R', action: toggleRecord },
      { label: 'Silence…', icon: 'silence', action: () => runTool('insertSilence'), disabled: noDoc },
      { label: 'Tone or noise…', icon: 'tone', action: () => runTool('tone'), disabled: noDoc },
      '-',
      { label: 'Marker', icon: 'marker', key: 'M', action: () => actions.addMarker(), disabled: noDoc },
      { label: 'Track', icon: 'addTrack', key: 'Mod+Shift+N', action: () => emit('trackcmd', { cmd: 'add' }), disabled: noDoc },
    ]],
    ['Effects', [
      { label: 'Normalize & boost…', icon: 'normalize', action: () => runTool('normalize'), disabled: noDoc },
      { label: 'Fade in / out…', icon: 'fadeIn', action: () => runTool('fade'), disabled: noDoc },
      { label: 'Fade in selection', icon: 'fadeIn', action: () => actions.fade('in'), disabled: noSel },
      { label: 'Fade out selection', icon: 'fadeOut', action: () => actions.fade('out'), disabled: noSel },
      '-',
      { label: 'Voice cleanup…', icon: 'voice', action: () => runTool('voice'), disabled: noDoc },
      { label: 'Remove noise…', icon: 'noise', action: () => runTool('noise'), disabled: noDoc },
      { label: 'Remove silence…', icon: 'silence', action: () => runTool('silence'), disabled: noDoc },
      { label: 'Reverse', icon: 'reverse', action: () => runTool('reverse'), disabled: noDoc },
      { label: 'Speed & pitch…', icon: 'speed', action: () => runTool('speed'), disabled: noDoc },
      '-',
      { label: 'Reset equalizer', icon: 'sliders', action: () => state.active.change('Reset equalizer', () => Object.assign(state.active.effects, { eqLowDb: 0, eqMidDb: 0, eqHighDb: 0 })), disabled: noDoc },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Audio Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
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
  return recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'audioFile', action: () => openRecent(r) }));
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
  { tool: 'split', icon: 'scissors', tip: 'Split tool', key: 'B' },
  { tool: 'hand', icon: 'hand', tip: 'Hand', key: 'H' },
  '|',
  { id: 'toStart', icon: 'toStart', tip: 'Go to start', key: 'Home', run: () => actions.jumpTo(0) },
  { id: 'play', icon: 'play', tip: 'Play / pause', key: 'Space', run: togglePlay, cls: 'transport' },
  { id: 'stop', icon: 'stop', tip: 'Stop', run: stop },
  { id: 'record', icon: 'record', tip: 'Record', key: 'R', run: toggleRecord, always: true, cls: 'rec' },
  { id: 'loop', icon: 'loop', tip: 'Loop selection', key: 'L', run: toggleLoop },
  'clock',
  '|',
  { id: 'cut', icon: 'scissors', tip: 'Delete selection', key: 'Delete', run: () => actions.deleteSelection(), label: 'Delete', sel: true },
  { id: 'trim', icon: 'trim', tip: 'Trim to selection', key: 'Mod+T', run: () => actions.keepSelection(), label: 'Trim', sel: true },
  { id: 'splitAt', icon: 'splitClip', tip: 'Split at playhead', key: 'S', run: () => actions.split() },
  '~',
  { id: 'normalize', icon: 'normalize', tip: 'Normalize & boost', run: () => runTool('normalize') },
  { id: 'effects', icon: 'wand', tip: 'Effects', menu: () => menus().find(m => m[0] === 'Effects')[1], label: 'Effects' },
  { id: 'export', icon: 'download', tip: 'Export / convert', key: 'Mod+Shift+S', run: saveAs, label: 'Export' },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: toggleInspector },
];

function buildToolbar() {
  const bar = $('#toolbar');
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only.m-first')); continue; }
    if (item === 'clock') {
      nodes.push(el('div.lcd', { id: 'lcd', 'data-tip': 'Playhead position' },
        el('span.lcd-time', { id: 'lcdTime' }, '0:00.000'),
        el('canvas.meter', { id: 'meter', width: 90, height: 18, 'aria-label': t('Level meter') }),
        el('span.lcd-db', { id: 'lcdDb' }, '−∞')));
      continue;
    }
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

function updateToolbar() {
  const doc = state.active;
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const tool = b.dataset.tool, id = b.dataset.id;
    b.disabled = !doc && id !== 'open' && id !== 'record';
    if (tool) { b.classList.toggle('on', state.tool === tool); b.setAttribute('aria-pressed', String(state.tool === tool)); }
    if (id === 'undo') b.disabled = !doc?.canUndo;
    if (id === 'redo') b.disabled = !doc?.canRedo;
    if (id === 'cut' || id === 'trim') b.disabled = !selRange();
    if (id === 'play') { const svg = b.querySelector('svg'); const want = player.playing ? 'pause' : 'play'; if (b.dataset.ic !== want) { svg.outerHTML = icon(want, 20); b.dataset.ic = want; } b.classList.toggle('on', player.playing); }
    if (id === 'record') b.classList.toggle('on', state.recording);
    if (id === 'loop') b.classList.toggle('on', state.loop);
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}

on('tool', updateToolbar);
on('selrange', () => { updateToolbar(); renderStatus(); });
on('selection', () => { updateToolbar(); timeline.invalidate(); });
on('layout', () => requestAnimationFrame(() => (timeline.fitted ? timeline.fit(true) : timeline.invalidate())));

// ─── Clock and meter ──────────────────────────────────────────────────────────

function updateClock(tm) {
  const n = $('#lcdTime');
  if (n) n.textContent = fmtTime(tm ?? player.time());
  renderStatusPos(tm);
}

on('meter', m => {
  const cv = $('#meter');
  if (!cv) return;
  const dpr = Math.min(2, devicePixelRatio || 1);
  const W = 90, H = 18;
  if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; cv.style.width = `${W}px`; cv.style.height = `${H}px`; }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const pos = v => { const db = ops.lin2db(v); return Math.max(0, Math.min(1, (db + 60) / 60)); };
  const dark = document.documentElement.dataset.theme === 'dark';
  for (let i = 0; i < 2; i++) {
    const y = 2 + i * 8;
    ctx.fillStyle = dark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.08)';
    ctx.fillRect(0, y, W, 6);
    const w = pos(m.peaks[i]) * W;
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, '#16a34a'); g.addColorStop(0.75, '#16a34a'); g.addColorStop(0.9, '#eab308'); g.addColorStop(1, '#dc2626');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, w, 6);
    const hx = pos(m.hold[i]) * W;
    if (hx > 1) { ctx.fillStyle = m.hold[i] >= 1 ? '#dc2626' : dark ? '#fff' : '#333'; ctx.fillRect(Math.min(W - 2, hx), y, 2, 6); }
  }
  const peak = Math.max(m.hold[0], m.hold[1]);
  const lab = $('#lcdDb');
  if (lab) { lab.textContent = peak > 0.00001 ? `${Math.round(ops.lin2db(peak))}` : '−∞'; lab.classList.toggle('clip', peak >= 1); }
});

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const zoomVal = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' });
  zoomVal.addEventListener('click', () => {
    const r = zoomVal.getBoundingClientRect();
    showMenu([
      { label: 'Fit project', icon: 'fitWidth', action: () => timeline.fit() },
      { label: 'Zoom to selection', action: () => { const s = selRange(); if (s) timeline.zoomToRange(s.startSec, s.endSec); }, disabled: noSel },
      '-',
      ...[[1, '1 s'], [5, '5 s'], [10, '10 s'], [30, '30 s'], [60, '1 min'], [300, '5 min']].map(([sec, l]) => ({ label: t('{len} visible', { len: l }), action: () => timeline.zoomTo(timeline.viewW / sec, 0) })),
    ], r.left, r.top - 8 - 240);
  });
  $('#statusbar').replaceChildren(
    el('div.sb-group.sb-pos', el('span', { html: icon('wave', 14) }), el('span', { id: 'sbPos' })),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('div.sb-rate', { id: 'sbRate' }),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group',
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', html: icon('zoomOut', 16), onclick: () => timeline.zoomStep(-1) }),
      zoomVal,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', html: icon('zoomIn', 16), onclick: () => timeline.zoomStep(1) }),
      el('div.tb-sep'),
      el('button.icon-btn.sm', { id: 'fitW', 'data-tip': 'Fit project', 'data-key': 'Mod+0', html: icon('fitWidth', 16), onclick: () => timeline.fit() })),
  );
}

function renderStatusPos(tm) {
  const doc = state.active, n = $('#sbPos');
  if (!n || !doc) return;
  const sel = selRange();
  n.textContent = sel
    ? t('Selection {a} – {b} ({len})', { a: fmtTime(sel.startSec), b: fmtTime(sel.endSec), len: fmtTime(sel.endSec - sel.startSec) })
    : `${fmtTime(tm ?? player.time())} / ${fmtTime(doc.duration)}`;
}

function renderStatus() {
  const doc = state.active;
  document.body.classList.toggle('no-doc', !doc);
  if (!$('#zoomVal')) return;
  if (!doc) { $('#zoomVal').textContent = ''; $('#sbPos').textContent = ''; $('#sbRate').textContent = ''; return; }
  $('#zoomVal').textContent = `${timeline.zoomPercent} %`;
  $('#fitW')?.classList.toggle('on', timeline.fitted);
  $('#sbRate').textContent = `${(doc.sampleRate / 1000).toLocaleString(LANG)} kHz · ${doc.channels === 1 ? t('Mono') : t('Stereo')}`;
  renderStatusPos();
  updateClock();
}

on('zoom', renderStatus);

// ─── Context menus ────────────────────────────────────────────────────────────

on('clipmenu', ({ x, y, tm }) => {
  const doc = state.active, s = state.selection;
  if (!s) return;
  showMenu([
    { label: 'Split here', icon: 'splitClip', action: () => doc.change('Split clip', () => doc.splitClip(doc.clip(s.objId), tm)) },
    { label: 'Select clip', action: () => actions.selectClipRange(s.objId) },
    '-',
    { label: 'Cut', icon: 'scissors', key: 'Mod+X', action: () => copy(true) },
    { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copy() },
    { label: 'Duplicate clip', icon: 'duplicate', key: 'Mod+D', action: actions.duplicateClip },
    '-',
    { label: 'Normalize', icon: 'normalize', action: () => actions.normalize(state.opts.normalize.targetDb) },
    { label: 'Reverse', icon: 'reverse', action: () => actions.reverse() },
    { label: 'Remove fades', icon: 'fadeIn', action: () => doc.change('Remove fades', () => { const c = doc.clip(s.objId); c.fadeInSec = c.fadeOutSec = 0; }) },
    '-',
    { label: 'Delete clip', icon: 'trash', key: 'Delete', action: () => actions.deleteClip(s.objId) },
  ], x, y);
});

on('lanemenu', ({ x, y, tm, trackId }) => {
  const sel = selRange();
  showMenu([
    { label: 'Paste', key: 'Mod+V', disabled: !clipboard, action: () => { player.seek(tm); if (trackId) state.trackId = trackId; paste(); } },
    { label: 'Add marker here', icon: 'marker', action: () => actions.addMarker(tm) },
    { label: 'Add audio file here…', icon: 'audioFile', action: async () => { const f = await pick({ accept: 'audio/*,video/*', multiple: true }); if (f.length) importFiles(f, { trackId, at: Math.max(0, tm) }); } },
    '-',
    { label: 'Delete selection', icon: 'scissors', disabled: !sel, action: actions.deleteSelection },
    { label: 'Trim to selection', icon: 'trim', disabled: !sel, action: actions.keepSelection },
    { label: 'Silence selection', icon: 'silence', disabled: !sel, action: actions.silenceSelection },
    '-',
    { label: 'Select all', key: 'Mod+A', action: actions.selectAll },
    { label: 'Add track', icon: 'addTrack', action: () => emit('trackcmd', { cmd: 'add' }) },
  ], x, y);
});

on('rulermenu', ({ x, y, tm, marker }) => {
  showMenu([
    { label: 'Play from here', icon: 'play', action: () => play(Math.max(0, tm)) },
    { label: 'Add marker here', icon: 'marker', action: () => actions.addMarker(Math.max(0, tm)) },
    marker ? { label: 'Rename marker…', action: () => emit('editmarker', marker) } : null,
    marker ? { label: 'Delete marker', icon: 'trash', action: () => actions.deleteMarker(marker) } : null,
  ], x, y);
});

on('editmarker', id => {
  sidebar.show('markers');
  if (isMobile()) document.body.classList.add('side-open');
  requestAnimationFrame(() => {
    const doc = state.active;
    const i = [...doc.markers].sort((a, b) => a.timeSec - b.timeSec).findIndex(m => m.id === id);
    const n = document.querySelectorAll('.mk-label')[i];
    n?.focus(); n?.select();
  });
});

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
    ['Playback', [['Space', 'Play / pause'], ['R', 'Record'], ['L', 'Loop selection'], ['Home', 'Go to start'], ['End', 'Go to end'], ['←→', 'Back / forward 5 s (Shift: 1 s)'], ['M', 'Add marker'], ['Mod+←→', 'Previous / next marker']]],
    ['Editing', [['V', 'Select'], ['B', 'Split tool'], ['H', 'Hand (or hold Space and drag)'], ['S', 'Split at playhead'], ['Delete', 'Delete selection or clip'], ['Mod+T', 'Trim to selection'], ['Mod+L', 'Silence selection'], ['Mod+A', 'Select all'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Mod+X', 'Cut'], ['Mod+C', 'Copy'], ['Mod+V', 'Paste'], ['Mod+D', 'Duplicate clip'], ['Shift', 'Extend the selection'], ['Alt', 'Drag without snapping']]],
    ['Project', [['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as / Convert'], ['Mod+E', 'Export selection'], ['Mod+I', 'Add audio file'], ['Mod+=', 'Zoom in'], ['Mod+-', 'Zoom out'], ['Mod+0', 'Fit project'], ['Mod+3', 'Zoom to selection'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 760, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', k.includes('+') || k.length <= 6 ? keyLabel(k) : t(k))), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About Audio Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', 'Audio Studio'),
      el('p', t('A multi-track audio editor that runs entirely in your browser. Your recordings and files are opened, edited and saved on this computer and are never uploaded anywhere.')),
      el('p.muted', t('Built with the Web Audio API and LAME (lamejs) for MP3. Works offline once loaded.'))),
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
    const url = thumbnail(doc);
    if (url) recent.setThumb(doc.recentId, url, doc.duration);
  }, delay));
}

/** The waveform of the first clip as a small picture. */
function thumbnail(doc) {
  const src = doc.clips[0] && doc.source(doc.clips[0].sourceId);
  if (!src) return null;
  const c = document.createElement('canvas');
  c.width = 240; c.height = 120;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff7ed'; ctx.fillRect(0, 0, 240, 120);
  ctx.fillStyle = '#d97706';
  const pk = src.peaks[0];
  const n = pk.min2.length;
  for (let x = 0; x < 240; x++) {
    let lo = 0, hi = 0;
    for (let b = Math.floor(x * n / 240); b < Math.max(Math.floor(x * n / 240) + 1, Math.floor((x + 1) * n / 240)); b++) { lo = Math.min(lo, pk.min2[b] ?? 0); hi = Math.max(hi, pk.max2[b] ?? 0); }
    ctx.fillRect(x, 60 - hi * 54, 1, Math.max(1, (hi - lo) * 54));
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
  try {
    const doc = await withBusy('Opening…', async p => project.restoreProject(r.data, await kept.files(r.id), p));
    Object.assign(doc, { id: r.id, name: r.name, dirty: true });
    addDoc(doc);
  } catch (err) {
    console.warn(err);
    toast(t('"{name}" could not be restored.', { name: r.name }), { kind: 'error', timeout: 6000 });
  }
}

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), kept.list()]);
  recentCache = list;
  const start = $('#start');
  if (state.active) return;
  const card = (ic, title, desc, fn) => el('button.start-card', { onclick: fn },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const tile = (r, meta, open, tip, drop) => el('button.recent', { title: r.name, onclick: open },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('audioFile', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', meta),
    el('span.recent-x', { 'data-tip': tip, html: icon('close', 12), onclick: async e => { e.stopPropagation(); await drop(); renderStart(); } }));
  const recentEls = recentCache.slice(0, 12).map(r => tile(r, [r.pages ? fmtTime(r.pages, { ms: false }) : '', new Date(r.date).toLocaleDateString(LANG)].filter(Boolean).join(' · '), () => openRecent(r), 'Remove from list', () => recent.forget(r.id)));
  const lostEls = lost.map(r => tile(r, new Date(r.date).toLocaleString(LANG, { dateStyle: 'short', timeStyle: 'short' }), () => restoreKept(r), 'Discard', () => kept.discard([r])));
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', 'Audio Studio'), el('p', t('Record, cut, clean up and convert audio. Everything happens on your computer; nothing is uploaded.')))),
    lostEls.length ? el('div.start-lost', el('div.start-h', el('span', { html: icon('undo', 16) }), el('span', t('Unsaved work from your last visit')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { if (await kept.discard(lost)) renderStart(); } }, t('Discard all'))), el('div.recent-grid', ...lostEls)) : null,
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('wave', 34) }),
      el('div.sd-title', t('Drop audio or video files here')),
      el('div.sd-sub', t('or')),
      el('div.row', el('button.btn.primary.lg', { onclick: openDialog }, t('Open a file…')), el('button.btn.lg', { onclick: toggleRecord }, el('span.rec-dot'), t('Record'))),
      el('div.sd-keys', `${keyLabel('Mod+O')} · ${t('MP3, WAV, FLAC, OGG, M4A, MP4, MOV, WebM')}`),
      el('div.sd-privacy', el('span', { html: icon('shield', 14) }), t('Offline · private: your audio never leaves this device.'), checkNote())),
    el('div.start-grid',
      card('scissors', 'Trim & cut audio', 'Keep a part or remove the middle, to the millisecond', () => withFile(() => { toast(t('Drag over the waveform to select, then press Trim or Delete.'), { timeout: 6000 }); })),
      card('download', 'Convert format', 'To MP3, WAV, M4A, OGG or FLAC', () => withFile(() => saveAs())),
      card('video', 'Audio from video', 'Get the sound of an MP4, MOV or WebM as MP3 or WAV', openVideo),
      card('merge', 'Merge audio files', 'Join files one after another, with a crossfade', () => runTool('merge')),
      card('normalize', 'Normalize & boost', 'Make quiet recordings louder without clipping', () => withFile(() => runTool('normalize'))),
      card('fadeIn', 'Fade in / fade out', 'Smooth starts and endings, linear or exponential', () => withFile(() => runTool('fade'))),
      card('voice', 'Voice cleanup', 'Rumble filter and gentle compression for speech', () => withFile(() => runTool('voice'))),
      card('mic', 'Record audio', 'Record from your microphone straight into a track', toggleRecord),
      card('noise', 'Remove noise', 'Take hiss, hum and fans out of a recording', () => withFile(() => runTool('noise'))),
      card('speed', 'Speed & pitch', 'Slower or faster in the same voice, or higher and lower', () => withFile(() => runTool('speed'))),
      card('silence', 'Remove silence', 'Cut out pauses and dead air in one go', () => withFile(() => runTool('silence'))),
      card('tracks', 'Mix several tracks', 'Put voice, music and sounds on tracks of their own', () => { newProject(); toast(t('Drop audio files on the tracks, or press R to record.'), { timeout: 6000 }); })),
    el('div.start-new', el('button.link-btn', { onclick: () => newProject() }, t('Start an empty project'))),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent files')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
  ));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = state.active ? t('Drop on a track to add it there, or elsewhere to open it in a new tab.') : t('Drop to open'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0; document.body.classList.remove('dragging-files');
    const files = [...e.dataTransfer.files];
    const onLanes = state.active && document.elementFromPoint(e.clientX, e.clientY)?.closest('.tl-lanes');
    if (onLanes) {
      const p = timeline.local(e);
      const tr = state.active.tracks[Math.floor(p.y / timeline.H)];
      return importFiles(files, { trackId: tr?.id, at: Math.max(0, timeline.tAt(p.x)) });
    }
    const handles = [];
    for (const item of e.dataTransfer.items || []) {
      try { handles.push(item.getAsFileSystemHandle ? await item.getAsFileSystemHandle() : null); } catch { handles.push(null); }
    }
    openFiles(files, handles.length === files.length ? handles : []);
  });
})();

async function insertFile() {
  const files = await pick({ accept: 'audio/*,video/*', multiple: true });
  if (files.length) importFiles(files, { trackId: state.trackId });
}

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName) && !['range', 'checkbox', 'radio', 'button'].includes(n.type)));

function deleteKey() {
  if (selRange()) return actions.deleteSelection();
  if (state.selection) actions.deleteClip(state.selection.objId);
}

function nudgePlayhead(d) { player.seek(Math.max(0, player.time() + d)); timeline.scrollIntoView(player.time()); }

function jumpMarker(dir) {
  const doc = state.active; if (!doc) return;
  const tm = player.time();
  const list = doc.markers.map(m => m.timeSec).sort((a, b) => a - b);
  const target = dir > 0 ? list.find(x => x > tm + 0.01) : [...list].reverse().find(x => x < tm - 0.01);
  if (target !== undefined) actions.jumpTo(target); else if (dir < 0) actions.jumpTo(0);
}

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
      e: () => exportSelection(),
      i: () => insertFile(),
      '=': () => timeline.zoomStep(1), '+': () => timeline.zoomStep(1), '-': () => timeline.zoomStep(-1),
      0: () => timeline.fit(), 3: () => { const s = selRange(); if (s) timeline.zoomToRange(s.startSec, s.endSec); },
      w: () => isMac && state.active && closeDoc(state.active),
    }[k];
    if (handled && !(typing && ['=', '+', '-', '0', '3', 'e', 'i'].includes(k))) { if (k !== 'w' || isMac) { e.preventDefault(); handled(); return; } }
    if (typing) return;
    if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (k === 'y') { e.preventDefault(); redo(); return; }
    if (!state.active) return;
    if (k === 'a') { e.preventDefault(); actions.selectAll(); return; }
    if (k === 'd') { e.preventDefault(); actions.duplicateClip(); return; }
    if (k === 't') { e.preventDefault(); actions.keepSelection(); return; }
    if (k === 'l') { e.preventDefault(); actions.silenceSelection(); return; }
    if (k === 'c') { if (copy()) e.preventDefault(); return; }
    if (k === 'x') { if (copy(true)) e.preventDefault(); return; }
    if (k === 'v') { if (paste()) e.preventDefault(); return; }
    if (e.shiftKey && k === 'n') { e.preventDefault(); emit('trackcmd', { cmd: 'add' }); return; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); jumpMarker(e.key === 'ArrowRight' ? 1 : -1); return; }
  }
  if (mod && e.altKey) {
    if (k === 'n' || e.code === 'KeyN') { e.preventDefault(); newProject(); return; }
    if (k === 'i' || e.code === 'KeyI') { e.preventDefault(); runTool('properties'); return; }
  }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (!isMac && e.ctrlKey && e.key === 'F4' && state.active) { e.preventDefault(); closeDoc(state.active); return; }
  if (typing) return;
  if (e.key === '?') { showShortcuts(); return; }
  if (k === 'r' && !mod && !e.altKey) { e.preventDefault(); toggleRecord(); return; }
  if (!state.active) return;

  if (e.key === ' ') {
    e.preventDefault();
    if (e.target.closest?.('button') && e.target.closest('.dialog')) return;
    timeline.spaceDown = true;
    timeline.spaceUsed = false;
    return;
  }
  if (e.key === 'Escape') {
    if (state.recording) { stopRecording(true); return; }
    if (state.tool !== 'select') setTool('select');
    else if (state.selection) select(null);
    else clearSel();
    timeline.invalidate();
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteKey(); return; }
  if (e.key === 'Home') { e.preventDefault(); actions.jumpTo(0); return; }
  if (e.key === 'End') { e.preventDefault(); actions.jumpTo(state.active.duration); return; }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); nudgePlayhead((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 5)); return; }
  if (mod || e.altKey) return;
  const keys = { v: () => chooseTool('select'), b: () => chooseTool('split'), h: () => chooseTool('hand'), s: actions.split, l: toggleLoop, m: () => actions.addMarker() };
  if (keys[k]) { e.preventDefault(); keys[k](); }
});

// Space: tap to play/pause, hold and drag to pan
document.addEventListener('keyup', e => {
  if (e.key !== ' ' || !timeline.spaceDown) return;
  timeline.spaceDown = false;
  if (!timeline.spaceUsed && !isTyping(e.target) && !document.querySelector('.backdrop.show')) togglePlay();
});
document.addEventListener('pointerdown', () => { if (timeline.spaceDown) timeline.spaceUsed = true; }, true);

addEventListener('beforeunload', e => {
  if (state.docs.some(d => d.dirty)) { e.preventDefault(); e.returnValue = ''; }
});

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async params => {
    for (const handle of params.files || []) {
      const f = await handle.getFile();
      await openBytes(new Uint8Array(await f.arrayBuffer()), f.name, { handle, video: ops.isVideoFile(f) });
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
  if (e.target.closest('.mk-time')) setTimeout(closeSheets, 120);
});
buildStatus();
activate(null);
emit('meter', player.meter);

// Expose for debugging and tests
window.audioStudio = { state, app, timeline, player, sidebar, inspector, actions, tools, ops, engine, openBytes, openFiles, importFiles, kept, project, save, saveAs, undo, redo, analyzeMix, select, setTool, toggleRecord, stopRecording, formatBytes };

document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);

// ─── Export button (shared title-bar button; Save as PDF and Print in every app) ───
async function audioFile(format) {
  const doc = state.active;
  if (!doc.duration) { toast(t('There is nothing to export yet.'), { kind: 'warn' }); return null; }
  const out = await withBusy('Exporting…', p => tools.exportAudio(doc, { format, onProgress: p }));
  return { ...out, name: `${tools.stem(doc.name)}.${out.ext}` };
}
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {
    wav: () => audioFile('wav16'),
    mp3: () => audioFile('mp3-192'),
  },
  enabled: () => !!state.active,
  items: () => [
    { label: 'Save as / Convert…', icon: 'download', key: 'Mod+Shift+S', action: saveAs },
    { label: 'Export selection…', icon: 'download', key: 'Mod+E', action: exportSelection, disabled: noSel },
    { label: 'Split at markers…', icon: 'marker', action: () => runTool('splitMarkers') },
  ],
  // PDF and print: a waveform sheet of every track, with a time ruler and the markers.
  pages: async () => {
    const doc = state.active;
    const W = 2339, H = 1654, m = 90; // A4 landscape at 200 dpi
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    const dur = Math.max(doc.duration, 0.001);
    g.fillStyle = '#18181b'; g.font = '600 40px system-ui, sans-serif';
    g.fillText(doc.name, m, m + 30);
    g.fillStyle = '#71717a'; g.font = '26px system-ui, sans-serif';
    g.fillText(`${fmtTime(dur)} · ${doc.sampleRate} Hz · ${doc.channels === 1 ? 'mono' : 'stereo'}`, m, m + 76);
    const top = m + 150, left = m + 220, right = W - m, bottom = H - m;
    const px = sec => left + (right - left) * sec / dur;
    // Ruler
    const step = [0.1, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].find(s => dur / s <= 14) || 3600;
    g.strokeStyle = '#d4d4d8'; g.lineWidth = 2; g.fillStyle = '#52525b'; g.font = '22px ui-monospace, monospace';
    for (let s = 0; s <= dur + 1e-9; s += step) {
      const x = px(s);
      g.beginPath(); g.moveTo(x, top - 34); g.lineTo(x, bottom); g.stroke();
      g.fillText(fmtTime(s, { ms: step < 1 }), x + 6, top - 12);
    }
    const lane = Math.min(260, (bottom - top) / Math.max(1, doc.tracks.length));
    doc.tracks.forEach((tr, ti) => {
      const y0 = top + ti * lane, mid = y0 + lane / 2, amp = lane * 0.42;
      g.fillStyle = '#3f3f46'; g.font = '600 26px system-ui, sans-serif';
      g.fillText(tr.name.slice(0, 16), m, mid + 9);
      for (const cl of doc.clipsOn(tr.id)) {
        const src = doc.source(cl.sourceId);
        const x0 = px(cl.startSec), x1 = px(cl.startSec + cl.durationSec);
        g.fillStyle = (tr.color || '#0ea5e9') + '22';
        g.fillRect(x0, y0 + 6, x1 - x0, lane - 12);
        if (!src) continue;
        const data = src.buffer.getChannelData(0), rate = src.buffer.sampleRate;
        g.strokeStyle = tr.color || '#0ea5e9'; g.lineWidth = 1.4;
        g.beginPath();
        const cols = [];
        for (let x = Math.floor(x0); x < x1; x++) {
          const a = cl.offsetSec + ((x - x0) / (right - left)) * dur * cl.speed;
          const b = a + (dur / (right - left)) * cl.speed;
          let lo = 0, hi = 0;
          const i0 = Math.max(0, Math.floor(a * rate)), i1 = Math.min(data.length, Math.ceil(b * rate));
          const stride = Math.max(1, Math.floor((i1 - i0) / 400));
          for (let i = i0; i < i1; i += stride) { const v = data[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
          cols.push([x, lo, hi]);
        }
        // Scale quiet recordings up so the shape stays readable on paper.
        const peak = Math.max(0.05, ...cols.map(([, lo, hi]) => Math.max(-lo, hi)));
        const k = Math.min(1 / peak, 8) * amp;
        for (const [x, lo, hi] of cols) { g.moveTo(x + 0.5, mid - hi * k); g.lineTo(x + 0.5, mid - lo * k + 1); }
        g.stroke();
      }
    });
    g.fillStyle = '#e11d48'; g.strokeStyle = '#e11d48'; g.lineWidth = 2; g.font = '22px system-ui, sans-serif';
    for (const mk of doc.markers) {
      const x = px(mk.timeSec);
      g.beginPath(); g.moveTo(x, top - 30); g.lineTo(x, bottom); g.stroke();
      if (mk.label) g.fillText(mk.label, x + 6, bottom + 30);
    }
    return { name: doc.name, images: [{ canvas: c, width: 841.89, height: 595.28 }] };
  },
});

recoverTakes();

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
registerEntry({
  active: () => state.active,
  tasks: {
    open: openFiles,
    'from-video': async files => { await openFiles(files); if (state.active) await tools.exportTool({ title: 'Save the audio' }); },
  },
});
