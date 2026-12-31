// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts, start screen and
// the actions every part of the interface calls.

import { state, emit, on, setView, prefs, VIEWS } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { registerEntry } from '../../shared/entry.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { PaletteDoc, uid, MAX_COLORS } from './doc.js';
import { Viewer } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector } from './inspector.js';
import * as tools from './tools.js';
import * as formats from './formats.js';
import { loadImage, extract } from './extract.js';
import { SAMPLES, PICTURES } from './samples.js';
import { parseColor, findColors, formatColor, FORMATS, RULES, hexToOklch, oklchToHex } from './color.js';
import * as recent from './recent.js';
import { unsaved } from '../../shared/unsaved.js';

const APP = 'Color Studio';
const VIEW_INFO = { wheel: ['wheel', 'Wheel'], image: ['image', 'Picture'], shades: ['shades', 'Shades'], contrast: ['contrast', 'Contrast'], gradient: ['gradient', 'Gradient'], preview: ['eye', 'Preview'] };

// ─── Boot ─────────────────────────────────────────────────────────────────────

const actions = {};
const viewer = new Viewer($('#viewer'), $('#strip'), actions);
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
      el('span.tab-pal', ...doc.hexes.slice(0, 5).map(h => el('i', { style: { background: h } }))),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New palette', 'data-key': 'Mod+Alt+N', 'aria-label': t('New palette'), html: icon('plus', 16), onclick: () => newPalette() }));
  document.body.classList.toggle('multi-tab', state.docs.length > 1);
}

// A copy of unsaved work stays in this browser until it is saved or closed
const keeper = unsaved('colorstudio', { write: doc => (doc.undoStack.length || doc.image || doc.rescued ? nativeBytes(doc) : null), thumb: doc => svgUrl(formats.thumbSVG(doc.hexes)) });
const svgUrl = s => `data:image/svg+xml,${encodeURIComponent(s)}`;
async function openUnsaved(r) {
  const doc = await openFile(new File([r.bytes], `${r.name}.palette`), { rescued: true });
  if (!doc) return;
  doc.name = r.name; doc.rescued = true; doc.dirty = true; doc.savedSnap = null;
  keeper.replaces(doc, r.id);
  doc.touch();
}

