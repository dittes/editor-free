// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts, start screen and
// the actions every part of the interface calls.

import { state, emit, on, setTool, setBrush, prefs, DRAW_TOOLS } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, promptDialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { registerEntry } from '../../shared/entry.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { AnimDoc, uid } from './doc.js';
import { frameStart, frameAt, snapshot, totalOf, isOn } from './render.js';
import { putKey, valueAt, EASINGS, PROPS } from './anim.js';
import { SHAPES } from './shapes.js';
import { ensureFonts } from './text.js';
import { canEncodeWebp } from '../../shared/anim/index.js';
import { Viewer } from './viewer.js';
import { Dock } from './timeline.js';
import { Sidebar, templateGrid } from './sidebar.js';
import { Inspector } from './inspector.js';
import * as tools from './tools.js';
import * as ops from './ops.js';
import * as formats from './formats.js';
import * as exporters from './exporters.js';
import * as autosave from './autosave.js';
import * as recent from './recent.js';
import { askDiscard } from '../../shared/safety.js';

const APP = 'Animation Studio';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const actions = {};
const viewer = new Viewer($('#viewer'));
const dock = new Dock($('#dock'), viewer, actions);
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), viewer, actions });
const inspector = new Inspector($('#inspector'), viewer, actions);

const app = { viewer, sidebar, actions, get doc() { return state.active; }, saveFile, addDoc, newDoc };
tools.initTools(app);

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
  viewer.stop(); viewer.stopEdit();
  state.active = doc; state.record = false;
  document.body.classList.toggle('has-doc', !!doc);
  document.body.classList.toggle('no-doc', !doc);
  setTool('select');
  dock.setDoc(doc);
  viewer.setDoc(doc);
  sidebar.setDoc(doc);
  inspector.setDoc(doc);
  if (doc) void ensureFonts(doc); else renderStart();
  renderChrome();
}

function renderChrome() {
  renderTabs();
  const doc = state.active;
  $('#docTitle').textContent = doc ? `${doc.name}${doc.dirty ? ' •' : ''}` : APP;
  document.title = doc ? `${doc.dirty ? '• ' : ''}${doc.name} – ${APP}` : (window.__seoTitle ??= document.title);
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
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New animation', 'data-key': 'Mod+Alt+N', html: icon('plus', 16), onclick: () => tools.newDialog() }));
  document.body.classList.toggle('multi-tab', state.docs.length > 1);
}

function addDoc(doc) {
  doc.release = autosave.hold(doc.id);
  state.docs.push(doc);
  let was = doc.dirty, frame = 0;
  doc.addEventListener('change', e => {
    if (doc === state.active) { if (doc.dirty !== was) renderChrome(); else { frame ||= requestAnimationFrame(() => { frame = 0; updateToolbar(); renderStatus(); }); } }
    was = doc.dirty;
    if (e.detail?.text) { doc.typing = true; autosave.schedule(doc, () => viewer.busy); }      // words count before the box is closed
    if (e.detail?.select || e.detail?.live) return;
    doc.typing = false;
    if (doc.dirty) autosave.schedule(doc, () => viewer.busy); else autosave.drop(doc.id);      // everything was undone
    scheduleRecentThumb(doc);
  });
  doc.addEventListener('saved', () => { was = doc.dirty; renderChrome(); if (doc.dirty) autosave.schedule(doc, () => viewer.busy); else autosave.drop(doc.id); });
  activate(doc);
  if (doc.dirty) autosave.schedule(doc, () => viewer.busy);
  return doc;
}
function newDoc(opts = {}) { return addDoc(new AnimDoc({ name: t('Animation'), w: 1080, h: 1080, ...opts })); }

async function closeDoc(doc, { force = false } = {}) {
  if (doc === state.active) { viewer.stop(); viewer.stopEdit(); }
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
  if (i < 0) return true;
  state.docs.splice(i, 1);
  await autosave.drop(doc.id);
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  doc.release?.();
  doc.close();
  return true;
}

// ─── Opening files ────────────────────────────────────────────────────────────

/** What a file becomes: a project, frames, a part of a video, or a picture. */
async function openFile(file, { handle = null, recentId = null, add = false } = {}) {
  const into = add ? state.active : null;
  if (formats.isVideo(file)) return tools.videoTool(file, { into });
  const p = progress('Opening…');
  try {
    if (formats.isProject(file.name)) {
      const bytes = new Uint8Array(await file.arrayBuffer()), doc = await formats.readProject(bytes, file.name);
      doc.fileHandle = handle;
      doc.recentId = await recent.remember({ id: recentId || uid('r'), name: file.name, size: bytes.length, handle, bytes: handle ? null : bytes });
      addDoc(doc); scheduleRecentThumb(doc, 300);
      return doc;
    }
    if (!formats.isPicture(file)) { toast(t('"{name}" is not a picture, a video or an animation.', { name: file.name }), { kind: 'warn', timeout: 5000 }); return null; }
    const a = await formats.animated(file), name = formats.stem(file.name);
    if (a) {
      if (a.scale < 1) toast(t('This animation is very large, so it was opened at {p} % of its size.', { p: Math.round(a.scale * 100) }), { kind: 'info', timeout: 6000 });
      if (into) return ops.addFrames(into, a, name);
      const doc = formats.docFromFrames(name, a, name);
      doc.opened = { size: file.size };
      return addDoc(doc);
    }
    const c = await formats.pictureCanvas(file), still = /^image\/(png|jpeg|webp)$/.test(file.type) && file.size < 4e6 && c.width < 4096 && c.height < 4096 ? file.slice(0, file.size, file.type) : null;
    if (into) return ops.addPicture(into, c, name, still);
    const k = Math.min(1, 1080 / Math.max(c.width, c.height)), doc = new AnimDoc({ name, w: Math.round(c.width * k), h: Math.round(c.height * k) });
    addDoc(doc);
    const l = ops.addPicture(doc, c, name, still);
    Object.assign(l, { w: doc.s.w, h: doc.s.h });
    viewer.draw(); sidebar.show('move');
    return doc;
  } catch (err) {
    console.info(err);
    toast(t('"{name}" could not be opened: {msg}', { name: file.name, msg: formats.isPicture(file) ? t('This picture could not be read.') : err.message || err }), { kind: 'error', timeout: 7000 });
    return null;
  } finally { p.done(); }
}

