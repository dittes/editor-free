// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts and the
// actions every part of the interface calls.

import { state, emit, on, setTool, select, prefs, saveToolOpts } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles as pick, initTooltips, segmented, slider, keyLabel, isMac, formatBytes, canWebp } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { PhotoDoc, uid, ADJUST_DEFAULTS } from './doc.js';
import { Viewer, renderThumb, ASPECTS } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector } from './inspector.js';
import * as tools from './tools.js';
import * as gallery from './gallery.js';
import { photoMask, erasePatch } from './ai.js';
import { emptySlots, findTemplate, sized, COLLAGE_SIZES, layoutCollage } from './templates.js';
import * as ops from './ops.js';
import { move, bounds, hitTest, panPicture, loadFonts } from './objects.js';
import { autoEnhanceParams } from './pixels.js';
import * as recent from './recent.js';
import { fflate } from './lib.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { unsaved } from '../../shared/unsaved.js';
import { isProject, writeProject, readProject } from './project.js';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const viewer = new Viewer($('#viewer'));
const actions = {};
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), viewer, actions });
const inspector = new Inspector($('#inspector'), viewer, actions);

const app = {
  viewer, actions,
  get doc() { return state.active; },
  saveBytesAs, downloadMany, openBytes, withProgress: withBusy,
  pickFiles: pick, addDoc, renderChrome,
};
tools.initTools(app);
gallery.initGallery(app);

applyTheme(getTheme());
initTooltips();
document.body.classList.toggle('mac', isMac);
if (prefs('inspector') === false) document.body.classList.add('insp-collapsed');

// ─── Phones and small tablets ─────────────────────────────────────────────────
// Below 760 px the sidebar turns into a drawer and the properties into a bottom sheet.

const mobileQuery = matchMedia('(max-width: 760px)');
const isMobile = () => document.body.classList.contains('mobile');
function applyMobile() {
  const m = mobileQuery.matches;
  document.body.classList.toggle('mobile', m);
  document.body.classList.remove('side-open', 'insp-open');
  if (typeof updateToolbar === 'function' && $('#toolbar').childElementCount) updateToolbar();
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
  viewer.finishEditing();
  select(null);
  if (state.tool !== 'select') setTool('select');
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
  $('#docTitle').textContent = doc ? `${doc.name}${doc.dirty ? ' •' : ''}` : 'Photo Studio';
  document.title = doc ? `${doc.dirty ? '• ' : ''}${doc.name} – Photo Studio` : (window.__seoTitle ??= document.title);
  document.body.classList.toggle('single-tab', state.docs.length <= 1);
  renderStatus();
  updateToolbar();
}

function renderTabs() {
  const strip = $('#tabstrip');
  strip.replaceChildren(...state.docs.map(doc => {
    const tab = el(`div.tab${doc === state.active ? '.on' : ''}`, { role: 'tab', title: doc.name },
      el('span.tab-icon', { html: icon('photo', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'Open photo', 'data-key': 'Mod+O', html: icon('plus', 16), onclick: () => openDialog() }));
}

// A copy of unsaved work stays in this browser until it is saved or closed
const keeper = unsaved('photostudio', {
  write: writeProject, busy: () => !!viewer.drag, typing: () => !!viewer.editing, active: () => state.active,
  thumb: doc => { try { return renderThumb(doc, 200).toDataURL('image/webp', 0.8); } catch { return null; } },
});
async function openUnsaved(r) {
  const p = progress('Opening…');
  try {
    const doc = await readProject(r.bytes);
    keeper.replaces(doc, r.id);
    doc.dirty = true;
    addDoc(doc);
  } catch (err) { console.warn(err); toast(t('"{name}" could not be opened. The file may be damaged or in a format this browser cannot read.', { name: r.name }), { kind: 'error' }); } finally { p.done(); }
}

function addDoc(doc) {
  state.docs.push(doc);
  keeper.watch(doc);
  doc.addEventListener('change', e => {
    if (doc === state.active && e.detail?.reason !== 'live') renderChrome();
    if (e.detail?.reason !== 'live') scheduleRecentThumb(doc);
  });
  doc.addEventListener('saved', () => renderChrome());
  measureAuto(doc);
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

// ─── Opening files ────────────────────────────────────────────────────────────

const ACCEPT = 'image/*,.heic,.heif,.avif,.webp,.tif,.tiff,.dng,.cr2,.cr3,.nef,.arw,.orf,.rw2,.raf,.photo';

async function openBytes(bytes, name, { handle = null, recentId = null, remember = true } = {}) {
  const existing = handle && (await findOpenByHandle(handle));
  if (existing) { activate(existing); return existing; }
  const mime = ops.sniffMime(bytes), project = isProject(bytes);
  if (!mime && !project) {
    toast(t('"{name}" is not an image this app can open.', { name }), { kind: 'error', timeout: 6000 });
    return null;
  }
  const p = progress(mime === 'image/heic' ? 'Decoding HEIC photo…' : 'Opening…');
  try {
    const doc = project ? await readProject(bytes) : await PhotoDoc.open(bytes, name);
    if (project) { doc.name = name; doc.projectHandle = handle; }
    else doc.fileHandle = handle;
    doc.recentId = recentId || uid('r');
    addDoc(doc);
    if (remember) {
      recent.remember({ id: doc.recentId, name, size: bytes.length, handle, bytes: handle ? null : bytes }).then(id => {
        doc.recentId = id;
        renderStartIfVisible();
        scheduleRecentThumb(doc, 600);
      });
    }
    return doc;
  } catch (err) {
    console.warn(err);
    toast(t('"{name}" could not be opened. The file may be damaged or in a format this browser cannot read.', { name }), { kind: 'error', timeout: 7000 });
    return null;
  } finally { p.done(); }
}

async function findOpenByHandle(handle) {
  for (const d of state.docs) if (d.projectHandle && await d.projectHandle.isSameEntry?.(handle).catch(() => false)) return d; else if (d.fileHandle && await d.fileHandle.isSameEntry?.(handle).catch(() => false)) return d;
  return null;
}

async function openFiles(files, handles = []) {
  let last = null;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const bytes = new Uint8Array(await f.arrayBuffer());
    last = (await openBytes(bytes, f.name, { handle: handles[i] || null })) || last;
  }
  return last;
}

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('Images'), accept: { 'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif', '.bmp', '.heic', '.heif', '.ico', '.svg', '.tif', '.tiff', '.dng', '.cr2', '.cr3', '.nef', '.arw', '.orf', '.rw2', '.raf'], 'application/x-photostudio': ['.photo'] } }] });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles);
    } catch (err) { if (err.name === 'AbortError') return null; }
  }
  const files = await pick({ accept: ACCEPT, multiple: true });
  if (files.length) return openFiles(files);
  return null;
}

/** Phones: open the camera directly (file input with capture), with the gallery as fallback. */
async function takePhoto() {
  const input = el('input', { type: 'file', accept: 'image/*', capture: 'environment' });
  const files = await new Promise(resolve => {
    input.addEventListener('change', () => resolve([...input.files]));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
  if (files.length) return openFiles(files);
  return null;
}

async function pasteFromClipboard() {
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find(x => x.startsWith('image/'));
      if (type) {
        const blob = await item.getType(type);
        const doc = await openBytes(new Uint8Array(await blob.arrayBuffer()), t('Pasted image.png'), { remember: false });
        if (doc) { doc.dirty = true; renderChrome(); }
        return;
      }
    }
    toast(t('There is no image on the clipboard.'), { kind: 'warn' });
  } catch {
    toast(t('Press {key} to paste an image.', { key: keyLabel('Mod+V') }));
  }
}

/** Values for the "Auto" filter tile, from a small render of the unadjusted photo. */
function measureAuto(doc) {
  const keep = doc.adjustments;
  doc.adjustments = { ...ADJUST_DEFAULTS };
  try {
    const c = renderThumb(doc, 256, { overlays: !!doc.template });
    doc.autoParams = autoEnhanceParams(c.getContext('2d').getImageData(0, 0, c.width, c.height));
  } catch { /* ignore */ } finally { doc.adjustments = keep; }
}

