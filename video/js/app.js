// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts and the
// actions every part of the interface calls.

import { state, emit, on, setTool, select, prefs, saveToolOpts } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, confirmDialog, promptDialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { handoffId, takeHandoff } from '../../shared/handoff.js';
import { VideoDoc, uid, clipEnd, clipDur, timecode, aspectOf, ASPECTS, isPicture, isStill, isVisual, hasSound } from './doc.js';
import { placed, hasPath, readyPath } from './path.js';
import { loadFonts } from './titles.js';
import { Viewer } from './viewer.js';
import { Sidebar, EXPORT_PRESETS, TEXT_PRESETS } from './sidebar.js';
import { Inspector } from './inspector.js';
import * as tools from './tools.js';
import * as ops from './ops.js';
import { makeThumbs, makePeaks, kindOf, isProjectFile, isSubtitleFile } from './media.js';
import { compatible } from './timeline.js';
import { findKeyColor, toHex, DEFAULT_KEY } from './effects.js';
import { pictureAt } from './media.js';
import { voiceDialog, noiseDialog } from './sound.js';
import { keeper } from '../../shared/keep.js';
import { autoSubtitlesDialog, createSubtitles, addCues } from './speech.js';
import { chooseTemplate, setUpTemplate } from './gallery.js';
import { TEMPLATES, LOWER_THIRDS, buildTemplate, fillSlot, insertProject } from './templates.js';
import * as recent from './recent.js';
import { fflate } from './lib.js';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const actions = {};
const viewer = new Viewer($('#viewer'), actions);
const player = viewer.player;
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), actions, player });
const inspector = new Inspector($('#inspector'), viewer, actions);

const app = {
  viewer, actions,
  get doc() { return state.active; },
  saveBlob, newProjectFromFiles, importSource,
  showSidebar: tab => { if (isMobile()) { document.body.classList.add('side-open'); updateToolbar(); } sidebar.show(tab); },
};
tools.initTools(app);

// Unsaved work is kept in this browser until it is saved or closed
const KEEP_MOST = 2e9;       // bytes of media; more would fill the browser's storage for little use
const kept = keeper('videostudio', {
  busy: () => player.playing || !!voiceDialog.recording,
  write: async doc => {
    const files = new Map(doc.sources.filter(s => !s.removed || doc.usesSource(s.id)).map(s => [s.id, s.file]));
    if ([...files.values()].reduce((n, f) => n + f.size, 0) > KEEP_MOST) throw new Error('too large to keep');
    return { data: structuredClone(doc.toJSON()), files, thumb: doc === state.active ? smallPicture(doc) : null };
  },
});

applyTheme(getTheme());
initTooltips();
document.body.classList.toggle('mac', isMac);
if (prefs('inspector') === false) document.body.classList.add('insp-collapsed');

// ─── Phones and small tablets ─────────────────────────────────────────────────

const mobileQuery = matchMedia('(max-width: 760px)');
const isMobile = () => document.body.classList.contains('mobile');
function applyMobile() {
  document.body.classList.toggle('mobile', mobileQuery.matches);
  document.body.classList.remove('side-open', 'insp-open');
  if ($('#toolbar').childElementCount) updateToolbar();
}
mobileQuery.addEventListener('change', () => { applyMobile(); emit('layout'); viewer.refresh(); });
applyMobile();
function closeSheets() {
  if (!document.body.classList.contains('side-open') && !document.body.classList.contains('insp-open')) return;
  document.body.classList.remove('side-open', 'insp-open');
  updateToolbar();
}

// ─── Documents & tabs ─────────────────────────────────────────────────────────

function activate(doc) {
  if (state.active === doc && doc) return renderChrome();
  viewer.finishEditing();
  player.pause();
  select(null);
  state.active = doc;
  document.body.classList.toggle('has-doc', !!doc);
  document.body.classList.toggle('no-doc', !doc);
  viewer.setDoc(doc);
  sidebar.setDoc(doc);
  inspector.setDoc(doc);
  if (!doc) renderStart();
  renderChrome();
}

function renderChrome() {
  renderTabs();
  const doc = state.active;
  $('#docTitle').textContent = doc ? `${doc.name}${doc.dirty ? ' •' : ''}` : 'Video Studio';
  document.title = doc ? `${doc.dirty ? '• ' : ''}${doc.name} – Video Studio` : (window.__seoTitle ??= document.title);
  renderStatus();
  updateToolbar();
}