async function openFiles(files, handles = [], { add = false } = {}) {
  const stills = files.length > 1 && files.every(f => formats.isPicture(f) && !/gif$/i.test(f.type));
  if (stills && !add) return tools.picturesTool(files);
  for (let i = 0; i < files.length; i++) await openFile(files[i], { handle: handles[i] || null, add: add && !formats.isProject(files[i].name) });
}

const OPEN_TYPES = '.anim,image/*,video/*,.mkv';
async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('Animations, pictures and videos'), accept: { 'application/x-editorfree-animation': ['.anim'], 'image/*': ['.gif', '.png', '.apng', '.webp', '.jpg', '.jpeg', '.avif', '.bmp', '.svg'], 'video/*': ['.mp4', '.webm', '.mov', '.m4v', '.mkv'] } }] });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles.map(h => (formats.isProject(h.name) ? h : null)));
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  const files = await pick({ accept: OPEN_TYPES, multiple: true });
  if (files.length) await openFiles(files);
}

// ─── Saving ───────────────────────────────────────────────────────────────────

const fileName = name => `${formats.stem(name)}.anim`;
const MIME = 'application/x-editorfree-animation';

/** Remember which state is being written, so changes made meanwhile still count as unsaved. */
function savePoint(doc) {
  const step = doc.undoStack.at(-1);
  return () => { doc.savedStep = step; doc.dispatchEvent(new CustomEvent('saved')); };
}

async function save() {
  const doc = state.active;
  if (!doc) return false;
  viewer.stopEdit();
  if (doc.fileHandle?.createWritable) {
    try {
      const done = savePoint(doc), bytes = await formats.writeProject(doc);
      const w = await doc.fileHandle.createWritable();
      await w.write(bytes); await w.close();
      done();
      toast(t('Saved'), { kind: 'success', timeout: 1600 });
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.info(err);
    }
  }
  return saveAs();
}

async function saveAs() {
  const doc = state.active;
  if (!doc) return false;
  viewer.stopEdit();
  const done = savePoint(doc), name = fileName(doc.name);
  const make = async () => { const p = progress('Saving…'); try { return await formats.writeProject(doc); } finally { p.done(); } };
  let handle = null, bytes;
  try {
    if (window.showSaveFilePicker) {   // ask first: the picker needs the click that is still fresh
      try { handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: APP, accept: { [MIME]: ['.anim'] } }] }); }
      catch (err) { if (err.name === 'AbortError') return false; console.info(err); }
    }
    bytes = await make();
    if (handle) { const w = await handle.createWritable(); await w.write(bytes); await w.close(); toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' }); }
    else download(new Blob([bytes], { type: MIME }), name);
  } catch (err) { console.info(err); toast(t('The animation could not be saved: {msg}', { msg: err.message }), { kind: 'error', timeout: 7000 }); return false; }
  if (handle) { doc.fileHandle = handle; doc.name = handle.name; } else doc.name = name;
  done();
  doc.recentId = await recent.remember({ id: doc.recentId || uid('r'), name: doc.name, size: bytes.length, handle, bytes: handle ? null : bytes });
  scheduleRecentThumb(doc, 300);
  return true;
}

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveFile(data, name, mime = 'application/octet-stream') {
  const ext = name.split('.').pop().toLowerCase();
  if (window.showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: ext.toUpperCase(), accept: { [mime]: [`.${ext}`] } }] });
      const w = await handle.createWritable();
      await w.write(data); await w.close();
      toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' });
      return handle;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.info(err);
    }
  }
  download(new Blob([data], { type: mime }), name);
  return null;
}

// ─── Actions ──────────────────────────────────────────────────────────────────

const doc = () => state.active;
/** Tools and menus that need frames: takes the only frames layer or asks for one. */
const strip = () => { const l = doc()?.strip; if (!l) toast(t('Select a layer with frames first.'), { kind: 'info' }); return l; };