/** Page size in PDF points for documents with a real print size (passport photos, sheets). */
function printSize(doc) {
  if (!doc.dpi) return {};
  const c = doc.cropPx();
  return { width: c.w / doc.dpi * 72, height: c.h / doc.dpi * 72 };
}

/** Start-screen cards: open a photo first when none is open, then run the task. */
async function withPhoto(fn) {
  if (!state.active) await openDialog();
  if (state.active) fn();
}

// ─── Saving ───────────────────────────────────────────────────────────────────

async function withBusy(label, fn) {
  const p = progress(label);
  try { return await fn((f, l) => p.set(f, l)); } finally { p.done(); }
}

const WRITABLE = ['jpeg', 'png', 'webp', 'avif'];

async function save() {
  const doc = state.active;
  if (!doc) return false;
  viewer.finishEditing();
  if (doc.projectHandle !== undefined) return saveProject();
  const fmt = doc.saveFormat || ops.formatFromMime(doc.mime);
  // A JPEG cannot hold a cutout's transparency: let the user pick a format instead
  const loses = fmt === 'jpeg' && doc.isTransparent;
  if (!loses && doc.fileHandle?.createWritable && WRITABLE.includes(fmt) && await ops.canEncode(fmt)) {
    try {
      const out = await withBusy('Saving…', () => ops.exportDoc(doc, { format: fmt, quality: doc.saveQuality ?? 0.92 }));
      const w = await doc.fileHandle.createWritable();
      await w.write(out.bytes); await w.close();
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

/** A .photo file keeps the original, the layers and every setting. */
async function saveProject(asNew = false) {
  const doc = state.active;
  if (!doc) return false;
  viewer.finishEditing();
  try {
    const bytes = await withBusy('Saving…', () => writeProject(doc)), file = `${ops.stem(doc.name)}.photo`;
    if (!asNew && doc.projectHandle?.createWritable) {
      const w = await doc.projectHandle.createWritable();
      await w.write(bytes); await w.close();
      toast(t('Saved'), { kind: 'success', timeout: 1600 });
    } else {
      const handle = await saveBytesAs(bytes, file, 'photo');
      if (handle === false) return false;
      doc.projectHandle = handle;
      doc.name = handle?.name || file;
    }
    doc.markSaved();
    return true;
  } catch (err) {
    if (err.name === 'AbortError') return false;
    console.error(err);
    toast(t('The image could not be saved: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 });
    return false;
  }
}

async function saveAs() {
  const doc = state.active;
  if (!doc) return false;
  viewer.finishEditing();
  let res;
  try { res = await tools.convertTool({ title: 'Save as', save: true }); } catch (err) {
    console.error(err);
    toast(t('The image could not be saved: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 });
    return false;
  }
  if (!res) return false;
  if (res.handle) { doc.fileHandle = res.handle; doc.name = res.handle.name; doc.saveFormat = res.format; }
  doc.saveQuality = res.quality;
  doc.markSaved();
  return true;
}

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveBytesAs(bytes, name, fmt) {
  const f = fmt === 'photo' ? { mime: 'application/x-photostudio', ext: 'photo', label: 'Photo Studio' } : ops.FORMATS[fmt] || ops.FORMATS[ops.formatFromMime(ops.sniffMime(bytes))] || ops.FORMATS.png;
  if (window.showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: f.label, accept: { [f.mime]: [`.${f.ext}`] } }] });
      const w = await handle.createWritable();
      await w.write(bytes); await w.close();
      toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' });
      return handle;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    }
  }
  download(new Blob([bytes], { type: f.mime }), name);
  toast(t('Downloaded {name} ({size})', { name, size: formatBytes(bytes.length) }), { kind: 'success' });
  return null;
}

async function downloadMany(files, zipName) {
  if (files.length === 1) { download(new Blob([files[0].bytes]), files[0].name); return; }
  const { zipSync } = await fflate();
  const entries = Object.fromEntries(files.map(f => [f.name, [f.bytes, { level: 0 }]]));
  download(new Blob([zipSync(entries)], { type: 'application/zip' }), zipName);
  toast(t('{n} files saved as {name}', { n: files.length, name: zipName }), { kind: 'success' });
}

async function copyImage() {
  const doc = state.active;
  if (!doc) return;
  try {
    const out = await withBusy('Copying…', () => ops.exportDoc(doc, { format: 'png', meta: 'none' }));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([out.bytes], { type: 'image/png' }) })]);
    toast(t('Image copied'), { kind: 'success', timeout: 1600 });
  } catch (err) {
    console.warn(err);
    toast(t('The image could not be copied: {msg}', { msg: err.message }), { kind: 'error' });
  }
}

async function printDoc() {
  const doc = state.active;
  if (!doc) return;
  const out = await withBusy('Preparing…', () => ops.exportDoc(doc, { format: 'png', meta: 'none' }));
  const url = URL.createObjectURL(new Blob([out.bytes], { type: 'image/png' }));
  const frame = el('iframe', { style: { position: 'fixed', right: '0', bottom: '0', width: '1px', height: '1px', border: '0', opacity: '0' } });
  document.body.append(frame);
  // Passport photos and sheets print at their real size
  const pt = printSize(doc), whole = doc.template?.kind === 'sheet';
  const css = pt.width
    ? `@page{${whole ? `size:${pt.width}pt ${pt.height}pt;margin:0` : 'margin:10mm'}}html,body{margin:0}img{width:${pt.width}pt;height:${pt.height - (whole ? 0.5 : 0)}pt;display:block}`
    : '@page{margin:10mm}html,body{margin:0;height:100%}img{max-width:100%;max-height:100vh;display:block;margin:auto}';
  frame.srcdoc = `<!doctype html><title>${doc.name.replace(/</g, '')}</title><style>${css}</style><img src="${url}">`;
  frame.addEventListener('load', () => {
    const img = frame.contentDocument.querySelector('img');
    const go = () => { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch { window.open(url, '_blank'); } };
    if (img.complete) setTimeout(go, 100); else img.onload = () => setTimeout(go, 100);
    setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 120000);
  });
}

// ─── Actions ──────────────────────────────────────────────────────────────────