function renderTabs() {
  const strip = $('#tabstrip');
  strip.replaceChildren(...state.docs.map(doc => {
    const tab = el(`div.tab${doc === state.active ? '.on' : ''}`, { role: 'tab', title: doc.name },
      el('span.tab-icon', { html: icon('film', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New project', 'data-key': 'Mod+Alt+N', html: icon('plus', 16), onclick: () => newProject() }));
}

function addDoc(doc) {
  state.docs.push(doc);
  doc.addEventListener('change', e => {
    if (doc !== state.active) return;
    if (state.selected.some(id => !doc.clip(id))) select(state.selected.filter(id => doc.clip(id)));
    renderChrome();
    viewer.refresh();
    if (sidebar.tab !== 'text' && sidebar.tab !== 'export') sidebar.render();
    scheduleRecentThumb(doc);
    void e;
  });
  kept.watch(doc);
  doc.addEventListener('saved', () => renderChrome());
  doc.addEventListener('sources', () => { prepareSources(doc); if (doc === state.active) sidebar.render(); });
  activate(doc);
  prepareSources(doc);
}

async function closeDoc(doc, { force = false } = {}) {
  if (doc.dirty && !force) {
    if (doc !== state.active) activate(doc);
    const res = await dialog({
      title: 'Save changes?', width: 440,
      body: el('p.dlg-text', t('Do you want to save the project "{name}" before closing?', { name: doc.name })),
      buttons: [{ label: "Don't save", value: 'discard' }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Save', value: 'save', primary: true }],
    });
    if (!res) return false;
    if (res === 'save' && !(await saveProject())) return false;
  }
  const i = state.docs.indexOf(doc);
  state.docs.splice(i, 1);
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  doc.destroy();
  kept.drop(doc.id).then(() => { if (!state.active) renderStart(); });
  return true;
}

/** Thumbnails and waveforms are made in the background after import. */
async function prepareSources(doc) {
  for (const s of doc.sources) {
    if (s.preparing || s.prepared) continue;
    s.preparing = true;
    try {
      if (!s.thumbs?.length) s.thumbs = await makeThumbs(s);
      if (doc === state.active) { sidebar.render(); viewer.timeline.scheduleDecor(); }
      if (s.hasAudio && !s.peaks) s.peaks = await makePeaks(s);
      if (doc === state.active) viewer.timeline.scheduleDecor();
    } catch (err) { console.warn('prepare', err); }
    s.preparing = false;
    s.prepared = true;
  }
}

// ─── Opening and importing ────────────────────────────────────────────────────

const MEDIA_ACCEPT = 'video/*,audio/*,image/*,.mkv,.mov,.avi,.wmv,.flv,.m4v,.ts,.mts,.vstudio,.srt,.vtt';

function newProject() {
  const n = state.docs.length + 1;
  const doc = new VideoDoc(n > 1 ? t('Untitled project {n}', { n }) : t('Untitled project'));
  addDoc(doc);
  return doc;
}

/** Import one file into the active project's bin. Offers conversion when the browser can't play it. */
async function importSource(file, doc = state.active, { ask = true } = {}) {
  if (!kindOf(file)) { toast(t('"{name}" is not a video, audio or image file.', { name: file.name }), { kind: 'error' }); return null; }
  let src;
  try { src = await doc.addSource(file); }
  catch (err) {
    console.warn(err);
    const ok = await confirmDialog('Convert this file?', t('This browser cannot read "{name}". Video Studio can convert it to MP4 on this computer (slower, nothing is uploaded).', { name: file.name }), { ok: 'Convert' });
    if (!ok) return null;
    const conv = await tools.withCancel('Converting…', (p, signal) => ops.transcodeForEditing(file, p, signal)).catch(e => { toast(t('Conversion failed: {msg}', { msg: e.message }), { kind: 'error', timeout: 8000 }); return null; });
    if (!conv) return null;
    src = await doc.addSource(conv, file.name);
  }
  if (ask) await offerConvert([src], doc);
  return src;
}

const needsConvert = s => s.kind === 'video' && (s.playable === false || s.decodable === false);

/** Ask once for all videos that this browser would show black (HEVC from iPhones in many of them), then convert them. */
async function offerConvert(list, doc = state.active) {
  const bad = list.filter(needsConvert);
  if (!bad.length) return;
  const text = bad.length > 1
    ? t('This browser cannot show {n} of these videos; their picture would stay black. Convert them to MP4 now? This runs on this computer and can take a while. Videos larger than Full HD become Full HD.', { n: bad.length })
    : t('This browser cannot show "{name}"; the picture would stay black. Convert it to MP4 now? This runs on this computer and can take a while. Videos larger than Full HD become Full HD.', { name: bad[0].name });
  if (!(await confirmDialog(bad.length > 1 ? 'Convert these files?' : 'Convert this file?', text, { ok: 'Convert' }))) return;
  for (const s of bad) if (!(await convertSource(s.id, doc))) return;
}

async function convertSource(id, doc = state.active) {
  const src = doc.source(id);
  if (!src) return false;
  const conv = await tools.withCancel('Converting…', (p, signal) => ops.transcodeForEditing(src.file, p, signal)).catch(e => { toast(t('Conversion failed: {msg}', { msg: e.message }), { kind: 'error', timeout: 8000 }); return null; });
  if (!conv) return false;
  const { probeFile } = await import('./media.js');
  doc.replaceSourceFile(src, conv, await probeFile(conv));
  src.prepared = false;
  prepareSources(doc);
  if (state.docs.includes(doc)) { doc.version++; doc.emitChange(); }     // the converted file is not in a saved project yet
  return true;
}

/** A new project tab built from files (Open, Merge). */
async function newProjectFromFiles(files, { sequential = true, fit = 'contain' } = {}) {
  const media = files.filter(f => kindOf(f));
  if (!media.length) return null;
  const doc = new VideoDoc(media[0].name.replace(/\.[^.]+$/, ''));
  const p = progress('Opening…');
  const sources = [];
  try {
    for (const [i, f] of media.entries()) {
      p.set(i / media.length, t('Reading {name}…', { name: f.name }));
      try { sources.push(await doc.addSource(f)); }
      catch {
        p.done();
        const s = await importSource(f, doc);
        if (s) sources.push(s);
      }
    }
  } finally { p.done(); }
  if (!sources.length) return null;
  await offerConvert(sources, doc);
  // Project format from the first video (or image)
  const first = sources.find(s => s.kind === 'video') || sources.find(s => s.kind === 'image');
  if (first) {
    const a = aspectOf(first.width, first.height);
    const w = Math.round(first.width / 2) * 2, h = Math.round(first.height / 2) * 2;
    Object.assign(doc.settings, { width: w, height: h, aspect: a, fps: first.fps ? Math.min(60, Math.round(first.fps)) || 30 : 30 });
  }
  for (const s of sources) {
    const tr = doc.trackFor(s.kind === 'audio' ? 'audio' : 'video');
    const c = doc.makeClip(s, { trackId: tr.id, start: sequential ? doc.trackEnd(tr.id) : 0 });
    if (c.transform) { c.blurBg = fit === 'blur'; doc.fitClip(c, fit === 'cover' ? 'cover' : 'contain'); }
    doc.clips.push(c);
  }
  addDoc(doc);
  doc.markSaved();
  rememberRecent(doc, media[0]);
  return doc;
}

/**
 * A project handed over by another editor (Screen Recorder): every file becomes a source and
 * every clip gets its own track, so screen, camera and voice stay separately editable.
 */
async function receiveHandoff(id) {
  const p = progress('Opening…');
  try {
    const data = await takeHandoff(id);
    if (!data?.clips?.length) { toast(t('The recording did not arrive. Go back to Screen Recorder and try again.'), { kind: 'warn', timeout: 8000 }); return; }
    const doc = new VideoDoc(data.name);
    const { width, height, fps, background } = data.settings;
    Object.assign(doc.settings, { width, height, fps: Math.min(60, Math.round(fps) || 30), aspect: aspectOf(width, height), background });
    const sources = [];
    for (const f of data.files) sources.push(await doc.addSource(f));
    const free = [...doc.tracks];   // use the empty default tracks first
    const used = new Map();         // the pieces of one recording share a track
    for (const c of data.clips) {   // pictures come bottom to top
      const src = sources[c.file], start = c.start || 0;
      const kind = c.kind === 'audio' ? 'audio' : 'video';
      let track = c.source && used.get(c.source);
      if (!track) {
        const i = free.findIndex(tr => tr.kind === kind);
        track = i >= 0 ? free.splice(i, 1)[0] : doc.addTrack(kind);
        if (c.source) used.set(c.source, track);
      }
      const place = clip => {
        if (!clip.transform || !c.box) return;
        if (c.crop) clip.crop = { ...c.crop };
        Object.assign(clip.transform, c.box, { flipH: !!c.flipH });
        clip.fit = 'custom';
        clip.radius = c.radius || 0;
      };
      if (c.hold) {   // the last picture, held where the file ends early
        const still = doc.makeClip(sources[c.hold.file], { trackId: track.id, start: c.hold.start, inSec: 0, outSec: c.hold.out });
        place(still);
        doc.clips.push(still);
        if (c.hold.start < start + 0.05) continue;
      }
      const clip = doc.makeClip(src, { trackId: track.id, start, inSec: c.in, outSec: src.kind === 'image' ? c.out : Math.min(c.out, src.duration) });
      clip.volume = c.volume ?? 1;
      if (c.kind === 'audio' && clip.kind === 'video') {   // the sound of a picture that is not shown
        clip.kind = 'audio';
        for (const k of ['crop', 'fit', 'blurBg', 'color', 'transform']) delete clip[k];
      }
      place(clip);
      doc.clips.push(clip);
    }
    if (data.subtitles?.length) addCues(doc, data.subtitles, 'Create subtitles');
    doc.tracks.sort((a, b) => (b.kind === 'text') - (a.kind === 'text'));   // titles stay in front
    addDoc(doc);
    doc.markSaved();
  } catch (err) {
    console.error(err);
    toast(t('The recording could not be opened: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 });
  } finally { p.done(); }
}

async function openFiles(files, handles = []) {
  const projects = files.filter(isProjectFile);
  const subs = files.filter(isSubtitleFile);
  const media = files.filter(f => kindOf(f));
  for (const [i, f] of files.entries()) if (isProjectFile(f)) await openProject(f, handles[i]);
  if (media.length) {
    if (state.active && !state.active.clips.length && !state.active.dirty) await importMany(media, {});
    else {
      const doc = await newProjectFromFiles(media);
      if (doc && handles[files.indexOf(media[0])]) doc.recentHandle = handles[files.indexOf(media[0])];
    }
  }
  if (subs.length && !state.active) newProject();   // subtitles alone start a project
  for (const f of subs) await loadSubtitles(f);
  if (!projects.length && !media.length && !subs.length && files.length) toast(t('These files cannot be opened here.'), { kind: 'error' });
}

async function openDialog() {
  if (window.showOpenFilePicker && !window.__testDownloads) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('Video, audio, images and projects'), accept: { 'video/*': ['.mp4', '.mov', '.webm', '.mkv', '.m4v', '.avi'], 'audio/*': ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'], 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif'], 'application/octet-stream': ['.vstudio'] } }] });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles);
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  const files = await pick({ accept: MEDIA_ACCEPT, multiple: true });
  if (files.length) return openFiles(files);
}

/** Import into the current project; place on the timeline when it is empty or a position is given. */
async function importMany(files, { at = null, trackId = null } = {}) {
  let doc = state.active;
  if (!doc) { await newProjectFromFiles(files); return; }
  const slots = at === null && files.some(f => ['image', 'video'].includes(kindOf(f))) ? emptySlots(doc) : [];
  if (slots.length) return fillSlots(files, slots[0].id);
  const wasEmpty = !doc.clips.length;
  const added = [];
  const p = files.length > 1 ? progress('Importing…') : null;
  try {
    for (const [i, f] of files.entries()) {
      if (isSubtitleFile(f)) { await loadSubtitles(f); continue; }
      if (isProjectFile(f)) { await openProject(f); continue; }
      p?.set(i / files.length, t('Reading {name}…', { name: f.name }));
      const s = await importSource(f, doc, { ask: false });
      if (s) added.push(s);
    }
  } finally { p?.done(); }
  await offerConvert(added, doc);
  if (!added.length) return;
  if (wasEmpty && at === null) {
    const first = added.find(s => s.kind === 'video') || added.find(s => s.kind === 'image');
    doc.change('Add media', () => {
      if (first) Object.assign(doc.settings, { width: Math.round(first.width / 2) * 2, height: Math.round(first.height / 2) * 2, aspect: aspectOf(first.width, first.height), fps: Math.min(60, Math.round(first.fps || 30)) || 30 });
      for (const s of added) placeSource(doc, s, null, null);
    });
    viewer.timeline.fit();
  } else if (at !== null) {
    doc.change('Add media', () => { let tt = at; for (const s of added) { const c = placeSource(doc, s, tt, trackId); tt = clipEnd(c); } });
  } else {
    toast(t('{n} files added to the media bin', { n: added.length }), { kind: 'success' });
    sidebar.show('media');
  }
}

const emptySlots = doc => doc.clips.filter(c => c.slot).sort((a, b) => a.timelineStart - b.timelineStart);

/** Fill the empty places of a template with files, from the slot with id firstId onwards. Extra files go to the media bin. */
async function fillSlots(files, firstId) {
  const doc = state.active, sources = [];
  for (const f of files) { const s = await importSource(f, doc, { ask: false }); if (s) sources.push(s); }
  await offerConvert(sources, doc);
  const slots = emptySlots(doc), from = Math.max(0, slots.findIndex(c => c.id === firstId));
  const pictures = sources.filter(s => s.kind !== 'audio'), n = Math.min(pictures.length, slots.length - from);
  if (n) doc.change('Fill template', () => { for (let i = 0; i < n; i++) fillSlot(doc, slots[from + i], pictures[i]); });
  if (sources.length > n) toast(t('{n} files added to the media bin', { n: sources.length - n }), { kind: 'success' });
}

/** Put a source on the timeline at time at (or at the end of its track). Call inside change(). */
function placeSource(doc, src, at, trackId) {
  let tr = trackId && doc.track(trackId);
  const kind = src.kind === 'audio' ? 'audio' : src.kind === 'image' ? 'image' : 'video';
  if (!tr || tr.locked || !compatible({ kind }, tr)) tr = doc.trackFor(kind);
  const c = doc.makeClip(src, { trackId: tr.id, start: at ?? doc.trackEnd(tr.id) });
  doc.clips.push(c);
  doc.resolveOverlaps(c);
  return c;
}

Object.assign(actions, {
  // Templates
  async openTemplates(group) {
    closeSheets();
    const tpl = await chooseTemplate(group);
    if (tpl) await actions.useTemplate(tpl);
  },
  async useTemplate(tpl) {
    closeSheets();
    if (tpl.group === 'lower') {
      if (!state.active) {
        const doc = newProject();
        doc.change('Add clip', () => { doc.clips.push(doc.makeColor({ look: 'gradient', colors: ['#7389a6', '#2b3648'], dur: 6, slot: true })); });
      }
      return actions.addText({ preset: tpl });
    }
    const shelf = new VideoDoc('');      // holds the files while the form is open
    const res = await setUpTemplate(tpl, { doc: state.active, importFile: f => importSource(f, shelf) });
    if (res === 'back') { shelf.destroy(); return actions.openTemplates(tpl.group); }
    if (!res) { shelf.destroy(); return; }
    const { project, where } = res;
    for (const s of shelf.sources) if (!project.sources.includes(s)) URL.revokeObjectURL(s.url);
    if (where === 'new') {
      addDoc(project);
      project.version++;       // not saved yet
      renderChrome();
    } else {
      const doc = state.active, at = where === 'start' ? 0 : doc.duration;
      doc.change('Insert template', () => { insertProject(doc, project, at); });
      prepareSources(doc);
    }
    // Most templates fade in from black: show a moment with something on it
    player.seek((where === 'end' ? state.active.duration - project.duration : 0) + Math.min(1.5, project.duration * 0.3));
    if (project.clips.some(c => c.slot)) sidebar.show('media');
    requestAnimationFrame(() => viewer.timeline.fit());
  },
  fillSlots: (files, id) => fillSlots(files, id),
  fillSlot(clipId, sourceId) {
    const doc = state.active, c = doc.clip(clipId), s = doc.source(sourceId);
    if (!c || !s || s.kind === 'audio') return;
    doc.change('Fill template', () => fillSlot(doc, c, s));
    select(c.id);
  },
  /** Choose a file for a slot, or another file for a clip that has one. */
  async chooseMedia(id) {
    const doc = state.active;
    const [f] = await pick({ accept: 'image/*,video/*,.mkv,.mov' });
    if (!f) return;
    const s = await importSource(f, doc), c = doc.clip(id);
    if (!s || !c || s.kind === 'audio') return;
    doc.change('Replace media', () => {
      if (c.kind === 'color') { fillSlot(doc, c, s); return; }
      const end = clipEnd(c), tr = c.transition;
      doc.replaceMedia(c, s);
      if (tr) c.transition = tr;
      if (clipEnd(c) < end - 1e-3) doc.shiftAfter(c.trackId, end - 1e-3, clipEnd(c) - end);   // a shorter video: the next clips move up
    });
  },

  // Transitions
  editCut(id) {
    select(id);
    app.showSidebar('trans');
  },
  setTransition(id, transition) {
    const doc = state.active, c = doc.clip(id);
    if (!c) return;
    doc.change(transition ? 'Transition' : 'Remove the transition', () => doc.setTransition(c, transition));
    if (transition) { state.opts.transition = { ...transition }; saveToolOpts(); }
    if (player.playing) return;
    const into = doc.transitionInto(c);
    if (into) player.seek(c.timelineStart + into.dur * 0.45);
  },
  transitionEverywhere(id) {
    const doc = state.active, tr = doc.clip(id)?.transition;
    if (!tr) return;
    doc.change('Transitions', () => { for (const c of doc.cuts()) doc.setTransition(c, tr); });
    toast(t('All cuts now have this transition.'), { kind: 'success' });
  },
  /** Play from just before a cut to just after its transition. */
  playCut(id) {
    const doc = state.active, c = doc.clip(id), into = c && doc.transitionInto(c);
    if (!into) return;
    player.pause();
    player.seek(Math.max(0, c.timelineStart - 0.8));
    player.play();
    player.stopAt = c.timelineStart + into.dur + 0.6;
  },

  autoSubtitles: async () => {
    const doc = state.active;
    if (!doc) return;
    closeSheets();
    player.pause();
    if (await autoSubtitlesDialog(doc)) app.showSidebar('subs');
  },

  importDialog: async () => {
    if (!state.active) newProject();
    const files = await pick({ accept: MEDIA_ACCEPT, multiple: true });
    if (files.length) await importMany(files, {});
  },
  importFiles: (files, opts) => importMany(files, opts),
  appendSource(id) {
    const doc = state.active, s = doc.source(id);
    if (!s) return;
    let c;
    doc.change('Add clip', () => { c = placeSource(doc, s, null, null); });
    select(c.id);
    player.seek(c.timelineStart);
    closeSheets();
  },
  addSourceAt(id, at, trackId) {
    const doc = state.active, s = doc.source(id);
    if (!s) return;
    let c;
    doc.change('Add clip', () => { c = placeSource(doc, s, at, trackId); });
    select(c.id);
  },
  addAsMusic(id) {
    const doc = state.active, s = doc.source(id);
    let c;
    doc.change('Add music', () => {
      const tr = doc.addTrack('audio');
      c = doc.makeClip(s, { trackId: tr.id, start: 0 });
      if (c.kind === 'video') { c.kind = 'audio'; delete c.transform; delete c.crop; delete c.color; delete c.fit; delete c.blurBg; }
      const end = doc.duration;
      if (end > 0 && clipEnd(c) > end) c.outSec = c.inSec + end;
      c.volume = 0.6; c.fadeOut = Math.min(3, clipDur(c) / 4);
      doc.clips.push(c);
    });
    select(c.id);
  },
  convertSource: id => convertSource(id),
  async removeSource(id) {
    const doc = state.active, s = doc.source(id);
    if (!s) return;
    if (doc.usesSource(id)) {
      const ok = await confirmDialog('Remove from project?', t('"{name}" is used on the timeline. Its clips will be removed too.', { name: s.name }), { ok: 'Remove', danger: true });
      if (!ok) return;
      doc.change('Remove media', () => { doc.clips = doc.clips.filter(c => c.sourceId !== id); });
    }
    s.removed = true;
    sidebar.render();
  },

  // Timeline editing
  split() {
    const doc = state.active;
    if (!doc) return;
    const tt = player.time;
    const sel = picked().filter(c => tt > c.timelineStart + 1e-3 && tt < clipEnd(c) - 1e-3);
    const targets = sel.length ? sel
      : doc.clips.filter(c => tt > c.timelineStart + 1e-3 && tt < clipEnd(c) - 1e-3 && !doc.track(c.trackId)?.locked);
    if (!targets.length) { toastStatus(t('Nothing to split at the playhead')); return; }
    const right = [];
    doc.change('Split clip', () => { for (const c of targets) right.push(doc.splitAt(c, tt)); });
    if (sel.length) select(right.map(c => c.id));
  },
  splitClipAt(id, tt) {
    const doc = state.active, c = doc.clip(id);
    if (!c) return;
    let right = null;
    doc.change('Split clip', () => { right = doc.splitAt(c, tt); });
    if (right) { select(right.id); player.seek(tt); }
  },
  deleteSelected(ripple) {
    const doc = state.active;
    const list = picked();
    if (!list.length) { if (state.selected.length) toastStatus(t('This track is locked')); return; }
    doc.change(ripple ? 'Ripple delete' : list.length > 1 ? 'Delete clips' : 'Delete clip', () => doc.removeClips(list, ripple));
    select(null);
  },
  /** The copies follow right after the originals; later clips on the same tracks move along. */
  duplicateClip(c = null) {
    const doc = state.active, list = c ? [c] : picked();
    if (!list.length) return;
    let copies;
    doc.change(list.length > 1 ? 'Duplicate clips' : 'Duplicate clip', () => {
      const end = Math.max(...list.map(clipEnd)), len = end - Math.min(...list.map(x => x.timelineStart));
      copies = doc.copies(list, len);
      for (const id of new Set(list.map(x => x.trackId))) doc.shiftAfter(id, end - 1e-6, len);
      placeTogether(doc, copies);
    });
    select(copies.map(x => x.id));
  },
  selectAll() { const doc = state.active; if (doc) select(doc.clips.filter(c => !doc.track(c.trackId).locked).map(c => c.id)); },
  /** This clip and everything that begins after it, on all tracks: to make room, or to close up. */
  selectFrom(c) { const doc = state.active; select(doc.clips.filter(o => o === c || (o.timelineStart >= c.timelineStart - 1e-6 && !doc.track(o.trackId).locked)).map(o => o.id)); },
  /** The selected clips one after another, without gaps, on each track from its first one on. */
  closeGapsBetween() {
    const doc = state.active, list = picked(), group = new Set(list.map(c => c.id));
    doc.change('Close gaps', () => {
      for (const id of new Set(list.map(c => c.trackId))) {
        let at = null;
        for (const c of doc.clipsOn(id).filter(x => group.has(x.id))) { if (at !== null) c.timelineStart = at; at = clipEnd(c); }
      }
      for (const c of list) doc.resolveOverlaps(c, group);
    });
  },

  // Movement along a path
  editPath(c = null) {
    const doc = state.active;
    c ||= state.selected.length === 1 ? doc?.clip(state.selection) : null;
    if (!c || !isVisual(c)) { toastStatus(t('Select one picture, video or text first')); return; }
    if (state.tool === 'path') { setTool('select'); return; }
    closeSheets();
    viewer.finishEditing();
    player.pause();
    select(c.id);
    if (player.time < c.timelineStart || player.time >= clipEnd(c) - 1e-3) player.seek(c.timelineStart + 1e-3);
    setTool('path');
  },
  usePath(c, id) {
    const b = viewer.boxOf({ ...c, path: null });
    state.active.change('Path', () => { c.path = readyPath(id, { x: b.x / viewer.sw, y: b.y / viewer.sh, w: b.w / viewer.sw, h: b.h / viewer.sh }); });
    if (player.time < c.timelineStart || player.time >= clipEnd(c)) player.seek(c.timelineStart);
  },
  removePathPoint(c, i) {
    state.active.change('Path', () => { c.path.pts.splice(i, 1); if (!hasPath(c)) delete c.path; });
  },
  playPath(c) {
    const p = c.path, from = Math.max(c.timelineStart, c.timelineStart + p.start - 0.3), to = Math.min(clipEnd(c), p.dur ? c.timelineStart + p.start + p.dur + 0.5 : Infinity);
    player.pause();
    player.seek(from);
    player.play();
    player.stopAt = Math.min(to, clipEnd(c) - state.active.frame);
  },
  detachAudio(c) {
    const doc = state.active;
    if (!c || c.kind !== 'video') return;
    const src = doc.source(c.sourceId);
    if (!src?.hasAudio) return;
    let a;
    doc.change('Detach audio', () => {
      const tr = doc.trackFor('audio');
      a = { id: uid(), kind: 'audio', sourceId: c.sourceId, name: c.name, trackId: tr.id, inSec: c.inSec, outSec: c.outSec, timelineStart: c.timelineStart, speed: c.speed, volume: c.volume, muted: false, fadeIn: c.fadeIn, fadeOut: c.fadeOut };
      c.muted = true;
      doc.clips.push(a);
      doc.resolveOverlaps(a);
    });
    select(a.id);
  },
  setInOut(c, which) {
    const doc = state.active;
    const all = c ? [c] : picked();
    if (!all.length) return;
    const tt = player.time, list = all.filter(x => tt > x.timelineStart && tt < clipEnd(x));
    if (!list.length) { toastStatus(t('Move the playhead inside the clip first')); return; }
    doc.change('Trim clip', () => { for (const c of list) {
      if (which === 'in') { const d = tt - c.timelineStart; c.inSec += d * (c.speed || 1); if (isStill(c)) { c.outSec -= d; c.inSec = 0; } c.timelineStart = tt; }
      else c.outSec = c.inSec + (tt - c.timelineStart) * (c.speed || 1);
    } });
  },
  /** Stops the picture at the playhead for two seconds; the rest of the track moves along. */
  async freezeFrame(c = null) {
    const doc = state.active;
    if (!doc) return;
    player.pause();
    const tt = player.time, here = x => x?.kind === 'video' && tt >= x.timelineStart - 1e-6 && tt < clipEnd(x) - 1e-6 && !doc.track(x.trackId)?.locked;
    c = here(c) ? c : here(doc.clip(state.selection)) ? doc.clip(state.selection) : doc.clipsAt(tt).reverse().find(here);
    if (!c) { toastStatus(t('Move the playhead onto a video clip first')); return; }
    const src = doc.source(c.sourceId), id = c.id, p = progress('Reading the picture…');
    let still, s;
    try { s = await doc.addSource(await pictureAt(src, doc.sourceTime(c, tt))); }
    catch (err) { console.warn(err); toast(t('The picture could not be read: {msg}', { msg: err.message }), { kind: 'error' }); return; }
    finally { p.done(); }
    c = doc.clip(id);
    if (!c || doc !== state.active) return;
    const stands = placed(c, tt, doc.settings.width / doc.settings.height);      // on a path: where it is now
    doc.change('Freeze frame', () => {
      const right = doc.splitAt(c, tt), at = right ? tt : tt - c.timelineStart < doc.frame ? c.timelineStart : clipEnd(c);
      doc.shiftAfter(c.trackId, at - 1e-6, 2);
      still = { ...structuredClone(stands), id: uid(), kind: 'image', sourceId: s.id, name: s.name, inSec: 0, outSec: 2, timelineStart: at, speed: 1, fadeIn: 0, fadeOut: 0, muted: false };
      delete still.transition; delete still.keepPitch; delete still.path;
      if (at === c.timelineStart - 2) { still.transition = c.transition; delete c.transition; }
      doc.clips.push(still);
    });
    select(still.id);
  },
  /** One speed for all selected clips; what follows on their tracks moves along. */
  setSpeed(v) {
    const doc = state.active, list = picked().filter(timed).sort((a, b) => a.timelineStart - b.timelineStart);
    if (list.length) doc.change('Change speed', () => { for (const c of list) doc.setSpeed(c, v); });
  },
  lookEverywhere(from) {
    const doc = state.active;
    doc.change('Look', () => { for (const c of doc.clips) if (c.kind === 'video' || c.kind === 'image') c.fx = { ...from.fx }; });
    toast(t('All clips have this look now.'), { timeout: 2500 });
  },
  setKey(c, on) {
    const frame = on && player.frameFor(c, 0), doc = state.active;
    let color = null;
    if (frame) { const img = frame.img || frame; color = findKeyColor(img, frame.w || img.width, frame.h || img.height); }
    doc.change('Green screen', () => { if (on) c.key = { ...DEFAULT_KEY, ...(color ? { color } : {}) }; else delete c.key; });
    if (!on && state.tool === 'pick') setTool('select');
  },
  pickedColor(c, px) {
    state.active.change('Transparent colour', () => { c.key.color = toHex(px); });
    setTool('select');
  },
  /** The clip goes one track up; the chosen file lies under it for the same time. */
  async chooseBehind(c) {
    const doc = state.active, id = c.id;
    const [file] = await pick({ accept: 'video/*,image/*,.mkv,.mov' });
    if (!file) return;
    const s = await importSource(file, doc);
    c = doc.clip(id);
    if (!s || !c || s.kind === 'audio') return;
    doc.change('Background', () => {
      const from = c.trackId, start = c.timelineStart, dur = clipDur(c), i = doc.tracks.findIndex(x => x.id === from);
      const above = i > 0 && doc.tracks[i - 1].kind === 'video' ? doc.tracks[i - 1] : null, free = above && !doc.clipsOn(above.id).some(o => o.timelineStart < start + dur && clipEnd(o) > start);
      let up = above;
      if (!free) { up = doc.addTrack('video'); doc.tracks.splice(doc.tracks.indexOf(up), 1); doc.tracks.splice(doc.tracks.findIndex(x => x.id === from), 0, up); }
      c.trackId = up.id; delete c.transition;
      for (let at = start; at < start + dur - 0.05;) {     // a short video is repeated
        const b = doc.makeClip(s, { trackId: from, start: at });
        if (b.kind === 'image') b.outSec = dur;
        b.outSec = Math.min(b.outSec, start + dur - at);
        b.muted = true;
        doc.fitClip(b, 'cover');
        doc.clips.push(b);
        at = clipEnd(b);
        if (clipDur(b) < 0.1) break;
      }
    });
    select(c.id);
  },
  /** Records the microphone while the video plays, onto an audio track of its own. */
  async recordVoice() {
    const doc = state.active || newProject();
    const last = doc.duration, take = await voiceDialog(player);
    if (!take || !state.docs.includes(doc)) return;
    const n = doc.sources.filter(s => s.name.startsWith(t('Voice-over'))).length + 1;
    const s = await doc.addSource(take.file(`${t('Voice-over')} ${n}`));
    let c;
    doc.change('Voice-over', () => {
      const end = take.start + s.duration, free = tr => !tr.locked && !tr.muted && !doc.clipsOn(tr.id).some(o => o.timelineStart < end && clipEnd(o) > take.start);
      const tr = doc.tracks.find(x => x.kind === 'audio' && free(x)) || doc.addTrack('audio');
      c = doc.makeClip(s, { trackId: tr.id, start: take.start });
      if (last > take.start && clipEnd(c) > last && clipEnd(c) < last + 0.8) c.outSec -= clipEnd(c) - last;   // ends with the video
      doc.clips.push(c);
    });
    select(c.id);
    player.seek(take.start);
  },
  /** The cleaned sound becomes a file of its own; a video clip is muted and gets it on an audio track. */
  async removeNoise(c) {
    const doc = state.active, id = c.id, src = doc.source(c.sourceId);
    if (!src?.hasAudio) return;
    player.pause();
    const res = await noiseDialog(src, c);
    c = doc.clip(id);
    if (!res || !c) return;
    const s = await doc.addSource(res.file);
    let a;
    doc.change('Remove background noise', () => {
      const place = { sourceId: s.id, name: s.name, inSec: c.inSec - res.from, outSec: Math.min(s.duration, c.outSec - res.from) };
      if (c.kind === 'audio') { Object.assign(c, place); a = c; return; }
      const end = clipEnd(c), free = tr => !tr.locked && !doc.clipsOn(tr.id).some(o => o.timelineStart < end && clipEnd(o) > c.timelineStart);
      const tr = doc.tracks.find(x => x.kind === 'audio' && free(x)) || doc.addTrack('audio');
      a = { id: uid(), kind: 'audio', trackId: tr.id, timelineStart: c.timelineStart, speed: c.speed, keepPitch: c.keepPitch, volume: c.volume, muted: false, fadeIn: c.fadeIn, fadeOut: c.fadeOut, ...place };
      c.muted = true;
      doc.clips.push(a);
    });
    select(a.id);
    toast(t(c.kind === 'audio' ? 'The background noise is removed.' : 'The cleaned sound is on its own audio track; the video clip is muted.'), { kind: 'success', timeout: 5000 });
  },
  addTrack(kind) { const doc = state.active; doc.change('Add track', () => doc.addTrack(kind)); },
  async renameTrack(tr) {
    const v = await promptDialog('Rename track', 'Name', t(tr.name));
    if (v && v.trim()) state.active.change('Rename track', () => { tr.name = v.trim(); });
  },
  async deleteTrack(tr) {
    const doc = state.active;
    const n = doc.clipsOn(tr.id).length;
    if (n && !(await confirmDialog('Delete track?', t('The track and its {n} clips will be removed.', { n }), { ok: 'Delete', danger: true }))) return;
    doc.change('Delete track', () => { doc.clips = doc.clips.filter(c => c.trackId !== tr.id); doc.tracks = doc.tracks.filter(x => x.id !== tr.id); });
  },
  openClip(c) {
    if (c.slot) { actions.chooseMedia(c.id); return; }
    if (c.kind === 'text') { player.seek(Math.max(player.time, c.timelineStart)); if (player.time >= clipEnd(c)) player.seek(c.timelineStart); viewer.startEditing(c.id); }
    else { select(c.id); if (isMobile()) toggleInspector(true); else if (document.body.classList.contains('insp-collapsed')) toggleInspector(); }
  },

  // Text and subtitles
  addText({ preset = null, x, y, edit = false } = {}) {
    const doc = state.active;
    if (!doc) return;
    const p = preset || TEXT_PRESETS[0];
    let c;
    doc.change('Add text', () => {
      const tr = doc.trackFor('text');
      // Find room on the text track at the playhead (or add a new text track)
      let track = tr;
      const busy = trk => doc.clipsOn(trk.id).some(o => player.time < clipEnd(o) && player.time + 4 > o.timelineStart);
      if (busy(track)) track = doc.tracks.find(x => x.kind === 'text' && !x.role && !busy(x)) || doc.addTrack('text');
      // Preset sizes are made for landscape: in a tall format they would be far too wide
      const { width: W, height: H } = doc.settings, fit = W < H ? W / H * 1.25 : 1;
      c = doc.makeText(t(p.text), p === TEXT_PRESETS[0] && !preset ? { ...state.opts.text, size: p.style.size } : { ...p.style, size: p.style.size * fit }, { start: player.time, dur: p.dur || 4, trackId: track.id, y: y ?? p.y });
      if (p.anim) c.anim = { ...p.anim };
      if (x !== undefined) c.transform.x = x;
      else if (p.x) c.transform.x = p.x;
      if (p.w) c.transform.w = p.w;
      c.fadeIn = 0; c.fadeOut = p.anim ? 0 : 0.3; // no fade-in, so the new text is visible at the playhead right away
      doc.clips.push(c);
    });
    select(c.id);
    closeSheets();
    if (p.anim) player.seek(c.timelineStart + p.anim.dur + 0.05);      // show it once it has appeared
    if (edit || preset) requestAnimationFrame(() => viewer.startEditing(c.id));
  },
  addBackground() {
    const doc = state.active;
    let c;
    doc.change('Background', () => {
      const tr = doc.trackFor('video');
      c = doc.makeColor({ look: 'gradient', start: doc.trackEnd(tr.id), trackId: tr.id });
      doc.clips.push(c);
    });
    select(c.id);
    player.seek(c.timelineStart);
  },
  addCue() {
    const doc = state.active;
    if (!doc) return;
    let c;
    doc.change('Add subtitle', () => {
      const tr = doc.subtitleTrack() || doc.addTrack('text', { role: 'subs', name: 'Subtitles' });
      let start = player.time;
      const next = doc.clipsOn(tr.id).find(o => o.timelineStart > start);
      const overlapping = doc.clipsOn(tr.id).find(o => start >= o.timelineStart && start < clipEnd(o));
      if (overlapping) start = clipEnd(overlapping);
      const dur = Math.max(0.5, Math.min(3, (next ? next.timelineStart : start + 3) - start));
      c = doc.makeText(t('New subtitle'), state.opts.subtitle, { start, dur, trackId: tr.id, y: 0.86 });
      c.transform.w = 0.84;
      doc.clips.push(c);
    });
    app.showSidebar('subs');
    select(c.id);
    player.seek(c.timelineStart + 0.01);
    requestAnimationFrame(() => { const ta = document.querySelector(`.cue[data-clip="${c.id}"] textarea`); ta?.focus(); ta?.select(); });
  },
  async importSubtitles() {
    const [f] = await pick({ accept: '.srt,.vtt,text/vtt' });
    if (f) await loadSubtitles(f);
  },
  exportSubtitles(fmt) {
    const doc = state.active, tr = doc?.subtitleTrack();
    if (!tr) return;
    const cues = doc.clipsOn(tr.id).map(c => ({ start: c.timelineStart, end: clipEnd(c), text: c.text }));
    const text = fmt === 'vtt' ? ops.toVtt(cues) : ops.toSrt(cues);
    saveBlob(new Blob([text], { type: fmt === 'vtt' ? 'text/vtt' : 'application/x-subrip' }), `${doc.name}.${fmt}`);
  },
  async clearSubtitles() {
    const doc = state.active, tr = doc?.subtitleTrack();
    if (!tr) return;
    if (!(await confirmDialog('Delete all subtitles?', 'All subtitle lines will be removed. You can undo this.', { ok: 'Delete', danger: true }))) return;
    doc.change('Delete subtitles', () => { doc.clips = doc.clips.filter(c => c.trackId !== tr.id); });
  },
  subtitleStyle: () => tools.subtitleStyleDialog(),

  // Project format
  setAspect(a) {
    const doc = state.active;
    doc.change('Change aspect ratio', () => doc.setAspect(a, tools.scaledSize(doc, a)));
    viewer.refresh();
  },
  setResolution(short) {
    const doc = state.active;
    const s = doc.settings;
    const f = short / Math.min(s.width, s.height);
    doc.change('Change resolution', () => { s.width = Math.round(s.width * f / 2) * 2; s.height = Math.round(s.height * f / 2) * 2; });
  },
  cropToRatio(c, name) {
    const doc = state.active;
    const src = doc.source(c.sourceId);
    doc.change('Crop', () => {
      if (name === 'free') { c.cropRatio = null; c.cropRatioName = null; return; }
      const [w, h] = ASPECTS[name];
      const r = w / h;   // wanted display ratio
      const sa = src.width / src.height;
      // Largest centred crop of the full source with ratio r
      let cw = 1, ch = 1;
      if (sa > r) cw = r / sa; else ch = sa / r;
      Object.assign(c.crop, { x: (1 - cw) / 2, y: (1 - ch) / 2, w: cw, h: ch });
      c.cropRatio = r; c.cropRatioName = name;
      doc.fitClip(c, c.fit === 'custom' ? 'contain' : c.fit);
    });
  },
  chooseTool,
  saveFrame: async () => {
    const doc = state.active;
    if (!doc) return;
    const blob = await player.snapshot();
    saveBlob(blob, `${doc.name}-${timecode(player.time, 0).replace(/[:.]/g, '-')}.png`);
  },
  exportDialog: () => tools.exportDialog('export'),
  async exportPreset(p) {
    const doc = state.active;
    if (!doc) return;
    await offerConvert(doc.sources.filter(s => doc.usesSource(s.id)));
    if (p.aspect && p.aspect !== doc.settings.aspect) {
      doc.change('Change aspect ratio', () => {
        doc.setAspect(p.aspect, tools.scaledSize(doc, p.aspect));
        for (const c of doc.clips) if (c.kind === 'video' || c.kind === 'image') { c.blurBg = true; doc.fitClip(c, 'contain'); }
      });
      viewer.refresh();
      toast(t('Changed the format to {a} with a blurred background. Undo to go back.', { a: p.aspect }), { timeout: 5000 });
    }
    closeSheets();
    return tools.exportDialog(p.target ? 'compress' : 'export', p);
  },
  runTool: name => runTool(name),
});

async function loadSubtitles(file) {
  const doc = state.active || newProject();
  const cues = ops.parseSubtitles(await file.text());
  if (!cues.length) { toast(t('No subtitles found in {name}', { name: file.name }), { kind: 'error' }); return; }
  addCues(doc, cues, 'Import subtitles');
  app.showSidebar('subs');
  toast(t('{n} subtitles imported', { n: cues.length }), { kind: 'success' });
}

// ─── Projects (.vstudio) and saving ───────────────────────────────────────────

async function buildProjectZip(doc) {
  const { zipSync, strToU8 } = await fflate();
  const files = { 'project.json': strToU8(JSON.stringify(doc.toJSON(), null, 1)) };
  for (const s of doc.sources) {
    if (s.removed && !doc.usesSource(s.id)) continue;
    files[`media/${s.id}/${s.name.replace(/[\\/]/g, '_')}`] = [new Uint8Array(await s.file.arrayBuffer()), { level: 0 }];
  }
  return zipSync(files);
}

async function saveProject({ as = false } = {}) {
  const doc = state.active;
  if (!doc) return false;
  viewer.finishEditing();
  const bar = progress('Saving…');
  let bytes;
  try { bytes = await buildProjectZip(doc); }
  catch (err) { bar.done(); toast(t('The project could not be saved: {msg}', { msg: err.message }), { kind: 'error' }); return false; }
  bar.done();
  if (!as && doc.fileHandle?.createWritable) {
    try {
      const w = await doc.fileHandle.createWritable();
      await w.write(bytes); await w.close();
      doc.markSaved();
      toast(t('Saved'), { kind: 'success', timeout: 1600 });
      return true;
    } catch (err) { if (err.name === 'AbortError') return false; console.warn(err); }
  }
  const handle = await saveBlob(new Blob([bytes], { type: 'application/octet-stream' }), `${doc.name}.vstudio`);
  if (handle === false) return false;
  if (handle) { doc.fileHandle = handle; doc.name = handle.name.replace(/\.vstudio$/i, ''); }
  doc.markSaved();
  doc.projectFile = true;
  return true;
}

async function openProject(file, handle = null) {
  const p = progress('Opening…');
  try {
    const { unzipSync, strFromU8 } = await fflate();
    const z = unzipSync(new Uint8Array(await file.arrayBuffer()));
    const json = JSON.parse(strFromU8(z['project.json']));
    const doc = new VideoDoc(json.name || file.name.replace(/\.vstudio$/i, ''));
    for (const meta of json.sources) {
      const key = Object.keys(z).find(k => k.startsWith(`media/${meta.id}/`));
      if (!key) continue;
      const f = new File([z[key]], meta.name, { type: meta.type || '' });
      const s = await doc.addSource(f, meta.name);
      s.id = meta.id;
      s.removed = meta.removed;
    }
    doc.settings = json.settings; doc.tracks = json.tracks; doc.clips = json.clips;
    doc.fileHandle = handle;
    doc.projectFile = true;
    addDoc(doc);
    doc.markSaved();
    rememberRecent(doc, file, handle);
  } catch (err) {
    console.error(err);
    toast(t('This project file could not be opened: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 });
  } finally { p.done(); }
}

/** Work that a crash or a closed tab left behind. */
async function restoreKept(r) {
  const p = progress('Opening…');
  try {
    const files = await kept.files(r.id), doc = new VideoDoc(r.name), json = r.data;
    for (const meta of json.sources) {
      const blob = files.get(meta.id);
      if (!blob) continue;
      const s = await doc.addSource(new File([blob], meta.name, { type: meta.type || '' }), meta.name);
      s.id = meta.id; s.removed = meta.removed;
    }
    doc.settings = json.settings; doc.tracks = json.tracks; doc.clips = json.clips;
    doc.id = r.id;
    doc.projectFile = true;
    doc.version++;                 // still unsaved
    addDoc(doc);
  } catch (err) {
    console.error(err);
    toast(t('This project file could not be opened: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 });
  } finally { p.done(); }
}

const TYPES = {
  mp4: ['video/mp4', 'MP4 video'], webm: ['video/webm', 'WebM video'], gif: ['image/gif', 'GIF animation'], mp3: ['audio/mpeg', 'MP3 audio'],
  wav: ['audio/wav', 'WAV audio'], png: ['image/png', 'PNG image'], srt: ['application/x-subrip', 'Subtitles'], vtt: ['text/vtt', 'Subtitles'],
  vstudio: ['application/octet-stream', 'Video Studio project'],
};

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveBlob(blob, name) {
  const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
  if (window.showSaveFilePicker && !window.__testDownloads) {
    try {
      const [mime, desc] = TYPES[ext] || [blob.type || 'application/octet-stream', 'File'];
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: t(desc), accept: { [mime]: [`.${ext}`] } }] });
      const w = await handle.createWritable();
      await w.write(blob); await w.close();
      return handle;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    }
  }
  download(blob, name);
  return null;
}

// ─── Recent files ─────────────────────────────────────────────────────────────

let recentCache = [];

async function rememberRecent(doc, file, handle = null) {
  doc.recentId = await recent.remember({ id: uid(), name: file.name, size: file.size, handle, bytes: handle ? null : new Uint8Array(file.size <= 25 * 1024 * 1024 ? await file.arrayBuffer() : new ArrayBuffer(0)) });
  scheduleRecentThumb(doc, 1500);
}

/** What the preview shows now, small. */
function smallPicture(doc) {
  const c = document.createElement('canvas'), s = 200 / Math.max(doc.settings.width, doc.settings.height);
  c.width = Math.round(doc.settings.width * s); c.height = Math.round(doc.settings.height * s);
  c.getContext('2d').drawImage(player.canvas, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}

const thumbTimers = new Map();
function scheduleRecentThumb(doc, delay = 3000) {
  if (!doc.recentId) return;
  clearTimeout(thumbTimers.get(doc.id));
  thumbTimers.set(doc.id, setTimeout(() => {
    if (doc !== state.active) return;
    try {
      recent.setThumb(doc.recentId, smallPicture(doc), Math.round(doc.duration));
    } catch { /* ignore */ }
  }, delay));
}

function recentMenuItems() {
  return recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: /\.vstudio$/i.test(r.name) ? 'film' : 'video', action: () => openRecent(r) }));
}

async function openRecent(r) {
  try {
    let file = null;
    if (r.handle) {
      if ((await r.handle.queryPermission?.({ mode: 'read' })) !== 'granted' && (await r.handle.requestPermission?.({ mode: 'read' })) !== 'granted') return;
      file = await r.handle.getFile();
    } else if (r.bytes?.length) file = new File([r.bytes], r.name);
    if (!file) { toast(t('"{name}" is too large to keep in the browser. Please open it again.', { name: r.name }), { kind: 'warn', timeout: 6000 }); return; }
    await openFiles([file], [r.handle || null]);
  } catch (err) { toast(t('Could not open {name}', { name: r.name }), { kind: 'error' }); console.warn(err); }
}

// ─── Tools ────────────────────────────────────────────────────────────────────

function chooseTool(name) {
  if (!state.active) return;
  viewer.finishEditing();
  setTool(name);
}

async function runTool(name) {
  const fns = {
    export: () => tools.exportDialog('export'),
    compress: () => tools.exportDialog('compress'),
    convert: () => tools.exportDialog('convert'),
    trim: tools.trimDialog,
    merge: () => tools.mergeDialog(),
    resize: tools.resizeDialog,
    audio: tools.audioDialog,
    speed: tools.speedDialog,
    subtitles: tools.subtitlesDialog,
    autosubs: () => actions.autoSubtitles(),
  };
  closeSheets();
  // A file that this browser cannot decode would stop the export: ask before, not after
  if (['export', 'compress', 'convert', 'resize', 'speed'].includes(name) && state.active) await offerConvert(state.active.sources.filter(s => state.active.usesSource(s.id)));
  try { await fns[name]?.(); }
  catch (err) { console.error(err); toast(t('Something went wrong: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); }
}

/** Start-screen tasks: open a file first when no project is open. */
async function startTask(name) {
  if (name === 'merge') return runTool('merge');
  if (!state.active || !state.active.clips.length) {
    const files = await pick({ accept: MEDIA_ACCEPT, multiple: name !== 'trim' });
    if (!files.length) return;
    await openFiles(files);
    if (!state.active?.clips.length) return;
  }
  return runTool(name);
}

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() {
  const doc = state.active;
  if (!doc) return;
  viewer.finishEditing();
  const label = doc.undo();
  if (label) toastStatus(t('Undo: {what}', { what: t(label) }));
}

function redo() {
  const doc = state.active;
  if (!doc) return;
  viewer.finishEditing();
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

// ─── Clipboard (clips) ────────────────────────────────────────────────────────

/** The selected clips that may be changed: none on locked tracks. */
const picked = () => { const doc = state.active; return doc ? state.selected.map(id => doc.clip(id)).filter(c => c && !doc.track(c.trackId)?.locked) : []; };

/** Put clips on the timeline that belong together: they push others aside, but not each other. */
function placeTogether(doc, list) {
  const group = new Set(list.map(c => c.id));
  doc.clips.push(...list);
  for (const c of list) doc.resolveOverlaps(c, group);
}

let clipboard = null;      // {clips, kinds: track id → kind (lowest track first), sources}
function copyClip(cut = false) {
  const doc = state.active, list = doc ? (cut ? picked() : state.selected.map(id => doc.clip(id)).filter(Boolean)) : [];
  if (!list.length) return;
  clipboard = { clips: doc.copies(list), kinds: new Map(doc.tracks.filter(tr => list.some(c => c.trackId === tr.id)).reverse().map(tr => [tr.id, { kind: tr.kind, role: tr.role }])), sources: doc.sources.filter(s => list.some(c => c.sourceId === s.id)) };
  if (cut) { doc.change('Cut', () => doc.removeClips(list)); select(null); }
  else toastStatus(t('Copied'));
}
function pasteClip() {
  const doc = state.active;
  if (!doc || !clipboard) return;
  // Into another project the files go along
  const extra = clipboard.sources.filter(s => !doc.source(s.id)).map(s => ({ ...s, url: URL.createObjectURL(s.file), removed: false }));
  if (extra.length) { doc.sources.push(...extra); doc.dispatchEvent(new CustomEvent('sources')); }
  let list;
  doc.change('Paste', () => {
    const before = clipboard.clips, first = Math.min(...before.map(c => c.timelineStart)), to = new Map();
    const level = id => doc.tracks.findIndex(x => x.id === id);
    let below = Infinity;                                       // what lay on top stays on top: each picture track goes above the one before
    for (const [id, { kind, role }] of clipboard.kinds) {       // each track they came from needs one of its own
      const taken = [...to.values()], free = x => x.kind === kind && !x.locked && !taken.includes(x.id) && (kind === 'audio' || level(x.id) < below);
      const same = doc.track(id), tr = (same && free(same) ? same : null) || (role === 'subs' && doc.subtitleTrack()) || doc.tracks.findLast(x => free(x) && !x.role && !clipboard.kinds.has(x.id)) || doc.addTrack(kind, role ? { role, name: 'Subtitles' } : {});
      if (kind !== 'audio' && !role) below = level(tr.id);
      to.set(id, tr.id);
    }
    list = before.map(c => { const copy = structuredClone(c); copy.id = uid(); copy.timelineStart += player.time - first; copy.trackId = to.get(c.trackId); return copy; });
    placeTogether(doc, list);
  });
  select(list.map(c => c.id));
}

// ─── Menus ────────────────────────────────────────────────────────────────────

const noDoc = () => !state.active;
const selClip = () => state.active && state.selection && state.active.clip(state.selection);
/** The selected clip, if it is the only one: for everything that works on one clip at a time. */
const oneClip = () => (state.selected.length === 1 ? selClip() : null);
const someSel = test => picked().some(test);
const timed = c => c.kind === 'video' || c.kind === 'audio', framed = c => c.kind === 'video' || c.kind === 'image';

function speedItems() {
  return [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4].map(s => ({ label: `${s}×`, raw: true, checked: () => someSel(timed) && picked().filter(timed).every(c => c.speed === s), action: () => actions.setSpeed(s) }));
}

function menus() {
  return [
    ['File', [
      { label: 'New project', icon: 'filePlus', key: 'Mod+Alt+N', action: newProject },
      { label: 'New from template…', icon: 'template', action: () => actions.openTemplates() },
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      { label: 'Import media…', icon: 'plus', key: 'Mod+I', action: actions.importDialog },
      { label: 'Record screen, camera or voice…', icon: 'video', action: () => window.open('../screen-recorder/', '_blank') },
      '-',
      { label: 'Save project', icon: 'save', key: 'Mod+S', action: () => saveProject(), disabled: noDoc },
      { label: 'Save project as…', key: 'Mod+Shift+S', action: () => saveProject({ as: true }), disabled: noDoc },
      '-',
      { label: 'Export video…', icon: 'export', key: 'Mod+E', action: () => runTool('export'), disabled: noDoc },
      { label: 'Export with preset', icon: 'sliders', disabled: noDoc, submenu: EXPORT_PRESETS.map(p => ({ label: p.label, icon: p.icon, action: () => actions.exportPreset(p) })) },
      { label: 'Save frame as image', icon: 'snapshot', action: actions.saveFrame, disabled: noDoc },
      ...pdfPrintItems(),
      { label: 'Export subtitles', icon: 'subtitles', disabled: () => !state.active?.subtitleTrack(), submenu: [
        { label: 'SRT', raw: true, action: () => actions.exportSubtitles('srt') },
        { label: 'WebVTT', raw: true, action: () => actions.exportSubtitles('vtt') },
      ] },
      '-',
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      { label: 'Cut', key: 'Mod+X', action: () => copyClip(true), disabled: () => !selClip() },
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copyClip(), disabled: () => !selClip() },
      { label: 'Paste', key: 'Mod+V', action: pasteClip, disabled: () => !clipboard || noDoc() },
      { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: () => actions.duplicateClip(), disabled: () => !selClip() },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: () => actions.deleteSelected(false), disabled: () => !selClip() },
      { label: 'Ripple delete', icon: 'rippleDelete', key: 'Shift+Delete', action: () => actions.deleteSelected(true), disabled: () => !selClip() },
      '-',
      { label: 'Select all clips', icon: 'several', key: 'Mod+A', action: actions.selectAll, disabled: noDoc },
      { label: 'Select from here to the end', action: () => actions.selectFrom(selClip()), disabled: () => !selClip() },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Play / pause', icon: 'play', key: 'Space', action: () => player.toggle(), disabled: noDoc },
      { label: 'Loop playback', icon: 'loop', action: () => viewer.loopBtn.click(), checked: () => player.loop, disabled: noDoc },
      '-',
      { label: 'Zoom in timeline', icon: 'zoomIn', key: '+', action: () => viewer.timeline.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out timeline', icon: 'zoomOut', key: '-', action: () => viewer.timeline.zoomStep(-1), disabled: noDoc },
      { label: 'Fit timeline', icon: 'zoomFit', key: 'Shift+Z', action: () => viewer.timeline.fit(), disabled: noDoc },
      '-',
      { label: 'Sidebar', icon: 'panelLeft', key: 'F4', action: toggleSidebar, checked: () => !document.body.classList.contains('side-collapsed') },
      { label: 'Properties panel', icon: 'panelRight', key: 'F6', action: () => toggleInspector(), checked: () => !document.body.classList.contains('insp-collapsed') },
      '-',
      { label: 'Theme', icon: 'palette', submenu: [
        { label: 'Light', checked: () => getTheme() === 'light', action: () => applyTheme('light') },
        { label: 'Dark', checked: () => getTheme() === 'dark', action: () => applyTheme('dark') },
        { label: 'Same as system', checked: () => getTheme() === 'system', action: () => applyTheme('system') },
      ] },
      { label: 'Full screen', icon: 'fullscreen', key: 'F11', action: toggleFullscreen },
    ]],
    ['Insert', [
      { label: 'Media…', icon: 'plus', key: 'Mod+I', action: actions.importDialog },
      { label: 'Text', icon: 'title', key: 'T', action: () => chooseTool('text'), disabled: noDoc },
      { label: 'Text preset', icon: 'text', disabled: noDoc, submenu: TEXT_PRESETS.map(p => ({ label: p.label, action: () => actions.addText({ preset: p }) })) },
      { label: 'Lower third', icon: 'title', disabled: noDoc, submenu: LOWER_THIRDS.map(p => ({ label: p.label, action: () => actions.addText({ preset: p }) })) },
      { label: 'Transition', icon: 'transition', disabled: () => !state.active?.cuts().length, action: () => app.showSidebar('trans') },
      { label: 'Background', icon: 'palette', action: actions.addBackground, disabled: noDoc },
      { label: 'Voice-over…', icon: 'mic', action: () => actions.recordVoice() },
      '-',
      { label: 'Subtitle at playhead', icon: 'subtitles', action: actions.addCue, disabled: noDoc },
      { label: 'Subtitles from file…', icon: 'open', action: actions.importSubtitles, disabled: noDoc },
      '-',
      { label: 'Video track', icon: 'video', action: () => actions.addTrack('video'), disabled: noDoc },
      { label: 'Text track', icon: 'title', action: () => actions.addTrack('text'), disabled: noDoc },
      { label: 'Audio track', icon: 'music', action: () => actions.addTrack('audio'), disabled: noDoc },
    ]],
    ['Clip', [
      { label: 'Split at playhead', icon: 'scissors', key: 'S', action: actions.split, disabled: noDoc },
      { label: 'Trim start to playhead', key: 'Q', action: () => actions.setInOut(null, 'in'), disabled: () => !selClip() },
      { label: 'Trim end to playhead', key: 'W', action: () => actions.setInOut(null, 'out'), disabled: () => !selClip() },
      '-',
      { label: 'Speed', icon: 'speed', submenu: speedItems(), disabled: () => !someSel(timed) },
      { label: () => (selClip()?.muted ? 'Unmute clip' : 'Mute clip'), icon: 'volumeOff', key: 'M', action: toggleMute, disabled: () => !someSel(timed) },
      { label: 'Detach audio', icon: 'detach', action: () => actions.detachAudio(oneClip()), disabled: () => oneClip()?.kind !== 'video' },
      { label: 'Remove background noise…', icon: 'wand', action: () => actions.removeNoise(oneClip()), disabled: () => !['video', 'audio'].includes(oneClip()?.kind) || !state.active.source(oneClip().sourceId)?.hasAudio },
      { label: 'Freeze frame', icon: 'snapshot', key: 'F', action: () => actions.freezeFrame(), disabled: noDoc },
      '-',
      { label: 'Fit to frame', icon: 'fitPage', action: () => fitSel('contain'), disabled: () => !someSel(framed) },
      { label: 'Fill frame', icon: 'fullscreen', action: () => fitSel('cover'), disabled: () => !someSel(framed) },
      { label: 'Crop', icon: 'crop', key: 'R', action: () => chooseTool('crop'), disabled: noDoc },
      { label: 'Rotate 90°', icon: 'rotateRight', action: rotateSel, disabled: () => !someSel(c => framed(c) || c.kind === 'text') },
      { label: 'Movement path…', icon: 'path', key: 'P', action: () => actions.editPath(), disabled: () => !oneClip() || !isVisual(oneClip()) },
      '-',
      { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: () => actions.duplicateClip(), disabled: () => !selClip() },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: () => actions.deleteSelected(false), disabled: () => !selClip() },
    ].map(i => (typeof i === 'object' && typeof i.label === 'function' ? { ...i, label: i.label() } : i))],
    ['Tools', [
      { label: 'Trim & cut…', icon: 'scissors', action: () => runTool('trim'), disabled: noDoc },
      { label: 'Compress video…', icon: 'compress', action: () => runTool('compress'), disabled: noDoc },
      { label: 'Convert format…', icon: 'film', action: () => runTool('convert'), disabled: noDoc },
      { label: 'Merge videos…', icon: 'merge', action: () => runTool('merge') },
      { label: 'Crop & resize…', icon: 'aspect', action: () => runTool('resize'), disabled: noDoc },
      { label: 'Extract, mute or replace audio…', icon: 'music', action: () => runTool('audio'), disabled: noDoc },
      { label: 'Change speed…', icon: 'speed', action: () => runTool('speed'), disabled: noDoc },
      { label: 'Add subtitles…', icon: 'subtitles', action: () => runTool('subtitles'), disabled: noDoc },
      { label: 'Create subtitles automatically…', icon: 'speech', action: () => actions.autoSubtitles(), disabled: noDoc },
      '-',
      { label: 'Video to GIF…', icon: 'gif', action: () => actions.exportPreset(EXPORT_PRESETS.find(p => p.id === 'gif')), disabled: noDoc },
      { label: 'Save frame as image', icon: 'snapshot', action: actions.saveFrame, disabled: noDoc },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Video Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}

function toggleMute() {
  const list = picked().filter(timed);
  if (!list.length) return;
  const mute = list.some(c => !c.muted);
  state.active.change(mute ? 'Mute clip' : 'Unmute clip', () => { for (const c of list) c.muted = mute; });
}
function fitSel(mode) { const list = picked().filter(framed); if (list.length) state.active.change(mode === 'contain' ? 'Fit to frame' : 'Fill frame', () => { for (const c of list) state.active.fitClip(c, mode); }); }
function rotateSel() {
  const list = picked().filter(c => c.transform);
  if (!list.length) return;
  state.active.change('Rotate', () => { for (const c of list) c.transform.rotation = ((Math.round((c.transform.rotation || 0) / 90) * 90 + 90 + 180) % 360) - 180; });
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

// ─── Toolbar ──────────────────────────────────────────────────────────────────

const TOOLBAR = [
  { id: 'sidebar', icon: 'panelLeft', tip: 'Sidebar', run: () => toggleSidebar(), mobile: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true },
  { id: 'import', icon: 'plus', tip: 'Import media', key: 'Mod+I', run: () => actions.importDialog(), always: true, label: 'Import' },
  { id: 'save', icon: 'save', tip: 'Save project', key: 'Mod+S', run: () => saveProject() },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { tool: 'select', icon: 'select', tip: 'Select', key: 'V' },
  { tool: 'razor', icon: 'scissors', tip: 'Razor: click a clip to cut it', key: 'C' },
  { tool: 'crop', icon: 'crop', tip: 'Crop', key: 'R' },
  { tool: 'text', icon: 'title', tip: 'Add text', key: 'T', label: 'Text' },
  '|',
  { id: 'split', icon: 'scissors', tip: 'Split at playhead', key: 'S', run: () => actions.split(), label: 'Split' },
  { id: 'transBtn', icon: 'transition', tip: 'Transitions', run: () => app.showSidebar('trans') },
  { id: 'subs', icon: 'subtitles', tip: 'Subtitles', run: () => runTool('subtitles') },
  { id: 'aspectBtn', icon: 'aspect', tip: 'Crop & resize', run: () => runTool('resize') },
  { id: 'speedBtn', icon: 'speed', tip: 'Change speed', run: () => runTool('speed') },
  '~',
  { id: 'compress', icon: 'compress', tip: 'Compress video', run: () => runTool('compress'), label: 'Compress' },
  { id: 'tools', icon: 'wand', tip: 'All tools', menu: () => menus().find(m => m[0] === 'Tools')[1], label: 'Tools' },
  { id: 'export', icon: 'export', tip: 'Export video', key: 'Mod+E', run: () => runTool('export'), label: 'Export', primary: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: () => toggleInspector() },
];

function buildToolbar() {
  const bar = $('#toolbar');
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only.m-first')); continue; }
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, dataset: { id: item.id || '', tool: item.tool || '' } });
    b.innerHTML = icon(item.icon, 20);
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.primary) b.classList.add('tb-primary');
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
    b.disabled = !doc && id !== 'open' && id !== 'import';
    if (tool) { const on_ = state.tool === tool; b.classList.toggle('on', on_); b.setAttribute('aria-pressed', String(on_)); }
    if (id === 'undo') b.disabled = !doc?.canUndo;
    if (id === 'redo') b.disabled = !doc?.canRedo;
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}

on('tool', updateToolbar);
on('selection', () => { if (isMobile() && state.selection && document.body.classList.contains('side-open')) { /* keep drawer */ } updateToolbar(); viewer.timeline.updateBar(); });
on('layout', () => viewer.layout());

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  $('#statusbar').replaceChildren(
    el('div.sb-group', el('span.sb-time', { id: 'sbTime' })),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group.sb-info', el('span', { id: 'sbInfo' })),
    el('div.sb-group',
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out timeline', 'data-key': '-', html: icon('zoomOut', 16), onclick: () => viewer.timeline.zoomStep(-1) }),
      el('button.icon-btn.sm', { 'data-tip': 'Fit timeline', 'data-key': 'Shift+Z', html: icon('zoomFit', 16), onclick: () => viewer.timeline.fit() }),
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in timeline', 'data-key': '+', html: icon('zoomIn', 16), onclick: () => viewer.timeline.zoomStep(1) })),
  );
}

function renderStatus() {
  const doc = state.active;
  const time = $('#sbTime'), info = $('#sbInfo');
  if (!time) return;
  if (!doc) { time.textContent = ''; info.textContent = ''; return; }
  time.textContent = `${timecode(player.time, doc.settings.fps, { frames: true })} / ${timecode(doc.duration, doc.settings.fps, { frames: true })}`;
  info.textContent = `${doc.settings.width}×${doc.settings.height} · ${doc.settings.fps} fps`;
}
on('time', () => {
  const doc = state.active;
  const time = $('#sbTime');
  if (doc && time) time.textContent = `${timecode(player.time, doc.settings.fps, { frames: true })} / ${timecode(doc.duration, doc.settings.fps, { frames: true })}`;
});

// ─── Context menus ────────────────────────────────────────────────────────────

on('clipmenu', ({ x, y, id }) => {
  const doc = state.active;
  const c = doc?.clip(id);
  if (!c) return;
  if (state.selected.length > 1) {
    showMenu([
      { label: 'Split at playhead', icon: 'scissors', key: 'S', action: actions.split },
      { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: () => actions.duplicateClip() },
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copyClip() },
      { label: 'Close gaps', icon: 'merge', action: actions.closeGapsBetween },
      '-',
      someSel(timed) ? { label: 'Speed', icon: 'speed', submenu: speedItems() } : null,
      someSel(timed) ? { label: someSel(x => timed(x) && !x.muted) ? 'Mute clip' : 'Unmute clip', icon: 'volumeOff', key: 'M', action: toggleMute } : null,
      someSel(framed) ? { label: 'Fit to frame', icon: 'fitPage', action: () => fitSel('contain') } : null,
      someSel(framed) ? { label: 'Fill frame', icon: 'fullscreen', action: () => fitSel('cover') } : null,
      '-',
      { label: 'Delete', icon: 'trash', key: 'Delete', action: () => actions.deleteSelected(false) },
      { label: 'Ripple delete', icon: 'rippleDelete', key: 'Shift+Delete', action: () => actions.deleteSelected(true) },
    ], x, y);
    return;
  }
  const media = c.kind === 'video' || c.kind === 'audio';
  showMenu([
    c.kind === 'text' ? { label: 'Edit text', icon: 'title', action: () => actions.openClip(c) } : null,
    { label: 'Split at playhead', icon: 'scissors', key: 'S', action: actions.split },
    { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: () => actions.duplicateClip(c) },
    { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copyClip() },
    isPicture(c) && (doc.clipBefore(c) || doc.clipAfter(c)) ? { label: 'Transition…', icon: 'transition', action: () => actions.editCut(doc.clipBefore(c) ? c.id : doc.clipAfter(c).id) } : null,
    isPicture(c) ? { label: c.slot ? 'Choose a picture or video…' : 'Replace media…', icon: 'image', action: () => actions.chooseMedia(c.id) } : null,
    '-',
    media ? { label: 'Speed', icon: 'speed', submenu: speedItems() } : null,
    media ? { label: c.muted ? 'Unmute clip' : 'Mute clip', icon: 'volumeOff', key: 'M', action: toggleMute } : null,
    c.kind === 'video' && doc.source(c.sourceId)?.hasAudio ? { label: 'Detach audio', icon: 'detach', action: () => actions.detachAudio(c) } : null,
    media && doc.source(c.sourceId)?.hasAudio ? { label: 'Remove background noise…', icon: 'wand', action: () => actions.removeNoise(c) } : null,
    c.kind === 'video' ? { label: 'Freeze frame', icon: 'snapshot', key: 'F', action: () => actions.freezeFrame(c) } : null,
    c.kind === 'video' || c.kind === 'image' ? { label: 'Fit to frame', icon: 'fitPage', action: () => fitSel('contain') } : null,
    c.kind === 'video' || c.kind === 'image' ? { label: 'Fill frame', icon: 'fullscreen', action: () => fitSel('cover') } : null,
    c.kind === 'video' || c.kind === 'image' ? { label: 'Crop', icon: 'crop', action: () => chooseTool('crop') } : null,
    isVisual(c) ? { label: 'Movement path…', icon: 'path', key: 'P', action: () => actions.editPath(c) } : null,
    { label: 'Select from here to the end', icon: 'several', action: () => actions.selectFrom(c) },
    '-',
    { label: 'Properties', icon: 'panelRight', action: () => actions.openClip({ ...c, kind: c.kind === 'text' ? 'x' : c.kind }) },
    { label: 'Delete', icon: 'trash', key: 'Delete', action: () => actions.deleteSelected(false) },
    { label: 'Ripple delete', icon: 'rippleDelete', key: 'Shift+Delete', action: () => actions.deleteSelected(true) },
  ], x, y);
});

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'media');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'media'); else sidebar.show(null);
}

function toggleInspector(force) {
  if (isMobile()) {
    const open = force ?? !document.body.classList.contains('insp-open');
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
  viewer?.timeline?.scheduleDecor?.();
}
onThemeChange(applyTheme);
$('#themeBtn').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));

