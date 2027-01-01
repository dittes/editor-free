// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts and the
// actions every part of the interface calls.

import { state, emit, on, setTool, select, saveToolOpts, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, confirmDialog, promptDialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac, field, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { PdfDoc, PasswordNeeded, uid } from './doc.js';
import { Viewer, pageText } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector } from './inspector.js';
import { signatureDialog } from './signature.js';
import * as tools from './tools.js';
import * as tools2 from './tools2.js';
import { templateDialog } from './template-dialog.js';
import { TEMPLATES, makeTemplate } from './templates.js';
import * as ops from './ops.js';
import * as drafts from './drafts.js';
import { onLeave, stored, notKept, isFull, RETRY } from '../../shared/safety.js';
import { replaceRange, matchesIn, ownPage } from './rich.js';
import { missingLetters, ensureFaces } from './faces.js';
import { bounds, move, measureText, fitText, describe } from './objects.js';
import * as recent from './recent.js';
import { fflate } from './lib.js';
import { pt } from '../../shared/phone.js';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const viewer = new Viewer($('#viewer'));
const actions = {};
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), viewer, actions });
const inspector = new Inspector($('#inspector'), viewer, actions);

const app = {
  viewer, actions,
  get doc() { return state.active; },
  selectedPageIndexes: () => sidebar.selectedIds().map(id => state.active.pageIndex(id)),
  exportForTool: () => withBusy('Preparing…', () => state.active.exportBytes()),
  replaceWithBytes, saveBytesAs, downloadMany, openBytes,
  pickFiles: pick,
};
tools.initTools(app);
tools2.initTools2(app);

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
  viewer.leaveField();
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
  $('#docTitle').textContent = doc ? `${doc.name}${doc.dirty ? ' •' : ''}` : 'PDF Studio';
  document.title = doc ? `${doc.dirty ? '• ' : ''}${doc.name} – PDF Studio` : (window.__seoTitle ??= document.title);
  renderStatus();
  updateToolbar();
}

function renderTabs() {
  const strip = $('#tabstrip');
  strip.replaceChildren(...state.docs.map(doc => {
    const tab = el(`div.tab${doc === state.active ? '.on' : ''}`, { role: 'tab', title: doc.name },
      el('span.tab-icon', { html: icon('file', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'Open PDF', 'data-key': 'Mod+O', html: icon('plus', 16), onclick: () => openDialog() }));
}

function addDoc(doc) {
  state.docs.push(doc);
  doc.addEventListener('change', e => {
    if (doc === state.active) { renderChrome(); }
    if (e.detail?.reason !== 'form') scheduleRecentThumb(doc);
    scheduleDraft(doc);
  });
  doc.addEventListener('saved', () => { dropDraft(doc); renderChrome(); });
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
  const i = state.docs.indexOf(doc);
  state.docs.splice(i, 1);
  dropDraft(doc);
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  doc.destroy();
  return true;
}

// ─── Drafts: unsaved work survives a crash or a closed tab ───────────────────

const SESSION = uid('s');
const lockName = s => `pdfstudio-${s}`;
navigator.locks?.request(lockName(SESSION), () => new Promise(() => {})); // held as long as this window lives
const draftTimers = new Map();

function scheduleDraft(doc) {
  if (draftTimers.has(doc.id)) return;
  const size = [...doc.sources.values()].reduce((a, s) => a + (s.formDirty ? s.bytes.length : 0), 0);
  draftTimers.set(doc.id, setTimeout(() => writeDraft(doc), Math.max(size > 2e7 ? 30000 : 3000, full + RETRY - Date.now())));
}
let full = 0; // when the storage was found full
/** true when the draft is stored. */
async function writeDraft(doc) {
  clearTimeout(draftTimers.get(doc.id));
  draftTimers.delete(doc.id);
  if (!doc.dirty || !state.docs.includes(doc)) return false;
  try {
    if (!(await drafts.put(doc, SESSION))) { notKept(doc.name, 'locked'); return false; }
    full = 0;
    stored();
  } catch (err) {
    console.warn('draft', err);
    if (isFull(err)) { full = Date.now(); notKept(doc.name); scheduleDraft(doc); }
    return false;
  }
  if (!doc.dirty || !state.docs.includes(doc)) drafts.remove(doc.id);
  return true;
}
onLeave(() => { for (const doc of state.docs) if (draftTimers.has(doc.id)) writeDraft(doc); });
function dropDraft(doc) {
  clearTimeout(draftTimers.get(doc.id));
  draftTimers.delete(doc.id);
  return drafts.remove(doc.id);
}
let rechecked = false;
/** Drafts left over from windows that are gone. */
async function lostDrafts() {
  const all = await drafts.list();
  if (!all.length || !navigator.locks) return all;
  const held = new Set(((await navigator.locks.query()).held || []).map(l => l.name));
  const lost = all.filter(d => !held.has(lockName(d.session)));
  // A window that is just closing still holds its lock for a moment: look once more
  if (lost.length < all.length && !rechecked) { rechecked = true; setTimeout(() => { if (!state.active) renderStart(); }, 1500); }
  return lost;
}
async function recoverDraft(d) {
  const p = progress('Opening…');
  try {
    const doc = new PdfDoc(d.name);
    for (const f of d.files) await doc.addSource(await drafts.fileOf(f.id), f.name, undefined, f.src);
    for (const a of d.assets) doc.assets.set(a.id, { bytes: a.bytes, mime: a.mime, w: a.w, h: a.h, url: URL.createObjectURL(new Blob([a.bytes], { type: a.mime })) });
    doc.pages = d.pages; doc.meta = d.meta; doc.recentId = d.recentId || uid('r'); doc.dirty = true;
    await ensureFaces(doc);
    addDoc(doc);
    if (await writeDraft(doc)) await drafts.remove(d.id);
    return doc;
  } catch (err) {
    console.error(err);
    toast(t('"{name}" could not be opened. The file may be damaged.', { name: d.name }), { kind: 'error', timeout: 6000 });
  } finally { p.done(); }
}

// ─── Opening files ────────────────────────────────────────────────────────────

async function passwordDialog(name, wrong) {
  const input = el('input.input', { type: 'password', autocomplete: 'current-password' });
  const body = el('div.stack', el('p.dlg-text', t('"{name}" is protected. Enter the password to open it.', { name })),
    wrong ? el('p.error-text', t('That password is not correct.')) : null, field('Password', input));
  const ok = await dialog({ title: 'Password required', body, width: 400, buttons: [{ label: 'Cancel', value: null }, { label: 'Open', value: true, primary: true }] });
  return ok ? input.value : null;
}

async function addSourceInteractive(doc, bytes, name) {
  let pw;
  for (;;) {
    try { return await doc.addSource(bytes, name, pw); } catch (err) {
      if (!(err instanceof PasswordNeeded)) throw err;
      pw = await passwordDialog(name, err.wrong);
      if (pw === null) return null;
    }
  }
}

function looksLikePdf(bytes) {
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 1024));
  return head.includes('%PDF');
}

async function openBytes(bytes, name, { handle = null, recentId = null } = {}) {
  const existing = handle && (await findOpenByHandle(handle));
  if (existing) { activate(existing); return existing; }
  if (!looksLikePdf(bytes)) { toast(t('"{name}" is not a PDF file.', { name }), { kind: 'error' }); return null; }
  const p = progress('Opening…');
  try {
    const doc = new PdfDoc(name);
    p.done();
    const src = await addSourceInteractive(doc, bytes, name);
    if (!src) return null;
    doc.pages = doc.pagesFromSource(src);
    doc.fileHandle = handle;
    doc.recentId = recentId || uid('r');
    addDoc(doc);
    recent.remember({ id: doc.recentId, name, size: bytes.length, handle, bytes: handle ? null : bytes }).then(id => {
      doc.recentId = id;
      renderStartIfVisible();
      scheduleRecentThumb(doc, 600);
    });
    return doc;
  } catch (err) {
    console.error(err);
    toast(t('"{name}" could not be opened. The file may be damaged.', { name }), { kind: 'error', timeout: 6000 });
    return null;
  } finally { p.done(); }
}

async function findOpenByHandle(handle) {
  for (const d of state.docs) if (d.fileHandle && await d.fileHandle.isSameEntry?.(handle).catch(() => false)) return d;
  return null;
}

async function openFiles(files, handles = []) {
  const images = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (/^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|bmp|heic)$/i.test(f.name)) { images.push(f); continue; }
    const bytes = new Uint8Array(await f.arrayBuffer());
    await openBytes(bytes, f.name, { handle: handles[i] || null });
  }
  if (images.length) await tools.imagesToPdfTool(images);
}

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }, { description: t('Images'), accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp'] } }] });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles);
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  const files = await pick({ accept: 'application/pdf,.pdf,image/*', multiple: true });
  if (files.length) openFiles(files);
}

