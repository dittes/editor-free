// app.js
// Application shell: menus, toolbar, tabs, files, clipboard, shortcuts and the start screen.

import { state, emit, on, setTool, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, promptDialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { registerEntry } from '../../shared/entry.js';
import { unsaved } from '../../shared/unsaved.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { DesignDoc, makeId, image } from './doc.js';
import { Viewer } from './viewer.js';
import { Sidebar, DRAG } from './sidebar.js';
import { Inspector } from './inspector.js';
import { Pages } from './pages.js';
import { makeActions } from './actions.js';
import * as tools from './tools.js';
import { buildTemplate, byId, TEMPLATES, CATEGORIES } from './templates.js';
import { sizeText } from './formats.js';
import { gallery } from './gallery.js';
import { mine } from './library.js';
import { icons } from './lib.js';
import { isPicture } from './pictures.js';
import { pageCanvas } from './render.js';
import { rasterBlob, pdfBytes } from './export.js';
import { writeDesign, readDesign, thumb } from './files.js';
import * as recent from './recent.js';

const APP = 'Design Studio';
const actions = {};
const viewer = new Viewer($('#viewer'), actions);
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), actions });
const inspector = new Inspector($('#inspector'), actions);
const pages = new Pages($('#pages'), actions);
const app = { viewer, sidebar, inspector, pages, actions, setTool, saveFile, addDoc, newFrom, showTab, closeSheets };
Object.assign(actions, makeActions(app));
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
  if (!isMobile()) return;
  document.body.classList.remove('side-open', 'insp-open');
  updateToolbar();
}
on('wantprops', () => { if (isMobile() ? !document.body.classList.contains('insp-open') : document.body.classList.contains('insp-collapsed')) toggleInspector(); });

// ─── Documents and tabs ───────────────────────────────────────────────────────

const doc = () => state.active;

