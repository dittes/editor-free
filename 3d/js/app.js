// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts, start screen.

import { state, emit, on, prefs, dims } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, download, pickFiles as pick, initTooltips, keyLabel, isMac } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { registerEntry } from '../../shared/entry.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { ModelDoc, uid, boxOf, sizeOfParts } from './doc.js';
import { Viewer } from './viewer.js';
import { Sidebar, gallery, reportRepair, DEG } from './sidebar.js';
import { Inspector } from './inspector.js';
import { actions, fail, working } from './actions.js';
import * as tools from './tools.js';
import { run, busy, GeoError } from './geo.js';
import { MODELS, TEMPLATES, SHAPES } from './models/index.js';
import * as recent from './recent.js';
import { unsaved } from '../../shared/unsaved.js';

const APP = '3D Studio';
const MODE_INFO = { move: ['move', 'Move', 'G'], rotate: ['rotate', 'Turn', 'R'], scale: ['scale', 'Resize', 'S'], flat: ['flat', 'Lay on a side', 'F'], measure: ['measure', 'Measure', 'M'], cut: ['knife', 'Cut', 'C'] };

// ─── Boot ─────────────────────────────────────────────────────────────────────

const viewer = new Viewer($('#viewer'), actions);
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel') });
const inspector = new Inspector($('#inspector'));

