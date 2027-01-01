// app.js
// Application shell: menus, toolbar, tabs, file handling, clipboard,
// shortcuts and the actions every part of the interface calls.

import { state, emit, on, saveToolOpts, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems, printDoc } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { TEMPLATES } from './templates.js';
import { DeckDoc, uid, newSlide, newText, cloneObjects, paras, plainText } from './doc.js';
import { LAYOUTS, applyLayout as applyLayoutTo, slideFromLayout } from './layouts.js';
import { Viewer } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector, FONT_SIZES } from './inspector.js';
import { present, isPresenting } from './presenter.js';
import { slidePNG } from './render.js';
import { resolveColor } from './themes.js';
import { isVideoFile, releaseUnused } from './media.js';
import { packagesOf, addPackage } from './pptx-keep.js';
import { SHAPES } from './shapes.js';
import { EFFECTS, animated, nextOrder } from './anim.js';
import * as tools from './tools.js';
import * as ops from './ops.js';
import * as recent from './recent.js';
import { unsaved } from '../../shared/unsaved.js';

const APP_NAME = 'Presentation Studio';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const viewer = new Viewer($('#viewer'));
const actions = {};
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), viewer, actions });
const inspector = new Inspector($('#inspector'), viewer, actions);

const app = {
  viewer, actions,
  get doc() { return viewer.doc || state.active; },
  addDoc, openFile, saveBytesAs, renderChrome,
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
  if (m && state.opts.view.notes && !prefs('mobileNotes')) viewer.root.classList.remove('notes-on');
  if (typeof updateToolbar === 'function' && $('#toolbar').childElementCount) updateToolbar();
}
mobileQuery.addEventListener('change', () => { applyMobile(); emit('layout'); });
applyMobile();
function closeSheets() {
  if (!document.body.classList.contains('side-open') && !document.body.classList.contains('insp-open')) return;
  document.body.classList.remove('side-open', 'insp-open');
  updateToolbar();
  emit('layout');
}
on('close-sheets', closeSheets);
on('slide-picked', () => { if (isMobile()) setTimeout(closeSheets, 120); });

// ─── Documents & tabs ─────────────────────────────────────────────────────────

function activate(doc) {
  if (state.active === doc && doc) return renderChrome();
  state.active = doc;
  viewer.setDoc(doc);
  sidebar.setDoc(doc);
  inspector.setDoc(doc);
  document.body.classList.toggle('has-doc', !!doc);
  if (!doc) renderStart();
  renderChrome();
  if (doc) requestAnimationFrame(() => viewer.focus());
}

function renderChrome() {
  renderTabs();
  const doc = state.active;
  $('#docTitle').textContent = doc ? `${doc.name}${doc.dirty ? ' •' : ''}` : APP_NAME;
  document.title = doc ? `${doc.dirty ? '• ' : ''}${doc.name} – ${APP_NAME}` : (window.__seoTitle ??= document.title);
  renderStatus();
  updateToolbar();
}