function activate(d) {
  if (state.active === d && d) return renderChrome();
  viewer.stopEdit();
  state.active = d;
  document.body.classList.toggle('has-doc', !!d);
  document.body.classList.toggle('no-doc', !d);
  for (const part of [viewer, sidebar, inspector, pages]) part.setDoc(d);
  if (state.tool !== 'select') setTool('select');
  if (!d) renderStart();
  renderChrome();
}
function renderChrome() {
  renderTabs();
  const d = state.active;
  $('#docTitle').textContent = d ? `${d.name}${d.dirty ? ' •' : ''}` : APP;
  document.title = d ? `${d.dirty ? '• ' : ''}${d.name} – ${APP}` : (window.__seoTitle ??= document.title);
  $('#sbInfo').textContent = d ? sizeText(d.w, d.h, d.unit) + (d.pages.length > 1 ? ` · ${t('Page {n} of {m}', { n: d.index + 1, m: d.pages.length })}` : '') : '';
  updateToolbar();
}
function renderTabs() {
  $('#tabstrip').replaceChildren(...state.docs.map(d => {
    const tab = el(`div.tab${d === state.active ? '.on' : ''}`, { role: 'tab', title: d.name }, el('span.tab-icon', { html: icon('design', 14) }), el('span.tab-name', d.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: d.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(d); } }));
    if (d.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(d); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(d); });
    tab.addEventListener('dblclick', e => { if (!e.target.closest('.tab-close')) rename(); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New design', 'data-key': 'Mod+Alt+N', 'aria-label': t('New design'), html: icon('plus', 16), onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(newItems(), r.left, r.bottom + 4); } }));
  document.body.classList.toggle('multi-tab', state.docs.length > 1);
}

const keeper = unsaved('designstudio', {
  write: d => writeDesign(d), busy: () => !!viewer.drag, typing: () => !!viewer.editing, active: () => state.active,
  thumb: d => { try { return pageCanvas(d, d.pages[0], 200 / Math.max(d.w, d.h), { paper: '#ffffff' }).toDataURL('image/webp', 0.8); } catch { return null; } },
});
async function openUnsaved(r) {
  const p = progress('Opening…');
  try { const d = await readDesign(r.bytes, r.name); d.dirty = true; d.savedSnap = null; keeper.replaces(d, r.id); addDoc(d); }
  catch (err) { console.warn(err); toast(t('"{name}" could not be opened: {msg}', { name: r.name, msg: t(err.message) }), { kind: 'error' }); } finally { p.done(); }
}

function addDoc(d) {
  // A template that was only looked at makes room for the next one
  const old = state.active;
  if (old?.untouched && !old.undoStack.length && !old.fileHandle && !old.dirty) { state.docs.splice(state.docs.indexOf(old), 1); keeper.close(old); old.closed = true; }
  state.docs.push(d);
  keeper.watch(d);
  d.addEventListener('change', () => { if (d === state.active) renderChrome(); rememberThumb(d); });
  for (const n of ['saved', 'page']) d.addEventListener(n, () => renderChrome());
  activate(d);
  return d;
}
async function closeDoc(d, { force = false } = {}) {
  if (d === state.active) viewer.stopEdit();
  if (d.dirty && !force) {
    if (d !== state.active) activate(d);
    const res = await dialog({ title: 'Save changes?', width: 440, body: el('p.dlg-text', t('Do you want to save the changes to "{name}" before closing?', { name: d.name })), buttons: [{ label: "Don't save", value: 'discard' }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Save', value: 'save', primary: true }] });
    if (!res) return false;
    if (res === 'save' && (!(await save()) || d.dirty)) return false;
  }
  d.closed = true;
  keeper.close(d);
  const i = state.docs.indexOf(d);
  state.docs.splice(i, 1);
  if (state.active === d) activate(state.docs[Math.min(i, state.docs.length - 1)] || null); else renderChrome();
  d.destroy();
  return true;
}
addEventListener('beforeunload', e => { if (state.docs.some(d => d.dirty)) e.preventDefault(); });

/** Opens a template in a new tab. */
async function newFrom(id) {
  const p = progress('Opening…');
  try {
    const d = new DesignDoc(t(byId(id).name), await buildTemplate(id));
    d.untouched = true;
    addDoc(d);
    closeSheets();
    return d;
  } finally { p.done(); }
}
function newEmpty(s = { w: 1080, h: 1080, unit: 'px' }) { const d = new DesignDoc(t('New design'), { w: s.w, h: s.h, unit: s.unit, pair: ['Poppins', 'Inter'] }); d.untouched = true; return addDoc(d); }
async function newSize() { const s = await tools.newDialog(); if (s) return newEmpty(s); }
async function rename() { const d = doc(), n = d && await promptDialog('Rename', 'Name', d.name); if (n?.trim()) { d.name = n.trim().slice(0, 120); renderChrome(); } }

// ─── Opening ──────────────────────────────────────────────────────────────────

const ACCEPT = '.design,image/*';
const isDesign = f => /\.design$/i.test(f.name || '');
/** A new design in the size of a picture. */
async function fromPicture(file) {
  const a = await actions.readAsset(file);
  if (!a) return null;
  const k = Math.min(1, 4000 / Math.max(a.w, a.h)), w = Math.max(8, Math.round(a.w * k)), h = Math.max(8, Math.round(a.h * k)), d = new DesignDoc(tools.stem(file.name), { w, h, unit: 'px', pair: ['Poppins', 'Inter'] });
  d.assets.set(a.id, a);
  d.page.objects.push(image({ asset: a.id, w, h }));
  d.dirty = true; d.savedSnap = null;
  return addDoc(d);
}
async function openFile(file, { handle = null, recentId = null } = {}) {
  if (!isDesign(file)) {
    if (isPicture(file)) return fromPicture(file);
    toast(t('"{name}" is not a picture or a Design Studio file.', { name: file.name }), { kind: 'warn', timeout: 5000 });
    return null;
  }
  const p = progress('Opening…');
  try {
    const bytes = new Uint8Array(await file.arrayBuffer()), d = await readDesign(bytes, tools.stem(file.name));
    d.fileHandle = handle; d.recentId = recentId || makeId('r');
    addDoc(d);
    recent.remember({ id: d.recentId, name: file.name, size: bytes.length, handle, bytes: handle ? null : bytes }).then(id => { d.recentId = id || d.recentId; rememberThumb(d, 300); });
    return d;
  } catch (err) { console.info('open', err); toast(t('"{name}" could not be opened: {msg}', { name: file.name, msg: t(err.message) }), { kind: 'error', timeout: 7000 }); return null; } finally { p.done(); }
}
async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('Designs and pictures'), accept: { 'application/x-design': ['.design'], 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.svg', '.bmp'] } }] });
      for (const h of handles) await openFile(await h.getFile(), { handle: isDesign(h) ? h : null });
      return;
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  for (const f of await pick({ accept: ACCEPT, multiple: true })) await openFile(f);
}

// ─── Saving ───────────────────────────────────────────────────────────────────

async function save() {
  const d = doc();
  if (!d) return false;
  viewer.stopEdit();
  if (d.fileHandle?.createWritable) {
    try {
      const snap = d.snapshot(), bytes = await writeDesign(d), w = await d.fileHandle.createWritable();
      await w.write(bytes); await w.close();
      d.markSaved(snap);
      toast(t('Saved'), { kind: 'success', timeout: 1600 });
      return true;
    } catch (err) { if (err.name === 'AbortError') return false; console.warn(err); }
  }
  return saveAs();
}
async function saveAs() {
  const d = doc();
  if (!d) return false;
  viewer.stopEdit();
  const snap = d.snapshot(), bytes = await writeDesign(d), name = `${d.name.replace(/[\\/:*?"<>|]+/g, '-')}.design`, handle = await saveFile(new Blob([bytes], { type: 'application/x-design' }), name, { quiet: true });
  if (handle === false) return false;
  if (handle) { d.fileHandle = handle; d.name = tools.stem(handle.name); }
  d.untouched = false;
  d.markSaved(snap);
  recent.remember({ id: d.recentId || makeId('r'), name: handle ? handle.name : name, size: bytes.length, handle: handle || null, bytes: handle ? null : bytes }).then(id => { d.recentId = id || d.recentId; rememberThumb(d, 300); });
  if (!prefs('designHint')) { prefs('designHint', true); toast(t('Saved as a .design file you can edit again. Use Export for a picture or a PDF.'), { timeout: 6000 }); }
  return true;
}
/** Asks where to save, or downloads. Returns the handle, null after a download, or false when cancelled. */
async function saveFile(blob, name, { quiet = false } = {}) {
  const ext = name.split('.').pop().toLowerCase();
  if (window.showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: ext.toUpperCase(), accept: { [blob.type || 'application/octet-stream']: [`.${ext}`] } }] }), w = await handle.createWritable();
      await w.write(blob); await w.close();
      if (!quiet) toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' });
      return handle;
    } catch (err) { if (err.name === 'AbortError') return false; console.info('picker', err.message); }
  }
  download(blob, name);
  return null;
}
const thumbTimers = new Map();
function rememberThumb(d, delay = 2500) {
  if (!d.recentId) return;
  clearTimeout(thumbTimers.get(d.id));
  thumbTimers.set(d.id, setTimeout(async () => { if (!d.closed) recent.setThumb(d.recentId, await thumb(d), d.pages.length); }, delay));
}
async function saveTemplate() {
  const d = doc();
  if (!d) return;
  viewer.stopEdit();
  const name = await promptDialog('Save as template', 'Name', d.name);
  if (!name?.trim()) return;
  await mine.add({ id: makeId('t'), name: name.trim(), date: Date.now(), bytes: await writeDesign(d), thumb: await thumb(d) });
  showTab('templates');
  sidebar.gallery?.show('mine');
  toast(t('Template saved in this browser.'), { kind: 'success' });
}