const app = { viewer, sidebar, actions, saveFile, knows: id => MODELS.has(id) };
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
  state.active = doc;
  document.body.classList.toggle('no-doc', !doc);
  document.body.classList.toggle('has-doc', !!doc);
  viewer.setDoc(doc);
  sidebar.setDoc(doc);
  inspector.setDoc(doc);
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
    const tab = el(`div.tab${doc === state.active ? '.on' : ''}`, { role: 'tab', title: doc.name, 'aria-selected': String(doc === state.active) },
      el('span.tab-icon', { html: icon('cube', 15) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New project', 'data-key': 'Mod+Alt+N', 'aria-label': t('New project'), html: icon('plus', 16), onclick: () => newProject() }));
  document.body.classList.toggle('multi-tab', state.docs.length > 1);
}

// A copy of unsaved work stays in this browser until it is saved or closed
const thumbs = new Map();
const keeper = unsaved('3dstudio', { write: async doc => (doc.parts.length || doc.rescued ? tools.nativeBytes(doc) : null), thumb: doc => thumbs.get(doc.id) || null, busy: () => !!viewer.live });
async function openUnsaved(r) {
  const doc = await openFile(new File([r.bytes], `${tools.stem(r.name)}.3mf`), { rescued: true });
  if (!doc) return;
  doc.name = r.name; doc.rescued = true; doc.dirty = true; doc.savedSnap = null;
  keeper.replaces(doc, r.id);
  renderChrome();
}

let chromeQueued = false;
function addDoc(doc) {
  state.docs.push(doc);
  doc.addEventListener('change', () => {
    if (doc === state.active && !chromeQueued) { chromeQueued = true; requestAnimationFrame(() => { chromeQueued = false; renderChrome(); }); }
    scheduleThumb(doc);
  });
  doc.addEventListener('select', () => { renderStatus(); updateToolbar(); });
  doc.addEventListener('saved', () => renderChrome());
  keeper.watch(doc);
  activate(doc);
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
  const i = state.docs.indexOf(doc);
  state.docs.splice(i, 1);
  keeper.close(doc);
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  return true;
}


function newProject(name) {
  const doc = new ModelDoc(typeof name === 'string' ? name : t('New project'));
  doc.fresh = typeof name !== 'string';
  addDoc(doc);
  setMode('move');
  return doc;
}
on('new', newProject);
on('fit', () => requestAnimationFrame(() => viewer.look('iso')));
on('repaired', reportRepair);
on('panel', showPanel);

// ─── Opening files ────────────────────────────────────────────────────────────

const MODEL_EXT = ['.stl', '.3mf', '.obj', '.ply', '.glb', '.gltf'];
const OPEN_EXT = [...MODEL_EXT, '.svg', '.png', '.jpg', '.jpeg', '.webp'];
const isPicture = f => (/^image\//.test(f.type) && f.type !== 'image/svg+xml') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name);

/** Reads a model file into parts standing on the plate. */
async function readModel(file, doc) {
  const buf = await file.arrayBuffer();
  const r = await working('Opening…', () => run('parse', { buf, name: file.name }, [buf]));
  if (!r) return null;
  const { parts: read, own } = tools.restore(doc, r);
  let parts = read;
  if (!own) { const b = boxOf(parts), by = [-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]]; parts = parts.map(p => ({ ...p, p: p.p.map((v, i) => v + by[i]) })); }
  for (const n of r.notes || []) toast(t(n === 'cut' ? 'The file ends too early. What could be read is shown.' : 'This file type has no unit. Millimetres are assumed.'), { kind: 'warn', timeout: 5000 });
  return { parts, own };
}

/** Opens a file in a new tab, or adds it to the open project (add). */
async function openFile(file, { handle = null, recentId = null, rescued = false, add = false } = {}) {
  if (/\.svg$/i.test(file.name) || file.type === 'image/svg+xml') { if (!add && state.active?.parts.length) newProject(tools.stem(file.name)); return (await tools.svgTool(await file.text(), file.name)) ? state.active : null; }
  if (isPicture(file)) { if (!add && state.active?.parts.length) newProject(tools.stem(file.name)); return (await tools.pictureModel(file)) ? state.active : null; }
  if (!MODEL_EXT.some(x => file.name.toLowerCase().endsWith(x))) { toast(t('"{name}" is not a 3D model. STL, 3MF, OBJ, PLY, GLB, SVG and pictures can be opened.', { name: file.name }), { kind: 'warn', timeout: 6000 }); return null; }
  try {
    const doc = add && state.active ? state.active : new ModelDoc(file.name), plate = doc.plate, gens = doc.gens, r = await readModel(file, doc);
    if (!r) return null;
    if (add && state.active === doc) {
      const fresh = doc.gens === gens ? {} : doc.gens;
      doc.plate = plate; doc.gens = gens;
      actions.place(r.parts, 'Add file', { gens: fresh });
      return doc;
    }
    doc.parts = r.parts;
    doc.savedSnap = doc.snapshot();
    if (r.parts.length === 1) doc.selection = new Set([r.parts[0].id]);
    doc.fileHandle = r.own ? handle : null;
    addDoc(doc); setMode('move');
    if (rescued) return doc;
    const bad = doc.parts.filter(p => !p.mesh.info.ok).length, small = sizeOfParts(doc.parts);
    if (bad) toast(t('This model has holes or damaged spots.'), { kind: 'warn', timeout: 9000, action: { label: t('Repair'), run: () => actions.repair(doc.parts.filter(p => !p.mesh.info.ok)) } });
    else if (Math.max(...small) < 8) { toast(t('This model is very small: {size}. Look at the print check.', { size: dims(small) }), { kind: 'warn', timeout: 7000, action: { label: t('Print check'), run: () => showPanel('check') } }); }
    doc.recentId = recentId || uid('r');
    const keep = handle ? null : file.size < 60e6 ? new Uint8Array(await file.arrayBuffer()) : null;
    if (handle || keep) recent.remember({ id: doc.recentId, name: file.name, size: file.size, handle, bytes: keep }).then(id => { doc.recentId = id; scheduleThumb(doc, 600); });
    return doc;
  } catch (err) { fail(err, file.name); return null; }
}

/** The first file opens, more files dropped together join it on the same plate. */
async function openFiles(files, handles = [], { add = false } = {}) {
  const models = files.filter(f => !isPicture(f) && !/\.svg$/i.test(f.name));
  for (let i = 0; i < files.length; i++) await openFile(files[i], { handle: handles[i] || null, add: add || (i > 0 && models.length > 1 && !!state.active) });
  if (files.length > 1 && state.active?.parts.length) { actions.arrange(); }
}

async function openDialog(opts = {}) {
  const add = opts.add === true;
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('3D models, drawings and pictures'), accept: { 'model/stl': MODEL_EXT, 'image/*': OPEN_EXT.slice(MODEL_EXT.length) } }] });
      return openFiles(await Promise.all(handles.map(h => h.getFile())), handles, { add });
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  const files = await pick({ accept: OPEN_EXT.join(','), multiple: true });
  if (files.length) openFiles(files, [], { add });
}