function renderTabs() {
  const strip = $('#tabstrip');
  strip.replaceChildren(...state.docs.map(doc => {
    const tab = el(`div.tab${doc === state.active ? '.on' : ''}`, { role: 'tab', title: doc.name },
      el('span.tab-icon', { html: icon('slides', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New presentation', 'aria-label': t('New presentation'), html: icon('plus', 16), onclick: () => tools.newBlank() }));
}

// A copy of unsaved work stays in this browser until it is saved or closed
const keeper = unsaved('slidestudio', {
  write: async (doc, live) => (doc.undoStack.length || doc.restored || live ? { aspect: doc.aspect, theme: doc.theme, footer: doc.footer, slides: doc.slides, packages: packagesOf(doc.slides), media: [...new Set(doc.slides.flatMap(s => s.objects.filter(o => o.type === 'video').map(o => o.media)))].map(id => [id, getMedia(id)]).filter(m => m[1]).map(([id, m]) => ({ id, name: m.name, blob: m.blob })) } : null), typing: () => !!viewer.editing, active: () => state.active, extra: doc => doc.format,
});
async function openUnsaved(r) {
  try {
    for (const m of r.bytes.media) addMedia(m.blob, m.name, m.id);
    r.bytes.packages?.forEach(addPackage);   // the PowerPoint file the deck came from
    const doc = new DeckDoc(r.name, r.bytes);
    doc.format = r.extra || 'pptx';
    doc.dirty = true;
    doc.restored = true;
    keeper.replaces(doc, r.id);
    addDoc(doc);
  } catch (err) { console.warn(err); toast(t('"{name}" could not be opened. The file may be damaged.', { name: r.name }), { kind: 'error' }); }
}

function addDoc(doc, { background = false } = {}) {
  state.docs.push(doc);
  keeper.watch(doc);
  doc.addEventListener('change', () => { if (doc === state.active) renderChrome(); });
  doc.addEventListener('saved', () => renderChrome());
  if (background) renderChrome(); else activate(doc);
  return doc;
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
  if (viewer.editing) viewer.endEdit(false);
  keeper.close(doc);
  const i = state.docs.indexOf(doc);
  state.docs.splice(i, 1);
  if (state.active === doc) { state.active = null; activate(state.docs[Math.min(i, state.docs.length - 1)] || null); }
  else renderChrome();
  doc.destroy();
  releaseUnused([...state.docs.flatMap(d => [d.snapshot(), ...d.undoStack.map(s => s.snap), ...d.redoStack.map(s => s.snap)]), JSON.stringify(state.clipboard) || '']);
  return true;
}

// ─── Opening files ────────────────────────────────────────────────────────────

async function openFile(file, { handle = null, recentId = null, background = false } = {}) {
  if (/^image\//.test(file.type)) { if (!state.active) return tools.newFromMedia(file); tools.insertImages([file]); return state.active; }
  if (isVideoFile(file)) { if (!state.active) return tools.newFromMedia(file); tools.insertVideos([file]); return state.active; }
  const existing = handle && (await findOpenByHandle(handle));
  if (existing) { if (!background) activate(existing); return existing; }
  const p = progress('Opening…');
  let data;
  try {
    data = await ops.readDeck(file);
  } catch (err) {
    console.error(err);
    p.done();
    toast(t('"{name}" could not be opened: {msg}', { name: file.name, msg: err.message }), { kind: 'error', timeout: 6000 });
    return null;
  }
  p.done();
  const doc = new DeckDoc(file.name, data);
  doc.fileHandle = handle;
  doc.format = data.format || ops.extOf(file.name);
  addDoc(doc, { background });
  const rid = recentId || uid('r');
  doc.recentId = rid;
  recent.remember({ id: rid, name: file.name, size: file.size, handle, bytes: handle || file.size > 12 * 1024 * 1024 ? null : new Uint8Array(await file.arrayBuffer()) }).then(id => {
    doc.recentId = id;
    makeThumb(doc, id);
    renderStartIfVisible();
  });
  return doc;
}

async function findOpenByHandle(handle) {
  for (const d of state.docs) if (d.fileHandle && await d.fileHandle.isSameEntry?.(handle).catch(() => false)) return d;
  return null;
}

async function openFiles(files, handles = []) {
  let last = null;
  for (let i = 0; i < files.length; i++) last = await openFile(files[i], { handle: handles[i] || null });
  return last;
}

const PICKER_TYPES = [{ description: t('Presentations'), accept: { 'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx', '.ppsx', '.potx'], 'application/vnd.oasis.opendocument.presentation': ['.odp'], 'application/json': ['.json'] } }];

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: PICKER_TYPES });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles);
    } catch (err) { if (err.name === 'AbortError') return null; }
  }
  const files = await pick({ accept: ops.OPEN_ACCEPT, multiple: true });
  if (files.length) return openFiles(files);
  return null;
}

/** Run something that needs a presentation; on the start screen, ask for one first. */
async function withDoc(fn) {
  if (!state.active) { await openDialog(); if (!state.active) return; }
  return fn();
}

// ─── Saving ───────────────────────────────────────────────────────────────────

const WRITABLE = ['pptx', 'json'];

async function blobFor(doc, fmt) {
  if (fmt === 'json') return ops.writeJson(doc);
  return ops.writePptx(doc);
}

function finishEditing() { if (viewer.editing) viewer.endEdit(); }

async function save() {
  const doc = state.active;
  if (!doc) return false;
  finishEditing();
  const fmt = doc.format;
  if (doc.fileHandle?.createWritable && !doc.isNew && WRITABLE.includes(fmt)) {
    const p = progress('Saving…');
    try {
      const blob = await blobFor(doc, fmt);
      const w = await doc.fileHandle.createWritable();
      await w.write(blob); await w.close();
      doc.markSaved();
      toast(t('Saved'), { kind: 'success', timeout: 1600 });
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    } finally { p.done(); }
  }
  return saveAs();
}

async function saveAs(format = null) {
  const doc = state.active;
  if (!doc) return false;
  finishEditing();
  const fmt = format || (WRITABLE.includes(doc.format) ? doc.format : 'pptx');
  if (doc.format === 'odp' && !format && !doc.odpWarned) {
    doc.odpWarned = true;
    toast(t('OpenDocument files are saved as PowerPoint (.pptx), which LibreOffice opens too.'), { timeout: 6000 });
  }
  const p = progress('Saving…');
  let blob;
  try { blob = await blobFor(doc, fmt); } catch (err) { p.done(); console.error(err); toast(t('Saving failed: {msg}', { msg: err.message }), { kind: 'error' }); return false; } finally { p.done(); }
  const handle = await saveBytesAs(blob, `${ops.stem(doc.name)}.${fmt}`);
  if (handle === false) return false;
  if (handle) { doc.fileHandle = handle; doc.name = handle.name; doc.isNew = false; doc.format = ops.extOf(handle.name) || fmt; }
  else { doc.name = `${ops.stem(doc.name)}.${fmt}`; doc.format = fmt; doc.isNew = false; }
  doc.markSaved();
  return true;
}

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveBytesAs(data, name, type = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  if (window.showSaveFilePicker && !window.__noSavePicker) {
    try {
      const ext = `.${ops.extOf(name)}`;
      const mime = blob.type || 'application/octet-stream';
      const handle = await showSaveFilePicker({ suggestedName: name, types: ext.length > 1 ? [{ description: ext.slice(1).toUpperCase(), accept: { [mime]: [ext] } }] : undefined });
      const w = await handle.createWritable();
      await w.write(blob); await w.close();
      toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' });
      return handle;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    }
  }
  download(blob, name);
  return null;
}

async function exportFile(format) {
  const doc = state.active;
  if (!doc) return;
  finishEditing();
  if (format === 'pdf') return tools.pdfDialog();
  if (format === 'images') return tools.imagesDialog();
  if (format === 'html') return tools.exportHtml();
  if (format === 'json') return tools.exportJson();
  return tools.exportPptx();
}

async function exportSlidePng(slide) {
  const doc = D();
  const p = progress('Exporting…');
  try {
    const out = await ops.writeImages(doc, { format: 'png', scale: 2, only: [slide] });
    p.done();
    await saveBytesAs(out.blob, out.name);
  } catch (err) { p.done(); toast(t('Export failed: {msg}', { msg: err.message }), { kind: 'error' }); }
}

// ─── Editing actions ──────────────────────────────────────────────────────────

const D = () => viewer.doc;
const sel = () => D()?.selection || [];

function toastStatus(text) {
  const m = $('#statusMsg');
  if (!m) return;
  m.textContent = text;
  m.classList.add('show');
  clearTimeout(toastStatus.timer);
  toastStatus.timer = setTimeout(() => m.classList.remove('show'), 2600);
}
on('status', toastStatus);

function undo() {
  const doc = D();
  if (!doc) return;
  if (viewer.editing) viewer.endEdit(false);
  const label = doc.undo();
  if (label) toastStatus(t('Undo: {action}', { action: t(label) }));
}
function redo() {
  const doc = D();
  if (!doc) return;
  if (viewer.editing) viewer.endEdit(false);
  const label = doc.redo();
  if (label) toastStatus(t('Redo: {action}', { action: t(label) }));
}
on('undo', undo);
on('redo', redo);

function patch(p, label = 'Format', live = false) {
  const doc = D();
  if (!doc || !sel().length) return;
  doc.change(label, () => doc.patch(sel(), p), live ? { merge: `${label}-${sel().join()}` } : {});
}
function patchFn(fn, label = 'Format', mergeKey = null) {
  const doc = D();
  if (!doc || !sel().length) return;
  doc.change(label, () => doc.patch(sel(), fn), mergeKey ? { merge: mergeKey, fromEdit: true } : {});
  if (mergeKey) viewer.render();
}
function resizeTo(w, h) {
  const doc = D();
  doc.change('Resize', () => doc.patch(sel(), o => ({ ...(w != null ? { w } : {}), ...(h != null ? { h } : {}) })));
}

const texty = o => o.type === 'text' || (o.type === 'shape' && o.shape !== 'line' && o.shape !== 'arrow');
const targets = () => (D()?.selected || []).filter(texty);

/** Bold / italic / underline / strike: the selected words while editing, otherwise whole objects. */
function textStyle(cmd) {
  const doc = D();
  if (!doc) return;
  if (viewer.hasTextSelection()) { document.execCommand(cmd); return; }
  const k = { bold: 'b', italic: 'i', underline: 'u', strikeThrough: 's' }[cmd];
  const objs = targets();
  if (!objs.length) return;
  const isOn = (o, r) => (k === 'b' ? r.b === true || (o.font === 'heading' && r.b !== false) : !!r[k]);
  const allOn = objs.every(o => (o.paras || []).every(p => p.runs.every(r => isOn(o, r))));
  doc.change({ b: 'Bold', i: 'Italic', u: 'Underline', s: 'Strikethrough' }[k], () => {
    for (const o of objs) {
      if (!o.paras) o.paras = paras('');
      for (const p of o.paras) for (const r of p.runs) {
        if (k === 'b') { if (allOn) { if (o.font === 'heading') r.b = false; else delete r.b; } else r.b = true; }
        else if (allOn) delete r[k]; else r[k] = true;
      }
    }
  });
}
on('text-style', textStyle);

function fontStep(dir) {
  const doc = D();
  const objs = targets().concat((D()?.selected || []).filter(o => o.type === 'table'));
  if (!objs.length) return;
  doc.change('Font size', () => {
    for (const o of objs) {
      const cur = o.size || 24;
      const next = dir > 0 ? FONT_SIZES.find(v => v > cur) || cur + 8 : [...FONT_SIZES].reverse().find(v => v < cur) || Math.max(6, cur - 2);
      const k = next / cur;
      o.size = next;
      for (const p of o.paras || []) for (const r of p.runs) if (r.size) r.size = Math.round(r.size * k);
    }
  });
}

function eachPara(fn, label) {
  const doc = D();
  const objs = targets();
  if (!objs.length) return;
  const only = viewer.editing ? viewer.selectedParas() : null;
  doc.change(label, () => {
    for (const o of objs) {
      if (!o.paras) continue;
      const list = viewer.editing?.id === o.id && only ? only.map(i => o.paras[i]).filter(Boolean) : o.paras;
      fn(list, o);
    }
  });
}
function paraAlign(a) { eachPara(ps => ps.forEach(p => { p.align = a; }), 'Align text'); }
function bullets(type) {
  eachPara(ps => {
    const all = ps.every(p => p.bullet === type);
    ps.forEach(p => { p.bullet = all ? null : type; });
  }, type === 'number' ? 'Numbering' : 'Bullets');
}
function indent(d) {
  eachPara((ps, o) => ps.forEach(p => {
    p.level = Math.max(0, Math.min(4, (p.level || 0) + d));
    if (d > 0 && !p.bullet && o.paras.some(x => x.bullet)) p.bullet = 'bullet';
  }), d > 0 ? 'Increase indent' : 'Decrease indent');
}
on('text-indent', indent);

function textColor(c) {
  const doc = D();
  if (viewer.hasTextSelection()) { document.execCommand('foreColor', false, resolveColor(c, doc.theme) || doc.theme.colors.text); return; }
  const objs = targets();
  if (!objs.length) return;
  doc.change('Text colour', () => {
    for (const o of objs) { o.color = c; for (const p of o.paras || []) for (const r of p.runs) delete r.color; }
  });
}

function align(how) { const doc = D(); if (sel().length) doc.change('Align', () => doc.align(sel(), how)); }
function distribute(axis) { const doc = D(); if (sel().length > 2) doc.change('Distribute', () => doc.distribute(sel(), axis)); }
function zOrder(how) { const doc = D(); if (sel().length) doc.change({ front: 'Bring to front', back: 'Send to back', forward: 'Bring forward', backward: 'Send backward' }[how], () => doc.zOrder(sel(), how)); }

function group() {
  const doc = D();
  if (!doc || doc.units(sel()).length < 2) return;
  doc.change('Group', () => doc.group(sel()));
}
function ungroup() {
  const doc = D();
  if (doc?.selected.some(o => o.group)) doc.change('Ungroup', () => doc.ungroup(sel()));
}

/** Effect of the selected objects. Several objects come in together, on one click. */
function setAnim(p) {
  const doc = D();
  if (!doc || !sel().length) return;
  doc.change('Animation', () => {
    let n = nextOrder(doc.slide);
    doc.selected.forEach((o, i) => {
      if (p.type === 'none') { delete o.anim; return; }
      const { start, ...rest } = p;
      o.anim ||= { type: 'fade', start: i ? 'with' : 'click', by: null, n: n++ };
      Object.assign(o.anim, rest);
      if (start) o.anim.start = i ? 'with' : start;
    });
  });
}
function moveAnim(id, dir) {
  const doc = D(), list = animated(doc.slide), i = list.findIndex(o => o.id === id);
  if (!list[i + dir]) return;
  doc.change('Animation', () => { [list[i], list[i + dir]] = [list[i + dir], list[i]]; list.forEach((o, k) => { o.anim.n = k + 1; }); });
}

function deleteObjects() {
  const doc = D();
  if (!doc || !sel().length) return;
  finishEditing();
  doc.change('Delete', () => doc.removeObjects(sel()));
}
on('delete-objects', deleteObjects);

function duplicate() {
  const doc = D();
  if (!doc) return;
  finishEditing();
  if (!sel().length) { duplicateSlide(doc.slideId); return; }
  const copies = cloneObjects(doc.selected, 0.02);
  doc.change('Duplicate', () => copies.forEach(o => doc.addObject(o)));
  doc.select(copies.map(o => o.id));
}

function selectAll() {
  const doc = D();
  if (!doc) return;
  doc.select(doc.slide.objects.filter(o => !o.locked).map(o => o.id));
}

// Slides
function newSlideAction(layout = null) {
  const doc = D();
  if (!doc) { tools.newBlank(); return; }
  finishEditing();
  const cur = doc.slide;
  const lid = layout || (cur.layout === 'title' ? 'titleContent' : cur.layout && cur.layout !== 'blank' ? cur.layout : 'titleContent');
  const s = newSlide({ layout: lid, objects: slideFromLayout(lid), transition: cur.transition || 'fade', background: cur.background ? JSON.parse(JSON.stringify(cur.background)) : null });
  doc.change('New slide', () => doc.insertSlide(s));
  emit('slide');
}
function duplicateSlide(id) {
  const doc = D();
  finishEditing();
  doc.change('Duplicate slide', () => doc.duplicateSlide(id));
  emit('slide');
}
async function deleteSlides(ids) {
  const doc = D();
  if (!doc) return;
  finishEditing();
  doc.change(ids.length > 1 ? 'Delete slides' : 'Delete slide', () => doc.deleteSlides(ids));
  emit('slide');
}
function moveSlide(id, to) {
  const doc = D();
  if (to < 0 || to >= doc.slides.length) return;
  doc.change('Move slide', () => doc.moveSlide(id, to));
}
function toggleHidden(id) {
  const doc = D();
  const s = doc.slideById(id);
  doc.change(s.hidden ? 'Show slide' : 'Hide slide', () => { s.hidden = !s.hidden; });
}
function applyLayout(lid, sid = null) {
  const doc = D();
  if (!doc) return;
  finishEditing();
  const s = sid ? doc.slideById(sid) : doc.slide;
  doc.change('Change layout', () => applyLayoutTo(s, lid));
  doc.select([]);
}
function setTransition(v, ids = null) {
  const doc = D();
  const list = ids || [doc.slideId];
  doc.change('Transition', () => list.forEach(id => { doc.slideById(id).transition = v; }));
  if (ids && ids.length > 1) toastStatus(t('Transition applied to all slides'));
}
function setBackground(bg) {
  const doc = D();
  doc.change('Slide background', () => { doc.slide.background = bg; });
}
function backgroundToAll() {
  const doc = D();
  const bg = doc.slide.background;
  doc.change('Slide background', () => doc.slides.forEach(s => { s.background = bg ? JSON.parse(JSON.stringify(bg)) : null; }));
  toastStatus(t('Background applied to all slides'));
}
function setAspect(a) {
  const doc = D();
  if (doc.aspect === a) return;
  doc.change('Slide size', () => { doc.aspect = a; });
  viewer.zoomFit();
  const kept = packagesOf(doc.slides);
  if (kept.length && !kept.some(p => p.aspect === a)) toast(t('With another slide size, the PowerPoint file is built anew: layouts and effects that this editor does not know are left out.'), { kind: 'warn', timeout: 8000 });
}
function slideStep(dir) {
  const doc = D();
  if (!doc) return;
  const n = doc.slides[doc.slideIndex + dir];
  if (n) doc.goto(n.id);
}
on('slide-step', slideStep);

function presentFrom(i = 0, presenterView = false) {
  const doc = D();
  if (!doc) return;
  finishEditing();
  viewer.stopPreview();
  present(doc, { from: i, presenterView });
}

// Insert
function setTool(tool) {
  if (!D()) return;
  finishEditing();
  viewer.setTool(viewer.tool === tool && tool !== 'select' ? 'select' : tool);
}
on('tool', () => updateToolbar());
on('insert', ({ kind, at, replace }) => {
  if (kind === 'image') tools.insertImages(null, { replace, at });
  if (kind === 'video') tools.insertVideos(null, { replace, at });
  if (kind === 'table') tools.tableDialog();
  if (kind === 'chart') tools.chartDialog();
});
on('chart-edit', id => tools.chartDialog({ id }));

function insertTextBox() {
  const doc = D();
  if (!doc) return;
  finishEditing();
  const c = viewer.visibleCenter();
  const o = newText({ x: c.x - 0.2, y: c.y - 0.05, w: 0.4, h: 0.1, size: 24 });
  doc.change('Add text box', () => doc.addObject(o));
  doc.select([o.id]);
  viewer.startEdit(o.id);
}

// ─── Clipboard ────────────────────────────────────────────────────────────────

function copyObjects(cut = false, clipboardData = null) {
  const doc = D();
  if (!doc || !sel().length) return false;
  const objs = JSON.parse(JSON.stringify(doc.selected));
  const text = objs.map(o => (o.paras ? plainText(o.paras) : o.type === 'table' ? o.rows.map(r => r.join('\t')).join('\n') : '')).filter(Boolean).join('\n');
  state.clipboard = { objects: objs, text, slideId: doc.slideId, pastes: 0 };
  if (clipboardData) clipboardData.setData('text/plain', text);
  else navigator.clipboard?.writeText(text).catch(() => {});
  if (cut) doc.change('Cut', () => doc.removeObjects(sel()));
  toastStatus(cut ? t('Cut') : t('Copied'));
  return true;
}

function pasteObjects() {
  const doc = D();
  const cb = state.clipboard;
  if (!doc || !cb?.objects) return;
  cb.pastes = cb.slideId === doc.slideId ? cb.pastes + 1 : 0;
  cb.slideId = doc.slideId;
  const copies = cloneObjects(cb.objects, 0.02 * cb.pastes);
  doc.change('Paste', () => copies.forEach(o => doc.addObject(o)));
  doc.select(copies.map(o => o.id));
}

function pasteText(text) {
  const doc = D();
  if (!doc || !text) return;
  const norm = s => String(s || '').replace(/\r\n/g, '\n').trim();
  if (state.clipboard?.objects && norm(text) === norm(state.clipboard.text)) return pasteObjects();
  const c = viewer.visibleCenter();
  const lines = text.replace(/\r\n/g, '\n').trim().split('\n').length;
  const o = newText({ x: c.x - 0.3, y: c.y - 0.08, w: 0.6, h: Math.min(0.8, 0.07 * lines + 0.04), size: 20, paras: paras(text.replace(/\r\n/g, '\n').trim()) });
  doc.change('Paste', () => doc.addObject(o));
  doc.select([o.id]);
}

async function pasteFromMenu() {
  if (state.clipboard?.objects) {
    let sys = null;
    try { sys = await navigator.clipboard.readText(); } catch { /* not allowed */ }
    if (sys === null || sys.trim() === (state.clipboard.text || '').trim()) return pasteObjects();
    return pasteText(sys);
  }
  try { pasteText(await navigator.clipboard.readText()); }
  catch { toast(t('Press {key} to paste.', { key: keyLabel('Mod+V') })); }
}

Object.assign(actions, {
  undo, redo, patch, patchFn, resizeTo, textStyle, fontStep, paraAlign, bullets, indent, textColor, align, distribute, zOrder,
  group, ungroup, setAnim, moveAnim, footerDialog: () => tools.footerDialog(),
  deleteObjects, duplicate, newSlide: newSlideAction, duplicateSlide, deleteSlides, moveSlide, toggleHidden, applyLayout, setTransition,
  setBackground, backgroundToAll, setAspect, presentFrom, exportSlidePng,
  pickBackgroundImage: () => tools.backgroundImage(),
  applyTheme: id => tools.applyTheme(id), brandDialog: () => tools.brandDialog(),
  templateGallery: () => tools.templateGallery(), newFromTemplate: id => tools.newFromTemplate(id),
});

// ─── Menus ────────────────────────────────────────────────────────────────────

const noDoc = () => !state.active;
const noSel = () => !sel().length;
const view = () => state.opts.view;

function setView(k, value) {
  view()[k] = value;
  saveToolOpts();
  if (k === 'notes') viewer.setNotesVisible(value);
  viewer.drawOverlay();
  updateToolbar();
}

const shapeItems = () => [
  ...SHAPES.map(([id, label, ic]) => ({ label, icon: ic, action: () => setTool(id) })),
  '-',
  { label: 'Line', icon: 'line', action: () => setTool('line') },
  { label: 'Arrow', icon: 'arrow', action: () => setTool('arrow') },
];
const layoutItems = () => LAYOUTS.map(l => ({ label: l.name, icon: l.icon, action: () => newSlideAction(l.id) }));
const exportItems = () => [
  { label: 'PowerPoint (.pptx)', icon: 'slides', action: () => exportFile('pptx') },
  { label: 'PDF…', icon: 'fileText', key: 'Mod+Alt+P', action: () => exportFile('pdf') },
  { label: 'Images (PNG, JPEG or SVG)…', icon: 'images', action: () => exportFile('images') },
  { label: 'Standalone HTML slideshow', icon: 'code', action: () => exportFile('html') },
  { label: 'Presentation data (.json)', icon: 'code', action: () => exportFile('json') },
];
const alignItems = () => [
  { label: 'Align left', icon: 'alignObjLeft', action: () => align('left') },
  { label: 'Align centre', icon: 'alignObjCenter', action: () => align('center') },
  { label: 'Align right', icon: 'alignObjRight', action: () => align('right') },
  '-',
  { label: 'Align top', icon: 'alignObjTop', action: () => align('top') },
  { label: 'Align middle', icon: 'alignObjMiddle', action: () => align('middle') },
  { label: 'Align bottom', icon: 'alignObjBottom', action: () => align('bottom') },
  '-',
  { label: 'Distribute horizontally', icon: 'distributeH', action: () => distribute('h'), disabled: () => sel().length < 3 },
  { label: 'Distribute vertically', icon: 'distributeV', action: () => distribute('v'), disabled: () => sel().length < 3 },
];
const orderItems = () => [
  { label: 'Bring to front', icon: 'bringFront', key: 'Mod+Shift+]', action: () => zOrder('front') },
  { label: 'Bring forward', icon: 'bringForward', key: 'Mod+]', action: () => zOrder('forward') },
  { label: 'Send backward', icon: 'sendBackward', key: 'Mod+[', action: () => zOrder('backward') },
  { label: 'Send to back', icon: 'sendBack', key: 'Mod+Shift+[', action: () => zOrder('back') },
];
const animItem = () => ({ label: 'Animation', icon: 'sparkles', disabled: noSel, submenu: EFFECTS.map(([v, label]) => ({ label, checked: (D()?.selected[0]?.anim?.type || 'none') === v, action: () => setAnim({ type: v }) })) });
const groupItems = () => [
  { label: 'Group', icon: 'group', key: 'Mod+G', action: group, disabled: () => !D() || D().units(sel()).length < 2 },
  { label: 'Ungroup', icon: 'ungroup', key: 'Mod+Shift+G', action: ungroup, disabled: () => !D()?.selected.some(o => o.group) },
];
const transitionItems = () => [['none', 'None'], ['fade', 'Fade'], ['slide', 'Slide'], ['zoom', 'Zoom']].map(([v, l]) => ({ label: l, checked: () => (D()?.slide.transition || 'none') === v, action: () => setTransition(v) }));

function menus() {
  const doc = D();
  return [
    ['File', [
      { label: 'New presentation', icon: 'filePlus', key: 'Mod+Alt+N', action: () => tools.newBlank() },
      { label: 'New from template…', icon: 'template', action: () => tools.templateGallery() },
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as…', key: 'Mod+Shift+S', action: () => saveAs(), disabled: noDoc },
      { label: 'Export', icon: 'download', disabled: noDoc, submenu: exportItems() },
      ...pdfPrintItems().slice(1),
      '-',
      { label: 'Convert PowerPoint to PDF…', icon: 'convert', action: () => tools.convertDialog() },
      { label: 'Merge presentations…', icon: 'merge', action: () => tools.mergeDialog() },
      '-',
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: doc?.undoLabel ? t('Undo {action}', { action: t(doc.undoLabel) }) : t('Undo'), raw: true, icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !D()?.canUndo },
      { label: doc?.redoLabel ? t('Redo {action}', { action: t(doc.redoLabel) }) : t('Redo'), raw: true, icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !D()?.canRedo },
      '-',
      { label: 'Cut', icon: 'cut', key: 'Mod+X', action: () => copyObjects(true), disabled: noSel },
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copyObjects(false), disabled: noSel },
      { label: 'Paste', icon: 'paste', key: 'Mod+V', action: pasteFromMenu, disabled: noDoc },
      { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: duplicate, disabled: noDoc },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: deleteObjects, disabled: noSel },
      '-',
      { label: 'Select all', key: 'Mod+A', action: selectAll, disabled: noDoc },
      { label: 'Find and replace…', icon: 'search', key: 'Mod+F', action: () => tools.findDialog(), disabled: noDoc },
      '-',
      { label: 'Language', icon: 'globe', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Speaker notes', icon: 'note', checked: () => view().notes, action: () => setView('notes', !view().notes) },
      { label: 'Smart guides', checked: () => view().guides, action: () => setView('guides', !view().guides) },
      { label: 'Snap to objects', checked: () => view().snap, action: () => setView('snap', !view().snap) },
      '-',
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Fit slide', icon: 'fitPage', key: 'Mod+0', action: () => viewer.zoomFit(), disabled: noDoc },
      '-',
      { label: 'Sidebar', icon: 'panelLeft', key: 'Mod+Alt+B', action: toggleSidebar, checked: () => !document.body.classList.contains('side-collapsed') },
      { label: 'Format panel', icon: 'panelRight', key: 'Mod+Alt+I', action: toggleInspector, checked: () => !document.body.classList.contains('insp-collapsed') },
      '-',
      { label: 'Theme', icon: 'palette', submenu: [
        { label: 'Light', checked: () => getTheme() === 'light', action: () => applyTheme('light') },
        { label: 'Dark', checked: () => getTheme() === 'dark', action: () => applyTheme('dark') },
        { label: 'Same as system', checked: () => getTheme() === 'system', action: () => applyTheme('system') },
      ] },
      { label: 'Full screen', icon: 'fullscreen', key: 'F11', action: toggleFullscreen },
    ]],
    ['Insert', [
      { label: 'New slide', icon: 'plus', key: 'Mod+M', action: () => newSlideAction(), disabled: noDoc },
      { label: 'New slide with layout', icon: 'layoutContent', submenu: layoutItems(), disabled: noDoc },
      '-',
      { label: 'Text box', icon: 'text', key: 'T', action: insertTextBox, disabled: noDoc },
      { label: 'Shape', icon: 'shapes', submenu: shapeItems(), disabled: noDoc },
      { label: 'Image…', icon: 'image', action: () => tools.insertImages(), disabled: noDoc },
      { label: 'Video…', icon: 'video', action: () => tools.insertVideos(), disabled: noDoc },
      { label: 'Table…', icon: 'table', action: () => tools.tableDialog(), disabled: noDoc },
      { label: 'Chart…', icon: 'chartBar', action: () => tools.chartDialog(), disabled: noDoc },
      '-',
      { label: 'Slide numbers & footer…', icon: 'listNumber', action: () => tools.footerDialog(), disabled: noDoc },
    ]],
    ['Format', [
      { label: 'Bold', icon: 'bold', key: 'Mod+B', action: () => textStyle('bold'), disabled: noSel },
      { label: 'Italic', icon: 'italic', key: 'Mod+I', action: () => textStyle('italic'), disabled: noSel },
      { label: 'Underline', icon: 'underline', key: 'Mod+U', action: () => textStyle('underline'), disabled: noSel },
      { label: 'Bullets', icon: 'listBullet', action: () => bullets('bullet'), disabled: noSel },
      { label: 'Numbering', icon: 'listNumber', action: () => bullets('number'), disabled: noSel },
      { label: 'Larger text', icon: 'fontUp', key: 'Mod+Shift+.', action: () => fontStep(1), disabled: noSel },
      { label: 'Smaller text', icon: 'fontDown', key: 'Mod+Shift+,', action: () => fontStep(-1), disabled: noSel },
      '-',
      { label: 'Align', icon: 'alignObjCenter', submenu: alignItems(), disabled: noSel },
      { label: 'Order', icon: 'layers', submenu: orderItems(), disabled: noSel },
      ...groupItems(),
      animItem(),
      '-',
      { label: 'Theme & brand colours…', icon: 'palette', action: () => tools.brandDialog() },
    ]],
    ['Slide', [
      { label: 'New slide', icon: 'plus', key: 'Mod+M', action: () => newSlideAction(), disabled: noDoc },
      { label: 'Duplicate slide', icon: 'duplicate', action: () => duplicateSlide(D().slideId), disabled: noDoc },
      { label: 'Delete slide', icon: 'trash', action: () => deleteSlides([D().slideId]), disabled: noDoc },
      { label: () => (D()?.slide.hidden ? 'Show slide' : 'Hide slide'), icon: 'eyeOff', action: () => toggleHidden(D().slideId), disabled: noDoc },
      '-',
      { label: 'Layout', icon: 'layoutContent', disabled: noDoc, submenu: LAYOUTS.map(l => ({ label: l.name, icon: l.icon, checked: () => D()?.slide.layout === l.id, action: () => applyLayout(l.id) })) },
      { label: 'Transition', disabled: noDoc, submenu: transitionItems() },
      { label: 'Background…', icon: 'fill', disabled: noDoc, action: () => { D().select([]); if (isMobile()) toggleInspector(); else if (document.body.classList.contains('insp-collapsed')) toggleInspector(); } },
      '-',
      { label: 'Previous slide', key: 'PageUp', action: () => slideStep(-1), disabled: noDoc },
      { label: 'Next slide', key: 'PageDown', action: () => slideStep(1), disabled: noDoc },
    ]],
    ['Present', [
      { label: 'From the beginning', icon: 'present', key: 'F5', action: () => presentFrom(0), disabled: noDoc },
      { label: 'From this slide', key: 'Shift+F5', action: () => presentFrom(D().slideIndex), disabled: noDoc },
      { label: 'With presenter view', icon: 'note', action: () => presentFrom(D().slideIndex, true), disabled: noDoc },
      '-',
      { label: 'Loop until Esc', checked: () => state.opts.present.loop, action: () => { state.opts.present.loop = !state.opts.present.loop; saveToolOpts(); } },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Presentation Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ].map(([label, items]) => [label, items.map(i => (i && typeof i === 'object' && typeof i.label === 'function' ? { ...i, label: i.label() } : i))]);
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

const TOOLS = ['select', 'hand', 'text', ...SHAPES.map(s => s[0]), 'line', 'arrow'];
const colorMenu = () => {
  const th = D()?.theme;
  if (!th) return [];
  const names = { text: 'Text', muted: 'Muted', accent: 'Accent', accent2: 'Accent 2', bg: 'Background', surface: 'Surface' };
  return [{ header: 'Theme colours' }, ...Object.entries(names).map(([k, l]) => ({ label: l, icon: 'textColor', action: () => textColor(k) }))];
};

const TOOLBAR = [
  { id: 'sidebar', icon: 'panelLeft', tip: 'Slides', run: () => toggleSidebar(), mobile: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Format panel', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true, desk: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save, desk: true },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { id: 'newSlide', icon: 'plus', tip: 'New slide', key: 'Mod+M', run: () => newSlideAction(), label: 'Slide', split: layoutItems },
  '|',
  { id: 'tool-select', icon: 'select', tip: 'Select', key: 'V', run: () => setTool('select'), desk: true },
  { id: 'tool-text', icon: 'text', tip: 'Text box', key: 'T', run: () => setTool('text') },
  { id: 'tool-shape', icon: 'shapes', tip: 'Shapes', menu: shapeItems },
  { id: 'tool-image', icon: 'image', tip: 'Image', run: () => tools.insertImages() },
  { id: 'tool-video', icon: 'video', tip: 'Video', run: () => tools.insertVideos(), desk: true },
  { id: 'tool-table', icon: 'table', tip: 'Table', run: () => tools.tableDialog(), desk: true },
  { id: 'tool-chart', icon: 'chartBar', tip: 'Chart', run: () => tools.chartDialog() },
  '|',
  { id: 'bold', icon: 'bold', tip: 'Bold', key: 'Mod+B', run: () => textStyle('bold'), desk: true },
  { id: 'italic', icon: 'italic', tip: 'Italic', key: 'Mod+I', run: () => textStyle('italic'), desk: true },
  { id: 'underline', icon: 'underline', tip: 'Underline', key: 'Mod+U', run: () => textStyle('underline'), desk: true },
  { id: 'textColor', icon: 'textColor', tip: 'Text colour', menu: colorMenu, desk: true },
  { id: 'alignLeft', icon: 'alignLeft', tip: 'Align left', run: () => paraAlign('left'), desk: true },
  { id: 'alignCenter', icon: 'alignCenter', tip: 'Align centre', run: () => paraAlign('center'), desk: true },
  { id: 'alignRight', icon: 'alignRight', tip: 'Align right', run: () => paraAlign('right'), desk: true },
  { id: 'bullets', icon: 'listBullet', tip: 'Bullets', run: () => bullets('bullet'), desk: true },
  '|',
  { id: 'arrange', icon: 'layers', tip: 'Arrange', menu: () => [...orderItems(), '-', ...alignItems()], desk: true },
  '~',
  { id: 'theme', icon: 'palette', tip: 'Theme & brand colours', run: () => tools.brandDialog(), desk: true },
  { id: 'export', icon: 'download', tip: 'Export', menu: exportItems },
  { id: 'present', icon: 'present', tip: 'Present', key: 'F5', run: () => presentFrom(isMobile() ? D().slideIndex : 0), label: 'Present', primary: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Format panel', key: 'Mod+Alt+I', run: toggleInspector },
];

function buildToolbar() {
  const bar = $('#toolbar');
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only')); continue; }
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, 'aria-label': t(item.tip), dataset: { id: item.id || '' } });
    b.innerHTML = icon(item.icon, 20);
    if (item.mobile) b.classList.add('m-only');
    else if ((item.id === 'inspector' && !item.mobile) || item.desk) b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    if (item.primary) b.classList.add('tb-primary');
    if (item.menu) {
      b.classList.add('has-menu');
      b.append(el('span.tb-caret', { html: icon('chevronDown', 10) }));
      b.dataset.menuTrigger = '';
    }
    b.addEventListener('pointerdown', e => { if (viewer.editing && ['bold', 'italic', 'underline', 'textColor', 'alignLeft', 'alignCenter', 'alignRight', 'bullets'].includes(item.id)) e.preventDefault(); });
    b.addEventListener('click', () => {
      if (!state.active && !item.always) return;
      if (item.menu) { const r = b.getBoundingClientRect(); showMenu(item.menu(), r.left, r.bottom + 4); return; }
      item.run?.();
    });
    nodes.push(b);
    if (item.split) {
      const c = el('button.tb-btn.tb-split', { 'data-tip': 'Choose a layout', 'aria-label': t('Choose a layout'), 'data-menu-trigger': '', dataset: { id: `${item.id}-menu` }, html: icon('chevronDown', 12) });
      c.addEventListener('click', () => { if (!state.active) return; const r = c.getBoundingClientRect(); showMenu(item.split(), r.left, r.bottom + 4); });
      nodes.push(c);
    }
  }
  bar.replaceChildren(...nodes);
  updateToolbar();
}

function updateToolbar() {
  const doc = D();
  const objs = doc ? targets() : [];
  const runs = objs.flatMap(o => (o.paras || []).flatMap(p => p.runs.map(r => [o, r])));
  const all = k => runs.length > 0 && runs.every(([o, r]) => (k === 'b' ? r.b === true || (o.font === 'heading' && r.b !== false) : r[k]));
  const p0 = objs[0]?.paras?.[0];
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const id = b.dataset.id;
    b.disabled = !doc && !['open', 'sidebar', 'inspector'].includes(id);
    if (id === 'undo') b.disabled = !doc?.canUndo;
    if (id === 'redo') b.disabled = !doc?.canRedo;
    if (['bold', 'italic', 'underline', 'alignLeft', 'alignCenter', 'alignRight', 'bullets', 'textColor'].includes(id)) b.disabled = !objs.length;
    if (id === 'arrange') b.disabled = !doc || !sel().length;
    if (id === 'bold') b.classList.toggle('on', all('b'));
    if (id === 'italic') b.classList.toggle('on', all('i'));
    if (id === 'underline') b.classList.toggle('on', all('u'));
    if (id === 'alignLeft') b.classList.toggle('on', !!p0 && (p0.align || 'left') === 'left');
    if (id === 'alignCenter') b.classList.toggle('on', p0?.align === 'center');
    if (id === 'alignRight') b.classList.toggle('on', p0?.align === 'right');
    if (id === 'bullets') b.classList.toggle('on', p0?.bullet === 'bullet');
    if (id === 'tool-select') b.classList.toggle('on', viewer.tool === 'select');
    if (id === 'tool-text') b.classList.toggle('on', viewer.tool === 'text');
    if (id === 'tool-shape') b.classList.toggle('on', TOOLS.indexOf(viewer.tool) > 2);
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const bar = $('#statusbar');
  const zoomSel = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' });
  zoomSel.addEventListener('click', () => {
    const r = zoomSel.getBoundingClientRect();
    const items = [{ label: 'Fit slide', action: () => viewer.zoomFit(), checked: viewer.fit }, '-', ...[0.5, 0.75, 1, 1.5, 2].map(z => ({ label: `${Math.round(z * 100)} %`, raw: true, action: () => viewer.zoomTo(z), checked: !viewer.fit && Math.abs(viewer.zoom - z) < 0.02 }))];
    showMenu(items, r.left, r.top - 8 - items.length * 30);
  });
  bar.replaceChildren(
    el('div.sb-group', el('span.sb-sel', { id: 'sbSlide' })),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('button.icon-btn.sm.sb-notes', { id: 'sbNotes', 'data-tip': 'Speaker notes', 'aria-label': t('Speaker notes'), html: icon('note', 16), onclick: () => setView('notes', !view().notes) }),
    el('div.sb-group',
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', 'aria-label': t('Zoom out'), html: icon('zoomOut', 16), onclick: () => viewer.zoomStep(-1) }),
      zoomSel,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', 'aria-label': t('Zoom in'), html: icon('zoomIn', 16), onclick: () => viewer.zoomStep(1) }),
      el('button.icon-btn.sm', { 'data-tip': 'Fit slide', 'data-key': 'Mod+0', 'aria-label': t('Fit slide'), html: icon('fitPage', 16), onclick: () => viewer.zoomFit() })),
  );
}

let statusRaf = 0;
function renderStatus() {
  if (statusRaf) return;
  statusRaf = requestAnimationFrame(() => { statusRaf = 0; renderStatusNow(); });
}
function renderStatusNow() {
  const doc = D();
  document.body.classList.toggle('no-doc', !state.active);
  const s = $('#sbSlide');
  if (!s) return;
  if (!doc) { s.textContent = ''; $('#zoomVal').textContent = ''; return; }
  const hidden = doc.slides.filter(x => x.hidden).length;
  s.textContent = t('Slide {n} of {total}', { n: doc.slideIndex + 1, total: doc.slides.length }) + (hidden ? ` · ${t('{n} hidden', { n: hidden })}` : '');
  $('#zoomVal').textContent = viewer.fit ? `${Math.round(viewer.zoom * 100)} %` : `${Math.round(viewer.zoom * 100)} %`;
  $('#sbNotes').classList.toggle('on', !!view().notes);
}

on('selection', () => { renderStatus(); updateToolbar(); });
on('zoom', renderStatus);
on('slide', () => { renderStatus(); updateToolbar(); });
on('editing', () => updateToolbar());

// ─── Context menus ────────────────────────────────────────────────────────────

on('ctxmenu', ({ x, y, kind }) => {
  const doc = D();
  if (!doc) return;
  if (kind === 'object') {
    const one = doc.selected.length === 1 ? doc.selected[0] : null;
    showMenu([
      { label: 'Cut', icon: 'cut', key: 'Mod+X', action: () => copyObjects(true) },
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copyObjects(false) },
      { label: 'Paste', icon: 'paste', key: 'Mod+V', action: pasteFromMenu },
      { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: duplicate },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: deleteObjects },
      '-',
      one && texty(one) ? { label: 'Edit text', icon: 'editText', key: 'Enter', action: () => viewer.startEdit(one.id) } : null,
      one?.type === 'table' ? { label: 'Edit table', icon: 'table', key: 'Enter', action: () => viewer.startEdit(one.id) } : null,
      one?.type === 'chart' ? { label: 'Edit chart…', icon: 'chartBar', action: () => tools.chartDialog({ id: one.id }) } : null,
      one?.type === 'image' || one?.role === 'image' ? { label: 'Replace image…', icon: 'image', action: () => tools.insertImages(null, { replace: one.id }) } : null,
      one?.type === 'video' && one.playable ? { label: 'Play or pause', icon: 'video', key: 'Enter', action: () => viewer.togglePreview(one.id) } : null,
      one?.type === 'video' ? { label: 'Replace video…', icon: 'video', action: () => tools.insertVideos(null, { replace: one.id }) } : null,
      ...groupItems(),
      { label: 'Order', icon: 'layers', submenu: orderItems() },
      animItem(),
      { label: 'Align', icon: 'alignObjCenter', submenu: alignItems() },
    ], x, y);
    return;
  }
  showMenu([
    { label: 'Paste', icon: 'paste', key: 'Mod+V', action: pasteFromMenu },
    '-',
    { label: 'New slide', icon: 'plus', key: 'Mod+M', action: () => newSlideAction() },
    { label: 'Duplicate slide', icon: 'duplicate', action: () => duplicateSlide(doc.slideId) },
    { label: 'Delete slide', icon: 'trash', action: () => deleteSlides([doc.slideId]) },
    { label: 'Layout', icon: 'layoutContent', submenu: LAYOUTS.map(l => ({ label: l.name, icon: l.icon, checked: doc.slide.layout === l.id, action: () => applyLayout(l.id) })) },
    { label: 'Transition', submenu: transitionItems() },
    { label: doc.slide.hidden ? 'Show slide' : 'Hide slide', icon: 'eyeOff', action: () => toggleHidden(doc.slideId) },
    '-',
    { label: 'Insert', icon: 'plus', submenu: [
      { label: 'Text box', icon: 'text', action: insertTextBox },
      { label: 'Image…', icon: 'image', action: () => tools.insertImages() },
      { label: 'Video…', icon: 'video', action: () => tools.insertVideos() },
      { label: 'Table…', icon: 'table', action: () => tools.tableDialog() },
      { label: 'Chart…', icon: 'chartBar', action: () => tools.chartDialog() },
    ] },
    { label: 'Present from this slide', icon: 'present', key: 'Shift+F5', action: () => presentFrom(doc.slideIndex) },
  ], x, y);
});

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'slides');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'slides'); else sidebar.show(null);
}