// Sidebar splitter
(() => {
  const split = $('#sideSplitter');
  const saved = prefs('sideWidth');
  if (saved) document.documentElement.style.setProperty('--side-w', `${saved}px`);
  split.addEventListener('pointerdown', e => {
    e.preventDefault();
    split.setPointerCapture(e.pointerId);
    const panel = $('#sidePanel');
    const start = panel.getBoundingClientRect().width, sx = e.clientX;
    const mv = ev => { const w = Math.max(190, Math.min(480, start + ev.clientX - sx)); document.documentElement.style.setProperty('--side-w', `${w}px`); };
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); emit('layout'); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();

// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Playback', [['Space', 'Play / pause'], ['K', 'Pause'], ['J', 'Back 1 second'], ['L', 'Forward 1 second'], ['←', 'Previous frame'], ['→', 'Next frame'], ['Shift+←', 'Back 10 frames'], ['Shift+→', 'Forward 10 frames'], ['↑', 'Previous cut'], ['↓', 'Next cut'], ['Home', 'Go to start'], ['End', 'Go to end']]],
    ['Editing', [['S', 'Split at playhead'], ['Q', 'Trim start to playhead'], ['W', 'Trim end to playhead'], ['Delete', 'Delete clip'], ['Shift+Delete', 'Ripple delete'], ['M', 'Mute clip'], ['F', 'Freeze frame'], ['P', 'Movement path'], ['Mod+A', 'Select all clips'], ['Shift', 'Click: select several clips'], ['Mod+D', 'Duplicate'], ['Mod+C', 'Copy'], ['Mod+V', 'Paste'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Alt', 'Drag without snapping']]],
    ['Tools & project', [['V', 'Select'], ['C', 'Razor'], ['R', 'Crop'], ['T', 'Add text'], ['Escape', 'Back to Select'], ['Mod+O', 'Open'], ['Mod+I', 'Import media'], ['Mod+S', 'Save project'], ['Mod+E', 'Export video'], ['+', 'Zoom in timeline'], ['-', 'Zoom out timeline'], ['Shift+Z', 'Fit timeline'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 760, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', k.includes('+') && k.length > 1 || k === 'Delete' || k === 'Space' || k === 'Escape' || k === 'Home' || k === 'End' ? (k === 'Space' ? t('Space') : k === 'Escape' ? t('Esc') : keyLabel(k)) : k === 'Esc' ? t('Esc') : k)), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About Video Studio', width: 470, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', 'Video Studio'),
      el('p', t('A video editor that runs entirely in your browser. Your videos are opened, edited and exported on this computer and are never uploaded anywhere.')),
      el('p.muted', t('Built with WebCodecs, Mediabunny, mp4-muxer, webm-muxer, ffmpeg.wasm, ONNX Runtime and OpenAI’s Whisper model. Works offline once loaded.'))),
  });
}

// ─── Start screen ─────────────────────────────────────────────────────────────

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), kept.list()]);
  recentCache = list;
  const start = $('#start');
  if (state.active) return;
  const card = (ic, title, desc, fn, id) => el('button.start-card', { onclick: fn, dataset: { task: id } },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.slice(0, 12).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('film', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', [r.pages ? timecode(r.pages, 0) : '', new Date(r.date).toLocaleDateString()].filter(Boolean).join(' · ')),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  const lostEls = lost.map(r => el('button.recent', { title: r.name, onclick: () => restoreKept(r) },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('film', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', new Date(r.date).toLocaleString(LANG, { dateStyle: 'short', timeStyle: 'short' })),
    el('span.recent-x', { 'data-tip': 'Discard', html: icon('close', 12), onclick: async e => { e.stopPropagation(); if (await kept.discard([r])) renderStart(); } })));
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', 'Video Studio'), el('p', t('Cut, trim, merge, subtitle and convert videos. Everything happens on your computer; nothing is uploaded.')))),
    lostEls.length ? el('div.start-lost', el('div.start-h', el('span', { html: icon('undo', 16) }), el('span', t('Unsaved work from your last visit')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { if (await kept.discard(lost)) renderStart(); } }, t('Discard all'))), el('div.recent-grid', ...lostEls)) : null,
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('video', 34) }),
      el('div.sd-title', t('Drop videos, music or images here')),
      el('div.sd-sub', t('or')),
      el('div.row.center', el('button.btn.primary.lg', { onclick: openDialog }, t('Open a video…')), el('button.btn.lg', { onclick: () => newProject() }, t('Empty project'))),
      el('div.sd-keys', keyLabel('Mod+O')),
      el('div.sd-privacy', el('span', { html: icon('shield', 14) }), t('Offline · private: your files never leave this device.'), checkNote())),
    el('div.start-grid',
      card('scissors', 'Trim & cut', 'Keep the part you want, or cut a piece out', () => startTask('trim'), 'trim'),
      card('compress', 'Compress video', 'Make it small enough for e-mail and chats', () => startTask('compress'), 'compress'),
      card('film', 'Convert format', 'MP4, WebM or animated GIF', () => startTask('convert'), 'convert'),
      card('merge', 'Merge videos', 'Join several clips into one video', () => startTask('merge'), 'merge'),
      card('aspect', 'Crop & resize', '16:9, 9:16 for Reels and Shorts, 1:1, 4:5', () => startTask('resize'), 'resize'),
      card('music', 'Audio', 'Extract the sound as MP3, mute it or replace it', () => startTask('audio'), 'audio'),
      card('speed', 'Change speed', 'Slow motion down to 0.25×, time-lapse up to 4×', () => startTask('speed'), 'speed'),
      card('template', 'Templates', 'Intros, Reels, slideshows and lower thirds', () => actions.openTemplates(), 'templates'),
      card('subtitles', 'Add subtitles', 'Written automatically from the speech, imported or typed', () => startTask('subtitles'), 'subtitles')),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent files')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
  ));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = state.active ? t('Drop to add to this project. Drop on the timeline to place clips there.') : t('Drop to open'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    depth = 0; document.body.classList.remove('dragging-files');
    if (!hasFiles(e) || e.defaultPrevented) return;
    e.preventDefault();
    const files = [...e.dataTransfer.files];
    if (state.active) return importMany(files, {});
    const handles = [];
    for (const item of e.dataTransfer.items || []) {
      try { handles.push(item.getAsFileSystemHandle ? await item.getAsFileSystemHandle() : null); } catch { handles.push(null); }
    }
    openFiles(files, handles.length === files.length ? handles : []);
  });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));

