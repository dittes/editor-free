// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts and the
// actions every part of the interface calls.

import { state, emit, on, saveToolOpts, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { HexDoc, uid, MEMORY_COPY_LIMIT } from './doc.js';
import { Viewer } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector } from './inspector.js';
import * as tools from './tools.js';
import * as ops from './ops.js';
import * as recent from './recent.js';
import { keepDrafts } from '../../shared/drafts.js';
import { runWorker } from './lib.js';

const APP_NAME = 'Hex Studio';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const viewer = new Viewer($('#viewer'));
const actions = {};
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), viewer, actions });
const inspector = new Inspector($('#inspector'), viewer, actions);

const app = {
  viewer, actions,
  get doc() { return viewer.doc || state.active; },
  openBlob, openFile, saveBytesAs, renderChrome,
  pickFiles: pick,
};
tools.initTools(app);

applyTheme(getTheme());
initTooltips();
document.querySelectorAll('#menuBtn, #menubar, #toolbar, #rail, #viewer, #inspector').forEach(n => n.setAttribute('aria-label', t(n.getAttribute('aria-label'))));
document.body.classList.toggle('mac', isMac);
if (prefs('inspector') === false) document.body.classList.add('insp-collapsed');

// ─── Phones and small tablets ─────────────────────────────────────────────────
// Below 760 px the sidebar turns into a drawer and the inspector into a bottom sheet.

const mobileQuery = matchMedia('(max-width: 760px)');
const isMobile = () => document.body.classList.contains('mobile');
function applyMobile() {
  const m = mobileQuery.matches;
  document.body.classList.toggle('mobile', m);
  document.body.classList.remove('side-open', 'insp-open');
  if (m) for (const d of state.docs) if (d.bytesPerRow > 8) d.bytesPerRow = 8;
  if (typeof updateToolbar === 'function' && $('#toolbar').childElementCount) { updateToolbar(); viewer.main.rebuild(); }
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
  if (state.active === doc && doc && !viewer.compare) return renderChrome();
  state.active = doc;
  viewer.setDoc(doc);
  sidebar.setDoc(doc);
  inspector.setDoc(doc);
  document.body.classList.toggle('has-doc', !!doc);
  if (!doc) renderStart();
  renderChrome();
  if (doc) requestAnimationFrame(() => viewer.refocus());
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
  const cmp = viewer.compare;
  strip.replaceChildren(...state.docs.map(doc => {
    const on = doc === state.active || (cmp && (doc === cmp.a || doc === cmp.b));
    const tab = el(`div.tab${on ? '.on' : ''}`, { role: 'tab', title: `${doc.name} · ${formatBytes(doc.size)}` },
      el('span.tab-icon', { html: icon(cmp && doc === cmp.b ? 'compare' : 'fileBin', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'Open file', 'data-key': 'Mod+O', html: icon('plus', 16), onclick: () => openDialog() }));
}

function addDoc(doc, { background = false } = {}) {
  state.docs.push(doc);
  doc.addEventListener('change', e => {
    if (doc === state.active || viewer.compare) renderChrome();
    if (viewer.compare && (doc === viewer.compare.a || doc === viewer.compare.b) && e.detail?.reason !== 'diff') scheduleDiff();
  });
  doc.addEventListener('saved', () => renderChrome());
  drafts.track(doc);
  if (background) renderChrome(); else activate(doc);
}

// Unsaved work survives a crash. The original is kept once, then only the changed bytes;
// files that are too large for memory are read from disk and not kept.
const patchBlobs = new WeakMap();     // large inserted parts are kept like files, once
const draftSource = src => {
  if (src instanceof Blob || src.length < 1024 * 1024) return src;
  if (!patchBlobs.has(src)) patchBlobs.set(src, new Blob([src]));
  return patchBlobs.get(src);
};
const drafts = keepDrafts({
  docs: () => state.docs,
  toDraft: doc => {
    if (doc.size > MEMORY_COPY_LIMIT) return null;
    const parts = doc.pieces.map(p => ({ ...p, src: draftSource(p.src) }));
    const sources = [...new Set(parts.map(p => p.src).filter(s => s instanceof Blob))];
    if (sources.reduce((n, s) => n + s.size, 0) > MEMORY_COPY_LIMIT) return null;
    const pieces = parts.map(p => (p.src instanceof Blob ? { blob: sources.indexOf(p.src), o: p.o, n: p.n } : { bytes: p.src.slice(p.o, p.o + p.n) }));
    return {
      data: { pieces, bookmarks: doc.bookmarks, cursor: doc.cursor, bytesPerRow: doc.bytesPerRow, encoding: doc.encoding, isNew: !!doc.isNew },
      blobs: Object.fromEntries(sources.map((s, i) => [`s${i}`, s])),
    };
  },
  open: ({ data, blobs, name, handle, recentId }) => {
    const doc = new HexDoc(name, blobs.s0);
    doc.pieces = data.pieces.map(p => (p.bytes ? { src: p.bytes, o: 0, n: p.bytes.length } : { src: blobs[`s${p.blob}`], o: p.o, n: p.n }));
    Object.assign(doc, { _starts: null, bookmarks: data.bookmarks, bytesPerRow: data.bytesPerRow, encoding: data.encoding, isNew: data.isNew, fileHandle: handle, recentId, savedAt: -1, dirty: true });
    addDoc(doc);
    doc.setCursor(data.cursor);
    viewer.refocus();
    return doc;
  },
  changed: () => renderStartIfVisible(),
});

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
  if (viewer.compare && (viewer.compare.a === doc || viewer.compare.b === doc)) endCompare();
  const i = state.docs.indexOf(doc);
  state.docs.splice(i, 1);
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  drafts.drop(doc);
  doc.destroy();
  return true;
}

// ─── Opening files ────────────────────────────────────────────────────────────

function openBlob(blob, name, { handle = null, recentId = null, background = false, source = null } = {}) {
  const doc = new HexDoc(name, blob);
  doc.bytesPerRow = isMobile() ? 8 : state.opts.view.bytesPerRow;
  doc.encoding = state.opts.view.encoding;
  doc.fileHandle = handle;
  doc.fromFile = source;            // the File, when the doc reads straight from disk
  doc.recentId = recentId;
  addDoc(doc, { background });
  return doc;
}

/** Open a File. Small files are copied into memory, large ones are read lazily from disk. */
async function openFile(file, { handle = null, recentId = null, background = false } = {}) {
  const existing = handle && (await findOpenByHandle(handle));
  if (existing) { if (!background) activate(existing); return existing; }
  let blob = file, source = file;
  try {
    if (file.size <= MEMORY_COPY_LIMIT) { blob = new Blob([await file.arrayBuffer()]); source = null; }
  } catch (err) {
    console.error(err);
    toast(t('"{name}" could not be opened: {msg}', { name: file.name, msg: err.message }), { kind: 'error', timeout: 6000 });
    return null;
  }
  const doc = openBlob(blob, file.name, { handle, recentId, background, source });
  const rid = recentId || uid('r');
  doc.recentId = rid;
  recent.remember({ id: rid, name: file.name, size: file.size, handle, bytes: handle || file.size > 8 * 1024 * 1024 ? null : new Uint8Array(await blob.arrayBuffer()) }).then(id => {
    doc.recentId = id;
    makeThumb(doc, id);
    renderStartIfVisible();
  });
  if (/\.(hex|ihex|ihx|srec|s19|s28|s37|mot)$/i.test(file.name) && !background) {
    toast(t('This looks like an Intel HEX or S-Record file.'), { timeout: 8000, action: { label: t('Decode it'), run: () => tools.importRecordsDialog(file) } });
  }
  if (file.size > MEMORY_COPY_LIMIT) emit('status', t('Large file: parts are read from disk as you scroll.'));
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

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles);
    } catch (err) { if (err.name === 'AbortError') return null; }
  }
  const files = await pick({ multiple: true });
  if (files.length) return openFiles(files);
  return null;
}