function toggleInspector() {
  if (isMobile()) {
    const open = !document.body.classList.contains('insp-open');
    document.body.classList.remove('side-open');
    document.body.classList.toggle('insp-open', open);
    if (open) inspector.render();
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
  if (btn) { btn.innerHTML = icon(dark ? 'sun' : 'moon', 16); btn.dataset.tip = dark ? 'Light mode' : 'Dark mode'; btn.setAttribute('aria-label', t(btn.dataset.tip)); }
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
    const mv = ev => { const w = Math.max(200, Math.min(420, start + ev.clientX - sx)); document.documentElement.style.setProperty('--side-w', `${w}px`); };
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); emit('layout'); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();

// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Editing', [['Enter', 'Edit the selected text'], ['Escape', 'Stop editing / deselect'], ['Tab', 'Select the next object'], ['←↑→↓', 'Nudge by 1 px'], ['Shift+←↑→↓', 'Nudge by 10 px'], ['Delete', 'Delete'], ['Mod+D', 'Duplicate'], ['Mod+A', 'Select all'], ['Mod+F', 'Find and replace'], ['Mod+G', 'Group'], ['Mod+Shift+G', 'Ungroup'], ['Mod+B', 'Bold'], ['Mod+I', 'Italic'], ['Mod+U', 'Underline'], ['Shift+drag', 'Keep proportions / straight lines']]],
    ['Slides', [['Mod+M', 'New slide'], ['PageDown', 'Next slide'], ['PageUp', 'Previous slide'], ['Mod+]', 'Bring forward'], ['Mod+[', 'Send backward'], ['Mod+=', 'Zoom in'], ['Mod+-', 'Zoom out'], ['Mod+0', 'Fit slide'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Mod+S', 'Save'], ['Mod+P', 'Print'], ['Mod+Alt+P', 'Export PDF']]],
    ['Slideshow', [['F5', 'Present from the beginning'], ['Shift+F5', 'Present from this slide'], ['→ Space', 'Next'], ['← Backspace', 'Previous'], ['B', 'Black screen'], ['W', 'White screen'], ['S', 'Presenter view'], ['G', 'All slides'], ['L', 'Laser pointer'], ['D', 'Pen'], ['C', 'Remove drawings'], ['K', 'Play or pause the video'], ['1 2 Enter', 'Go to slide 12'], ['Escape', 'End the slideshow']]],
  ];
  const label = k => (/^(Mod|Shift|Alt|Ctrl)\+/.test(k) && !/[←→]|drag/.test(k) ? keyLabel(k) : k.replace('Shift+', isMac ? '⇧' : `${t('Shift')}+`).replace('Mod+', isMac ? '⌘' : `${t('Ctrl')}+`).replace('drag', t('drag')));
  dialog({
    title: 'Keyboard shortcuts', width: 820, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', label(k))), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About Presentation Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', APP_NAME),
      el('p', t('A presentation editor that runs entirely in your browser. Decks are opened, edited, presented and exported on this computer and are never uploaded anywhere.')),
      el('p.muted', t('Opens PowerPoint and OpenDocument files and exports PowerPoint, PDF, images and HTML. Works offline once loaded.'))),
  });
}