// ─── Saving ───────────────────────────────────────────────────────────────────

const nativeName = name => `${tools.safe(tools.stem(name))}.3mf`;

async function save() {
  const doc = state.active;
  if (!doc) return false;
  if (!doc.fileHandle?.createWritable) return saveAs();
  try {
    const bytes = await tools.nativeBytes(doc), w = await doc.fileHandle.createWritable();
    await w.write(bytes); await w.close();
    doc.markSaved();
    toast(t('Saved'), { kind: 'success', timeout: 1600 });
    return true;
  } catch (err) {
    if (err.name === 'AbortError') return false;
    if (err instanceof GeoError) { fail(err); return false; }
    console.warn(err);
  }
  return saveAs();
}

async function saveAs() {
  const doc = state.active;
  if (!doc) return false;
  let bytes;
  try { bytes = await tools.nativeBytes(doc); } catch (err) { fail(err); return false; }
  const handle = await saveFile(bytes, nativeName(doc.name), 'model/3mf', { quiet: true });
  if (handle === false) return false;
  if (handle) { doc.fileHandle = handle; doc.name = handle.name; } else doc.name = nativeName(doc.name);
  doc.markSaved();
  recent.remember({ id: doc.recentId || uid('r'), name: doc.name, size: bytes.length, handle: handle || null, bytes: handle ? null : bytes }).then(id => { doc.recentId = id; scheduleThumb(doc, 300); });
  return true;
}

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveFile(data, name, mime = 'application/octet-stream', { quiet = false } = {}) {
  const ext = name.split('.').pop().toLowerCase();
  if (window.showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: ext.toUpperCase(), accept: { [mime]: [`.${ext}`] } }] });
      const w = await handle.createWritable();
      await w.write(data); await w.close();
      if (!quiet) toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' });
      return handle;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    }
  }
  download(data instanceof Blob ? data : new Blob([data], { type: mime }), name);
  return null;
}


// ─── Tools ────────────────────────────────────────────────────────────────────