/** Run something that needs a file; on the start screen, ask for one first. */
async function withDoc(fn) {
  if (!state.active) { await openDialog(); if (!state.active) return; }
  return fn();
}

// ─── Saving ───────────────────────────────────────────────────────────────────

async function save() {
  const doc = state.active;
  if (!doc) return false;
  if (doc.fileHandle?.createWritable && !doc.isNew) {
    const p = progress('Saving…');
    try {
      const blob = doc.toBlob();
      const w = await doc.fileHandle.createWritable();
      await w.write(blob); await w.close();
      if (doc.fromFile) { doc.rebase(await doc.fileHandle.getFile()); doc.fromFile = await doc.fileHandle.getFile(); }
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

async function saveAs() {
  const doc = state.active;
  if (!doc) return false;
  const handle = await saveBytesAs(doc.toBlob(), doc.name);
  if (handle === false) return false;
  if (handle) { doc.fileHandle = handle; doc.name = handle.name; doc.isNew = false; }
  doc.markSaved();
  return true;
}

async function saveSelection() {
  const doc = state.active;
  if (!doc) return;
  const r = doc.range();
  await saveBytesAs(doc.toBlob(r.start, r.end), `${tools.stem(doc.name)}-${r.start.toString(16).toUpperCase()}.bin`);
}

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveBytesAs(data, name, type = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  if (window.showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name });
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

// ─── Editing actions ──────────────────────────────────────────────────────────

function undo() {
  const doc = viewer.doc;
  const label = doc?.undo();
  if (label) { toastStatus(t('Undo: {action}', { action: t(label) })); viewer.ensureVisible(doc.cursor, true); emit('cursor'); }
}

function redo() {
  const doc = viewer.doc;
  const label = doc?.redo();
  if (label) { toastStatus(t('Redo: {action}', { action: t(label) })); viewer.ensureVisible(doc.cursor, true); emit('cursor'); }
}

let statusTimer = 0;
function toastStatus(text) {
  const m = $('#statusMsg');
  if (!m) return;
  m.textContent = text;
  m.classList.add('show');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => m.classList.remove('show'), 2600);
}
on('status', toastStatus);

function toggleMode() {
  const doc = viewer.doc;
  if (!doc) return;
  doc.mode = doc.mode === 'insert' ? 'overwrite' : 'insert';
  state.opts.view.mode = doc.mode;
  toastStatus(doc.mode === 'insert' ? t('Insert mode: typing adds bytes') : t('Overwrite mode: typing replaces bytes'));
  renderStatus(); updateToolbar(); emit('cursor');
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toastStatus(t('Copied to the clipboard')); }
  catch {
    const ta = el('textarea', { style: { position: 'fixed', opacity: '0' } }, text);
    document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
    toastStatus(t('Copied to the clipboard'));
  }
}

const COPY_LIMIT = 16 * 1024 * 1024;
async function selectedBytes() {
  const doc = viewer.doc;
  if (!doc?.size) return null;
  const r = doc.range();
  if (r.end - r.start > COPY_LIMIT) { toast(t('The selection is too large to copy ({size}). Use "Save selection as…" instead.', { size: formatBytes(r.end - r.start) }), { kind: 'warn' }); return null; }
  return doc.read(r.start, r.end - r.start);
}

async function copyAs(kind) {
  const bytes = await selectedBytes();
  if (!bytes) return;
  const doc = viewer.doc;
  if (kind === 'text') return copyText(ops.decodeText(bytes, doc.encoding));
  copyText(ops.snippet(bytes, kind, { upper: state.opts.view.upper, offset: doc.range().start }));
}

/** Clipboard text → bytes: hex digits in the hex pane (when valid), encoded text otherwise. */
function pasteText(text) {
  const doc = viewer.doc;
  if (!doc || !text) return;
  let bytes = doc.pane === 'hex' ? ops.parseHex(text) : null;
  if (!bytes) bytes = ops.encodeText(text, doc.encoding);
  viewer.writeBytes(bytes, 'Paste');
  toastStatus(t('Pasted {n} bytes', { n: bytes.length.toLocaleString() }));
}

async function pasteFromMenu() {
  try { pasteText(await navigator.clipboard.readText()); }
  catch { toast(t('Press {key} to paste.', { key: keyLabel('Mod+V') })); }
}

function selectAll() {
  const doc = viewer.doc;
  if (!doc?.size) return;
  doc.anchor = 0;
  viewer.focusGrid.setCursor(doc.size - 1, { start: 0, end: doc.size }, { keepAnchor: true });
}

function deleteSelection() { viewer.deleteKey(false); }

// ─── Compare ──────────────────────────────────────────────────────────────────

let diffTimer = 0, diffJob = null;
async function runDiff() {
  const cmp = viewer.compare;
  if (!cmp) return;
  diffJob?.cancel();
  const job = runWorker('diff', { a: cmp.a.toBlob(), b: cmp.b.toBlob() }, f => toastStatus(t('Comparing… {p}%', { p: Math.round(f * 100) })));
  diffJob = job;
  let res;
  try { res = await job; } catch (err) { if (!err.cancelled) toast(t('Compare failed: {msg}', { msg: err.message }), { kind: 'error' }); return; }
  if (diffJob !== job || viewer.compare !== cmp) return;
  const d = { ranges: res.ranges.map(([start, end]) => ({ start, end })), count: res.count, truncated: res.truncated };
  cmp.a.diff = d; cmp.b.diff = d;
  viewer.render();
  emit('compare', cmp);
  toastStatus(res.count ? t('{n} bytes differ', { n: res.count.toLocaleString() }) : t('The files are identical.'));
  return d;
}
function scheduleDiff() { clearTimeout(diffTimer); diffTimer = setTimeout(runDiff, 350); }

async function startCompare(a, b) {
  if (a === b) return;
  state.active = a;
  sidebar.setDoc(a); inspector.setDoc(a);
  viewer.startCompare(a, b);
  document.body.classList.add('has-doc');
  renderChrome();
  emit('compare', viewer.compare);
  if (isMobile()) { document.body.classList.add('side-open'); }
  sidebar.show('diff');
  const d = await runDiff();
  if (d?.ranges.length) gotoDiff(0);
}

function endCompare() {
  const cmp = viewer.compare;
  if (!cmp) return;
  cmp.a.diff = null; cmp.b.diff = null;
  viewer.endCompare();
  const a = cmp.a;
  state.active = null;
  activate(a);
}

function gotoDiff(i) {
  const d = viewer.compare?.a.diff;
  if (!d?.ranges[i]) return;
  const r = d.ranges[i];
  viewer.focus(viewer.main);
  viewer.reveal(r.start, Math.min(viewer.compare.a.size, r.end));
  viewer.synced(viewer.main, true);
  sidebar.markDiff(i);
  toastStatus(t('Difference {i} of {n}', { i: (i + 1).toLocaleString(), n: d.ranges.length.toLocaleString() }));
}

function nextDiff(dir) {
  const d = viewer.compare?.a.diff;
  if (!d?.ranges.length) { if (viewer.compare) toastStatus(t('The files are identical.')); return; }
  const cur = viewer.compare.a.cursor;
  let i = dir > 0 ? d.ranges.findIndex(r => r.start > cur) : d.ranges.findLastIndex(r => r.start < cur);
  if (i < 0) i = dir > 0 ? 0 : d.ranges.length - 1;
  gotoDiff(i);
}

/** A report in the format of `cmp -l`: 1-based decimal offset, then the two bytes in octal. */
async function saveDiffReport() {
  const cmp = viewer.compare;
  const d = cmp?.a.diff;
  if (!d) return;
  const common = Math.min(cmp.a.size, cmp.b.size);
  const lines = [];
  let n = 0;
  for (const r of d.ranges) {
    const end = Math.min(r.end, common);
    if (r.start >= end) continue;
    const [x, y] = await Promise.all([cmp.a.read(r.start, end - r.start), cmp.b.read(r.start, end - r.start)]);
    for (let i = 0; i < x.length; i++) {
      if (x[i] === y[i]) continue;
      lines.push(`${r.start + i + 1} ${x[i].toString(8).padStart(3, ' ')} ${y[i].toString(8).padStart(3, ' ')}`);
      if (++n >= 1000000) break;
    }
    if (n >= 1000000) break;
  }
  if (cmp.a.size !== cmp.b.size) lines.push(`cmp: EOF on ${cmp.a.size < cmp.b.size ? cmp.a.name : cmp.b.name} after byte ${common}`);
  download(new Blob([lines.join('\n') + (lines.length ? '\n' : '')], { type: 'text/plain' }), `${tools.stem(cmp.a.name)}-vs-${tools.stem(cmp.b.name)}.cmp.txt`);
}

Object.assign(actions, { undo, redo, toggleMode, copyText, startCompare, endCompare, gotoDiff, nextDiff, saveDiffReport, selectAll });

// ─── Menus ────────────────────────────────────────────────────────────────────

const noDoc = () => !state.active;
const noSel = () => !viewer.doc?.sel;
const view = () => state.opts.view;

function setView(key, value) {
  view()[key] = value;
  saveToolOpts();
  emit('viewopts');
  renderStatus();
  updateToolbar();
}

function setBytesPerRow(n) {
  for (const d of state.docs) d.bytesPerRow = n;
  view().bytesPerRow = n;
  saveToolOpts();
  for (const g of viewer.grids()) g.rebuild();
  viewer.ensureVisible(viewer.doc?.cursor || 0, true);
  updateToolbar();
}

function setEncoding(enc) {
  for (const d of state.docs) d.encoding = enc;
  view().encoding = enc;
  saveToolOpts();
  viewer.render();
  renderStatus(); updateToolbar();
}

const copyAsItems = () => ops.SNIPPETS.map(([k, label]) => ({ label, action: () => copyAs(k) })).concat(['-', { label: 'Decoded text', action: () => copyAs('text') }]);
const bprItems = () => [8, 16, 24, 32].map(n => ({ label: t('{n} bytes', { n }), raw: true, checked: viewer.doc?.bytesPerRow === n, action: () => setBytesPerRow(n) }));
const encItems = () => ops.ENCODINGS.map(([k, label]) => ({ label, raw: true, checked: (viewer.doc?.encoding || view().encoding) === k, action: () => setEncoding(k) }));

function menus() {
  const doc = viewer.doc;
  return [
    ['File', [
      { label: 'New file…', icon: 'filePlus', key: 'Mod+Alt+N', action: tools.newFileDialog },
      { label: 'New from hex or Base64…', icon: 'paste', action: tools.importTextDialog },
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      { label: 'Import Intel HEX / S-Record…', icon: 'chip', action: () => tools.importRecordsDialog() },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as…', key: 'Mod+Shift+S', action: saveAs, disabled: noDoc },
      { label: 'Save selection as…', action: saveSelection, disabled: noSel },
      { label: 'Export', icon: 'download', disabled: noDoc, submenu: exportItems() },
      ...pdfPrintItems(),
      '-',
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: doc?.undoLabel ? t('Undo {action}', { action: t(doc.undoLabel) }) : t('Undo'), raw: true, icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !viewer.doc?.canUndo },
      { label: doc?.redoLabel ? t('Redo {action}', { action: t(doc.redoLabel) }) : t('Redo'), raw: true, icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !viewer.doc?.canRedo },
      '-',
      { label: 'Cut', key: 'Mod+X', action: () => document.execCommand('cut') || cutFallback(), disabled: noSel },
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copyAs(viewer.doc.pane === 'text' ? 'text' : 'hex'), disabled: noDoc },
      { label: 'Copy as', icon: 'code', submenu: copyAsItems(), disabled: noDoc },
      { label: 'Paste', icon: 'paste', key: 'Mod+V', action: pasteFromMenu, disabled: noDoc },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: deleteSelection, disabled: noDoc },
      { label: 'Select all', key: 'Mod+A', action: selectAll, disabled: noDoc },
      '-',
      { label: 'Insert mode', key: 'Insert', checked: () => viewer.doc?.mode === 'insert', action: toggleMode, disabled: noDoc },
      '-',
      { label: 'Find…', icon: 'search', key: 'Mod+F', action: () => sidebar.focusSearch(), disabled: noDoc },
      { label: 'Replace…', icon: 'replace', key: 'Mod+H', action: () => sidebar.focusSearch(undefined, true), disabled: noDoc },
      { label: 'Find next', key: 'F3', action: () => sidebar.step(1), disabled: noDoc },
      { label: 'Find previous', key: 'Shift+F3', action: () => sidebar.step(-1), disabled: noDoc },
      { label: 'Go to offset…', icon: 'goto', key: 'Mod+G', action: tools.gotoDialog, disabled: noDoc },
      '-',
      { label: 'Add bookmark', icon: 'bookmarkAdd', key: 'Mod+B', action: () => sidebar.addBookmark(), disabled: noDoc },
      '-',
      { label: 'Language', icon: 'globe', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Bytes per row', icon: 'columns', submenu: bprItems(), disabled: noDoc },
      { label: 'Group bytes', submenu: [1, 2, 4, 8].map(n => ({ label: n === 1 ? t('No grouping') : t('By {n}', { n }), raw: true, checked: view().group === n, action: () => setView('group', n) })) },
      { label: 'Offsets', submenu: [
        { label: 'Hexadecimal', checked: () => view().offsetBase === 'hex', action: () => setView('offsetBase', 'hex') },
        { label: 'Decimal', checked: () => view().offsetBase === 'dec', action: () => setView('offsetBase', 'dec') },
      ] },
      { label: 'Text encoding', icon: 'text', submenu: encItems() },
      { label: 'Show text column', checked: () => view().showText, action: () => setView('showText', !view().showText) },
      { label: 'Uppercase hex', checked: () => view().upper, action: () => setView('upper', !view().upper) },
      '-',
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Actual size', key: 'Mod+0', action: () => viewer.zoomTo(1), disabled: noDoc },
      '-',
      { label: 'Sidebar', icon: 'panelLeft', key: 'F4', action: toggleSidebar, checked: () => !document.body.classList.contains('side-collapsed') },
      { label: 'Data inspector', icon: 'panelRight', key: 'F6', action: toggleInspector, checked: () => !document.body.classList.contains('insp-collapsed') },
      '-',
      { label: 'Theme', icon: 'palette', submenu: [
        { label: 'Light', checked: () => getTheme() === 'light', action: () => applyTheme('light') },
        { label: 'Dark', checked: () => getTheme() === 'dark', action: () => applyTheme('dark') },
        { label: 'Same as system', checked: () => getTheme() === 'system', action: () => applyTheme('system') },
      ] },
      { label: 'Full screen', icon: 'fullscreen', key: 'F11', action: toggleFullscreen },
    ]],
    ['Tools', [
      { label: 'Find & replace…', icon: 'replace', key: 'Mod+H', action: () => sidebar.focusSearch(undefined, true), disabled: noDoc },
      { label: 'Compare files…', icon: 'compare', action: tools.compareDialog },
      viewer.compare ? { label: 'Next difference', key: 'F7', action: () => nextDiff(1) } : null,
      viewer.compare ? { label: 'Previous difference', key: 'Shift+F7', action: () => nextDiff(-1) } : null,
      viewer.compare ? { label: 'Stop comparing', icon: 'close', action: endCompare } : null,
      { label: 'Checksums & hashes', icon: 'hash', action: () => { openSidebarTab('checksums'); sidebar.computeHashes(viewer.doc?.sel ? 'selection' : 'file'); }, disabled: noDoc },
      { label: 'Readable text…', icon: 'text', action: tools.stringsDialog, disabled: noDoc },
      { label: 'Statistics & entropy…', icon: 'chart', action: tools.statsDialog, disabled: noDoc },
      '-',
      { label: 'Bitwise operation…', icon: 'binary', action: () => tools.bitwiseDialog(), disabled: noDoc },
      { label: 'Fill & insert bytes…', icon: 'fill', action: tools.fillDialog, disabled: noDoc },
      '-',
      { label: 'Export code snippet…', icon: 'code', action: () => tools.snippetDialog(), disabled: noDoc },
      { label: 'Intel HEX & S-Record', icon: 'chip', submenu: [
        { label: 'Import…', icon: 'open', action: () => tools.importRecordsDialog() },
        { label: 'Export as Intel HEX…', action: () => tools.exportRecordsDialog('ihex'), disabled: noDoc },
        { label: 'Export as S-Record…', action: () => tools.exportRecordsDialog('srec'), disabled: noDoc },
      ] },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Hex Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}

function cutFallback() {
  copyAs(viewer.doc.pane === 'text' ? 'text' : 'hex').then(() => deleteSelection());
  return true;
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
  { id: 'inspector', icon: 'panelRight', tip: 'Data inspector', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { id: 'find', icon: 'search', tip: 'Find & replace', key: 'Mod+F', run: () => sidebar.focusSearch() },
  { id: 'goto', icon: 'goto', tip: 'Go to offset', key: 'Mod+G', run: tools.gotoDialog },
  { id: 'bookmark', icon: 'bookmarkAdd', tip: 'Add bookmark', key: 'Mod+B', run: () => sidebar.addBookmark() },
  '|',
  { id: 'mode', icon: 'cursorIns', tip: 'Insert / overwrite', key: 'Insert', run: toggleMode, label: 'OVR' },
  '|',
  { id: 'compare', icon: 'compare', tip: 'Compare files', run: tools.compareDialog, label: 'Compare' },
  { id: 'hash', icon: 'hash', tip: 'Checksums & hashes', run: () => { openSidebarTab('checksums'); sidebar.computeHashes(viewer.doc?.sel ? 'selection' : 'file'); }, label: 'Checksums' },
  { id: 'bitwise', icon: 'binary', tip: 'Bitwise operation', run: () => tools.bitwiseDialog() },
  { id: 'fill', icon: 'fill', tip: 'Fill & insert bytes', run: tools.fillDialog },
  { id: 'snippet', icon: 'code', tip: 'Export code snippet', run: () => tools.snippetDialog() },
  '~',
  { id: 'bpr', icon: 'columns', tip: 'Bytes per row', menu: bprItems, label: '16' },
  { id: 'enc', icon: 'text', tip: 'Text encoding', menu: encItems, label: 'ASCII' },
  { id: 'tools', icon: 'wand', tip: 'All tools', menu: () => menus().find(m => m[0] === 'Tools')[1] },
  { id: 'inspector', icon: 'panelRight', tip: 'Data inspector', key: 'F6', run: toggleInspector },
];

function buildToolbar() {
  const bar = $('#toolbar');
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only')); continue; }
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, dataset: { id: item.id || '' } });
    b.innerHTML = icon(item.icon, 20);
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', ['bpr', 'enc', 'mode'].includes(item.id) ? item.label : t(item.label))); }
    if (item.menu) {
      b.classList.add('has-menu');
      b.append(el('span.tb-caret', { html: icon('chevronDown', 10) }));
      b.dataset.menuTrigger = '';
    }
    b.addEventListener('click', () => {
      if (!state.active && !item.always && item.id !== 'compare') return;
      if (item.menu) { const r = b.getBoundingClientRect(); showMenu(item.menu(), r.left, r.bottom + 4); return; }
      item.run?.();
    });
    nodes.push(b);
  }
  bar.replaceChildren(...nodes);
  updateToolbar();
}

