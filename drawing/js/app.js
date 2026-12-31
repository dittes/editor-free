// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts, start screen and
// the actions every part of the interface calls.

import { state, emit, on, setTool, setOpt, swapColors, setColor, prefs, PAINT_TOOLS } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac, canWebp } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { uid, maxLayers } from './doc.js';
import { makeCanvas, scaleCanvas, blit, toBlob, cropCanvas, readPixels, hexToRgb } from './canvas.js';
import { initBrushes, pickBrush, setBrush, MAX_SIZE } from './brushes.js';
import { Viewer } from './viewer.js';
import { Sidebar, QuickBar, paintTool } from './sidebar.js';
import { Inspector } from './inspector.js';
import { OptBar } from './optbar.js';
import * as tools from './tools.js';
import * as px from './pixels.js';
import * as formats from './formats.js';
import * as autosave from './autosave.js';
import { capture } from './timelapse.js';
import * as recent from './recent.js';
import { askDiscard } from '../../shared/safety.js';

const APP = 'Drawing Studio';
await initBrushes();

// ─── Boot ─────────────────────────────────────────────────────────────────────

const actions = {};
const viewer = new Viewer($('#viewer'));
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), viewer });
const inspector = new Inspector($('#inspector'), viewer, actions);
const optbar = new OptBar($('#optbar'), viewer, actions);
const quickbar = new QuickBar($('#quickbar'), viewer);