let chromeQueued = false;
function addDoc(doc) {
  state.docs.push(doc);
  doc.addEventListener('change', () => {
    // Dragging sends many changes; the frame around the palette redraws once per frame.
    if (doc === state.active && !chromeQueued) { chromeQueued = true; requestAnimationFrame(() => { chromeQueued = false; renderChrome(); }); }
    scheduleRecentThumb(doc);
  });
  doc.addEventListener('select', () => { renderStatus(); });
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


/** Open a new tab. With no data it starts from a random harmony. */
function newPalette({ name, data, view = 'wheel', fresh = true } = {}) {
  const doc = new PaletteDoc(name || t('New palette'), data || {});
  if (!doc.colors.length) {
    const hex = oklchToHex({ L: 0.62, C: 0.17, H: Math.random() * 360 });
    doc.replace([hex]);
    doc.setRule('triadic');
    doc.savedSnap = doc.snapshot();
  }
  if (fresh) { doc.dirty = true; doc.savedSnap = null; }
  if (view) setView(view);
  return addDoc(doc);
}

// ─── Opening files ────────────────────────────────────────────────────────────

const isPicture = f => (/^image\//.test(f.type) && f.type !== 'image/svg+xml') || /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i.test(f.name);

/** Use a picture: in the open palette's picture view, or in a new tab. */
async function openPicture(blob, name, { newTab = false } = {}) {
  const p = progress('Finding the colours…');
  try {
    const img = await loadImage(blob, name);
    if (!extract(img, 2).length) {      // nothing but transparency
      toast(t('No colours found in "{name}".', { name }), { kind: 'warn', timeout: 6000 });
      return null;
    }
    let d = state.active;
    if (!d || newTab) {
      d = new PaletteDoc(formats.stem(name) || t('Picture'), { colors: ['#888888'] });
      d.setImage(img);
      viewer.count = 5;
      d.colors = [];
      state.view = 'image';
      addDoc(d);
      viewer.reextract('Colours from the picture', false);
      d.undoStack = []; d.savedSnap = null; d.touch();
      updateToolbar();
    } else {
      d.change('Colours from the picture', x => x.setImage(img));
      if (state.view !== 'image') setView('image');
      viewer.reextract('Colours from the picture');
    }
    if (isMobile()) closeSheets();
    return d;
  } catch (err) {
    console.warn(err);
    toast(t('"{name}" could not be opened. Use JPG, PNG, WebP, AVIF or SVG pictures.', { name }), { kind: 'error', timeout: 6000 });
    return null;
  } finally { p.done(); }
}

async function openFile(file, { handle = null, recentId = null, rescued = false } = {}) {
  if (isPicture(file)) return openPicture(file, file.name, { newTab: state.view !== 'image' || !state.active });
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { native, colors, name: title } = /\.swatches$/i.test(file.name) ? await formats.readSwatches(bytes) : formats.readPalette(bytes, file.name);
    if (native) {
      const own = /\.palette$/i.test(file.name);
      const doc = new PaletteDoc(file.name, native);
      if (!doc.colors.length) throw new Error('empty');
      if (typeof native.image?.dataUrl === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(native.image.dataUrl)) {
        doc.setImage(await loadImage(await (await fetch(native.image.dataUrl)).blob(), String(native.image.name || '')));
        doc.savedSnap = doc.snapshot();
      }
      state.view = doc.image ? 'image' : 'wheel';
      addDoc(doc);
      doc.fileHandle = own ? handle : null;
      if (rescued) return doc;
      doc.recentId = recentId || uid('r');
      recent.remember({ id: doc.recentId, name: file.name, size: bytes.length, handle, bytes: handle ? null : bytes }).then(id => { doc.recentId = id; scheduleRecentThumb(doc, 300); });
      return doc;
    }
    if (colors.length) {
      const doc = newPalette({ name: title || formats.stem(file.name), data: { colors }, view: 'wheel' });
      const n = Math.min(colors.length, MAX_COLORS);
      toast(colors.length > MAX_COLORS ? t('{m} colours found, the first {n} were taken.', { m: colors.length, n }) : t('{n} colours read from "{name}".', { n, name: file.name }), { kind: 'success' });
      return doc;
    }
    if (/\.svg$/i.test(file.name)) return openPicture(file, file.name, { newTab: true });
    toast(t('No colours found in "{name}".', { name: file.name }), { kind: 'warn', timeout: 6000 });
  } catch (err) {
    console.warn(err);
    toast(t('"{name}" could not be opened. The file may be damaged.', { name: file.name }), { kind: 'error', timeout: 6000 });
  }
  return null;
}

async function openFiles(files, handles = []) {
  for (let i = 0; i < files.length; i++) await openFile(files[i], { handle: handles[i] || null });
}

const OPEN_EXT = ['.palette', '.ase', '.aco', '.swatches', '.gpl', '.css', '.scss', '.json', '.txt', '.csv', '.svg', '.html', '.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.bmp'];
async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('Palettes and pictures'), accept: { 'application/octet-stream': OPEN_EXT } }] });
      return openFiles(await Promise.all(handles.map(h => h.getFile())), handles);
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  const files = await pick({ accept: `image/*,${OPEN_EXT.join(',')}`, multiple: true });
  if (files.length) openFiles(files);
}

// ─── Saving ───────────────────────────────────────────────────────────────────

const nativeBytes = doc => new TextEncoder().encode(`${JSON.stringify(doc.toJSON(), null, 1)}\n`);
const nativeName = name => (/\.palette$/i.test(name) ? name : `${name.replace(/[\\/:*?"<>|]+/g, '-')}.palette`);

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
const full = () => toast(t('A palette holds up to {n} colours.', { n: MAX_COLORS }), { kind: 'warn' });