Object.assign(actions, {
  rotate(dir) {
    const doc = state.active;
    if (!doc) return;
    viewer.rotateDraft(dir);
    doc.change(dir > 0 ? 'Rotate right' : 'Rotate left', () => doc.rotateBy(dir), { reason: 'crop-rotate' });
    viewer.fit();
  },

  flip(horizontal) {
    const doc = state.active;
    if (!doc) return;
    viewer.flipDraft(horizontal);
    doc.change(horizontal ? 'Flip horizontal' : 'Flip vertical', () => doc.flip(horizontal), { reason: 'crop-rotate' });
  },

  applyPreset(id) {
    const doc = state.active;
    if (id === 'auto') return actions.autoEnhance(true);
    doc.change('Apply filter', () => {
      doc.adjustments.filterPreset = id;
      doc.adjustments.filterStrength = 100;
      if (id === 'none') Object.assign(doc.adjustments, { ...ADJUST_DEFAULTS });
    });
  },

  autoEnhance(fromTile = false) {
    const doc = state.active;
    if (!doc) return;
    if (doc.template) measureAuto(doc);     // the photos on a design change
    const p = doc.autoParams;
    if (!p) return;
    doc.change('Auto-enhance', () => {
      Object.assign(doc.adjustments, p);
      if (fromTile) doc.adjustments.filterPreset = 'none';
    });
    toast(t('Auto-enhanced. Fine-tune with the sliders, or undo.'), { timeout: 2600 });
  },

  /** Filter and sliders of one photo for others. Auto-enhance's levels stay behind: they fit only this photo. */
  copyAdjustments() {
    prefs('look', { ...state.active.adjustments, levels: null });
    toast(t('Adjustments copied. Open another photo and choose Image > Paste adjustments.'), { kind: 'success', timeout: 4000 });
  },
  pasteAdjustments() {
    const doc = state.active, look = prefs('look');
    if (doc && look) doc.change('Paste adjustments', () => { doc.adjustments = { ...ADJUST_DEFAULTS, ...look, levels: doc.adjustments.levels }; });
  },

  setAdjust(k, v) {
    const doc = state.active;
    if (doc.adjustments[k] === v) return;
    doc.change('Reset slider', () => { doc.adjustments[k] = v; });
  },

  resetAdjustments() {
    const doc = state.active;
    doc.change('Reset adjustments', () => { doc.adjustments = { ...ADJUST_DEFAULTS }; });
  },

  resetAll() {
    const doc = state.active;
    if (!doc) return;
    doc.change('Revert to original', () => doc.revert());
    select(null);
    viewer.fit();
  },

  toggleHidden(id) {
    const doc = state.active;
    const f = doc.findObject(id);
    if (!f) return;
    doc.change(f.obj.hidden ? 'Show layer' : 'Hide layer', () => { f.obj.hidden = !f.obj.hidden; });
  },

  showAll(show) {
    const doc = state.active;
    doc.change(show ? 'Show all' : 'Hide all', () => doc.objects.forEach(o => { o.hidden = !show; }));
  },

  deleteAll() {
    const doc = state.active;
    doc.change('Delete all overlays', () => { doc.objects = []; });
    select(null);
  },

  deleteObject(id) {
    const doc = state.active;
    const f = doc?.findObject(id);
    if (!f) return;
    viewer.finishEditing();
    doc.change(DELETE_LABELS[f.obj.type] || 'Delete', () => doc.objects.splice(f.index, 1));
    select(null);
  },

  duplicateObject() {
    const doc = state.active;
    const f = state.selection && doc?.findObject(state.selection.objId);
    if (!f) return;
    const copy = structuredClone(f.obj);
    copy.id = uid();
    if (copy.type !== 'watermark') move(copy, 0.02 * doc.unit / doc.oriented.W, 0.02 * doc.unit / doc.oriented.H);
    doc.change('Duplicate', () => doc.objects.splice(f.index + 1, 0, copy));
    select('img', copy.id);
  },

  arrange(where) {
    const doc = state.active;
    const f = state.selection && doc.findObject(state.selection.objId);
    if (!f) return;
    doc.change(where === 'front' ? 'Bring to front' : 'Send to back', () => {
      doc.objects.splice(f.index, 1);
      if (where === 'front') doc.objects.push(f.obj); else doc.objects.unshift(f.obj);
    });
  },

  reorder(id, targetId, above) {
    const doc = state.active;
    if (id === targetId) return;
    doc.change('Reorder layers', () => {
      const from = doc.objects.findIndex(o => o.id === id);
      const [o] = doc.objects.splice(from, 1);
      let to = doc.objects.findIndex(x => x.id === targetId);
      // The list shows the top layer first, so "above" in the list means later in the array
      if (above) to += 1;
      doc.objects.splice(to, 0, o);
    });
  },

  setMeta(v) {
    const doc = state.active;
    if (doc.meta === v) return;
    doc.change(v === 'none' ? 'Strip metadata' : 'Change metadata setting', () => { doc.meta = v; });
  },

  stripExif() {
    const doc = state.active;
    if (!doc) return;
    if (doc.meta !== 'none') doc.change('Strip metadata', () => { doc.meta = 'none'; });
    sidebar.show('meta');
    toast(t('All metadata (camera, date, location) will be removed when you save.'), { kind: 'success', timeout: 4000 });
  },

  /** Cut out the photo, or the selected picture on a design. */
  async removeBackground() {
    const doc = state.active;
    if (!doc) return;
    const pictures = doc.objects.filter(o => o.type === 'image' && o.asset && !o.copy);
    const sel = state.selection && doc.findObject(state.selection.objId)?.obj;
    const target = sel?.type === 'image' && sel.asset ? sel : doc.template && pictures.length === 1 ? pictures[0] : null;
    if (target) return gallery.cutObject(doc, target.id);
    if (doc.template) { toast(t('Click the photo whose background should go, then try again.'), { kind: 'warn' }); return; }
    const mask = await photoMask(doc);
    if (!mask || !state.docs.includes(doc)) return;
    doc.change('Remove background', () => { doc.cutout = { asset: mask, strokes: [], shadow: doc.cutout?.shadow || false }; });
    select(null);
    if (!isMobile() && document.body.classList.contains('insp-collapsed')) toggleInspector();
    toast(t('Background removed. Choose a new one in the panel, or refine the edges with the brush.'), { kind: 'success', timeout: 5000 });
  },

  restoreBackground() {
    const doc = state.active;
    if (!doc?.cutout) return;
    if (state.tool === 'refine') setTool('select');
    doc.change('Restore background', () => { doc.cutout = null; doc.backdrop = null; });
  },

  restorePicture(id) {
    const doc = state.active, o = doc.findObject(id)?.obj;
    if (!o?.original) return;
    doc.change('Restore background', () => { o.asset = o.original; delete o.original; o.px = 0; o.py = 0; });
  },

  setBackdrop(b) {
    const doc = state.active;
    doc.change('Change background', () => { doc.backdrop = b; });
  },

  async backdropImage() {
    const doc = state.active;
    const [f] = await pick({ accept: ACCEPT });
    if (!f) return;
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const img = await ops.decodeImage(bytes, ops.sniffMime(bytes));
      actions.setBackdrop({ type: 'image', asset: doc.addAsset(null, f.type, img.preview) });
    } catch { toast(t('That image could not be read.'), { kind: 'error' }); }
  },

  /** Replace what was painted with the retouch tool by its surroundings. */
  async eraseMarked() {
    const doc = state.active;
    if (!doc || !viewer.marks.length) return;
    const patch = await erasePatch(doc, viewer.marks);
    if (patch === null) return;                      // declined or failed: keep the painting
    viewer.clearMarks();
    if (patch) doc.change('Remove object', () => { doc.patches.push(patch); });
  },

  relayout: () => layoutCollage(state.active),
  choosePhoto: id => gallery.chooseForFrame(id),
  insertPhoto: () => gallery.insertPhotos(),
  printSheet: () => gallery.printSheetTool(),

  tool: name => chooseTool(name),
  run: name => runTool(name),
});

const DELETE_LABELS = { image: 'Delete photo', text: 'Delete text', rect: 'Delete shape', ellipse: 'Delete shape', arrow: 'Delete arrow', pen: 'Delete drawing', redactBlur: 'Delete blur', redactPixelate: 'Delete pixelation', watermark: 'Delete watermark' };

// ─── Clipboard (overlays) ─────────────────────────────────────────────────────

let clipboard = null, clipboardAssets = new Map();

function copyObject(cut = false) {
  const doc = state.active;
  const f = state.selection && doc?.findObject(state.selection.objId);
  if (!f) return false;
  clipboard = structuredClone(f.obj);
  // Pictures travel with the copy, so it can be pasted into another tab. Closing a tab frees its
  // bitmaps, so the copy gets its own.
  clipboardAssets = new Map([f.obj.asset, f.obj.original].filter(id => doc.assets.has(id)).map(id => {
    const a = doc.assets.get(id), c = ops.newCanvas(a.w, a.h);
    c.getContext('2d').drawImage(a.bitmap, 0, 0);
    return [id, { ...a, bitmap: c }];
  }));
  if (cut) actions.deleteObject(f.obj.id);
  return true;
}

function pasteObject() {
  const doc = state.active;
  if (!doc || !clipboard) return false;
  const o = structuredClone(clipboard);
  o.id = uid();
  for (const k of ['asset', 'original']) if (o[k] && !doc.assets.has(o[k])) { const a = clipboardAssets.get(o[k]); if (a) doc.assets.set(o[k], a); else delete o[k]; }
  if (o.type === 'image') { if (!o.asset) return false; o.slot = false; delete o.cell; }
  const b = bounds(o, doc);
  if (doc.objects.some(x => x.type === o.type && Math.abs(bounds(x, doc).x - b.x) < 1e-4)) move(o, 0.02 * doc.unit / doc.oriented.W, 0.02 * doc.unit / doc.oriented.H);
  doc.change('Paste', () => doc.objects.push(o));
  select('img', o.id);
  clipboard = structuredClone(o);
  return true;
}