const app = { viewer, sidebar, actions, get doc() { return state.active; }, saveFile, addDoc, place };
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
  if (viewer.xf) viewer.applyTransform();
  state.active = doc;
  document.body.classList.toggle('has-doc', !!doc);
  document.body.classList.toggle('no-doc', !doc);
  if (state.tool === 'transform') setTool('brush');
  viewer.setDoc(doc);
  if (doc) { sidebar.setDoc(doc); }
  inspector.setDoc(doc);
  optbar.setDoc(doc);
  if (!doc) renderStart();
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
      el('span.tab-icon', { html: icon('brush', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New drawing', 'data-key': 'Mod+Alt+N', html: icon('plus', 16), onclick: () => tools.newDialog() }));
  document.body.classList.toggle('multi-tab', state.docs.length > 1);
}

function addDoc(doc) {
  doc.release = autosave.hold(doc.id);
  state.docs.push(doc);
  let was = doc.dirty, frame = 0;
  doc.addEventListener('change', e => {
    if (e.detail?.select) { renderStatus(); return; }
    if (!e.detail?.guides) capture(doc);
    if (doc === state.active) { if (doc.dirty !== was) renderChrome(); else { frame ||= requestAnimationFrame(() => { frame = 0; updateToolbar(); renderStatus(); }); } }
    was = doc.dirty;
    if (doc.dirty) autosave.schedule(doc, () => viewer.busy); else autosave.drop(doc.id);      // everything was undone
    scheduleRecentThumb(doc);
  });
  doc.addEventListener('saved', () => { was = doc.dirty; renderChrome(); if (doc.dirty) autosave.schedule(doc, () => viewer.busy); else autosave.drop(doc.id); });   // strokes made during the save are still at risk
  activate(doc);
  capture(doc);
  return doc;
}

async function closeDoc(doc, { force = false } = {}) {
  if (viewer.xf && doc === state.active) viewer.applyTransform();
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
  doc.destroy();
  return true;
}

const defaultSize = () => (isMobile() ? { w: 1536, h: 2048, dpi: 132 } : { w: 2400, h: 1600, dpi: 144 });
const newSketch = (opts = {}) => addDoc(tools.createDoc({ ...defaultSize(), ...opts }));

// ─── Opening files ────────────────────────────────────────────────────────────

const isOra = n => /\.ora$/i.test(n), isPsd = n => /\.(psd|psb)$/i.test(n);
const isImage = f => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(f.name);

async function openFile(file, { handle = null, recentId = null } = {}) {
  const p = progress('Opening…');
  try {
    let doc;
    if (isOra(file.name) || isPsd(file.name)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (isOra(file.name)) {
        doc = await formats.readOra(bytes, file.name);
        doc.fileHandle = handle;
        doc.recentId = await recent.remember({ id: recentId || uid('r'), name: file.name, size: bytes.length, handle, bytes: handle ? null : bytes });
      } else {
        doc = await formats.readPsdFile(bytes, formats.stem(file.name));
        if (doc.simplified) toast(t('Some Photoshop features such as effects or groups were simplified.'), { kind: 'info', timeout: 6000 });
      }
    } else if (isImage(file)) {
      const pic = await formats.pictureCanvas(file);
      doc = tools.createDoc({ name: formats.stem(file.name), w: pic.width, h: pic.height, bg: null });
      doc.layers[0].ctx.drawImage(pic, 0, 0);
      doc.layers[0].name = t('Picture');
      doc.layers[0].version++;
    } else {
      toast(t('"{name}" is not a drawing or a picture.', { name: file.name }), { kind: 'warn', timeout: 5000 });
      return null;
    }
    addDoc(doc);
    scheduleRecentThumb(doc, 300);
    return doc;
  } catch (err) {
    console.info(err);
    toast(t('"{name}" could not be opened: {msg}', { name: file.name, msg: err.message || err }), { kind: 'error', timeout: 7000 });
    return null;
  } finally { p.done(); }
}

async function openFiles(files, handles = []) {
  for (let i = 0; i < files.length; i++) await openFile(files[i], { handle: handles[i] || null });
}

const OPEN_TYPES = '.ora,.psd,image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif,image/svg+xml';

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('Drawings and pictures'), accept: { 'image/openraster': ['.ora'], 'image/vnd.adobe.photoshop': ['.psd'], 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif', '.svg'] } }] });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles.map(h => (isOra(h.name) ? h : null)));
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  const files = await pick({ accept: OPEN_TYPES, multiple: true });
  if (files.length) await openFiles(files);
}

// ─── Saving ───────────────────────────────────────────────────────────────────

const oraName = name => `${formats.stem(name)}.ora`;
const ORA = 'image/openraster';

/** Remember which state is being written, so strokes made meanwhile still count as unsaved. */
function savePoint(doc) {
  const step = doc.undoStack.at(-1);
  return () => { doc.savedStep = step; doc.touched = false; doc.dispatchEvent(new CustomEvent('saved')); };
}

async function save() {
  const doc = state.active;
  if (!doc) return false;
  viewer.applyTransform();
  if (doc.fileHandle?.createWritable) {
    try {
      const done = savePoint(doc), bytes = await formats.writeOra(doc);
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
  viewer.applyTransform();
  const done = savePoint(doc), name = oraName(doc.name);
  const make = async () => { const p = progress('Saving…'); try { return await formats.writeOra(doc); } finally { p.done(); } };
  let handle = null, bytes;
  try {
    if (window.showSaveFilePicker) {   // ask first: the picker needs the click that is still fresh
      try { handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: 'OpenRaster', accept: { [ORA]: ['.ora'] } }] }); }
      catch (err) { if (err.name === 'AbortError') return false; console.info(err); }
    }
    bytes = await make();
    if (handle) { const w = await handle.createWritable(); await w.write(bytes); await w.close(); toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' }); }
    else download(new Blob([bytes], { type: ORA }), name);
  } catch (err) { console.info(err); toast(t('The drawing could not be saved: {msg}', { msg: err.message }), { kind: 'error', timeout: 7000 }); return false; }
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

// ─── Layers and editing ───────────────────────────────────────────────────────

const doc = () => state.active;
const nextName = d => { let n = d.layers.length + 1; while (d.layers.some(l => l.name === t('Layer {n}', { n }))) n++; return t('Layer {n}', { n }); };
function room(d) {
  const max = maxLayers(d.w, d.h);
  if (d.layers.length < max) return true;
  toast(t('This size allows {n} layers. Merge some layers first.', { n: max }), { kind: 'warn', timeout: 5000 });
  return false;
}

/** Put a picture on a new layer and let the user move and scale it. */
function place(canvas, name, { at = null, label = 'Add picture', fit = false } = {}) {
  const d = doc();
  viewer.applyTransform();
  if (!d || !room(d)) return false;
  const prevActive = d.activeId, l = d.makeLayer(name || nextName(d));
  d.insertAbove(l);
  const s = fit ? Math.min(1, d.w / canvas.width, d.h / canvas.height) : 1, w = canvas.width * s, h = canvas.height * s;
  const x = at?.w ? at.x : at ? at.x - w / 2 : (d.w - w) / 2, y = at?.w ? at.y : at ? at.y - h / 2 : (d.h - h) / 2;
  d.emitChange({ structure: true });
  state.tool === 'transform' || setTool('transform');
  viewer.startTransform({ canvas, box: { x, y, w, h }, label, prevActive });
  return true;
}

async function placePicture(file) {
  const f = file || (await pick({ accept: 'image/*' }))[0];
  if (!f) return;
  try { place(await formats.pictureCanvas(f), formats.stem(f.name), { fit: true }); } catch (err) { console.info(err); toast(t('This picture could not be read.'), { kind: 'error' }); }
}

/** Same size and pixels, apart from the rounding that a trip through the clipboard's PNG brings. */
function samePicture(a, b) {
  if (a.width !== b.width || a.height !== b.height) return false;
  const all = { x: 0, y: 0, w: a.width, h: a.height }, p = readPixels(a, all).data, q = readPixels(b, all).data;
  for (let i = 0; i < p.length; i += 4) {
    const u = p[i + 3], v = q[i + 3];
    if (Math.abs(u - v) > 2) return false;
    for (let k = 0; k < 3; k++) if (Math.abs(p[i + k] * u - q[i + k] * v) > 3 * 255) return false;
  }
  return true;
}

let clip = null;    // { canvas, box }: what was copied last inside the app

Object.assign(actions, {
  changeSelection: () => tools.selectionTool(),
  setTool(tool) {
    if (tool === 'transform' && state.active) {
      const prev = state.tool;
      if (viewer.xf) return;
      setTool('transform');
      if (!viewer.startTransform()) setTool(prev === 'transform' ? 'brush' : prev);
      return;
    }
    setTool(tool);
  },
  addLayer() { const d = doc(); if (!d || !room(d)) return; viewer.applyTransform(); d.change('New layer', () => { const ref = d.active, l = d.makeLayer(nextName(d), { clip: !!ref?.clip }); d.insertAbove(l); }); },
  placePicture: () => placePicture(),
  duplicateLayer() {
    const d = doc();
    if (!d || !room(d)) return;
    viewer.applyTransform();
    d.change('Duplicate layer', () => { const a = d.active, l = d.makeLayer(t('{name} copy', { name: a.name }), { ...a.props(), name: undefined }); l.ctx.drawImage(a.canvas, 0, 0); d.insertAbove(l); });
  },
  deleteLayer() {
    const d = doc();
    if (!d) return;
    if (viewer.xf?.added) { viewer.cancelTransform({ leave: true }); return; }
    if (d.layers.length < 2) return;
    viewer.applyTransform();
    d.change('Delete layer', () => { const i = d.layers.indexOf(d.active); d.layers.splice(i, 1); d.activeId = d.layers[Math.max(0, i - 1)].id; if (d.layers[0].clip) d.layers[0].clip = false; });
  },
  mergeDown() {
    const d = doc();
    if (!d) return;
    viewer.applyTransform();
    const a = d.active, i = d.layers.indexOf(a);
    if (i < 1) return;
    const b = d.layers[i - 1], inside = a.clip && !b.clip;   // inside: the layer below is what this one is clipped to
    if (!b.visible) { toast(t('The layer below is hidden. Show it first.'), { kind: 'warn' }); return; }
    if (b.clip && !a.clip) { toast(t('The layer below is clipped. Merge it down first.'), { kind: 'warn' }); return; }
    d.change('Merge down', () => {
      // A clipped layer fades together with its base; otherwise the lower opacity goes into the pixels
      const m = d.makeLayer(b.name, { ...b.props(), opacity: inside ? b.opacity : 1 }), x = m.ctx;
      x.globalAlpha = inside ? 1 : b.opacity;
      x.drawImage(b.canvas, 0, 0);
      if (a.visible) {
        let src = a.canvas;
        if (inside) { src = makeCanvas(d.w, d.h); const sx = src.getContext('2d'); sx.drawImage(a.canvas, 0, 0); sx.globalCompositeOperation = 'destination-in'; sx.drawImage(b.canvas, 0, 0); }
        x.globalAlpha = a.opacity;
        x.globalCompositeOperation = inside && a.blend === 'source-over' ? 'source-atop' : a.blend;
        x.drawImage(src, 0, 0);
      }
      m.version = 1;
      d.layers.splice(i - 1, 2, m);
      d.activeId = m.id;
    });
  },
  mergeVisible() {
    const d = doc();
    if (!d || d.layers.filter(l => l.visible).length < 2) return;
    viewer.applyTransform();
    d.change('Merge visible layers', () => { const m = d.makeLayer(d.layers.find(l => l.visible).name); m.ctx.drawImage(d.render({ bg: null }), 0, 0); m.version = 1; const at = d.layers.findIndex(l => l.visible), rest = d.layers.filter(l => !l.visible); rest.splice(Math.min(at, rest.length), 0, m); d.layers = rest; d.activeId = m.id; });
  },
  stampVisible() { const d = doc(); if (!d || !room(d)) return; viewer.applyTransform(); d.change('Copy visible to new layer', () => { const pic = d.render({ bg: null }), l = d.makeLayer(nextName(d)); l.ctx.drawImage(pic, 0, 0); l.version = 1; d.layers.push(l); d.activeId = l.id; }); },
  moveLayer(by) { const d = doc(), i = d?.layers.indexOf(d.active), j = i + by; if (!d || j < 0 || j >= d.layers.length) return; viewer.applyTransform(); d.change('Move layer', () => { const [l] = d.layers.splice(i, 1); d.layers.splice(j, 0, l); if (d.layers[0].clip) d.layers[0].clip = false; }); },
  stepLayer(by) { const d = doc(), l = d?.layers[d.layers.indexOf(d.active) + by]; if (l) inspector.pick(l); },
  toggle(key, label) { const d = doc(), l = d?.active; if (l && !(key === 'clip' && d.layers[0] === l)) d.change(label, () => { l[key] = !l[key]; }); },
  solo(l) { const d = doc(), alone = d.layers.every(x => x.visible === (x === l)); d.change('Show only this layer', () => d.layers.forEach(x => { x.visible = alone || x === l; })); },
  layerMenu(x, y) { showMenu(layerItems(), x, y); },
  clear(label = 'Clear') {
    const d = doc();
    viewer.applyTransform();
    const l = d && viewer.paintable();
    if (!l) return;
    const r = d.contentBounds(l, d.selection?.bounds);
    if (r) d.pixels(label, l, r, ctx => { if (d.selection) { ctx.globalCompositeOperation = 'destination-out'; blit(ctx, d.selection.mask, r); } else ctx.clearRect(r.x, r.y, r.w, r.h); });
  },
  fillAll() {
    const d = doc();
    viewer.applyTransform();
    const l = d && viewer.paintable();
    if (!l) return;
    const r = d.selection?.bounds || d.full;
    d.pixels('Fill', l, r, ctx => {
      const tmp = d.scratch('tmp'), x = tmp.getContext('2d');
      x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'copy';
      if (d.selection) { x.drawImage(d.selection.mask, 0, 0); x.globalCompositeOperation = 'source-in'; }
      x.fillStyle = state.color; x.fillRect(0, 0, d.w, d.h); x.restore();
      ctx.globalCompositeOperation = l.alphaLock ? 'source-atop' : 'source-over';
      blit(ctx, tmp, r);
    });
  },
  recolor() { tools.adjust('Recolour layer', img => px.recolor(img, hexToRgb(state.color))); },
  invertColors() { tools.adjust('Invert colours', px.invert); },
  cropToSelection() { const d = doc(); if (d?.selection) tools.cropTo(d, d.selection.bounds, 'Crop to selection'); },
  trim() {
    const d = doc();
    if (!d) return;
    viewer.applyTransform();
    const r = d.contentBounds({ canvas: d.render({ bg: null }) });
    if (!r) toast(t('There is nothing to trim.'), { kind: 'info' });
    else if (r.w !== d.w || r.h !== d.h) tools.cropTo(d, r, 'Trim empty edges');
  },
  async copy(cut = false) {
    const d = doc();
    if (!d) return;
    viewer.applyTransform();
    const c = viewer.cutout();
    if (!c) { toast(t('There is nothing to copy on this layer.'), { kind: 'warn' }); return; }
    clip = c;
    if (cut) actions.clear('Cut');
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(c.canvas) })]); } catch (err) { console.info('clipboard', err.message); }
    toast(t('Copied'), { kind: 'success', timeout: 1200 });
  },
  async copyMerged() {
    const d = doc();
    if (!d) return;
    viewer.applyTransform();
    try {
      let c = d.render();
      const s = d.selection;
      if (s) { const x = c.getContext('2d'); x.globalCompositeOperation = 'destination-in'; x.drawImage(s.mask, 0, 0); c = cropCanvas(c, s.bounds); }
      clip = { canvas: c, box: s?.bounds || d.full };
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(c) })]);
      toast(t('Picture copied'), { kind: 'success', timeout: 1400 });
    } catch (err) { console.info(err); toast(t('Your browser does not allow copying images. Use Export instead.'), { kind: 'warn' }); }
  },
  async paste(blob = null) {
    if (!blob) {
      try { for (const item of await navigator.clipboard.read()) { const type = item.types.find(x => x.startsWith('image/')); if (type) { blob = await item.getType(type); break; } } } catch (err) { console.info('clipboard', err.message); }
    }
    const pic = blob ? await formats.pictureCanvas(blob).catch(() => null) : null;
    if (!state.active) { if (pic) await openFile(new File([blob], `${t('Pasted picture')}.png`, { type: 'image/png' })); return; }
    // The same picture that was copied here goes back to where it came from
    if (clip && (!pic || samePicture(pic, clip.canvas))) { const b = clip.box, d = doc(); place(clip.canvas, t('Pasted picture'), { at: b.x < d.w && b.y < d.h ? b : null, label: 'Paste' }); }
    else if (pic) place(pic, t('Pasted picture'), { fit: true, label: 'Paste' });
    else toast(t('There is no picture to paste.'), { kind: 'info' });
  },
  async palettePicture() { const [f] = await pick({ accept: 'image/*' }); if (f) { try { inspector.paletteFrom(await formats.pictureCanvas(f)); } catch { toast(t('This picture could not be read.'), { kind: 'error' }); } } },
});

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() {
  if (viewer.xf) { viewer.cancelTransform({ leave: true }); return; }
  if (viewer.act) return;
  const label = doc()?.undo();
  if (label) status(t('Undo: {what}', { what: t(label) }));
}
function redo() {
  if (viewer.xf || viewer.act) return;
  const label = doc()?.redo();
  if (label) status(t('Redo: {what}', { what: t(label) }));
}
on('undo', undo);
on('redo', redo);

