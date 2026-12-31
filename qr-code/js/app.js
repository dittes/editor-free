// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts, start screen and
// the actions every part of the interface calls.

import { state, emit, on, setTool, prefs, DEFAULTS } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac, canWebp } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { QrDoc, uid, PAYLOAD_TYPES, EMPTY_FIELDS } from './doc.js';
import { Viewer } from './viewer.js';
import { sheetTool } from './sheet.js';
import { Sidebar, TYPE_INFO } from './sidebar.js';
import { Inspector } from './inspector.js';
import * as tools from './tools.js';
import * as ops from './ops.js';
import { TEMPLATES, SAMPLES, applyTemplateTo } from './templates.js';
import * as recent from './recent.js';
import { unsaved } from '../../shared/unsaved.js';

const APP = 'QR Studio';
await ops.ready();

// ─── Boot ─────────────────────────────────────────────────────────────────────

const viewer = new Viewer($('#viewer'));
const actions = {};
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), viewer, actions });
const inspector = new Inspector($('#inspector'), viewer, actions);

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
  viewer.setDoc(doc);
  sidebar.setDoc(doc);
  inspector.setDoc(doc);
  document.body.classList.toggle('has-doc', !!doc);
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
      el('span.tab-icon', { html: icon(TYPE_INFO[doc.payloadType][0], 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New QR code', 'data-key': 'Mod+Alt+N', html: icon('plus', 16), onclick: () => newCode() }));
  document.body.classList.toggle('multi-tab', state.docs.length > 1);
}

// A copy of unsaved work stays in this browser until it is saved or closed
const keeper = unsaved('qrstudio', {
  write: async doc => (doc.undoStack.length || doc.restored ? doc.data() : null), thumb: doc => { try { return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ops.sceneToSVG(ops.buildScene(viewer.spec(doc)), { width: 200, id: 'u' }))}`; } catch { return null; } },
});
async function openUnsaved(r) {
  try {
    const doc = new QrDoc(r.name, r.bytes);
    doc.savedSnap = null;
    doc.dirty = true;
    doc.restored = true;
    keeper.replaces(doc, r.id);
    addDoc(doc);
  } catch (err) { console.warn(err); toast(t('"{name}" could not be opened. The file may be damaged.', { name: r.name }), { kind: 'error' }); }
}

function addDoc(doc) {
  state.docs.push(doc);
  keeper.watch(doc);
  doc.addEventListener('change', () => {
    if (doc === state.active) renderChrome();
    scheduleRecentThumb(doc);
  });
  doc.addEventListener('saved', () => renderChrome());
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
  keeper.close(doc);
  const i = state.docs.indexOf(doc);
  state.docs.splice(i, 1);
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  doc.destroy();
  return true;
}

const TYPE_NAMES = { url: 'Website QR code', wifi: 'Wi-Fi QR code', vcard: 'Contact QR code', pay: 'Payment QR code', whatsapp: 'WhatsApp QR code', email: 'E-mail QR code', sms: 'SMS QR code', phone: 'Phone QR code', geo: 'Location QR code', event: 'Event QR code', text: 'Text QR code' };

/** Open a new tab. opts: { fields, template (id), name, data (full saved doc), logo: true (opens the logo picker) } */
function newCode(type = 'url', opts = {}) {
  const data = opts.data || { payloadType: type, fields: opts.fields || {} };
  const doc = new QrDoc(opts.name || t(TYPE_NAMES[data.payloadType] || 'QR code'), data);
  const tpl = opts.template && TEMPLATES.find(x => x.id === opts.template);
  if (tpl) applyTemplateTo(doc, tpl);
  addDoc(doc);
  if (!opts.data) { doc.dirty = true; doc.savedSnap = null; }
  renderChrome();
  if (isMobile()) { sidebar.show('content'); }
  if (!opts.data && !opts.fields) setTimeout(() => sidebar.focusContent(), 50);
  return doc;
}

// ─── Opening files ────────────────────────────────────────────────────────────

const isSvgName = n => /\.svg$/i.test(n);
const isImage = f => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(f.name);

async function openFile(file, { handle = null, recentId = null } = {}) {
  const p = progress('Opening…');
  try {
    if (isSvgName(file.name) || file.type === 'image/svg+xml') {
      const text = await file.text();
      const native = ops.readNative(text);
      if (native) {
        const doc = newCode(native.payloadType, { data: native, name: file.name });
        doc.fileHandle = handle;
        doc.recentId = recentId || uid('r');
        const bytes = new TextEncoder().encode(text);
        recent.remember({ id: doc.recentId, name: file.name, size: bytes.length, handle, bytes: handle ? null : bytes }).then(id => { doc.recentId = id; scheduleRecentThumb(doc, 300); });
        return doc;
      }
    }
    if (!isImage(file)) { toast(t('"{name}" is not a picture or a QR Studio file.', { name: file.name }), { kind: 'warn', timeout: 5000 }); return null; }
    const text = await ops.decodeImageFile(file);
    if (text == null) { toast(t('No QR code found in "{name}".', { name: file.name }), { kind: 'warn', timeout: 6000 }); return null; }
    const { type, fields } = ops.parsePayload(text);
    toast(t('QR code read from "{name}". You can now edit and restyle it.', { name: file.name }), { kind: 'success' });
    return newCode(type, { fields, name: tools.stem(file.name) });
  } catch (err) {
    console.error(err);
    toast(t('"{name}" could not be opened. The file may be damaged.', { name: file.name }), { kind: 'error', timeout: 6000 });
    return null;
  } finally { p.done(); }
}

async function openFiles(files, handles = []) {
  for (let i = 0; i < files.length; i++) await openFile(files[i], { handle: handles[i] || null });
}

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('QR codes and pictures'), accept: { 'image/*': ['.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif'] } }] });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles.map(h => (/\.svg$/i.test(h.name) ? h : null)));
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  const files = await pick({ accept: 'image/*,.svg', multiple: true });
  if (files.length) openFiles(files);
}

// ─── Saving ───────────────────────────────────────────────────────────────────

function nativeBytes(doc) {
  const sc = viewer.scene && state.active === doc ? viewer.scene : (() => { try { return ops.buildScene(viewer.spec(doc)); } catch { return null; } })();
  if (!sc) throw new Error(t('Fill in the content first.'));
  return new TextEncoder().encode(ops.sceneToSVG(sc, { meta: doc.toJSON(), title: ops.formatPayload(doc.payloadType, doc.fields).slice(0, 200) }));
}
const svgName = name => (/\.svg$/i.test(name) ? name : `${tools.stem(name)}.svg`);

async function save() {
  const doc = state.active;
  if (!doc) return false;
  if (doc.fileHandle?.createWritable) {
    try {
      const bytes = nativeBytes(doc);
      const w = await doc.fileHandle.createWritable();
      await w.write(bytes); await w.close();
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
  let bytes;
  try { bytes = nativeBytes(doc); } catch (err) { toast(err.message, { kind: 'warn' }); return false; }
  const handle = await saveFile(bytes, svgName(doc.name), 'image/svg+xml', { quiet: true });
  if (handle === false) return false;
  if (handle) { doc.fileHandle = handle; doc.name = handle.name; } else doc.name = svgName(doc.name);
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
  setType(type) {
    const d = doc();
    if (!d || d.payloadType === type) return;
    const autoName = !d.fileHandle && d.name === t(TYPE_NAMES[d.payloadType]);
    d.change('Content type', x => x.setType(type));
    if (autoName) { d.name = t(TYPE_NAMES[type]); renderChrome(); }
    setTimeout(() => sidebar.focusContent(), 30);
  },

  applyTemplate(tpl) {
    const d = doc();
    if (!d) { newCode(tpl.type || 'url', { template: tpl.id }); return; }
    d.change('Apply template', x => applyTemplateTo(x, tpl));
    toast(t('Template "{name}" applied.', { name: t(tpl.name) }), { kind: 'success', timeout: 1800, action: { label: t('Undo'), run: () => undo() } });
    if (isMobile()) closeSheets();
  },

  loadPayload(type, fields, { newTab = false, name = '' } = {}) {
    const d = doc();
    if (newTab || !d) { newCode(type, { fields, name: name ? tools.stem(name) : undefined }); }
    else d.change('Load scanned content', x => { x.setType(type); x.fields = { ...EMPTY_FIELDS[type], ...fields }; });
    sidebar.show('content');
    if (isMobile()) closeSheets();
  },

  async setLogoFile(file) {
    const d = doc();
    if (!d) return;
    if (file.size > 4 * 1024 * 1024) { toast(t('The logo is larger than 4 MB. Use a smaller picture.'), { kind: 'warn' }); return; }
    const dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
    try { const img = new Image(); img.src = dataUrl; await img.decode(); } catch { toast(t('This picture could not be read.'), { kind: 'error' }); return; }
    const bumped = d.ecc !== 'H';
    d.change('Add logo', x => { x.logo.dataUrl = dataUrl; x.ecc = 'H'; });
    if (bumped) toast(t('Error correction set to H so the code stays readable with a logo.'), { kind: 'info', timeout: 4000 });
  },

  removeLogo() { doc()?.change('Remove logo', x => { x.logo.dataUrl = null; }); },

  saveDefaultStyle() {
    const d = doc();
    if (!d) return;
    prefs('defaults', { ecc: d.ecc, style: d.style, frame: d.frame });
    toast(t('New codes will use this style.'), { kind: 'success' });
  },

  resetStyle() {
    const d = doc();
    if (!d) return;
    d.change('Reset style', x => { x.style = structuredClone({ ...DEFAULTS.style, sizePx: x.style.sizePx }); x.frame = structuredClone(DEFAULTS.frame); x.ecc = x.logo.dataUrl ? 'H' : DEFAULTS.ecc; });
  },

  setEcc(e) { doc()?.change('Error correction', x => { x.ecc = e; }); },
  setFrame(f) { doc()?.change('Frame', x => { x.frame.style = f; }); },
  camera: () => tools.cameraTool(),
  status: text => toastStatus(text),
});

// ─── Clipboard ────────────────────────────────────────────────────────────────

async function copyText() {
  if (!viewer.text) return;
  await navigator.clipboard?.writeText(viewer.text);
  toast(t('Copied'), { kind: 'success', timeout: 1400 });
}

async function copyImage() {
  if (!viewer.scene) return;
  try {
    const blob = await ops.sceneToImage(viewer.scene, { sizePx: 1024 });
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    toast(t('Image copied'), { kind: 'success', timeout: 1400 });
  } catch (err) { console.warn(err); toast(t('Your browser does not allow copying images. Use Export instead.'), { kind: 'warn' }); }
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
const noCode = () => !viewer.scene || !state.active;

function typeItems(run) {
  return PAYLOAD_TYPES.map(type => ({ label: TYPE_INFO[type][1], icon: TYPE_INFO[type][0], action: () => run(type), checked: run === actions.setType ? () => state.active?.payloadType === type : undefined }));
}

function exportItems() {
  return [
    { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => tools.exportTool(), disabled: noCode },
    '-',
    { label: 'SVG vector', icon: 'exportFile', action: () => tools.quickExport('svg'), disabled: noCode },
    { label: 'PDF vector…', icon: 'print', action: () => tools.exportTool({ format: 'pdf' }), disabled: noCode },
    { label: 'PNG image', icon: 'image', action: () => tools.quickExport('png'), disabled: noCode },
    ...(canWebp() ? [{ label: 'WebP image', icon: 'image', action: () => tools.quickExport('webp'), disabled: noCode }] : []),
    '-',
    { label: 'Bulk QR codes (ZIP)…', icon: 'batch', action: () => tools.batchTool() },
    { label: 'Label sheet (PDF)…', icon: 'sheet', action: labelSheet },
  ];
}

function menus() {
  return [
    ['File', [
      { label: 'New QR code', icon: 'filePlus', key: 'Mod+Alt+N', action: () => newCode() },
      { label: 'New', icon: 'qr', submenu: typeItems(type => newCode(type)) },
      { label: 'Bulk QR code generator…', icon: 'batch', key: 'Mod+B', action: () => tools.batchTool() },
      { label: 'Label sheet (PDF)…', icon: 'sheet', action: labelSheet },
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
      { label: 'Copy encoded text', icon: 'copy', key: 'Mod+Shift+C', action: copyText, disabled: noCode },
      { label: 'Copy as image', icon: 'image', key: 'Mod+C', action: copyImage, disabled: noCode },
      '-',
      { label: 'Edit content', icon: 'editText', key: 'Mod+F', action: () => sidebar.focusContent(), disabled: noDoc },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Actual size', key: 'Mod+0', action: () => viewer.zoomTo(1), disabled: noDoc },
      { label: 'Fit to window', icon: 'fitPage', key: 'Mod+1', action: () => viewer.fit(), disabled: noDoc, checked: () => viewer.mode === 'fit' },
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
    ['Code', [
      { label: 'Content type', icon: 'qr', disabled: noDoc, submenu: typeItems(actions.setType) },
      { label: 'Templates…', icon: 'template', action: showTemplates },
      '-',
      { label: 'Error correction', icon: 'shield', disabled: noDoc, submenu: [['L', 'Low (7 %)'], ['M', 'Medium (15 %)'], ['Q', 'Quartile (25 %)'], ['H', 'High (30 %)']].map(([e, l]) => ({ label: l, checked: () => state.active?.ecc === e, action: () => actions.setEcc(e) })) },
      { label: 'Add logo…', icon: 'image', action: () => inspector.uploadLogo(), disabled: noDoc },
      { label: 'Remove logo', action: actions.removeLogo, disabled: () => !state.active?.logo.dataUrl },
      { label: 'Frame', icon: 'frame', disabled: noDoc, submenu: [['none', 'No frame'], ['bottom-banner', 'Banner below'], ['top-banner', 'Banner above'], ['card', 'Card'], ['badge', 'Badge']].map(([f, l]) => ({ label: l, checked: () => state.active?.frame.style === f, action: () => actions.setFrame(f) })) },
      '-',
      { label: 'Use this style for new codes', icon: 'check', action: actions.saveDefaultStyle, disabled: noDoc },
      { label: 'Reset style', action: actions.resetStyle, disabled: noDoc },
    ]],
    ['Tools', [
      { label: 'Scan QR code from image…', icon: 'scan', action: scanFromImage },
      { label: 'Scan with camera…', icon: 'camera', action: () => tools.cameraTool() },
      '-',
      { label: 'Bulk QR code generator…', icon: 'batch', action: () => tools.batchTool() },
      { label: 'Label sheet (PDF)…', icon: 'sheet', action: labelSheet },
      { label: 'Print-ready export…', icon: 'print', action: () => tools.exportTool({ format: 'pdf' }), disabled: noCode },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About QR Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}

function showTemplates() {
  sidebar.show('templates');
  if (isMobile()) { document.body.classList.remove('insp-open'); document.body.classList.add('side-open'); updateToolbar(); }
}

async function scanFromImage() {
  const [f] = await pick({ accept: 'image/*' });
  if (!f) return;
  if (!state.active) { await openFile(f); return; }
  sidebar.show('scan');
  if (isMobile()) document.body.classList.add('side-open');
  sidebar.decodeFile(f);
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
  { id: 'new', icon: 'filePlus', tip: 'New QR code', key: 'Mod+Alt+N', run: () => newCode(), always: true },
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { tool: 'select', icon: 'select', tip: 'Select', key: 'V' },
  { tool: 'hand', icon: 'hand', tip: 'Hand', key: 'H' },
  '|',
  ...['url', 'wifi', 'vcard', 'pay', 'email', 'event'].map(type => ({ id: `type-${type}`, type, icon: TYPE_INFO[type][0], tip: TYPE_INFO[type][1], run: () => actions.setType(type) })),
  { id: 'types', icon: 'more', tip: 'More content types', menu: () => typeItems(actions.setType) },
  '|',
  { id: 'logo', icon: 'image', tip: 'Add a logo', run: () => inspector.uploadLogo(), label: 'Logo' },
  { id: 'frame', icon: 'frame', tip: 'Frame', menu: () => menus().find(m => m[0] === 'Code')[1].find(i => i.label === 'Frame').submenu, label: 'Frame' },
  { id: 'scan', icon: 'scan', tip: 'Scan / Decode', run: () => { sidebar.show('scan'); if (isMobile()) document.body.classList.add('side-open'); updateToolbar(); }, always: true },
  '~',
  { id: 'templates', icon: 'template', tip: 'Templates', run: showTemplates, label: 'Templates', always: true },
  { id: 'batch', icon: 'batch', tip: 'Bulk QR code generator', key: 'Mod+B', run: () => tools.batchTool(), label: 'Bulk', always: true },
  { id: 'sheet', icon: 'sheet', tip: 'Label sheet', run: () => labelSheet(), label: 'Labels', always: true },
  { id: 'export', icon: 'exportFile', tip: 'Export', key: 'Mod+E', run: () => tools.exportTool(), label: 'Download' },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: toggleInspector },
];

function buildToolbar() {
  const bar = $('#toolbar');
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only.m-first')); continue; }
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, dataset: { id: item.id || '', tool: item.tool || '', always: item.always ? '1' : '' } });
    b.innerHTML = icon(item.icon, 20);
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    if (item.menu) { b.classList.add('has-menu'); b.append(el('span.tb-caret', { html: icon('chevronDown', 10) })); b.dataset.menuTrigger = ''; }
    b.addEventListener('click', () => {
      if (!state.active && !item.always && !item.mobile) return;
      if (item.menu) { const r = b.getBoundingClientRect(); showMenu(item.menu(), r.left, r.bottom + 4); return; }
      if (item.tool) setTool(item.tool);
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
    b.disabled = !d && !b.dataset.always && id !== 'sidebar' && id !== 'inspector';
    if (tool) { const on_ = state.tool === tool; b.classList.toggle('on', on_); b.setAttribute('aria-pressed', String(on_)); }
    if (id?.startsWith('type-')) b.classList.toggle('on', d?.payloadType === id.slice(5));
    if (id === 'undo') b.disabled = !d?.canUndo;
    if (id === 'redo') b.disabled = !d?.canRedo;
    if (id === 'export') b.disabled = !d || !viewer.scene;
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}

on('tool', () => updateToolbar());
on('layout', () => { if (viewer.mode === 'fit') viewer.fit(); });
on('zoom', () => renderZoom());
on('rendered', () => { renderStatus(); updateToolbar(); });

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const bar = $('#statusbar');
  const zoomSel = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' });
  zoomSel.addEventListener('click', () => {
    const r = zoomSel.getBoundingClientRect();
    showMenu([
      { label: 'Fit to window', icon: 'fitPage', action: () => viewer.fit(), checked: viewer.mode === 'fit' },
      '-',
      ...[0.25, 0.5, 1, 2].map(z => ({ label: `${Math.round(z * 100)} %`, raw: true, action: () => viewer.zoomTo(z), checked: viewer.mode === 'custom' && Math.abs(viewer.zoom - z) < 0.01 })),
    ], r.left, r.top - 8 - 170);
  });
  bar.replaceChildren(
    el('div.sb-group.sb-info', { id: 'sbInfo' }),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group',
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', html: icon('zoomOut', 16), onclick: () => viewer.zoomStep(-1) }),
      zoomSel,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', html: icon('zoomIn', 16), onclick: () => viewer.zoomStep(1) }),
      el('button.icon-btn.sm', { 'data-tip': 'Fit to window', 'data-key': 'Mod+1', html: icon('fitPage', 16), onclick: () => viewer.fit() })),
  );
}

function renderStatus() {
  const d = state.active;
  document.body.classList.toggle('no-doc', !d);
  const info = $('#sbInfo');
  if (!info) return;
  if (!d) { info.textContent = ''; return; }
  const sc = viewer.scene;
  info.textContent = sc
    ? (isMobile() ? `${t('Version {v}', { v: sc.version })} · ${sc.n} × ${sc.n} · ${d.ecc}`
      : `${t(TYPE_INFO[d.payloadType][1])} · ${t('Version {v}', { v: sc.version })} · ${sc.n} × ${sc.n} · ${t('Error correction {e}', { e: d.ecc })}`)
    : t(TYPE_INFO[d.payloadType][1]);
  renderZoom();
}

function renderZoom() {
  const z = $('#zoomVal');
  if (z) z.textContent = state.active ? `${Math.round(viewer.zoom * 100)} %` : '';
}

on('canvasmenu', ({ x, y }) => {
  showMenu([
    { label: 'Copy as image', icon: 'image', action: copyImage },
    { label: 'Copy encoded text', icon: 'copy', action: copyText },
    '-',
    { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => tools.exportTool() },
    { label: 'Fit to window', icon: 'fitPage', key: 'Mod+1', action: () => viewer.fit() },
  ], x, y);
});

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'content');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'content'); else sidebar.show(null);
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
    const mv = ev => { const w = Math.max(240, Math.min(480, start + ev.clientX - sx)); document.documentElement.style.setProperty('--side-w', `${w}px`); };
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); emit('layout'); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();

// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Code', [['Mod+Alt+N', 'New QR code'], ['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as'], ['Mod+E', 'Export'], ['Mod+B', 'Bulk QR code generator'], ['Mod+F', 'Edit content'], ['1 – 9', 'Content type']]],
    ['Editing', [['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Mod+C', 'Copy as image'], ['Mod+Shift+C', 'Copy encoded text'], ['Mod+V', 'Paste text as content, or a picture to scan']]],
    ['View', [['V', 'Select'], ['H', 'Hand (or hold Space)'], ['Mod+=', 'Zoom in'], ['Mod+-', 'Zoom out'], ['Mod+0', 'Actual size'], ['Mod+1', 'Fit to window'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 760, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', /^Mod|^Shift|^F\d/.test(k) || k.length <= 2 ? keyLabel(k) : t(k))), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About QR Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', APP),
      el('p', t('A QR code generator that runs entirely in your browser. Your codes are created on this computer and are never uploaded anywhere.')),
      el('p', t('Every code is static: the content is stored in the code itself, so it never expires and works without any server.')),
      el('p.muted', t('Built with the QR Code generator library by Project Nayuki, jsQR, pdf-lib, fflate and the Inter font. Works offline once loaded.'))),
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
    if (r.bytes) return openFile(new File([r.bytes], r.name, { type: 'image/svg+xml' }), { recentId: r.id });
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
  thumbTimers.set(d.id, setTimeout(() => {
    try {
      const svg = ops.sceneToSVG(ops.buildScene(viewer.spec(d)), { width: 200, id: 'r' });
      recent.setThumb(d.recentId, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, 1);
    } catch { /* nothing to show */ }
  }, delay));
}

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), keeper.list()]);
  recentCache = list;
  const start = $('#start');
  if (state.active) return;
  const card = (ic, title, desc, fn, id) => el('button.start-card', { onclick: fn, dataset: { task: id } },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.slice(0, 12).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb.checker', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('qr', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', new Date(r.date).toLocaleDateString()),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP), el('p', t('Create, style and scan QR codes. Everything happens on your computer; nothing is uploaded.')))),
    keeper.section(lost, { t, title: 'Unsaved QR codes from your last visit', open: openUnsaved, refresh: renderStart, icon: icon('qr', 32), close: icon('close', 12) }),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('qr', 34) }),
      el('div.sd-title', t('Drop a picture of a QR code here to read and restyle it')),
      el('div.sd-sub', t('or')),
      el('div.row.center',
        el('button.btn.primary.lg', { onclick: () => newCode() }, t('New QR code')),
        el('button.btn.lg', { onclick: openDialog }, t('Open…'))),
      el('div.sd-keys', `${keyLabel('Mod+Alt+N')} · ${keyLabel('Mod+O')}`)),
    el('div.start-grid',
      card('wifi', 'Wi-Fi network QR code', 'Guests join by scanning; printable guest card', () => newCode('wifi', { template: 'wifi' }), 'wifi'),
      card('vcard', 'Business card (vCard)', 'Phones save your contact in one tap', () => newCode('vcard', { template: 'vcard' }), 'vcard'),
      card('pay', 'Payment QR code', 'Bank transfer with IBAN and amount filled in', () => newCode('pay', { template: 'pay' }), 'pay'),
      card('logoBadge', 'Branded QR with logo', 'Centre logo with error correction H and a clean cut-out', brandedTask, 'logo'),
      card('batch', 'Bulk QR code generator', 'Paste a list or upload a CSV, get a ZIP of SVGs and PNGs', () => tools.batchTool(), 'batch'),
      card('scan', 'Scan & decode a QR code', 'Read a code from a picture or the camera, then restyle it', scanTask, 'scan'),
      card('sheet', 'Label sheet', 'A page of stickers or table cards as a print-ready PDF', labelSheet, 'sheet'),
      card('event', 'WhatsApp, event or e-mail', 'Chats, calendar entries and prefilled messages', eventTask, 'event')),
    el('p.start-privacy', el('span', { html: icon('shield', 15) }), el('strong', t('Offline · private')), el('span.sep', '·'), t('Your codes never leave this device: no upload, no account, works offline.'), checkNote()),
    el('p.start-privacy.static', el('span', { html: icon('verified', 15) }), el('strong', t('100% static')), el('span.sep', '·'), t('Every code is permanent and never expires. No subscription, no redirect service that can be switched off.')),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent QR codes')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
  ));
}

function brandedTask() {
  const d = newCode('url', { template: 'rounded' });
  setTimeout(() => inspector.uploadLogo(), 80);
  return d;
}
async function scanTask() {
  const res = await dialog({ title: 'Scan & decode a QR code', width: 420, body: el('p.dlg-text', t('Read an existing QR code from a picture or with your camera. You can then see what it contains, edit it and give it a new look.')),
    buttons: [{ label: 'Cancel', value: null }, { spacer: true }, { label: 'Camera', value: 'cam' }, { label: 'Choose image…', value: 'img', primary: true }] });
  if (res === 'img') { const [f] = await pick({ accept: 'image/*' }); if (f) openFile(f); }
  if (res === 'cam') tools.cameraTool();
}
async function labelSheet() {
  const res = await sheetTool();
  if (res) await saveFile(new Blob([res.bytes], { type: 'application/pdf' }), 'qr-labels.pdf', 'application/pdf');
}
async function eventTask() {
  const r = el('div.choice-list', ...[['whatsapp', 'WhatsApp', 'Opens a chat with your number and a prepared message.'], ['event', 'Calendar event', 'Title, start, end and place: added to the calendar when scanned.'], ['email', 'E-mail', 'Opens a new e-mail with address, subject and text.'], ['sms', 'SMS', 'Opens a text message with number and text.']].map(([v, title, desc], i) =>
    el('label.choice', el('input', { type: 'radio', name: 'kind', value: v, checked: i === 0 }), el('div', el('strong', t(title)), el('span', t(desc))))));
  const res = await dialog({ title: 'WhatsApp, event or e-mail', width: 440, body: r, buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }] });
  if (!res) return;
  const type = r.querySelector('input:checked').value;
  newCode(type, type === 'event' ? { template: 'event' } : type === 'whatsapp' ? { template: 'chat' } : {});
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = t('Drop a QR code picture to read it'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0; document.body.classList.remove('dragging-files');
    const files = [...e.dataTransfer.files];
    if (files.length === 1 && /\.(csv|tsv|txt)$/i.test(files[0].name)) { tools.batchTool(); setTimeout(async () => { const a = document.querySelector('.batch-dlg textarea'); if (a) { a.value = await files[0].text(); a.dispatchEvent(new Event('input')); } }, 50); return; }
    const handles = [];
    for (const item of e.dataTransfer.items || []) {
      try { handles.push(item.getAsFileSystemHandle ? await item.getAsFileSystemHandle() : null); } catch { handles.push(null); }
    }
    openFiles(files, handles.length === files.length ? handles : []);
  });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase();
  const typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show')) return;

  if (mod && !e.altKey) {
    const handled = {
      o: () => openDialog(),
      s: () => (e.shiftKey ? saveAs() : save()),
      e: () => tools.exportTool(),
      b: () => tools.batchTool(),
      f: () => state.active && sidebar.focusContent(),
      '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1),
      0: () => viewer.zoomTo(1), 1: () => viewer.fit(),
      w: () => isMac && state.active && closeDoc(state.active),
    }[k];
    if (handled && !(typing && ['=', '+', '-', '0', '1'].includes(k))) { e.preventDefault(); handled(); return; }
    if (typing) return;
    if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (k === 'y') { e.preventDefault(); redo(); return; }
    if (k === 'c' && state.active) { e.preventDefault(); e.shiftKey ? copyText() : copyImage(); return; }
    return;
  }
  if (mod && e.altKey && (k === 'n' || e.code === 'KeyN')) { e.preventDefault(); newCode(); return; }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (!isMac && e.ctrlKey && e.key === 'F4' && state.active) { e.preventDefault(); closeDoc(state.active); return; }
  if (typing) return;
  if (e.key === '?') { showShortcuts(); return; }
  if (!state.active) return;
  if (e.key === ' ' && !viewer.spaceDown) { e.preventDefault(); viewer.spaceDown = true; viewer.root.classList.add('space-pan'); return; }
  if (e.altKey || e.shiftKey) return;
  if (k === 'v') setTool('select');
  if (k === 'h') setTool('hand');
  if (e.key === 'Escape' && state.tool !== 'select') setTool('select');
  if (/^[1-9]$/.test(e.key)) actions.setType(PAYLOAD_TYPES[+e.key - 1]);
});

document.addEventListener('keyup', e => {
  if (e.key === ' ') { viewer.spaceDown = false; viewer.root.classList.remove('space-pan'); }
});

document.addEventListener('paste', async e => {
  if (isTyping(e.target)) return;
  const img = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
  if (img) { e.preventDefault(); if (!state.active) openFile(img); else { sidebar.show('scan'); sidebar.decodeFile(img); } return; }
  const text = e.clipboardData?.getData('text/plain') || '';
  if (!text.trim()) return;
  e.preventDefault();
  const { type, fields } = ops.parsePayload(text.trim());
  actions.loadPayload(type, fields, { newTab: !state.active });
  toast(t('Pasted as {type} content.', { type: t(TYPE_INFO[type][1]) }), { kind: 'success', timeout: 1800, action: state.active?.canUndo ? { label: t('Undo'), run: () => undo() } : undefined });
});

addEventListener('beforeunload', e => {
  if (state.docs.some(d => d.dirty && d.canUndo)) { e.preventDefault(); e.returnValue = ''; }
});

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async params => {
    for (const handle of params.files || []) await openFile(await handle.getFile(), { handle: /\.svg$/i.test(handle.name) ? handle : null });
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
  openIn: { png: () => tools.buildExport('png'), svg: () => tools.buildExport('svg') },
  enabled: () => !!state.active && !!viewer.scene,
  items: exportItems,
  pages: async () => {
    const d = state.active, sc = viewer.scene;
    const bytes = await ops.sceneToPDF(sc, { widthMm: 80, a4: true, title: d.name });
    return { name: d.name, pdf: bytes };
  },
});

// Start-page deep links: ?new=wifi, ?task=batch
{
  const q = new URLSearchParams(location.search);
  if (PAYLOAD_TYPES.includes(q.get('new'))) newCode(q.get('new'));
  if (q.get('task') === 'batch') tools.batchTool();
}

// Expose for debugging and tests
window.qrStudio = { state, app, viewer, sidebar, inspector, actions, tools, ops, newCode, openFile, save, saveAs, undo, redo, setTool, TEMPLATES, SAMPLES };

// The window itself never scrolls
document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);

// ─── Entry pages, main page and "Open in…": ?task=<name>, with files (see shared/entry.js) ───
registerEntry({ active: () => !!state.active, tasks: { open: files => openFiles(files) } });