function setMode(mode) {
  if (!MODE_INFO[mode]) return;
  if (mode === 'cut' && !state.active?.visible.length) { actions.need(); return; }
  tools.closeBar();
  viewer.setMode(mode);
  if (mode === 'cut') tools.cutTool();
  if (isMobile()) closeSheets();
  updateToolbar();
}
Object.assign(actions, {
  setMode, closeSheets: () => { if (isMobile()) closeSheets(); },
  toggleOver() { const on_ = document.body.classList.toggle('show-over'); viewer.setOverhang(on_ ? DEG : null); updateToolbar(); },
});

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() {
  const label = state.active?.undo();
  if (label) toastStatus(t('Undo: {what}', { what: t(label) }));
}
function redo() {
  const label = state.active?.redo();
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

const noDoc = () => !state.active, empty = () => !state.active?.visible.length, none = () => !state.active?.targets().length, few = () => !state.active || state.active.units(state.active.selected).length < 2;

function exportItems() {
  return [
    { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => tools.exportTool(), disabled: empty },
    '-',
    { label: 'For the slicer (3MF)', icon: 'printer', action: () => tools.quickExport('3mf'), disabled: empty },
    { label: 'STL', icon: 'cube', action: () => tools.quickExport('stl'), disabled: empty },
    { label: 'OBJ', icon: 'cube', action: () => tools.quickExport('obj'), disabled: empty },
    { label: 'GLB', icon: 'cube', action: () => tools.quickExport('glb'), disabled: empty },
    '-',
    { label: 'Picture (PNG)…', icon: 'image', action: () => tools.pictureTool(), disabled: empty },
  ];
}
const shapeItems = () => SHAPES.map(m => ({ label: m.name, action: () => actions.addModel(m.id) }));
function partItems() {
  return [
    { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: actions.duplicate, disabled: none },
    { label: 'Several copies…', icon: 'arrange', action: tools.copiesTool, disabled: none },
    '-',
    { label: 'Lay on a side…', icon: 'flat', key: 'F', action: () => setMode('flat'), disabled: empty },
    { label: 'Best side down', icon: 'best', action: actions.bestSide, disabled: none },
    { label: 'Onto the plate', icon: 'drop', action: actions.drop, disabled: none },
    { label: 'Mirror', icon: 'mirror', disabled: none(), submenu: ['X', 'Y', 'Z'].map((a, i) => ({ label: a, raw: true, action: () => actions.mirror(i) })) },
    '-',
    { label: 'Combine', icon: 'union', key: 'Mod+J', action: () => actions.combine('union'), disabled: () => (state.active?.selected.length || 0) < 2 },
    { label: 'Cut out', icon: 'subtract', action: () => actions.combine('subtract'), disabled: few },
    { label: 'Keep overlap', icon: 'intersect', action: () => actions.combine('intersect'), disabled: few },
    { label: 'Group', icon: 'group', key: 'Mod+G', action: actions.group, disabled: few },
    { label: 'Ungroup', key: 'Mod+Shift+G', action: actions.ungroup, disabled: () => !state.active?.selected.some(p => p.group) },
    '-',
    { label: 'Hide', icon: 'eyeOff', key: 'H', action: () => actions.toggle(state.active.selected.map(p => p.id), 'hidden'), disabled: () => !state.active?.selected.length },
    { label: 'Delete', icon: 'trash', key: 'Delete', action: actions.remove, disabled: () => !state.active?.selected.length },
  ];
}

function menus() {
  return [
    ['File', [
      { label: 'New project', icon: 'filePlus', key: 'Mod+Alt+N', action: () => newProject() },
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: () => openDialog() },
      { label: 'Add a file to the plate…', icon: 'plus', action: () => openDialog({ add: true }), disabled: noDoc },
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
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      { label: 'Cut to clipboard', key: 'Mod+X', action: actions.cut, disabled: none },
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: actions.copy, disabled: none },
      { label: 'Paste', key: 'Mod+V', action: actions.paste, disabled: () => !state.active || !actions.clip },
      { label: 'Select all', key: 'Mod+A', action: selectAll, disabled: empty },
      '-',
      { label: 'Units', icon: 'ruler', submenu: [['mm', 'Millimetres'], ['in', 'Inches']].map(([u, label]) => ({ label, checked: () => (prefs('unit') || 'mm') === u, action: () => { prefs('unit', u); emit('unit'); renderStatus(); viewer.draw(); } })) },
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Show everything', icon: 'fit', key: '0', action: () => viewer.fit(), disabled: noDoc },
      { label: 'From the front left', icon: 'cube', key: '1', action: () => viewer.look('iso'), disabled: noDoc },
      { label: 'From above', icon: 'viewTop', key: '2', action: () => viewer.look('top'), disabled: noDoc },
      { label: 'From the front', icon: 'viewFront', key: '3', action: () => viewer.look('front'), disabled: noDoc },
      { label: 'From the right', icon: 'viewSide', key: '4', action: () => viewer.look('right'), disabled: noDoc },
      '-',
      { label: 'Show overhangs', icon: 'overhang', key: 'O', checked: () => document.body.classList.contains('show-over'), action: () => actions.toggleOver(), disabled: noDoc },
      { label: 'Look inside', icon: 'layers', key: 'L', checked: () => !viewer.layerBox.hidden, action: () => viewer.toggleLayers(), disabled: noDoc },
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
    ['Add', [
      { label: 'Ready-made models', icon: 'template', action: () => openPanel('models') },
      { label: 'Basic shapes', icon: 'shapes', submenu: shapeItems() },
      { label: 'Text', icon: 'text', key: 'T', action: () => actions.addModel('text') },
      '-',
      { label: 'Picture as relief or light picture…', icon: 'image', action: pictureTask },
      { label: 'Drawing (SVG)…', icon: 'fileText', action: svgTask },
      { label: '3D file…', icon: 'open', action: () => openDialog({ add: true }) },
    ]],
    ['Model', partItems()],
    ['Tools', [
      { label: 'Print check', icon: 'checkup', action: () => showPanel('check'), disabled: noDoc },
      { label: 'Repair', icon: 'repair', action: () => actions.repair(), disabled: empty },
      { label: 'Arrange on the plate', icon: 'arrange', key: 'A', action: () => actions.arrange(), disabled: empty },
      '-',
      { label: 'Cut…', icon: 'knife', key: 'C', action: () => setMode('cut'), disabled: empty },
      { label: 'Split into pieces', icon: 'split', action: actions.split, disabled: none },
      { label: 'Simplify…', icon: 'simplify', action: tools.simplifyTool, disabled: none },
      { label: 'Measure', icon: 'measure', key: 'M', action: () => setMode('measure'), disabled: empty },
      { label: 'Scale to fit the printer', icon: 'scale', action: actions.fitPlate, disabled: empty },
      '-',
      { label: 'Printer…', icon: 'printer', action: tools.printerTool },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About 3D Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}
function selectAll() { const d = state.active; d?.select(d.visible.map(p => p.id)); }

/** A side panel that needs a project: opens an empty one first. */
function openPanel(tab) { if (!state.active) newProject(); showPanel(tab); }
function showPanel(tab) {
  sidebar.show(tab);
  if (isMobile()) { document.body.classList.remove('insp-open'); document.body.classList.add('side-open'); updateToolbar(); }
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
  { id: 'new', icon: 'filePlus', tip: 'New project', key: 'Mod+Alt+N', run: () => newProject(), always: true },
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: () => openDialog(), always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  ...Object.entries(MODE_INFO).map(([m, [ic, tip, key]]) => ({ id: `mode-${m}`, icon: ic, tip, key, run: () => setMode(viewer.mode === m && !['move', 'rotate', 'scale'].includes(m) ? 'move' : m) })),
  '|',
  { id: 'union', icon: 'union', tip: 'Combine', key: 'Mod+J', run: () => actions.combine('union') },
  { id: 'subtract', icon: 'subtract', tip: 'Cut out', run: () => actions.combine('subtract') },
  { id: 'duplicate', icon: 'duplicate', tip: 'Duplicate', key: 'Mod+D', run: () => actions.duplicate() },
  { id: 'arrange', icon: 'arrange', tip: 'Arrange on the plate', key: 'A', run: () => actions.arrange() },
  '~',
  { id: 'repair', icon: 'repair', tip: 'Repair', label: 'Repair', run: () => actions.repair() },
  { id: 'check', icon: 'checkup', tip: 'Print check', label: 'Print check', run: () => showPanel('check') },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: toggleInspector },
];

function buildToolbar() {
  const nodes = TOOLBAR.map(item => {
    if (item === '|') return el('div.tb-sep');
    if (item === '~') return el('div.grow');
    if (item === '|m') return el('div.tb-sep.m-only.m-first');
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, 'aria-label': t(item.tip), dataset: { id: item.id, always: item.always ? '1' : '' }, html: icon(item.icon, 20) });
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    b.addEventListener('click', () => { if (state.active || item.always || item.mobile) item.run(); });
    return b;
  });
  $('#toolbar').replaceChildren(...nodes);
  updateToolbar();
}

function updateToolbar() {
  const d = state.active, cl = document.body.classList, n = d?.visible.length || 0, sel = d ? d.units(d.selected).length : 0;
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const id = b.dataset.id;
    b.disabled = !d && !b.dataset.always;
    if (id.startsWith('mode-')) { const on_ = !!d && id === `mode-${viewer.mode}`; b.classList.toggle('on', on_); b.setAttribute('aria-pressed', String(on_)); b.disabled = !n; }
    if (id === 'undo') b.disabled = !d?.canUndo;
    if (id === 'redo') b.disabled = !d?.canRedo;
    if (id === 'union') b.disabled = (d?.selected.length || 0) < 2;
    if (id === 'subtract') b.disabled = sel < 2;
    if (id === 'duplicate') b.disabled = !d?.targets().length;
    if (['arrange', 'repair', 'check'].includes(id)) b.disabled = !n;
    if (id === 'repair') b.classList.toggle('alert', !!d?.visible.some(p => !p.mesh.info.ok));
    if (id === 'sidebar') { b.disabled = false; b.classList.toggle('on', cl.contains('side-open')); }
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? cl.contains('insp-open') : !cl.contains('insp-collapsed'));
  }
}
on('partmenu', ({ x, y }) => showMenu(partItems(), x, y));

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  $('#statusbar').replaceChildren(
    el('div.sb-group.sb-info', { id: 'sbInfo' }),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')));
}