// ─── Clipboard ────────────────────────────────────────────────────────────────

let clip = null;    // copied objects; the mark in the system clipboard tells whether something newer was copied
const MARK = 'design-studio-objects:';
async function copyPicture() {
  const d = doc();
  if (!d) return;
  viewer.stopEdit();
  const no = () => toast(t('This browser does not allow copying pictures. Use Export instead.'), { kind: 'warn' });
  if (!window.ClipboardItem || !navigator.clipboard?.write) return no();
  // Safari needs the promise inside the item, made during the click
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': rasterBlob(d, d.page, { type: 'png', scale: Math.min(d.exportScale, 2000 / Math.max(d.w, d.h)) }) })]); toast(t('Picture of the page copied.'), { kind: 'success', timeout: 2200 }); }
  catch (err) { console.info('copy', err); no(); }
}
function copyObjects(cut = false) {
  const d = doc();
  if (!d?.selection.length) return false;
  clip = { key: makeId('c'), page: d.pageId, items: structuredClone(d.selected), assets: d.selected.map(o => d.assets.get(o.asset)).filter(Boolean) };
  navigator.clipboard?.writeText?.(MARK + clip.key).catch(() => {});
  if (cut) actions.remove();
  return true;
}
function pasteObjects() {
  const d = doc();
  if (!clip || !d) return;
  for (const a of clip.assets) if (!d.assets.has(a.id)) d.assets.set(a.id, a);
  const n = clip.page === d.pageId ? Math.min(d.w, d.h) * 0.03 : 0, g = {}, items = clip.items.map(o => { const q = { ...structuredClone(o), id: makeId(), x: o.x + n, y: o.y + n }; if (q.grp) q.grp = g[q.grp] ||= makeId('g'); return q; });
  clip.items = structuredClone(items); clip.page = d.pageId;
  d.change('Paste', x => { x.objects.push(...items); });
  d.select(items.map(o => o.id));
}
document.addEventListener('paste', async e => {
  if (isTyping(e.target) || document.querySelector('.backdrop.show')) return;
  const files = [...(e.clipboardData?.files || [])].filter(isPicture), s = e.clipboardData?.getData('text/plain') || '';
  if (files.length) { e.preventDefault(); if (doc()) await actions.addPicture(files[0]); else await openFile(files[0]); return; }
  if (!doc()) return;
  if (clip && (s === MARK + clip.key || !s)) { e.preventDefault(); pasteObjects(); return; }
  if (s.trim() && !s.startsWith(MARK)) { e.preventDefault(); actions.addText({ text: s.trim().slice(0, 3000), k: s.length > 60 ? 0.03 : 0.06, align: s.length > 60 ? 'left' : 'center' }); }
});

// ─── Undo and redo ────────────────────────────────────────────────────────────

function undo() { viewer.stopEdit(); const label = doc()?.undo(); if (label) say(t('Undo: {what}', { what: t(label) })); }
function redo() { viewer.stopEdit(); const label = doc()?.redo(); if (label) say(t('Redo: {what}', { what: t(label) })); }
let statusTimer = 0;
function say(s) { const n = $('#statusMsg'); n.textContent = s; n.classList.add('show'); clearTimeout(statusTimer); statusTimer = setTimeout(() => n.classList.remove('show'), 2500); }

// ─── Menus ────────────────────────────────────────────────────────────────────

const noDoc = () => !state.active, noSel = () => !state.active?.selection.length, few = () => (state.active?.selection.length || 0) < 2, cur = () => state.active?.current;
const inGroup = () => !!state.active?.selected.some(o => o.grp);
const START = [['flyer', 'Flyer'], ['post', 'Social post'], ['story', 'Story'], ['card', 'Business card'], ['certificate', 'Certificate'], ['poster', 'Poster'], ['invitation', 'Invitation'], ['menu', 'Food menu']];
const newItems = () => [
  { label: 'Choose a template', icon: 'template', action: () => chooseTemplate('all') },
  { label: 'Empty design…', icon: 'filePlus', action: newSize },
  { label: 'From a picture…', icon: 'image', action: openDialog },
  '-', ...START.map(([id, label]) => ({ label, action: () => chooseTemplate(id) })),
];
const exportItems = () => [
  { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => tools.exportTool(), disabled: noDoc },
  ...(tools.canShare() ? [{ label: 'Share…', icon: 'share', action: tools.shareTool, disabled: noDoc }] : []),
  { label: 'Copy the page as a picture', icon: 'copy', key: 'Mod+Shift+C', action: copyPicture, disabled: noDoc },
  '-', { label: 'PNG', icon: 'image', action: () => tools.quickExport('png'), disabled: noDoc }, { label: 'JPG', icon: 'image', action: () => tools.quickExport('jpg'), disabled: noDoc }, { label: 'SVG', icon: 'shapes', action: () => tools.quickExport('svg'), disabled: noDoc },
  '-', { label: 'Many from a list…', icon: 'batch', action: tools.bulkTool, disabled: noDoc },
];
const arrangeItems = () => [
  { label: 'Bring to front', icon: 'bringFront', key: 'Mod+Shift+]', action: () => actions.order(2), disabled: noSel }, { label: 'Bring forward', icon: 'bringForward', key: 'Mod+]', action: () => actions.order(1), disabled: noSel },
  { label: 'Send backward', icon: 'sendBackward', key: 'Mod+[', action: () => actions.order(-1), disabled: noSel }, { label: 'Send to back', icon: 'sendBack', key: 'Mod+Shift+[', action: () => actions.order(-2), disabled: noSel },
];
const lockItem = () => { const all = state.active?.selected.every(o => o.lock); return { label: all && !noSel() ? 'Unlock' : 'Lock', icon: all && !noSel() ? 'unlock' : 'lock', key: 'Mod+L', action: () => actions.lock(!all), disabled: noSel }; };