// ─── Tools ────────────────────────────────────────────────────────────────────

function chooseTool(name) {
  if (!state.active) return;
  if (name === 'rect' || name === 'ellipse') { setTool('shape', { shape: name }); return; }
  if (name === 'blur' || name === 'pixelate') {
    state.opts.redact.mode = name === 'blur' ? 'redactBlur' : 'redactPixelate';
    setTool('redact');
    emit('toolopts');
    return;
  }
  if (name === 'erase' && state.active.template) { toast(t('Remove objects in the photo first, then put it into the design.'), { kind: 'warn', timeout: 5000 }); return; }
  if (name === 'refine' && !state.active.cutout) return;
  setTool(name);
}

// Brush bar for removing objects and refining a cutout, over the bottom of the photo
const taskBar = el('div.task-bar', { hidden: true });
$('#viewerWrap').append(taskBar);
function renderTaskBar() {
  const tool = state.active && ['erase', 'refine'].includes(state.tool) ? state.tool : null;
  taskBar.hidden = !tool;
  if (!tool) return;
  const b = state.opts.brush;
  const size = el('label.tb-size', el('span', t('Brush')), el('input.slider', { type: 'range', min: 0.01, max: 0.3, step: 0.005, value: b.size, 'aria-label': t('Brush size'), oninput: e => { b.size = +e.target.value; saveToolOpts(); } }));
  const button = (label, fn, primary, disabled) => el(`button.btn${primary ? '.primary' : ''}`, { type: 'button', disabled: !!disabled, onclick: fn }, t(label));
  if (tool === 'erase') {
    const none = !viewer.marks.length;
    taskBar.replaceChildren(
      el('span.task-hint', t(none ? 'Paint over what should disappear.' : 'Ready? Then press Remove.')), size,
      button('Clear', () => viewer.clearMarks(), false, none), button('Remove', () => actions.eraseMarked(), true, none),
      button('Done', () => setTool('select')));
  } else {
    taskBar.replaceChildren(
      segmented([['erase', 'Erase'], ['keep', 'Bring back']], b.mode, v => { b.mode = v; saveToolOpts(); }), size,
      button('Done', () => setTool('select'), true));
  }
}
on('tool', renderTaskBar);
on('marks', renderTaskBar);
on('choosephoto', id => gallery.chooseForFrame(id));

// Phones: a compact crop bar over the bottom of the photo instead of the full panel,
// so the crop frame stays visible. The panel still has every option.
const cropBar = el('div.m-cropbar#cropBar', { hidden: true });
$('#viewerWrap').append(cropBar);
function straightenRow() {
  const doc = state.active;
  let from = null;
  const row = slider(-45, 45, 0.5, doc.straighten || 0, (v, final) => {
    from ||= doc.snapshot();
    doc.setStraighten(v, from);
    if (final) { doc.commitFrom('Straighten', from, { reason: 'crop-rotate' }); from = null; } else doc.live();
  }, n => `${(+n).toFixed(1)}°`);
  row.firstChild.setAttribute('aria-label', t('Straighten'));
  return row;
}
function renderCropBar() {
  const show = isMobile() && state.tool === 'crop' && !!state.active;
  const was = !cropBar.hidden;
  cropBar.hidden = !show;
  if (!show) { if (was) viewer.applyFit(); return; }
  const btn = (ic, tip, fn) => el('button.icon-btn', { type: 'button', 'aria-label': t(tip), html: icon(ic, 20), onclick: fn });
  cropBar.replaceChildren(...[
    el('div.m-aspects', ...ASPECTS.map(([id, label]) => el(`button.chip${state.cropAspect === id ? '.on' : ''}`, {
      type: 'button', onclick: () => { viewer.setCropAspect(id); renderCropBar(); },
    }, t(label)))),
    state.active.template ? null : straightenRow(),
    el('div.m-croprow',
      btn('rotateLeft', 'Rotate left', () => actions.rotate(-1)),
      btn('flipH', 'Flip horizontal', () => actions.flip(true)),
      btn('sliders', 'More options', () => toggleInspector()),
      el('div.grow'),
      el('button.btn', { type: 'button', onclick: () => viewer.cropCancel() }, t('Cancel')),
      el('button.btn.primary', { type: 'button', onclick: () => viewer.cropApply() }, t('Apply')))].filter(Boolean));
  if (!was) viewer.fit();
}
on('tool', renderCropBar);
mobileQuery.addEventListener('change', renderCropBar);

async function runTool(name) {
  if (!state.active && !['batch', 'templates', 'passport'].includes(name)) return;
  viewer.finishEditing();
  const map = {
    resize: tools.resizeTool, compress: tools.compressTool, convert: () => tools.convertTool(), export: () => tools.convertTool({ title: 'Export' }),
    watermark: tools.watermarkTool, batch: () => tools.batchTool(),
    templates: () => gallery.templatesTool(), passport: () => gallery.passportTool(), cutout: () => actions.removeBackground(),
    sheet: () => gallery.printSheetTool(),
  };
  try { await map[name]?.(); } catch (err) {
    console.error(err);
    toast(t('Something went wrong: {msg}', { msg: err.message || String(err) }), { kind: 'error', timeout: 8000 });
  }
}