// ─── Start screen & recent files ──────────────────────────────────────────────

let recentCache = [];

function recentMenuItems() {
  return recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'slides', action: () => openRecent(r) }));
}

async function openRecent(r) {
  try {
    if (r.handle) {
      if ((await r.handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
        const res = await r.handle.requestPermission?.({ mode: 'readwrite' });
        if (res !== 'granted' && (await r.handle.requestPermission?.({ mode: 'read' })) !== 'granted') return;
      }
      const f = await r.handle.getFile();
      return openFile(f, { handle: r.handle, recentId: r.id });
    }
    if (r.bytes) return openFile(new File([r.bytes], r.name), { recentId: r.id });
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  } catch (err) {
    console.warn(err);
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  }
}

async function makeThumb(doc, id) {
  try {
    const png = await slidePNG(doc.slides[0], doc, { scale: 200 / doc.size.w });
    const url = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(new Blob([png], { type: 'image/png' })); });
    await recent.setThumb(id, url, null);
  } catch { /* ignore */ }
}

async function renderStartIfVisible() {
  recentCache = await recent.list();
  if (!state.active) renderStart();
}

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), keeper.list()]);
  recentCache = list;
  const start = $('#start');
  if (state.active) return;
  const card = (ic, title, desc, fn) => el('button.start-card', { onclick: fn },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.slice(0, 12).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('slides', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', [formatBytes(r.size || 0), new Date(r.date).toLocaleDateString()].join(' · ')),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP_NAME), el('p', t('Slides with themes, charts and a presenter view. Everything happens on your computer; nothing is uploaded.')))),
    keeper.section(lost, { t, title: 'Unsaved presentations from your last visit', open: openUnsaved, refresh: renderStart, icon: icon('slides', 32), close: icon('close', 12) }),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('slides', 34) }),
      el('div.sd-title', t('Drop a PowerPoint or OpenDocument file here')),
      el('div.sd-sub', t('or')),
      el('button.btn.primary.lg', { onclick: openDialog }, t('Open a presentation…')),
      el('div.sd-keys', keyLabel('Mod+O')),
      el('div.sd-privacy', el('span', { html: icon('shield', 14) }), t('Offline · private: your data never leaves this device.'), checkNote())),
    el('div.start-grid',
      card('template', 'New deck from template', 'Pitch deck, report, keynote, roadmap and more', () => tools.templateGallery()),
      card('open', 'Open & edit PPTX or ODP', 'PowerPoint and LibreOffice Impress files', openDialog),
      card('convert', 'Convert PPTX to PDF', 'Fonts embedded, with optional notes pages', () => tools.convertDialog()),
      card('present', 'Present a slideshow', 'Full screen with transitions and presenter view', () => withDoc(() => presentFrom(0))),
      card('palette', 'Switch theme & brand colours', 'Recolour a whole deck with your brand', () => withDoc(() => tools.brandDialog())),
      card('images', 'Export slides as images', 'PNG, JPEG or SVG, zipped', () => withDoc(() => tools.imagesDialog())),
      card('merge', 'Merge presentations', 'Combine slides from several files', () => tools.mergeDialog()),
      card('chartBar', 'Insert charts & tables', 'Editable charts and tables on a new deck', () => { const d = tools.newBlank(); d.change('New slide', () => d.insertSlide(newSlide({ layout: 'blank', objects: [] }))); emit('slide'); tools.chartDialog(); })),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent files')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
  ));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = state.active ? t('Drop presentations to open them, or pictures and videos to add them to this slide') : t('Drop to open'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0; document.body.classList.remove('dragging-files');
    const files = [...e.dataTransfer.files];
    const images = files.filter(f => f.type.startsWith('image/'));
    const videos = state.active ? files.filter(isVideoFile) : [];
    const decks = files.filter(f => !f.type.startsWith('image/') && !videos.includes(f));
    if ((images.length || videos.length) && state.active) {
      const p = viewer.toSlide(e.clientX, e.clientY);
      const at = p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 ? p : null;
      if (images.length) tools.insertImages(images, { at });
      if (videos.length) tools.insertVideos(videos, { at });
    }
    if (!decks.length) return;
    const handles = [];
    for (const item of e.dataTransfer.items || []) {
      if (item.kind !== 'file' || item.type.startsWith('image/') || (state.active && item.type.startsWith('video/'))) continue;
      try { handles.push(item.getAsFileSystemHandle ? await item.getAsFileSystemHandle() : null); } catch { handles.push(null); }
    }
    openFiles(decks, handles.length === decks.length ? handles : []);
  });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));