let statusTimer = 0;
function status(text) {
  const s = $('#statusMsg');
  if (!s) return;
  s.textContent = text;
  s.classList.add('show');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => s.classList.remove('show'), 2500);
}
on('status', status);
on('textat', at => tools.textTool(at));

// ─── Menus ────────────────────────────────────────────────────────────────────

const noDoc = () => !state.active;
const noSel = () => !state.active?.selection;

function exportItems() {
  return [
    { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => tools.exportTool(), disabled: noDoc },
    '-',
    { label: 'PNG picture', icon: 'image', action: () => tools.quickExport('png'), disabled: noDoc },
    { label: 'JPEG picture', icon: 'image', action: () => tools.quickExport('jpg'), disabled: noDoc },
    ...(canWebp() ? [{ label: 'WebP picture', icon: 'image', action: () => tools.quickExport('webp'), disabled: noDoc }] : []),
    '-',
    { label: 'Photoshop file (PSD)', icon: 'layers', action: () => tools.quickExport('psd'), disabled: noDoc },
    { label: 'Layers as PNG (ZIP)', icon: 'layers', action: () => tools.quickExport('zip'), disabled: noDoc },
    { label: 'Time-lapse video…', icon: 'film', action: () => tools.timelapseTool(), disabled: noDoc },
  ];
}