function updateToolbar() {
  const doc = viewer.doc;
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const id = b.dataset.id;
    b.disabled = !doc && id !== 'open' && id !== 'compare';
    if (id === 'undo') b.disabled = !doc?.canUndo;
    if (id === 'redo') b.disabled = !doc?.canRedo;
    if (id === 'mode') {
      const ins = doc?.mode === 'insert';
      b.classList.toggle('on', ins);
      b.querySelector('.tb-label').textContent = ins ? t('INS') : t('OVR');
      b.setAttribute('aria-pressed', String(ins));
    }
    if (id === 'bpr') b.querySelector('.tb-label').textContent = String(doc?.bytesPerRow || view().bytesPerRow);
    if (id === 'enc') b.querySelector('.tb-label').textContent = (ops.ENCODINGS.find(e => e[0] === (doc?.encoding || view().encoding)) || ['', 'ASCII'])[1].replace(/ \(.*\)/, '');
    if (id === 'compare') b.classList.toggle('on', !!viewer.compare);
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}

on('layout', () => requestAnimationFrame(() => viewer.applyFit()));
on('compare', () => { renderChrome(); });

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const bar = $('#statusbar');
  const zoomSel = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' });
  zoomSel.addEventListener('click', () => {
    const r = zoomSel.getBoundingClientRect();
    const items = [0.75, 0.85, 1, 1.15, 1.25, 1.5, 2].map(z => ({ label: `${Math.round(z * 100)} %`, raw: true, action: () => viewer.zoomTo(z), checked: Math.abs(viewer.zoom - z) < 0.04 }));
    showMenu(items, r.left, r.top - 8 - items.length * 30);
  });
  const offBtn = el('button.sb-btn', { id: 'sbOffset', 'data-tip': 'Go to offset', 'data-key': 'Mod+G', onclick: () => tools.gotoDialog() });
  const modeBtn = el('button.sb-btn.sb-mode', { id: 'sbMode', 'data-tip': 'Insert / overwrite', 'data-key': 'Insert', onclick: toggleMode });
  bar.replaceChildren(
    el('div.sb-group', offBtn, el('span.sb-sel', { id: 'sbSel' })),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('div.sb-privacy', { 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('span.sb-size', { id: 'sbSize' }),
    el('span.sb-enc', { id: 'sbEnc' }),
    modeBtn,
    el('div.sb-group',
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', html: icon('zoomOut', 16), onclick: () => viewer.zoomStep(-1) }),
      zoomSel,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', html: icon('zoomIn', 16), onclick: () => viewer.zoomStep(1) })),
  );
}

function renderStatus() {
  const doc = viewer.doc;
  document.body.classList.toggle('no-doc', !state.active);
  const offBtn = $('#sbOffset');
  if (!offBtn) return;
  if (!doc) { offBtn.textContent = ''; $('#sbSel').textContent = ''; $('#sbSize').textContent = ''; $('#sbMode').textContent = ''; $('#zoomVal').textContent = ''; $('#sbEnc').textContent = ''; return; }
  const dec = view().offsetBase === 'dec';
  const fmt = n => (dec ? n.toLocaleString() : `0x${n.toString(16).toUpperCase()}`);
  offBtn.textContent = t('Offset: {off}', { off: fmt(doc.cursor) });
  const s = doc.sel;
  $('#sbSel').textContent = !s ? '' : s.end - s.start === 1 ? t('Selected: 1 byte ({a})', { a: fmt(s.start) }) : t('Selected: {n} bytes ({a}–{b})', { n: (s.end - s.start).toLocaleString(), a: fmt(s.start), b: fmt(s.end - 1) });
  $('#sbSize').textContent = `${formatBytes(doc.size)}`;
  $('#sbSize').title = `${doc.size.toLocaleString()} ${t('bytes')}`;
  $('#sbEnc').textContent = (ops.ENCODINGS.find(e => e[0] === doc.encoding) || ['', ''])[1].replace(/ \(.*\)/, '');
  $('#sbMode').textContent = doc.mode === 'insert' ? t('INS') : t('OVR');
  $('#sbMode').classList.toggle('on', doc.mode === 'insert');
  $('#zoomVal').textContent = `${Math.round(viewer.zoom * 100)} %`;
}

on('cursor', renderStatus);
on('cursor-move', renderStatus);
on('zoom', renderStatus);
on('focusdoc', d => { if (d) { sidebar.setDoc(d); renderStatus(); updateToolbar(); } });

// ─── Context menu ─────────────────────────────────────────────────────────────

on('ctxmenu', ({ x, y }) => {
  const doc = viewer.doc;
  if (!doc) return;
  const hasSel = !!doc.sel;
  showMenu([
    { label: 'Cut', key: 'Mod+X', action: cutFallback, disabled: !hasSel },
    { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copyAs(doc.pane === 'text' ? 'text' : 'hex') },
    { label: 'Copy as', icon: 'code', submenu: copyAsItems() },
    { label: 'Paste', icon: 'paste', key: 'Mod+V', action: pasteFromMenu },
    { label: 'Delete', icon: 'trash', key: 'Delete', action: deleteSelection },
    '-',
    { label: 'Add bookmark', icon: 'bookmarkAdd', key: 'Mod+B', action: () => sidebar.addBookmark() },
    { label: 'Checksums of selection', icon: 'hash', action: () => { openSidebarTab('checksums'); sidebar.computeHashes('selection'); }, disabled: !hasSel },
    { label: 'Bitwise operation…', icon: 'binary', action: () => tools.bitwiseDialog() },
    { label: 'Fill & insert bytes…', icon: 'fill', action: tools.fillDialog },
    { label: 'Export code snippet…', icon: 'code', action: () => tools.snippetDialog() },
    { label: 'Save selection as…', action: saveSelection, disabled: !hasSel },
    '-',
    { label: 'Select all', key: 'Mod+A', action: selectAll },
    { label: 'Go to offset…', icon: 'goto', key: 'Mod+G', action: tools.gotoDialog },
  ], x, y);
});

// ─── Layout toggles ───────────────────────────────────────────────────────────

function openSidebarTab(tab) {
  sidebar.show(tab);
  if (isMobile()) { document.body.classList.remove('insp-open'); document.body.classList.add('side-open'); updateToolbar(); }
}

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'structure');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'structure'); else sidebar.show(null);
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
  viewer?.main && (viewer.main.marksKey = null, viewer.render());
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
    const mv = ev => { const w = Math.max(190, Math.min(520, start + ev.clientX - sx)); document.documentElement.style.setProperty('--side-w', `${w}px`); };
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); emit('layout'); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();

// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Editing', [['0–9 A–F', 'Type hex digits (hex column)'], ['Tab', 'Switch between hex and text column'], ['Insert', 'Insert / overwrite'], ['Delete', 'Delete selection or byte'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Mod+C', 'Copy'], ['Mod+X', 'Cut'], ['Mod+V', 'Paste'], ['Mod+A', 'Select all'], ['Mod+B', 'Add bookmark']]],
    ['Moving', [['←↑→↓', 'Move the cursor'], ['Shift+←↑→↓', 'Extend the selection'], ['PageUp', 'Page up'], ['PageDown', 'Page down'], ['Home', 'Start of row'], ['End', 'End of row'], ['Mod+Home', 'Start of file'], ['Mod+End', 'End of file'], ['Mod+G', 'Go to offset']]],
    ['Tools', [['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as'], ['Mod+F', 'Find'], ['Mod+H', 'Replace'], ['F3', 'Find next'], ['Shift+F3', 'Find previous'], ['F7', 'Next difference'], ['Mod+=', 'Zoom in'], ['Mod+-', 'Zoom out'], ['F4', 'Sidebar'], ['F6', 'Data inspector']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 760, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', /Mod|Shift|Delete/.test(k) && !k.includes('←') ? keyLabel(k) : k.replace('Shift+', isMac ? '⇧' : `${t('Shift')}+`))), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About Hex Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', APP_NAME),
      el('p', t('A hex editor that runs entirely in your browser. Files are opened, edited and saved on this computer and are never uploaded anywhere.')),
      el('p.muted', t('Large files are read in small pieces as you scroll, so even multi-gigabyte files open instantly. Works offline once loaded.'))),
  });
}