function toggleCompare(force) {
  if (!state.active) return;
  state.compare = force ?? !state.compare;
  if (state.compare && state.tool === 'crop') setTool('select');
  viewer.render();
  updateToolbar();
  if (state.compare) toastStatus(t('Drag the divider to compare before and after.'));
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

// ─── Menus ────────────────────────────────────────────────────────────────────

const noDoc = () => !state.active;

function menus() {
  const sel = () => state.selection;
  return [
    ['File', [
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'New from template…', icon: 'templates', action: () => runTool('templates') },
      { label: 'Passport photo…', icon: 'passport', action: () => runTool('passport') },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      { label: 'Take photo…', icon: 'camera', action: takePhoto },
      { label: 'New from clipboard', icon: 'copy', action: pasteFromClipboard },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as…', icon: 'download', key: 'Mod+Shift+S', action: saveAs, disabled: noDoc },
      { label: 'Save as project…', icon: 'layers', action: () => saveProject(true), disabled: noDoc },
      { label: 'Export as', icon: 'convert', disabled: noDoc, submenu: [
        { label: 'JPG…', raw: true, action: () => tools.convertTool({ title: 'Export', defaultFormat: 'jpeg' }) },
        { label: 'PNG…', raw: true, action: () => tools.convertTool({ title: 'Export', defaultFormat: 'png' }) },
        ...(canWebp() ? [{ label: 'WebP…', raw: true, action: () => tools.convertTool({ title: 'Export', defaultFormat: 'webp' }) }] : []),
        { label: 'ICO…', raw: true, action: () => tools.convertTool({ title: 'Export', defaultFormat: 'ico' }) },
      ] },
      { label: 'Batch convert…', icon: 'batch', action: () => runTool('batch') },
      '-',
      ...pdfPrintItems(),
      '-',
      { label: 'Revert to original', icon: 'history', action: () => actions.resetAll(), disabled: () => !state.active?.canUndo && !state.active?.dirty },
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      { label: 'Cut', key: 'Mod+X', action: () => copyObject(true), disabled: () => !sel() },
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copyObject(), disabled: () => !sel() },
      { label: 'Paste', key: 'Mod+V', action: pasteObject, disabled: () => !clipboard || noDoc() },
      { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: actions.duplicateObject, disabled: () => !sel() },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: () => sel() && actions.deleteObject(sel().objId), disabled: () => !sel() },
      '-',
      { label: 'Copy image', icon: 'images', key: 'Mod+Shift+C', action: copyImage, disabled: noDoc },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Fit on screen', icon: 'fitPage', key: 'Mod+0', action: () => viewer.fit(), disabled: noDoc, checked: () => viewer.mode === 'fit' },
      { label: 'Actual pixels (100 %)', key: 'Mod+1', action: () => viewer.zoomTo(1), disabled: noDoc },
      '-',
      { label: 'Compare before / after', icon: 'beforeAfter', key: '\\', action: () => toggleCompare(), checked: () => state.compare, disabled: noDoc },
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
    ['Image', [
      { label: 'Crop & rotate', icon: 'crop', key: 'C', action: () => chooseTool('crop'), disabled: noDoc },
      { label: 'Resize…', icon: 'resize', key: 'Mod+Alt+I', action: () => runTool('resize'), disabled: noDoc },
      '-',
      { label: 'Rotate left', icon: 'rotateLeft', key: '[', action: () => actions.rotate(-1), disabled: noDoc },
      { label: 'Rotate right', icon: 'rotateRight', key: ']', action: () => actions.rotate(1), disabled: noDoc },
      { label: 'Flip horizontal', icon: 'flipH', key: 'Shift+H', action: () => actions.flip(true), disabled: noDoc },
      { label: 'Flip vertical', icon: 'flipV', key: 'Shift+V', action: () => actions.flip(false), disabled: noDoc },
      '-',
      { label: 'Remove background', icon: 'cutout', key: 'Shift+B', action: () => runTool('cutout'), disabled: noDoc },
      { label: 'Refine cutout', icon: 'pen', action: () => chooseTool('refine'), disabled: () => !state.active?.cutout },
      { label: 'Restore background', icon: 'history', action: () => actions.restoreBackground(), disabled: () => !state.active?.cutout },
      { label: 'Remove objects', icon: 'eraser', key: 'E', action: () => chooseTool('erase'), disabled: () => noDoc() || !!state.active.template },
      '-',
      { label: 'Auto-enhance', icon: 'wand', key: 'Mod+Shift+A', action: () => actions.autoEnhance(), disabled: noDoc },
      { label: 'Filters', icon: 'filter', disabled: noDoc, submenu: [
        { label: 'Original', action: () => actions.applyPreset('none'), checked: () => state.active?.adjustments.filterPreset === 'none' },
        '-',
        ...[['bw', 'B&W'], ['warm', 'Warm'], ['cool', 'Cool'], ['vivid', 'Vivid'], ['fade', 'Fade'], ['noir', 'Noir'], ['sepia', 'Sepia'], ['vintage', 'Vintage'], ['cinema', 'Cinema'], ['golden', 'Golden'], ['film', 'Film'], ['rose', 'Rose'], ['dramatic', 'Drama']]
          .map(([id, label]) => ({ label, action: () => actions.applyPreset(id), checked: () => state.active?.adjustments.filterPreset === id })),
      ] },
      { label: 'Copy adjustments', icon: 'copy', action: () => actions.copyAdjustments(), disabled: () => !state.active?.hasAdjustments },
      { label: 'Paste adjustments', action: () => actions.pasteAdjustments(), disabled: () => noDoc() || !prefs('look') },
      { label: 'Reset adjustments', icon: 'sliders', action: () => actions.resetAdjustments(), disabled: () => !state.active?.hasAdjustments },
    ]],
    ['Insert', [
      { label: 'Photo…', icon: 'photo', action: () => actions.insertPhoto(), disabled: noDoc },
      { label: 'Text', icon: 'text', key: 'T', action: () => chooseTool('text'), disabled: noDoc },
      { label: 'Arrow', icon: 'arrow', key: 'A', action: () => chooseTool('arrow'), disabled: noDoc },
      { label: 'Rectangle', icon: 'rect', key: 'R', action: () => chooseTool('rect'), disabled: noDoc },
      { label: 'Ellipse', icon: 'ellipse', key: 'O', action: () => chooseTool('ellipse'), disabled: noDoc },
      { label: 'Drawing', icon: 'pen', key: 'P', action: () => chooseTool('pen'), disabled: noDoc },
      '-',
      { label: 'Blur box', icon: 'blur', key: 'B', action: () => chooseTool('blur'), disabled: noDoc },
      { label: 'Pixelate box', icon: 'pixelate', key: 'X', action: () => chooseTool('pixelate'), disabled: noDoc },
      '-',
      { label: 'Watermark…', icon: 'watermark', key: 'W', action: () => runTool('watermark'), disabled: noDoc },
    ]],
    ['Tools', [
      { label: 'Compress image…', icon: 'compress', action: () => runTool('compress'), disabled: noDoc },
      { label: 'Convert format…', icon: 'convert', action: () => runTool('convert'), disabled: noDoc },
      { label: 'Resize image…', icon: 'resize', action: () => runTool('resize'), disabled: noDoc },
      { label: 'Add watermark…', icon: 'watermark', action: () => runTool('watermark'), disabled: noDoc },
      '-',
      { label: 'Strip EXIF metadata', icon: 'shield', action: () => actions.stripExif(), disabled: noDoc },
      { label: 'Batch convert & strip EXIF…', icon: 'batch', action: () => runTool('batch') },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Photo Studio', icon: 'info', action: showAbout },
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
  const items = () => menus();
  bar.replaceChildren(...items().map(([label], k) => {
    const b = el('button.menubar-item', { role: 'menuitem', 'data-menu-trigger': '' }, t(label));
    const open = () => {
      const r = b.getBoundingClientRect();
      bar.querySelectorAll('.open').forEach(n => n.classList.remove('open'));
      b.classList.add('open');
      showMenu(items()[k][1], r.left, r.bottom + 2, { onClose: () => b.classList.remove('open') });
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
  { id: 'inspector', icon: 'sliders', tip: 'Properties panel', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true },
  { id: 'templates', icon: 'templates', tip: 'Templates', run: () => runTool('templates'), always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { tool: 'select', icon: 'select', tip: 'Select', key: 'V' },
  { tool: 'hand', icon: 'hand', tip: 'Hand', key: 'H' },
  { tool: 'crop', icon: 'crop', tip: 'Crop & rotate', key: 'C', label: 'Crop' },
  '|',
  { tool: 'text', icon: 'text', tip: 'Text', key: 'T', label: 'Text' },
  { tool: 'arrow', icon: 'arrow', tip: 'Arrow', key: 'A', swatch: 'arrow' },
  { tool: 'shape', icon: 'shapes', tip: 'Shapes', key: 'R', menu: () => [
    { label: 'Rectangle', icon: 'rect', key: 'R', action: () => chooseTool('rect'), checked: () => state.sub.shape === 'rect' },
    { label: 'Ellipse', icon: 'ellipse', key: 'O', action: () => chooseTool('ellipse'), checked: () => state.sub.shape === 'ellipse' },
  ] },
  { tool: 'pen', icon: 'pen', tip: 'Draw', key: 'P', swatch: 'pen' },
  { tool: 'redact', icon: 'pixelate', tip: 'Blur & pixelate', key: 'B', label: 'Redact', menu: () => [
    { label: 'Pixelate box', icon: 'pixelate', key: 'X', action: () => chooseTool('pixelate'), checked: () => state.opts.redact.mode === 'redactPixelate' },
    { label: 'Blur box', icon: 'blur', key: 'B', action: () => chooseTool('blur'), checked: () => state.opts.redact.mode === 'redactBlur' },
  ] },
  '|',
  { id: 'cutout', icon: 'cutout', tip: 'Remove background', key: 'Shift+B', run: () => runTool('cutout'), label: 'Cut out' },
  { tool: 'erase', icon: 'eraser', tip: 'Remove objects', key: 'E', label: 'Remove' },
  '|',
  { id: 'rotateLeft', icon: 'rotateLeft', tip: 'Rotate left', key: '[', run: () => actions.rotate(-1) },
  { id: 'rotateRight', icon: 'rotateRight', tip: 'Rotate right', key: ']', run: () => actions.rotate(1) },
  { id: 'compare', icon: 'beforeAfter', tip: 'Compare before / after', key: '\\', run: () => toggleCompare() },
  '~',
  { id: 'watermark', icon: 'watermark', tip: 'Add watermark', run: () => runTool('watermark') },
  { id: 'compress', icon: 'compress', tip: 'Compress image', run: () => runTool('compress'), label: 'Compress' },
  { id: 'export', icon: 'convert', tip: 'Convert or export', key: 'Mod+Shift+S', run: () => saveAs(), label: 'Export' },
  { id: 'tools', icon: 'wand', tip: 'All tools', menu: () => menus().find(m => m[0] === 'Tools')[1], label: 'Tools' },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: toggleInspector },
];

function buildToolbar() {
  const bar = $('#toolbar');
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only.m-first')); continue; }
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, dataset: { id: item.id || '', tool: item.tool || '' } });
    b.innerHTML = icon(item.tool === 'shape' ? state.sub.shape : item.icon, 20);
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    if (item.swatch) b.append(el('span.tb-swatch'));
    if (item.menu) {
      b.classList.add('has-menu');
      b.append(el('span.tb-caret', { html: icon('chevronDown', 10) }));
      b.dataset.menuTrigger = '';
    }
    b.addEventListener('click', e => {
      if (!state.active && !item.always) return;
      if (item.menu && (!item.tool || e.target.closest('.tb-caret'))) {
        const r = b.getBoundingClientRect();
        showMenu(item.menu(), r.left, r.bottom + 4);
        return;
      }
      if (item.tool === 'shape') { chooseTool(state.tool === 'shape' ? 'select' : state.sub.shape); return; }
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
    const tool = b.dataset.tool;
    const id = b.dataset.id;
    b.disabled = !doc && id !== 'open' && id !== 'templates';
    if (tool === 'erase' && doc?.template) b.disabled = true;
    if (tool) {
      const active = state.tool === tool;
      b.classList.toggle('on', active);
      b.setAttribute('aria-pressed', String(active));
      if (tool === 'shape') { const svg = b.querySelector('svg'); if (svg) svg.outerHTML = icon(state.sub.shape, 20); }
      if (tool === 'redact') { const svg = b.querySelector('svg'); if (svg) svg.outerHTML = icon(state.opts.redact.mode === 'redactBlur' ? 'blur' : 'pixelate', 20); }
    }
    if (id === 'undo') b.disabled = !doc?.canUndo;
    if (id === 'redo') b.disabled = !doc?.canRedo;
    if (id === 'compare') b.classList.toggle('on', !!state.compare);
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
    const sw = b.querySelector('.tb-swatch');
    if (sw) sw.style.background = tool === 'arrow' ? state.opts.arrow.stroke : state.opts.pen.stroke;
  }
}

on('tool', () => { updateToolbar(); });
on('toolopts', updateToolbar);
on('layout', () => requestAnimationFrame(() => viewer.applyFit()));

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const bar = $('#statusbar');
  const zoomSel = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' });
  zoomSel.addEventListener('click', () => {
    const r = zoomSel.getBoundingClientRect();
    showMenu([
      { label: 'Fit on screen', icon: 'fitPage', action: () => viewer.fit(), checked: viewer.mode === 'fit' },
      '-',
      ...[0.25, 0.5, 1, 2, 4, 8].map(z => ({ label: `${Math.round(z * 100)} %`, raw: true, action: () => viewer.zoomTo(z), checked: viewer.mode === 'custom' && Math.abs(viewer.zoom - z) < 0.001 })),
    ], r.left, r.top - 8 - 250);
  });
  bar.replaceChildren(
    el('div.sb-group.sb-info', el('span', { id: 'sbSize' }), el('span.sb-dim', { id: 'sbFile' })),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your photos are processed on this device and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group',
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', html: icon('zoomOut', 16), onclick: () => viewer.zoomStep(-1) }),
      zoomSel,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', html: icon('zoomIn', 16), onclick: () => viewer.zoomStep(1) }),
      el('div.tb-sep'),
      el('button.icon-btn.sm', { id: 'fitP', 'data-tip': 'Fit on screen', 'data-key': 'Mod+0', html: icon('fitPage', 16), onclick: () => viewer.fit() })),
  );
}

function renderStatus() {
  const doc = state.active;
  document.body.classList.toggle('no-doc', !doc);
  if (!$('#sbSize')) return;
  if (!doc) { $('#sbSize').textContent = ''; $('#sbFile').textContent = ''; $('#zoomVal').textContent = ''; return; }
  const s = doc.outputSize;
  $('#sbSize').textContent = `${s.w} × ${s.h} px`;
  const fmt = ops.formatFromMime(doc.mime);
  $('#sbFile').textContent = `${fmt ? ops.FORMATS[fmt].label : (doc.mime.split('/')[1] || '').toUpperCase()} · ${formatBytes(doc.sourceBytes.length)}`;
  $('#zoomVal').textContent = `${Math.round(viewer.zoom * 100)} %`;
  $('#fitP')?.classList.toggle('on', viewer.mode === 'fit');
}

on('zoom', renderStatus);

// ─── Context menus ────────────────────────────────────────────────────────────

on('imagemenu', ({ x, y }) => {
  showMenu([
    clipboard ? { label: 'Paste', key: 'Mod+V', action: pasteObject } : null,
    clipboard ? '-' : null,
    { label: 'Crop & rotate', icon: 'crop', key: 'C', action: () => chooseTool('crop') },
    { label: 'Remove background', icon: 'cutout', action: () => runTool('cutout') },
    state.active?.template ? null : { label: 'Remove objects', icon: 'eraser', key: 'E', action: () => chooseTool('erase') },
    { label: 'Rotate left', icon: 'rotateLeft', key: '[', action: () => actions.rotate(-1) },
    { label: 'Rotate right', icon: 'rotateRight', key: ']', action: () => actions.rotate(1) },
    { label: 'Flip horizontal', icon: 'flipH', key: 'Shift+H', action: () => actions.flip(true) },
    '-',
    { label: 'Auto-enhance', icon: 'wand', action: () => actions.autoEnhance() },
    { label: 'Compare before / after', icon: 'beforeAfter', key: '\\', action: () => toggleCompare(), checked: state.compare },
    '-',
    { label: 'Copy image', icon: 'images', key: 'Mod+Shift+C', action: copyImage },
    { label: 'Save as…', icon: 'download', key: 'Mod+Shift+S', action: saveAs },
  ], x, y);
});

on('objmenu', ({ x, y }) => {
  const s = state.selection;
  if (!s) return;
  const f = state.active.findObject(s.objId);
  showMenu([
    f?.obj.type === 'text' ? { label: 'Edit text', icon: 'text', action: () => viewer.startEditing(s.objId) } : null,
    f?.obj.type === 'image' && !f.obj.copy ? { label: f.obj.asset ? 'Replace photo…' : 'Choose photo…', icon: 'photo', action: () => gallery.chooseForFrame(s.objId) } : null,
    f?.obj.type === 'image' && f.obj.asset ? { label: 'Remove background', icon: 'cutout', action: () => gallery.cutObject(state.active, s.objId) } : null,
    { label: 'Cut', key: 'Mod+X', action: () => copyObject(true) },
    { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copyObject() },
    { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: actions.duplicateObject },
    '-',
    { label: f?.obj.hidden ? 'Show' : 'Hide', icon: f?.obj.hidden ? 'eye' : 'eyeOff', action: () => actions.toggleHidden(s.objId) },
    { label: 'Bring to front', icon: 'bringFront', action: () => actions.arrange('front') },
    { label: 'Send to back', icon: 'sendBack', action: () => actions.arrange('back') },
    '-',
    { label: 'Delete', icon: 'trash', key: 'Delete', action: () => actions.deleteObject(s.objId) },
  ], x, y);
});

on('focusinspector', () => {
  if (isMobile() ? !document.body.classList.contains('insp-open') : document.body.classList.contains('insp-collapsed')) toggleInspector();
});

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'layers');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'layers'); else sidebar.show(null);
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
    const mv = ev => { const w = Math.max(170, Math.min(480, start + ev.clientX - sx)); document.documentElement.style.setProperty('--side-w', `${w}px`); };
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); emit('layout'); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();

// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Tools', [['V', 'Select'], ['H', 'Hand (or hold Space)'], ['C', 'Crop & rotate'], ['T', 'Text'], ['A', 'Arrow'], ['R', 'Rectangle'], ['O', 'Ellipse'], ['P', 'Draw'], ['E', 'Remove objects'], ['Shift+B', 'Remove background'], ['B', 'Blur box'], ['X', 'Pixelate box'], ['W', 'Watermark'], ['Escape', 'Back to Select']]],
    ['Editing', [['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Mod+C', 'Copy'], ['Mod+V', 'Paste'], ['Mod+D', 'Duplicate'], ['Delete', 'Delete selection'], ['←↑→↓', 'Nudge (Shift: 10 px)'], ['Shift', 'Keep proportions / snap angles while dragging'], ['Enter', 'Apply crop']]],
    ['Image', [['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as / export'], ['Mod+Shift+C', 'Copy image'], ['[', 'Rotate left'], [']', 'Rotate right'], ['Shift+H', 'Flip horizontal'], ['Shift+V', 'Flip vertical'], ['Mod+Shift+A', 'Auto-enhance'], ['\\', 'Compare before / after'], ['Mod+=', 'Zoom in'], ['Mod+-', 'Zoom out'], ['Mod+0', 'Fit on screen'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 720, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', k.includes('+') || k.length <= 6 ? keyLabel(k) : k)), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About Photo Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', 'Photo Studio'),
      el('p', t('A photo editor that runs entirely in your browser. Your photos are opened, edited and saved on this device and are never uploaded anywhere.')),
      el('p.muted', t('Built with exifr, UPNG.js, UTIF.js, pako, fflate, libheif and ONNX Runtime. Cutouts use IS-Net, object removal uses MI-GAN. Works offline once loaded.'))),
  });
}