function layerItems() {
  const l = () => state.active?.active;
  return [
    { label: 'New layer', icon: 'plus', key: 'Mod+Shift+N', action: actions.addLayer, disabled: noDoc },
    { label: 'Picture as new layer…', icon: 'image', action: actions.placePicture, disabled: noDoc },
    { label: 'Duplicate layer', icon: 'duplicate', key: 'Mod+J', action: actions.duplicateLayer, disabled: noDoc },
    { label: 'Rename layer…', icon: 'editText', action: () => { if (isMobile()) document.body.classList.add('insp-open'); inspector.rename(); }, disabled: noDoc },
    { label: 'Delete layer', icon: 'trash', action: actions.deleteLayer, disabled: () => !state.active || state.active.layers.length < 2 },
    '-',
    { label: 'Clip to the layer below', icon: 'clip', key: 'Mod+Alt+G', checked: () => !!l()?.clip, action: () => actions.toggle('clip', 'Clip to the layer below'), disabled: () => !state.active || state.active.layers[0] === l() },
    { label: 'Lock transparency', icon: 'alphaLock', key: '/', checked: () => !!l()?.alphaLock, action: () => actions.toggle('alphaLock', 'Lock transparency'), disabled: noDoc },
    { label: 'Lock layer', icon: 'lock', checked: () => !!l()?.locked, action: () => actions.toggle('locked', 'Lock layer'), disabled: noDoc },
    '-',
    { label: 'Move up', key: 'Mod+]', action: () => actions.moveLayer(1), disabled: noDoc },
    { label: 'Move down', key: 'Mod+[', action: () => actions.moveLayer(-1), disabled: noDoc },
    '-',
    { label: 'Merge down', icon: 'mergeDown', key: 'Mod+Shift+E', action: actions.mergeDown, disabled: () => !state.active || state.active.layers[0] === l() },
    { label: 'Merge visible layers', action: actions.mergeVisible, disabled: () => !state.active || state.active.layers.filter(x => x.visible).length < 2 },
    { label: 'Copy visible to new layer', action: actions.stampVisible, disabled: noDoc },
  ];
}

const symItems = () => [['none', 'Off', 'close'], ['vertical', 'Left and right', 'symV'], ['horizontal', 'Top and bottom', 'symH'], ['quad', 'Four parts', 'symQ'], ['radial', 'Mandala', 'symR']].map(([v, label, ic]) => ({ label, icon: ic, checked: () => state.active?.guides.symmetry === v, action: () => setGuide({ symmetry: v }) }));
const gridItems = () => [['none', 'Off', 'close'], ['square', 'Grid', 'grid'], ['iso', 'Isometric', 'iso'], ['persp1', '1-point perspective', 'persp'], ['persp2', '2-point perspective', 'persp2']].map(([v, label, ic]) => ({ label, icon: ic, checked: () => state.active?.guides.grid === v, action: () => setGuide({ grid: v }) }));
function setGuide(patch) { const d = doc(); if (!d) return; Object.assign(d.guides, patch); d.markTouched(); viewer.drawOver(); sidebar.renderGuides(); emit('guides'); }