function renderStatus() {
  const d = state.active, info = $('#sbInfo');
  if (!info) return;
  if (!d) { info.textContent = ''; return; }
  const s = d.selected.filter(p => !p.hidden), list = s.length ? s : d.visible, n = d.units(list).length, tri = list.reduce((a, p) => a + p.mesh.idx.length / 3, 0);
  info.textContent = list.length ? [s.length ? t('{n} selected', { n }) : n === 1 ? t('1 model') : t('{n} models', { n }), dims(sizeOfParts(list)), t('{n} triangles', { n: tri.toLocaleString(LANG) })].join(' · ') : t('Empty plate');
}
on('unit', renderStatus);

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'models');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'models'); else sidebar.show(null);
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
  viewer?.retheme();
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
    const mv = ev => { const w = Math.max(220, Math.min(480, start + ev.clientX - sx)); document.documentElement.style.setProperty('--side-w', `${w}px`); };
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); emit('layout'); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();


// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Mouse', [['', 'Drag empty space: look around'], ['', 'Right mouse button: move the view'], ['', 'Wheel: zoom'], ['', 'Click: select, with Shift several'], ['', 'Double-click: one part of a group'], ['', 'Drag a selected model: move it on the plate'], ['', 'Shift while dragging: without steps']]],
    ['Tools', [...Object.values(MODE_INFO).map(([, n, k]) => [k, n]), ['A', 'Arrange on the plate'], ['T', 'Text'], ['O', 'Show overhangs'], ['L', 'Look inside'], ['0 – 4', 'Views']]],
    ['Model', [['Mod+D', 'Duplicate'], ['Mod+J', 'Combine'], ['Mod+G', 'Group'], ['Mod+Shift+G', 'Ungroup'], ['Delete', 'Delete'], ['← → ↑ ↓', 'Move by 1 mm, with Shift by 10 mm'], ['H', 'Hide'], ['Mod+A', 'Select all'], ['Mod+C', 'Copy'], ['Mod+V', 'Paste']]],
    ['File', [['Mod+Alt+N', 'New project'], ['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as'], ['Mod+E', 'Export'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 820, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => (k ? [el('dt', el('kbd', keyLabel(k))), el('dd', t(d))] : [el('dd.wide', t(d))])))))),
  });
}