// ─── Start screen & recent files ──────────────────────────────────────────────

let recentCache = [];

function recentMenuItems() {
  return recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'fileBin', action: () => openRecent(r) }));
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

/** A small "byte map" picture of the first 4 KB, used as the recent-file thumbnail. */
async function makeThumb(doc, id) {
  try {
    const bytes = await doc.read(0, 4096);
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    const img = g.createImageData(64, 64);
    for (let i = 0; i < 4096; i++) {
      const b = bytes[i];
      const [r, gg, bl] = b === undefined ? [240, 240, 244] : b === 0 ? [30, 33, 40] : b === 0xFF ? [250, 250, 250] : b >= 0x20 && b < 0x7F ? [5 + b, 150, 105 + (b >> 2)] : [220, 120 + (b >> 2), 40];
      img.data.set([r, gg, bl, 255], i * 4);
    }
    g.putImageData(img, 0, 0);
    await recent.setThumb(id, c.toDataURL('image/png'), null);
  } catch { /* ignore */ }
}

async function renderStartIfVisible() {
  recentCache = await recent.list();
  if (!state.active) renderStart();
}

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), drafts.section()]);
  recentCache = list;
  const start = $('#start');
  if (state.active) return;
  const card = (ic, title, desc, fn) => el('button.start-card', { onclick: fn },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.slice(0, 12).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '', class: 'pixel' }) : el('span', { html: icon('fileBin', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', [formatBytes(r.size || 0), new Date(r.date).toLocaleDateString()].join(' · ')),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP_NAME), el('p', t('View and edit any file byte by byte. Everything happens on your computer; nothing is uploaded.')))),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('open', 34) }),
      el('div.sd-title', t('Drop any file here')),
      el('div.sd-sub', t('or')),
      el('button.btn.primary.lg', { onclick: openDialog }, t('Open a file…')),
      el('div.sd-keys', keyLabel('Mod+O')),
      el('div.sd-privacy', el('span', { html: icon('shield', 14) }), t('Offline · private: files never leave this device. Even huge files open instantly.'))),
    lost,
    el('div.start-grid',
      card('open', 'Open binary file', 'Any size, opened instantly and read as you scroll', openDialog),
      card('filePlus', 'New blank file', 'Choose a size and a fill byte', tools.newFileDialog),
      card('replace', 'Find & replace bytes', 'Hex patterns with ?? wildcards, or text', () => withDoc(() => sidebar.focusSearch(undefined))),
      card('compare', 'Compare two files', 'Byte-by-byte differences, jump from one to the next', tools.compareDialog),
      card('hash', 'Checksums & hashes', 'CRC32, MD5, SHA-1 and SHA-256', () => withDoc(() => { openSidebarTab('checksums'); sidebar.computeHashes('file'); })),
      card('code', 'Export code snippet', 'C array, Python bytes, JavaScript, Base64, hex dump', () => withDoc(() => tools.snippetDialog())),
      card('binary', 'Bitwise & fill', 'XOR, AND, OR, NOT, shift, fill a range', () => withDoc(() => tools.bitwiseDialog())),
      card('chip', 'Intel HEX & S-Record', 'Decode firmware files or export them', () => tools.importRecordsDialog())),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent files')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
  ));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = t('Drop to open in a new tab'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0; document.body.classList.remove('dragging-files');
    const files = [...e.dataTransfer.files];
    const handles = [];
    for (const item of e.dataTransfer.items || []) {
      try { handles.push(item.getAsFileSystemHandle ? await item.getAsFileSystemHandle() : null); } catch { handles.push(null); }
    }
    openFiles(files, handles.length === files.length ? handles : []);
  });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isHexInput = n => n?.classList?.contains('hx-input');