Object.assign(actions, {
  async copy(text, { add = false, quiet = false } = {}) {
    // Colours are copied in the format chosen in the Edit menu.
    const out = !quiet && /^#[0-9A-F]{6}$/.test(text) ? formatColor(text, prefs('copyAs') || 'hex') : text;
    try { await navigator.clipboard.writeText(out); } catch { toast(t('Your browser does not allow copying here.'), { kind: 'warn' }); return; }
    toast(t('Copied: {text}', { text: out.length > 60 ? `${out.slice(0, 59)}…` : out }), { kind: 'success', timeout: 1800, action: add ? { label: t('Add to palette'), run: () => actions.addColor(text) } : undefined });
  },

  setRule(rule) { doc()?.change('Harmony', d => d.setRule(rule)); },

  addColor(hex) {
    const d = doc();
    if (!d) { if (hex) newPalette({ data: { colors: [hex] } }); else newPalette(); return; }
    if (d.colors.length >= MAX_COLORS) { full(); return; }
    d.change('Add colour', x => {
      // Inside a harmony, plus asks the rule for one more matching colour.
      if (!hex && x.rule !== 'custom' && x.colors.length < 10) { x.derive(x.colors.length + 1); return; }
      const c = hexToOklch(x.current.hex);
      x.add(hex || oklchToHex({ L: c.L > 0.6 ? c.L - 0.16 : c.L + 0.16, C: c.C, H: c.H + 25 }));
    });
  },
  removeColor(id) { doc()?.change('Remove colour', d => d.remove(id ?? d.selected)); },
  toggleLock(id) { doc()?.change('Lock colour', d => { const c = d.colors.find(x => x.id === (id ?? d.selected)); if (c) c.locked = !c.locked; }); },
  duplicate() { const d = doc(); if (!d) return; if (d.colors.length >= MAX_COLORS) { full(); return; } d.change('Duplicate colour', x => x.add(x.current.hex, { name: x.current.name })); },
  shuffle() {
    const d = doc();
    if (!d) { newPalette(); return; }
    if (d.colors.every(c => c.locked)) { toast(t('All colours are locked. Unlock one to mix new colours.'), { kind: 'warn' }); return; }
    d.change('Mix new colours', x => x.shuffle());
  },
  sort(by) {
    const key = { light: c => -hexToOklch(c.hex).L, hue: c => { const o = hexToOklch(c.hex); return o.C < 0.02 ? 400 + o.L : o.H; } }[by];
    doc()?.change('Sort colours', d => { d.colors.sort((a, b) => key(a) - key(b)); });
  },

  /** A palette from the side panel: into the open tab (undoable), or into a new one. */
  usePalette(colors, { name, rule } = {}) {
    let d = doc();
    if (!d) d = newPalette({ name, data: { colors: [colors[0]] } });
    d.change('Use palette', x => {
      if (rule) { x.replace([colors[0]]); x.wheel = 'rgb'; x.spread = 30; x.setRule(rule, RULES[rule].n); } else x.replace(colors);
    });
    if (state.view === 'image') setView('wheel');
    if (!d.fileHandle && !d.recentId && name) { d.name = name; renderChrome(); }
    if (isMobile()) closeSheets();
  },
  remember() {
    const d = doc();
    if (!d) { toast(t('Open or create a palette first.')); return; }
    sidebar.addMine(formats.stem(d.name), d.hexes);
  },

  async eyedrop() {
    if (!window.EyeDropper) { toast(t('Your browser cannot pick colours from the screen. Open a picture instead.'), { kind: 'warn', timeout: 5000 }); return null; }
    try { return parseColor((await new EyeDropper().open()).sRGBHex); } catch { return null; }
  },
  async pickScreen() {
    const hex = await actions.eyedrop();
    if (hex) { actions.addColor(hex); toast(t('Added: {text}', { text: hex }), { kind: 'success', timeout: 1800 }); }
  },

  async openPicture() { const [f] = await pick({ accept: 'image/*' }); if (f) return openPicture(f, f.name); return null; },
  async openSamplePicture(id) {
    const name = PICTURES.find(p => p[0] === id)[1];
    return openPicture(await (await fetch(`samples/${id}.svg`)).blob(), t(name));
  },
  gradientImage: () => tools.gradientTool(),
});