function newBlank() {
  const doc = new PdfDoc(t('Untitled.pdf'));
  doc.pages = [PdfDoc.blankPage()];
  doc.recentId = null;
  addDoc(doc);
  doc.dirty = true;
  renderChrome();
}

/** Open a ready-made PDF in a new tab: the given one, or the one picked in the gallery. */
async function newFromTemplate(id = null) {
  const tpl = TEMPLATES.find(x => x.id === id);
  const made = tpl ? { id, name: `${t(tpl.name)}.pdf`, bytes: await makeTemplate(id) } : await templateDialog();
  if (!made) return null;
  const doc = new PdfDoc(made.name);
  doc.pages = doc.pagesFromSource(await doc.addSource(made.bytes, made.name));
  addDoc(doc);
  doc.dirty = true;
  renderChrome();
  if (TEMPLATES.find(x => x.id === made.id).group !== 'paper') toast(t('Click a field to type in it, or print the page and fill it in by hand.'));
  return doc;
}

// ─── Saving ───────────────────────────────────────────────────────────────────

async function withBusy(label, fn) {
  const p = progress(label);
  try { return await fn(f => p.set(f)); } finally { p.done(); }
}

async function buildOutput(doc) {
  viewer.finishEditing();
  return withBusy('Saving…', p => doc.exportBytes({ onProgress: p }));
}

async function save() {
  const doc = state.active;
  if (!doc) return false;
  if (doc.fileHandle?.createWritable) {
    try {
      const bytes = await buildOutput(doc);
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
  try { bytes = await buildOutput(doc); } catch (err) { console.error(err); toast(t('The PDF could not be saved: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); return false; }
  const handle = await saveBytesAs(bytes, doc.name);
  if (handle === false) return false;
  if (handle) { doc.fileHandle = handle; doc.name = handle.name; }
  doc.markSaved();
  return true;
}

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveBytesAs(bytes, name) {
  if (window.showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }] });
      const w = await handle.createWritable();
      await w.write(bytes); await w.close();
      toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' });
      return handle;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    }
  }
  download(new Blob([bytes], { type: 'application/pdf' }), name);
  return null;
}

async function downloadMany(files, zipName) {
  if (files.length === 1) { download(new Blob([files[0].bytes]), files[0].name); return; }
  const { zipSync } = await fflate();
  const entries = Object.fromEntries(files.map(f => [f.name, [f.bytes, { level: 0 }]]));
  download(new Blob([zipSync(entries)], { type: 'application/zip' }), zipName);
  toast(t('{n} files saved as {name}', { n: files.length, name: zipName }), { kind: 'success' });
}

/** Replace the document's content with new bytes (after a whole-document tool), as one undoable step. */
async function replaceWithBytes(bytes, label) {
  const doc = state.active;
  const src = await doc.addSource(bytes, doc.name);
  doc.change(label, () => { doc.pages = doc.pagesFromSource(src); });
  select(null);
}

async function printDoc() {
  const doc = state.active;
  if (!doc) return;
  const bytes = await buildOutput(doc);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const frame = el('iframe', { style: { position: 'fixed', right: '0', bottom: '0', width: '1px', height: '1px', border: '0', opacity: '0' }, src: url });
  document.body.append(frame);
  frame.addEventListener('load', () => {
    setTimeout(() => {
      try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch { window.open(url, '_blank'); }
    }, 300);
    setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 120000);
  });
}

// ─── Page actions ─────────────────────────────────────────────────────────────