document.addEventListener('keydown', e => {
  if (e.defaultPrevented || isPresenting()) return;
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase();
  const typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show')) return;

  if (e.key === 'F5') { e.preventDefault(); if (state.active) presentFrom(e.shiftKey ? D().slideIndex : 0); return; }
  if (mod && !e.altKey) {
    const global = {
      o: () => openDialog(),
      s: () => (e.shiftKey ? saveAs() : save()),
      p: () => printDoc(),
      m: () => state.active && newSlideAction(),
      '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1), 0: () => viewer.zoomFit(),
      w: () => isMac && state.active && closeDoc(state.active),
      enter: () => state.active && presentFrom(D().slideIndex),
    }[k];
    if (global && !(typing && ['=', '+', '-', '0', 'enter'].includes(k))) { e.preventDefault(); global(); return; }
    if (!typing && state.active) {
      const editKeys = {
        z: () => (e.shiftKey ? redo() : undo()), y: redo,
        b: () => textStyle('bold'), i: () => textStyle('italic'), u: () => textStyle('underline'),
        d: () => duplicate(), a: () => selectAll(), f: () => tools.findDialog(), h: () => tools.findDialog(), g: () => (e.shiftKey ? ungroup() : group()),
        ']': () => zOrder(e.shiftKey ? 'front' : 'forward'), '[': () => zOrder(e.shiftKey ? 'back' : 'backward'),
        '}': () => zOrder('front'), '{': () => zOrder('back'),
        '>': () => fontStep(1), '<': () => fontStep(-1), '.': () => e.shiftKey && fontStep(1), ',': () => e.shiftKey && fontStep(-1),
        n: () => tools.newBlank(),
      }[k];
      if (editKeys) { e.preventDefault(); editKeys(); return; }
    }
    if (viewer.editing && typing && ['>', '<'].includes(k)) { e.preventDefault(); fontStep(k === '>' ? 1 : -1); return; }
  }
  if (mod && e.altKey && (k === 'n' || e.code === 'KeyN')) { e.preventDefault(); tools.newBlank(); return; }
  if (mod && e.altKey && e.code === 'KeyB') { e.preventDefault(); toggleSidebar(); return; }
  if (mod && e.altKey && e.code === 'KeyI') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (!isMac && e.ctrlKey && e.key === 'F4' && state.active) { e.preventDefault(); closeDoc(state.active); return; }
  if (typing) return;
  if (e.key === '?') { showShortcuts(); return; }
  if (!state.active) return;
  if (!mod && !e.altKey && !sel().length && e.target.closest?.('.dv-scroll, body') && !e.target.closest('.sidebar, .inspector, .dialog, .menu')) {
    if (k === 'v') { setTool('select'); return; }
    if (k === 't') { e.preventDefault(); setTool('text'); return; }
    if (k === 'r') { setTool('rect'); return; }
    if (k === 'o') { setTool('ellipse'); return; }
    if (k === 'l') { setTool('line'); return; }
    if (k === 'h') { setTool('hand'); return; }
  }
  if (e.key === 'PageDown' || e.key === 'PageUp') { if (!e.target.closest?.('.sidebar')) { e.preventDefault(); slideStep(e.key === 'PageDown' ? 1 : -1); } return; }
  // Keys pressed while focus is on the toolbar or page body go to the slide
  if (e.target === document.body || e.target.closest?.('.toolbar, .statusbar, .tabstrip')) {
    if (/^Arrow|^Delete$|^Backspace$|^Enter$|^Escape$|^Tab$|^F2$/.test(e.key) && (sel().length || /^Arrow|^Escape$/.test(e.key))) {
      e.preventDefault();
      viewer.scroller.focus({ preventScroll: true });
      viewer.onKey(e, true);
    }
  }
});