Object.assign(actions, {
  setTool(tool) { if (DRAW_TOOLS.includes(tool) && doc() && !doc().strip) ops.addDrawing(doc()); setTool(tool); },
  showPanel(tab) { sidebar.show(tab); if (isMobile()) { document.body.classList.remove('insp-open'); document.body.classList.add('side-open'); updateToolbar(); } },
  showFrames() { dock.show('frames'); },
  exportTool: (kind = null) => tools.exportTool(kind),
  sizeTool: () => tools.sizeTool(), cropTool: () => tools.cropTool(), stagger: () => tools.staggerTool(),
  /** Add something from a file to the open animation, or open it when there is none. */
  async importFile(kind = null) { const files = await pick({ accept: kind === 'image' ? 'image/*' : 'image/gif,image/webp,image/png,video/*,image/*', multiple: true }); if (files.length) await openFiles(files, [], { add: !!doc() }); },
  async replacePicture() {
    const [f] = await pick({ accept: 'image/*' }), d = doc(), l = d?.active;
    if (!f || l?.type !== 'image') return;
    try { const c = await formats.pictureCanvas(f); d.change('Replace picture', s => { const q = s.layers.find(x => x.id === l.id); q.asset = d.addAsset(c); q.h = q.w * c.height / c.width; q.name = formats.stem(f.name); }); } catch (err) { console.info(err); toast(t('This picture could not be read.'), { kind: 'error' }); }
  },
  async framePictures() { const files = await pick({ accept: 'image/*', multiple: true }); if (!files.length || !strip()) return; const out = []; for (const f of files) { try { out.push(await formats.pictureCanvas(f)); } catch (err) { console.info(f.name, err.message); } } if (out.length) ops.insertPictures(doc(), out); else toast(t('This picture could not be read.'), { kind: 'error' }); },
  frameDelay() { if (strip()) return tools.delayTool(); return null; },
  frameAdd(copy = false) { if (strip()) { ops.addFrame(doc(), { copy }); dock.show('frames'); } },
  drawTask() { const d = doc() || newDoc({ name: t('Flip book'), w: 800, h: 600, dur: 1000 }); if (!d.strip) ops.addDrawing(d); dock.show('frames'); setTool('brush'); return d; },
  async rename(l) { const v = await promptDialog('Rename layer', 'Name', ops.layerName(l)); if (v?.trim()) doc().change('Rename layer', s => { const q = s.layers.find(x => x.id === l.id); if (q) q.name = v.trim(); }); },
  stepFrame(dir) {
    const d = doc();
    if (!d) return;
    viewer.stop();
    const list = d.times(), at = d.t;
    const next = dir > 0 ? list.find(f => f.t > at + 0.5) : [...list].reverse().find(f => f.t < at - 0.5);
    d.seek(next ? next.t : dir > 0 ? 0 : list.at(-1).t);
    if (state.dock === 'frames' && d.strip && isOn(d.strip, d.t, d.s.dur)) ops.choose(d, [d.strip.frames[frameAt(d.strip, d.t - d.strip.start)].id]);
  },
  /** Play only the part of the layer that shows the chosen movement. */
  previewLayer(way) {
    const d = doc(), l = d?.selected[0];
    if (!l) return;
    viewer.stop();
    const from = way === 'out' && l.anim.out ? Math.max(l.start, l.end - l.anim.out.dur - 300) : l.start;
    viewer.play(from);
  },
  toggleKey(l, prop) {
    const d = doc(), rel = d.t - l.start;
    if (rel < -1 || d.t > l.end + 1) { toast(t('Move the playhead to where the layer is visible.'), { kind: 'info' }); return; }
    d.change('Keyframe', s => {
      const q = s.layers.find(x => x.id === l.id), k = q.keys[prop] || [], i = k.findIndex(x => Math.abs(x.t - rel) < 1);
      if (i >= 0) { const v = k[i].v; k.splice(i, 1); if (!k.length) q[prop] = v; d.key = null; } else { putKey(q, prop, Math.max(0, rel), structuredClone(valueAt(q, prop, rel) ?? 1)); d.key = { layer: q.id, prop, t: Math.max(0, rel) }; }
    });
    if (state.dock !== 'timeline') dock.show('timeline');
  },
  clearKeys(l, prop = null) { const d = doc(); d.change('Remove keyframes', s => { const q = s.layers.find(x => x.id === l.id); for (const p of prop ? [prop] : Object.keys(q.keys)) { if (q.keys[p]?.length) q[p] = structuredClone(valueAt(q, p, Math.max(0, d.t - q.start))); delete q.keys[p]; } }); },
  deleteKey() { const d = doc(), k = d?.key; if (!k) return false; d.change('Delete keyframe', s => { const q = s.layers.find(x => x.id === k.layer), list = q.keys[k.prop], i = list.findIndex(x => Math.abs(x.t - k.t) < 1); const [gone] = list.splice(i, 1); if (!list.length) { q[k.prop] = gone.v; delete q.keys[k.prop]; } }); return true; },
  remove() { const d = doc(); if (!d) return; if (actions.deleteKey()) return; if (state.dock === 'frames' && d.strip && (DRAW_TOOLS.includes(state.tool) || d.pick?.layer === d.strip.id && d.pick.ids.size && document.activeElement !== viewer.root)) { ops.deleteFrames(d); return; } if (d.selected.length === 1 && d.s.layers.length === 1 && d.strip) { ops.deleteFrames(d); return; } ops.remove(d); },
  split() { if (doc() && !ops.split(doc())) toast(t('Select a layer and move the playhead into it first.'), { kind: 'info' }); },
  useTemplate(q) { const d = q.build(); d.savedStep = null; addDoc(d); d.seek(Math.min(d.s.dur * 0.55, d.s.dur)); viewer.play(0); return d; },
  mergeSame() { if (!strip()) return; const n = ops.mergeSame(doc()); toast(n ? t('{n} frames removed', { n }) : t('There are no duplicate frames.'), { kind: n ? 'success' : 'info' }); },
  frameItems() {
    const d = doc(), many = ops.picked(d).length > 1, none = !d.strip;
    return [
      { label: 'New empty frame', icon: 'framePlus', key: 'N', action: () => ops.addFrame(d), disabled: none },
      { label: 'Duplicate frame', icon: 'duplicate', key: 'Mod+D', action: () => ops.addFrame(d, { copy: true }), disabled: none },
      { label: 'Add pictures as frames…', icon: 'image', action: actions.framePictures, disabled: none },
      { label: 'Delete frames', icon: 'trash', key: 'Delete', action: () => ops.deleteFrames(d), disabled: none },
      { label: 'Keep only these frames', action: () => ops.keepFrames(d), disabled: none || !many },
      '-',
      { label: 'Frame duration…', icon: 'timer', action: actions.frameDelay, disabled: none },
      { label: 'Twice as fast', icon: 'speed', action: () => ops.speed(d, 2), disabled: none },
      { label: 'Half as fast', action: () => ops.speed(d, 0.5), disabled: none },
      '-',
      { label: 'Reverse', icon: 'reverse', action: () => ops.reverseFrames(d), disabled: none },
      { label: 'Boomerang', icon: 'boomerang', action: () => ops.boomerang(d), disabled: none },
      { label: 'Remove every second frame', action: () => ops.thin(d, 2), disabled: none },
      { label: 'Remove duplicate frames', action: actions.mergeSame, disabled: none },
      '-',
      { label: 'Select all frames', key: 'Mod+A', action: () => ops.choose(d, d.strip.frames.map(f => f.id)), disabled: none },
    ];
  },
  keyItems() {
    const d = doc(), k = d.key, l = d.layer(k.layer), q = l.keys[k.prop].find(x => Math.abs(x.t - k.t) < 1);
    return [{ header: 'Way to the next keyframe' }, ...EASINGS.map(([id, label]) => ({ label, checked: q?.e === id, action: () => d.change('Change easing', s => { s.layers.find(x => x.id === k.layer).keys[k.prop].find(x => Math.abs(x.t - k.t) < 1).e = id; }) })), '-', { label: 'Delete keyframe', icon: 'trash', action: () => actions.deleteKey() }];
  },
  layerItems() {
    const d = doc(), l = () => d.active, none = () => !d.sel.length;
    return [
      { label: 'Edit text', icon: 'textT', action: () => viewer.editText(l()), disabled: () => l()?.type !== 'text' },
      { label: 'Rename layer…', icon: 'editText', action: () => actions.rename(l()), disabled: () => !l() },
      { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: () => ops.duplicate(d), disabled: none },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: () => ops.remove(d), disabled: none },
      { label: 'Split at the playhead', icon: 'splitClip', key: 'S', action: actions.split, disabled: none },
      '-',
      { label: 'Bring to front', icon: 'bringFront', key: 'Mod+Shift+]', action: () => ops.reorder(d, 99), disabled: none },
      { label: 'Bring forward', key: 'Mod+]', action: () => ops.reorder(d, 1), disabled: none },
      { label: 'Send backward', key: 'Mod+[', action: () => ops.reorder(d, -1), disabled: none },
      { label: 'Send to back', icon: 'sendBack', key: 'Mod+Shift+[', action: () => ops.reorder(d, -99), disabled: none },
      '-',
      { label: 'Keyframe at the playhead', icon: 'diamond', disabled: () => !l(), submenu: l() ? PROPS.filter(([p]) => p !== 'draw' || l().type === 'shape').filter(([p]) => p !== 'fill' || /text|shape/.test(l().type)).map(([p, label]) => ({ label, action: () => actions.toggleKey(l(), p) })) : [] },
      { label: 'Movements…', icon: 'sparkles', action: () => actions.showPanel('move'), disabled: none },
    ];
  },
});
on('newdrawing', () => { ops.addDrawing(doc()); dock.show('frames'); });
on('tool', ({ tool }) => { document.body.classList.toggle('drawing', DRAW_TOOLS.includes(tool)); if (DRAW_TOOLS.includes(tool) && state.dock !== 'frames' && doc()) dock.show('frames'); viewer.draw(); });