// ─── Start screen & recent files ──────────────────────────────────────────────

let recentCache = [];

function recentMenuItems() {
  return recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'photo', action: () => openRecent(r) }));
}

async function openRecent(r) {
  try {
    if (r.handle) {
      if ((await r.handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
        const res = await r.handle.requestPermission?.({ mode: 'readwrite' });
        if (res !== 'granted' && (await r.handle.requestPermission?.({ mode: 'read' })) !== 'granted') return;
      }
      const f = await r.handle.getFile();
      return openBytes(new Uint8Array(await f.arrayBuffer()), f.name, { handle: r.handle, recentId: r.id });
    }
    if (r.bytes) return openBytes(r.bytes, r.name, { recentId: r.id });
    toast(t('This file is no longer available. Open it again from your device.'), { kind: 'warn' });
  } catch (err) {
    console.warn(err);
    toast(t('This file is no longer available. Open it again from your device.'), { kind: 'warn' });
  }
}

const thumbTimers = new Map();
function scheduleRecentThumb(doc, delay = 2500) {
  if (!doc.recentId) return;
  clearTimeout(thumbTimers.get(doc.id));
  thumbTimers.set(doc.id, setTimeout(() => {
    try {
      const c = renderThumb(doc, 200);
      const s = doc.outputSize;
      recent.setThumb(doc.recentId, c.toDataURL('image/jpeg', 0.8), `${s.w}×${s.h}`);
    } catch { /* ignore */ }
  }, delay));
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
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('photo', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', [typeof r.pages === 'string' ? r.pages : '', new Date(r.date).toLocaleDateString()].filter(Boolean).join(' · ')),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  start.replaceChildren(el('div.start-inner', ...[
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', 'Photo Studio'), el('p', t('Crop, resize, compress, convert and retouch photos. Everything happens on your device; nothing is uploaded.')))),
    keeper.section(lost, { t, title: 'Unsaved photos from your last visit', open: openUnsaved, refresh: renderStart, icon: icon('photo', 32), close: icon('close', 12) }),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('photo', 34) }),
      el('div.sd-title', t('Drop photos here')),
      el('div.sd-sub', t('JPG, PNG, WebP, HEIC, AVIF, GIF, TIFF and camera RAW')),
      el('div.row.gap.center',
        el('button.btn.primary.lg', { onclick: openDialog }, t('Open a photo…')),
        el('button.btn.lg.m-only', { onclick: takePhoto }, el('span', { html: icon('camera', 18) }), t('Take photo'))),
      el('div.sd-keys', `${keyLabel('Mod+O')} · ${t('or paste with {key}', { key: keyLabel('Mod+V') })}`)),
    el('div.start-grid.eight',
      card('cutout', 'Remove background', 'Cut out people and products, choose a new background', () => withPhoto(() => runTool('cutout'))),
      card('eraser', 'Remove objects', 'Paint over it and it is gone', () => withPhoto(() => chooseTool('erase'))),
      card('templates', 'Templates & collages', 'Social posts, collages and product pictures', () => runTool('templates')),
      card('passport', 'Passport photo', 'Right size, with a print sheet', () => runTool('passport')),
      card('crop', 'Crop & rotate', 'Straighten, square, 16:9, 4:5', () => withPhoto(() => chooseTool('crop'))),
      card('resize', 'Resize image', 'Pixels, percent or social media sizes', () => withPhoto(() => runTool('resize'))),
      card('compress', 'Compress image', 'See the exact file size before saving', () => withPhoto(() => runTool('compress'))),
      card('convert', 'Convert format', 'HEIC, PNG, WebP to JPG and back, or ICO', () => withPhoto(() => runTool('convert'))),
      card('sliders', 'Adjust & filters', 'Light, colour, tone curve, 13 filters', () => withPhoto(() => { if (isMobile()) toggleInspector(); })),
      card('pixelate', 'Annotate & redact', 'Blur faces, add arrows and text', () => withPhoto(() => chooseTool('pixelate'))),
      card('watermark', 'Watermark', 'Text or logo, in a corner or tiled', () => withPhoto(() => runTool('watermark'))),
      card('shield', 'Strip EXIF & batch', 'Remove GPS, convert many photos to ZIP', () => runTool('batch'))),
    el('p.start-privacy', el('span', { html: icon('shield', 15) }), t('Private by design: your photos never leave this device. Works offline.'), checkNote()),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent files')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
  ].filter(Boolean)));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e) || e.target.closest?.('.dialog')) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = state.active?.template ? t('Drop to add to the design') : state.active ? t('Drop to open in a new tab') : t('Drop to open'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0; document.body.classList.remove('dragging-files');
    if (document.querySelector('.backdrop.show')) return;
    const files = [...e.dataTransfer.files];
    const handles = [];
    for (const item of e.dataTransfer.items || []) {
      try { handles.push(item.getAsFileSystemHandle ? await item.getAsFileSystemHandle() : null); } catch { handles.push(null); }
    }
    if (state.active?.template) {
      // On a design, photos go into the frame under the pointer, then into the empty ones
      const pictures = files.filter(f => /^image\//.test(f.type) || ops.isImageName(f.name));
      const p = viewer.local(e.clientX, e.clientY);
      const over = viewer.root.contains(e.target) && hitTest(state.active, p.u, p.v, 0);
      if (pictures.length) return gallery.insertPhotos(pictures, over?.type === 'image' && over.slot ? over.id : null);
    }
    openFiles(files, handles.length === files.length ? handles : []);
  });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = t_ => t_ && (t_.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t_.tagName));

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase();
  const typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show')) return;

  if (mod && !e.altKey) {
    const handled = {
      o: () => openDialog(),
      s: () => (e.shiftKey ? saveAs() : save()),
      p: () => printDoc(),
      '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1),
      0: () => viewer.fit(), 1: () => viewer.zoomTo(1),
      w: () => isMac && state.active && closeDoc(state.active),
    }[k];
    if (handled && !(typing && ['=', '+', '-', '0', '1'].includes(k))) { e.preventDefault(); handled(); return; }
    if (!typing && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (!typing && k === 'y') { e.preventDefault(); redo(); return; }
    if (!typing && k === 'd') { e.preventDefault(); actions.duplicateObject(); return; }
    if (!typing && k === 'a' && e.shiftKey) { e.preventDefault(); actions.autoEnhance(); return; }
    if (!typing && k === 'c' && e.shiftKey) { e.preventDefault(); copyImage(); return; }
    if (!typing && k === 'c' && state.selection) { e.preventDefault(); copyObject(); return; }
    if (!typing && k === 'x' && state.selection) { e.preventDefault(); copyObject(true); return; }
  }
  if (mod && e.altKey && (k === 'i' || e.code === 'KeyI')) { e.preventDefault(); runTool('resize'); return; }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (!isMac && e.ctrlKey && e.key === 'F4' && state.active) { e.preventDefault(); closeDoc(state.active); return; }
  if (typing || !state.active) { if (e.key === '?' && !typing) showShortcuts(); return; }

  if (e.key === 'Escape') {
    if (state.tool === 'crop') { viewer.cropCancel(); return; }
    if (state.compare) { toggleCompare(false); return; }
    if (state.tool !== 'select') setTool('select'); else select(null);
    return;
  }
  if (e.key === 'Enter' && state.tool === 'erase' && viewer.marks.length) { e.preventDefault(); actions.eraseMarked(); return; }
  if (e.key === 'Enter' && state.tool === 'crop') { e.preventDefault(); viewer.cropApply(); return; }
  if (e.key === 'Enter' && state.selection) {
    const f = state.active.findObject(state.selection.objId);
    if (f?.obj.type === 'text') { e.preventDefault(); viewer.startEditing(f.obj.id); return; }
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && state.selection) { e.preventDefault(); actions.deleteObject(state.selection.objId); return; }
  if (e.key.startsWith('Arrow') && state.selection) {
    e.preventDefault();
    const doc = state.active;
    const f = doc.findObject(state.selection.objId);
    if (!f || f.obj.type === 'watermark') return;
    const nudge = f.obj.slot ? (o, du, dv) => panPicture(o, doc, du, dv) : move;
    // Nudge by output pixels: 1, or 10 with Shift
    const step = (e.shiftKey ? 10 : 1) / doc.scale.x;
    const du = (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0) / doc.oriented.W;
    const dv = (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0) / doc.oriented.H;
    clearTimeout(nudgeTimer);
    if (!nudgeBefore) nudgeBefore = doc.snapshot();
    nudge(f.obj, du, dv);
    doc.live();
    nudgeTimer = setTimeout(() => { doc.commitFrom('Move', nudgeBefore); nudgeBefore = null; }, 400);
    return;
  }
  if (e.key === ' ' && !viewer.spaceDown) { e.preventDefault(); viewer.spaceDown = true; viewer.root.classList.add('space-pan'); return; }
  if (e.key === '?') { showShortcuts(); return; }
  if (mod || e.altKey) return;
  if (e.key === '[') { actions.rotate(-1); return; }
  if (e.key === ']') { actions.rotate(1); return; }
  if (e.key === '\\') { toggleCompare(); return; }
  if (e.shiftKey && k === 'h') { actions.flip(true); return; }
  if (e.shiftKey && k === 'b') { runTool('cutout'); return; }
  if (e.shiftKey && k === 'v') { actions.flip(false); return; }
  if (e.shiftKey) return;
  if (k === 'w') { runTool('watermark'); return; }
  const toolKeys = { v: 'select', h: 'hand', c: 'crop', t: 'text', a: 'arrow', r: 'rect', o: 'ellipse', p: 'pen', b: 'blur', x: 'pixelate', e: 'erase' };
  if (toolKeys[k]) { e.preventDefault(); chooseTool(toolKeys[k]); }
});
let nudgeTimer = 0, nudgeBefore = null;