const isTyping = n => n && !isHexInput(n) && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase();
  const typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show')) return;

  if (mod && !e.altKey) {
    const handled = {
      o: () => openDialog(),
      s: () => (e.shiftKey ? saveAs() : save()),
      f: () => state.active && sidebar.focusSearch(),
      h: () => state.active && sidebar.focusSearch(undefined, true),
      g: () => state.active && tools.gotoDialog(),
      b: () => state.active && sidebar.addBookmark(),
      '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1), 0: () => viewer.zoomTo(1),
      w: () => isMac && state.active && closeDoc(state.active),
    }[k];
    if (handled && !(typing && ['=', '+', '-', '0', 'b', 'g'].includes(k))) { e.preventDefault(); handled(); return; }
    if (!typing && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (!typing && k === 'y') { e.preventDefault(); redo(); return; }
    if (!typing && k === 'a' && state.active) { e.preventDefault(); selectAll(); return; }
  }
  if (mod && e.altKey && (k === 'n' || e.code === 'KeyN')) { e.preventDefault(); tools.newFileDialog(); return; }
  if (e.key === 'F3' && state.active) { e.preventDefault(); sidebar.step(e.shiftKey ? -1 : 1); return; }
  if (e.key === 'F7' && viewer.compare) { e.preventDefault(); nextDiff(e.shiftKey ? -1 : 1); return; }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (!isMac && e.ctrlKey && e.key === 'F4' && state.active) { e.preventDefault(); closeDoc(state.active); return; }
  if (typing || !state.active) { if (e.key === '?' && !typing) showShortcuts(); return; }

  // Grid keys
  if (e.key === 'Escape') { const d = viewer.doc; if (d?.sel) { viewer.focusGrid.setCursor(d.cursor); } closeSheets(); return; }
  if (e.key === 'Insert') { e.preventDefault(); toggleMode(); return; }
  if (e.key === 'Tab' && !mod) { e.preventDefault(); viewer.togglePane(); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); viewer.deleteKey(e.key === 'Backspace'); return; }
  if (viewer.navigate(e, mod)) { viewer.refocus(); return; }
  if (mod || e.altKey) return;
  // Typed characters when focus is elsewhere (toolbar, body): send them to the grid
  if (!isHexInput(e.target) && e.key.length === 1) {
    if (e.key === '?' && viewer.doc.pane === 'hex') { showShortcuts(); return; }
    e.preventDefault();
    viewer.typeText(e.key);
    viewer.refocus();
  }
});