// Clipboard events (objects and plain text; pasted images become pictures)
document.addEventListener('copy', e => {
  if (!state.active || isTyping(e.target) || e.target.closest?.('.dialog, .inspector, .sidebar')) return;
  if (copyObjects(false, e.clipboardData)) e.preventDefault();
});
document.addEventListener('cut', e => {
  if (!state.active || isTyping(e.target) || e.target.closest?.('.dialog, .inspector, .sidebar')) return;
  if (copyObjects(true, e.clipboardData)) e.preventDefault();
});
document.addEventListener('paste', e => {
  if (!state.active || isTyping(e.target) || e.target.closest?.('.dialog, .inspector, .sidebar')) return;
  e.preventDefault();
  const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
  if (files.length) { tools.insertImages(files); return; }
  const videos = [...(e.clipboardData?.files || [])].filter(isVideoFile);
  if (videos.length) { tools.insertVideos(videos); return; }
  const text = e.clipboardData?.getData('text/plain') || '';
  if (state.clipboard?.objects && text.trim() === (state.clipboard.text || '').trim()) pasteObjects();
  else pasteText(text);
});

addEventListener('beforeunload', e => {
  if (state.docs.some(d => d.dirty)) { e.preventDefault(); e.returnValue = ''; }
});

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async params => {
    for (const handle of params.files || []) await openFile(await handle.getFile(), { handle });
  });
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ─── Start ────────────────────────────────────────────────────────────────────