// ─── Clipboard ────────────────────────────────────────────────────────────────

let clip = null;    // { layers, assets, mark }
function copyLayers(cut = false) {
  const d = doc();
  if (!d?.sel.length) return;
  const layers = structuredClone(d.selected), assets = new Map();
  for (const l of layers) for (const id of [l.asset, ...(l.frames || []).map(f => f.asset)]) if (id) assets.set(id, d.assets.get(id));
  clip = { layers, assets, mark: `editorfree-animation-${uid()}` };
  navigator.clipboard?.writeText(clip.mark).catch(() => {});
  if (cut) ops.remove(d);
  toast(t('Copied'), { kind: 'success', timeout: 1200 });
}
function pasteLayers() {
  const d = doc();
  if (!d || !clip) return;
  for (const [id, a] of clip.assets) d.assets.set(id, a);
  d.change('Paste', s => { const made = structuredClone(clip.layers).map(l => { l.id = uid('l'); ops.shift(l, 16, 16); l.start = Math.min(l.start, Math.max(0, s.dur - 100)); l.end = Math.min(l.end, s.dur); return l; }); s.layers.push(...made); d.sel = made.map(l => l.id); });
}

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() { viewer.stopEdit(); if (viewer.act) return; const label = doc()?.undo(); if (label) status(t('Undo: {what}', { what: t(label) })); }
function redo() { viewer.stopEdit(); if (viewer.act) return; const label = doc()?.redo(); if (label) status(t('Redo: {what}', { what: t(label) })); }

let statusTimer = 0;
function status(text) {
  const s = $('#statusMsg');
  if (!s) return;
  s.textContent = text;
  s.classList.add('show');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => s.classList.remove('show'), 2500);
}

// ─── Menus ────────────────────────────────────────────────────────────────────

const noDoc = () => !state.active;

let webpOk = true;   // Safari cannot write WebP
canEncodeWebp().then(ok => { webpOk = ok; });

function exportItems() {
  return [
    { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => tools.exportTool(), disabled: noDoc },
    '-',
    ...[['gif', 'Animated GIF…', 'gif'], ['webp', 'Animated WebP…', 'gif'], ['apng', 'Animated PNG…', 'gif'], ['mp4', 'MP4 video…', 'film'], ['webm', 'WebM video…', 'film'], ['sticker', 'Sticker or emoji…', 'heart'], ['zip', 'Frames as PNG (ZIP)…', 'zip'], ['sheet', 'Sprite sheet…', 'grid']].filter(([id]) => id !== 'webp' || webpOk).map(([id, label, ic]) => ({ label, icon: ic, action: () => tools.exportTool(id), disabled: noDoc })),
    { label: 'This picture as PNG', icon: 'image', action: () => tools.saveStill(), disabled: noDoc },
  ];
}