/** Clip edges for ↑/↓ navigation. */
function cutPoints(doc) {
  const pts = new Set([0, doc.duration]);
  for (const c of doc.clips) { pts.add(+c.timelineStart.toFixed(4)); pts.add(+clipEnd(c).toFixed(4)); }
  return [...pts].sort((a, b) => a - b);
}

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase();
  const typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show')) return;

  if (mod && !e.altKey) {
    const handled = {
      o: () => openDialog(),
      s: () => saveProject({ as: e.shiftKey }),
      e: () => state.active && runTool('export'),
      i: () => actions.importDialog(),
      w: () => isMac && state.active && closeDoc(state.active),
    }[k];
    if (handled) { e.preventDefault(); handled(); return; }
    if (typing) return;
    if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (k === 'y') { e.preventDefault(); redo(); return; }
    if (k === 'd') { e.preventDefault(); actions.duplicateClip(); return; }
    if (k === 'a' && state.active) { e.preventDefault(); actions.selectAll(); return; }
    if (k === 'b' || k === 'k') { e.preventDefault(); actions.split(); return; }
    if (k === 'c' && selClip()) { e.preventDefault(); copyClip(); return; }
    if (k === 'x' && selClip()) { e.preventDefault(); copyClip(true); return; }
    if (k === 'v' && clipboard) { e.preventDefault(); pasteClip(); return; }
    if (k === '=' || k === '+') { e.preventDefault(); viewer.timeline.zoomStep(1); return; }
    if (k === '-') { e.preventDefault(); viewer.timeline.zoomStep(-1); return; }
  }
  if (mod && e.altKey && (k === 'n' || e.code === 'KeyN')) { e.preventDefault(); newProject(); return; }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (!isMac && e.ctrlKey && e.key === 'F4' && state.active) { e.preventDefault(); closeDoc(state.active); return; }
  if (typing || !state.active) { if (e.key === '?' && !typing) showShortcuts(); return; }
  if (mod) return;

  const doc = state.active, fps = doc.settings.fps;
  switch (e.key) {
    case ' ': e.preventDefault(); player.toggle(); return;
    case 'ArrowLeft': e.preventDefault(); player.step(e.shiftKey ? -10 : -1); return;
    case 'ArrowRight': e.preventDefault(); player.step(e.shiftKey ? 10 : 1); return;
    case 'ArrowUp': { e.preventDefault(); const p = cutPoints(doc).filter(x => x < player.time - 1 / fps / 2); player.pause(); player.seek(p.length ? p[p.length - 1] : 0); return; }
    case 'ArrowDown': { e.preventDefault(); const p = cutPoints(doc).find(x => x > player.time + 1 / fps / 2); player.pause(); player.seek(p ?? doc.duration); return; }
    case 'Home': e.preventDefault(); player.seek(0); return;
    case 'End': e.preventDefault(); player.seek(doc.duration); return;
    case 'Delete': case 'Backspace': e.preventDefault(); actions.deleteSelected(e.shiftKey); return;
    case 'Escape':
      if (state.tool !== 'select') setTool('select'); else { select(null); if (state.several) { state.several = false; emit('several'); } }
      return;
    case '?': showShortcuts(); return;
    case '+': case '=': viewer.timeline.zoomStep(1); return;
    case '-': viewer.timeline.zoomStep(-1); return;
    default:
  }
  if (e.altKey) return;
  if (e.shiftKey && k === 'z') { viewer.timeline.fit(); return; }
  if (e.shiftKey) return;
  const keys = {
    s: () => actions.split(), b: () => chooseTool('razor'), c: () => chooseTool('razor'), v: () => chooseTool('select'), r: () => chooseTool('crop'), t: () => chooseTool('text'), p: () => actions.editPath(),
    q: () => actions.setInOut(null, 'in'), w: () => actions.setInOut(null, 'out'), m: toggleMute,
    f: () => actions.freezeFrame(), k: () => player.pause(), j: () => { player.pause(); player.seek(player.time - 1); }, l: () => { player.pause(); player.seek(player.time + 1); },
  };
  if (keys[k]) { e.preventDefault(); keys[k](); }
});