Object.assign(actions, {
  rotate(ids, delta) {
    const doc = state.active;
    doc.change(delta > 0 ? 'Rotate right' : 'Rotate left', () => {
      for (const id of ids) { const p = doc.pageById(id); if (p) p.rot = ((p.rot || 0) + delta + 360) % 360; }
    });
    if (viewer.mode === 'fit-page') viewer.applyFit();
  },

  deletePages(ids) {
    const doc = state.active;
    if (!ids.length) return;
    if (ids.length >= doc.pages.length) { toast(t('A document needs at least one page.'), { kind: 'warn' }); return; }
    const first = Math.min(...ids.map(id => doc.pageIndex(id)));
    doc.change(ids.length === 1 ? 'Delete page' : 'Delete pages', () => { doc.pages = doc.pages.filter(p => !ids.includes(p.id)); });
    sidebar.setSelection([]);
    viewer.scrollToIndex(Math.min(first, doc.pages.length - 1));
    toast(ids.length === 1 ? t('Page deleted') : t('{n} pages deleted', { n: ids.length }), { action: { label: t('Undo'), run: () => undo() } });
  },

  duplicatePages(ids) {
    const doc = state.active;
    const last = Math.max(...ids.map(id => doc.pageIndex(id)));
    const copies = ids.map(id => {
      const p = structuredClone(doc.pageById(id));
      p.id = uid('p');
      p.objects.forEach(o => { o.id = uid(); });
      return p;
    });
    doc.change('Duplicate pages', () => doc.pages.splice(last + 1, 0, ...copies));
    sidebar.setSelection(copies.map(p => p.id));
  },

  movePages(ids, to) {
    const doc = state.active;
    const moving = doc.pages.filter(p => ids.includes(p.id));
    const before = doc.pages.slice(0, to).filter(p => !ids.includes(p.id)).length;
    const rest = doc.pages.filter(p => !ids.includes(p.id));
    const next = [...rest.slice(0, before), ...moving, ...rest.slice(before)];
    if (next.every((p, i) => p === doc.pages[i])) return;
    doc.change(ids.length === 1 ? 'Move page' : 'Move pages', () => { doc.pages = next; });
  },

  insertBlank(at) {
    const doc = state.active;
    const ref = doc.pages[Math.max(0, at - 1)] || doc.pages[0];
    const page = PdfDoc.blankPage(ref ? doc.displaySize(ref).w : undefined, ref ? doc.displaySize(ref).h : undefined);
    doc.change('Insert blank page', () => doc.pages.splice(at, 0, page));
    sidebar.setSelection([page.id]);
    viewer.scrollToIndex(at);
  },

  async insertFromFile(at) {
    const files = await pick({ accept: 'application/pdf,.pdf,image/*', multiple: true });
    if (files.length) actions.insertFiles(files, at);
  },

  async insertFiles(files, at) {
    const doc = state.active;
    if (!doc) return openFiles(files);
    const added = [];
    const images = files.filter(f => /^image\//.test(f.type));
    for (const f of files) {
      if (images.includes(f)) continue;
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (!looksLikePdf(bytes)) { toast(t('"{name}" is not a PDF file.', { name: f.name }), { kind: 'warn' }); continue; }
      try {
        const src = await addSourceInteractive(doc, bytes, f.name);
        if (src) added.push(...doc.pagesFromSource(src));
      } catch { toast(t('"{name}" could not be opened. The file may be damaged.', { name: f.name }), { kind: 'error' }); }
    }
    if (images.length) {
      const list = [];
      for (const f of images) { try { list.push(await ops.normalizeImage(f)); } catch { /* skip */ } }
      if (list.length) {
        const bytes = await ops.imagesToPdf(list, { size: 'a4', margin: 28 });
        const src = await doc.addSource(bytes, 'images');
        added.push(...doc.pagesFromSource(src));
      }
    }
    if (!added.length) return;
    doc.change(added.length === 1 ? 'Insert page' : 'Insert pages', () => doc.pages.splice(at, 0, ...added));
    sidebar.setSelection(added.map(p => p.id));
    viewer.scrollToIndex(at);
    toast(t('{n} pages inserted', { n: added.length }), { kind: 'success' });
  },

  async extractPages(ids) {
    const doc = state.active;
    const idx = ids.map(id => doc.pageIndex(id)).sort((a, b) => a - b);
    const bytes = await withBusy('Extracting…', () => doc.exportBytes({ only: idx }));
    const label = idx.length === 1 ? `${idx[0] + 1}` : `${idx[0] + 1}-${idx[idx.length - 1] + 1}`;
    const nd = await openBytes(bytes, `${tools.stem(doc.name)} (${t('pages')} ${label}).pdf`);
    if (nd) { nd.dirty = true; renderChrome(); }
  },

  async exportPages(ids) {
    const doc = state.active;
    const idx = ids.map(id => doc.pageIndex(id)).sort((a, b) => a - b);
    const bytes = await withBusy('Extracting…', () => doc.exportBytes({ only: idx }));
    await saveBytesAs(bytes, `${tools.stem(doc.name)}-${idx.map(i => i + 1).join('_').slice(0, 40)}.pdf`);
  },

  // Objects
  reversePages() {
    const doc = state.active;
    if (!doc || doc.pages.length < 2) return;
    doc.change('Reverse order', () => doc.pages.reverse());
  },

  deleteObject(id) {
    const doc = state.active;
    const found = doc.findObject(id);
    if (!found) return;
    const { obj, page } = found;
    // Objects that stand in for the page's own content: deleting them removes that content
    if (obj.source === 'text') {
      doc.change('Delete text', () => { obj.text = ''; if (obj.runs) obj.runs = []; delete obj.fill; });
    } else if (obj.source && typeof obj.source === 'object') {
      doc.change('Delete image', () => {
        page.objects.splice(page.objects.indexOf(obj), 1, { id: obj.id, type: 'erase', source: obj.source, cover: obj.cover, x: obj.cover.x, y: obj.cover.y, w: obj.cover.w, h: obj.cover.h });
      });
    } else {
      doc.change(`Delete ${describe(obj).toLowerCase()}`, () => page.objects.splice(page.objects.indexOf(obj), 1));
    }
    select(null);
  },

  duplicateObject() {
    const doc = state.active;
    const found = state.selection && doc.findObject(state.selection.objId);
    if (!found) return;
    const copy = structuredClone(found.obj);
    copy.id = uid();
    move(copy, 12 / found.page.w, 12 / found.page.h);
    if (copy.cover) delete copy.cover;
    delete copy.source;
    doc.change('Duplicate', () => found.page.objects.push(copy));
    select(found.page.id, copy.id);
  },

  arrange(where) {
    const doc = state.active;
    const found = state.selection && doc.findObject(state.selection.objId);
    if (!found) return;
    const list = found.page.objects;
    doc.change(where === 'front' ? 'Bring to front' : 'Send to back', () => {
      list.splice(list.indexOf(found.obj), 1);
      if (where === 'front') list.push(found.obj); else list.unshift(found.obj);
    });
  },

  markSearchResults(results, type) {
    const doc = state.active;
    const opts = state.opts.highlight;
    doc.change(type === 'redact' ? 'Mark for redaction' : 'Highlight all', () => {
      for (const r of results) {
        if (type === 'redact') r.rects.forEach(x => r.page.objects.push({ id: uid(), type: 'redact', x: x.x - 0.001, y: x.y, w: x.w + 0.002, h: x.h }));
        else r.page.objects.push({ id: uid(), type: 'highlight', rects: r.rects.map(x => ({ ...x })), color: opts.color, opacity: opts.opacity });
      }
    });
    toast(type === 'redact'
      ? t('{n} matches marked. They are removed for good when you save.', { n: results.length })
      : t('{n} matches highlighted.', { n: results.length }), { kind: 'success', timeout: 5000 });
  },

  /** Replace search hits; the text stays in its font and place. */
  async replaceResults(results, str) {
    const doc = state.active, before = doc.snapshot();
    let n = 0, skipped = 0;
    const p = results.length > 20 ? progress('Replacing…') : null;
    const byPage = new Map();
    for (const r of results) (byPage.get(r.page) || byPage.set(r.page, []).get(r.page)).push(r);
    for (const [page, list] of byPage) {
      const targets = new Map();   // text object -> positions to replace
      const blocks = list.some(r => !r.obj) ? (await pageText(doc, page)) : null;
      for (const r of list) {
        let o = r.obj;
        if (!o) {
          const [x, y] = [r.rects[0].x + r.rects[0].w / 2, r.rects[0].y + r.rects[0].h / 2];
          const block = blocks.blocks.find(b => x >= b.frac.x && x <= b.frac.x + b.frac.w && y >= b.frac.y - 0.002 && y <= b.frac.y + b.frac.h + 0.002);
          if (!block) { skipped++; continue; }
          o = block.asObject ||= await viewer.textFromBlock(await viewer.painted(page), block, blocks);
          if (!o || (await missingLetters(o)).length) { skipped++; continue; }
          (targets.get(o) || targets.set(o, { fresh: block, hits: [] }).get(o)).hits.push(r);
        } else (targets.get(o) || targets.set(o, { hits: [] }).get(o)).hits.push(r);
      }
      for (const [o, { fresh, hits }] of targets) {
        const all = matchesIn(o.text, sidebar.searchRegExp());
        // The hits of one paragraph come in reading order: count which ones are meant
        const lineHits = fresh ? sidebar.search.results.filter(r => r.page === page && !r.obj && inside(r, fresh)) : hits;
        const picked = hits.map(r => (r.obj ? r.at : all[lineHits.indexOf(r)])).filter(Boolean).sort((a, b) => b[0] - a[0]);
        for (const [from, to] of picked) {
          if (o.runs) replaceRange(o, from, to, str); else o.text = o.text.slice(0, from) + str + o.text.slice(to);
          n++;
        }
        skipped += hits.length - picked.length;
        if (fresh) { delete fresh.asObject; if (picked.length) page.objects.push(o); }
        fitText(o, page);
      }
    }
    p?.done();
    if (n) doc.commitFrom('Replace', before);
    toast(skipped ? t('{n} replaced, {m} could not be replaced.', { n, m: skipped }) : t('{n} replaced.', { n }), { kind: n ? 'success' : 'warn' });
    return n;
  },

  tool: name => chooseTool(name),
  sign: () => startSignature(),
  fillForm,
  organize: () => toggleOrganize(),
  run: name => runTool(name),
});

// ─── Clipboard ────────────────────────────────────────────────────────────────

const inside = (r, b) => { const x = r.rects[0].x + r.rects[0].w / 2, y = r.rects[0].y + r.rects[0].h / 2; return x >= b.frac.x && x <= b.frac.x + b.frac.w && y >= b.frac.y - 0.002 && y <= b.frac.y + b.frac.h + 0.002; };

let clipboard = null;

function copyObject(cut = false) {
  const doc = state.active;
  const found = state.selection && doc?.findObject(state.selection.objId);
  if (!found) return false;
  const obj = structuredClone(found.obj);
  delete obj.cover;
  delete obj.source;
  clipboard = { obj, page: { w: found.page.w, h: found.page.h }, asset: obj.asset ? doc.assets.get(obj.asset) : null };
  if (cut) actions.deleteObject(found.obj.id);
  return true;
}

function pasteObject() {
  const doc = state.active;
  if (!doc || !clipboard) return false;
  const page = doc.pages[viewer.current];
  const o = structuredClone(clipboard.obj);
  o.id = uid();
  ownPage(o, page);
  if (clipboard.asset) o.asset = doc.addAsset(clipboard.asset.bytes, clipboard.asset.mime, clipboard.asset.w, clipboard.asset.h);
  // Keep the size in points when pasting onto a page of another size
  const sx = clipboard.page.w / page.w, sy = clipboard.page.h / page.h;
  if ('w' in o && o.type !== 'note') { o.w *= sx; o.h *= sy; }
  const b = bounds(o, page);
  const sameSpot = doc.pages[viewer.current].objects.some(x => Math.abs(bounds(x, page).x - b.x) < 0.001);
  move(o, sameSpot ? 12 / page.w : 0, sameSpot ? 12 / page.h : 0);
  doc.change('Paste', () => page.objects.push(o));
  select(page.id, o.id);
  clipboard.obj = structuredClone(o);
  return true;
}

async function placeImageFile(file, at) {
  const doc = state.active;
  if (!doc) return;
  let img;
  try { img = await ops.normalizeImage(file); } catch { toast(t('That image could not be read.'), { kind: 'error' }); return; }
  const bmp = await createImageBitmap(new Blob([img.bytes], { type: img.mime }));
  const assetId = doc.addAsset(img.bytes, img.mime, bmp.width, bmp.height);
  let wPt = bmp.width * 0.75, hPt = bmp.height * 0.75;
  bmp.close();
  const pageRef = at?.page || doc.pages[viewer.current];
  const maxW = pageRef.w * 0.6, maxH = pageRef.h * 0.6;
  const k = Math.min(1, maxW / wPt, maxH / hPt);
  wPt *= k; hPt *= k;
  if (at) {
    const page = at.page;
    const o = { id: uid(), type: 'image', asset: assetId, x: at.u - wPt / page.w / 2, y: at.v - hPt / page.h / 2, w: wPt / page.w, h: hPt / page.h };
    doc.change('Add image', () => page.objects.push(o));
    select(page.id, o.id);
    return;
  }
  state.pending = { w: wPt, h: hPt, obj: { type: 'image', asset: assetId } };
  setTool('place');
  toast(t('Click on a page to place the image, or drag to set its size.'));
}

// ─── Tools ────────────────────────────────────────────────────────────────────

function chooseTool(name) {
  if (!state.active) return;
  if (['rect', 'ellipse', 'line', 'arrow'].includes(name)) { setTool('shape', { shape: name }); return; }
  if (name === 'image') return pickImage();
  if (name === 'signature') return startSignature();
  if (name === 'stamp') return startStamp(STAMPS[0]);
  setTool(name);
  const page = state.active.pages[viewer.current];
  if (name === 'editText' && page) viewer.isScan(page).then(yes => { if (yes && state.tool === 'editText') viewer.hintScan(); });
}
on('runtool', name => runTool(name));
on('typing', doc => scheduleDraft(doc));

async function pickImage() {
  const [f] = await pick({ accept: 'image/*' });
  if (f) placeImageFile(f);
}

async function startSignature() {
  if (!state.active) return;
  const sig = await signatureDialog();
  if (!sig) return;
  const doc = state.active;
  const assetId = doc.addAsset(sig.bytes, 'image/png', sig.w, sig.h);
  const wPt = 150, hPt = wPt * sig.h / sig.w;
  state.pending = { w: wPt, h: Math.min(hPt, 90), obj: { type: 'image', asset: assetId, signature: true } };
  if (hPt > 90) state.pending.w = 90 * sig.w / sig.h;
  setTool('place');
  toast(t('Click where the signature should go.'));
}

const STAMPS = [
  { text: 'APPROVED', color: '#2b8a3e' },
  { text: 'REVIEWED', color: '#1c7ed6' },
  { text: 'DRAFT', color: '#5f3dc4' },
  { text: 'CONFIDENTIAL', color: '#c92a2a' },
  { text: 'REJECTED', color: '#c92a2a' },
  { text: 'FINAL', color: '#2b8a3e' },
  { text: 'PAID', color: '#2b8a3e' },
  { text: 'RECEIVED', color: '#1c7ed6', dated: true },
  { text: 'COPY', color: '#495057' },
];

function startStamp(s) {
  if (!state.active) return;
  const text = t(s.text);
  const sub = s.dated ? new Date().toLocaleDateString() : (s.sub || '');
  const wPt = Math.max(110, text.length * 13 + 30), hPt = sub ? 46 : 36;
  state.pending = { w: wPt, h: hPt, obj: { type: 'stamp', text, sub, color: s.color } };
  setTool('place');
}

async function customStamp() {
  const text = await promptDialog('Custom stamp', 'Stamp text', '', { placeholder: t('e.g. CHECKED') });
  if (text?.trim()) startStamp({ text: text.trim().toUpperCase(), color: '#c92a2a', dated: false });
}

function stampMenuItems() {
  return [
    ...STAMPS.map(s => ({ label: t(s.text) + (s.dated ? ` · ${new Date().toLocaleDateString()}` : ''), raw: true, icon: 'stamp', action: () => startStamp(s) })),
    '-',
    { label: 'Custom stamp…', action: customStamp },
  ];
}

function fillForm() {
  const doc = state.active;
  if (!doc) return;
  setTool('select');
  const has = document.querySelector('.annotationLayer input, .annotationLayer textarea, .annotationLayer select') || doc.hasForm;
  if (has) {
    document.body.classList.add('forms-highlight');
    setTimeout(() => document.body.classList.remove('forms-highlight'), 4000);
    toast(t('Click into the highlighted fields to fill them in.'));
  } else {
    toast(t('This PDF has no fillable fields. Use Add text to type anywhere on the page.'), { timeout: 6000 });
    setTool('text');
  }
}

function toggleOrganize(force) {
  const on_ = force ?? !document.body.classList.contains('organize');
  document.body.classList.toggle('organize', on_);
  if (on_) sidebar.show('pages');
  sidebar.refresh();
  updateToolbar();
}

async function runTool(name) {
  if (!state.active && !['imagesToPdf', 'scan', 'templates'].includes(name)) return;
  viewer.finishEditing();
  const map = {
    compress: tools.compressTool, watermark: tools.watermarkTool, pageNumbers: tools.pageNumbersTool,
    headerFooter: tools.headerFooterTool, properties: tools.propertiesTool, protect: tools.protectTool,
    flatten: tools.flattenTool, ocr: tools.ocrTool, crop: tools.cropTool, split: tools.splitTool,
    exportImages: tools.exportImagesTool, exportText: tools.exportTextTool, exportWord: tools.exportWordTool,
    exportExcel: tools.exportExcelTool, removeBlank: tools.removeBlankTool, imagesToPdf: () => tools.imagesToPdfTool(),
    exportPpt: tools2.exportPptTool, extractImages: tools2.extractImagesTool, repair: tools2.repairTool,
    optimizeWeb: tools2.optimizeWebTool, removePassword: tools2.removePasswordTool, grayscale: tools2.grayscaleTool,
    nUp: tools2.nUpTool, resize: tools2.resizeTool, compare: tools2.compareTool, scan: tools2.scanTool, templates: () => newFromTemplate(),
  };
  try { await map[name]?.(); } catch (err) {
    console.error(err);
    toast(t('Something went wrong: {msg}', { msg: err.message || String(err) }), { kind: 'error', timeout: 8000 });
  }
}

async function mergeFiles() {
  const files = await pick({ accept: 'application/pdf,.pdf,image/*', multiple: true });
  if (!files.length) return;
  if (!state.active) { await openFiles(files.slice(0, 1)); files.shift(); }
  if (files.length) actions.insertFiles(files, state.active.pages.length);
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

function pageIds() { return state.active ? sidebar.selectedIds() : []; }

function menus() {
  const sel = () => state.selection;
  return [
    ['File', [
      { label: 'New blank document', icon: 'filePlus', key: 'Mod+Alt+N', action: newBlank },
      { label: 'New from template…', icon: 'template', action: () => runTool('templates') },
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      { label: 'Create PDF from images…', icon: 'images', action: () => runTool('imagesToPdf') },
      { label: 'Scan with camera…', icon: 'camera', action: () => runTool('scan') },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as…', key: 'Mod+Shift+S', action: saveAs, disabled: noDoc },
      { label: 'Save protected copy…', icon: 'lock', action: () => runTool('protect'), disabled: noDoc },
      { label: 'Export', icon: 'download', disabled: noDoc, submenu: exportItems() },
      '-',
      ...pdfPrintItems(),
      '-',
      { label: 'Document properties…', icon: 'info', key: 'Mod+Alt+I', action: () => runTool('properties'), disabled: noDoc },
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
      { label: 'Find…', icon: 'search', key: 'Mod+F', action: () => sidebar.focusSearch(), disabled: noDoc },
      '-',
      { label: 'Your name for notes…', action: async () => { const v = await promptDialog('Your name', 'Shown as the author of notes', state.author); if (v !== null) { state.author = v; localStorage.setItem('pdfstudio.author', v); } } },
      { label: 'Language', submenu: [
        ...LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })),
      ] },
    ]],
    ['View', [
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Actual size', key: 'Mod+0', action: () => viewer.zoomTo(1), disabled: noDoc },
      { label: 'Fit width', icon: 'fitWidth', key: 'Mod+1', action: () => viewer.fit('fit-width'), disabled: noDoc, checked: () => viewer.mode === 'fit-width' },
      { label: 'Fit page', icon: 'fitPage', key: 'Mod+2', action: () => viewer.fit('fit-page'), disabled: noDoc, checked: () => viewer.mode === 'fit-page' },
      '-',
      { label: 'Page organiser', icon: 'pages', key: 'Mod+Alt+O', action: () => toggleOrganize(), checked: () => document.body.classList.contains('organize'), disabled: noDoc },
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
    ['Insert', [
      { label: 'Text', icon: 'text', key: 'T', action: () => chooseTool('text'), disabled: noDoc },
      { label: 'Image…', icon: 'image', key: 'I', action: pickImage, disabled: noDoc },
      { label: 'Signature…', icon: 'signature', key: 'S', action: startSignature, disabled: noDoc },
      { label: 'Stamp', icon: 'stamp', submenu: stampMenuItems(), disabled: noDoc },
      { label: 'Note', icon: 'note', key: 'N', action: () => chooseTool('note'), disabled: noDoc },
      { label: 'Shape', icon: 'shapes', disabled: noDoc, submenu: [
        { label: 'Rectangle', icon: 'rect', key: 'R', action: () => chooseTool('rect') },
        { label: 'Ellipse', icon: 'ellipse', key: 'O', action: () => chooseTool('ellipse') },
        { label: 'Line', icon: 'line', key: 'L', action: () => chooseTool('line') },
        { label: 'Arrow', icon: 'arrow', key: 'A', action: () => chooseTool('arrow') },
      ] },
      { label: 'Link', icon: 'link', key: 'K', action: () => chooseTool('link'), disabled: noDoc },
      { label: 'Form field', icon: 'field', disabled: noDoc, submenu: [
        { label: 'Text field', icon: 'field', action: () => chooseTool('textField') },
        { label: 'Checkbox', icon: 'checkbox', action: () => chooseTool('checkField') },
        { label: 'Option button', icon: 'radio', action: () => chooseTool('radioField') },
        { label: 'Drop-down list', icon: 'listField', action: () => chooseTool('listField') },
        { label: 'Signature field', icon: 'sigField', action: () => chooseTool('sigField') },
      ] },
      '-',
      { label: 'Blank page', icon: 'blankPage', action: () => actions.insertBlank(sidebar.insertIndex()), disabled: noDoc },
      { label: 'Pages from file…', icon: 'insertPage', action: () => actions.insertFromFile(sidebar.insertIndex()), disabled: noDoc },
    ]],
    ['Pages', pageMenuItems(pageIds)],
    ['Tools', [
      { label: 'Fill form', icon: 'form', action: fillForm, disabled: noDoc },
      { label: 'Edit text & images', icon: 'editText', key: 'E', action: () => chooseTool('editText'), disabled: noDoc },
      '-',
      { label: 'Compress…', icon: 'compress', action: () => runTool('compress'), disabled: noDoc },
      { label: 'Merge files…', icon: 'merge', action: mergeFiles },
      { label: 'Split…', icon: 'split', action: () => runTool('split'), disabled: noDoc },
      '-',
      { label: 'Watermark…', icon: 'watermark', action: () => runTool('watermark'), disabled: noDoc },
      { label: 'Page numbers…', icon: 'hash', action: () => runTool('pageNumbers'), disabled: noDoc },
      { label: 'Header & footer…', icon: 'header', action: () => runTool('headerFooter'), disabled: noDoc },
      '-',
      { label: 'Recognise text (OCR)…', icon: 'ocr', action: () => runTool('ocr'), disabled: noDoc },
      { label: 'Redact', icon: 'redact', key: 'X', action: () => chooseTool('redact'), disabled: noDoc },
      { label: 'Flatten…', icon: 'flatten', action: () => runTool('flatten'), disabled: noDoc },
      { label: 'Protect with password…', icon: 'lock', action: () => runTool('protect'), disabled: noDoc },
      { label: 'Remove password…', icon: 'unlock', action: () => runTool('removePassword'), disabled: noDoc },
      { label: 'Remove metadata…', icon: 'shield', action: () => runTool('properties'), disabled: noDoc },
      '-',
      { label: 'Compare documents…', icon: 'compare', action: () => runTool('compare'), disabled: noDoc },
      { label: 'Convert to greyscale…', icon: 'gray', action: () => runTool('grayscale'), disabled: noDoc },
      { label: 'Repair PDF', icon: 'wrench', action: () => runTool('repair'), disabled: noDoc },
      { label: 'Scan with camera…', icon: 'camera', action: () => runTool('scan') },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About PDF Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}

function pageMenuItems(getIds) {
  const many = () => getIds().length > 1;
  return [
    { label: 'Rotate left', icon: 'rotateLeft', key: 'Mod+Shift+L', action: () => actions.rotate(getIds(), -90), disabled: noDoc },
    { label: 'Rotate right', icon: 'rotateRight', key: 'Mod+Shift+R', action: () => actions.rotate(getIds(), 90), disabled: noDoc },
    '-',
    { label: 'Insert blank page', icon: 'blankPage', action: () => actions.insertBlank(sidebar.insertIndex()), disabled: noDoc },
    { label: 'Insert pages from file…', icon: 'insertPage', action: () => actions.insertFromFile(sidebar.insertIndex()), disabled: noDoc },
    { label: 'Duplicate', icon: 'duplicate', action: () => actions.duplicatePages(getIds()), disabled: noDoc },
    '-',
    { label: () => (many() ? 'Extract pages to new tab' : 'Extract page to new tab'), icon: 'extract', action: () => actions.extractPages(getIds()), disabled: noDoc },
    { label: 'Save selected pages as…', icon: 'download', action: () => actions.exportPages(getIds()), disabled: noDoc },
    { label: 'Split document…', icon: 'split', action: () => runTool('split'), disabled: noDoc },
    { label: 'Crop…', icon: 'crop', action: () => runTool('crop'), disabled: noDoc },
    { label: 'Remove blank pages…', icon: 'wand', action: () => runTool('removeBlank'), disabled: noDoc },
    { label: 'Reverse order', icon: 'reverse', action: () => actions.reversePages(), disabled: noDoc },
    { label: 'Change page size…', icon: 'resize', action: () => runTool('resize'), disabled: noDoc },
    { label: 'Pages per sheet…', icon: 'grid', action: () => runTool('nUp'), disabled: noDoc },
    '-',
    { label: () => (many() ? 'Delete pages' : 'Delete page'), icon: 'trash', key: 'Mod+Delete', action: () => actions.deletePages(getIds()), disabled: noDoc },
  ].map(i => (typeof i === 'object' && typeof i.label === 'function' ? { ...i, label: i.label() } : i));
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
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true, phone: false },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save, phone: false },
  { id: 'print', icon: 'print', tip: 'Print', key: 'Mod+P', run: printDoc },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { tool: 'select', icon: 'select', tip: 'Select', key: 'V' },
  { tool: 'hand', icon: 'hand', tip: 'Hand', key: 'H', phone: false },
  '|',
  { tool: 'editText', icon: 'editText', tip: 'Edit text & images', key: 'E', label: 'Edit' },
  { tool: 'text', icon: 'text', tip: 'Add text', key: 'T', label: 'Text' },
  '|',
  { tool: 'highlight', icon: 'highlight', tip: 'Highlight', key: 'U', swatch: 'highlight' },
  { tool: 'underline', icon: 'underline', tip: 'Underline', phone: false },
  { tool: 'strike', icon: 'strike', tip: 'Strikethrough', phone: false },
  { tool: 'pen', icon: 'pen', tip: 'Draw', key: 'P', swatch: 'pen', phone: false },
  { tool: 'shape', icon: 'shapes', tip: 'Shapes', key: 'R', phone: false, menu: () => [
    { label: 'Rectangle', icon: 'rect', key: 'R', action: () => chooseTool('rect'), checked: () => state.sub.shape === 'rect' },
    { label: 'Ellipse', icon: 'ellipse', key: 'O', action: () => chooseTool('ellipse'), checked: () => state.sub.shape === 'ellipse' },
    { label: 'Line', icon: 'line', key: 'L', action: () => chooseTool('line'), checked: () => state.sub.shape === 'line' },
    { label: 'Arrow', icon: 'arrow', key: 'A', action: () => chooseTool('arrow'), checked: () => state.sub.shape === 'arrow' },
  ] },
  { tool: 'note', icon: 'note', tip: 'Note', key: 'N', phone: false },
  '|',
  { id: 'image', icon: 'image', tip: 'Image', key: 'I', run: pickImage, phone: false },
  { id: 'signature', icon: 'signature', tip: 'Sign', key: 'S', run: startSignature, label: 'Sign' },
  { id: 'stamp', icon: 'stamp', tip: 'Stamp', menu: stampMenuItems, phone: false },
  '|',
  { tool: 'whiteout', icon: 'whiteout', tip: 'Whiteout', key: 'W', phone: false },
  { tool: 'redact', icon: 'redact', tip: 'Redact', key: 'X', phone: false },
  { id: 'more', icon: 'plus', tip: pt('More tools'), menu: moreItems, mobile: true },
  '~',
  { id: 'compress', icon: 'compress', tip: 'Compress PDF', run: () => runTool('compress'), label: 'Compress', phone: false },
  { id: 'organize', icon: 'pages', tip: 'Page organiser', key: 'Mod+Alt+O', run: () => toggleOrganize(), label: 'Pages', phone: false },
  { id: 'tools', icon: 'wand', tip: 'All tools', menu: () => menus().find(m => m[0] === 'Tools')[1], label: 'Tools', phone: false },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: toggleInspector },
];

/** Phones: what does not fit on the bar. */
function moreItems() {
  const tool = (id, label, pic) => ({ label, icon: pic, action: () => chooseTool(id), checked: () => viewer.activeTool() === id });
  return [
    tool('pen', 'Draw', 'pen'), tool('underline', 'Underline', 'underline'), tool('strike', 'Strikethrough', 'strike'), tool('note', 'Note', 'note'),
    { label: 'Shape', icon: 'shapes', submenu: [tool('rect', 'Rectangle', 'rect'), tool('ellipse', 'Ellipse', 'ellipse'), tool('line', 'Line', 'line'), tool('arrow', 'Arrow', 'arrow')] },
    '-',
    { label: 'Image…', icon: 'image', action: pickImage },
    { label: 'Stamp', icon: 'stamp', submenu: stampMenuItems() },
    '-',
    tool('whiteout', 'Whiteout', 'whiteout'), tool('redact', 'Redact', 'redact'), tool('hand', 'Hand', 'hand'),
    '-',
    { label: 'Fill form', icon: 'form', action: fillForm },
    { label: 'Page organiser', icon: 'pages', action: () => toggleOrganize() },
  ];
}

function buildToolbar() {
  const bar = $('#toolbar');
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only')); continue; }
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, dataset: { id: item.id || '', tool: item.tool || '' } });
    b.innerHTML = icon(item.tool === 'shape' ? state.sub.shape : item.icon, 20);
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.phone === false) b.classList.add('p-hide');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    if (item.swatch) b.append(el('span.tb-swatch'));
    if (item.menu) {
      b.classList.add('has-menu');
      b.append(el('span.tb-caret', { html: icon('chevronDown', 10) }));
      b.dataset.menuTrigger = '';
    }
    b.addEventListener('click', e => {
      if (!state.active && !item.always) return;
      if (item.menu && (!item.tool || e.target.closest('.tb-caret') || item.id)) {
        if (item.tool && !e.target.closest('.tb-caret')) { chooseTool(state.sub.shape); return; }
        const r = b.getBoundingClientRect();
        showMenu(item.menu(), r.left, r.bottom + 4);
        return;
      }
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
    b.disabled = !doc && id !== 'open';
    if (tool) {
      const active = state.tool === tool || (tool === 'select' && state.tool === 'place' && false);
      b.classList.toggle('on', active);
      b.setAttribute('aria-pressed', String(active));
      if (tool === 'shape') { const svg = b.querySelector('svg'); if (svg) svg.outerHTML = icon(state.sub.shape, 20); }
    }
    if (id === 'undo') b.disabled = !doc?.canUndo;
    if (id === 'redo') b.disabled = !doc?.canRedo;
    if (id === 'organize') b.classList.toggle('on', document.body.classList.contains('organize'));
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
    const sw = b.querySelector('.tb-swatch');
    if (sw) sw.style.background = tool === 'highlight' ? state.opts.highlight.color : state.opts.pen.stroke;
  }
}