function menus() {
  return [
    ['File', [
      { label: 'New drawing…', icon: 'filePlus', key: 'Mod+Alt+N', action: () => tools.newDialog() },
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as…', key: 'Mod+Shift+S', action: saveAs, disabled: noDoc },
      { label: 'Export', icon: 'exportFile', disabled: noDoc, submenu: exportItems() },
      ...pdfPrintItems(),
      '-',
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo && !viewer.xf },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      { label: 'Cut', key: 'Mod+X', action: () => actions.copy(true), disabled: noDoc },
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => actions.copy(), disabled: noDoc },
      { label: 'Copy whole picture', key: 'Mod+Shift+C', action: actions.copyMerged, disabled: noDoc },
      { label: 'Paste', key: 'Mod+V', action: () => actions.paste() },
      { label: 'Clear', icon: 'trash', key: 'Delete', action: () => actions.clear(), disabled: noDoc },
      { label: 'Fill with colour', icon: 'fill', key: 'Alt+Delete', action: actions.fillAll, disabled: noDoc },
      { label: 'Transform', icon: 'move', key: 'Mod+T', action: () => actions.setTool('transform'), disabled: noDoc },
      '-',
      { label: 'Pen, mouse and touch…', icon: 'pen', action: () => tools.penTool() },
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Actual size', key: 'Mod+0', action: () => viewer.zoomTo(1), disabled: noDoc },
      { label: 'Fit to window', icon: 'fitPage', key: 'Mod+1', action: () => viewer.fit(), disabled: noDoc, checked: () => !!viewer.view.fit },
      '-',
      { label: 'Turn canvas left', icon: 'rotateLeft', key: 'Shift+,', action: () => viewer.rotateView(-15), disabled: noDoc },
      { label: 'Turn canvas right', icon: 'rotateRight', key: 'Shift+.', action: () => viewer.rotateView(15), disabled: noDoc },
      { label: 'Straighten canvas', action: () => viewer.resetRotation(), disabled: () => !state.active || Math.abs(viewer.view.rot) < 0.001 },
      { label: 'Mirror view', icon: 'flipView', key: 'M', checked: () => viewer.view.flip < 0, action: () => viewer.flipView(), disabled: noDoc },
      '-',
      { label: 'Symmetry', icon: 'symV', submenu: symItems(), disabled: noDoc },
      { label: 'Drawing guide', icon: 'ruler', submenu: gridItems(), disabled: noDoc },
      '-',
      { label: 'Sidebar', icon: 'panelLeft', key: 'F4', action: toggleSidebar, checked: () => !document.body.classList.contains('side-collapsed') },
      { label: 'Properties panel', icon: 'panelRight', key: 'F6', action: toggleInspector, checked: () => !document.body.classList.contains('insp-collapsed') },
      { label: 'Hide all panels', key: 'Tab', action: togglePanels, disabled: noDoc },
      { label: 'Theme', icon: 'palette', submenu: [
        { label: 'Light', checked: () => getTheme() === 'light', action: () => applyTheme('light') },
        { label: 'Dark', checked: () => getTheme() === 'dark', action: () => applyTheme('dark') },
        { label: 'Same as system', checked: () => getTheme() === 'system', action: () => applyTheme('system') },
      ] },
      { label: 'Full screen', icon: 'fullscreen', key: 'F11', action: toggleFullscreen },
    ]],
    ['Image', [
      { label: 'Canvas size…', icon: 'artboard', action: () => tools.canvasSizeTool(), disabled: noDoc },
      { label: 'Image size…', icon: 'resize', action: () => tools.imageSizeTool(), disabled: noDoc },
      { label: 'Crop to selection', icon: 'crop', action: actions.cropToSelection, disabled: noSel },
      { label: 'Trim empty edges', action: actions.trim, disabled: noDoc },
      '-',
      { label: 'Rotate drawing right', icon: 'rotateRight', action: () => tools.rotateCanvas(1), disabled: noDoc },
      { label: 'Rotate drawing left', icon: 'rotateLeft', action: () => tools.rotateCanvas(-1), disabled: noDoc },
      { label: 'Flip drawing horizontally', icon: 'flipH', action: () => tools.flipCanvas('x'), disabled: noDoc },
      { label: 'Flip drawing vertically', icon: 'flipV', action: () => tools.flipCanvas('y'), disabled: noDoc },
      '-',
      { label: 'Hue, saturation, lightness…', icon: 'palette', key: 'Mod+U', action: () => tools.hueTool(), disabled: noDoc },
      { label: 'Brightness and contrast…', icon: 'contrast', action: () => tools.brightnessTool(), disabled: noDoc },
      { label: 'Levels and curves…', icon: 'contrast', key: 'Mod+L', action: () => tools.levelsTool(), disabled: noDoc },
      { label: 'Sharpen…', icon: 'sparkle', action: () => tools.sharpenTool(), disabled: noDoc },
      { label: 'Blur…', icon: 'watermark', action: () => tools.blurTool(), disabled: noDoc },
      { label: 'Clean up line art…', icon: 'wand', action: () => tools.lineArtTool(), disabled: noDoc },
      { label: 'Recolour layer', icon: 'fill', action: actions.recolor, disabled: noDoc },
      { label: 'Invert colours', icon: 'gray', key: 'Mod+I', action: actions.invertColors, disabled: noDoc },
    ]],
    ['Layer', layerItems()],
    ['Select', [
      { label: 'Select all', icon: 'selectAll', key: 'Mod+A', action: () => { viewer.applyTransform(); viewer.selectAll(); }, disabled: noDoc },
      { label: 'Deselect', key: 'Mod+D', action: () => { viewer.applyTransform(); viewer.deselect(); }, disabled: noSel },
      { label: 'Invert selection', icon: 'invertSel', key: 'Mod+Shift+I', action: () => { viewer.applyTransform(); viewer.invertSelection(); }, disabled: noDoc },
      { label: 'Grow, shrink or soften…', icon: 'selRect', action: () => { viewer.applyTransform(); void tools.selectionTool(); }, disabled: noSel },
      { label: 'Select layer content', icon: 'layers', action: () => { viewer.applyTransform(); viewer.selectLayerContent(); }, disabled: noDoc },
      '-',
      ...[['lasso', 'Lasso', 'lasso', 'L'], ['rect', 'Rectangle', 'selRect', 'Shift+M'], ['ellipse', 'Ellipse', 'selEllipse', null], ['wand', 'Magic wand', 'wand', 'W']].map(([k, label, ic, key]) => ({ label, icon: ic, key, disabled: noDoc, checked: () => state.tool === 'select' && state.opts.select.kind === k, action: () => selectTool(k) })),
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'Touch and pen tips', icon: 'hand', action: showTips },
      { label: 'About Drawing Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}

const selectTool = kind => { setOpt('select', 'kind', kind); setTool('select'); };
const shapeTool = kind => { setOpt('shape', 'kind', kind); setTool('shape'); };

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

const SHAPES = [['line', 'Line', 'line'], ['rect', 'Rectangle', 'rect'], ['ellipse', 'Ellipse', 'ellipse'], ['triangle', 'Triangle', 'triangle']];
const SELECTS = [['lasso', 'Lasso', 'lasso'], ['rect', 'Rectangle', 'selRect'], ['ellipse', 'Ellipse', 'selEllipse'], ['wand', 'Magic wand', 'wand']];

const TOOLBAR = [
  { id: 'sidebar', icon: 'sliders', tip: 'Brushes and guides', run: () => toggleSidebar(), mobile: true },
  { id: 'inspector', icon: 'layers', tip: 'Colour and layers', run: () => toggleInspector(), mobile: true, swatch: true },
  '|m',
  { id: 'new', icon: 'filePlus', tip: 'New drawing', key: 'Mod+Alt+N', run: () => tools.newDialog(), always: true },
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { tool: 'brush', icon: 'brush', tip: 'Brush', key: 'B', label: 'Brush' },
  { tool: 'eraser', icon: 'eraser', tip: 'Eraser', key: 'E', label: 'Eraser' },
  { tool: 'smudge', icon: 'smudge', tip: 'Smudge and blend', key: 'S' },
  '|',
  { tool: 'fill', icon: 'fill', tip: 'Fill area', key: 'G' },
  { tool: 'gradient', icon: 'gradient', tip: 'Gradient', key: 'Shift+G' },
  { tool: 'shape', icon: 'line', tip: 'Lines and shapes', key: 'U', drop: () => SHAPES.map(([k, label, ic]) => ({ label, icon: ic, checked: () => state.opts.shape.kind === k, action: () => shapeTool(k) })) },
  { tool: 'text', icon: 'textT', tip: 'Text', key: 'T' },
  { tool: 'picker', icon: 'eyedropper', tip: 'Pick a colour (hold Alt while painting)', key: 'I' },
  '|',
  { tool: 'select', icon: 'lasso', tip: 'Select', key: 'L', drop: () => SELECTS.map(([k, label, ic]) => ({ label, icon: ic, checked: () => state.opts.select.kind === k, action: () => selectTool(k) })) },
  { tool: 'transform', icon: 'move', tip: 'Move and transform', key: 'V' },
  { tool: 'hand', icon: 'hand', tip: 'Move the canvas (or hold Space)', key: 'H' },
  '|',
  { id: 'symmetry', icon: 'symV', tip: 'Symmetry', menu: symItems },
  { id: 'guide', icon: 'ruler', tip: 'Drawing guide', menu: gridItems },
  { id: 'mirror', icon: 'flipView', tip: 'Mirror view: spot mistakes with fresh eyes', key: 'M', run: () => viewer.flipView() },
  '~',
  { id: 'lapse', icon: 'film', tip: 'Time-lapse video', run: () => tools.timelapseTool(), label: 'Time-lapse' },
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
    if (item.swatch) b.append(el('span.tb-swatch', { id: 'tbSwatch' }));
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
    const tool = b.dataset.tool, id = b.dataset.id;
    b.disabled = !d && !b.dataset.always;
    if (tool) { const on_ = state.tool === tool; b.classList.toggle('on', on_); b.setAttribute('aria-pressed', String(on_)); }
    if (id === 'undo') b.disabled = !d?.canUndo && !viewer.xf;
    if (id === 'redo') b.disabled = !d?.canRedo;
    if (id === 'symmetry') b.classList.toggle('on', !!d && d.guides.symmetry !== 'none');
    if (id === 'guide') b.classList.toggle('on', !!d && d.guides.grid !== 'none');
    if (id === 'mirror') b.classList.toggle('on', !!d && viewer.view.flip < 0);
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !!d && !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
  const ic = (tool, list, kind) => { const svg = document.querySelector(`#toolbar [data-tool=${tool}] svg.ico`), name = list.find(x => x[0] === kind)?.[2]; if (svg && name && svg.dataset.n !== name) { const n = el('span', { html: icon(name, 20) }).firstChild; n.dataset.n = name; svg.replaceWith(n); } };
  ic('shape', SHAPES, state.opts.shape.kind);
  ic('select', SELECTS, state.opts.select.kind);
  const sw = $('#tbSwatch');
  if (sw) sw.style.background = state.color;
}

for (const n of ['tool', 'opts', 'color', 'transform', 'guides']) on(n, () => updateToolbar());
on('zoom', () => { renderZoom(); updateToolbar(); });
on('layout', () => viewer.resize());

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const bar = $('#statusbar');
  const zoomSel = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' });
  zoomSel.addEventListener('click', () => {
    const r = zoomSel.getBoundingClientRect();
    showMenu([
      { label: 'Fit to window', icon: 'fitPage', action: () => viewer.fit(), checked: !!viewer.view.fit },
      { label: 'Straighten canvas', action: () => viewer.resetRotation(), disabled: Math.abs(viewer.view.rot) < 0.001 },
      '-',
      ...[0.25, 0.5, 1, 2, 4, 8].map(z => ({ label: `${Math.round(z * 100)} %`, raw: true, action: () => viewer.zoomTo(z), checked: Math.abs(viewer.zoom - z) < 0.005 })),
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
  info.textContent = isMobile() ? `${d.w} × ${d.h}` : `${d.w} × ${d.h} px · ${d.dpi} dpi · ${d.active?.name || ''}`;
  renderZoom();
}

function renderZoom() {
  const z = $('#zoomVal');
  if (!z) return;
  const deg = Math.round(((viewer.view.rot * 180 / Math.PI) % 360 + 360) % 360) % 360;
  z.textContent = state.active ? `${Math.round(viewer.zoom * 100)} %${deg ? ` · ${deg}°` : ''}` : '';
}

on('canvasmenu', ({ x, y }) => {
  showMenu([
    ...(viewer.xf ? [{ label: 'Apply', icon: 'check', action: () => viewer.applyTransform({ leave: true }) }, { label: 'Cancel', action: () => viewer.cancelTransform({ leave: true }) }, '-'] : []),
    { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo && !viewer.xf },
    '-',
    { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => actions.copy() },
    { label: 'Paste', key: 'Mod+V', action: () => actions.paste() },
    { label: 'Clear', icon: 'trash', key: 'Delete', action: () => actions.clear() },
    '-',
    { label: 'Transform', icon: 'move', key: 'Mod+T', action: () => actions.setTool('transform') },
    { label: 'Deselect', key: 'Mod+D', action: () => viewer.deselect(), disabled: noSel },
    { label: 'New layer', icon: 'plus', key: 'Mod+Shift+N', action: actions.addLayer },
    { label: 'Fit to window', icon: 'fitPage', key: 'Mod+1', action: () => viewer.fit() },
  ], x, y);
});

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'brushes');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'brushes'); else sidebar.show(null);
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

function togglePanels() {
  if (isMobile()) return;
  document.body.classList.toggle('zen');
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
  viewer.themeChanged();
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
    ['Tools', [['B', 'Brush'], ['E', 'Eraser'], ['S', 'Smudge and blend'], ['G', 'Fill area'], ['Shift+G', 'Gradient'], ['U', 'Lines and shapes'], ['T', 'Text'], ['I', 'Pick a colour'], ['L', 'Lasso'], ['Shift+M', 'Rectangle selection'], ['W', 'Magic wand'], ['V', 'Move and transform'], ['H', 'Move the canvas']]],
    ['Painting', [['[  ]', 'Smaller or larger brush'], ['1 – 0', 'Opacity 10 % to 100 %'], ['X', 'Swap colours'], ['D', 'Black and white'], ['Alt', 'Pick a colour while painting'], ['Shift', 'Click: straight line from the last stroke'], ['/', 'Lock transparency'], ['Delete', 'Clear'], ['Alt+Delete', 'Fill with colour'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo']]],
    ['Canvas and layers', [['Space', 'Hold to move the canvas'], ['Mod+=', 'Zoom in'], ['Mod+-', 'Zoom out'], ['Mod+1', 'Fit to window'], ['Shift+,', 'Turn canvas left'], ['Shift+.', 'Turn canvas right'], ['M', 'Mirror view'], ['Tab', 'Hide all panels'], ['Mod+Shift+N', 'New layer'], ['Mod+J', 'Duplicate layer'], ['Mod+Shift+E', 'Merge down'], ['Mod+E', 'Export'], ['Mod+S', 'Save']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 820, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', keyLabel(k))), el('dd', t(d))]))))),
  });
}

function showTips() {
  const tip = (ic, title, text) => el('div.tip-row', el('span', { html: icon(ic, 22) }), el('div', el('strong', t(title)), el('span', t(text))));
  dialog({
    title: 'Touch and pen tips', width: 500, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.tips',
      tip('hand', 'Two fingers', 'Move, zoom and turn the canvas.'),
      tip('undo', 'Tap with two fingers', 'Undo. Tap with three fingers to redo.'),
      tip('pen', 'Pen', 'Pressure and tilt shape the stroke. The eraser end of the pen erases, its side button picks up a colour.'),
      tip('ellipse', 'Hold still at the end of a stroke', 'A rough line, circle, triangle or rectangle becomes a clean one.'),
      tip('layers', 'Palm on the screen', 'Once you use a pen, fingers only move the canvas. You can change this under Edit, Pen, mouse and touch.')),
  });
}

function showAbout() {
  dialog({
    title: 'About Drawing Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', APP),
      el('p', t('A sketching and painting app that runs entirely in your browser. Your drawings stay on this computer and are never uploaded anywhere.')),
      el('p', t('Drawings are saved in the open OpenRaster format (.ora), which Krita, GIMP and MyPaint also open.')),
      el('p.muted', t('Built with ag-psd, fflate and pdf-lib. Works offline once loaded.'))),
  });
}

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
    if (!d.layers.length || viewer.busy) return;
    const s = Math.min(1, 260 / Math.max(d.w, d.h)), c = scaleCanvas(d.composite, d.w * s, d.h * s);
    d.thumb = c.toDataURL('image/png');
    if (d.recentId) recent.setThumb(d.recentId, d.thumb, 1);
  }, delay));
}