function menus() {
  const d = state.active, need = fn => () => { if (doc()) fn(doc()); };
  return [
    ['File', [
      { label: 'New animation…', icon: 'filePlus', key: 'Mod+Alt+N', action: () => tools.newDialog() },
      { label: 'New from template…', icon: 'template', action: templateDialog },
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      { label: 'Add picture, GIF or video…', icon: 'image', action: () => actions.importFile(), disabled: noDoc },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as…', key: 'Mod+Shift+S', action: saveAs, disabled: noDoc },
      { label: 'Export', icon: 'exportFile', disabled: noDoc, submenu: exportItems() },
      ...pdfPrintItems(),
      '-',
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      { label: 'Cut', key: 'Mod+X', action: () => copyLayers(true), disabled: () => !d?.sel.length },
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copyLayers(), disabled: () => !d?.sel.length },
      { label: 'Paste', key: 'Mod+V', action: pasteLayers, disabled: () => !d || !clip },
      { label: 'Select all', icon: 'selectAll', key: 'Mod+A', action: need(q => q.select(q.s.layers.filter(l => !l.locked).map(l => l.id))), disabled: noDoc },
      '-',
      { label: 'Change size…', icon: 'resize', action: actions.sizeTool, disabled: noDoc },
      { label: 'Crop…', icon: 'crop', action: actions.cropTool, disabled: noDoc },
      { label: 'Rotate right', icon: 'rotateRight', action: need(q => { ops.rotateAll(q, 1); viewer.fit(); }), disabled: noDoc },
      { label: 'Rotate left', icon: 'rotateLeft', action: need(q => { ops.rotateAll(q, -1); viewer.fit(); }), disabled: noDoc },
      { label: 'Flip horizontally', icon: 'flipH', action: need(q => ops.flipAll(q, 'x')), disabled: noDoc },
      { label: 'Flip vertically', icon: 'flipV', action: need(q => ops.flipAll(q, 'y')), disabled: noDoc },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Actual size', key: 'Mod+0', action: () => viewer.zoomTo(1), disabled: noDoc },
      { label: 'Fit to window', icon: 'fitPage', key: 'Mod+1', action: () => viewer.fit(), disabled: noDoc, checked: () => !!viewer.view.fit },
      '-',
      { label: 'Snap to edges and centres', icon: 'magnet', checked: () => state.snap, action: () => { state.snap = !state.snap; prefs('snap', state.snap); } },
      { label: 'Show neighbouring frames while drawing', icon: 'onion', checked: () => state.onion, action: () => { state.onion = !state.onion; prefs('onion', state.onion); emit('onion'); viewer.draw(); } },
      '-',
      { label: 'Sidebar', icon: 'panelLeft', key: 'F4', action: toggleSidebar, checked: () => !document.body.classList.contains('side-collapsed') },
      { label: 'Properties panel', icon: 'panelRight', key: 'F6', action: toggleInspector, checked: () => !document.body.classList.contains('insp-collapsed') },
      { label: 'Theme', icon: 'palette', submenu: [
        { label: 'Light', checked: () => getTheme() === 'light', action: () => applyTheme('light') },
        { label: 'Dark', checked: () => getTheme() === 'dark', action: () => applyTheme('dark') },
        { label: 'Same as system', checked: () => getTheme() === 'system', action: () => applyTheme('system') },
      ] },
      { label: 'Full screen', icon: 'fullscreen', key: 'F11', action: toggleFullscreen },
    ]],
    ['Layer', d ? [
      { label: 'Text', icon: 'textT', key: 'T', action: () => viewer.editText(ops.addText(d)) },
      { label: 'Shape', icon: 'shapes', submenu: shapeItems() },
      { label: 'Drawing', icon: 'brush', action: actions.drawTask },
      '-', ...actions.layerItems(),
    ] : [{ label: 'Open an animation first', disabled: true }]],
    ['Frames', d ? actions.frameItems() : [{ label: 'Open an animation first', disabled: true }]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'How movement works', icon: 'sparkles', action: showTips },
      { label: 'About Animation Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}
const shapeItems = () => Object.entries(SHAPES).map(([id, s]) => ({ label: s.name, action: () => ops.addShape(doc(), id) }));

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
  { id: 'sidebar', icon: 'plus', tip: 'Add', run: () => toggleSidebar(), mobile: true },
  { id: 'inspector', icon: 'sliders', tip: 'Properties', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'new', icon: 'filePlus', tip: 'New animation', key: 'Mod+Alt+N', run: () => tools.newDialog(), always: true },
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { tool: 'select', icon: 'select', tip: 'Select and move', key: 'V' },
  { tool: 'hand', icon: 'hand', tip: 'Move the canvas (or hold Space)', key: 'H' },
  '|',
  { id: 'text', icon: 'textT', tip: 'Add text', key: 'T', label: 'Text', run: () => viewer.editText(ops.addText(doc())) },
  { id: 'shape', icon: 'shapes', tip: 'Add shape', menu: shapeItems, label: 'Shape' },
  { id: 'picture', icon: 'image', tip: 'Add picture, GIF or video', run: () => actions.importFile(), label: 'Picture' },
  '|',
  { tool: 'brush', icon: 'brush', tip: 'Draw frame by frame', key: 'B', label: 'Draw' },
  { tool: 'eraser', icon: 'eraser', tip: 'Eraser', key: 'E' },
  { tool: 'fill', icon: 'fill', tip: 'Fill area', key: 'G' },
  '~',
  { id: 'crop', icon: 'crop', tip: 'Crop', run: () => actions.cropTool() },
  { id: 'size', icon: 'resize', tip: 'Change size', run: () => actions.sizeTool() },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: toggleInspector },
];

function buildToolbar() {
  const bar = $('#toolbar'), nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only.m-first')); continue; }
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, 'aria-label': t(item.tip), dataset: { id: item.id || '', tool: item.tool || '', always: item.always ? '1' : '' } });
    b.innerHTML = icon(item.icon, 20);
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    const open = item.menu || item.drop;
    if (open) { b.classList.add('has-menu'); b.append(el('span.tb-caret', { html: icon('chevronDown', 10) })); b.dataset.menuTrigger = ''; }
    b.addEventListener('click', e => {
      if (!state.active && !item.always && !item.mobile) return;
      if (item.menu || (item.drop && (e.target.closest('.tb-caret') || state.tool === item.tool))) { const r = b.getBoundingClientRect(); showMenu(open(), r.left, r.bottom + 4); return; }
      if (item.tool) actions.setTool(item.tool);
      else item.run?.();
    });
    nodes.push(b);
  }
  bar.replaceChildren(...nodes);
  updateToolbar();
}

function updateToolbar() {
  const d = state.active;
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const { tool, id } = b.dataset;
    b.disabled = !d && !b.dataset.always;
    if (tool) { const on_ = state.tool === tool; b.classList.toggle('on', on_); b.setAttribute('aria-pressed', String(on_)); }
    if (id === 'undo') b.disabled = !d?.canUndo;
    if (id === 'redo') b.disabled = !d?.canRedo;
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !!d && !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}

for (const n of ['tool', 'record']) on(n, () => updateToolbar());
on('zoom', () => renderZoom());
on('layout', () => viewer.resize());

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const bar = $('#statusbar');
  const zoomSel = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' });
  zoomSel.addEventListener('click', () => {
    const r = zoomSel.getBoundingClientRect();
    showMenu([
      { label: 'Fit to window', icon: 'fitPage', action: () => viewer.fit(), checked: !!viewer.view.fit },
      '-',
      ...[0.25, 0.5, 1, 2, 4, 8].map(z => ({ label: `${Math.round(z * 100)} %`, raw: true, action: () => viewer.zoomTo(z), checked: Math.abs(viewer.view.z - z) < 0.005 })),
    ], r.left, r.top - 8 - 260);
  });
  bar.replaceChildren(
    el('div.sb-group.sb-info', { id: 'sbInfo' }),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group',
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', 'aria-label': t('Zoom out'), html: icon('zoomOut', 16), onclick: () => viewer.zoomStep(-1) }),
      zoomSel,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', 'aria-label': t('Zoom in'), html: icon('zoomIn', 16), onclick: () => viewer.zoomStep(1) }),
      el('button.icon-btn.sm', { 'data-tip': 'Fit to window', 'data-key': 'Mod+1', 'aria-label': t('Fit to window'), html: icon('fitPage', 16), onclick: () => viewer.fit() })),
  );
}