function showAbout() {
  dialog({
    title: 'About 3D Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', APP),
      el('p', t('View, repair, resize and combine models for 3D printing, entirely in your browser. Your models stay on this computer.')),
      el('p.muted', t('Built with three.js, Manifold, opentype.js, fflate and the QR code generator by Project Nayuki. Fonts under the SIL Open Font License. Works offline once loaded.'))),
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
    if (r.bytes) return openFile(new File([r.bytes], r.name, {}), { recentId: r.id });
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  } catch (err) {
    console.warn(err);
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  }
}

const thumbTimers = new Map();
function scheduleThumb(d, delay = 1500) {
  clearTimeout(thumbTimers.get(d.id));
  thumbTimers.set(d.id, setTimeout(() => {
    if (viewer.doc !== d || viewer.live || !d.visible.length || !viewer.gl) return;
    const url = viewer.shot({ w: 260, h: 200, dir: 'iso' }).toDataURL('image/webp', 0.8);
    thumbs.set(d.id, url);
    if (d.recentId && !d.dirty) recent.setThumb(d.recentId, url, 1);
  }, delay));
}

const pickOne = async accept => (await pick({ accept }))[0];
async function pictureTask() { const f = await pickOne('image/png,image/jpeg,image/webp,image/avif,image/gif'); if (f) return tools.pictureModel(f); return null; }
async function svgTask() { const f = await pickOne('.svg,image/svg+xml'); if (f) return tools.svgTool(await f.text(), f.name); return null; }