on('tool', () => { updateToolbar(); if (state.tool !== 'select' && document.body.classList.contains('organize')) toggleOrganize(false); });
on('toolopts', updateToolbar);
on('layout', () => { if (viewer.mode !== 'custom') requestAnimationFrame(() => viewer.applyFit()); });

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const bar = $('#statusbar');
  const pageInput = el('input.page-input', { id: 'pageInput', type: 'text', inputmode: 'numeric', 'aria-label': t('Page') });
  pageInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { const n = parseInt(pageInput.value, 10); if (n >= 1 && n <= state.active.pages.length) viewer.scrollToIndex(n - 1); pageInput.blur(); }
    if (e.key === 'Escape') pageInput.blur();
  });
  pageInput.addEventListener('focus', () => pageInput.select());
  pageInput.addEventListener('blur', renderStatus);
  const zoomSel = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' });
  zoomSel.addEventListener('click', () => {
    const r = zoomSel.getBoundingClientRect();
    showMenu([
      { label: 'Fit width', icon: 'fitWidth', action: () => viewer.fit('fit-width'), checked: viewer.mode === 'fit-width' },
      { label: 'Fit page', icon: 'fitPage', action: () => viewer.fit('fit-page'), checked: viewer.mode === 'fit-page' },
      '-',
      ...[0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map(z => ({ label: `${Math.round(z * 100)} %`, raw: true, action: () => viewer.zoomTo(z), checked: viewer.mode === 'custom' && Math.abs(viewer.zoom - z) < 0.01 })),
    ], r.left, r.top - 8 - 330);
  });
  bar.replaceChildren(
    el('div.sb-group',
      el('button.icon-btn.sm', { 'data-tip': 'Previous page', 'data-key': 'PageUp', html: icon('chevronLeft', 16), onclick: () => viewer.scrollToIndex(Math.max(0, viewer.current - 1)) }),
      pageInput, el('span.sb-total', { id: 'pageTotal' }),
      el('button.icon-btn.sm', { 'data-tip': 'Next page', 'data-key': 'PageDown', html: icon('chevronRight', 16), onclick: () => viewer.scrollToIndex(Math.min(state.active.pages.length - 1, viewer.current + 1)) })),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group',
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', html: icon('zoomOut', 16), onclick: () => viewer.zoomStep(-1) }),
      zoomSel,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', html: icon('zoomIn', 16), onclick: () => viewer.zoomStep(1) }),
      el('div.tb-sep'),
      el('button.icon-btn.sm', { id: 'fitW', 'data-tip': 'Fit width', 'data-key': 'Mod+1', html: icon('fitWidth', 16), onclick: () => viewer.fit('fit-width') }),
      el('button.icon-btn.sm', { id: 'fitP', 'data-tip': 'Fit page', 'data-key': 'Mod+2', html: icon('fitPage', 16), onclick: () => viewer.fit('fit-page') })),
  );
}