function renderStatus() {
  const d = state.active, info = $('#sbInfo');
  if (!info) return;
  if (!d) { info.textContent = ''; return; }
  const n = d.strip?.frames.length;
  info.textContent = `${d.s.w} × ${d.s.h}${isMobile() ? '' : ' px'} · ${+(d.s.dur / 1000).toFixed(2)} s${d.smooth && !isMobile() ? ` · ${d.s.fps} fps` : n > 1 ? ` · ${t('{n} frames', { n })}` : ''}`;
  renderZoom();
}

function renderZoom() {
  const z = $('#zoomVal');
  if (!z) return;
  z.textContent = state.active ? `${Math.round(viewer.view.z * 100)} %` : '';
}

on('canvasmenu', ({ x, y, layer }) => {
  const d = doc();
  showMenu(layer ? actions.layerItems() : [
    { label: 'Paste', key: 'Mod+V', action: pasteLayers, disabled: () => !clip },
    { label: 'Add text', icon: 'textT', action: () => viewer.editText(ops.addText(d)) },
    { label: 'Add picture, GIF or video…', icon: 'image', action: () => actions.importFile() },
    '-',
    { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !d.canUndo },
    { label: 'Fit to window', icon: 'fitPage', key: 'Mod+1', action: () => viewer.fit() },
  ], x, y);
});

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.last || 'add');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.last || 'add'); else sidebar.show(null);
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
  viewer.accent = null;
  viewer.draw();
  emit('theme');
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
    const mv = ev => { const w = Math.max(220, Math.min(420, start + ev.clientX - sx)); document.documentElement.style.setProperty('--side-w', `${w}px`); };
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); emit('layout'); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();

// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Playing', [['Space', 'Play or pause'], [',', 'Previous frame'], ['.', 'Next frame'], ['Home', 'To the start'], ['End', 'To the end']]],
    ['Tools', [['V', 'Select and move'], ['H', 'Move the canvas'], ['T', 'Add text'], ['B', 'Brush'], ['E', 'Eraser'], ['G', 'Fill area'], ['[  ]', 'Smaller or larger brush'], ['O', 'Show neighbouring frames']]],
    ['Editing', [['K', 'Keyframe for the position'], ['S', 'Split at the playhead'], ['N', 'New empty frame'], ['Mod+D', 'Duplicate'], ['Shift', 'Move straight, turn in steps'], ['Alt', 'Drag a copy'], ['Mod+E', 'Export…'], ['Delete', 'Delete']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 780, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', keyLabel(k))), el('dd', t(d))]))))),
  });
}

function showTips() {
  const tip = (ic, title, text) => el('div.tip-row', el('span', { html: icon(ic, 22) }), el('div', el('strong', t(title)), el('span', t(text))));
  dialog({
    title: 'How movement works', width: 540, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.tips',
      tip('sparkles', 'Ready-made movements', 'Select a layer and choose how it appears, what it does while it is visible and how it leaves.'),
      tip('diamondFill', 'Your own movement', 'Turn on Record movement, move the playhead, then drag the layer. Every position is stored as a keyframe.'),
      tip('film', 'Frame by frame', 'Draw on a frame, add the next one and draw again. The frames before and after shine through.'),
      tip('loop', 'Smooth loops', 'Movements while visible always fit a whole number of times, so the loop has no jump.')),
  });
}

function showAbout() {
  dialog({
    title: 'About Animation Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', APP),
      el('p', t('Makes GIFs, stickers and short animations entirely in your browser. Your files stay on this computer and are never uploaded anywhere.')),
      el('p.muted', t('Built with Mediabunny, fflate, pdf-lib and Phosphor icons. Works offline once loaded.'))),
  });
}
function templateDialog() { return dialog({ title: 'Templates', width: 760, buttons: [{ label: 'Close', value: null }], body: templateGrid(q => { document.querySelector('.backdrop .dlg-x')?.click(); actions.useTemplate(q); }) }); }

// ─── Start screen & recent files ──────────────────────────────────────────────

let recentCache = [];

function recentMenuItems() {
  return recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'file', action: () => openRecent(r) }));
}