function menus() {
  return [
    ['File', [
      { label: 'New', icon: 'filePlus', submenu: newItems() }, { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'file', action: () => openRecent(r) })), disabled: !recentCache.length },
      '-', { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc }, { label: 'Save as…', key: 'Mod+Shift+S', action: saveAs, disabled: noDoc }, { label: 'Save as template…', icon: 'template', action: saveTemplate, disabled: noDoc }, { label: 'Rename…', action: rename, disabled: noDoc },
      '-', { label: 'Export', icon: 'exportFile', disabled: noDoc, submenu: exportItems() }, ...pdfPrintItems(),
      '-', { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo }, { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-', { label: 'Cut', key: 'Mod+X', action: () => copyObjects(true), disabled: noSel }, { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copyObjects(), disabled: noSel }, { label: 'Paste', key: 'Mod+V', action: pasteObjects, disabled: () => noDoc() || !clip },
      { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: actions.duplicate, disabled: noSel }, { label: 'Delete', icon: 'trash', key: 'Delete', action: actions.remove, disabled: noSel }, { label: 'Select all', key: 'Mod+A', action: selectAll, disabled: noDoc },
      '-', { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc }, { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Actual size', key: 'Mod+0', action: () => viewer.zoomTo(1), disabled: noDoc }, { label: 'Fit to window', icon: 'fitPage', key: 'Mod+1', action: () => viewer.fit(), disabled: noDoc, checked: () => viewer.mode === 'fit' },
      '-', { label: 'Line for safe printing', checked: () => !!prefs('safety'), disabled: () => !state.active?.print, action: () => { prefs('safety', !prefs('safety')); viewer.redraw(); } },
      '-', { label: 'Sidebar', icon: 'panelLeft', key: 'F4', action: toggleSidebar, checked: () => !document.body.classList.contains('side-collapsed') }, { label: 'Properties panel', icon: 'panelRight', key: 'F6', action: toggleInspector, checked: () => !document.body.classList.contains('insp-collapsed') },
      '-', { label: 'Theme', icon: 'palette', submenu: [['Light', 'light'], ['Dark', 'dark'], ['Same as system', 'system']].map(([label, v]) => ({ label, checked: () => getTheme() === v, action: () => applyTheme(v) })) },
      { label: 'Full screen', icon: 'fullscreen', key: 'F11', action: toggleFullscreen },
    ]],
    ['Insert', [
      { label: 'Text', icon: 'textT', key: 'T', action: () => addHeading(), disabled: noDoc }, { label: 'Picture…', icon: 'image', action: () => actions.addPicture(), disabled: noDoc }, { label: 'Drawings and shapes', icon: 'shapes', action: () => showTab('elements'), disabled: noDoc },
      { label: 'Rectangle', key: 'R', action: () => actions.addShape('rect'), disabled: noDoc }, { label: 'Circle', key: 'O', action: () => actions.addShape('ellipse'), disabled: noDoc }, { label: 'Line', icon: 'line', key: 'L', action: () => actions.addLine(), disabled: noDoc },
      '-', { label: 'QR code', icon: 'qr', action: () => actions.addQr(), disabled: noDoc }, { label: 'Calendar', icon: 'calendar', action: () => actions.addCalendar(), disabled: noDoc },
      '-', { label: 'Add a page', icon: 'plus', action: () => actions.addPage(), disabled: noDoc }, { label: 'Duplicate page', icon: 'duplicate', action: () => actions.duplicatePage(), disabled: noDoc }, { label: 'Delete page', icon: 'trash', action: () => actions.removePage(), disabled: () => noDoc() || state.active.pages.length < 2 },
    ]],
    ['Arrange', [
      { label: 'Edit text', icon: 'editText', key: 'Enter', action: () => viewer.startEdit(cur()), disabled: () => cur()?.type !== 'text' }, { label: 'Crop picture', icon: 'crop', key: 'Enter', action: actions.crop, disabled: () => cur()?.type !== 'image' },
      '-', { label: 'Group', icon: 'group', key: 'Mod+G', action: actions.group, disabled: few }, { label: 'Ungroup', icon: 'ungroup', key: 'Mod+Shift+G', action: actions.ungroup, disabled: () => !inGroup() }, lockItem(),
      '-', ...arrangeItems(),
      '-', { label: 'Align', icon: 'alignL', disabled: noSel, submenu: [['alignL', 'Left', 'l'], ['alignCH', 'Centre', 'ch'], ['alignR', 'Right', 'r'], ['alignT', 'Top', 't'], ['alignCV', 'Middle', 'cv'], ['alignB', 'Bottom', 'b']].map(([ic, label, how]) => ({ label, icon: ic, action: () => actions.align(how) })) },
      { label: 'Mirror', icon: 'flipH', action: () => actions.flip('fx'), disabled: noSel }, { label: 'Turn upside down', icon: 'flipV', action: () => actions.flip('fy'), disabled: noSel },
    ]],
    ['Tools', [
      { label: 'Change the size…', icon: 'resize', action: tools.resizeDialog, disabled: noDoc }, { label: 'Many from a list…', icon: 'batch', action: tools.bulkTool, disabled: noDoc },
      { label: 'Colours and fonts', icon: 'palette', action: () => showTab('design'), disabled: noDoc }, { label: 'Mix the colours', icon: 'sparkle', action: () => actions.shuffle(), disabled: noDoc }, { label: 'Layers', icon: 'layers', action: () => showTab('layers'), disabled: noDoc },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts }, { label: 'About Design Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') }, { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}
function selectAll() { const d = doc(); d.select(d.objects.filter(o => !o.lock && !o.hidden).map(o => o.id)); }
function addHeading() { const d = doc(); return actions.addText({ font: d.pair?.[0], wt: 700, k: 0.07 }); }
function showTab(id) { sidebar.show(id); if (isMobile()) { document.body.classList.remove('insp-open'); document.body.classList.add('side-open'); updateToolbar(); } else emit('layout'); }
function chooseTemplate(cat = 'all') {
  if (state.active) { showTab('templates'); sidebar.gallery?.show(cat); return; }
  startGallery?.show(cat);
  $('#startTemplates')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

function buildMenubar() {
  const mb = $('#menuBtn');
  mb.innerHTML = icon('menu', 20);
  mb.setAttribute('aria-label', t('Menu'));
  mb.addEventListener('click', () => { closeSheets(); const r = mb.getBoundingClientRect(); showMenu(menus().map(([label, items]) => ({ label, submenu: items })), r.left, r.bottom + 2); });
  const bar = $('#menubar');
  bar.replaceChildren(...menus().map(([label], k) => {
    const b = el('button.menubar-item', { role: 'menuitem', 'data-menu-trigger': '' }, t(label));
    const open = () => { const r = b.getBoundingClientRect(); bar.querySelectorAll('.open').forEach(n => n.classList.remove('open')); showMenu(menus()[k][1], r.left, r.bottom + 2, { onClose: () => b.classList.remove('open') }); b.classList.add('open'); };
    b.addEventListener('pointerdown', e => { e.preventDefault(); if (b.classList.contains('open')) closeMenus(); else open(); });
    b.addEventListener('pointerenter', () => { if (bar.querySelector('.open') && !b.classList.contains('open')) open(); });
    return b;
  }));
}
on('canvasmenu', ({ x, y }) => {
  const d = doc(), o = d.current;
  showMenu([
    ...(d.selection.length ? [
      o?.type === 'text' ? { label: 'Edit text', icon: 'editText', key: 'Enter', action: () => viewer.startEdit(o) } : null,
      ...(o?.type === 'image' ? [{ label: 'Replace picture…', icon: 'image', action: () => actions.replacePicture(o.id) }, { label: 'Crop picture', icon: 'crop', action: actions.crop }] : []),
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copyObjects() }, { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: actions.duplicate },
      few() ? null : inGroup() ? { label: 'Ungroup', icon: 'ungroup', key: 'Mod+Shift+G', action: actions.ungroup } : { label: 'Group', icon: 'group', key: 'Mod+G', action: actions.group },
      lockItem(), '-', ...arrangeItems(), '-', { label: 'Delete', icon: 'trash', key: 'Delete', action: actions.remove }] : [
      { label: 'Text', icon: 'textT', key: 'T', action: addHeading }, { label: 'Picture…', icon: 'image', action: () => actions.addPicture() }, { label: 'Drawings and shapes', icon: 'shapes', action: () => showTab('elements') },
      ...(clip ? [{ label: 'Paste', key: 'Mod+V', action: pasteObjects }] : []), '-', { label: 'Duplicate page', icon: 'duplicate', action: () => actions.duplicatePage() }, { label: 'Change the size…', icon: 'resize', action: tools.resizeDialog }, { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => tools.exportTool() }]),
  ].filter(Boolean), x, y);
});

// ─── Toolbar ──────────────────────────────────────────────────────────────────

const TOOLBAR = [
  { id: 'sidebar', icon: 'panelLeft', tip: 'Templates and elements', run: () => toggleSidebar(), mobile: true }, { id: 'inspector', icon: 'panelRight', tip: 'Properties', run: () => toggleInspector(), mobile: true }, '|m',
  { id: 'new', icon: 'filePlus', tip: 'New design', menu: newItems, always: true }, { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true }, { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: () => save() }, '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo }, { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo }, '|',
  { tool: 'select', icon: 'select', tip: 'Select', key: 'V' }, { tool: 'hand', icon: 'hand', tip: 'Hand', key: 'H' }, '|',
  { id: 'text', icon: 'textT', tip: 'Add text', key: 'T', run: () => addHeading(), label: 'Text' }, { id: 'picture', icon: 'image', tip: 'Add a picture', run: () => actions.addPicture(), label: 'Picture' }, { id: 'elements', icon: 'shapes', tip: 'Drawings and shapes', run: () => showTab('elements'), label: 'Elements' }, { id: 'qr', icon: 'qr', tip: 'Add a QR code', run: () => actions.addQr() }, '~',
  { id: 'bulk', icon: 'batch', tip: 'Many from a list', run: () => tools.bulkTool() }, { id: 'resize', icon: 'resize', tip: 'Change the size', run: () => tools.resizeDialog(), label: 'Size' },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: () => toggleInspector() },
];
function buildToolbar() {
  $('#toolbar').replaceChildren(...TOOLBAR.map(item => {
    if (item === '|') return el('div.tb-sep');
    if (item === '~') return el('div.grow');
    if (item === '|m') return el('div.tb-sep.m-only.m-first');
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, 'aria-label': t(item.tip), dataset: { id: item.id || '', tool: item.tool || '', always: item.always ? '1' : '' } });
    b.innerHTML = icon(item.icon, 20);
    if (item.mobile) b.classList.add('m-only'); else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    if (item.menu) { b.classList.add('has-menu'); b.append(el('span.tb-caret', { html: icon('chevronDown', 10) })); b.dataset.menuTrigger = ''; }
    b.addEventListener('click', () => {
      if (item.menu) { const r = b.getBoundingClientRect(); showMenu(item.menu(), r.left, r.bottom + 4); return; }
      if (item.tool) setTool(item.tool); else item.run();
    });
    return b;
  }));
  updateToolbar();
}
function updateToolbar() {
  const d = state.active, B = document.body.classList;
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const { tool, id } = b.dataset;
    b.disabled = !d && !b.dataset.always;
    if (tool) { const on_ = state.tool === tool; b.classList.toggle('on', on_); b.setAttribute('aria-pressed', String(on_)); }
    if (id === 'undo') b.disabled = !d?.canUndo;
    if (id === 'redo') b.disabled = !d?.canRedo;
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? B.contains('insp-open') : !B.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', B.contains('side-open'));
  }
}
on('tool', updateToolbar);
on('layout', () => { if (viewer.mode === 'fit') viewer.fit(); });
on('zoom', z => { const b = $('#zoomVal'); if (b) b.textContent = `${Math.round(z * 100)} %`; });

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const zoomSel = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' }, '100 %');
  zoomSel.addEventListener('click', () => { const r = zoomSel.getBoundingClientRect(); showMenu([{ label: 'Fit to window', icon: 'fitPage', action: () => viewer.fit(), checked: viewer.mode === 'fit' }, '-', ...[0.25, 0.5, 1, 2, 4].map(z => ({ label: `${Math.round(z * 100)} %`, raw: true, action: () => viewer.zoomTo(z), checked: viewer.mode === 'custom' && Math.abs(viewer.zoom - z) < 0.01 }))], r.left, r.top - 206); });
  const b = (id, ic, tip, key, run) => el('button.icon-btn.sm', { id, 'data-tip': tip, 'data-key': key, 'aria-label': t(tip), html: icon(ic, 16), onclick: run });
  $('#statusbar').replaceChildren(el('div.sb-group.sb-info', { id: 'sbInfo' }), el('div.sb-msg', { id: 'statusMsg' }), el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group', b('zoomOutB', 'zoomOut', 'Zoom out', 'Mod+-', () => viewer.zoomStep(-1)), zoomSel, b('zoomInB', 'zoomIn', 'Zoom in', 'Mod+=', () => viewer.zoomStep(1)), b('fitP', 'fitPage', 'Fit to window', 'Mod+1', () => viewer.fit())));
}

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open) sidebar.show(sidebar.tab);
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  sidebar.show(document.body.classList.contains('side-collapsed') ? sidebar.tab : null);
  emit('layout');
}
function toggleInspector() {
  if (isMobile()) {
    const open = !document.body.classList.contains('insp-open');
    document.body.classList.remove('side-open');
    document.body.classList.toggle('insp-open', open);
  } else {
    document.body.classList.toggle('insp-collapsed');
    prefs('inspector', !document.body.classList.contains('insp-collapsed'));
    emit('layout');
  }
  updateToolbar();
}
$('#mBackdrop').addEventListener('click', closeSheets);
function toggleFullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); }
function applyTheme(theme) {
  setTheme(theme);
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches), btn = $('#themeBtn');
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  btn.innerHTML = icon(dark ? 'sun' : 'moon', 16);
  btn.dataset.tip = dark ? 'Light mode' : 'Dark mode';
  btn.setAttribute('aria-label', t(btn.dataset.tip));
}
onThemeChange(applyTheme);
$('#themeBtn').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
{ // Sidebar splitter
  const split = $('#sideSplitter'), saved = prefs('sideWidth');
  if (saved) document.documentElement.style.setProperty('--side-w', `${saved}px`);
  split.addEventListener('pointerdown', e => {
    e.preventDefault();
    split.setPointerCapture(e.pointerId);
    const panel = $('#sidePanel'), start = panel.getBoundingClientRect().width, sx = e.clientX;
    const mv = ev => document.documentElement.style.setProperty('--side-w', `${Math.max(250, Math.min(520, start + ev.clientX - sx))}px`);
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); emit('layout'); };
    split.addEventListener('pointermove', mv); split.addEventListener('pointerup', up);
  });
}

// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['File', [['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as'], ['Mod+E', 'Export'], ['Mod+Shift+C', 'Copy the page as a picture'], ['Mod+V', 'Paste a picture or text']]],
    ['Editing', [['T', 'Add text'], ['R', 'Rectangle'], ['O', 'Circle'], ['L', 'Line'], ['Enter', 'Edit text or crop'], ['Mod+D', 'Duplicate'], ['Mod+G', 'Group'], ['Mod+L', 'Lock'], ['Delete', 'Delete'], ['↑ ↓ ← →', 'Move (Shift: further)'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo']]],
    ['View', [['V', 'Select'], ['H', 'Hand'], ['Space', 'Hold to move the view'], ['Page ↑ ↓', 'Previous or next page'], ['Mod+=', 'Zoom in'], ['Mod+-', 'Zoom out'], ['Mod+1', 'Fit to window'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({ title: 'Keyboard shortcuts', width: 760, buttons: [{ label: 'Close', value: true, primary: true }], body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', keyLabel(k))), el('dd', t(d))]))))) });
}
function showAbout() {
  dialog({ title: 'About Design Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }], body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }), el('h2', APP),
    el('p', t('Flyers, posts, cards and certificates, made entirely in your browser. Your designs and pictures stay on this computer and are never uploaded anywhere.')),
    el('p', t('All templates, drawings and sample pictures were made for Design Studio. You can use them freely, also for your business.')),
    el('p.muted', t('The fonts are free under the SIL Open Font License. Symbols: Phosphor Icons (MIT). Text is drawn with opentype.js, files are packed with fflate, PDF files are made with our own writer. Works offline once loaded.'))) });
}

// ─── Start screen ─────────────────────────────────────────────────────────────

let recentCache = [], startGallery = null;
async function openRecent(r) {
  try {
    if (r.handle) {
      if ((await r.handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted' && (await r.handle.requestPermission?.({ mode: 'readwrite' })) !== 'granted') return;
      return openFile(await r.handle.getFile(), { handle: r.handle, recentId: r.id });
    }
    if (r.bytes) return openFile(new File([r.bytes], r.name), { recentId: r.id });
  } catch (err) { console.info('recent', err); }
  toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
}
async function bulkTask() { const d = doc() || await newFrom('ce-classic'); if (d) return tools.bulkTool(); }
async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), keeper.list()]);
  recentCache = list;
  if (state.active) return;
  const n = c => TEMPLATES.filter(x => x.cat === c).length, root = $('#start');
  const card = (ic, title, desc, fn, id, p) => el('button.start-card', { onclick: fn, dataset: { task: id } }, el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc, p))));
  const tile = r => el('button.recent', { title: r.name, onclick: () => openRecent(r) }, el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('design', 32) })), el('div.recent-name', r.name), el('div.recent-meta', new Date(r.date).toLocaleDateString(LANG)),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } }));
  startGallery ||= gallery({ root, actions, columns: '.wide' });
  root.replaceChildren(el('div.start-inner.ds-start',
    el('div.start-hero', el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }), el('div', el('h1', APP), el('p', t('Flyers, posters, social posts, business cards and certificates from {n} free templates. No account, no watermark.', { n: TEMPLATES.length })))),
    keeper.section(lost, { t, title: 'Unsaved designs from your last visit', open: openUnsaved, refresh: renderStart, icon: icon('design', 32), close: icon('close', 12) }),
    el('div.start-grid',
      card('flyer', 'Flyer or poster', '{n} templates for events, offers and clubs', () => chooseTemplate('flyer'), 'flyer', { n: n('flyer') + n('poster') }), card('heart', 'Social post', '{n} templates for posts, stories and banners', () => chooseTemplate('post'), 'post', { n: n('post') + n('story') + n('banner') }),
      card('card', 'Business card', 'Front and back, many on one sheet to cut out', () => chooseTemplate('card'), 'card'), card('award', 'Certificate', 'Also one for every name on a list', () => chooseTemplate('certificate'), 'certificate'),
      card('flower', 'Invitation', 'Birthday, wedding, party and greeting cards', () => chooseTemplate('invitation'), 'invitation'), card('menuCard', 'Menu or price list', 'For cafés, restaurants and salons', () => chooseTemplate('menu'), 'menu'),
      card('batch', 'Many from a list', 'Name badges or vouchers from a spreadsheet', bulkTask, 'bulk'), card('filePlus', 'Empty design', 'Any size in mm, inches or pixels', newSize, 'empty')),
    el('div.start-drop.ds-drop', { id: 'startDrop' }, el('div', { html: icon('images', 26) }), el('div.ds-drop-text', el('div.sd-title', t('Drop a picture or a .design file here')), el('div.sd-check', t('Your files are processed on this computer and are never uploaded.'), ' ', checkNote())), el('button.btn.primary', { onclick: openDialog, 'data-key': 'Mod+O' }, t('Open a file…'))),
    recentCache.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent designs')), el('div.grow'), el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentCache.slice(0, 12).map(tile))) : null,
    el('div.start-recent', { id: 'startTemplates' }, el('div.start-h', el('span', t('Templates'))), startGallery.node)));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

