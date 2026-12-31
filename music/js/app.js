// app.js
// Application shell: menus, toolbar, tabs, files, recording, shortcuts and the actions that
// every part of the interface calls.

import { state, emit, on, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles, promptDialog, initTooltips, isMac, keyLabel } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { Song, LANES, COLORS, uid } from './doc.js';
import { Player, clipNotes, prepareTrack } from './engine.js';
import { Timeline } from './timeline.js';
import { Dock } from './dock.js';
import { Sidebar } from './sidebar.js';
import { Inspector } from './inspector.js';
import { Recorder, Keys, placeNotes, takes, rebuild } from './recorder.js';
import { STYLES, TEMPLATES, LOOPS, loopById, loopNotes, buildTemplate, newIdea } from './loops.js';
import { generate, randomSeed } from './generator.js';
import { balance, applyBalance, roleOf, loudness } from './automix.js';
import { instrumentById } from './instruments.js';
import { kitById, PADS } from './kits.js';
import { voicing, clamp, mod, pitchClass } from './theory.js';
import { findBpm } from './process.js';
import * as project from './project.js';
import * as dialogs from './dialogs.js';
import * as noise from './noise.js';
import * as recent from './recent.js';
import { onLeave, stored, notKept, isFull, askDiscard, RETRY } from '../../shared/safety.js';
import { songSheets } from './sheet.js';

const { stem, safeName, EXT, safety } = project;
const actions = {};
const player = new Player();
const recorder = new Recorder(player);
const timeline = new Timeline($('#timeline'), player, actions);
const dock = new Dock($('#dock'), { player, actions, play: livePlay });
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), timeline, player, actions });
const inspector = new Inspector($('#inspector'), player, actions, recorder);
const keys = new Keys(livePlay, () => state.active?.track);
const song = () => state.active;
player.metronome = state.metronome;
initTooltips();
document.body.classList.toggle('mac', isMac);
if (prefs('inspector') === false) document.body.classList.add('insp-collapsed');

// ─── Phones ───────────────────────────────────────────────────────────────────

const mobileQuery = matchMedia('(max-width: 760px)'), isMobile = () => document.body.classList.contains('mobile');
function applyMobile() { document.body.classList.toggle('mobile', mobileQuery.matches); document.body.classList.remove('side-open', 'insp-open'); if (mobileQuery.matches && !prefs('dock')) state.dock = null; if ($('#toolbar').childElementCount) updateToolbar(); }
mobileQuery.addEventListener('change', () => { applyMobile(); emit('layout'); });
applyMobile();
function closeSheets() { if (document.body.classList.contains('side-open') || document.body.classList.contains('insp-open')) { document.body.classList.remove('side-open', 'insp-open'); updateToolbar(); } }

// ─── Songs and tabs ───────────────────────────────────────────────────────────

function activate(s) {
  if (state.active === s && s) return renderChrome();
  if (state.recording) stopRecording();
  player.setSong(s); state.active = s; document.body.classList.toggle('no-doc', !s); document.body.classList.toggle('has-doc', !!s);
  timeline.setSong(s); sidebar.setSong(s); inspector.setSong(s); dock.setSong(s); if (!s) renderStart(); renderChrome();
  if (s) readySound(s);
}
function renderChrome() {
  const s = song(); renderTabs(); $('#docTitle').textContent = s ? `${s.name}${s.dirty ? ' •' : ''}` : 'Music Studio';
  document.title = s ? `${s.dirty ? '• ' : ''}${s.name} – Music Studio` : (window.__seoTitle ??= document.title); renderStatus(); updateToolbar();
}
function renderTabs() {
  $('#tabstrip').replaceChildren(...state.songs.map(s => {
    const tab = el(`div.tab${s === state.active ? '.on' : ''}${s.dirty ? '.dirty' : ''}`, { role: 'tab', title: s.name }, el('span.tab-icon', { html: icon('chord', 14) }), el('span.tab-name', s.name), el('button.tab-close', { 'aria-label': t('Close'), html: s.dirty ? `<span class="dot"></span>${icon('close', 12)}` : icon('close', 12), onclick: e => { e.stopPropagation(); closeSong(s); } }));
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(s); }); tab.addEventListener('auxclick', e => { if (e.button === 1) closeSong(s); }); return tab;
  }), ...(state.songs.length ? [el('button.icon-btn.tab-add', { 'data-tip': 'New song', html: icon('plus', 16), onclick: () => actions.newSong() })] : []));
}

/** The chosen track can be played on the keys at once: its sounds are fetched as soon as it is chosen. */
let readyFor = ''; function readySound(s) { const tr = s.track, id = tr ? `${tr.inst || tr.kit}:${tr.sound?.octave || 0}` : ''; if (tr && id !== readyFor) { readyFor = id; prepareTrack(tr); } }
let editTimer = 0; const safeTimers = new Map();
function addSong(s, { play = false } = {}) {
  state.songs.push(s); safety.hold(s.id);
  s.addEventListener('change', e => {
    const why = e.detail.reason; if (why === 'edit' || why === 'saved') keepSafe(s); if (s !== state.active) return;
    readySound(s); timeline.update(); dock.update(why); inspector.update(); if (why !== 'live') sidebar.update();
    if (why === 'live') { player.refresh({ live: true }); renderStatus(); return; }
    if (why === 'edit') { clearTimeout(editTimer); editTimer = setTimeout(() => player.refresh(), 12); }
    renderChrome();
  });
  activate(s); if (play) player.play(0); return s;
}
/** A copy in the browser after each change, so a crash or a closed window loses nothing. */
function keepSafe(s, wait = 1500) {
  clearTimeout(safeTimers.get(s.id)); if (!s.dirty) { waiting.delete(s); safety.drop(s.id); return; }
  // Working without a pause must not put the copy off forever
  if (!waiting.has(s)) waiting.set(s, Date.now());
  safeTimers.set(s.id, setTimeout(() => storeSafe(s), Math.max(0, Math.min(wait, waiting.get(s) + 15000 - Date.now()), full + RETRY - Date.now())));
}
const waiting = new Map(); let full = 0;   // song → since when it has changes that are not stored; when the storage was found full
async function storeSafe(s) {
  clearTimeout(safeTimers.get(s.id)); waiting.delete(s); if (!state.songs.includes(s) || !s.dirty) return;
  try { await safety.keep(s, s === state.active ? timeline.thumb() : null); full = 0; stored(); if (!state.songs.includes(s) || !s.dirty) safety.drop(s.id); } catch (err) { console.warn(err); if (isFull(err)) { full = Date.now(); notKept(s.name); keepSafe(s); } }
}
onLeave(() => { for (const s of [...waiting.keys()]) storeSafe(s); });
/** Recordings that a crash or a closed window cut off become unsaved songs on the start screen. */
async function recoverTakes() {
  let n = 0;
  for (const x of await takes.lost()) try {
    const src = rebuild(x);
    if (src) { const s = new Song(src.name), tr = s.addTrack({ kind: 'audio', name: src.name }); s.sources.set(src.id, src); s.addAudioClip(tr.id, 0, src, { name: src.name, fadeIn: .005, fadeOut: .02 }); await safety.keep(s, null); n++; }
    await x.forget();
  } catch (err) { console.warn('take', err); }
  if (n && !song()) renderStart();
}