document.addEventListener('paste', async e => {
  if (isTyping(e.target)) return;
  const files = [...(e.clipboardData?.files || [])].filter(f => kindOf(f));
  if (files.length) { e.preventDefault(); await importMany(files, { at: state.active ? player.time : null }); return; }
  if (clipboard && state.active) { e.preventDefault(); pasteClip(); }
});

addEventListener('beforeunload', e => {
  if (state.docs.some(d => d.dirty)) { e.preventDefault(); e.returnValue = ''; }
});

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async params => {
    const handles = params.files || [];
    if (!handles.length) return;
    const files = await Promise.all(handles.map(h => h.getFile()));
    await openFiles(files, handles);
  });
}

if ('serviceWorker' in navigator && location.protocol !== 'file:' && !navigator.webdriver) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ─── Start ────────────────────────────────────────────────────────────────────

buildMenubar();
buildToolbar();
buildStatus();
$('#mBackdrop').addEventListener('click', closeSheets);
$('#sidebar').addEventListener('click', e => {
  if (!isMobile()) return;
  if (e.target.closest('.bin-add, .text-card, .preset, .tpl')) setTimeout(closeSheets, 120);
});
activate(null);
const handedOver = handoffId();
if (handedOver) receiveHandoff(handedOver);
recent.list().then(l => { recentCache = l; });