/** Start-screen tasks; also reachable as ?task=<id>. */
const TASKS = {
  view: () => openDialog(),
  repair: () => repairTask(),
  shapes: () => { newProject(); showPanel('shapes'); },
  text: () => { newProject(); return actions.addModel('name-tag'); },
  picture: () => { newProject(); return actions.addModel('picture'); },
  drawing: () => svgTask(),
  test: () => { newProject(); return actions.addModel('cube'); },
  models: () => openPanel('models'),
};
/** Without a file there is a damaged model to try the repair on. */
async function repairTask() { newProject(); await actions.addModel('broken'); showPanel('check'); }

async function renderStart() {
  const lost = await keeper.list();
  recentCache = await recent.list();
  const start = $('#start');
  if (state.active) return;
  const card = (id, ic, title, desc) => el('button.start-card', { onclick: TASKS[id], dataset: { task: id } },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.slice(0, 12).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('cube', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', new Date(r.date).toLocaleDateString(LANG)),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  const more = el('button.btn', { type: 'button', onclick: () => g.all() }, t('Show all {n} models', { n: TEMPLATES.length })), g = gallery({ pick: m => { newProject(); actions.addModel(m.id); }, limit: 20, more });
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP), el('p', t('View, repair, resize and combine models for 3D printing. Everything happens on your computer; nothing is uploaded.')))),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('cube', 34) }),
      el('div.sd-title', t('Drop a 3D model here')),
      el('div.sd-sub', t('STL, 3MF, OBJ, PLY or GLB, and also SVG drawings and pictures')),
      el('div.row.center',
        el('button.btn.primary.lg', { onclick: () => openDialog() }, t('Open…')),
        el('button.btn.lg', { onclick: () => newProject() }, t('Empty plate'))),
      el('div.sd-keys', `${keyLabel('Mod+O')} · ${keyLabel('Mod+Alt+N')}`)),
    keeper.section(lost, { t, title: 'Unsaved models from your last visit', open: openUnsaved, refresh: renderStart, icon: icon('cube', 32), close: icon('close', 12) }),
    el('div.start-grid',
      card('view', 'eye', 'View and resize a model', 'Open STL or 3MF, measure it, set a new size'),
      card('repair', 'repair', 'Repair a model', 'Close holes and fix damaged spots. Try it on a broken sample'),
      card('shapes', 'shapes', 'Build from shapes', 'Put boxes, cylinders and letters together, or cut them out'),
      card('text', 'text', 'Name tag', 'Type a name, choose a font, print it'),
      card('picture', 'image', 'Picture as light picture', 'A photo that appears when light shines through'),
      card('drawing', 'fileText', 'Drawing or logo to 3D', 'Raise an SVG file, each colour as its own part'),
      card('test', 'target', 'Test your printer', 'Calibration cube and more test prints'),
      card('models', 'template', 'Ready-made models', 'Hooks, boxes, signs, games and more, in your size')),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent models')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
    el('div.start-models', el('div.start-h', el('span', t('Ready-made models'))), el('p.start-note', t('Choose one and change sizes, text and shape. They are free to print, give away and sell.')), el('div.side-tools', g.find, g.chips), g.grid, el('div.row.center', more)),
    el('p.start-privacy', el('span', { html: icon('shield', 15) }), el('strong', t('Offline · private')), el('span.sep', '·'), t('Your models never leave this device: no upload, no account, works offline.'), checkNote()),
  ));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = t('Drop a model, drawing or picture to add it'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0; document.body.classList.remove('dragging-files');
    const files = [...e.dataTransfer.files];
    // Ask for all handles at once: the list is empty after the first wait.
    const handles = await Promise.all([...(e.dataTransfer.items || [])].filter(i => i.kind === 'file').map(i => i.getAsFileSystemHandle?.().catch(() => null) ?? null));
    openFiles(files, handles.length === files.length ? handles : [], { add: !!state.active });
  });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(TEXTAREA|SELECT)$/.test(n.tagName) || (n.tagName === 'INPUT' && !/^(range|checkbox|radio|color)$/.test(n.type)));

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase(), typing = isTyping(e.target), d = state.active;
  if (document.querySelector('.backdrop.show')) return;

  if (mod && !e.altKey) {
    const handled = { o: () => openDialog(), s: () => (e.shiftKey ? saveAs() : save()), e: () => d && tools.exportTool(), w: isMac ? () => d && closeDoc(d) : null }[k];
    if (handled) { e.preventDefault(); handled(); return; }
    if (typing) return;
    const edit = { z: () => (e.shiftKey ? redo() : undo()), y: redo, d: actions.duplicate, j: () => actions.combine('union'), g: () => (e.shiftKey ? actions.ungroup() : actions.group()), a: selectAll, x: actions.cut, c: String(getSelection()) ? null : actions.copy, v: actions.clip ? actions.paste : null }[k];
    if (edit && d) { e.preventDefault(); edit(); return; }
    if (e.key === 'F4' && !isMac && d) { e.preventDefault(); closeDoc(d); }
    return;
  }
  if (mod && e.altKey && e.code === 'KeyN') { e.preventDefault(); newProject(); return; }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (e.key === 'Escape' && d && !document.querySelector('.menu')) { if (typing) { e.target.blur(); return; } if (viewer.mode !== 'move' && !['rotate', 'scale'].includes(viewer.mode)) setMode('move'); else d.select([]); return; }
  if (typing || mod || e.altKey) return;
  if (e.key === '?') { showShortcuts(); return; }
  if (!d) return;
  if (/^Arrow/.test(e.key) && e.target.type !== 'range' && !e.target.closest('[role=menu],[role=radiogroup]')) {
    const s = e.shiftKey ? 10 : 1, [x, y] = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[e.key];
    if (d.selection.size) { e.preventDefault(); actions.nudge(x, y); }
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); actions.remove(); return; }
  const mode = Object.keys(MODE_INFO).find(m => MODE_INFO[m][2].toLowerCase() === k);
  if (mode && d.visible.length) { setMode(mode); return; }
  const one = { a: () => actions.arrange(), t: () => actions.addModel('text'), o: () => actions.toggleOver(), l: () => viewer.toggleLayers(), h: () => d.selection.size && actions.toggle([...d.selection], 'hidden'), 0: () => viewer.fit(), 1: () => viewer.look('iso'), 2: () => viewer.look('top'), 3: () => viewer.look('front'), 4: () => viewer.look('right') }[k];
  if (one) { e.preventDefault(); one(); }
});