buildMenubar();
buildToolbar();
$('#mBackdrop').addEventListener('click', closeSheets);
$('#sidebar').addEventListener('click', e => {
  if (!isMobile()) return;
  if (e.target.closest('.tpl-item, .ly-main, .th-card')) setTimeout(closeSheets, 120);
});
buildStatus();
activate(null);

// Expose for debugging and tests
window.slideStudio = { state, app, viewer, sidebar, inspector, openFile, save, saveAs, actions, tools, ops, DeckDoc, exportFile, present, copyObjects, pasteObjects, pasteText, undo, redo, newSlide: newSlideAction, setTool };

document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);

// ─── Export button (shared title-bar button; Save as PDF and Print in every app) ───
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: { png: () => { finishEditing(); return ops.writeImages(state.active, { format: 'png', scale: 2, only: [state.active.slide] }); } },
  enabled: () => !!state.active,
  ownPrintKey: true,
  savePdf: () => exportFile('pdf'),
  items: () => exportItems().filter(i => i.label !== 'PDF…'),
  pages: async () => {
    const doc = state.active;
    finishEditing();
    const blob = await ops.writePdf(doc, {});
    return { name: doc.name, pdf: new Uint8Array(await blob.arrayBuffer()) };
  },
});

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
registerEntry({ active: () => state.active, tasks: { open: openFiles } });
{
  const id = new URLSearchParams(location.search).get('new');
  if (TEMPLATES.some(x => x.id === id)) tools.newFromTemplate(id);
}