async function closeSong(s, { force = false } = {}) {
  if (s.dirty && !force) {
    activate(s); const res = await dialog({ title: 'Save changes?', body: el('p.dlg-text', t('Do you want to save the changes to "{name}" before closing?', { name: s.name })), buttons: [{ label: "Don't save", value: 'discard' }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Save', value: 'save', primary: true }] });
    if (!res || (res === 'save' && !(await save()))) return false;
  }
  clearTimeout(safeTimers.get(s.id)); waiting.delete(s); const i = state.songs.indexOf(s); state.songs.splice(i, 1); await safety.drop(s.id); safety.release(s.id); if (state.active === s) activate(state.songs[Math.min(i, state.songs.length - 1)] || null); else renderChrome(); return true;
}

const named = base => { const names = state.songs.map(s => s.name); let n = base, i = 2; while (names.includes(n)) n = `${base} ${i++}`; return n; };
function blankSong({ tracks = true } = {}) {
  const s = new Song(named(t('New song'))); if (tracks) { s.addTrack({ kind: 'drums', name: t('Drums') }); s.addTrack({ kind: 'inst', inst: 'piano', name: t('Piano') }); s.trackId = s.tracks[0].id; } s.dirty = false; return addSong(s);
}
function fromTemplate(id, { play = false } = {}) { const tp = TEMPLATES.find(x => x.id === id); if (!tp) return null; const s = new Song(named(t(tp.name))); buildTemplate(s, id, t); s.dirty = false; if (isMobile()) closeSheets(); return addSong(s, { play }); }
function makeSong(o, { play = false } = {}) { const s = new Song('Song'); generate(s, o, t); s.name = s.meta.title = named(s.name); s.dirty = true; addSong(s, { play }); keepSafe(s, 300); return s; }

// ─── Opening ──────────────────────────────────────────────────────────────────

const AUDIO_ACCEPT = 'audio/*,video/mp4,video/webm,.wav,.mp3,.m4a,.aac,.flac,.ogg,.oga,.opus,.aif,.aiff,.weba';
const busy = async (label, fn) => { const p = progress(label); try { return await fn(v => p.set(v)); } finally { p.done(); } };

async function openDialog() {
  if (window.showOpenFilePicker) {
    try { const hs = await showOpenFilePicker({ multiple: true, types: [{ description: t('Songs, audio and MIDI'), accept: { 'application/octet-stream': [`.${EXT}`], 'audio/*': ['.wav', '.mp3', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.aif', '.aiff'], 'audio/midi': ['.mid', '.midi', '.kar'] } }] }); return openFiles(await Promise.all(hs.map(h => h.getFile())), { handles: hs }); } catch (err) { if (err.name === 'AbortError') return null; }
  }
  const files = await pickFiles({ accept: `.${EXT},${AUDIO_ACCEPT},.mid,.midi,.kar`, multiple: true }); return files.length ? openFiles(files) : null;
}
/** Projects open in their own tab. Audio and MIDI go into the open song, or start a new one. */
async function openFiles(files, { handles = [], trackId = null, beat = null, own = false } = {}) {
  let last = null; const media = [], midi = [];
  for (const [i, f] of files.entries()) {
    const head = new Uint8Array(await f.slice(0, 12).arrayBuffer());
    if (new RegExp(`\\.${EXT}$`, 'i').test(f.name) || (project.isProject(head) && !project.isMediaFile(f))) last = await openProject(new Uint8Array(await f.arrayBuffer()), f.name, { handle: handles[i] }) || last; else if (project.isMidiFile(head) || /\.(mid|midi|kar)$/i.test(f.name)) midi.push(f); else if (project.isMediaFile(f) || project.detectFormat(head)) media.push(f); else toast(t('"{name}" is not a song, audio or MIDI file.', { name: f.name }), { kind: 'warn', timeout: 5000 });
  }
  for (const f of midi) last = await importMidi(f, own) || last; if (media.length) last = await importAudio(media, { trackId, beat, own }) || last; return last;
}
async function openProject(bytes, name, { handle = null, recentId = null } = {}) {
  try {
    const s = await busy('Opening the song…', () => project.openProject(bytes)); s.name = stem(name) || s.name; s.fileHandle = handle; s.recentId = recentId || uid('r'); addSong(s);
    if (s.missing) toast(t('{n} recordings are missing in this file.', { n: s.missing }), { kind: 'warn', timeout: 7000 }); remember(s, bytes, handle, name); return s;
  } catch (err) { console.warn(err); toast(t('"{name}" could not be opened. It is not a Music Studio song or it is damaged.', { name }), { kind: 'error', timeout: 7000 }); return null; }
}
async function remember(s, bytes, handle, name) { const id = await recent.remember({ id: s.recentId, name, size: bytes.length, handle, bytes: handle ? null : bytes }); s.recentId = id || s.recentId; if (s === song()) recent.setThumb(s.recentId, timeline.thumb(), s.end * s.spb); }

async function importMidi(file, own = false) {
  const bytes = new Uint8Array(await file.arrayBuffer()); let s = song(); const fresh = own || !s || (!s.clips.length && !s.undoStack.length);
  try { if (!s || own) { s = new Song(named(stem(file.name))); const n = project.importMidi(s, bytes, { fresh: true, names: t }); if (!n) throw new Error('empty'); s.dirty = true; addSong(s); } else { const n = s.change('Import MIDI', () => { if (fresh) for (const tr of [...s.tracks]) s.removeTrack(tr.id); return project.importMidi(s, bytes, { fresh, names: t }); }); if (!n) { s.undo(); throw new Error('empty'); } } timeline.fit(); toast(t('MIDI file added. Every track can be edited and given another sound.'), { kind: 'success' }); return s; } catch (err) { console.warn(err); toast(t('"{name}" could not be read as a MIDI file.', { name: file.name }), { kind: 'error', timeout: 6000 }); return null; }
}

async function importAudio(files, { trackId = null, beat = null, own = false } = {}) {
  let s = song(); if (!s || own) s = blankSong({ tracks: false }); let at = beat ?? Math.round(player.beat() / s.beatsPerBar) * s.beatsPerBar;
  for (const f of files) {
    let src; try { src = await busy('Reading the recording…', () => project.readAudio(f)); } catch (err) { console.warn(err); toast(t('"{name}" could not be read. This browser may not know the format.', { name: f.name }), { kind: 'error', timeout: 7000 }); continue; }
    const first = !s.clips.length, loop = src.bpm && src.buffer.duration < 34;
    s.change('Import audio', () => {
      s.sources.set(src.id, src); if (first && src.bpm) s.setTempo(src.bpm);
      let tr = trackId && s.trackById(trackId); if (tr?.kind !== 'audio') tr = s.addTrack({ kind: 'audio', name: src.name.slice(0, 40) }); s.trackId = tr.id;
      // Short pieces that fill whole bars are loops: they follow the tempo and repeat
      const beats = src.bpm ? src.buffer.duration * src.bpm / 60 : 0, whole = loop && Math.abs(beats / s.beatsPerBar - Math.round(beats / s.beatsPerBar)) < .04 && beats > s.beatsPerBar - .2;
      const c = s.addAudioClip(tr.id, at, src, { warp: !!(whole || (first && src.bpm)), loop: !!whole }); if (whole) { c.size = Math.round(beats / s.beatsPerBar) * s.beatsPerBar; c.len = c.size; } s.sel = [c.id]; s.makeRoom([c.id]);
    }); trackId = null;
    if (src.bpm) toast(t(first ? 'Tempo of the recording: about {bpm} BPM. The song now has the same tempo.' : 'Tempo of the recording: about {bpm} BPM. Switch on “Follow the song’s tempo” below to match it.', { bpm: Math.round(src.bpm) }), { kind: 'success', timeout: 6000 });
  }
  timeline.show(at, s.trackId); if (!isMobile() && state.dock !== 'edit') dock.show('edit'); return s;
}

// ─── Saving and exporting ─────────────────────────────────────────────────────

async function save({ as = false } = {}) {
  const s = song(); if (!s) return false; if (state.recording) await stopRecording(); const bytes = await busy('Saving…', () => project.saveProject(s));
  if (s.fileHandle?.createWritable && !as) { try { const w = await s.fileHandle.createWritable(); await w.write(bytes); await w.close(); s.saved(); toast(t('Saved'), { kind: 'success', timeout: 1500 }); remember(s, bytes, s.fileHandle, s.fileHandle.name); return true; } catch (err) { if (err.name === 'AbortError') return false; console.warn(err); } }
  const name = `${safeName(s.name)}.${EXT}`; let handle = null;
  if (window.showSaveFilePicker) { try { handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: t('Music Studio song'), accept: { 'application/octet-stream': [`.${EXT}`] } }] }); const w = await handle.createWritable(); await w.write(bytes); await w.close(); } catch (err) { if (err.name === 'AbortError') return false; console.warn(err); handle = null; } }
  if (!handle) download(new Blob([bytes], { type: 'application/octet-stream' }), name); s.fileHandle = handle; s.recentId ||= uid('r'); s.name = stem(handle?.name || name); s.saved(); toast(t('Saved as {name}', { name: handle?.name || name }), { kind: 'success' }); remember(s, bytes, handle, handle?.name || name); return true;
}
const hasMusic = s => { if (s?.clips.some(c => !c.mute)) return true; toast(t('The song is still empty.'), { kind: 'warn' }); return false; };
const failed = err => { console.error(err); toast(t('The export did not work: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); };

async function exportSong(format) {
  const s = song(); if (!hasMusic(s)) return; const o = await dialogs.exportDialog(s, format); if (!o) return; player.stop();
  if (o.title !== (s.meta.title || s.name) || o.artist !== s.meta.artist) s.change('Change title', () => { s.meta = { ...s.meta, title: o.title, artist: o.artist }; });
  try { const { bytes, peak } = await busy('Creating the audio file…', p => project.exportAudio(s, o, p)); const name = `${safeName(o.title || s.name)}.${o.format}`; download(new Blob([bytes], { type: { mp3: 'audio/mpeg', m4a: 'audio/mp4', flac: 'audio/flac' }[o.format] || 'audio/wav' }), name); toast(t('Saved as {name}', { name }), { kind: 'success' }); return { bytes, peak }; } catch (err) { failed(err); }
}
async function exportTracks() { const s = song(); if (!hasMusic(s)) return; player.stop(); try { const r = await busy('Creating a file for every track…', p => project.exportTracks(s, { format: 'wav', bits: 24 }, p)); if (!r) return; const name = `${safeName(s.name)} - ${t('tracks')}.zip`; download(new Blob([r.bytes], { type: 'application/zip' }), name); toast(t('{n} files saved as {name}', { n: r.count, name }), { kind: 'success' }); return r; } catch (err) { failed(err); } }
function exportMidi() { const s = song(); if (!s) return; const bytes = project.exportMidi(s); if (!bytes) { toast(t('There are no notes in this song. Recordings can’t become a MIDI file.'), { kind: 'warn', timeout: 5000 }); return; } const name = `${safeName(s.name)}.mid`; download(new Blob([bytes], { type: 'audio/midi' }), name); toast(t('Saved as {name}', { name }), { kind: 'success' }); return bytes; }

// ─── Playing and recording ────────────────────────────────────────────────────

function togglePlay() { if (!song()) return; if (state.recording) { stopRecording(); return; } sidebar.stop(); if (player.playing) player.pause(); else player.play(); }
function toStart() { if (state.recording) { stopRecording(); return; } const s = song(); if (!s) return; player.seek(s.loop.on ? s.loop.s : 0); timeline.show(s.loop.on ? s.loop.s : 0); }
function toggleLoop() { const s = song(); if (!s) return; s.change(s.loop.on ? 'Loop off' : 'Loop on', () => { const l = s.loop; if (!l.on && l.e <= l.s) { const b = Math.floor(player.beat() / s.beatsPerBar) * s.beatsPerBar; s.loop = { on: true, s: b, e: b + 4 * s.beatsPerBar }; } else l.on = !l.on; }); }
function toggleMetronome() { state.metronome = !state.metronome; player.metronome = state.metronome; prefs('metronome', state.metronome); updateToolbar(); }

/** Notes played by hand; velocity 0 ends one. */
function livePlay(id, p, v) { const tr = song()?.track; if (!tr || tr.kind === 'audio') return; if (v) { player.noteOn(id, tr, p, v); recorder.down(id, p, v); } else { player.noteOff(id); recorder.up(id); } dock.light(p, !!v); }

async function openInput() { try { await recorder.open(); return true; } catch (err) { console.warn(err); toast(t(err.name === 'NotAllowedError' ? 'The browser did not allow the microphone. Allow it in the address bar and try again.' : err.name === 'NotFoundError' ? 'No microphone was found.' : 'The microphone could not be opened.'), { kind: 'error', timeout: 7000 }); return false; } }
let counter = null, tipShown = false;
async function record(trackId) {
  if (state.recording) return stopRecording(); let s = song() || blankSong(); if (trackId) s.selectTrack(trackId); let tr = s.track; if (!tr) tr = actions.addTrack('audio');
  if (tr.kind === 'audio') { if (!Recorder.supported) { toast(t('This browser cannot record here.'), { kind: 'error' }); return; } if (!(await openInput())) return; if (!tipShown) { tipShown = true; toast(t('Recording. Wear headphones, and press R or Space to stop.'), { timeout: 5000 }); } } else { if (Keys.midiSupported && prefs('midi')) await keys.connect().catch(() => {}); if (!state.keys) actions.toggleKeys(true); if (isMobile() || state.dock !== 'keys') dock.show('keys'); }
  sidebar.stop(); closeSheets();
  const live = { trackId: tr.id, start: 0, end: 0, peaks: tr.kind === 'audio' ? [] : null, notes: null }; recorder.onpeak = (at, v) => { const b = recorder.beatAt(at - recorder.offsetLat); if (b >= live.start) live.peaks.push([b - live.start, v]); };
  try { await recorder.start(tr); } catch (err) { console.warn(err); state.recording = player.recording = false; toast(t('The recording could not start.'), { kind: 'error' }); return; } live.start = live.end = recorder.beatStart; if (tr.kind !== 'audio') live.notes = recorder.taken; timeline.live = live; document.body.classList.add('recording'); updateToolbar();
  const show = () => { if (!recorder.counting()) { counter?.remove(); counter = null; return; } const left = Math.ceil((recorder.t0 - player.ctx.currentTime) / (4 / s.sig[1] * s.spb) - 1e-3), n = s.sig[0] - mod(left - 1, s.sig[0]); counter ||= document.body.appendChild(el('div.count', { 'aria-hidden': 'true' })); counter.textContent = n; requestAnimationFrame(show); }; show();
}
async function stopRecording() {
  if (!state.recording) return; const s = song(), tr = recorder.track; document.body.classList.remove('recording'); counter?.remove(); counter = null; const r = await recorder.stop(); timeline.live = null; updateToolbar(); const take = recorder.take; recorder.take = null;
  if (!r || r.silent) take?.end(); if (!r) { timeline.draw(); toast(t('Nothing was recorded.'), { kind: 'warn' }); return; } if (r.silent) { timeline.draw(); toast(t('Only silence arrived. Check the microphone and its volume.'), { kind: 'warn', timeout: 7000 }); return; }
  if (r.source) { s.change('Record', () => { s.sources.set(r.source.id, r.source); const n = s.clips.filter(c => c.trackId === tr.id).length + 1, c = s.addAudioClip(tr.id, r.start, r.source, { name: t('Take {n}', { n }), fadeIn: .005, fadeOut: .02 }); s.makeRoom([c.id]); s.sel = [c.id]; }); if (r.peak > .985) toast(t('The recording was too loud in places. Turn the microphone down a little.'), { kind: 'warn', timeout: 7000 }); } else s.change('Record', () => { const c = placeNotes(s, s.trackById(tr.id), r, { snap: prefs('recSnap') === false ? 0 : .25 }); s.sel = [c.id]; });
  player.seek(r.start); timeline.show(r.start, tr.id); if (take) storeSafe(s).then(() => take.end());
}

// ─── Actions ──────────────────────────────────────────────────────────────────

let clipboard = null;
const need = () => { const s = song(); if (s && !s.sel.length) toast(t('Select a clip first.')); return s?.sel.length ? s : null; };
const noteFocus = () => state.dock === 'edit' && document.activeElement === dock.notes.canvas && song()?.clip?.type === 'notes' ? dock.notes : null;
const barAt = () => { const s = song(); return Math.round(player.beat() / s.beatsPerBar) * s.beatsPerBar; };

Object.assign(actions, {
  async newSong() { const pick = await dialogs.newSongDialog(); if (pick === 'blank') return blankSong(); if (pick === 'make') return actions.makeSong(); if (pick) return fromTemplate(pick, { play: true }); return null; },
  async makeSong(preset) { const o = preset || await dialogs.makeSongDialog(); if (!o) return null; const s = makeSong(o, { play: true }); toast(t('“{name}” is ready. Not quite right? Press “Another one” or change any part.', { name: s.name }), { kind: 'success', timeout: 6000 }); if (!isMobile()) { sidebar.show('song'); dock.show('mixer'); } requestAnimationFrame(() => timeline.fit()); return s; },
  /** The same settings with new music, in the same tab; undo brings the old version back. */
  remake() { const s = song(); if (!s?.made) return; const made = s.made, was = player.playing, old = s.name; s.change('Make another song', () => { const name = s.name; s.tracks = []; s.clips = []; s.sections = []; s.sel = []; generate(s, { ...made, seed: randomSeed() }, t); s.name = s.meta.title = s.name === name ? s.name : named(s.name); }); Object.assign(s.undoStack.at(-1).state, { name: old, made }); renderChrome(); player.seek(0); if (!was) player.play(0); },
  newIdea(ids) {
    const s = song(); if (!s) return; ids ||= s.sel; const list = s.clips.filter(c => ids.includes(c.id) && c.type === 'notes'); if (!list.length) { toast(t('Select a clip with notes first.')); return; } const seed = randomSeed();
    s.change('New idea', () => { for (const c of list) { const tr = s.trackById(c.trackId), role = roleOf(tr, s), kind = tr.kind === 'drums' ? 'drums' : { bass: 'bass', chords: 'chords', pad: 'chords', power: 'chords' }[role] || 'melody'; const lib = newIdea(c.lib, kind, seed), r = loopNotes(lib, s); c.lib = lib; c.notes = r.notes.map(n => ({ id: uid('n'), ...n })); if (Math.abs(c.len - c.size) < 1e-6 && c.len < r.size) c.len = r.size; c.size = r.size; c.off = mod(c.off, c.size); } });
  },
  async autoMix() {
    const s = song(); if (!hasMusic(s)) return; const levels = await busy('Listening to every track…', p => balance(s, p)); if (!levels.size) return; s.change('Mix automatically', () => applyBalance(s, levels)); toast(t('Mixed: {n} tracks balanced. Undo brings the old mix back.', { n: levels.size }), { kind: 'success', timeout: 5000 });
  },

  // Tracks
  addTrack(kind, o = {}) { const s = song() || blankSong({ tracks: false }), name = o.name || (kind === 'audio' ? t('Voice') : kind === 'drums' ? t('Drums') : t(instrumentById(o.inst || 'piano').name)); let tr; s.change('Add track', () => { const n = s.tracks.filter(x => x.name.replace(/ \d+$/, '') === name).length; tr = s.addTrack({ ...o, kind, name: n ? `${name} ${n + 1}` : name }); s.sel = []; }); timeline.show(0, tr.id); if (isMobile()) closeSheets(); return tr; },
  addTrackMenu() { return [{ label: 'Instrument…', icon: 'piano', action: async () => { const id = await dialogs.soundDialog({ kind: 'inst', inst: '' }, i => actions.tryInst(i)); if (id) actions.addTrack('inst', { inst: id }); } }, { label: 'Drums', icon: 'drum', action: () => actions.addTrack('drums') }, { label: 'Voice or instrument recording', icon: 'mic', action: () => actions.addTrack('audio') }, { label: 'Your own sound on the keys…', icon: 'wave', action: () => actions.addSampler() }, '-', { label: 'Audio or MIDI file…', icon: 'open', action: () => actions.importFile() }]; },
  removeTrack(id) { const s = song(); s.change('Delete track', () => s.removeTrack(id)); },
  duplicateTrack(id) { const s = song(), i = s.tracks.findIndex(x => x.id === id), tr = s.tracks[i]; s.change('Duplicate track', () => { const x = structuredClone(tr); x.id = uid('t'); x.name = `${tr.name} 2`; x.color = COLORS.find(c => !s.tracks.some(q => q.color === c)) || COLORS[(i + 1) % COLORS.length]; s.tracks.splice(i + 1, 0, x); for (const c of s.clips.filter(q => q.trackId === id)) s.clips.push(s.copyClip(c, { trackId: x.id })); s.trackId = x.id; }); },
  toggleTrack(id, what, only) { const s = song(); s.change(what === 'mute' ? 'Mute track' : 'Solo track', () => { const tr = s.trackById(id), v = !tr[what]; if (only) for (const x of s.tracks) x[what] = false; tr[what] = v; }); },
  setLane(id, lane) { const s = song(); s.trackById(id).lane = lane; s.touch('select'); dock.update(); },
  laneMenu(tr, node) { const r = node.getBoundingClientRect(); showMenu([{ header: 'Change over time' }, ...Object.entries(LANES).map(([k, l]) => ({ label: l.name, checked: () => tr.lane === k, action: () => actions.setLane(tr.id, tr.lane === k ? null : k) })), '-', { label: 'Clear this curve', disabled: !tr.lane || !tr.auto[tr.lane].length, action: () => song().change('Clear automation', () => { const x = song().trackById(tr.id); x.auto[x.lane] = []; }) }, { label: 'Hide', disabled: !tr.lane, action: () => actions.setLane(tr.id, null) }], r.left, r.bottom + 4); },
  trackMenu(tr) {
    const s = song(), i = s.tracks.findIndex(x => x.id === tr.id), move = d => s.change('Move track', () => { const [x] = s.tracks.splice(i, 1); s.tracks.splice(i + d, 0, x); });
    return [...(tr.kind === 'audio' ? [{ label: 'Record', icon: 'record', action: () => record(tr.id) }, { label: 'Import a recording…', icon: 'open', action: () => actions.importAudio(tr.id, barAt()) }] : [{ label: 'Change the sound…', icon: 'piano', action: () => actions.pickSound(tr) }, { label: 'New idea for the whole track', icon: 'dice', disabled: !s.clips.some(c => c.trackId === tr.id && c.notes), action: () => actions.newIdea(s.clips.filter(c => c.trackId === tr.id).map(c => c.id)) }]), { label: 'Rename', icon: 'editText', action: async () => { if (!isMobile()) { timeline.rename(tr); return; } const v = await promptDialog('Rename track', 'Name', tr.name); if (v?.trim()) s.change('Rename track', () => { s.trackById(tr.id).name = v.trim(); }); } },
      { label: 'Colour', icon: 'palette', submenu: COLORS.map((c, k) => ({ label: `● ${t('Colour')} ${k + 1}`, raw: true, checked: () => tr.color === c, action: () => s.change('Change colour', () => { s.trackById(tr.id).color = c; }) })) }, { label: 'Automation', icon: 'automation', submenu: Object.entries(LANES).map(([k, l]) => ({ label: l.name, checked: () => tr.lane === k, action: () => actions.setLane(tr.id, tr.lane === k ? null : k) })) }, '-', { label: 'Mute', checked: () => tr.mute, action: () => actions.toggleTrack(tr.id, 'mute') }, { label: 'Solo', checked: () => tr.solo, action: () => actions.toggleTrack(tr.id, 'solo') }, '-', { label: 'Duplicate track', icon: 'duplicate', action: () => actions.duplicateTrack(tr.id) }, { label: 'Move up', icon: 'chevronUp', disabled: !i, action: () => move(-1) }, { label: 'Move down', icon: 'chevronDown', disabled: i === s.tracks.length - 1, action: () => move(1) }, '-', { label: 'Delete track', icon: 'trash', action: () => actions.removeTrack(tr.id) }];
  },
  async pickSound(tr) {
    if (tr.kind === 'audio') { if (document.body.classList.contains('insp-collapsed') || isMobile()) toggleInspector(); return; } const s = song(), drums = tr.kind === 'drums'; const id = await dialogs.soundDialog(tr, i => (drums ? actions.tryKit(i) : actions.tryInst(i))); if (!id) return;
    s.change('Change sound', () => { const x = s.trackById(tr.id), old = t(drums ? kitById(x.kit).name : instrumentById(x.inst).name); if (drums) x.kit = id; else { x.inst = id; if (x.name === old) x.name = t(instrumentById(id).name); } }); if (id === 'sampler') actions.pickSample(tr.id);
  },
  /** A short taste of an instrument or kit, on a stand-in track. */
  tryInst(id) { const i = instrumentById(id); if (i.sampler) return; const tr = tryTrack({ kind: 'inst', inst: id }), base = i.group === 2 ? 36 : 60, s = song() || { key: { root: 0, mode: 'major' } }, ns = i.group === 2 ? [0, 7, 12] : voicing(s.key, 0, { center: base }).map(p => p - base); taste(tr, i.group === 4 ? ns.map(n => [0, base + n, 1.5]) : ns.map((n, k) => [k * .16, base + n, i.group === 5 ? .16 : .5])); },
  tryKit(id) { taste(tryTrack({ kind: 'drums', kit: id }), [[0, 36], [.2, 42], [.4, 38], [.6, 42], [.7, 36], [.8, 36], [1, 42], [1.2, 38], [1.4, 46]].map(([a, b]) => [a, b, null])); },
  hearChord(deg) { const s = song(), tr = s.tracks.find(x => x.kind === 'inst' && instrumentById(x.inst).group !== 2) || tryTrack({ kind: 'inst', inst: 'piano' }); taste(tr, voicing(s.key, deg, { center: 62 }).map(p => [0, p, .8])); },
  async addSampler() { const files = await pickFiles({ accept: AUDIO_ACCEPT }); if (!files.length) return; const tr = actions.addTrack('inst', { inst: 'sampler', name: stem(files[0].name).slice(0, 30) }); await actions.setSample(tr.id, files[0]); },
  async pickSample(id) { const files = await pickFiles({ accept: AUDIO_ACCEPT }); if (files.length) await actions.setSample(id, files[0]); },
  async setSample(id, file, pad = null) { const s = song(); try { const src = await busy('Reading the recording…', () => project.readAudio(file, { tempo: false })); s.change('Change sound', () => { s.sources.set(src.id, src); const tr = s.trackById(id); if (pad !== null) tr.pads[pad] = { sourceId: src.id, name: src.name.slice(0, 18), gain: 0, tune: 0 }; else { tr.inst = 'sampler'; tr.sample = { sourceId: src.id, root: 60, start: 0, pitched: true }; } }); player.blip(s.trackById(id), pad ?? 60, 100, 1); } catch (err) { console.warn(err); toast(t('"{name}" could not be read. This browser may not know the format.', { name: file.name }), { kind: 'error', timeout: 6000 }); } },
  padMenu(tr, key) { const s = song(), own = tr.pads[key]; return [{ header: PADS.find(p => p.key === key)?.name }, { label: 'Use my own sound…', icon: 'open', action: async () => { const f = await pickFiles({ accept: AUDIO_ACCEPT }); if (f.length) actions.setSample(tr.id, f[0], key); } }, own ? { label: 'Higher', icon: 'chevronUp', action: () => { s.change('Change sound', () => { s.trackById(tr.id).pads[key].tune++; }); player.blip(s.trackById(tr.id), key, 100); } } : null, own ? { label: 'Lower', icon: 'chevronDown', action: () => { s.change('Change sound', () => { s.trackById(tr.id).pads[key].tune--; }); player.blip(s.trackById(tr.id), key, 100); } } : null, own ? { label: 'Back to the kit sound', icon: 'undo', action: () => s.change('Change sound', () => { delete s.trackById(tr.id).pads[key]; }) } : null]; },

  // Clips
  addLoop(id, trackId = null, start = null) {
    const s = song(); if (!s) return; const l = loopById(id), st = STYLES.find(x => x.id === l.style), drums = l.kind === 'drums'; let c;
    s.change('Add loop', () => {
      if (!s.clips.length && s.bpm === 100) { s.setTempo(st.bpm); s.swing = st.swing || 0; }
      let tr = trackId && s.trackById(trackId); const empty = x => !s.clips.some(q => q.trackId === x.id); tr ||= s.tracks.find(x => (drums ? x.kind === 'drums' && (x.kit === st.kit || empty(x)) : x.kind === 'inst' && (x.inst === l.inst || (empty(x) && instrumentById(x.inst).group === instrumentById(l.inst).group))));
      if (!tr) tr = s.addTrack({ kind: drums ? 'drums' : 'inst', kit: st.kit, inst: l.inst, name: t(drums ? 'Drums' : instrumentById(l.inst).name) }); else if (empty(tr)) { if (drums) tr.kit = st.kit; else if (!trackId) { tr.inst = l.inst; tr.name = t(instrumentById(l.inst).name); } }
      c = s.addLoop(tr.id, start ?? 0, l); c.name = t(l.name); if (start === null) { c.start = Math.max(barAt(), 0); const busyAt = s.clips.filter(q => q !== c && q.trackId === tr.id && q.start < c.start + c.len - 1e-6 && q.start + q.len > c.start + 1e-6); if (busyAt.length) c.start = Math.ceil(Math.max(...s.clips.filter(q => q !== c && q.trackId === tr.id).map(q => q.start + q.len)) / s.beatsPerBar - 1e-6) * s.beatsPerBar; } s.trackId = tr.id; s.sel = [c.id]; s.makeRoom([c.id]);
    }); timeline.show(c.start, c.trackId); if (isMobile()) toast(t('Added: {name}', { name: c.name }), { timeout: 1600 });
  },
  newClip(trackId, start) { const s = song(), bar = s.beatsPerBar; let c; s.change('Add clip', () => { const next = Math.min(Infinity, ...s.clips.filter(q => q.trackId === trackId && q.start > start - 1e-6).map(q => q.start)); c = s.addNoteClip(trackId, start, { len: Math.min(4 * bar, Math.max(bar, next - start)), name: s.trackById(trackId).name }); s.makeRoom([c.id]); s.sel = [c.id]; s.trackId = trackId; }); dock.show('edit'); return c; },
  cutAt(ids, beat) { const s = song(); s.change('Split clip', () => { for (const id of ids) { const c = s.clipById(id); if (c) s.splitClip(c, beat); } }); },
  splitAtPlayhead() { const s = song(); if (!s) return; const b = player.beat(), list = (s.sel.length ? s.selected : s.clips.filter(c => c.trackId === s.trackId)).filter(c => b > c.start + .01 && b < c.start + c.len - .01); if (!list.length) { toast(t('Put the playhead inside a clip first.')); return; } actions.cutAt(list.map(c => c.id), b); },
  remove() { const s = song(); if (!s) return; if (noteFocus()?.remove()) return; if (s.sel.length) s.change(s.sel.length > 1 ? 'Delete clips' : 'Delete clip', () => s.removeClips(s.sel)); },
  duplicate() { if (noteFocus()?.duplicate()) return; const s = need(); if (!s) return; const list = s.selected, a = Math.min(...list.map(c => c.start)), z = Math.max(...list.map(c => c.start + c.len)), g = s.beatsPerBar, by = z - a >= g ? Math.ceil((z - a) / g - 1e-6) * g : Math.ceil((z - a) * 4 - 1e-6) / 4; s.change('Duplicate clips', () => { const add = list.map(c => s.copyClip(c, { start: c.start + by })); s.clips.push(...add); s.sel = add.map(c => c.id); s.makeRoom(s.sel); }); timeline.show(a + by); },
  copy(cut) { const n = noteFocus(); if (n) { const x = n.copy(); if (x) { clipboard = { notes: x }; if (cut) n.remove(); } return; } const s = need(); if (!s) return; const a = Math.min(...s.selected.map(c => c.start)); clipboard = { song: s, clips: structuredClone(s.selected).map(c => ({ ...c, start: c.start - a, index: s.tracks.findIndex(q => q.id === c.trackId) })), tracks: structuredClone(s.tracks) }; if (cut) s.change('Cut clips', () => s.removeClips(s.sel)); },
  paste() {
    const s = song(); if (!s || !clipboard) return; if (clipboard.notes) { if (s.clip?.notes) dock.notes.paste(clipboard.notes); return; } const at = timeline.snap(player.beat());
    s.change('Paste clips', () => { const made = new Map(), add = []; for (const x of clipboard.clips) { let id = x.trackId; if (!s.trackById(id)) { if (!made.has(id)) { const o = clipboard.tracks.find(q => q.id === id), tr = structuredClone(o); tr.id = uid('t'); s.tracks.push(tr); made.set(id, tr.id); } id = made.get(id); } if (x.sourceId && !s.sources.has(x.sourceId)) s.sources.set(x.sourceId, clipboard.song.sources.get(x.sourceId)); const c = { ...x }; delete c.index; add.push(s.copyClip(c, { start: at + c.start, trackId: id })); } s.clips.push(...add); s.sel = add.map(c => c.id); s.makeRoom(s.sel); });
  },
  selectAll() { const n = noteFocus(); if (n) n.selectAll(); else song()?.select(song().clips.map(c => c.id)); },
  muteClips() { const s = need(); if (!s) return; const v = !s.selected.every(c => c.mute); s.change(v ? 'Mute clips' : 'Unmute clips', () => { for (const c of s.selected) c.mute = v; }); },
  nudge(d) { const s = song(); if (!s?.sel.length) return false; s.change('Move clips', () => { const m = Math.max(d, -Math.min(...s.selected.map(c => c.start))); for (const c of s.selected) c.start += m; s.makeRoom(s.sel); }); return true; },
  joinLoop(id) { const s = song(); s.change('Write out repeats', () => { const c = s.clipById(id), notes = clipNotes(c, s.trackById(c.trackId).kind === 'drums').map(x => ({ ...x.n, id: uid('n'), b: x.b - c.start, d: x.d })); Object.assign(c, { notes, off: 0, size: c.len, lib: null }); }); },
  /** Cleans the recording of a clip, in every clip that uses it. */
  async removeNoise(id) {
    const s = song(), c = s.clipById(id), src = s.sources.get(c?.sourceId); if (!src) return null; player.stop();
    const amount = await noise.noiseDialog(src, c.reverse ? 0 : c.off * s.spb * (c.warp && c.srcBpm ? s.bpm / c.srcBpm : 1)); if (!amount) return null;
    try { const next = await busy('Removing noise…', p => noise.cleaned(src, amount, p)); s.change('Remove noise', () => { s.sources.set(next.id, next); for (const x of s.clips) if (x.sourceId === src.id) x.sourceId = next.id; }); toast(t('Noise removed. Undo brings the original back.'), { kind: 'success' }); return next; } catch (err) { console.error(err); toast(t('The noise could not be removed: {msg}', { msg: err.message }), { kind: 'error', timeout: 7000 }); return null; }
  },
  clipMenu(c, beat) {
    const s = song(), notes = c.type === 'notes', many = s.sel.length > 1;
    return [{ label: 'Edit', icon: 'pencil', disabled: many, action: () => dock.show('edit') }, notes ? { label: 'New idea', icon: 'dice', action: () => actions.newIdea() } : null, c.type === 'audio' ? { label: 'Remove noise…', icon: 'wand', disabled: many, action: () => actions.removeNoise(c.id) } : null, '-', { label: 'Split here', icon: 'scissors', action: () => actions.cutAt(s.sel, timeline.snap(beat)) }, { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: () => actions.duplicate() }, { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => actions.copy() }, { label: 'Cut', key: 'Mod+X', action: () => actions.copy(true) }, { label: c.mute ? 'Unmute' : 'Mute', icon: 'mute', key: 'M', action: () => actions.muteClips() }, { label: 'Rename', icon: 'editText', disabled: many, action: async () => { const v = await promptDialog('Rename clip', 'Name', c.name); if (v?.trim()) s.change('Rename clip', () => { s.clipById(c.id).name = v.trim(); }); } }, notes && c.off + c.len > c.size + .01 ? { label: 'Write out repeats', icon: 'loop', disabled: many, action: () => actions.joinLoop(c.id) } : null, '-', { label: 'Loop this part', icon: 'loop', action: () => { const a = Math.min(...s.selected.map(q => q.start)), z = Math.max(...s.selected.map(q => q.start + q.len)); s.change('Set loop', () => { s.loop = { on: true, s: a, e: z }; }); player.seek(a); } }, { label: 'Delete', icon: 'trash', key: 'Delete', action: () => actions.remove() }];
  },
  emptyMenu(tr, beat) { return [tr.kind === 'audio' ? { label: 'Import a recording…', icon: 'open', action: () => actions.importAudio(tr.id, beat) } : { label: 'New clip here', icon: 'plus', action: () => actions.newClip(tr.id, beat) }, { label: 'Paste here', icon: 'copy', disabled: !clipboard?.clips, action: () => { player.seek(beat); actions.paste(); } }, '-', { label: 'Play from here', icon: 'play', action: () => player.play(beat) }]; },
  noteMenu(n) { const drums = n.drums; return [{ label: 'Delete', icon: 'trash', key: 'Delete', disabled: !n.sel.size, action: () => n.remove() }, { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', disabled: !n.sel.size, action: () => n.duplicate() }, { label: 'Select all', key: 'Mod+A', action: () => n.selectAll() }, '-', { label: 'Straighten', icon: 'quantize', key: 'Q', action: () => n.quantize() }, { label: 'Human', icon: 'humanize', action: () => n.humanize() }, drums ? null : { label: 'Into key', icon: 'transpose', action: () => n.toKey() }]; },
  async setWarp(id, onNow, bpm = 0) {
    const s = song(), c = s.clipById(id), src = s.sources.get(c.sourceId); if (onNow && !bpm) { bpm = c.srcBpm || src.bpm || await busy('Finding the tempo…', () => findBpm(src.buffer)); if (!bpm) { toast(t('No steady beat was found. Type in the tempo of the recording.'), { kind: 'warn', timeout: 5000 }); dock.sig = null; dock.update(); return; } }
    s.change('Match tempo', () => { const x = s.clipById(id), old = x.size; if (bpm) x.srcBpm = clamp(bpm, 40, 240); x.warp = !!onNow; const size = x.warp ? src.buffer.duration * x.srcBpm / 60 : src.buffer.duration / s.spb, k = size / old; x.size = size; x.len *= k; x.off *= k; });
  },
  async importFile() { const files = await pickFiles({ accept: `${AUDIO_ACCEPT},.mid,.midi,.kar`, multiple: true }); if (files.length) return openFiles(files); return null; },
  async importAudio(trackId, beat) { const files = await pickFiles({ accept: AUDIO_ACCEPT, multiple: true }); if (files.length) return importAudio(files, { trackId, beat }); return null; },

  // Sections
  addSection(beat) {
    const s = song(), bar = s.beatsPerBar, sorted = [...s.sections].sort((a, b) => a.start - b.start); let at = beat ?? Math.floor(player.beat() / bar + 1e-6) * bar; if (sorted.some(q => at >= q.start - 1e-6 && at < q.start + q.len - 1e-6)) { const l = sorted.at(-1); at = l.start + l.len; }
    const next = sorted.find(q => q.start > at), names = ['Intro', 'Verse', 'Chorus', 'Verse', 'Chorus', 'Bridge', 'Chorus', 'Outro']; s.change('Add section', () => s.sections.push({ id: uid('s'), name: t(names[Math.min(s.sections.length, 7)]), start: at, len: Math.min(8 * bar, next ? next.start - at : Infinity) }));
  },
  async renameSection(sec) { const v = await promptDialog('Rename section', 'Name', sec.name); if (v?.trim()) song().change('Rename section', () => { song().sections.find(q => q.id === sec.id).name = v.trim(); }); },
  sectionMenu(sec) {
    const s = song(), bar = s.beatsPerBar, S = () => s.sections.find(q => q.id === sec.id), sorted = [...s.sections].sort((a, b) => a.start - b.start), i = sorted.indexOf(S()), next = sorted[i + 1];
    return [{ header: sec.name }, { label: 'Play from here', icon: 'play', action: () => player.play(sec.start) }, { label: 'Loop this part', icon: 'loop', action: () => { s.change('Set loop', () => { s.loop = { on: true, s: sec.start, e: sec.start + sec.len }; }); player.seek(sec.start); } }, '-', { label: 'Duplicate with all clips', icon: 'duplicate', action: () => s.change('Duplicate section', () => s.duplicateSection(S())) }, { label: 'Move earlier', icon: 'chevronLeft', disabled: i < 1 || Math.abs(sorted[i - 1].start + sorted[i - 1].len - sec.start) > 1e-6, action: () => s.change('Move section', () => s.moveSection(S(), -1)) }, { label: 'Move later', icon: 'chevronRight', disabled: !next || Math.abs(sec.start + sec.len - next.start) > 1e-6, action: () => s.change('Move section', () => s.moveSection(S(), 1)) },
      { label: 'Length', submenu: [1, 2, 4, 8, 12, 16].map(n => ({ label: t(n === 1 ? '1 bar' : '{n} bars', { n }), raw: true, checked: () => Math.abs(sec.len - n * bar) < 1e-6, disabled: next && sec.start + n * bar > next.start + 1e-6, action: () => s.change('Change section', () => { S().len = n * bar; }) })) }, { label: 'Rename', icon: 'editText', action: () => actions.renameSection(sec) }, { label: 'New idea for this part', icon: 'dice', disabled: !s.clips.some(c => c.notes && c.start >= sec.start - 1e-6 && c.start < sec.start + sec.len - 1e-6), action: () => actions.newIdea(s.clips.filter(c => c.notes && c.start >= sec.start - 1e-6 && c.start < sec.start + sec.len - 1e-6).map(c => c.id)) }, '-', { label: 'Delete only the name', action: () => s.change('Delete section', () => { s.sections = s.sections.filter(q => q.id !== sec.id); }) }, { label: 'Delete with all clips', icon: 'trash', action: () => s.change('Delete section', () => s.shiftFrom(sec.start, -sec.len)) }];
  },

  // Input
  openInput, record,
  toggleKeys(v = !state.keys) { state.keys = v; if (!v) keys.release(); else if (!isMobile()) toast(t(song()?.track?.kind === 'drums' ? 'The keys A to L now play the drums.' : 'The keys A to L now play notes. Z and X change the octave.'), { timeout: 4500 }); emit('keys'); updateToolbar(); },
  async connectMidi() { if (!Keys.midiSupported) { toast(t('This browser does not support MIDI keyboards. Chrome, Edge and Firefox do.'), { kind: 'warn', timeout: 6000 }); return; } try { const n = await keys.connect(); prefs('midi', true); toast(n.length ? t('Connected: {name}', { name: n.join(', ') }) : t('No MIDI keyboard found. Plug it in and try again.'), { kind: n.length ? 'success' : 'warn', timeout: 5000 }); } catch { toast(t('The browser did not allow MIDI.'), { kind: 'error' }); } },
});

const tryTrack = o => { const s = new Song(''); const tr = s.addTrack({ ...o, fx: { reverb: { room: 'plate', mix: .12 } } }); tr.id = 'try'; tr.vol = -7; return tr; };
let tasteTimers = [];
async function taste(tr, notes) {
  sidebar.stop(); for (const x of tasteTimers) clearTimeout(x); tasteTimers = []; const s = song(); if (!s) return; await player.ctx.resume().catch(() => {}); player.ready(); if (tr.id === 'try') { player.mixer.strips.get('try')?.dispose(); player.mixer.strips.delete('try'); player.mixer.strip(tr).update(tr, s.spb, true, player.ctx.currentTime); }
  for (const [at, p, d] of notes) tasteTimers.push(setTimeout(() => player.blip(tr, p, 98, d ?? .3), at * 1000));
}

function undo() { const l = song()?.undo(); if (l) say(t('Undone: {action}', { action: t(l) })); }
function redo() { const l = song()?.redo(); if (l) say(t('Redone: {action}', { action: t(l) })); }
let sayTimer = 0; function say(text) { const n = $('#statusMsg'); if (!n) return; n.textContent = text; n.classList.add('show'); clearTimeout(sayTimer); sayTimer = setTimeout(() => n.classList.remove('show'), 2600); }

// ─── Menus ────────────────────────────────────────────────────────────────────

const GRIDS = [['auto', 'Automatic'], ['4', '1 bar'], ['1', '1/4'], ['0.5', '1/8'], ['0.25', '1/16'], ['off', 'Off']];
const gridValue = v => (v === '4' ? String(song().beatsPerBar) : v), gridIs = v => String(song()?.grid) === gridValue(v);
let recentCache = [];
function menus() {
  const s = song(), no = () => !song(), noSel = () => !song()?.sel.length, theme = getTheme();
  return [
    ['File', [{ label: 'New song…', icon: 'filePlus', action: () => actions.newSong() }, { label: 'Make me a song…', icon: 'dice', key: 'Mod+G', action: () => actions.makeSong() }, { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog }, { label: 'Open recent', submenu: recentCache.length ? recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'chord', action: () => openRecent(r) })) : [{ label: 'No recent files', disabled: true }] }, '-', { label: 'Save', icon: 'save', key: 'Mod+S', disabled: no, action: () => save() }, { label: 'Save as…', key: 'Mod+Shift+S', disabled: no, action: () => save({ as: true }) }, '-', { label: 'Import audio or MIDI…', icon: 'audioFile', action: () => actions.importFile() }, ...exportItems().map(x => ({ ...x, disabled: no })), '-', ...pdfPrintItems(), '-', { label: 'Close', disabled: no, action: () => closeSong(song()) }]],
    ['Edit', [{ label: 'Undo', icon: 'undo', key: 'Mod+Z', disabled: () => !song()?.undoStack.length, action: undo }, { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', disabled: () => !song()?.redoStack.length, action: redo }, '-', { label: 'Cut', key: 'Mod+X', disabled: noSel, action: () => actions.copy(true) }, { label: 'Copy', icon: 'copy', key: 'Mod+C', disabled: noSel, action: () => actions.copy() }, { label: 'Paste', key: 'Mod+V', disabled: () => !clipboard, action: () => actions.paste() }, { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', disabled: noSel, action: () => actions.duplicate() }, { label: 'Delete', icon: 'trash', key: 'Delete', disabled: noSel, action: () => actions.remove() }, '-', { label: 'Select all', key: 'Mod+A', disabled: no, action: () => actions.selectAll() }, { label: 'Split at the playhead', icon: 'scissors', key: 'S', disabled: no, action: () => actions.splitAtPlayhead() }, { label: 'Mute clips', icon: 'mute', key: 'M', disabled: noSel, action: () => actions.muteClips() }]],
    ['Track', [...actions.addTrackMenu(), '-', ...(s?.track ? actions.trackMenu(s.track) : [])]],
    ['Song', [{ label: 'Make me a song…', icon: 'dice', key: 'Mod+G', action: () => actions.makeSong() }, { label: 'Another one like this', icon: 'dice', disabled: () => !song()?.made, action: () => actions.remake() }, { label: 'New idea for this clip', icon: 'dice', disabled: noSel, action: () => actions.newIdea() }, '-', { label: 'Mix it for me', icon: 'wand', key: 'Mod+M', disabled: no, action: () => actions.autoMix() }, { label: 'How loud is the song?', icon: 'volume', disabled: no, action: measure }, '-', { label: 'Key, chords and swing', icon: 'chord', disabled: no, action: () => openSide('song') }, { label: 'Add section', icon: 'marker', disabled: no, action: () => actions.addSection() }, { label: 'Title and artist…', icon: 'info', disabled: no, action: songInfo }]],
    ['Play', [{ label: player.playing ? 'Pause' : 'Play', icon: player.playing ? 'pause' : 'play', key: 'Space', disabled: no, action: togglePlay }, { label: 'Back to the start', icon: 'toStart', key: 'Enter', disabled: no, action: toStart }, { label: 'Record', icon: 'record', key: 'R', action: () => record() }, { label: 'Loop', icon: 'loop', key: 'L', disabled: no, checked: () => song()?.loop.on, action: toggleLoop }, { label: 'Metronome', icon: 'metronome', key: 'K', checked: () => state.metronome, action: toggleMetronome }, '-', { label: 'Count in', submenu: [[0, 'Off'], [1, '1 bar'], [2, '2 bars']].map(([v, l]) => ({ label: l, checked: () => state.countIn === v, action: () => { state.countIn = v; prefs('countIn', v); } })) }, { label: 'Put recorded notes on the grid', checked: () => prefs('recSnap') !== false, action: () => prefs('recSnap', prefs('recSnap') === false) }, { label: 'Recording is early or late…', disabled: no, action: latencyDialog }, '-', { label: 'Play notes with the computer keyboard', icon: 'keyboard', key: 'Mod+K', checked: () => state.keys, disabled: no, action: () => actions.toggleKeys() }, { label: 'Connect a MIDI keyboard', icon: 'midi', action: () => actions.connectMidi() }]],
    ['View', [{ label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', disabled: no, action: () => timeline.zoomStep(1) }, { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', disabled: no, action: () => timeline.zoomStep(-1) }, { label: 'Show the whole song', icon: 'fitWidth', key: 'Mod+0', disabled: no, action: () => timeline.fit() }, { label: 'Snap to grid', icon: 'snap', disabled: no, submenu: GRIDS.map(([v, l]) => ({ label: l, checked: () => gridIs(v), action: () => setGrid(v) })) }, '-', { label: 'Editor', icon: 'pencil', key: '1', disabled: no, checked: () => state.dock === 'edit', action: () => toggleDock('edit') }, { label: 'Mixer', icon: 'sliders', key: '2', disabled: no, checked: () => state.dock === 'mixer', action: () => toggleDock('mixer') }, { label: 'Keys', icon: 'piano', key: '3', disabled: no, checked: () => state.dock === 'keys', action: () => toggleDock('keys') }, { label: 'Sidebar', key: 'F4', disabled: no, checked: () => !document.body.classList.contains('side-collapsed'), action: toggleSidebar }, { label: 'Track settings', key: 'F6', disabled: no, checked: () => !document.body.classList.contains('insp-collapsed'), action: toggleInspector }, '-', { label: 'Theme', submenu: [['system', 'Same as system'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => ({ label: l, checked: () => theme === v, action: () => applyTheme(v) })) }, { label: 'Language', icon: 'globe', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: () => code === LANG, action: () => setLang(code) })) }, { label: 'Full screen', key: 'F11', action: toggleFullscreen }]],
    ['Help', [{ label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: dialogs.shortcutsDialog }, { label: 'About Music Studio', icon: 'info', action: dialogs.aboutDialog }, '-', { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') }, { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') }]],
  ];
}
const exportItems = () => [{ label: 'Export as MP3…', icon: 'download', key: 'Mod+E', action: () => exportSong('mp3') }, { label: 'Export as WAV…', icon: 'download', action: () => exportSong('wav') }, { label: 'Export as M4A…', icon: 'download', action: () => exportSong('m4a') }, { label: 'Export as FLAC…', icon: 'download', action: () => exportSong('flac') }, { label: 'Export every track (ZIP)', icon: 'tracks', action: exportTracks }, { label: 'Export as MIDI', icon: 'midiFile', action: exportMidi }];
function setGrid(v) { const s = song(); if (!s) return; v = gridValue(v); s.grid = isNaN(+v) ? v : +v; renderStatus(); }
function openSide(tab) { if (isMobile()) document.body.classList.add('side-open'); sidebar.show(tab); }
function toggleDock(id) { dock.show(state.dock === id ? null : id); }

async function measure() {
  const s = song(); if (!hasMusic(s)) return; const L = await busy('Listening to the song…', async p => { const { renderSong } = await import('./engine.js'); const b = await renderSong(s, { onProgress: p }); return loudness([b.getChannelData(0), b.getChannelData(1)], b.sampleRate); });
  dialog({ title: 'How loud is the song?', width: 440, buttons: [{ label: 'Close', value: true, primary: true }], body: el('div.stack', el('p.dlg-text', el('b', `${L.toFixed(1)} LUFS`)), el('p.dlg-text', t(L < -18 ? 'Quieter than most songs. Raise “Whole song” in the mixer or choose the finishing “Loud”.' : L > -8.5 ? 'Very loud. Streaming services will turn it down; “Natural” finishing may sound better.' : 'A good level. Streaming services play songs at about −14 LUFS and adjust yours by themselves.'))) });
}
async function songInfo() { const s = song(), a = el('input.input', { value: s.meta.title || s.name }), b = el('input.input', { value: s.meta.artist }); const ok = await dialog({ title: 'Title and artist', body: el('div.stack', el('label.field', el('span.field-label', t('Title')), a), el('label.field', el('span.field-label', t('Artist')), b)) }); if (ok) s.change('Change title', () => { s.meta = { ...s.meta, title: a.value.trim(), artist: b.value.trim() }; if (a.value.trim()) s.name = a.value.trim(); }); }
async function latencyDialog() { const inp = el('input.input.num', { type: 'number', min: -300, max: 500, step: 1, value: state.latency }); const ok = await dialog({ title: 'Recording is early or late', body: el('div.stack', el('p.dlg-text', t('The delay of your sound device is taken out by itself. If your recordings still sit behind the beat, enter how much earlier they should start.')), el('div.row', inp, el('span.unit', t('milliseconds')))) }); if (ok) { state.latency = clamp(+inp.value || 0, -300, 500); prefs('latency', state.latency); } }

function buildMenubar() {
  const mb = $('#menuBtn'); mb.innerHTML = icon('menu', 20); mb.setAttribute('aria-label', t('Menu')); mb.addEventListener('click', () => { closeSheets(); const r = mb.getBoundingClientRect(); showMenu(menus().map(([label, items]) => ({ label, submenu: items })), r.left, r.bottom + 2); });
  const bar = $('#menubar'); bar.replaceChildren(...menus().map(([label], k) => {
    const b = el('button.menubar-item', { role: 'menuitem', 'data-menu-trigger': '' }, t(label)), open = () => { const r = b.getBoundingClientRect(); bar.querySelectorAll('.open').forEach(n => n.classList.remove('open')); showMenu(menus()[k][1], r.left, r.bottom + 2, { onClose: () => b.classList.remove('open') }); b.classList.add('open'); };
    b.addEventListener('pointerdown', e => { e.preventDefault(); if (b.classList.contains('open')) closeMenus(); else open(); }); b.addEventListener('pointerenter', () => { if (bar.querySelector('.open') && !b.classList.contains('open')) open(); }); return b;
  }));
}

// ─── Toolbar ──────────────────────────────────────────────────────────────────

const TOOLBAR = [
  { id: 'sidebar', icon: 'panelLeft', tip: 'Loops and instruments', run: () => toggleSidebar(), cls: 'm-only' }, { id: 'inspector', icon: 'panelRight', tip: 'Track settings', run: () => toggleInspector(), cls: 'm-only' }, '|m',
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true, cls: 'd-only' }, { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: () => save() }, '|', { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo }, { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo }, '|',
  { id: 'select', tool: 'select', icon: 'select', tip: 'Select and move', key: 'V' }, { id: 'cut', tool: 'cut', icon: 'scissors', tip: 'Scissors', key: 'C' }, '~',
  { id: 'toStart', icon: 'toStart', tip: 'Back to the start', key: 'Enter', run: toStart }, { id: 'play', icon: 'play', tip: 'Play / pause', key: 'Space', run: togglePlay, cls: 'transport' }, { id: 'record', icon: 'record', tip: 'Record', key: 'R', run: () => record(), always: true, cls: 'rec' }, { id: 'loop', icon: 'loop', tip: 'Loop', key: 'L', run: toggleLoop }, { id: 'metronome', icon: 'metronome', tip: 'Metronome', key: 'K', run: toggleMetronome, always: true }, 'lcd', '~',
  { id: 'make', icon: 'dice', tip: 'Pick a style and get a complete song', key: 'Mod+G', run: () => actions.makeSong(), always: true, cls: 'make', label: 'Make me a song' }, { id: 'inspector', icon: 'panelRight', tip: 'Track settings', key: 'F6', run: () => toggleInspector(), cls: 'd-only' },
];
function buildToolbar() {
  $('#toolbar').replaceChildren(...TOOLBAR.map(x => {
    if (x === '|') return el('div.tb-sep'); if (x === '|m') return el('div.tb-sep.m-only.m-first'); if (x === '~') return el('div.grow'); if (x === 'lcd') return buildLcd();
    const b = el('button.tb-btn', { 'data-tip': x.tip, 'data-key': x.key || null, 'aria-label': t(x.tip), dataset: { id: x.id, always: x.always ? '1' : '' }, html: icon(x.icon, 20) }); if (x.cls) b.classList.add(...x.cls.split(' ')); if (x.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(x.label))); } b.addEventListener('click', () => { if (x.tool) setTool(x.tool); else x.run(); }); return b;
  })); updateToolbar();
}
function setTool(v) { state.tool = v; updateToolbar(); }
let taps = [];
function buildLcd() {
  const bpm = el('input', { id: 'bpmIn', type: 'number', min: 30, max: 300, 'aria-label': t('Tempo (BPM)') }); bpm.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') bpm.blur(); }); bpm.addEventListener('change', () => { const s = song(), v = +bpm.value; if (s && v) s.change('Change tempo', () => s.setTempo(v)); updateToolbar(); });
  const tap = el('small', { 'data-tip': 'Click here in time with a song to set its tempo', style: { cursor: 'pointer' } }, 'BPM'); tap.addEventListener('click', e => { e.preventDefault(); const n = performance.now(); if (n - (taps.at(-1) || 0) > 2200) taps = []; taps.push(n); if (taps.length > 8) taps.shift(); if (taps.length > 2) { const s = song(), v = Math.round(60000 * (taps.length - 1) / (n - taps[0])); if (s && v >= 30 && v <= 300) s.change('Change tempo', () => s.setTempo(v)); } });
  const sig = el('select', { id: 'sigIn', 'aria-label': t('Time signature') }, ['2/4', '3/4', '4/4', '5/4', '6/8', '7/8', '12/8'].map(v => el('option', { value: v }, v))); sig.addEventListener('change', () => { const s = song(); if (s) s.change('Change time signature', () => { s.sig = sig.value.split('/').map(Number); s.refreshLoops(); }); });
  return el('div.lcd', el('div.lcd-pos', { 'data-tip': 'Bar and beat' }, el('b', { id: 'lcdPos' }, '1.1.1'), el('small', { id: 'lcdTime' }, '0:00')), el('label', { 'data-tip': 'Tempo' }, bpm, tap), el('label.lcd-sig', { 'data-tip': 'Time signature' }, sig, el('small', t('Meter'))), el('button', { id: 'keyBtn', 'data-tip': 'Key', 'data-menu-trigger': '', onclick: () => { if (song()) openSide('song'); } }, el('b', { id: 'lcdKey' }, 'C'), el('small', t('Key'))));
}
function updateToolbar() {
  const s = song();
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const id = b.dataset.id; b.disabled = !s && !b.dataset.always; if (id === 'undo') b.disabled = !s?.undoStack.length; if (id === 'redo') b.disabled = !s?.redoStack.length;
    if (id === 'play') { const want = player.playing ? 'pause' : 'play'; if (b.dataset.ic !== want) { b.innerHTML = icon(want, 20); b.dataset.ic = want; } b.classList.toggle('on', player.playing); }
    const onNow = { record: state.recording, loop: !!s?.loop.on, metronome: state.metronome, select: state.tool === 'select', cut: state.tool === 'cut', inspector: isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'), sidebar: document.body.classList.contains('side-open') }[id]; if (onNow !== undefined) { b.classList.toggle('on', onNow); b.setAttribute('aria-pressed', String(onNow)); }
  }
  const bpm = $('#bpmIn'), sig = $('#sigIn'); if (!bpm) return; if (document.activeElement !== bpm) bpm.value = s ? Math.round(s.bpm * 10) / 10 : 100; bpm.disabled = sig.disabled = !s; const v = (s?.sig || [4, 4]).join('/'); if (![...sig.options].some(o => o.value === v)) sig.append(el('option', { value: v }, v)); sig.value = v;
  $('#lcdKey').textContent = s ? `${pitchClass(s.key.root, s.key)}${s.key.mode === 'minor' ? 'm' : ''}` : '–'; clock();
}
function clock(b = player.beat()) { const s = song(), p = $('#lcdPos'); if (!p) return; p.textContent = s ? s.position(b) : '1.1.1'; const sec = s ? b * s.spb : 0; $('#lcdTime').textContent = `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`; }
on('playhead', clock); on('transport', () => { updateToolbar(); if (!player.playing && state.recording && !player.recording) stopRecording(); });

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const grid = el('button.zoom-val', { id: 'sbGrid', 'data-menu-trigger': '', 'data-tip': 'Snap to grid', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(GRIDS.map(([v, l]) => ({ label: l, checked: () => gridIs(v), action: () => setGrid(v) })), r.left, r.top - 200); } });
  $('#statusbar').replaceChildren(el('div.sb-group', el('span', { id: 'sbInfo' })), el('div.sb-msg', { id: 'statusMsg' }), el('div.grow'), el('span.sb-busy', { id: 'sbBusy' }), el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group', el('span', { html: icon('snap', 14) }), grid, el('div.tb-sep'), el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', html: icon('zoomOut', 16), onclick: () => timeline.zoomStep(-1) }), el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', html: icon('zoomIn', 16), onclick: () => timeline.zoomStep(1) }), el('button.icon-btn.sm', { 'data-tip': 'Show the whole song', 'data-key': 'Mod+0', html: icon('fitWidth', 16), onclick: () => timeline.fit() })));
}
function renderStatus() { const s = song(); if (!$('#sbInfo')) return; $('#sbInfo').textContent = s ? [t(s.tracks.length === 1 ? '1 track' : '{n} tracks', { n: s.tracks.length }), t(s.clips.length && s.barsOf(s.end) === 1 ? '1 bar' : '{n} bars', { n: s.clips.length ? s.barsOf(s.end) : 0 }), dialogs.time(s.end * s.spb), s.sel.length ? t('{n} selected', { n: s.sel.length }) : ''].filter(Boolean).join(' · ') : ''; const g = GRIDS.find(([v]) => s && gridIs(v)); $('#sbGrid').textContent = s ? t(g ? g[1] : String(s.grid)) : ''; }
on('sounds-missing', () => toast('Some sounds could not be loaded. Simpler sounds are used until you are online again.', { kind: 'warn', timeout: 7000 }));
const working = { preparing: false, processing: false }; const setBusy = (k, v) => { working[k] = v; const n = $('#sbBusy'); if (n) n.textContent = working.processing ? t('Preparing recordings…') : working.preparing ? t('Preparing instruments…') : ''; }; on('preparing', v => setBusy('preparing', v)); on('processing', v => setBusy('processing', v));