async function restore(r) {
  const p = progress('Opening…');
  try {
    const d = await formats.readOra(new Uint8Array(r.bytes), r.name);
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
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('brush', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', new Date(r.date).toLocaleDateString()),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await forget(); renderStart(); } }));
  start.replaceChildren(el('div.start-inner', ...[
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP), el('p', t('Sketch, ink and paint with layers and pen pressure. Nothing is uploaded.')))),
    lost.length ? el('div.start-lost', el('div.start-h', el('span', { html: icon('undo', 16) }), el('span', t('Unsaved drawings from your last visit')), el('div.grow'), el('button.link-btn', { onclick: async () => { if (await askDiscard(lost.map(r => r.name))) { for (const r of lost) await autosave.drop(r.id); renderStart(); } } }, t('Discard all'))), el('div.recent-grid', ...lost.map(r => tile(r, () => restore(r), async () => { if (await askDiscard([r.name])) await autosave.drop(r.id); })))) : null,
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('brush', 34) }),
      el('div.sd-title', t('Start with an empty page or drop a file here')),
      el('div.sd-sub', t('ORA, PSD, PNG, JPG, WebP and more')),
      el('div.row.center',
        el('button.btn.primary.lg', { id: 'startNew', onclick: () => newSketch() }, t('Start drawing')),
        el('button.btn.lg', { onclick: openDialog }, t('Open…'))),
      el('div.sd-keys', `${keyLabel('Mod+Alt+N')} · ${keyLabel('Mod+O')}`)),
    el('div.start-grid',
      card('artboard', 'Choose a size', 'A4, screen, social media or your own', () => tools.newDialog(), 'size'),
      card('trace', 'Trace a photo', 'Draw over a faint copy of your picture', traceTask, 'trace'),
      card('wand', 'Clean up a scanned sketch', 'Turn a photo of a drawing into clear lines', scanTask, 'scan'),
      card('fill', 'Colour in line art', 'Lines stay on top while you paint below', colorTask, 'color'),
      card('symR', 'Draw a mandala', 'Every stroke repeats around the centre', () => { const d = newSketch({ name: t('Mandala'), w: 2048, h: 2048 }); Object.assign(d.guides, { symmetry: 'radial', segments: 8, mirror: true }); pickBrush('brush', 'inkpen'); setTool('brush'); sidebar.renderGuides(); emit('guides'); viewer.drawOver(); }, 'mandala'),
      card('persp', 'Draw in perspective', 'Guide lines that your strokes snap to', () => { const d = newSketch({ name: t('Perspective') }); Object.assign(d.guides, { grid: 'persp2', assist: true, vp: [{ x: -d.w * 0.15, y: d.h * 0.42 }, { x: d.w * 1.15, y: d.h * 0.42 }] }); sidebar.renderGuides(); emit('guides'); viewer.drawOver(); }, 'perspective'),
      card('pixels', 'Make pixel art', 'Hard pixels on a small canvas with a grid', () => { const d = newSketch({ name: t('Pixel art'), w: 64, h: 64, dpi: 72, bg: null }); Object.assign(d.guides, { grid: 'square', size: 8 }); pickBrush('brush', 'pixel'); pickBrush('eraser', 'e-pixel'); setTool('brush'); sidebar.renderGuides(); emit('guides'); viewer.drawOver(); }, 'pixel'),
      card('layers', 'Edit a PSD file', 'Open Photoshop layers and save them again', async () => { const f = await pick({ accept: '.psd,.ora', multiple: true }); if (f.length) openFiles(f); }, 'psd')),
    el('p.start-privacy', el('span', { html: icon('shield', 15) }), el('strong', t('Offline · private')), el('span.sep', '·'), t('Your drawings never leave this device: no upload, no account, works offline.'), checkNote()),
    recentCache.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent drawings')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentCache.slice(0, 12).map(r => tile(r, () => openRecent(r), () => recent.forget(r.id))))) : null,
  ].filter(Boolean)));
}