// Clipboard (works without permission prompts)
document.addEventListener('copy', e => {
  if (!isHexInput(e.target) && !(e.target === document.body && state.active)) return;
  const doc = viewer.doc;
  if (!doc?.size) return;
  const r = doc.range();
  if (r.end - r.start > COPY_LIMIT) { e.preventDefault(); toast(t('The selection is too large to copy ({size}). Use "Save selection as…" instead.', { size: formatBytes(r.end - r.start) }), { kind: 'warn' }); return; }
  const { bytes } = doc.peek(r.start, r.end - r.start);
  e.preventDefault();
  e.clipboardData.setData('text/plain', doc.pane === 'text' ? ops.decodeText(bytes, doc.encoding) : ops.toHexString(bytes, ' ', view().upper));
  toastStatus(t('Copied {n} bytes', { n: bytes.length.toLocaleString() }));
});
document.addEventListener('cut', e => {
  if (!isHexInput(e.target)) return;
  const doc = viewer.doc;
  if (!doc?.sel) return;
  const { bytes } = doc.peek(doc.sel.start, doc.sel.end - doc.sel.start);
  e.preventDefault();
  e.clipboardData.setData('text/plain', doc.pane === 'text' ? ops.decodeText(bytes, doc.encoding) : ops.toHexString(bytes, ' ', view().upper));
  const { start, end } = doc.sel;
  doc.change('Cut', () => { doc.remove(start, end - start); doc.setCursor(start); });
  emit('cursor');
});
document.addEventListener('paste', e => {
  if (!isHexInput(e.target) && !(e.target === document.body && state.active)) return;
  e.preventDefault();
  pasteText(e.clipboardData?.getData('text/plain'));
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
  // On phones, jumping somewhere from the drawer closes it so the bytes are visible
  if (!isMobile()) return;
  if (e.target.closest('.s-item, .tree-row .tree-label, .bm-item .bm-body')) setTimeout(closeSheets, 120);
});
on('cursor', updateToolbar);
buildStatus();
activate(null);