function renderStatus() {
  const doc = state.active;
  document.body.classList.toggle('no-doc', !doc);
  const input = $('#pageInput');
  if (!input) return;
  if (!doc) { input.value = ''; $('#pageTotal').textContent = ''; $('#zoomVal').textContent = ''; return; }
  if (document.activeElement !== input) input.value = String(viewer.current + 1);
  $('#pageTotal').textContent = `/ ${doc.pages.length}`;
  $('#zoomVal').textContent = `${Math.round(viewer.zoom * 100)} %`;
  $('#fitW')?.classList.toggle('on', viewer.mode === 'fit-width');
  $('#fitP')?.classList.toggle('on', viewer.mode === 'fit-page');
}

on('page', renderStatus);
on('zoom', renderStatus);

// ─── Context menus ────────────────────────────────────────────────────────────

on('pagemenu', ({ x, y, ids }) => {
  const doc = state.active;
  if (!doc) return;
  const list = ids || [doc.pages[viewer.current]?.id].filter(Boolean);
  const items = pageMenuItems(() => list);
  if (!ids && clipboard) items.unshift({ label: 'Paste', key: 'Mod+V', action: pasteObject }, '-');
  showMenu(items, x, y);
});

on('objmenu', ({ x, y }) => {
  const s = state.selection;
  if (!s) return;
  const found = state.active.findObject(s.objId);
  showMenu([
    found?.obj.type === 'text' ? { label: 'Edit text', icon: 'editText', action: () => viewer.startEditing(s.objId, state.active.snapshot(), false, true) } : null,
    found?.obj.type === 'note' ? { label: 'Edit note', icon: 'note', action: () => emit('editnote', s.objId) } : null,
    { label: 'Cut', key: 'Mod+X', action: () => copyObject(true) },
    { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copyObject() },
    { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: actions.duplicateObject },
    '-',
    { label: 'Bring to front', icon: 'bringFront', action: () => actions.arrange('front') },
    { label: 'Send to back', icon: 'sendBack', action: () => actions.arrange('back') },
    '-',
    { label: 'Delete', icon: 'trash', key: 'Delete', action: () => actions.deleteObject(s.objId) },
  ], x, y);
});