async function picked() { const [f] = await pick({ accept: 'image/*' }); return f || null; }

/** The picture faint at the bottom, a fresh layer above. */
async function traceTask(e, file) {
  const f = file || await picked();
  const d = f && await openFile(f);
  if (!d) return null;
  const pic = d.layers[0], l = d.makeLayer(t('Drawing'));
  Object.assign(pic, { opacity: 0.4, locked: true });
  d.bg = '#ffffff';
  d.insertAbove(l, pic);
  d.savedStep = null;
  d.invalidate(); d.emitChange({ structure: true });
  setTool('brush');
  return d;
}

async function scanTask(e, file) {
  const f = file || await picked();
  const d = f && await openFile(f);
  if (!d) return null;
  d.bg = '#ffffff';
  d.invalidate(); d.emitChange({ structure: true });
  void tools.lineArtTool();
  return d;
}

/** Lines as a multiply layer on top, an empty layer for colour below. */
async function colorTask(e, file) {
  const f = file || await picked();
  const d = f && await openFile(f);
  if (!d) return null;
  const lines = d.layers[0], l = d.makeLayer(t('Colour'));
  Object.assign(lines, { name: t('Line art'), blend: 'multiply', locked: true });
  d.bg = '#ffffff';
  d.layers.unshift(l);
  d.activeId = l.id;
  d.savedStep = null;
  d.invalidate(); d.emitChange({ structure: true });
  setTool('fill');
  return d;
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = t('Drop a picture to add it as a layer, or a drawing to open it'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    depth = 0; document.body.classList.remove('dragging-files');
    if (!hasFiles(e) || e.defaultPrevented) return;
    e.preventDefault();
    const files = [...e.dataTransfer.files];
    const handles = await Promise.all([...e.dataTransfer.items || []].map(item => item.getAsFileSystemHandle?.().catch(() => null) ?? null));
    if (state.active && files.length === 1 && isImage(files[0]) && !isPsd(files[0].name) && !isOra(files[0].name)) { placePicture(files[0]); return; }
    openFiles(files, files.map((f, i) => (handles.length === files.length && isOra(f.name) ? handles[i] : null)));
  });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(TEXTAREA|SELECT)$/.test(n.tagName) || (n.tagName === 'INPUT' && !/^(range|checkbox|radio|color)$/.test(n.type)));