async function openRecent(r) {
  try {
    if (r.handle) {
      if ((await r.handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
        const res = await r.handle.requestPermission?.({ mode: 'readwrite' });
        if (res !== 'granted' && (await r.handle.requestPermission?.({ mode: 'read' })) !== 'granted') return;
      }
      return openFile(await r.handle.getFile(), { handle: r.handle, recentId: r.id });
    }
    if (r.bytes) return openFile(new File([r.bytes], r.name), { recentId: r.id });
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  } catch (err) {
    console.info(err);
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  }
}

const thumbTimers = new Map();
function scheduleRecentThumb(d, delay = 2500) {
  clearTimeout(thumbTimers.get(d.id));
  thumbTimers.set(d.id, setTimeout(() => {
    if (d.closed || !d.s.layers.length || viewer.busy) return;
    const c = snapshot(d, d.s.dur * 0.55, Math.min(1, 260 / Math.max(d.s.w, d.s.h)));
    d.thumb = c.toDataURL('image/png');
    if (d.recentId) recent.setThumb(d.recentId, d.thumb, 1);
  }, delay));
}

async function restore(r) {
  const p = progress('Opening…');
  try {
    const d = await formats.readProject(new Uint8Array(r.bytes), r.name);
    d.savedStep = null;           // still unsaved
    d.id = r.id;                  // the copy stays until a new one replaces it
    addDoc(d);
    autosave.schedule(d, () => viewer.busy, 500);
  } catch (err) { console.info(err); toast(t('"{name}" could not be opened: {msg}', { name: r.name, msg: err.message }), { kind: 'error' }); } finally { p.done(); }
}

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), autosave.list()]);
  recentCache = list;
  const start = $('#start');
  if (state.active) return;
  const card = (ic, title, desc, fn, id) => el('button.start-card', { onclick: fn, dataset: { task: id } },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const tile = (r, open, forget) => el('button.recent', { title: r.name, onclick: open },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('film', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', new Date(r.date).toLocaleDateString()),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await forget(); renderStart(); } }));
  const choose = async (accept, multiple = false) => pick({ accept, multiple });
  start.replaceChildren(el('div.start-inner', ...[
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP), el('p', t('Make GIFs, stickers and short animations. Nothing is uploaded.')))),
    lost.length ? el('div.start-lost', el('div.start-h', el('span', { html: icon('undo', 16) }), el('span', t('Unsaved animations from your last visit')), el('div.grow'), el('button.link-btn', { onclick: async () => { if (await askDiscard(lost.map(r => r.name))) { for (const r of lost) await autosave.drop(r.id); renderStart(); } } }, t('Discard all'))), el('div.recent-grid', ...lost.map(r => tile(r, () => restore(r), async () => { if (await askDiscard([r.name])) await autosave.drop(r.id); })))) : null,
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('film', 34) }),
      el('div.sd-title', t('Start with an empty canvas or drop a file here')),
      el('div.sd-sub', t('GIF, WebP, PNG, JPG, SVG, MP4, WebM, MOV and more')),
      el('div.row.center',
        el('button.btn.primary.lg', { id: 'startNew', onclick: () => newDoc() }, t('New animation')),
        el('button.btn.lg', { onclick: openDialog }, t('Open…'))),
      el('div.sd-keys', `${keyLabel('Mod+Alt+N')} · ${keyLabel('Mod+O')}`)),
    el('div.start-grid',
      card('gif', 'Edit a GIF', 'Cut, crop, change speed, add text', async () => { const [f] = await choose('image/gif,image/webp,image/png,.apng'); if (f) openFile(f); }, 'gif'),
      card('film', 'Video to GIF', 'Choose a part and turn it into a GIF', async () => { const [f] = await choose('video/*,.mkv'); if (f) tools.videoTool(f); }, 'video'),
      card('images', 'Pictures to GIF', 'Photos or drawings one after the other', async () => { const f = await choose('image/*', true); if (f.length) tools.picturesTool(f); }, 'pictures'),
      card('compress', 'Make a GIF smaller', 'Reach a file size in KB or MB', async () => { const [f] = await choose('image/gif,image/webp,image/png,.apng'); const d = f && await openFile(f); if (d) tools.exportTool('gif'); }, 'compress'),
      card('textT', 'Animate text', 'Typewriter, waves, popping letters', () => { const d = newDoc({ name: t('Animated text'), w: 1080, h: 1080 }); const l = ops.addText(d, { text: t('Your text'), size: 170, anim: { in: { id: 'lettersPop', dur: 900 }, out: null, loop: { id: 'wave', period: 1500, amt: 1 } } }); d.savedStep = d.undoStack.at(-1); d.seek(1500); viewer.editText(l); }, 'text'),
      card('heart', 'Make a sticker', 'For WhatsApp, Telegram and Discord', () => { newDoc({ name: t('Sticker'), w: 512, h: 512, dur: 2000, bg: null }); }, 'sticker'),
      card('brush', 'Draw frame by frame', 'A flip book with see-through frames', () => actions.drawTask(), 'draw'),
      card('sparkles', 'Move a picture', 'Let a logo or photo pop, float or spin', async () => { const [f] = await choose('image/*'); if (f) openFile(f); }, 'picture')),
    el('div.start-tp', el('div.start-h', t('Templates')), templateGrid(actions.useTemplate)),
    el('p.start-privacy', el('span', { html: icon('shield', 15) }), el('strong', t('Offline · private')), el('span.sep', '·'), t('Your files never leave this device: no upload, no account, works offline.'), checkNote()),
    recentCache.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent animations')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentCache.slice(0, 12).map(r => tile(r, () => openRecent(r), () => recent.forget(r.id))))) : null,
  ].filter(Boolean)));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = t('Drop pictures, GIFs or videos to add them, or a project to open it'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    depth = 0; document.body.classList.remove('dragging-files');
    if (!hasFiles(e) || e.defaultPrevented) return;
    e.preventDefault();
    const files = [...e.dataTransfer.files];
    const handles = await Promise.all([...e.dataTransfer.items || []].map(item => item.getAsFileSystemHandle?.().catch(() => null) ?? null));
    openFiles(files, files.map((f, i) => (handles.length === files.length && formats.isProject(f.name) ? handles[i] : null)), { add: !!state.active });
  });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(TEXTAREA|SELECT)$/.test(n.tagName) || (n.tagName === 'INPUT' && !/^(range|checkbox|radio|color)$/.test(n.type)));