{
  let depth = 0;
  const has = (e, type) => [...(e.dataTransfer?.types || [])].includes(type), files = e => has(e, 'Files');
  addEventListener('dragenter', e => { if (!files(e)) return; depth++; document.body.classList.add('dragging-files'); $('#dropHint').firstElementChild.textContent = t(state.active ? 'Drop a picture onto a frame, or anywhere to add it' : 'Drop a picture or a .design file here'); });
  addEventListener('dragleave', e => { if (!files(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (files(e) || (has(e, DRAG) && e.target.closest?.('#viewerWrap'))) { e.preventDefault(); if (!files(e)) e.dataTransfer.dropEffect = 'copy'; } });
  addEventListener('drop', async e => {
    const at = state.active && viewer.point(e);
    if (has(e, DRAG) && state.active) {
      e.preventDefault();
      let it = {}; try { it = JSON.parse(e.dataTransfer.getData(DRAG)); } catch { return; }
      if (it.art) actions.addArt(it.art, at); else if (it.shape) actions.addShape(it.shape, at); else if (it.scene) actions.useScene(it.scene, at); else if (it.asset) actions.useAsset(it.asset, at);
      else if (it.symbol) { const s = (await icons()).find(i => i.n === it.symbol); if (s) actions.addSymbol(s, at); }
      return;
    }
    if (!files(e)) return;
    e.preventDefault();
    depth = 0;
    document.body.classList.remove('dragging-files');
    const list = [...e.dataTransfer.files], handles = await Promise.all([...e.dataTransfer.items].filter(i => i.kind === 'file').map(i => i.getAsFileSystemHandle?.().catch(() => null)));
    for (const [i, f] of list.entries()) if (isDesign(f) || !state.active || !isPicture(f)) await openFile(f, { handle: isDesign(f) ? handles[i] : null }); else await actions.addPicture(f, list.length === 1 ? at : null);
  });
}

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(TEXTAREA|SELECT)$/.test(n.tagName) || (n.tagName === 'INPUT' && !/^(range|checkbox|radio|color|button)$/.test(n.type)));
document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase(), typing = isTyping(e.target), d = state.active;
  if (document.querySelector('.backdrop.show')) return;
  if (mod && !e.altKey) {
    const run = { o: openDialog, s: () => (e.shiftKey ? saveAs() : save()), e: () => d && tools.exportTool(), '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1), 0: () => viewer.zoomTo(1), 1: () => viewer.fit(), w: isMac && d ? () => closeDoc(d) : null }[k];
    if (run) { e.preventDefault(); if (d || k === 'o') run(); return; }
    if (k === 'c' && e.shiftKey && d) { e.preventDefault(); copyPicture(); return; }
    if (typing || !d) return;
    if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    if (k === 'y') { e.preventDefault(); redo(); }
    if (k === 'c' && copyObjects()) e.preventDefault();
    if (k === 'x' && copyObjects(true)) e.preventDefault();
    if (k === 'd') { e.preventDefault(); actions.duplicate(); }
    if (k === 'a') { e.preventDefault(); selectAll(); }
    if (k === 'g') { e.preventDefault(); if (e.shiftKey) actions.ungroup(); else actions.group(); }
    if (k === 'l' && d.selection.length) { e.preventDefault(); actions.lock(!d.selected.every(o => o.lock)); }
    if ((e.code === 'BracketRight' || k === ']') && d.selection.length) { e.preventDefault(); actions.order(e.shiftKey ? 2 : 1); }
    if ((e.code === 'BracketLeft' || k === '[') && d.selection.length) { e.preventDefault(); actions.order(e.shiftKey ? -2 : -1); }
    return;
  }
  if (mod && e.altKey && e.code === 'KeyN') { e.preventDefault(); newSize(); return; }
  if (e.key === 'F4' && !e.ctrlKey) { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (!isMac && e.ctrlKey && e.key === 'F4' && d) { e.preventDefault(); closeDoc(d); return; }
  if (typing) { if (e.key === 'Escape') { if (viewer.editing) viewer.stopEdit(); else e.target.blur(); viewer.root.focus({ preventScroll: true }); } return; }
  if (e.key === '?') { showShortcuts(); return; }
  if (!d || e.altKey || e.ctrlKey || e.metaKey) return;
  const onButton = e.target.closest?.('button, [role=button], input, summary, .menu');
  if (e.key === 'Escape') { if (viewer.cropping) viewer.stopCrop(); else if (state.tool !== 'select') setTool('select'); else d.select([]); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); actions.remove(); return; }
  if (e.key === ' ' && !onButton) { e.preventDefault(); viewer.spaceDown = true; viewer.root.classList.add('space-pan'); return; }
  if (e.key === 'Enter' && !onButton) { if (viewer.cropping) viewer.stopCrop(); else if (d.current?.type === 'text') { e.preventDefault(); viewer.startEdit(d.current); } else actions.crop(); return; }
  if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); const p = d.pages[d.index + (e.key === 'PageDown' ? 1 : -1)]; if (p) d.goto(p.id); return; }
  if (/^Arrow/.test(e.key) && d.selection.length && e.target.type !== 'range') {
    e.preventDefault();
    const n = (d.print ? 96 / 25.4 / 2 : Math.max(1, Math.round(d.w / 1000))) * (e.shiftKey ? 10 : 1);
    actions.move(...{ ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key]);
    return;
  }
  if (e.shiftKey || e.repeat) return;
  const run = { v: () => setTool('select'), h: () => setTool('hand'), t: addHeading, r: () => actions.addShape('rect'), o: () => actions.addShape('ellipse'), l: () => actions.addLine() }[k];
  if (run) { e.preventDefault(); run(); }
});
document.addEventListener('keyup', e => { if (e.key === ' ') { viewer.spaceDown = false; viewer.root.classList.remove('space-pan'); } });