function copyAll() { const d = doc(); if (d) actions.copy(d.hexes.map(h => formatColor(h, prefs('copyAs') || 'hex')).join('\n'), { quiet: true }); }
function copyLink() {
  const d = doc();
  if (d) actions.copy(`${location.origin}${location.pathname}#c=${d.hexes.map(h => h.slice(1).toLowerCase()).join('-')}`, { quiet: true });
}

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() {
  const label = doc()?.undo();
  if (label) toastStatus(t('Undo: {what}', { what: t(label) }));
}
function redo() {
  const label = doc()?.redo();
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
const can = !!window.EyeDropper;

function exportItems() {
  return [
    { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => tools.exportTool(), disabled: noDoc },
    '-',
    { label: 'Picture of the palette (PNG)', icon: 'image', action: () => tools.quickExport('png'), disabled: noDoc },
    { label: 'Swatch sheet (SVG)', icon: 'image', action: () => tools.quickExport('svg'), disabled: noDoc },
    { label: 'Adobe swatches (.ase)', icon: 'palette', action: () => tools.quickExport('ase'), disabled: noDoc },
    { label: 'CSS variables', icon: 'fileText', action: () => tools.exportTool('css'), disabled: noDoc },
    '-',
    { label: 'Copy link to this palette', icon: 'link', action: copyLink, disabled: noDoc },
  ];
}
const ruleItems = () => Object.entries(RULES).map(([k, r]) => ({ label: r.label, checked: () => state.active?.rule === k, action: () => { if (!VIEWS.includes(state.view) || state.view === 'image') setView('wheel'); actions.setRule(k); } }));
const viewItems = () => VIEWS.map((v, i) => ({ label: VIEW_INFO[v][1], icon: VIEW_INFO[v][0], key: String(i + 1), checked: () => state.view === v, action: () => setView(v), disabled: noDoc }));

function colorItems() {
  return [
    { label: 'Copy colour', icon: 'copy', key: 'Mod+C', action: () => actions.copy(doc().current.hex), disabled: noDoc },
    { label: 'Add matching colour', icon: 'plus', key: '+', action: () => actions.addColor(), disabled: noDoc },
    { label: 'Duplicate colour', icon: 'duplicate', key: 'Mod+D', action: actions.duplicate, disabled: noDoc },
    { label: 'Keep when mixing new colours', icon: 'lock', key: 'L', action: () => actions.toggleLock(), disabled: noDoc, checked: () => !!state.active?.current?.locked },
    { label: 'Move left', action: () => nudge(-1), key: 'Alt+←', disabled: noDoc },
    { label: 'Move right', action: () => nudge(1), key: 'Alt+→', disabled: noDoc },
    '-',
    { label: 'Remove colour', icon: 'trash', key: 'Delete', action: () => actions.removeColor(), disabled: () => !state.active || state.active.colors.length < 2 },
  ];
}
function nudge(dir) { doc()?.change('Move colour', d => d.move(d.selected, Math.max(0, d.colors.findIndex(c => c.id === d.selected) + dir))); }

function menus() {
  return [
    ['File', [
      { label: 'New palette', icon: 'filePlus', key: 'Mod+Alt+N', action: () => newPalette() },
      { label: 'Colours from a picture…', icon: 'image', action: actions.openPicture },
      '-',
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as…', key: 'Mod+Shift+S', action: saveAs, disabled: noDoc },
      { label: 'Keep in My palettes', icon: 'star', action: actions.remember, disabled: noDoc },
      { label: 'Export', icon: 'exportFile', disabled: noDoc, submenu: exportItems() },
      ...pdfPrintItems(),
      '-',
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      ...colorItems(),
      '-',
      { label: 'Copy all colours', key: 'Mod+Shift+C', action: copyAll, disabled: noDoc },
      { label: 'Copy colours as', submenu: FORMATS.map(([f, label]) => ({ label, raw: true, checked: () => (prefs('copyAs') || 'hex') === f, action: () => prefs('copyAs', f) })) },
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
    ['Palette', [
      { label: 'Mix new colours', icon: 'shuffle', key: 'Space', action: actions.shuffle },
      { label: 'Harmony', icon: 'wheel', submenu: ruleItems(), disabled: noDoc },
      { label: 'From one colour', icon: 'wand', action: () => showPanel('generate') },
      { label: 'Sample palettes', icon: 'template', action: () => showPanel('samples') },
      { label: 'Named colours', icon: 'swatches', action: () => showPanel('library') },
      '-',
      ...(can ? [{ label: 'Pick a colour from the screen', icon: 'dropper', key: 'I', action: actions.pickScreen }] : []),
      { label: 'Sort by lightness', action: () => actions.sort('light'), disabled: noDoc },
      { label: 'Sort by hue', action: () => actions.sort('hue'), disabled: noDoc },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Color Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}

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
  { id: 'new', icon: 'filePlus', tip: 'New palette', key: 'Mod+Alt+N', run: () => newPalette(), always: true },
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  ...VIEWS.map((v, i) => ({ id: `view-${v}`, icon: VIEW_INFO[v][0], tip: VIEW_INFO[v][1], label: VIEW_INFO[v][1], key: String(i + 1), run: () => setView(v) })),
  '~',
  ...(can ? [{ id: 'dropper', icon: 'dropper', tip: 'Pick a colour from the screen', key: 'I', run: actions.pickScreen, always: true }] : []),
  { id: 'shuffle', icon: 'shuffle', tip: 'Mix new colours', key: 'Space', run: actions.shuffle, label: 'Mix', always: true },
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
    if (id === 'sidebar') { b.disabled = false; b.classList.toggle('on', cl.contains('side-open')); }
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? cl.contains('insp-open') : !cl.contains('insp-collapsed'));
  }
}

on('view', () => { updateToolbar(); renderStatus(); });
on('colormenu', ({ x, y }) => showMenu(colorItems(), x, y));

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
  info.textContent = d ? [d.colors.length === 1 ? t('1 colour') : t('{n} colours', { n: d.colors.length }), d.rule === 'custom' ? '' : t(RULES[d.rule].label), d.current?.hex].filter(Boolean).join(' · ') : '';
}

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'generate');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'generate'); else sidebar.show(null);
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
    ['Palette', [['Space', 'Mix new colours'], ['L', 'Keep when mixing new colours'], ['+', 'Add matching colour'], ['Mod+D', 'Duplicate colour'], ['Delete', 'Remove colour'], ['← →', 'Select a colour'], ['Alt+← →', 'Move colour'], ...(can ? [['I', 'Pick a colour from the screen']] : [])]],
    ['File', [['Mod+Alt+N', 'New palette'], ['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as'], ['Mod+E', 'Export'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Mod+C', 'Copy colour'], ['Mod+Shift+C', 'Copy all colours'], ['Mod+V', 'Paste colours or a picture']]],
    ['View', [...VIEWS.map((v, i) => [String(i + 1), VIEW_INFO[v][1]]), ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 780, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', k === '+' ? '+' : keyLabel(k))), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About Color Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', APP),
      el('p', t('Find colours, build palettes and check them, entirely in your browser. Pictures and palettes stay on this computer.')),
      el('p.muted', t('Colour maths in OKLab, contrast after WCAG 2, colour vision after Machado, Oliveira and Fernandes. Built with pdf-lib and the DejaVu font. Works offline once loaded.'))),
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
    if (r.bytes) return openFile(new File([r.bytes], r.name, { type: 'application/json' }), { recentId: r.id });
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
  thumbTimers.set(d.id, setTimeout(() => recent.setThumb(d.recentId, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(formats.thumbSVG(d.hexes))}`, 1), delay));
}

/** Start-screen tasks; also reachable as ?task=<id>. */
const TASKS = {
  wheel: () => newPalette({ view: 'wheel' }),
  one: () => { newPalette({ view: 'wheel' }); showPanel('generate'); setTimeout(() => { $('#seedIn')?.focus(); $('#seedIn')?.select(); }, 60); },
  image: () => pictureTask(),
  samples: () => { const s = SAMPLES[Math.floor(Math.random() * SAMPLES.length)]; newPalette({ name: t(s.name), data: { colors: s.colors } }); showPanel('samples'); },
  shades: () => newPalette({ view: 'shades' }),
  contrast: () => newPalette({ view: 'contrast' }),
  gradient: () => { const d = newPalette({ view: 'gradient' }); d.setRule('analogous'); d.touch(); },
  preview: () => { const s = SAMPLES.filter(x => x.cat === 'interface')[Math.floor(Math.random() * 6)]; newPalette({ name: t(s.name), data: { colors: s.colors }, view: 'preview' }); },
};

/** The picture view without a picture offers a drop area and example pictures. */
function pictureTask() { newPalette({ name: t('Picture'), view: 'image' }); }

async function renderStart() {
  const lost = await keeper.list();
  recentCache = await recent.list();
  const start = $('#start');
  if (state.active) return;
  const card = (id, ic, title, desc) => el('button.start-card', { onclick: TASKS[id], dataset: { task: id } },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.slice(0, 12).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('palette', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', new Date(r.date).toLocaleDateString(LANG)),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  const picks = ['Tide pool', 'Campfire', 'Macarons', 'Street party', 'Travel poster', 'Night train', 'Fjord', 'Clear blue'].map(n => SAMPLES.find(s => s.name === n));
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP), el('p', t('Find colours that go together. Everything happens on your computer; nothing is uploaded.')))),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('image', 34) }),
      el('div.sd-title', t('Drop a picture here to get its colours')),
      el('div.sd-sub', t('or')),
      el('div.row.center',
        el('button.btn.primary.lg', { onclick: () => newPalette() }, t('New palette')),
        el('button.btn.lg', { onclick: openDialog }, t('Open…'))),
      el('div.sd-keys', `${keyLabel('Mod+Alt+N')} · ${keyLabel('Mod+O')}`)),
    keeper.section(lost, { t, title: 'Unsaved palettes from your last visit', open: openUnsaved, refresh: renderStart, icon: icon('palette', 32), close: icon('close', 12) }),
    el('div.start-grid',
      card('wheel', 'wheel', 'Colour wheel', 'Complementary, analogous, triadic and more harmonies'),
      card('one', 'wand', 'Palettes from one colour', 'Enter a hex code and choose from 14 matching palettes'),
      card('image', 'image', 'Colours from a picture', 'Main colours of a photo, and any spot you click'),
      card('samples', 'template', 'Sample palettes', '48 ready-made palettes from nature to retro'),
      card('shades', 'shades', 'Tints and shades', 'Eleven steps from 50 to 950 for every colour'),
      card('contrast', 'contrast', 'Contrast checker', 'Readable text, WCAG levels and colour blindness'),
      card('gradient', 'gradient', 'Gradient maker', 'Linear, radial and conic, as CSS or picture'),
      card('preview', 'eye', 'Palette preview', 'See your colours on a website, app and poster')),
    el('div.start-samples', el('div.start-h', el('span', t('Start with a sample')), el('div.grow'), el('button.link-btn', { onclick: TASKS.samples }, t('Show all'))),
      el('div.start-pals', ...picks.map(s => el('button.pal-main', { type: 'button', onclick: () => newPalette({ name: t(s.name), data: { colors: s.colors } }) }, sidebar.bars(s.colors), el('span.pal-name', t(s.name)))))),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent palettes')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
    el('p.start-privacy', el('span', { html: icon('shield', 15) }), el('strong', t('Offline · private')), el('span.sep', '·'), t('Your pictures and palettes never leave this device: no upload, no account, works offline.'), checkNote()),
  ));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = t('Drop a picture or a palette file'); });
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
    if (k === 'd' && state.active) { e.preventDefault(); actions.duplicate(); return; }
    if (k === 'c' && state.active && !String(getSelection())) { e.preventDefault(); e.shiftKey ? copyAll() : actions.copy(doc().current.hex); return; }
    if (e.key === 'F4' && !isMac && state.active) { e.preventDefault(); closeDoc(state.active); }
    return;
  }
  if (mod && e.altKey && e.code === 'KeyN') { e.preventDefault(); newPalette(); return; }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (typing || mod) return;
  if (e.key === '?') { showShortcuts(); return; }
  if (k === 'i' && can) { actions.pickScreen(); return; }
  const d = state.active;
  if (!d) return;
  if (e.key === ' ' && !/^(BUTTON|INPUT)$/.test(e.target.tagName)) { e.preventDefault(); if (!e.repeat) actions.shuffle(); return; }
  if (/^Arrow(Left|Right)$/.test(e.key) && e.target.type !== 'range') {
    const dir = e.key === 'ArrowLeft' ? -1 : 1;
    e.preventDefault();
    if (e.altKey) { nudge(dir); return; }
    const i = d.colors.findIndex(c => c.id === d.selected), n = d.colors.length;
    d.select(d.colors[(i + dir + n) % n].id);
    return;
  }
  if (e.altKey) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); actions.removeColor(); return; }
  if (e.key === '+') { actions.addColor(); return; }
  if (k === 'l') { actions.toggleLock(); return; }
  if (/^[1-6]$/.test(e.key)) setView(VIEWS[+e.key - 1]);
});

document.addEventListener('paste', e => {
  if (isTyping(e.target) || document.querySelector('.backdrop.show')) return;
  const img = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
  if (img) { e.preventDefault(); openPicture(img, t('Pasted picture'), { newTab: !state.active }); return; }
  const text = e.clipboardData?.getData('text/plain') || '';
  let list = findColors(text);
  if (!list.length) list = text.length < 2000 ? text.split(/[\n,;\s]+/).map(parseColor).filter(Boolean) : [];
  if (!list.length) return;
  e.preventDefault();
  const d = state.active;
  if (!d) { newPalette({ data: { colors: list } }); return; }
  const room = MAX_COLORS - d.colors.length;
  if (!room) { full(); return; }
  d.change('Paste colours', x => list.slice(0, room).forEach(h => x.add(h)));
  toast(t('{n} colours added', { n: Math.min(room, list.length) }), { kind: 'success', timeout: 1800 });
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
  openIn: { png: () => tools.buildExport('png'), css: () => tools.buildExport('css') },
  enabled: () => !!state.active,
  items: exportItems,
  pages: async () => ({ name: formats.stem(state.active.name), pdf: await formats.sheetPDF(state.active, { shades: state.view === 'shades' }) }),
});

// Links: ?task=contrast from the start page and #c=9ae92b-2b9ae9 from "Copy link".
{
  const task = new URLSearchParams(location.search).get('task');
  const shared = location.hash.match(/^#c=([0-9a-f]{6}(?:-[0-9a-f]{6}){0,31})$/i);
  if (shared) newPalette({ name: t('Shared palette'), data: { colors: shared[1].split('-').map(h => `#${h}`) } });
  else if (Object.hasOwn(TASKS, task || '')) TASKS[task]();
}

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
registerEntry({
  active: () => state.active,
  tasks: { open: files => openFiles(files), picture: files => openFiles(files) },
});

// Expose for debugging and tests
window.colorStudio = { keeper, state, app, viewer, sidebar, inspector, actions, tools, formats, newPalette, openFile, openPicture, save, saveAs, undo, redo, setView, SAMPLES };

// The window itself never scrolls
document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);