// Expose for tests and debugging
void loadFonts().then(() => viewer.refresh());

window.videoStudio = { emit, kept, restoreKept, state, app, viewer, player, sidebar, actions, tools, ops, TEMPLATES, LOWER_THIRDS, buildTemplate, createSubtitles, openFiles, saveProject, newProject, undo, redo, runTool };

document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);

void formatBytes;

// ─── Export button (shared title-bar button; Save as PDF and Print in every app) ───
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {
    can: form => (form === 'mp3' ? state.active.clips.some(c => hasSound(c, state.active.source(c.sourceId))) : state.active.clips.length > 0),
    mp3: () => tools.quickFile(state.active, 'mp3'),
    mp4: () => tools.quickFile(state.active, 'mp4'),
    png: async () => ({ blob: await player.snapshot(), name: `${state.active.name}.png` }),
  },
  enabled: () => !!state.active,
  items: () => [
    { label: 'Export video…', icon: 'export', key: 'Mod+E', action: () => runTool('export') },
    { label: 'Export with preset', icon: 'sliders', submenu: EXPORT_PRESETS.map(p => ({ label: p.label, icon: p.icon, action: () => actions.exportPreset(p) })) },
    { label: 'Save frame as image', icon: 'snapshot', action: actions.saveFrame },
    { label: 'Export subtitles', icon: 'subtitles', disabled: () => !state.active?.subtitleTrack(), submenu: [
      { label: 'SRT', raw: true, action: () => actions.exportSubtitles('srt') },
      { label: 'WebVTT', raw: true, action: () => actions.exportSubtitles('vtt') },
    ] },
  ],
  // PDF and print: a storyboard of 12 frames across the timeline, with timecodes.
  pages: async () => {
    const doc = state.active;
    player.pause();
    const keep = player.time;
    const dur = Math.max(doc.duration, 0.04);
    const N = 12, cols = 3, rows = 4;
    const W = 1654, H = 2339, m = 90, gap = 36, head = 150; // A4 at 200 dpi
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#18181b'; g.font = '600 40px system-ui, sans-serif';
    g.fillText(doc.name, m, m + 30);
    g.fillStyle = '#71717a'; g.font = '26px system-ui, sans-serif';
    const { width: vw, height: vh, fps } = doc.settings;
    g.fillText(`${timecode(dur, fps)} · ${vw}×${vh} · ${fps} fps`, m, m + 78);
    const cw = (W - 2 * m - gap * (cols - 1)) / cols;
    const fh = cw * vh / vw;
    const ch = Math.min(fh + 46, (H - 2 * m - head - gap * (rows - 1)) / rows);
    const ready = () => new Promise(res => {
      const t0 = performance.now();
      const check = () => {
        const busy = [...player.els.values()].some(r => r.el && (r.el.seeking || r.el.readyState < 2));
        if (!busy || performance.now() - t0 > 3000) res(); else setTimeout(check, 40);
      };
      setTimeout(check, 60);
    });
    for (let i = 0; i < N; i++) {
      const tm = dur * (i + 0.5) / N;
      player.seek(tm);
      await ready();
      const blob = await player.snapshot();
      const img = await createImageBitmap(blob);
      const x = m + (i % cols) * (cw + gap), y = m + head + Math.floor(i / cols) * (ch + gap);
      const ih = Math.min(fh, ch - 46);
      const iw = ih * vw / vh;
      g.fillStyle = '#000'; g.fillRect(x, y, cw, ih);
      g.drawImage(img, x + (cw - iw) / 2, y, iw, ih);
      g.strokeStyle = '#d4d4d8'; g.lineWidth = 2; g.strokeRect(x, y, cw, ih);
      g.fillStyle = '#3f3f46'; g.font = '24px ui-monospace, monospace';
      g.fillText(`${i + 1}  ·  ${timecode(tm, fps)}`, x, y + ih + 32);
    }
    player.seek(keep);
    return { name: doc.name, images: [{ canvas: c, width: 595.28, height: 841.89 }] };
  },
});

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
{
  const then = fn => async files => { if (files.length) await openFiles(files); if (state.active?.clips.length) await fn(); };
  registerEntry({
    active: () => state.active?.clips.length,
    tasks: {
      open: openFiles,
      trim: then(() => runTool('trim')),
      compress: then(() => runTool('compress')),
      gif: then(() => tools.exportDialog('convert', { format: 'gif' })),
    },
  });
}