// ─── Layout ───────────────────────────────────────────────────────────────────

function toggleSidebar() { if (isMobile()) { const o = !document.body.classList.contains('side-open'); document.body.classList.remove('insp-open'); if (o) sidebar.show(sidebar.tab); document.body.classList.toggle('side-open', o); updateToolbar(); return; } sidebar.show(document.body.classList.contains('side-collapsed') ? sidebar.tab : null); emit('layout'); }
function toggleInspector() { if (isMobile()) { const o = !document.body.classList.contains('insp-open'); document.body.classList.remove('side-open'); document.body.classList.toggle('insp-open', o); updateToolbar(); return; } document.body.classList.toggle('insp-collapsed'); prefs('inspector', !document.body.classList.contains('insp-collapsed')); updateToolbar(); emit('layout'); }
function toggleFullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); }
function applyTheme(theme) { setTheme(theme); const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches); document.documentElement.dataset.theme = dark ? 'dark' : 'light'; const b = $('#themeBtn'); b.innerHTML = icon(dark ? 'sun' : 'moon', 16); b.dataset.tip = dark ? 'Light mode' : 'Dark mode'; emit('theme'); }
onThemeChange(applyTheme); $('#themeBtn').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')); applyTheme(getTheme());

const root = document.documentElement.style;
if (prefs('sideWidth')) root.setProperty('--side-w', `${prefs('sideWidth')}px`); if (prefs('dockHeight')) root.setProperty('--dock-h', `${prefs('dockHeight')}px`);
function splitter(node, move, done) { node.addEventListener('pointerdown', e => { e.preventDefault(); node.setPointerCapture(e.pointerId); node.classList.add('on'); const mv = ev => move(ev), up = () => { node.removeEventListener('pointermove', mv); node.removeEventListener('pointerup', up); node.classList.remove('on'); done(); emit('layout'); }; node.addEventListener('pointermove', mv); node.addEventListener('pointerup', up); }); }
splitter($('#sideSplitter'), e => root.setProperty('--side-w', `${clamp(e.clientX - $('#sidePanel').getBoundingClientRect().left, 200, 460)}px`), () => prefs('sideWidth', $('#sidePanel').clientWidth));
splitter($('#dockSplit'), e => { const r = $('#stage').getBoundingClientRect(); root.setProperty('--dock-h', `${clamp(r.bottom - e.clientY, 150, r.height - 160)}px`); }, () => prefs('dockHeight', $('#dock').clientHeight));