const inFrames = () => state.dock === 'frames' && !!doc()?.strip;

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase(), typing = isTyping(e.target), d = state.active, s = e.shiftKey;
  if (document.querySelector('.backdrop.show')) return;
  if (mod && e.altKey) { if (e.code === 'KeyN') { e.preventDefault(); tools.newDialog(); } return; }
  if (mod) {
    const always = { o: openDialog, s: () => (s ? saveAs() : save()), w: isMac && d ? () => closeDoc(d) : null }[k];
    if (always) { e.preventDefault(); always(); return; }
    if (typing || !d) return;
    const run = {
      e: () => tools.exportTool(), z: s ? redo : undo, y: redo, d: () => (inFrames() && (d.pick || DRAW_TOOLS.includes(state.tool)) ? ops.addFrame(d, { copy: true }) : ops.duplicate(d)),
      a: () => (inFrames() ? ops.choose(d, d.strip.frames.map(f => f.id)) : d.select(d.s.layers.filter(l => !l.locked).map(l => l.id))),
      c: () => copyLayers(), x: () => copyLayers(true), '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1), 0: () => viewer.zoomTo(1), 1: () => viewer.fit(),
      ']': () => ops.reorder(d, 1), '[': () => ops.reorder(d, -1), '}': () => ops.reorder(d, 99), '{': () => ops.reorder(d, -99),
    }[k];
    if (run) { e.preventDefault(); run(); } else if (!isMac && e.key === 'F4') { e.preventDefault(); closeDoc(d); }
    return;
  }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (typing) return;
  if (e.key === '?') { showShortcuts(); return; }
  if (!d) return;
  if (e.key === ' ') { if (e.target.tagName === 'BUTTON' && !e.target.closest('#dock,#toolbar')) return; e.preventDefault(); if (!e.repeat) { spaceAt = performance.now(); viewer.space = true; viewer.cursor(); } return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); actions.remove(); return; }
  if (e.key === 'Escape') { if (viewer.act) viewer.cancelAct(); else if (state.playing) viewer.stop(); else if (state.tool !== 'select') setTool('select'); else d.select([]); return; }
  if (e.key === 'Home') { e.preventDefault(); viewer.stop(); d.seek(0); return; }
  if (e.key === 'End') { e.preventDefault(); viewer.stop(); d.seek(d.s.dur); return; }
  const a = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (a) {
    if (e.target.closest?.('input,[role=tablist],.menu')) return;
    e.preventDefault();
    if (state.dock === 'frames' && a[0] && (DRAW_TOOLS.includes(state.tool) || !d.sel.length || document.activeElement !== viewer.root)) { actions.stepFrame(a[0]); return; }
    if (!d.sel.length) { if (a[0]) actions.stepFrame(a[0]); return; }
    const n = s ? 10 : 1, time = d.t;
    ops.each(d, 'Move', l => { if (l.locked) return; const v = valueAt(l, 'pos', time - l.start), to = [v[0] + a[0] * n, v[1] + a[1] * n]; if (l.keys.pos?.length || state.record) putKey(l, 'pos', Math.max(0, time - l.start), to); else l.pos = to; }, { merge: 'nudge' });
    return;
  }
  if (e.altKey) return;
  const map = {
    v: 'select', h: 'hand', b: 'brush', e: 'eraser', g: 'fill', t: () => { e.preventDefault(); viewer.editText(ops.addText(d)); }, ',': () => actions.stepFrame(-1), '.': () => actions.stepFrame(1), s: actions.split,
    n: () => { if (d.strip) ops.addFrame(d); }, k: () => { if (d.active) actions.toggleKey(d.active, 'pos'); }, o: () => { state.onion = !state.onion; prefs('onion', state.onion); emit('onion'); viewer.draw(); },
    '[': () => setBrush({ size: Math.max(1, Math.min(state.brush.size - 1, Math.round(state.brush.size / 1.15))) }), ']': () => setBrush({ size: Math.min(120, Math.max(state.brush.size + 1, Math.round(state.brush.size * 1.15))) }),
  }[k];
  if (typeof map === 'string') actions.setTool(map); else map?.();
});

// A short press of Space plays, holding it moves the canvas
let spaceAt = 0;
document.addEventListener('keyup', e => { if (e.key !== ' ' || !viewer.space) return; viewer.space = false; viewer.cursor(); if (performance.now() - spaceAt < 300 && !viewer.act) viewer.toggle(); });
addEventListener('blur', () => { viewer.space = false; viewer.cursor(); });

document.addEventListener('paste', async e => {
  if (isTyping(e.target) || document.querySelector('.backdrop.show')) return;
  const files = [...(e.clipboardData?.files || [])].filter(f => formats.isPicture(f) || formats.isVideo(f)), text = e.clipboardData?.getData('text/plain') || '';
  if (files.length) { e.preventDefault(); await openFiles(files, [], { add: !!state.active }); return; }
  if (!state.active) return;
  if (clip && (!text || text === clip.mark)) { e.preventDefault(); pasteLayers(); } else if (text.trim()) { e.preventDefault(); ops.addText(state.active, { text: text.trim().slice(0, 500) }); }
});

addEventListener('beforeunload', e => {
  if (state.docs.some(d => d.dirty)) { e.preventDefault(); e.returnValue = ''; }
});

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async params => {
    for (const handle of params.files || []) await openFile(await handle.getFile(), { handle: formats.isProject(handle.name) ? handle : null });
  });
}

if ('serviceWorker' in navigator && location.protocol !== 'file:' && !navigator.webdriver) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ─── Start ────────────────────────────────────────────────────────────────────

buildMenubar();
buildToolbar();
$('#mBackdrop').addEventListener('click', closeSheets);
buildStatus();
document.body.classList.add('no-doc');
activate(null);

// Shared title-bar Export button (Save as PDF and Print in every app)
const canvasFile = async (c, name) => ({ blob: await new Promise(r => c.toBlob(r, 'image/png')), name: `${formats.stem(name)}.png` });
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {
    can: form => form !== 'gif' || state.active.times().length > 1,
    png: () => { const d = state.active; return canvasFile(snapshot(d, Math.min(d.t, d.s.dur - 0.1)), d.name); },
    gif: () => tools.quickRender('gif'),
    mp4: () => tools.quickRender('mp4'),
  },
  enabled: () => !!state.active,
  items: exportItems,
  pages: async () => { const d = state.active; await ensureFonts(d); return { name: d.name, images: [{ canvas: snapshot(d, Math.min(d.t, d.s.dur - 0.1), Math.max(1, Math.min(3, 1600 / Math.max(d.s.w, d.s.h))), { bg: d.s.bg || '#ffffff' }) }] }; },
});

// Start-page deep links: ?new=1, ?new=512x512, ?template=sale, ?task=draw
{
  const q = new URLSearchParams(location.search), size = /^(\d{1,4})x(\d{1,4})$/.exec(q.get('new') || ''), tpl = q.get('template');
  if (size && +size[1] && +size[2]) newDoc({ w: Math.min(4096, +size[1]), h: Math.min(4096, +size[2]) }); else if (q.get('new')) newDoc();
  else if (tpl) { const { TEMPLATES } = await import('./templates.js'), f = TEMPLATES.find(x => x.id === tpl); if (f) actions.useTemplate(f); } else if (q.get('task') === 'draw') actions.drawTask();
}

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
registerEntry({
  active: () => state.active,
  tasks: {
    open: async files => { for (const f of files) await openFile(f); },
    pictures: files => (files.length ? tools.picturesTool(files) : null),
    compress: async files => { if (files.length ? await openFile(files[0]) : state.active) await tools.exportTool('gif'); },
  },
});

// Expose for debugging and tests
window.animationStudio = { state, app, viewer, dock, sidebar, inspector, actions, tools, ops, formats, exporters, autosave, recent, newDoc, openFile, openFiles, save, saveAs, undo, redo, setTool, setBrush, closeDoc, renderStart, snapshot, valueAt, frameStart, totalOf, copyLayers, pasteLayers };

// The window itself never scrolls
document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);
