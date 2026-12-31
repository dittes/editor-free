// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts, start screen and
// the actions every part of the interface calls.

import { state, emit, on, setView, prefs, VIEWS } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac, selectEl } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { registerEntry } from '../../shared/entry.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { ChartDoc, TYPES, kindOf, uid } from './doc.js';
import { cleanGrid, parseText } from './data.js';
import { readFile, OPEN_EXT } from './readfile.js';
import { SAMPLES } from './samples.js';
import { LOOKS } from './theme.js';
import { placesReady } from './geo.js';
import { toSVG } from './scene.js';
import { Viewer, draw, proposals } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector } from './inspector.js';
import * as tools from './tools.js';
import { stem, pdfFile, fontsReady } from './export.js';
import * as recent from './recent.js';
import { unsaved } from '../../shared/unsaved.js';

const APP = 'Chart Studio';
const VIEW_INFO = { ideas: ['ideas', 'Suggestions'], chart: ['column', 'Chart'], data: ['table', 'Table'] };

// ─── Boot ─────────────────────────────────────────────────────────────────────

const actions = {};
const viewer = new Viewer($('#viewer'), actions);
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), actions });
const inspector = new Inspector($('#inspector'), actions);

const app = { viewer, sidebar, actions, get doc() { return state.active; }, saveFile };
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
      el('span.tab-ico', { html: icon(kindOf(doc.spec), 15) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New table', 'data-key': 'Mod+Alt+N', 'aria-label': t('New table'), html: icon('plus', 16), onclick: () => newTable() }));
  document.body.classList.toggle('multi-tab', state.docs.length > 1);
}

let chromeQueued = false;
// A copy of unsaved work stays in this browser until it is saved or closed
const keeper = unsaved('chartstudio', {
  write: async doc => (doc.undoStack.length || doc.restored ? doc.toJSON() : null), thumb: doc => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(toSVG(draw(doc, doc.spec, true)))}`,
});
async function openUnsaved(r) {
  try {
    const doc = new ChartDoc(r.name, { table: r.bytes.table, spec: r.bytes.spec });
    doc.savedSnap = null;
    await doc.ready();
    doc.dirty = true;
    doc.restored = true;
    keeper.replaces(doc, r.id);
    addDoc(doc, 'chart');
  } catch (err) { console.warn(err); toast(t('"{name}" could not be opened. The file may be damaged.', { name: r.name }), { kind: 'error' }); }
}

function addDoc(doc, view) {
  state.docs.push(doc);
  keeper.watch(doc);
  if (view) state.view = view;
  doc.addEventListener('change', () => {
    if (doc === state.active && !chromeQueued) { chromeQueued = true; requestAnimationFrame(() => { chromeQueued = false; renderChrome(); }); }
    // Maps come in when a typed or changed column first looks like places.
    if (!placesReady() && doc.wantsPlaces) doc.ready().then(() => { if (placesReady()) doc.touch({ data: true }); });
    scheduleRecentThumb(doc);
  });
  doc.addEventListener('saved', () => renderChrome());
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
  keeper.close(doc);
  const i = state.docs.indexOf(doc);
  state.docs.splice(i, 1);
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  return true;
}


/** A new document from a raw grid of cells. The best proposal is ready at once. */
async function openGrid(name, { grid, meta }, { view = 'ideas', source = '', title = '', sheets = null, sheet = 0 } = {}) {
  const table = cleanGrid(grid, meta);
  if (!table.rows.length || !table.columns.length) { toast(t('No table was found in "{name}".', { name }), { kind: 'warn', timeout: 6000 }); return null; }
  const doc = new ChartDoc(name, { table, title: title || table.title });
  doc.sheets = sheets; doc.sheet = sheet;
  await doc.ready();
  doc.useBestIdea();
  doc.spec.source = source || table.source;
  doc.savedSnap = doc.snapshot(); doc.touch();
  return addDoc(doc, view);
}
function newTable() {
  const doc = new ChartDoc(t('New table'), { auto: true, table: { columns: [{ name: t('Category') }, { name: t('Value') }], rows: Array.from({ length: 6 }, () => ({ c: ['', ''] })) } });
  addDoc(doc, 'data');
  viewer.table.node.focus({ preventScroll: true });
  return doc;
}
async function openSample(id, view = 'chart') {
  const s = SAMPLES.find(x => x.id === id);
  if (isMobile()) closeSheets();
  return openGrid(t(s.name), { grid: s.make(t, LANG) }, { view, title: t(s.name), source: s.source || t('made-up example data') });
}

// ─── Opening files ────────────────────────────────────────────────────────────

async function chooseSheet(sheets) {
  const list = selectEl(sheets.map((_, i) => [i, '']), 0);
  sheets.forEach((s, i) => { list.options[i].textContent = s.name; });
  const ok = await dialog({ title: 'Which sheet?', width: 420, body: el('div.stack', el('p.dlg-text', t('The file has {n} sheets with values. You can change the sheet later in the table.', { n: sheets.length })), list), buttons: [{ label: 'Cancel', value: null }, { label: 'Open', value: true, primary: true }] });
  return ok ? +list.value : null;
}

async function openFile(file, { handle = null, recentId = null } = {}) {
  const p = progress('Reading the table…');
  let bytes, res;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
    res = await readFile(bytes, file.name);
  } catch (err) {
    console.warn(err);
    toast(t(/password|encrypt/i.test(err.message) ? '"{name}" is protected with a password. Save a copy without it first.' : '"{name}" could not be opened. Use CSV, Excel, OpenDocument or JSON files.', { name: file.name }), { kind: 'error', timeout: 7000 });
    return null;
  } finally { p.done(); }
  let doc;
  if (res.native) {
    doc = new ChartDoc(file.name, { table: res.native.table, spec: res.native.spec });
    await doc.ready();
    addDoc(doc, 'chart');
    doc.fileHandle = handle;
  } else {
    if (!res.sheets.length) { toast(t('No table was found in "{name}".', { name: file.name }), { kind: 'warn', timeout: 6000 }); return null; }
    const i = res.sheets.length > 1 ? await chooseSheet(res.sheets) : 0;
    if (i === null) return null;
    doc = await openGrid(file.name, res.sheets[i], { sheets: res.sheets, sheet: i });
    if (!doc) return null;
  }
  doc.recentId = recentId || uid('r');
  recent.remember({ id: doc.recentId, name: file.name, size: bytes.length, handle, bytes: handle || bytes.length > 2e7 ? null : bytes }).then(id => { doc.recentId = id; scheduleRecentThumb(doc, 300); });
  if (isMobile()) closeSheets();
  return doc;
}

async function openFiles(files, handles = []) {
  for (let i = 0; i < files.length; i++) await openFile(files[i], { handle: handles[i] || null });
}

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('Tables'), accept: { 'application/octet-stream': OPEN_EXT } }] });
      return openFiles(await Promise.all(handles.map(h => h.getFile())), handles);
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  const files = await pick({ accept: OPEN_EXT.join(','), multiple: true });
  if (files.length) openFiles(files);
}

const openText = text => openGrid(t('Pasted table'), { grid: parseText(text) });
async function pasteDialog() { const text = await tools.pasteTool(); if (text) return openText(text); return null; }

// ─── Saving ───────────────────────────────────────────────────────────────────

const nativeBytes = doc => new TextEncoder().encode(`${JSON.stringify(doc.toJSON())}\n`);
const nativeName = name => (/\.chart$/i.test(name) ? name : `${stem(name).replace(/[\\/:*?"<>|]+/g, '-')}.chart`);

async function save() {
  const doc = state.active;
  if (!doc) return false;
  if (doc.fileHandle?.createWritable) {
    try {
      const w = await doc.fileHandle.createWritable();
      await w.write(nativeBytes(doc)); await w.close();
      doc.markSaved();
      toast(t('Saved'), { kind: 'success', timeout: 1600 });
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    }
  }
  return saveAs();
}

async function saveAs() {
  const doc = state.active;
  if (!doc) return false;
  const bytes = nativeBytes(doc);
  const handle = await saveFile(bytes, nativeName(doc.name), 'application/json', { quiet: true });
  if (handle === false) return false;
  if (handle) { doc.fileHandle = handle; doc.name = handle.name; } else doc.name = nativeName(doc.name);
  doc.markSaved();
  recent.remember({ id: doc.recentId || uid('r'), name: doc.name, size: bytes.length, handle: handle || null, bytes: handle ? null : bytes }).then(id => { doc.recentId = id; scheduleRecentThumb(doc, 300); });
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


// ─── Actions ──────────────────────────────────────────────────────────────────

const doc = () => state.active;

Object.assign(actions, {
  async copy(text, { quiet = false } = {}) {
    try { await navigator.clipboard.writeText(text); } catch { toast(t('Your browser does not allow copying here.'), { kind: 'warn' }); return; }
    if (!quiet) toast(t('Copied'), { kind: 'success', timeout: 1600 });
  },
  useIdea(spec) {
    doc()?.change('Choose a chart', d => { d.auto = false; d.applyIdea(spec); });
    if (state.view !== 'chart') setView('chart');
    if (isMobile()) closeSheets();
  },
  setKind(id) { doc()?.change('Kind of chart', d => { d.auto = false; d.setKind(id); }); if (state.view !== 'chart') setView('chart'); },
  setLook(id) { doc()?.change('Look', d => { d.spec.look = id; delete d.spec.palette; delete d.spec.colors; if (LOOKS[id].dark) delete d.spec.clear; }); if (state.view === 'data') setView('chart'); },
  openSample: id => openSample(id),
  async useSheet(i) {
    const d = doc(), s = d?.sheets?.[i]; if (!s) return;
    const table = cleanGrid(s.grid, s.meta);
    if (!table.rows.length) { toast(t('No table was found in "{name}".', { name: s.name }), { kind: 'warn' }); return; }
    d.sheet = i; d.ownTitle = table.title;
    d.change('Change sheet', x => { x.table = table; x.spec = { ...x.spec, title: '', source: table.source }; x.useBestIdea(); });
    await d.ready();
    d.touch({ data: true });
  },
  addRow() { doc()?.change('Insert row', d => d.insertRow(d.table.rows.length)); const n = viewer.table; n.select(doc().table.rows.length - 1, 0); n.node.focus({ preventScroll: true }); },
  addColumn() { doc()?.change('Insert column', d => d.insertColumn(d.table.columns.length)); viewer.table.reveal(1e6); viewer.table.head.querySelector('.dt-h:last-child .dt-name')?.focus(); },
  transpose() {
    const d = doc(); if (!d) return;
    if (d.table.rows.length > 200) { toast(t('Only tables with up to {n} rows can be swapped.', { n: 200 }), { kind: 'warn' }); return; }
    d.change('Swap rows and columns', x => x.transpose());
  },
});

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() { const label = doc()?.undo(); if (label) toastStatus(t('Undo: {what}', { what: t(label) })); }
function redo() { const label = doc()?.redo(); if (label) toastStatus(t('Redo: {what}', { what: t(label) })); }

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

function exportItems() {
  return [
    { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => tools.exportTool(), disabled: noDoc },
    '-',
    ...Object.entries(tools.KINDS).filter(([k]) => k !== 'pdf').map(([k, [label]]) => ({ label, icon: { png: 'image', svg: 'image', webp: 'image', html: 'globe', csv: 'table' }[k], action: () => tools.quickExport(k), disabled: noDoc })),
    '-',
    { label: 'Copy picture', icon: 'copy', key: 'Mod+Shift+C', action: tools.copyPicture, disabled: noDoc },
  ];
}
const viewItems = () => VIEWS.map((v, i) => ({ label: VIEW_INFO[v][1], icon: VIEW_INFO[v][0], key: String(i + 1), checked: () => state.view === v, action: () => setView(v), disabled: noDoc }));

function menus() {
  return [
    ['File', [
      { label: 'New table', icon: 'filePlus', key: 'Mod+Alt+N', action: () => newTable() },
      { label: 'Paste a table…', icon: 'paste', action: pasteDialog },
      { label: 'Examples', icon: 'template', submenu: SAMPLES.map(s => ({ label: s.name, icon: s.icon, action: () => openSample(s.id) })) },
      '-',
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
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      { label: 'Copy picture', icon: 'copy', key: 'Mod+Shift+C', action: tools.copyPicture, disabled: noDoc },
      { label: 'Swap rows and columns', icon: 'transpose', action: actions.transpose, disabled: noDoc },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      ...viewItems(),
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
    ['Chart', [
      { label: 'Kind of chart', icon: 'column', disabled: noDoc, submenu: TYPES.map(([id, label]) => ({ label, icon: id, checked: () => !!state.active && kindOf(state.active.spec) === id, action: () => actions.setKind(id) })) },
      { label: 'Look', icon: 'palette', disabled: noDoc, submenu: Object.entries(LOOKS).map(([id, l]) => ({ label: l.label, checked: () => state.active?.spec.look === id, action: () => actions.setLook(id) })) },
      '-',
      { label: 'Use the best suggestion', icon: 'ideas', disabled: noDoc, action: () => { const i = proposals(state.active)[0]; if (i) actions.useIdea(i.spec); } },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Chart Studio', icon: 'info', action: showAbout },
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


// ─── Toolbar ──────────────────────────────────────────────────────────────────

const TOOLBAR = [
  { id: 'sidebar', icon: 'panelLeft', tip: 'Sidebar', run: () => toggleSidebar(), mobile: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'new', icon: 'filePlus', tip: 'New table', key: 'Mod+Alt+N', run: () => newTable(), always: true },
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true },
  { id: 'paste', icon: 'paste', tip: 'Paste a table', run: pasteDialog, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  ...VIEWS.map((v, i) => ({ id: `view-${v}`, icon: VIEW_INFO[v][0], tip: VIEW_INFO[v][1], label: VIEW_INFO[v][1], key: String(i + 1), run: () => setView(v) })),
  '~',
  { id: 'copy', icon: 'copy', tip: 'Copy picture', key: 'Mod+Shift+C', run: tools.copyPicture },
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
  const d = state.active, cl = document.body.classList;
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const id = b.dataset.id;
    b.disabled = !d && !b.dataset.always;
    if (id.startsWith('view-')) { const on_ = !!d && id === `view-${state.view}`; b.classList.toggle('on', on_); b.setAttribute('aria-pressed', String(on_)); }
    if (id === 'undo') b.disabled = !d?.canUndo;
    if (id === 'redo') b.disabled = !d?.canRedo;
    if (id === 'sidebar') { b.disabled = state.view === 'ideas'; b.classList.toggle('on', cl.contains('side-open')); }
    if (id === 'inspector' && state.view === 'ideas') b.disabled = true;
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? cl.contains('insp-open') : !cl.contains('insp-collapsed'));
  }
}

on('view', () => { updateToolbar(); renderStatus(); });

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
  info.textContent = d ? [t(TYPES.find(k => k[0] === kindOf(d.spec))[1]), t('{n} rows × {m} columns', { n: d.table.rows.length.toLocaleString(LANG), m: d.table.columns.length }), `${d.spec.w} × ${d.spec.h}`].join(' · ') : '';
}

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab);
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab); else sidebar.show(null);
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
    ['Table', [['Enter', 'Edit cell'], ['Delete', 'Empty the cell'], ['Mod+V', 'Paste cells'], ['Mod+C', 'Copy cell'], ['Tab', 'Next cell'], ['Mod+Home', 'First cell'], ['Mod+End', 'Last cell']]],
    ['File', [['Mod+Alt+N', 'New table'], ['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as'], ['Mod+E', 'Export'], ['Mod+Shift+C', 'Copy picture'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo']]],
    ['View', [...VIEWS.map((v, i) => [String(i + 1), VIEW_INFO[v][1]]), ['F4', 'Sidebar'], ['F6', 'Properties panel'], ['F11', 'Full screen']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 780, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', keyLabel(k))), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About Chart Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', APP),
      el('p', t('Turns tables into finished charts and maps, entirely in your browser. Your numbers stay on this computer.')),
      el('p.muted', t('Maps and cities: Natural Earth (public domain). Built with SheetJS, pdf-lib and the Inter font. Works offline once loaded.'))),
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
function scheduleRecentThumb(d, delay = 2500) {
  if (!d.recentId) return;
  clearTimeout(thumbTimers.get(d.id));
  thumbTimers.set(d.id, setTimeout(() => { try { recent.setThumb(d.recentId, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(toSVG(draw(d, d.spec, true)))}`, 1); } catch (err) { console.warn(err); } }, delay));
}

/** Start-screen tasks; also reachable as ?task=<id>. A chosen file always goes through the proposals. */
const example = id => files => (files?.length ? openFiles(files) : openSample(id));
const TASKS = {
  open: files => (files?.length ? openFiles(files) : openDialog()),
  paste: files => (files?.length ? openFiles(files) : pasteDialog()),
  new: files => (files?.length ? openFiles(files) : newTable()),
  line: example('sales'), map: example('countries'), gantt: example('project'), sankey: example('energy'), waterfall: example('profit'), treemap: example('budget'), heatmap: example('traffic'), box: example('schools'), scatter: example('flats'), funnel: example('funnel'), calendar: example('steps'), cities: example('cities'), combo: example('climate'), radar: example('phones'),
};

const samplePics = new Map();
/** Small pictures of the examples, drawn one by one so the page is usable at once. */
async function samplePicture(s, box) {
  if (!samplePics.has(s.id)) {
    const table = cleanGrid(s.make(t, LANG)), d = new ChartDoc(s.id, { table });
    await d.ready();
    d.useBestIdea();
    samplePics.set(s.id, toSVG(draw(d, d.spec, true), { fluid: true }));
  }
  box.innerHTML = samplePics.get(s.id);
}

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), keeper.list()]);
  recentCache = list;
  const start = $('#start');
  if (state.active) return;
  const card = (id, ic, title, desc) => el('button.start-card', { onclick: () => TASKS[id](), dataset: { task: id } },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.slice(0, 12).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('column', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', new Date(r.date).toLocaleDateString(LANG)),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  const pics = SAMPLES.map(s => [s, el('div.idea-pic')]);
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP), el('p', t('Drop in a table and choose from finished charts. Everything happens on your computer; nothing is uploaded.')))),
    keeper.section(lost, { t, title: 'Unsaved charts from your last visit', open: openUnsaved, refresh: renderStart, icon: icon('column', 32), close: icon('close', 12) }),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('column', 34) }),
      el('div.sd-title', t('Drop a CSV or Excel file here')),
      el('div.sd-sub', t('or')),
      el('div.row.center',
        el('button.btn.primary.lg', { onclick: openDialog }, t('Open…')),
        el('button.btn.lg', { onclick: pasteDialog }, t('Paste a table'))),
      el('div.sd-keys', `${keyLabel('Mod+O')} · ${keyLabel('Mod+V')}`)),
    el('div.start-grid',
      card('new', 'table', 'Type in numbers', 'Start with an empty table'),
      card('map', 'map', 'Make a map', 'Countries, states and cities, coloured by value'),
      card('gantt', 'gantt', 'Project timeline', 'Tasks with start and end as a Gantt chart'),
      card('sankey', 'sankey', 'Flow diagram', 'Where energy, money or people go')),
    el('div.start-samples', el('div.start-h', el('span', t('Try it with an example'))),
      el('div.start-pics', ...pics.map(([s, box]) => el('button.sample-card', { type: 'button', dataset: { sample: s.id }, onclick: () => openSample(s.id) }, box, el('span', t(s.name)))))),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent tables')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
    el('p.start-privacy', el('span', { html: icon('shield', 15) }), el('strong', t('Offline · private')), el('span.sep', '·'), t('Your tables never leave this device: no upload, no account, works offline.'), checkNote()),
  ));
  await fontsReady().catch(() => {});
  for (const [s, box] of pics) { if (state.active) return; await samplePicture(s, box); await new Promise(r => setTimeout(r)); }
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = t('Drop a table'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0; document.body.classList.remove('dragging-files');
    const files = [...e.dataTransfer.files];
    // Ask for all handles at once: the list is empty after the first wait.
    const handles = await Promise.all([...(e.dataTransfer.items || [])].filter(i => i.kind === 'file').map(i => i.getAsFileSystemHandle?.().catch(() => null) ?? null));
    openFiles(files, handles.length === files.length ? handles : []);
  });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(TEXTAREA|SELECT)$/.test(n.tagName) || (n.tagName === 'INPUT' && !/^(range|checkbox|radio|color)$/.test(n.type)));

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase();
  const typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show')) return;

  if (mod && !e.altKey) {
    const handled = { o: openDialog, s: () => (e.shiftKey ? saveAs() : save()), e: () => state.active && tools.exportTool(), w: isMac ? () => state.active && closeDoc(state.active) : null }[k];
    if (handled) { e.preventDefault(); handled(); return; }
    if (typing) return;
    if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (k === 'y') { e.preventDefault(); redo(); return; }
    if (k === 'c' && e.shiftKey && state.active) { e.preventDefault(); tools.copyPicture(); return; }
    if (e.key === 'F4' && !isMac && state.active) { e.preventDefault(); closeDoc(state.active); }
    return;
  }
  if (mod && e.altKey && e.code === 'KeyN') { e.preventDefault(); newTable(); return; }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (typing || mod || e.altKey) return;
  if (e.key === '?') { showShortcuts(); return; }
  if (state.active && /^[1-3]$/.test(e.key)) setView(VIEWS[+e.key - 1]);
});

document.addEventListener('paste', e => {
  if (isTyping(e.target) || document.querySelector('.backdrop.show')) return;
  const files = [...(e.clipboardData?.files || [])].filter(f => OPEN_EXT.some(x => f.name.toLowerCase().endsWith(x)));
  const text = e.clipboardData?.getData('text/plain') || '';
  if (text.trim()) {
    e.preventDefault();
    if (state.active && state.view === 'data') { viewer.table.paste(text); viewer.table.node.focus({ preventScroll: true }); return; }
    // One word is hardly a table.
    if (/[\n\t;,|]/.test(text.trim())) openText(text); else toast(t('Copy a table with several cells first.'), { kind: 'warn' });
  } else if (files.length) { e.preventDefault(); openFiles(files); }
});

addEventListener('beforeunload', e => {
  if (state.docs.some(d => d.dirty && d.canUndo)) { e.preventDefault(); e.returnValue = ''; }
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
  openIn: { png: () => tools.buildExport('png'), csv: () => tools.buildExport('csv') },
  enabled: () => !!state.active,
  items: exportItems,
  pages: async () => { const d = state.active; await d.ready(); return { name: d.spec.title || stem(d.name), pdf: await pdfFile(draw(d), d.spec.title) }; },
});

// Links: ?task=map from the start page or an entry page, with or without files.
registerEntry({ tasks: TASKS, active: () => !!state.active, noFile: Object.keys(TASKS).filter(k => k !== 'open') });

// Expose for debugging and tests
window.chartStudio = { state, app, viewer, sidebar, inspector, actions, tools, draw, proposals, openFile, openGrid, openText, openSample, newTable, save, saveAs, undo, redo, setView, closeDoc, SAMPLES, TYPES, LOOKS };

// The window itself never scrolls
document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);