// ─── Start screen ─────────────────────────────────────────────────────────────

async function openRecent(r) {
  try {
    if (r.handle) { if ((await r.handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted' && (await r.handle.requestPermission?.({ mode: 'readwrite' })) !== 'granted') return null; const f = await r.handle.getFile(); return openProject(new Uint8Array(await f.arrayBuffer()), f.name, { handle: r.handle, recentId: r.id }); }
    if (r.bytes) return openProject(new Uint8Array(r.bytes), r.name, { recentId: r.id });
  } catch (err) { console.warn(err); } toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' }); return null;
}
async function renderStart() {
  recentCache = await recent.list(); const lost = (await safety.list()).filter(x => !state.songs.some(s => s.id === x.id)); if (song()) return;
  const card = (ic, title, desc, fn) => el('button.start-card', { onclick: fn }, el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const tile = (x, open, drop) => el('button.recent', { title: x.name, onclick: open }, el('div.recent-thumb', x.thumb ? el('img', { src: x.thumb, alt: '' }) : el('span', { html: icon('chord', 32) })), el('div.recent-name', stem(x.name)), el('div.recent-meta', [x.pages || x.end ? dialogs.time(x.pages || x.end) : '', new Date(x.date).toLocaleDateString(LANG)].filter(Boolean).join(' · ')), el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await drop(); renderStart(); } }));
  $('#start').replaceChildren(el('div.start-inner', el('div.start-hero', el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }), el('div', el('h1', 'Music Studio'), el('p', t('Make whole songs: generate, arrange, record and mix. Everything happens on your computer; nothing is uploaded.')))),
    lost.length ? el('div.start-recent', { style: { margin: '0 0 24px' } }, el('div.start-h', el('span', t('Not saved yet'))), el('div.recent-grid', lost.map(x => tile(x, async () => addSong(await busy('Opening the song…', () => safety.load(x))), async () => { if (await askDiscard([stem(x.name)])) await safety.drop(x.id); })))) : null,
    el('div.start-make', el('div.start-hero-card', el('h2', t('Make me a song')), el('p', t('Choose a style and a mood. You get a complete song with drums, bass, chords and melody, and can change every note.')), el('button.btn.lg', { id: 'startMake', onclick: () => actions.makeSong() }, el('span', { html: icon('dice', 18) }), t('Make a song…'))),
      el('div.start-drop', { id: 'startDrop' }, el('div', { html: icon('audioFile', 30) }), el('div.sd-title', t('Drop songs, audio or MIDI here')), el('div.row.wrap', { style: { justifyContent: 'center' } }, el('button.btn', { onclick: openDialog }, t('Open a file…')), el('button.btn', { onclick: () => blankSong() }, t('Empty song'))), el('div.sd-keys', `${keyLabel('Mod+O')} · MP3, WAV, M4A, FLAC, MIDI`))),
    el('div.start-grid', card('mic', 'Record a voice or guitar', 'With count-in, metronome and effects', () => { blankSong(); const tr = actions.addTrack('audio'); song().dirty = false; renderChrome(); song().selectTrack(tr.id); if (isMobile() || document.body.classList.contains('insp-collapsed')) toggleInspector(); }), card('drum', 'Make a beat', 'Drum grid with 7 kits', beatMaker), card('loop', 'Build with loops', '96 loops that always fit together', () => { blankSong(); openSide('loops'); }), card('audioFile', 'Remix a song file', 'Finds the tempo and adds drums and more', async () => { const f = await pickFiles({ accept: AUDIO_ACCEPT }); if (f.length) importAudio(f, { own: true, beat: 0 }); })),
    el('div.start-recent', el('div.start-h', el('span', t('Ready-made songs'))), el('div.tpl-grid', TEMPLATES.map((x, i) => el('button.tpl', { style: { '--c': COLORS[i % COLORS.length] }, dataset: { id: x.id }, onclick: () => fromTemplate(x.id, { play: true }) }, el('b', el('i'), t(x.name)), el('span', t(x.desc)), el('em', `${STYLES.find(q => q.id === x.id).bpm} BPM`))))),
    recentCache.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent files')), el('div.grow'), el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', recentCache.slice(0, 12).map(r => tile(r, () => openRecent(r), () => recent.forget(r.id))))) : null));
}
function beatMaker() { const s = blankSong(); const l = LOOPS.find(x => x.kind === 'drums' && x.style === 'pop'); s.setTempo(96); const c = s.addLoop(s.tracks[0].id, 0, l); c.name = t(l.name); s.loop = { on: true, s: 0, e: c.len }; s.sel = [c.id]; s.dirty = false; s.touch('select'); dock.show('edit'); timeline.fit(); player.refresh(); return s; }