on('newlink', async ({ o, done }) => {
  const url = el('input.input', { placeholder: 'https://example.com', value: '' });
  const pageNo = el('input.input.num', { type: 'number', min: 1, max: state.active.pages.length, placeholder: '1' });
  let kind = 'url';
  const urlField = field('Web address', url), pageField = field('Page', pageNo);
  pageField.style.display = 'none';
  const { segmented } = await import('./ui.js');
  const body = el('div.stack',
    segmented([['url', 'Web address'], ['page', 'Page in this document']], kind, v => { kind = v; urlField.style.display = v === 'url' ? '' : 'none'; pageField.style.display = v === 'page' ? '' : 'none'; }),
    urlField, pageField);
  setTimeout(() => url.focus(), 50);
  const ok = await dialog({ title: 'Add link', body, width: 420, buttons: [{ label: 'Cancel', value: null }, { label: 'Add link', value: true, primary: true }] });
  if (ok && kind === 'url' && url.value.trim()) { o.url = url.value.trim(); done(true); }
  else if (ok && kind === 'page' && +pageNo.value >= 1) { o.dest = Math.min(+pageNo.value, state.active.pages.length); done(true); }
  else done(false);
  setTool('select');
});

on('editnote', id => {
  const found = state.active?.findObject(id);
  if (!found) return;
  select(found.page.id, id);
  if (isMobile() ? !document.body.classList.contains('insp-open') : document.body.classList.contains('insp-collapsed')) toggleInspector();
  requestAnimationFrame(() => inspector.focusNote());
});

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'pages');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'pages'); else sidebar.show(null);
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
    ['Tools', [['V', 'Select'], ['H', 'Hand (or hold Space)'], ['E', 'Edit text'], ['T', 'Add text'], ['U', 'Highlight'], ['P', 'Draw'], ['R', 'Rectangle'], ['O', 'Ellipse'], ['L', 'Line'], ['A', 'Arrow'], ['N', 'Note'], ['I', 'Image'], ['S', 'Signature'], ['W', 'Whiteout'], ['X', 'Redact'], ['Escape', 'Back to Select']]],
    ['Editing', [['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Mod+C', 'Copy'], ['Mod+V', 'Paste'], ['Mod+D', 'Duplicate'], ['Delete', 'Delete selection'], ['←↑→↓', 'Nudge (Shift: 10 pt)'], ['Shift', 'Keep proportions / snap angles while dragging']]],
    ['Document', [['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as'], ['Mod+P', 'Print'], ['Mod+F', 'Find'], ['Mod+=', 'Zoom in'], ['Mod+-', 'Zoom out'], ['Mod+0', 'Actual size'], ['Mod+1', 'Fit width'], ['Mod+2', 'Fit page'], ['PageUp', 'Previous page'], ['PageDown', 'Next page'], ['Mod+Shift+R', 'Rotate page right'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 720, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', k.includes('+') || k.length <= 6 ? keyLabel(k) : k)), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About PDF Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', 'PDF Studio'),
      el('p', t('A complete PDF editor that runs entirely in your browser. Your documents are opened, edited and saved on this computer and are never uploaded anywhere.')),
      el('p.muted', t('Built with PDF.js (Mozilla), pdf-lib, qpdf and Tesseract.js. Works offline once loaded.'))),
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
      const f = await r.handle.getFile();
      return openBytes(new Uint8Array(await f.arrayBuffer()), f.name, { handle: r.handle, recentId: r.id });
    }
    if (r.bytes) return openBytes(r.bytes, r.name, { recentId: r.id });
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  } catch (err) {
    console.warn(err);
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  }
}