document.addEventListener('paste', e => {
  if (isTyping(e.target) || document.querySelector('.backdrop.show')) return;
  const files = [...(e.clipboardData?.files || [])], text = e.clipboardData?.getData('text/plain') || '';
  if (files.length) { e.preventDefault(); openFiles(files, [], { add: !!state.active }); } else if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(text)) { e.preventDefault(); tools.svgTool(text, `${t('Drawing')}.svg`); }
});

addEventListener('beforeunload', e => {
  if (state.docs.some(d => d.dirty && (d.canUndo || d.rescued))) { e.preventDefault(); e.returnValue = ''; }
});

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async params => {
    for (const handle of params.files || []) await openFile(await handle.getFile(), { handle });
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
activate(null);

// Shared title-bar Export button (Save as PDF and Print in every app)
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: { png: async () => ({ blob: await tools.toBlob(viewer.shot({ w: 1600, h: 1200 })), name: `${tools.safe(tools.stem(state.active.name))}.png` }) },
  enabled: () => !empty(),
  items: exportItems,
  pages: async () => tools.sheet(),
});

// Links: ?task=repair from the start page, ?new=<id> for a ready-made model
{
  const q = new URLSearchParams(location.search), task = q.get('task'), model = q.get('new');
  if (MODELS.has(model || '')) { newProject(); actions.addModel(model); } else if (Object.hasOwn(TASKS, task || '') && !q.has('files') && !['view', 'drawing', 'repair'].includes(task)) TASKS[task]();
}

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
registerEntry({
  active: () => state.active,
  tasks: {
    open: files => openFiles(files),
    repair: async files => { await openFiles(files); if (state.active?.parts.length) { await actions.repair(); showPanel('check'); } },
    picture: files => openFiles(files),
    drawing: files => openFiles(files),
  },
});

// Expose for debugging and tests
window.threeStudio = { keeper, state, app, viewer, sidebar, inspector, actions, tools, newProject, openFile, openFiles, save, saveAs, undo, redo, setMode, run, busy, MODELS };

// The window itself never scrolls
document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);