// ─── Drag and drop, keyboard ──────────────────────────────────────────────────

{ let depth = 0; const has = e => [...(e.dataTransfer?.types || [])].includes('Files'), end = () => { depth = 0; document.body.classList.remove('dragging-files'); timeline.setGhost(null); };
  addEventListener('dragenter', e => { if (!has(e)) return; depth++; document.body.classList.add('dragging-files'); $('#dropHint').firstChild.textContent = t('Drop to add it to the song'); }); addEventListener('dragleave', e => { if (has(e) && --depth <= 0) end(); });
  addEventListener('dragover', e => { if (!has(e)) return; e.preventDefault(); if (song()) timeline.setGhost(timeline.target(e.clientX, e.clientY, song().beatsPerBar * 4, tr => tr.kind === 'audio')); });
  addEventListener('drop', async e => { if (!has(e)) return; e.preventDefault(); const at = song() && timeline.target(e.clientX, e.clientY, 4, tr => tr.kind === 'audio'), files = [...e.dataTransfer.files]; end(); openFiles(files, { trackId: at?.trackId || null, beat: at ? at.start : null }); }); }

const typing = n => n && (n.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName) && !['range', 'checkbox', 'radio', 'button'].includes(n.type)));
document.addEventListener('keydown', e => {
  const m = isMac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase(), s = song(); if (document.querySelector('.backdrop.show')) return; if (e.key === 'Escape' && document.querySelector('.menu')) { closeMenus(); return; }
  const go = fn => { e.preventDefault(); fn(); };
  if (m && !e.altKey) {
    const any = { o: openDialog, s: () => save({ as: e.shiftKey }), g: () => actions.makeSong(), e: () => exportSong('mp3'), k: () => s && actions.toggleKeys(), '=': () => timeline.zoomStep(1), '+': () => timeline.zoomStep(1), '-': () => timeline.zoomStep(-1), 0: () => timeline.fit() }[k]; if (any && (s || ['o', 'g'].includes(k))) { go(any); return; } if (typing(e.target) || !s) return;
    const ed = { z: () => (e.shiftKey ? redo() : undo()), y: redo, a: () => actions.selectAll(), c: () => actions.copy(), x: () => actions.copy(true), v: () => actions.paste(), d: () => actions.duplicate(), m: () => actions.autoMix() }[k]; if (ed) go(ed); return;
  }
  if (e.key === 'F4' && s) { go(toggleSidebar); return; } if (e.key === 'F6' && s) { go(toggleInspector); return; } if (e.key === 'F11') { go(toggleFullscreen); return; }
  if (typing(e.target) || e.altKey) return; if (keys.keydown(e)) { e.preventDefault(); return; } if (e.key === '?') { go(dialogs.shortcutsDialog); return; } if (!s) return;
  if (e.key === ' ') { if (e.target.matches?.('button, input[type=checkbox]') && e.target.matches(':focus-visible') && !e.target.closest('.toolbar')) return; if (!e.repeat) togglePlay(); e.preventDefault(); return; }
  if (e.key === 'Enter') { if (!e.target.matches?.('button:focus-visible, [role=button]')) go(toStart); return; }
  if (e.key === 'Escape') { if (state.recording) stopRecording(); else if (state.tool !== 'select') setTool('select'); else if (dock.notes.sel.size) { dock.notes.sel.clear(); dock.notes.draw(); } else s.select([]); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { go(() => actions.remove()); return; } if (e.key === 'Home') { go(() => { player.seek(0); timeline.show(0); }); return; } if (e.key === 'End') { go(() => { player.seek(s.end); timeline.show(s.end); }); return; }
  const n = noteFocus(); if (e.key.startsWith('Arrow') && e.target.type !== 'range') {
    const d = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1; e.preventDefault(); if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { if (n?.nudge(0, -d * (e.shiftKey ? 12 : 1))) return; const i = s.tracks.findIndex(x => x.id === s.trackId) + d; if (s.tracks[i]) { s.selectTrack(s.tracks[i].id); timeline.show(player.beat(), s.tracks[i].id); } return; } if (n?.nudge(d * (e.shiftKey ? 1 : n.grid), 0)) return; const g = e.shiftKey ? s.beatsPerBar : timeline.grid || .25; if (!actions.nudge(d * g)) player.seek(Math.max(0, Math.round(player.beat() / g + d) * g)); return;
  }
  const one = { r: () => record(), l: toggleLoop, k: toggleMetronome, v: () => setTool('select'), c: () => setTool('cut'), s: () => actions.splitAtPlayhead(), m: () => actions.muteClips(), q: () => s.clip?.notes && dock.notes.quantize(), 1: () => toggleDock('edit'), 2: () => toggleDock('mixer'), 3: () => toggleDock('keys') }[k]; if (one && !e.repeat) go(one);
});
document.addEventListener('keyup', e => { keys.keyup(e); }); addEventListener('blur', () => keys.release());
addEventListener('beforeunload', e => { if (state.songs.some(s => s.dirty)) { e.preventDefault(); e.returnValue = ''; } });
$('#mBackdrop').addEventListener('click', closeSheets);
document.addEventListener('scroll', () => { for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; } }, true);
if ('launchQueue' in window) window.launchQueue.setConsumer(async p => { const hs = p.files || []; if (hs.length) openFiles(await Promise.all(hs.map(h => h.getFile())), { handles: hs }); });
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !navigator.webdriver) navigator.serviceWorker.register('sw.js').catch(() => {});