document.addEventListener('keyup', e => {
  if (e.key === ' ') { viewer.spaceDown = false; viewer.root.classList.remove('space-pan'); }
});

document.addEventListener('paste', async e => {
  if (isTyping(e.target) || document.querySelector('.backdrop.show')) return;
  const files = [...(e.clipboardData?.files || [])].filter(f => /^image\//.test(f.type));
  if (files.length) {
    e.preventDefault();
    if (state.active?.template) { gallery.insertPhotos(files); return; }
    for (const f of files) {
      const doc = await openBytes(new Uint8Array(await f.arrayBuffer()), f.name && f.name !== 'image.png' ? f.name : t('Pasted image.png'), { remember: false });
      if (doc) { doc.dirty = true; renderChrome(); }
    }
    return;
  }
  if (clipboard && state.active) { e.preventDefault(); pasteObject(); }
});

addEventListener('beforeunload', e => {
  if (state.docs.some(d => d.dirty)) { e.preventDefault(); e.returnValue = ''; }
});

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async params => {
    for (const handle of params.files || []) {
      const f = await handle.getFile();
      await openBytes(new Uint8Array(await f.arrayBuffer()), f.name, { handle });
    }
  });
}

if ('serviceWorker' in navigator && location.protocol !== 'file:' && !navigator.webdriver) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ─── Start ────────────────────────────────────────────────────────────────────