const thumbTimers = new Map();
function scheduleRecentThumb(doc, delay = 2500) {
  if (!doc.recentId) return;
  clearTimeout(thumbTimers.get(doc.id));
  thumbTimers.set(doc.id, setTimeout(async () => {
    const { renderPageCanvas } = await import('./viewer.js');
    const page = doc.pages[0];
    if (!page) return;
    const c = document.createElement('canvas');
    try {
      const task = await renderPageCanvas(doc, page, 180 / Math.max(page.w, page.h), c);
      if (task) await task.promise;
      recent.setThumb(doc.recentId, c.toDataURL('image/jpeg', 0.8), doc.pages.length);
    } catch { /* ignore */ }
  }, delay));
}

async function renderStartIfVisible() {
  recentCache = await recent.list();
  if (!state.active) renderStart();
}

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), lostDrafts()]);
  recentCache = list;
  const start = $('#start');
  if (state.active) return;
  const card = (ic, title, desc, fn, primary) => el(`button.start-card${primary ? '.primary' : ''}`, { onclick: fn },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.slice(0, 12).map(r => {
    const item = el('button.recent', { title: r.name, onclick: () => openRecent(r) },
      el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('file', 32) })),
      el('div.recent-name', r.name),
      el('div.recent-meta', [r.pages ? t('{n} pages', { n: r.pages }) : '', new Date(r.date).toLocaleDateString()].filter(Boolean).join(' · ')),
      el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } }));
    return item;
  });
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', 'PDF Studio'), el('p', t('Edit, sign, organise and convert PDFs. Everything happens on your computer; nothing is uploaded.')))),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('open', 34) }),
      el('div.sd-title', t('Drop PDF files here')),
      el('div.sd-sub', t('or')),
      el('button.btn.primary.lg', { onclick: openDialog }, t('Open a file…')),
      el('div.sd-keys', keyLabel('Mod+O')),
      el('div.sd-check', t('Your files are processed on this computer and are never uploaded.'), ' ', checkNote())),
    lost.length ? el('div.start-recent.start-lost', el('div.start-h', el('span', t('Not saved yet'))), el('p.field-hint', t('These documents were open when the window closed. Nothing is lost.')),
      el('div.recent-grid', ...lost.map(d => el('button.recent', { title: d.name, onclick: () => recoverDraft(d) },
        el('div.recent-thumb', el('span', { html: icon('file', 32) })), el('div.recent-name', d.name),
        el('div.recent-meta', new Date(d.date).toLocaleString(LANG, { dateStyle: 'medium', timeStyle: 'short' })),
        el('span.recent-x', { 'data-tip': 'Discard', html: icon('close', 12), onclick: async e => {
          e.stopPropagation();
          if (await confirmDialog('Discard draft', t('Delete the unsaved version of "{name}"?', { name: d.name }), { ok: 'Discard', danger: true })) { await drafts.remove(d.id); renderStart(); }
        } }))))) : null,
    el('div.start-grid',
      card('filePlus', 'Blank document', 'Start with an empty A4 page', newBlank),
      card('template', 'Templates', 'Forms, planners, checklists and writing paper', () => runTool('templates')),
      card('images', 'From images', 'Turn photos or scans into a PDF', () => runTool('imagesToPdf')),
      card('compress', 'Compress PDF', 'Make a PDF smaller for e-mail and uploads', async () => { await openDialog(); if (state.active) runTool('compress'); }),
      card('merge', 'Merge files', 'Combine several PDFs into one', mergeFiles),
      card('camera', 'Scan with camera', 'Photograph pages and turn them into a PDF', () => runTool('scan')),
      card('signature', 'Sign a document', 'Open a PDF, then add your signature', async () => { await openDialog(); if (state.active) startSignature(); })),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent files')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
  ));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = state.active ? t('Drop to open in a new tab. Drop images on a page to place them.') : t('Drop to open'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0; document.body.classList.remove('dragging-files');
    const files = [...e.dataTransfer.files];
    // Images dropped on a page are placed where they land
    const rec = state.active && viewer.slotByEl(document.elementFromPoint(e.clientX, e.clientY) || document.body);
    if (rec && files.every(f => /^image\//.test(f.type))) {
      const p = viewer.local(rec, e.clientX, e.clientY);
      for (const f of files) await placeImageFile(f, { page: rec.page, ...p });
      return;
    }
    const handles = [];
    for (const item of e.dataTransfer.items || []) {
      try { handles.push(item.getAsFileSystemHandle ? await item.getAsFileSystemHandle() : null); } catch { handles.push(null); }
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
  const inDialog = document.querySelector('.backdrop.show');
  if (inDialog && !e.target.closest?.('.dialog')) return;
  if (inDialog) return;

  // Global commands
  if (mod && !e.altKey) {
    const handled = {
      o: () => openDialog(),
      s: () => (e.shiftKey ? saveAs() : save()),
      p: () => printDoc(),
      f: () => state.active && sidebar.focusSearch(getSelection()?.toString().trim().slice(0, 60) || undefined),
      '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1),
      0: () => viewer.zoomTo(1), 1: () => viewer.fit('fit-width'), 2: () => viewer.fit('fit-page'),
      w: () => isMac && state.active && closeDoc(state.active),
    }[k];
    if (handled && !(typing && ['=', '+', '-', '0', '1', '2'].includes(k))) { e.preventDefault(); handled(); return; }
    if (!typing && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (!typing && k === 'y') { e.preventDefault(); redo(); return; }
    if (!typing && k === 'd') { e.preventDefault(); actions.duplicateObject(); return; }
    if (!typing && e.shiftKey && (k === 'r' || k === 'l')) { e.preventDefault(); actions.rotate(pageIds(), k === 'r' ? 90 : -90); return; }
    if (!typing && (k === 'delete' || k === 'backspace') && state.active) { e.preventDefault(); actions.deletePages(pageIds()); return; }
    if (!typing && k === 'c' && state.selection && getSelection().isCollapsed) { e.preventDefault(); copyObject(); return; }
    if (!typing && k === 'x' && state.selection) { e.preventDefault(); copyObject(true); return; }
  }
  if (mod && e.altKey) {
    if (k === 'n' || e.code === 'KeyN') { e.preventDefault(); newBlank(); return; }
    if (k === 'o' || e.code === 'KeyO') { e.preventDefault(); toggleOrganize(); return; }
    if (k === 'i' || e.code === 'KeyI') { e.preventDefault(); runTool('properties'); return; }
  }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (!isMac && e.ctrlKey && e.key === 'F4' && state.active) { e.preventDefault(); closeDoc(state.active); return; }
  if (typing || !state.active) { if (e.key === '?' && !typing) showShortcuts(); return; }

  if (e.key === 'Escape') {
    if (document.body.classList.contains('organize')) { toggleOrganize(false); return; }
    if (state.tool !== 'select') setTool('select'); else select(null);
    getSelection()?.removeAllRanges();
    viewer.hideSelectionPopup();
    return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && state.selection) { e.preventDefault(); actions.deleteObject(state.selection.objId); return; }
  if (e.key.startsWith('Arrow') && state.selection) {
    e.preventDefault();
    const found = state.active.findObject(state.selection.objId);
    if (!found) return;
    const step = e.shiftKey ? 10 : 1;
    const du = (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0) / found.page.w;
    const dv = (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0) / found.page.h;
    clearTimeout(nudgeTimer);
    if (!nudgeBefore) nudgeBefore = state.active.snapshot();
    move(found.obj, du, dv);
    viewer.refreshPage(found.page.id);
    nudgeTimer = setTimeout(() => { state.active.commitFrom('Move', nudgeBefore); nudgeBefore = null; }, 400);
    return;
  }
  if (e.key === 'PageDown' || (e.key === 'ArrowRight' && !state.selection && viewer.mode === 'fit-page')) { e.preventDefault(); viewer.scrollToIndex(Math.min(state.active.pages.length - 1, viewer.current + 1)); return; }
  if (e.key === 'PageUp' || (e.key === 'ArrowLeft' && !state.selection && viewer.mode === 'fit-page')) { e.preventDefault(); viewer.scrollToIndex(Math.max(0, viewer.current - 1)); return; }
  if (e.key === 'Home' && !mod) { e.preventDefault(); viewer.scrollToIndex(0); return; }
  if (e.key === 'End' && !mod) { e.preventDefault(); viewer.scrollToIndex(state.active.pages.length - 1); return; }
  if (e.key === ' ' && !viewer.spaceDown) { e.preventDefault(); viewer.spaceDown = true; viewer.root.classList.add('space-pan'); return; }
  if (e.key === '?') { showShortcuts(); return; }
  if (mod || e.altKey) return;
  const toolKeys = { k: 'link', v: 'select', h: 'hand', e: 'editText', t: 'text', u: 'highlight', p: 'pen', r: 'rect', o: 'ellipse', l: 'line', a: 'arrow', n: 'note', w: 'whiteout', x: 'redact', i: 'image', s: 'signature' };
  if (toolKeys[k]) { e.preventDefault(); chooseTool(toolKeys[k]); }
});
let nudgeTimer = 0, nudgeBefore = null;

document.addEventListener('keyup', e => {
  if (e.key === ' ') { viewer.spaceDown = false; viewer.root.classList.remove('space-pan'); }
});

document.addEventListener('paste', async e => {
  if (isTyping(e.target) || !state.active) return;
  const files = [...(e.clipboardData?.files || [])].filter(f => /^image\//.test(f.type));
  if (files.length) { e.preventDefault(); for (const f of files) await placeImageFile(f); return; }
  if (clipboard) { e.preventDefault(); pasteObject(); return; }
  const text = e.clipboardData?.getData('text/plain');
  if (text?.trim()) {
    e.preventDefault();
    const page = state.active.pages[viewer.current];
    const o = { id: uid(), type: 'text', text: text.trim(), ...state.opts.text, x: 0.1, y: 0.1, w: 0, h: 0 };
    fitText(o, page);
    state.active.change('Paste text', () => page.objects.push(o));
    select(page.id, o.id);
  }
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

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ─── Start ────────────────────────────────────────────────────────────────────

buildMenubar();
buildToolbar();
$('#mBackdrop').addEventListener('click', closeSheets);
$('#sidebar').addEventListener('click', e => {
  // On phones, jumping somewhere from the drawer closes it so the page is visible
  if (!isMobile() || document.body.classList.contains('organize')) return;
  if (!e.target.closest('.side-view') || e.target.closest('.thumb-tools, input, textarea, .side-head, button.icon-btn, .twisty')) return;
  if (e.target.closest('.thumb, .s-item, .c-item, .tree-row')) setTimeout(closeSheets, 120);
});
buildStatus();
activate(null);

// Expose for debugging and tests
window.pdfStudio = { state, app, viewer, sidebar, openBytes, save, actions, tools, newFromTemplate, lostDrafts, recoverDraft };

// Links to one template: ?new=<id>
{
  const id = new URLSearchParams(location.search).get('new');
  if (TEMPLATES.some(x => x.id === id)) newFromTemplate(id);
}

// The window itself never scrolls; focus moves into off-screen helpers must not shift the app.
document.addEventListener('scroll', e => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);

// ─── Export button (shared title-bar button; Save as PDF and Print in every app) ───
function exportItems() {
  return [
        { label: 'Images (PNG/JPG)…', icon: 'image', action: () => runTool('exportImages') },
        { label: 'Word document (.docx)', icon: 'fileText', action: () => runTool('exportWord') },
        { label: 'Excel workbook (.xlsx)', icon: 'pages', action: () => runTool('exportExcel') },
        { label: 'PowerPoint (.pptx)', icon: 'slides', action: () => runTool('exportPpt') },
        { label: 'Plain text (.txt)', icon: 'text', action: () => runTool('exportText') },
        '-',
        { label: 'Images contained in the PDF', icon: 'images', action: () => runTool('extractImages') },
        { label: 'Optimised for the web…', icon: 'globe', action: () => runTool('optimizeWeb') },];
}
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: { docx: () => tools.convertTo('docx'), xlsx: () => tools.convertTo('xlsx'), pptx: () => tools2.pptxFile(), txt: () => tools.convertTo('txt'), png: () => tools.convertTo('png') },
  enabled: () => !!state.active,
  ownPrintKey: true,
  print: printDoc,
  items: exportItems,
  saveBytes: (bytes, name) => saveBytesAs(bytes, name),
  pages: async () => ({ name: state.active.name, pdf: await buildOutput(state.active) }),
});

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
registerEntry({
  active: () => state.active,
  noFile: ['jpg-to-pdf'],
  tasks: {
    open: openFiles,
    merge: async files => {
      if (files.length) await openFiles(files.slice(0, 1));
      if (!state.active) return;
      if (files.length > 1) await actions.insertFiles(files.slice(1), state.active.pages.length);
      toggleOrganize(true);
    },
    compress: async files => { await openFiles(files); await runTool('compress'); },
    split: async files => { await openFiles(files); await runTool('split'); },
    sign: async files => { await openFiles(files); await startSignature(); },
    'jpg-to-pdf': files => (files.length ? tools.imagesToPdfTool(files) : runTool('imagesToPdf')),
    'pdf-to-jpg': async files => { await openFiles(files); if (state.active) await tools.exportImagesTool({ format: 'jpg' }); },
    // Asks first: the click also lets every browser start the download.
    'pdf-to-word': async files => {
      await openFiles(files);
      if (state.active && await dialog({ title: 'Word document (.docx)', body: el('p.dlg-text', state.active.name), width: 400, buttons: [{ label: 'Cancel', value: null }, { label: 'Convert', value: true, primary: true }] })) await runTool('exportWord');
    },
  },
});