// ─── Start ────────────────────────────────────────────────────────────────────

buildMenubar(); buildToolbar(); buildStatus(); activate(null);
window.musicStudio = { state, player, timeline, dock, sidebar, inspector, recorder, keys, actions, project, safety, Song, blankSong, fromTemplate, makeSong, openFiles, openProject, save, exportSong, exportTracks, exportMidi, undo, redo, record, stopRecording, closeSong, livePlay, togglePlay };
const songSound = async format => { const s = song(); player.stop(); return { bytes: (await busy('Creating the audio file…', p => project.exportAudio(s, { format }, p))).bytes, name: `${safeName(s.name)}.${format}` }; };
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {
    can: form => (form === 'mid' ? song().clips.some(c => c.notes?.length) : song().clips.some(c => !c.mute)),
    wav: () => songSound('wav'), mp3: () => songSound('mp3'),
    mid: () => { const bytes = project.exportMidi(song()); return bytes && { bytes, name: `${safeName(song().name)}.mid` }; },
  },
  enabled: () => !!song(), items: exportItems, pages: () => ({ images: songSheets(song()), name: song().name }) });
recoverTakes();
const start = new URLSearchParams(location.search).get('new'); if (start === 'make') actions.makeSong(); else if (start === 'beat') beatMaker(); else if (start === 'blank') blankSong(); else if (start) fromTemplate(start);

// ─── Entry pages, main page and "Open in…": ?task=<name>, with files (see shared/entry.js) ───
registerEntry({ active: () => !!song(), tasks: { open: files => openFiles(files, { own: true }) } });