// ─── Start ────────────────────────────────────────────────────────────────────

const pdfFile = async () => { const d = state.active; viewer.stopEdit(); return { blob: new Blob([await pdfBytes(d)], { type: 'application/pdf' }), name: `${d.name}.pdf` }; };
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: { png: async () => { const d = state.active; viewer.stopEdit(); return { blob: await rasterBlob(d, d.page, { type: 'png' }), name: `${d.name}.png` }; }, pdf: pdfFile },
  enabled: () => !!state.active,
  items: exportItems,
  pages: async () => { const d = state.active; viewer.stopEdit(); return { name: d.name, pdf: await pdfBytes(d) }; },
});

document.body.classList.add('no-doc');
buildMenubar();
buildToolbar();
buildStatus();
renderChrome();
renderStart();

if ('launchQueue' in window) launchQueue.setConsumer(async params => { for (const h of params.files || []) openFile(await h.getFile(), { handle: isDesign(h) ? h : null }); });
if ('serviceWorker' in navigator && !navigator.webdriver && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js), and ?new=<template> ───
const kinds = Object.fromEntries([...CATEGORIES.map(([id]) => id), 'all'].map(id => [id === 'all' ? 'templates' : id, async () => { await renderStart(); chooseTemplate(id); }]));
registerEntry({ active: () => state.active, noFile: [...Object.keys(kinds), 'bulk', 'qr'], tasks: { open: async list => { for (const f of list) await openFile(f); }, ...kinds, bulk: bulkTask, qr: async () => { newEmpty(); actions.addQr(); } } });
{
  const id = new URLSearchParams(location.search).get('new');
  if (id) { history.replaceState(null, '', location.pathname); if (byId(id)) newFrom(id); }
}

window.designStudio = { state, app, viewer, sidebar, inspector, pages, actions, tools, recent, keeper, mine, newFrom, newEmpty, openFile, save, saveAs, saveTemplate, undo, redo, setTool, closeDoc, writeDesign, readDesign, renderStart, menus, chooseTemplate, showTab, TEMPLATES, DesignDoc };