// Expose for debugging and tests
window.hexStudio = { state, app, viewer, sidebar, inspector, openFile, openBlob, save, actions, tools, ops };

// The window itself never scrolls; focus moves into off-screen helpers must not shift the app.
document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);

// ─── Export button (shared title-bar button; Save as PDF and Print in every app) ───
function exportItems() {
  return [
        { label: 'Code snippet…', icon: 'code', action: () => tools.snippetDialog() },
        { label: 'Intel HEX (.hex)…', icon: 'chip', action: () => tools.exportRecordsDialog('ihex') },
        { label: 'Motorola S-Record (.srec)…', icon: 'chip', action: () => tools.exportRecordsDialog('srec') },
        { label: 'Hex dump (.txt)…', icon: 'fileText', action: () => tools.snippetDialog('dump') },];
}
const PDF_DUMP_LIMIT = 64 * 1024;
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: { file: () => ({ name: state.active.name, make: () => ({ blob: state.active.toBlob(), name: state.active.name }) }) },
  enabled: () => !!state.active,
  items: exportItems,
  pages: async () => {
    const doc = state.active;
    // The selection, or the start of the file: a hex dump needs about one A4 page per kilobyte.
    const sel = doc.sel;
    const start = sel ? sel.start : 0;
    const end = Math.min(sel ? sel.end : doc.size, start + PDF_DUMP_LIMIT);
    const bytes = await doc.read(start, end - start);
    let text = ops.hexDump(bytes, { offset: start });
    if ((sel ? sel.end : doc.size) > end) text += '\n\n' + t('Only the first {n} are included.', { n: formatBytes(PDF_DUMP_LIMIT) });
    return { name: doc.name, text, mono: true };
  },
});

// ─── Entry pages, main page and "Open in…": ?task=<name>, with files (see shared/entry.js) ───
registerEntry({ active: () => !!state.active, tasks: { open: files => openFiles(files) } });