buildMenubar();
buildToolbar();
$('#mBackdrop').addEventListener('click', closeSheets);
$('#sidebar').addEventListener('click', e => {
  // On phones, picking a layer or history step from the drawer closes it so the photo is visible
  if (!isMobile()) return;
  if (e.target.closest('.layer, .h-item') && !e.target.closest('button')) setTimeout(closeSheets, 120);
});
buildStatus();
activate(null);

// Expose for debugging and tests
window.photoStudio = { keeper, saveProject, state, app, viewer, sidebar, inspector, openBytes, save, saveAs, actions, tools, gallery, ops, menus, chooseTool, runTool, toggleCompare, undo, redo };

// The window itself never scrolls; focus moves into off-screen helpers must not shift the app.
document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);

// ─── Export button (shared title-bar button; Save as PDF and Print in every app) ───
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {
    png: () => withBusy('Exporting…', async () => {
      const doc = state.active, format = doc.isTransparent || (doc.mime !== 'image/jpeg' && !doc.template) ? 'png' : 'jpeg'; // keep transparency, and photos small
      viewer.finishEditing();
      const out = await ops.exportDoc(doc, { format, quality: 0.95, meta: 'none' });
      return { bytes: out.bytes, mime: out.mime, name: `${ops.stem(doc.name)}.${ops.FORMATS[format].ext}` };
    }),
  },
  enabled: () => !!state.active,
  ownPrintKey: true,
  print: printDoc,
  items: () => [
    { header: 'Export as' },
    { label: 'JPG…', raw: true, icon: 'image', action: () => tools.convertTool({ title: 'Export', defaultFormat: 'jpeg' }) },
    { label: 'PNG…', raw: true, icon: 'image', action: () => tools.convertTool({ title: 'Export', defaultFormat: 'png' }) },
    ...(canWebp() ? [{ label: 'WebP…', raw: true, icon: 'image', action: () => tools.convertTool({ title: 'Export', defaultFormat: 'webp' }) }] : []),
    { label: 'ICO…', raw: true, icon: 'image', action: () => tools.convertTool({ title: 'Export', defaultFormat: 'ico' }) },
    '-',
    { label: 'Compress image…', icon: 'compress', action: () => runTool('compress') },
    { label: 'Batch convert…', icon: 'batch', action: () => runTool('batch') },
  ],
  pages: async () => {
    const doc = state.active;
    const format = doc.isTransparent || (doc.mime !== 'image/jpeg' && !doc.template) ? 'png' : 'jpeg'; // keep transparency
    const out = await ops.exportDoc(doc, { format, quality: 0.92, meta: 'none' });
    return { name: doc.name, images: [{ blob: new Blob([out.bytes], { type: out.mime }), ...printSize(doc) }] };
  },
});

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
{
  // Several photos at once go to the batch tool, which saves them as one ZIP.
  const each = name => async files => {
    if (files.length > 1) return tools.batchTool(files);
    await openFiles(files);
    return runTool(name);
  };
  // ?new=<template id>, used by the templates page
  const wanted = findTemplate(new URLSearchParams(location.search).get('new'));
  if (wanted) gallery.openDesign(sized(wanted, COLLAGE_SIZES[0][0]));
  registerEntry({
    active: () => state.active,
    noFile: ['templates', 'passport'],
    tasks: {
      open: openFiles, compress: each('compress'), resize: each('resize'), convert: each('convert'),
      cutout: async files => { await openFiles(files.slice(0, 1)); return runTool('cutout'); },
      erase: async files => { await openFiles(files.slice(0, 1)); chooseTool('erase'); },
      templates: files => gallery.templatesTool({ files }),
      collage: files => gallery.templatesTool({ group: 'collage', files }),
      passport: files => gallery.passportTool({ files }),
    },
  });
}