const resizeBrush = f => { const tool = paintTool(), s = state.brushes[tool].size, n = f > 1 ? Math.max(s + 1, s * f) : Math.min(s - 1, s * f); setBrush(tool, { size: Math.max(1, Math.min(MAX_SIZE, n < 20 ? Math.round(n * 2) / 2 : Math.round(n))) }); viewer.showSize(); };

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase();
  const typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show')) return;
  const d = state.active;

  if (viewer.xf && !typing && !mod) {
    if (e.key === 'Enter') { e.preventDefault(); viewer.applyTransform({ leave: true }); return; }
    if (e.key === 'Escape') { e.preventDefault(); viewer.cancelTransform({ leave: true }); return; }
    const a = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (a) { e.preventDefault(); const n = e.shiftKey ? 10 : 1; viewer.nudge(a[0] * n, a[1] * n); return; }
  }

  if (mod && e.altKey) {
    if (e.code === 'KeyN') { e.preventDefault(); tools.newDialog(); }
    if (e.code === 'KeyG' && d) { e.preventDefault(); actions.toggle('clip', 'Clip to the layer below'); }
    return;
  }
  if (mod) {
    const s = e.shiftKey;
    const always = { o: openDialog, s: () => (s ? saveAs() : save()), w: isMac && d ? () => closeDoc(d) : null }[k];
    if (always) { e.preventDefault(); always(); return; }
    if (typing || !d) return;
    const run = {
      e: s ? actions.mergeDown : tools.exportTool, z: s ? redo : undo, y: redo, j: actions.duplicateLayer,
      n: s ? actions.addLayer : null, a: () => { viewer.applyTransform(); viewer.selectAll(); }, d: () => { viewer.applyTransform(); viewer.deselect(); },
      i: s ? () => { viewer.applyTransform(); viewer.invertSelection(); } : actions.invertColors, u: tools.hueTool, l: tools.levelsTool, t: () => actions.setTool('transform'),
      c: s ? actions.copyMerged : () => actions.copy(), x: () => actions.copy(true),
      '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1), 0: () => viewer.zoomTo(1), 1: () => viewer.fit(),
      ']': () => actions.moveLayer(1), '[': () => actions.moveLayer(-1),
    }[k];
    if (run) { e.preventDefault(); run(); }
    else if (!isMac && e.key === 'F4') { e.preventDefault(); closeDoc(d); }
    return;
  }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (typing) return;
  if (e.key === '?') { showShortcuts(); return; }
  if (!d) return;
  if (e.key === 'Tab' && (e.target === document.body || e.target.id === 'viewer')) { e.preventDefault(); togglePanels(); return; }
  if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); if (!viewer.spaceDown) { viewer.spaceDown = true; viewer.updateCursor(); } return; }
  if (e.key === 'Alt') { e.preventDefault(); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (e.altKey) actions.fillAll(); else if (viewer.xf?.added) viewer.cancelTransform({ leave: true }); else actions.clear(); return; }
  if (e.key === 'Escape') { if (viewer.act) viewer.cancel(); else if (d.selection) viewer.deselect(); else if (!PAINT_TOOLS.includes(state.tool)) setTool('brush'); return; }
  if (e.altKey) return;
  if (e.shiftKey) {
    if (k === 'g') setTool('gradient');
    if (k === 'm') selectTool('rect');
    if (e.code === 'Comma') viewer.rotateView(-15);
    if (e.code === 'Period') viewer.rotateView(15);
    return;
  }
  const map = {
    b: 'brush', e: 'eraser', s: 'smudge', g: 'fill', u: 'shape', t: 'text', i: 'picker', v: 'transform', h: 'hand',
    l: () => selectTool('lasso'), w: () => selectTool('wand'), x: swapColors, d: () => { setColor('#000000'); state.color2 = '#ffffff'; prefs('color2', '#ffffff'); emit('color', {}); },
    m: () => viewer.flipView(), '/': () => actions.toggle('alphaLock', 'Lock transparency'), '[': () => resizeBrush(1 / 1.15), ']': () => resizeBrush(1.15),
  }[k];
  if (typeof map === 'string') actions.setTool(map); else if (map) map();
  else if (/^[0-9]$/.test(k)) setBrush(paintTool(), { opacity: k === '0' ? 1 : +k / 10 });
});

document.addEventListener('keyup', e => { if (e.key === ' ') { viewer.spaceDown = false; viewer.updateCursor(); } });
addEventListener('blur', () => { viewer.spaceDown = false; viewer.updateCursor(); });

document.addEventListener('paste', e => {
  if (isTyping(e.target) || document.querySelector('.backdrop.show')) return;
  const img = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
  if (!img && !clip) return;
  e.preventDefault();
  if (img) actions.paste(img); else if (state.active) place(clip.canvas, t('Pasted picture'), { at: clip.box, label: 'Paste' });
});

addEventListener('beforeunload', e => {
  if (state.docs.some(d => d.dirty)) { e.preventDefault(); e.returnValue = ''; }
});

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async params => {
    for (const handle of params.files || []) await openFile(await handle.getFile(), { handle: isOra(handle.name) ? handle : null });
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
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: { png: () => { const d = state.active; viewer.applyTransform(); return tools.pictureFile(d); } },
  enabled: () => !!state.active,
  items: exportItems,
  pages: async () => {
    const d = state.active;
    viewer.applyTransform();
    // At its own print size; drawings made for the screen go on a normal page
    return { name: d.name, images: [{ canvas: d.render({ bg: d.bg || '#ffffff' }), ...(d.dpi >= 100 ? { width: d.w / d.dpi * 72, height: d.h / d.dpi * 72 } : {}) }] };
  },
});

// Start-page deep links: ?new=1, ?new=1080x1350
{
  const q = new URLSearchParams(location.search).get('new'), m = /^(\d{1,4})x(\d{1,4})$/.exec(q || '');
  if (m && +m[1] && +m[2]) newSketch({ w: +m[1], h: +m[2], dpi: 72 }); else if (q) newSketch();
}

// Expose for debugging and tests
window.drawingStudio = { state, app, viewer, sidebar, inspector, optbar, quickbar, actions, tools, px, formats, autosave, recent, newSketch, openFile, save, saveAs, undo, redo, setTool, setOpt, setColor, pickBrush, setBrush, traceTask, scanTask, colorTask, closeDoc, renderStart, readPixels };

// The window itself never scrolls
document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);

// ─── Entry pages, main page and "Open in…": ?task=<name>, with files (see shared/entry.js) ───
registerEntry({ active: () => !!state.active, tasks: { open: files => openFiles(files) } });
