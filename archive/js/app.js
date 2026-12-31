// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts, start screen and
// the actions every part of the interface calls.

import { state, emit, on, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, promptDialog, download, initTooltips, keyLabel, isMac } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, refresh as refreshExport, pdfPrintItems, openInItem } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { registerEntry } from '../../shared/entry.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { ArchiveDoc, Content, makeEntry, uid, baseOf, dirOf, joinPath } from './doc.js';
import { Viewer, formatSize, files as fileCount, items as itemCount, keyOf, DRAG } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector } from './inspector.js';
import { openViewer } from './preview.js';
import { kindOf, mimeOf } from './types.js';
import * as tools from './tools.js';
import * as ops from './ops.js';
import * as recent from './recent.js';
import { keepDrafts } from '../../shared/drafts.js';
import { notKept } from '../../shared/safety.js';
import { packDraft, unpackDraft } from './draft.js';

const APP = 'Archive Studio';
const ACCEPT = '.zip,.rar,.7z,.tar,.tgz,.gz,.xz,.txz,.bz2,.tbz2,.zst,.iso,.cab,.lzh,.lha,.arj,.cpio,.deb,.rpm,.dmg,.wim,.pkg,.msi,.cbr,.cb7,.001,.r00,.z01,.jar,.apk,.epub,.docx,.xlsx,.pptx,.odt,.ods,.odp,.cbz,.kmz,.3mf,.xpi,.ipa,.war,.vsix,.whl,.nupkg,application/zip';
const MIME = { zip: 'application/zip', tar: 'application/x-tar', tgz: 'application/gzip', '7z': 'application/x-7z-compressed' };
const num = n => n.toLocaleString(LANG);

// ─── Boot ─────────────────────────────────────────────────────────────────────

const actions = {};
const viewer = new Viewer($('#viewer'), actions);
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), viewer, actions });
const inspector = new Inspector($('#inspector'), viewer, actions);

const app = { viewer, sidebar, inspector, actions, get doc() { return state.active; }, saveFile, save };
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
mobileQuery.addEventListener('change', applyMobile);
applyMobile();
function closeSheets() {
  if (!document.body.classList.contains('side-open') && !document.body.classList.contains('insp-open')) return;
  document.body.classList.remove('side-open', 'insp-open');
  updateToolbar();
}

// ─── Documents & tabs ─────────────────────────────────────────────────────────

function activate(doc) {
  if (state.active === doc && doc) return renderChrome();
  state.active = doc; refreshExport();
  document.body.classList.toggle('has-doc', !!doc);
  document.body.classList.toggle('no-doc', !doc);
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
  $('#tabstrip').replaceChildren(...state.docs.map(doc => {
    const tab = el(`div.tab${doc === state.active ? '.on' : ''}`, { role: 'tab', title: doc.parent ? `${doc.parent.doc.name} › ${doc.name}` : doc.name },
      el('span.tab-icon', { html: icon('zip', 14) }), el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? `<span class="dot"></span>${icon('close', 12)}` : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    // Holding dragged rows over a tab brings that archive to the front.
    let hold = 0;
    tab.addEventListener('dragenter', () => { clearTimeout(hold); hold = setTimeout(() => activate(doc), 600); });
    tab.addEventListener('dragleave', () => clearTimeout(hold));
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New archive', 'data-key': 'Mod+Alt+N', 'aria-label': t('New archive'), html: icon('plus', 16), onclick: () => newArchive() }));
  document.body.classList.toggle('multi-tab', state.docs.length > 1);
}

function addDoc(doc) {
  state.docs.push(doc);
  doc.addEventListener('change', () => { if (doc === state.active) renderChrome(); });
  doc.addEventListener('saved', () => renderChrome());
  drafts.track(doc);
  activate(doc);
  return doc;
}

// Unsaved work survives a crash
const drafts = keepDrafts({
  docs: () => state.docs,
  toDraft: doc => { const d = packDraft(doc); if (!d) notKept(doc.name, 'large'); return d; },
  open: d => {
    const doc = unpackDraft(d);
    Object.assign(doc, { fileHandle: d.handle, recentId: d.recentId });
    addDoc(doc);
    if (d.data.reset) toast(t('For your safety the new password was not kept. Set it again before you save.'), { kind: 'warn', timeout: 9000 });
    return doc;
  },
  changed: () => { if (!state.active) renderStart(); },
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
  const i = state.docs.indexOf(doc);
  if (i < 0) return true;
  state.docs.splice(i, 1);
  drafts.drop(doc);
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  return true;
}

function newArchive(name = t('New archive')) {
  const used = new Set(state.docs.map(d => d.name));
  let n = `${name}.zip`;
  for (let i = 2; used.has(n); i++) n = `${name} ${i}.zip`;
  return addDoc(new ArchiveDoc(n));
}

// ─── Opening files ────────────────────────────────────────────────────────────

const isArchive = f => kindOf(f.name) === 'archive' || /\.(\d{3}|[rz]\d\d)$/i.test(f.name) || f.type === 'application/zip';

/** Opens files; the parts of a cut archive become one document. handles: Map from file to handle. */
async function openFiles(files, handles = new Map()) {
  const docs = [];
  for (const parts of ops.groupVolumes(files)) docs.push(await openFile(parts[0], { handle: parts.length === 1 ? handles.get(parts[0]) : null, parts }));
  return docs.filter(Boolean);
}
async function openFile(file, { handle = null, recentId = null, parent = null, parts = [file] } = {}) {
  try {
    const doc = await tools.busy('Opening…', o => ops.openArchive(file, o.onProgress, { parts, group: o.group }));
    doc.fileHandle = doc.origin ? null : handle; doc.source = file; doc.fileSize = file.size; doc.parent = parent;
    addDoc(doc);
    if (doc.recovered) toast(t('The archive was damaged. Recovered: {what}. Save it to get a working copy.', { what: fileCount(doc.root.count) }), { kind: 'warn', timeout: 9000 });
    if (doc.recovered) { doc.saved = -1; drafts.soon(doc); renderChrome(); }
    if (!parent && parts.length === 1) recent.remember({ id: recentId || uid('r'), name: file.name, size: file.size, handle, bytes: handle || file.size > 12e6 ? null : new Uint8Array(await file.arrayBuffer()) }).then(id => { doc.recentId = id; });
    return doc;
  } catch (err) {
    if (err.code === 'cancelled') return null;
    const name = file.name, msg = err.code === 'split' ? t('“{name}” is one part of a split archive. Select all its parts and open them together.', { name })
      : ['worker', 'memory'].includes(err.code) ? tools.explain(err)
      : err.code === 'format' ? t('“{name}” is not an archive this app can read. It opens ZIP, RAR, 7z, TAR, ISO and many more.', { name }) : t('"{name}" could not be opened. The file may be damaged.', { name });
    if (!err.code) console.warn(err);
    toast(msg, { kind: 'error', timeout: 7000 });
    return null;
  }
}

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true });
      const files = new Map();
      for (const h of handles) files.set(await h.getFile(), h);
      return await openFiles([...files.keys()], files);
    } catch (err) { if (err.name === 'AbortError') return []; }
  }
  return openFiles(await tools.pick({ accept: isMac ? '' : ACCEPT, multiple: true }));
}

/** An archive inside the archive opens in its own tab and saves back into this one. */
async function openNested(doc, entry) {
  const known = state.docs.find(d => d.parent?.doc === doc && d.parent.id === entry.id);
  if (known) { activate(known); return known; }
  try {
    const data = await tools.busy('Opening…', o => entry.content.data(o));
    return await openFile(new File([data], baseOf(entry.path), { lastModified: entry.mtime }), { parent: { doc, id: entry.id } });
  } catch (err) { tools.fail(err); return null; }
}

// ─── Saving ───────────────────────────────────────────────────────────────────

const packDoc = (doc, o) => ops.pack(doc.entries, { format: doc.format, level: doc.level, comment: doc.comment, name: doc.name, hideNames: doc.hideNames, ...o });
const saveName = doc => ops.archiveName(doc.name, doc.format);
const parentEntry = doc => (doc.parent && state.docs.includes(doc.parent.doc) ? doc.parent.doc.byId(doc.parent.id) : null);

async function save() {
  const doc = state.active;
  if (!doc) return false;
  const inside = parentEntry(doc);
  if (inside) {
    try {
      const r = await tools.busy('Saving…', o => packDoc(doc, o));
      // A RAR inside becomes a ZIP, so its ending changes with it.
      const up = doc.parent.doc, name = saveName(doc), path = name === baseOf(inside.path) || !doc.origin ? inside.path : up.freePath(joinPath(dirOf(inside.path), name));
      up.change('Update archive', d => d.replace(inside, { path, rawName: null, content: Content.plain(r.blob), mtime: Date.now() }));
      await ops.adopt(r, doc.format, null); settle(doc, name); doc.markSaved();
      toast(t('Saved into “{name}”. Save that archive as well.', { name: doc.parent.doc.name }), { kind: 'success' });
      return true;
    } catch (err) { tools.fail(err); return false; }
  }
  return doc.fileHandle?.createWritable && baseOf(doc.fileHandle.name) === saveName(doc) ? saveTo(doc, doc.fileHandle) : saveAs();
}

async function saveAs() {
  const doc = state.active;
  if (!doc) return false;
  const name = saveName(doc);
  if (window.showSaveFilePicker) {
    try {
      const ext = `.${name.split('.').pop()}`, handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: ext.slice(1).toUpperCase(), accept: { [MIME[doc.format]]: [ext] } }] });
      return await saveTo(doc, handle);
    } catch (err) { if (err.name === 'AbortError') return false; console.warn(err); }
  }
  try {
    const r = await tools.busy('Saving…', o => packDoc(doc, o));
    download(r.blob, name);
    await ops.adopt(r, doc.format, null);
    done(doc, name, r.blob.size, null, r.blob);
    return true;
  } catch (err) { tools.fail(err); return false; }
}

async function saveTo(doc, handle) {
  try {
    const { r, file } = await tools.busy('Saving…', async o => {
      const r = await packDoc(doc, o);
      await release(doc, handle);
      const w = await handle.createWritable();
      try { await w.write(r.blob); await w.close(); } catch (err) { await w.abort?.().catch(() => {}); throw err; }
      return { r, file: await handle.getFile() };
    });
    await ops.adopt(r, doc.format, file);
    doc.fileHandle = handle; doc.source = file; doc.parent = null;
    done(doc, handle.name, file.size, handle);
    toast(t('Saved'), { kind: 'success', timeout: 1600 });
    return true;
  } catch (err) { tools.fail(err); return false; }
}
const settle = (doc, name) => { doc.name = name; doc.origin = null; doc.solid = false; };
function done(doc, name, size, handle, blob) {
  settle(doc, name); doc.fileSize = size; doc.recovered = false; doc.markSaved();
  if (doc === state.active) { viewer.refresh(); sidebar.render(); }
  if (handle || size <= 12e6) (async () => recent.remember({ id: doc.recentId || uid('r'), name, size, handle, bytes: handle ? null : new Uint8Array(await blob.arrayBuffer()) }))().then(id => { doc.recentId = id; });
}

/** Before a file is overwritten: files that only undo or another tab still need are copied out of it. */
async function release(doc, handle) {
  const roots = new Set();
  for (const d of state.docs) if (d === doc || (d.fileHandle && await d.fileHandle.isSameEntry?.(handle))) roots.add(d.source);
  roots.delete(undefined);
  if (!roots.size) return;
  const now = new Set(doc.entries.map(e => e.content));
  const others = lists => { const s = new Set(); for (const l of lists) for (const e of l) if (e.content && roots.has(e.content.root) && !now.has(e.content)) s.add(e.content); return s; };
  const live = others([...state.docs.filter(d => d !== doc).flatMap(d => [d.entries, ...d.past.map(x => x.entries), ...d.future.map(x => x.entries)]), clip?.entries || []]);
  const old = others([...doc.past, ...doc.future].map(x => x.entries));
  if ([...old].reduce((s, c) => s + c.csize, 0) > 300e6) { doc.past = []; doc.future = []; old.clear(); }
  await ops.detach([...new Set([...live, ...old])]);
}

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveFile(data, name, mime = 'application/octet-stream') {
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  if (window.showSaveFilePicker) {
    try {
      const typed = ext && mime !== 'application/octet-stream', handle = await showSaveFilePicker({ suggestedName: name, ...(typed ? { types: [{ description: ext.toUpperCase(), accept: { [mime]: [`.${ext}`] } }] } : {}) });
      const w = await handle.createWritable();
      await w.write(data); await w.close();
      toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' });
      return handle;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    }
  }
  download(new Blob([data], { type: mime }), name);
  return null;
}

// ─── Adding ───────────────────────────────────────────────────────────────────

/** items: [{ path, file } | { path, dir }] */
async function addItems(items, { folder = state.active?.cwd || '', label = 'Add files' } = {}) {
  const all = items.length;
  items = items.filter(i => !ops.isJunk(i));
  if (!items.length) return false;
  const doc = state.active || newArchive(items[0].dir || items[0].path.includes('/') ? items[0].path.split('/')[0] : items.length === 1 ? items[0].path.replace(/(.)\.[^.]*$/, '$1') : undefined);
  const ok = await addEntries(doc, ops.newEntries(items, folder, doc.lock), label);
  if (ok && all > items.length) toast(t('Hidden system files left out: {n}', { n: num(all - items.length) }), { timeout: 4000 });
  return ok;
}
/** Returns the entries that went in (skipped ones are missing), or false when cancelled. */
async function addEntries(doc, entries, label) {
  const n = ops.clashes(doc, entries), onClash = n ? await tools.clashDialog(n) : 'keep';
  if (!onClash) return false;
  const added = doc.change(label, d => ops.merge(d, entries, onClash));
  viewer.clearSearch();
  const cwd = doc.cwd, start = cwd ? `${cwd}/` : '', keys = new Set();
  for (const e of added) if (e.path.startsWith(start)) { const rest = e.path.slice(start.length), i = rest.indexOf('/'); keys.add(i < 0 ? (e.dir ? `d:${e.path}` : `f:${e.id}`) : `d:${start}${rest.slice(0, i)}`); }
  viewer.reveal([...keys]);
  status(t('Added: {what}', { what: fileCount(added.filter(e => !e.dir).length) }));
  return added;
}

// ─── Actions ──────────────────────────────────────────────────────────────────

/** Entries of the selected rows, with everything inside selected folders. */
const entriesOf = nodes => { const d = state.active, s = new Set(); for (const n of nodes) if (n.dir) d.inside(n.path).forEach(e => s.add(e)); else s.add(n.entry); return d.entries.filter(e => s.has(e)); };
const selected = () => entriesOf(viewer.selected);
const within = (p, dir) => p === dir || p.startsWith(`${dir}/`);

Object.assign(actions, {
  explain: tools.explain, closeSheets,
  openRow(n) {
    if (n.dir) { viewer.open(n.path); return; }
    const d = state.active, e = n.entry;
    if (kindOf(e.path) === 'archive' && e.content.readable) { openNested(d, e); return; }
    if (!e.content.readable) { toast(tools.explain({ code: 'method' }), { kind: 'warn', timeout: 5000 }); return; }
    openViewer(d, viewer.rows.filter(r => !r.dir && r.entry.content.readable && (r === n || kindOf(r.path) !== 'archive')).map(r => r.entry), e, { extract: list => tools.extract(d, list, dirOf(list[0].path)), explain: tools.explain });
  },
  async addFiles() { const files = await tools.pick({ multiple: true }); if (files.length) return addItems(ops.fromFileList(files)); return false; },
  async addFolder() { const items = await tools.pickFolder(); if (items?.length) return addItems(items, { label: 'Add folder' }); return false; },
  async newFolder(at = state.active?.cwd) {
    const d = state.active; if (!d) return;
    const name = validName(await promptDialog('New folder', 'Name', t('New folder')));
    if (!name) return;
    const path = d.freePath(joinPath(at, name));
    d.change('New folder', x => x.add([makeEntry({ path, dir: true })]));
    viewer.reveal([`d:${path}`]);
  },
  async newText() {
    const d = state.active; if (!d) return;
    const name = validName(await promptDialog('New text file', 'Name', t('Notes.txt')));
    if (!name) return;
    const path = d.freePath(joinPath(d.cwd, name)), e = makeEntry({ path, content: Content.plain(new Blob([])), lock: d.lock });
    d.change('New text file', x => x.add([e]));
    viewer.reveal([`f:${e.id}`]);
    openViewer(d, [e], e, { extract: list => tools.extract(d, list, dirOf(list[0].path)), explain: tools.explain });
  },
  rename(n = viewer.selected[0]) { if (n) viewer.rename(n); },
  renameTo(n, name) {
    const d = state.active, path = joinPath(dirOf(n.path), name);
    if (!validName(name)) return;
    if (d.entries.some(e => e.path === path || e.path.startsWith(`${path}/`))) { toast(t('“{name}” already exists here.', { name }), { kind: 'warn' }); return; }
    if (n.dir) {
      const list = d.inside(n.path), cwd = d.cwd;
      d.change('Rename', x => { x.repath(new Set(list.map(e => e.id)), p => path + p.slice(n.path.length)); });
      if (within(cwd, n.path)) d.cwd = path + cwd.slice(n.path.length);
      viewer.refresh(); viewer.reveal([`d:${path}`]);
    } else { d.change('Rename', x => { x.repath(new Set([n.entry.id]), () => path); }); viewer.reveal([`f:${n.entry.id}`]); }
  },
  async replaceFile(e) {
    const [f] = await tools.pick(); if (!f) return;
    state.active.change('Replace file', d => d.replace(e, { content: Content.plain(f), mtime: f.lastModified }));
  },
  deleteSelected() {
    const d = state.active, list = selected(), nodes = viewer.selected;
    if (!nodes.length) return;
    d.change('Delete', x => x.remove(new Set(list.map(e => e.id)), nodes.filter(n => n.dir).map(n => n.path)));
    toast(t('Deleted: {what}', { what: itemCount(nodes.length) }), { timeout: 4000, action: { label: t('Undo'), run: () => { if (state.active === d) undo(); } } });
  },
  deleteFolder(n) { const d = state.active; d.change('Delete', x => x.remove(new Set(x.inside(n.path).map(e => e.id)), [n.path])); },

  canMoveTo(dest) { const s = viewer.selected; return s.length > 0 && s.every(n => dirOf(n.path) !== dest && !(n.dir && within(dest, n.path))); },
  moveTo(dest) {
    const d = state.active, nodes = viewer.selected.filter(n => dirOf(n.path) !== dest && !(n.dir && within(dest, n.path)));
    if (!nodes.length) return;
    const to = new Map(), moving = new Set();
    for (const n of nodes) for (const e of n.dir ? d.inside(n.path) : [n.entry]) if (!moving.has(e.id)) { moving.add(e.id); to.set(e.id, joinPath(dest, dirOf(n.path) ? e.path.slice(dirOf(n.path).length + 1) : e.path)); }
    d.change('Move', x => {
      const taken = new Set(x.entries.filter(e => !moving.has(e.id) && !e.dir).map(e => e.path)), left = [];
      for (const e of x.entries) if (moving.has(e.id) && !e.dir) { const p = x.freePath(to.get(e.id), taken); taken.add(p); to.set(e.id, p); left.push(dirOf(e.path)); }
      x.entries = x.entries.map(e => (moving.has(e.id) ? Object.freeze({ ...e, path: to.get(e.id), rawName: null }) : e));
      const dirs = new Set(); x.entries = x.entries.filter(e => !e.dir || (!dirs.has(e.path) && dirs.add(e.path)));
      x.keepFolders(left.filter(p => !nodes.some(n => n.dir && within(p, n.path))).concat(nodes.map(n => dirOf(n.path))));
    });
    status(t('Moved: {what}', { what: itemCount(nodes.length) }));
  },
  async moveDialog() { const s = viewer.selected; if (!s.length) return; const to = await tools.moveDialog(state.active, s.length, p => actions.canMoveTo(p)); if (to !== null) actions.moveTo(to); },

  extract: list => tools.extract(state.active, list, dirOf(list[0].path)),
  extractSelected() { const n = viewer.selected; return n.length ? tools.extract(state.active, selected(), n.length === 1 ? dirOf(n[0].path) : state.active.cwd) : actions.extractAll(); },
  extractAll: () => tools.extract(state.active, state.active.entries),
  toNewArchive() {
    const from = state.active, list = selected(), cwd = from.cwd, only = viewer.selected.length === 1 ? viewer.selected[0].name : null;
    if (!list.length) return;
    const d = newArchive(only ? only.replace(/(.)\.[^.]*$/, '$1') : undefined);
    d.change('Add files', x => { x.lock = from.lock; x.add(list.map(e => makeEntry({ ...e, id: uid(), path: cwd && within(e.path, cwd) && e.path !== cwd ? e.path.slice(cwd.length + 1) : e.path }))); });
  },

  password: () => tools.setPassword(state.active),
  removePassword: () => tools.removePassword(state.active),
  unlock: content => tools.unlock(state.active, content),
  setEncoding(v) { const d = state.active; d.encoding = v; d.change('File names', x => { x.entries = ops.renamed(x.entries, v); }); },
  fix(i) { state.active.change('Tidy up', d => ops.repairPaths(d, i.id, i.ids)); },
  async testArchive() {
    const d = state.active, version = d.version;
    try {
      if (!(await tools.unlock(d))) return;
      const r = await tools.busy('Testing…', o => ops.testAll(d, o));
      d.tested = { ...r, version }; emit('tested');
      if (r.bad.length) { sidebar.show('check'); toast(t('Damaged or unreadable: {what}', { what: fileCount(r.bad.length) }), { kind: 'error', timeout: 6000 }); } else toast(t('Everything is intact: {what}', { what: fileCount(r.ok) }), { kind: 'success' });
    } catch (err) { tools.fail(err); }
  },

  isCut: n => !!clip?.cut && clip.doc === state.active && (n.dir ? clip.dirs.has(n.path) : clip.ids.has(n.entry.id)),
  rowMenu(x, y) {
    const s = viewer.selected, one = s.length === 1 ? s[0] : null;
    if (!s.length) {
      showMenu([{ label: 'Add files…', icon: 'filePlus', action: () => actions.addFiles() }, { label: 'Add a folder…', icon: 'folderPlus', action: () => actions.addFolder() }, '-', { label: 'New folder', icon: 'folder', action: () => actions.newFolder() }, { label: 'New text file…', icon: 'fileText', action: () => actions.newText() }, '-', { label: 'Paste', key: 'Mod+V', action: paste, disabled: !clip }, { label: 'Select all', key: 'Mod+A', action: () => viewer.selectAll() }], x, y);
      return;
    }
    const file = one && !one.dir ? one.entry : null, text = file && kindOf(file.path) === 'text';
    showMenu([
      { label: text ? 'View and edit' : 'Open', icon: one?.dir ? 'folderOpen' : text ? 'editText' : 'eye', key: 'Enter', action: () => actions.openRow(one), disabled: !one },
      ...(state.query && one ? [{ label: 'Show in its folder', icon: 'folderOpen', action: () => (one.dir ? (viewer.open(dirOf(one.path)), viewer.reveal([keyOf(one)])) : viewer.showEntries([file.id])) }] : []),
      ...(file ? [openInItem()] : []),
      { label: 'Extract…', icon: 'download', key: 'Mod+E', action: () => actions.extractSelected() },
      { label: 'Put into a new ZIP', icon: 'zip', action: () => actions.toNewArchive() },
      '-',
      { label: 'Cut', key: 'Mod+X', action: () => copy(true) }, { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copy() }, { label: 'Paste', key: 'Mod+V', action: paste, disabled: !clip },
      '-',
      { label: 'Rename', icon: 'rename', key: 'F2', action: () => actions.rename(one), disabled: !one },
      { label: 'Move to…', icon: 'folderMove', action: () => actions.moveDialog() },
      ...(file ? [{ label: 'Replace…', icon: 'swap', action: () => actions.replaceFile(file) }] : []),
      '-',
      { label: 'Delete', icon: 'trash', key: 'Delete', action: () => actions.deleteSelected() },
    ], x, y);
  },
  folderMenu(n, x, y) {
    const d = state.active;
    showMenu([
      { label: 'Open', icon: 'folderOpen', action: () => viewer.open(n.path) },
      { label: 'Extract…', icon: 'download', action: () => tools.extract(d, n.path ? d.inside(n.path) : d.entries, dirOf(n.path)) },
      { label: 'New folder', icon: 'folderPlus', action: () => actions.newFolder(n.path) },
      ...(n.path ? ['-', { label: 'Rename', icon: 'rename', action: () => { viewer.open(dirOf(n.path)); viewer.reveal([`d:${n.path}`]); viewer.rename(viewer.selected[0]); } }, { label: 'Delete', icon: 'trash', action: () => actions.deleteFolder(n) }] : []),
    ], x, y);
  },
});
/** Names must not contain a slash, which would create folders. */
function validName(name) {
  const v = name?.trim();
  if (!v) return null;
  if (/[/\\]/.test(v) || v === '.' || v === '..') { toast(t('A name cannot contain / or \\.'), { kind: 'warn' }); return null; }
  return v;
}

// ─── Clipboard ────────────────────────────────────────────────────────────────

let clip = null;                                        // { doc, entries, base, cut, ids, dirs }
function copy(cut = false) {
  const nodes = viewer.selected, d = state.active;
  if (!nodes.length) return;
  const entries = entriesOf(nodes);
  clip = { doc: d, entries, cut, ids: new Set(entries.map(e => e.id)), dirs: new Set(nodes.filter(n => n.dir).map(n => n.path)), base: new Map(entries.map(e => { const n = nodes.find(x => (x.dir ? within(e.path, x.path) : x.entry === e)); return [e.id, dirOf(n.path)]; })) };
  viewer.draw(true);
  status(t(cut ? 'Cut' : 'Copied'));
}
async function paste() {
  const d = state.active;
  if (!d || !clip) return;
  const { doc: from, entries, base, cut, dirs } = clip;
  if (cut && from === d) {
    const nodes = [...clip.dirs].map(p => `d:${p}`).concat(entries.filter(e => !e.dir && ![...clip.dirs].some(p => within(e.path, p))).map(e => `f:${e.id}`)), dest = d.cwd;
    clip = null;
    viewer.open(dirOf(nodes[0].startsWith('d:') ? nodes[0].slice(2) : d.byId(nodes[0].slice(2))?.path || ''));
    viewer.reveal(nodes);
    if (actions.canMoveTo(dest)) actions.moveTo(dest);
    viewer.open(dest); viewer.reveal(nodes.map(k => (k.startsWith('d:') ? `d:${joinPath(dest, baseOf(k.slice(2)))}` : k)));
    return;
  }
  const into = entries.map(e => makeEntry({ ...e, id: uid(), path: joinPath(d.cwd, base.get(e.id) ? e.path.slice(base.get(e.id).length + 1) : e.path), lock: e.dir ? null : from === d ? e.lock : d.lock }));
  // A copy next to its original gets a new name without asking.
  const beside = from === d && [...base.values()].every(b => b === d.cwd);
  if (beside) { const added = d.change('Paste', x => { const top = new Map(); const list = into.map(e => { const rest = d.cwd ? e.path.slice(d.cwd.length + 1) : e.path, [first] = rest.split('/'), key = joinPath(d.cwd, first); if (!top.has(key)) top.set(key, x.freePath(key)); return Object.freeze({ ...e, path: top.get(key) + e.path.slice(key.length) }); }); x.add(list); return [...top.values()]; }); viewer.reveal(viewer.rows.filter(r => added.includes(r.path)).map(keyOf)); return; }
  const added = await addEntries(d, into, 'Paste');
  if (!added || !cut) return;
  // Files that were skipped stay where they are, with the folders around them.
  const arrived = new Set(added.map(e => e.id)), stay = entries.filter((e, i) => !e.dir && !arrived.has(into[i].id)), holds = p => stay.some(e => within(e.path, p));
  const leave = entries.filter(e => (e.dir ? !holds(e.path) : !stay.includes(e))), folders = new Set(dirs);
  for (const e of leave) for (let p = dirOf(e.path); [...dirs].some(x => within(p, x)); p = dirOf(p)) folders.add(p);
  if (leave.length) from.change('Move', x => x.remove(new Set(leave.map(e => e.id)), [...folders].filter(p => !holds(p))));
  clip = null;
}

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() { const label = state.active?.undo(); if (label) status(t('Undo: {what}', { what: t(label) })); }
function redo() { const label = state.active?.redo(); if (label) status(t('Redo: {what}', { what: t(label) })); }

let statusTimer = 0;
function status(text) {
  const s = $('#statusMsg');
  if (!s) return;
  s.textContent = text; s.classList.add('show');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => s.classList.remove('show'), 2500);
}

// ─── Menus ────────────────────────────────────────────────────────────────────

const noDoc = () => !state.active, noSel = () => !state.active || !state.sel.size, notOne = () => !state.active || state.sel.size !== 1;

function exportItems() {
  const d = state.active;
  return [
    { label: 'Extract all…', icon: 'download', action: () => actions.extractAll(), disabled: noDoc },
    '-',
    { label: 'ZIP with options…', icon: 'zip', action: () => tools.exportZip(d), disabled: noDoc },
    { label: '7z with options…', icon: 'compress', action: () => tools.exportZip(d, '7z'), disabled: noDoc },
    { label: 'TAR.GZ', raw: true, icon: 'convert', action: () => tools.exportAs(d, 'tgz'), disabled: noDoc },
    { label: 'TAR', raw: true, action: () => tools.exportAs(d, 'tar'), disabled: noDoc },
    { label: 'Several smaller ZIPs…', icon: 'split', action: () => tools.splitTool(d), disabled: noDoc },
    '-',
    { label: 'List of files (CSV)', icon: 'fileText', action: () => tools.exportList(d), disabled: noDoc },
  ];
}
function menus() {
  return [
    ['File', [
      { label: 'New archive', icon: 'filePlus', key: 'Mod+Alt+N', action: () => newArchive() },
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
      { label: 'Cut', key: 'Mod+X', action: () => copy(true), disabled: noSel }, { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copy(), disabled: noSel }, { label: 'Paste', key: 'Mod+V', action: paste, disabled: () => !clip || noDoc() },
      { label: 'Select all', key: 'Mod+A', action: () => viewer.selectAll(), disabled: noDoc },
      '-',
      { label: 'Rename', icon: 'rename', key: 'F2', action: () => actions.rename(), disabled: notOne }, { label: 'Move to…', icon: 'folderMove', action: () => actions.moveDialog(), disabled: noSel }, { label: 'Delete', icon: 'trash', key: 'Delete', action: () => actions.deleteSelected(), disabled: noSel },
      '-',
      { label: 'Search', icon: 'search', key: 'Mod+F', action: focusSearch, disabled: noDoc },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      ...[['name', 'Name'], ['size', 'Size'], ['type', 'Type'], ['mtime', 'Modified']].map(([id, label]) => ({ label: t('Sort by: {what}', { what: t(label) }), raw: true, checked: () => viewer.sort.by === id, action: () => viewer.sortBy(id), disabled: noDoc })),
      '-',
      { label: 'Up one folder', icon: 'folderUp', key: 'Alt+↑', action: () => viewer.goUp(), disabled: () => !state.active?.cwd },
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
    ['Archive', [
      { label: 'Add files…', icon: 'filePlus', key: 'Insert', action: () => actions.addFiles(), disabled: noDoc },
      { label: 'Add a folder…', icon: 'folderPlus', action: () => actions.addFolder(), disabled: noDoc },
      { label: 'New folder', icon: 'folder', key: 'Mod+Shift+N', action: () => actions.newFolder(), disabled: noDoc },
      { label: 'New text file…', icon: 'fileText', action: () => actions.newText(), disabled: noDoc },
      '-',
      { label: 'Extract selected…', icon: 'download', key: 'Mod+E', action: () => actions.extractSelected(), disabled: noSel },
      { label: 'Extract all…', action: () => actions.extractAll(), disabled: noDoc },
      '-',
      { label: 'Password…', icon: 'lock', action: () => actions.password(), disabled: noDoc },
      { label: 'Test all files', icon: 'verified', action: () => actions.testArchive(), disabled: noDoc },
      { label: 'Remove hidden system files', icon: 'broom', action: cleanJunk, disabled: () => !state.active?.entries.some(ops.isJunk) },
      { label: 'Split into several ZIPs…', icon: 'split', action: () => tools.splitTool(state.active), disabled: noDoc },
      '-',
      { label: 'Compression for new files', icon: 'compress', disabled: noDoc, submenu: [[1, 'Fast'], [6, 'Normal'], [9, 'Smallest file'], [0, 'No compression']].map(([v, label]) => ({ label, checked: () => state.active?.level === v, action: () => { state.active.level = v; } })) },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Archive Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}
function focusSearch() { viewer.search.focus(); viewer.search.select(); }
function cleanJunk() {
  const d = state.active, ids = d.entries.filter(ops.isJunk).map(e => e.id);
  if (!ids.length) { toast(t('This archive has no hidden system files.'), { kind: 'success' }); return; }
  d.change('Tidy up', x => ops.repairPaths(x, 'junk', ids));
  toast(t('Hidden system files removed: {n}. Save to keep the change.', { n: num(ids.length) }), { kind: 'success', timeout: 6000, action: { label: t('Save'), run: () => save() } });
}

function buildMenubar() {
  const mb = $('#menuBtn');
  mb.innerHTML = icon('menu', 20);
  mb.setAttribute('aria-label', t('Menu'));
  mb.addEventListener('click', () => { closeSheets(); const r = mb.getBoundingClientRect(); showMenu(menus().map(([label, items]) => ({ label, submenu: items })), r.left, r.bottom + 2); });
  const bar = $('#menubar');
  bar.replaceChildren(...menus().map(([label], k) => {
    const b = el('button.menubar-item', { role: 'menuitem', 'data-menu-trigger': '' }, t(label));
    const open = () => {
      const r = b.getBoundingClientRect();
      bar.querySelectorAll('.open').forEach(n => n.classList.remove('open'));
      showMenu(menus()[k][1], r.left, r.bottom + 2, { onClose: () => b.classList.remove('open') });
      b.classList.add('open');
    };
    b.addEventListener('pointerdown', e => { e.preventDefault(); if (b.classList.contains('open')) { closeMenus(); return; } open(); });
    b.addEventListener('pointerenter', () => { if (bar.querySelector('.open') && !b.classList.contains('open')) open(); });
    return b;
  }));
}

// ─── Toolbar ──────────────────────────────────────────────────────────────────

const TOOLBAR = [
  { id: 'sidebar', icon: 'panelLeft', tip: 'Sidebar', run: () => toggleSidebar(), mobile: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'new', icon: 'filePlus', tip: 'New archive', key: 'Mod+Alt+N', run: () => newArchive(), always: true },
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: () => openDialog(), always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: () => save() },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { id: 'add', icon: 'fileAdd', tip: 'Add files…', run: () => actions.addFiles(), label: 'Add files' },
  { id: 'addFolder', icon: 'folderPlus', tip: 'Add a folder…', run: () => actions.addFolder(), label: 'Add folder' },
  { id: 'extract', icon: 'download', tip: 'Extract the selection, or everything', key: 'Mod+E', run: () => actions.extractSelected(), label: 'Extract' },
  '|',
  { id: 'rename', icon: 'rename', tip: 'Rename', key: 'F2', run: () => actions.rename(), one: true },
  { id: 'move', icon: 'folderMove', tip: 'Move to…', run: () => actions.moveDialog(), sel: true },
  { id: 'delete', icon: 'trash', tip: 'Delete', key: 'Delete', run: () => actions.deleteSelected(), sel: true },
  '~',
  { id: 'password', icon: 'lock', tip: 'Password…', run: () => actions.password(), label: 'Password' },
  { id: 'test', icon: 'verified', tip: 'Test all files', run: () => actions.testArchive(), label: 'Test' },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: () => toggleInspector() },
];

function buildToolbar() {
  $('#toolbar').replaceChildren(...TOOLBAR.map(item => {
    if (item === '|') return el('div.tb-sep');
    if (item === '~') return el('div.grow');
    if (item === '|m') return el('div.tb-sep.m-only.m-first');
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, 'aria-label': t(item.tip), dataset: { id: item.id, need: item.one ? 'one' : item.sel ? 'sel' : item.always ? '' : 'doc' } });
    b.innerHTML = icon(item.icon, 20);
    if (item.mobile) b.classList.add('m-only'); else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    b.addEventListener('click', () => item.run());
    return b;
  }));
  updateToolbar();
}

function updateToolbar() {
  const d = state.active, n = state.sel.size;
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const { id, need } = b.dataset;
    b.disabled = (need === 'doc' && !d) || (need === 'sel' && !(d && n)) || (need === 'one' && !(d && n === 1));
    if (id === 'undo') b.disabled = !d?.canUndo;
    if (id === 'redo') b.disabled = !d?.canRedo;
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}
on('sel', () => { updateToolbar(); renderStatus(); });
on('listed', renderStatus);

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  $('#statusbar').replaceChildren(
    el('div.sb-group.sb-info', { id: 'sbInfo' }), el('div.sb-msg', { id: 'statusMsg', role: 'status' }), el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')));
}
function renderStatus() {
  const d = state.active, info = $('#sbInfo');
  if (!info) return;
  if (!d) { info.textContent = ''; return; }
  const s = viewer.selected, sum = k => s.reduce((a, n) => a + n[k], 0);
  info.textContent = s.length ? `${t('{n} selected', { n: num(s.length) })} · ${formatSize(sum('size'))}` : `${fileCount(d.root.count)} · ${formatSize(d.root.size)}`;
}

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab);
    document.body.classList.toggle('side-open', open);
    updateToolbar();
  } else sidebar.show(document.body.classList.contains('side-collapsed') ? sidebar.tab : null);
}
function toggleInspector() {
  if (isMobile()) {
    const open = !document.body.classList.contains('insp-open');
    document.body.classList.remove('side-open');
    document.body.classList.toggle('insp-open', open);
  } else {
    document.body.classList.toggle('insp-collapsed');
    prefs('inspector', !document.body.classList.contains('insp-collapsed'));
  }
  updateToolbar();
}
function toggleFullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); }

function applyTheme(theme) {
  setTheme(theme);
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const btn = $('#themeBtn');
  if (btn) { btn.innerHTML = icon(dark ? 'sun' : 'moon', 16); btn.dataset.tip = dark ? 'Light mode' : 'Dark mode'; btn.setAttribute('aria-label', t(btn.dataset.tip)); }
  emit('theme');
}
onThemeChange(applyTheme);
$('#themeBtn').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));

// Sidebar splitter
(() => {
  const split = $('#sideSplitter'), saved = prefs('sideWidth');
  if (saved) document.documentElement.style.setProperty('--side-w', `${saved}px`);
  split.addEventListener('pointerdown', e => {
    e.preventDefault();
    split.setPointerCapture(e.pointerId);
    const panel = $('#sidePanel'), start = panel.getBoundingClientRect().width, sx = e.clientX;
    const mv = ev => document.documentElement.style.setProperty('--side-w', `${Math.max(180, Math.min(520, start + ev.clientX - sx))}px`);
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();

// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Archive', [['Mod+Alt+N', 'New archive'], ['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Insert', 'Add files'], ['Mod+Shift+N', 'New folder'], ['Mod+E', 'Extract the selection'], ['Mod+F', 'Search']]],
    ['Files', [['Enter', 'Open or view'], ['Backspace', 'Up one folder'], ['F2', 'Rename'], ['Delete', 'Delete'], ['Mod+X', 'Cut'], ['Mod+C', 'Copy'], ['Mod+V', 'Paste'], ['A–Z', 'Jump to a name']]],
    ['Editing', [['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Mod+A', 'Select all'], ['Shift', 'Hold to select a range'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 760, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', keyLabel(k))), el('dd', t(d))]))))),
  });
}
function showAbout() {
  dialog({
    title: 'About Archive Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }), el('h2', APP),
      el('p', t('Open, change and create ZIP archives entirely in your browser. Your files stay on this computer and are never uploaded.')),
      el('p.muted', t('Built with fflate and 7-Zip. Works offline once loaded.'))),
  });
}

// ─── Start screen & recent files ──────────────────────────────────────────────

let recentCache = [];
const recentMenuItems = () => recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'zip', action: () => openRecent(r) }));
const gone = () => toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });

async function openRecent(r) {
  try {
    if (r.handle) {
      if ((await r.handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
        const res = await r.handle.requestPermission?.({ mode: 'readwrite' });
        if (res !== 'granted' && (await r.handle.requestPermission?.({ mode: 'read' })) !== 'granted') return null;
      }
      return await openFile(await r.handle.getFile(), { handle: r.handle, recentId: r.id });
    }
    if (r.bytes) return await openFile(new File([r.bytes], r.name), { recentId: r.id });
    gone();
  } catch (err) { console.warn(err); gone(); }
  return null;
}

/** Start-card helpers: open an archive first, or pack loose files, then go on. */
const withArchive = then => async () => { const [d] = await openDialog(); if (d) then(d); };
async function protectFiles(chosen) {
  const files = chosen || await tools.pick({ multiple: true });
  if (!files.length) return;
  if (files.length === 1 && isArchive(files[0]) ? await openFile(files[0]) : await addItems(ops.fromFileList(files))) actions.password();
}

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), drafts.section()]);
  recentCache = list;
  if (state.active) return;
  const card = (ic, title, desc, fn, id) => el('button.start-card', { onclick: fn, dataset: { task: id } }, el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.slice(0, 12).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb', el('span', { html: icon('zip', 40) })), el('div.recent-name', r.name), el('div.recent-meta', `${formatSize(r.size)} · ${new Date(r.date).toLocaleDateString(LANG)}`),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  $('#start').replaceChildren(el('div.start-inner',
    el('div.start-hero', el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }), el('div', el('h1', APP), el('p', t('Open ZIP, RAR and 7z. Change and create archives. Everything happens on your computer; nothing is uploaded.')))),
    lost,
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('zip', 34) }), el('div.sd-title', t('Drop an archive to open it, or files to pack them')), el('div.sd-sub', t('ZIP, RAR, 7z, TAR, ISO and many more, also with a password')),
      el('div.row.center', el('button.btn.primary.lg', { onclick: openDialog }, t('Open…')), el('button.btn.lg', { onclick: () => newArchive() }, t('New archive'))),
      el('div.sd-keys', `${keyLabel('Mod+O')} · ${keyLabel('Mod+Alt+N')}`)),
    el('div.start-grid',
      card('fileAdd', 'Create a ZIP', 'Choose files and pack them', () => actions.addFiles(), 'create'),
      card('folderPlus', 'ZIP a folder', 'With everything inside it', () => actions.addFolder(), 'folder'),
      card('download', 'Extract files', 'Everything, or only the ones you need', withArchive(d => tools.extract(d, d.entries)), 'extract'),
      card('editText', 'Edit a ZIP', 'Add, rename, move and delete without unpacking', openDialog, 'edit'),
      card('lock', 'Set a password', 'Protect files with AES-256', () => protectFiles(), 'password'),
      card('unlock', 'Remove a password', 'If you know the current one', withArchive(d => (d.entries.some(e => e.lock) ? tools.removePassword(d) : toast(t('This archive has no password.')))), 'unlock'),
      card('broom', 'Clean up a ZIP', 'Remove __MACOSX and .DS_Store', withArchive(() => cleanJunk()), 'clean'),
      card('split', 'Split a ZIP', 'Several smaller ones, e.g. for email', withArchive(d => tools.splitTool(d)), 'split')),
    el('p.start-privacy', el('span', { html: icon('shield', 15) }), el('strong', t('Offline · private')), el('span.sep', '·'), t('Your files never leave this device: no upload, no account, works offline.'), checkNote()),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent archives')), el('div.grow'), el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
  ));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint'), hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files') && !e.dataTransfer.types.includes(DRAG);
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = t('Drop files to add them to this archive'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    depth = 0; document.body.classList.remove('dragging-files');
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (document.querySelector('.backdrop.show')) return;
    const files = [...e.dataTransfer.files], items = [...(e.dataTransfer.items || [])], folder = e.target.closest?.('[data-drop]')?.dataset.drop;
    // Everything must be read from the event before the first pause.
    const handles = files.length && files.every(isArchive) ? Promise.all(items.map(i => i.getAsFileSystemHandle?.().catch(() => null) ?? null)) : null, walk = ops.walkDrop(items);
    try { await dropFiles(files, (await handles) || [], await walk, folder); } catch (err) { tools.fail(err); }
  });
})();
async function dropFiles(files, handles, tree, folder) {
  const only = files.length > 0 && files.every(isArchive) && !tree.some(x => x.dir);
  const open = () => openFiles(files, new Map(files.map((f, i) => [f, handles[i]?.kind === 'file' ? handles[i] : null])));
  if (only && !state.active) { await open(); return; }
  const before = state.active, ok = await addItems(tree.length ? tree : ops.fromFileList(files), folder === undefined ? {} : { folder });
  if (ok && only && before) toast(t('Added to this archive.'), { timeout: 6000, action: { label: t('Open instead'), run: async () => { if (state.active === before) undo(); await open(); } } });
}

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(TEXTAREA|SELECT)$/.test(n.tagName) || (n.tagName === 'INPUT' && !/^(checkbox|radio|range|button)$/.test(n.type)));

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase(), typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show')) return;
  if (mod && !e.altKey) {
    if (e.shiftKey && k === 'n') { if (state.active) { e.preventDefault(); actions.newFolder(); } return; }
    const handled = {
      o: () => openDialog(), s: () => (e.shiftKey ? saveAs() : save()), e: () => actions.extractSelected(), f: focusSearch,
      w: isMac ? () => closeDoc(state.active) : null, f4: !isMac ? () => closeDoc(state.active) : null,
    }[k];
    if (handled) { e.preventDefault(); if (state.active || k === 'o') handled(); return; }
    if (typing || !state.active) return;
    const edit = { z: () => (e.shiftKey ? redo() : undo()), y: redo, a: () => viewer.selectAll(), c: () => { if (!String(getSelection())) copy(); }, x: () => copy(true) }[k];
    if (edit) { e.preventDefault(); edit(); }
    return;
  }
  if (mod && e.altKey && e.code === 'KeyN') { e.preventDefault(); newArchive(); return; }
  const fn = { F4: toggleSidebar, F6: toggleInspector, F11: toggleFullscreen }[e.key];
  if (fn) { e.preventDefault(); fn(); return; }
  if (typing) return;
  if (e.key === '?') { showShortcuts(); return; }
  if (!state.active || e.altKey || mod) return;
  if (e.key === 'F2') { e.preventDefault(); if (state.sel.size === 1) actions.rename(); } else if (e.key === 'Insert') { e.preventDefault(); actions.addFiles(); } else if (e.key === 'Delete' || (isMac && e.key === 'Backspace')) { e.preventDefault(); actions.deleteSelected(); }
});

document.addEventListener('paste', async e => {
  if (isTyping(e.target) || document.querySelector('.backdrop.show')) return;
  const files = [...(e.clipboardData?.files || [])];
  e.preventDefault();
  if (files.length) { const tree = await ops.walkDrop([...e.clipboardData.items]).catch(() => []); await dropFiles(files, [], tree); return; }
  paste();
});

addEventListener('beforeunload', e => { if (state.docs.some(d => d.dirty)) { e.preventDefault(); e.returnValue = ''; } });

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) window.launchQueue.setConsumer(async params => { const files = new Map(); for (const h of params.files || []) files.set(await h.getFile(), h); await openFiles([...files.keys()], files); });
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !navigator.webdriver) navigator.serviceWorker.register('sw.js').catch(() => {});

// ─── Start ────────────────────────────────────────────────────────────────────

buildMenubar();
buildToolbar();
$('#mBackdrop').addEventListener('click', closeSheets);
buildStatus();
activate(null);

// Shared title-bar Export button (Save as PDF and Print list the files)
/** One file of the archive, for another editor. */
const entryFile = entry => (entry.content.readable ? {
  name: baseOf(entry.path),
  make: async () => ({ blob: await tools.busy('Opening…', o => entry.content.data(o)), name: baseOf(entry.path), mime: mimeOf(entry.path) }),
} : null);
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: { file: () => (viewer.selected.length === 1 && !viewer.selected[0].dir ? entryFile(viewer.selected[0].entry) : null) },
  enabled: () => !!state.active,
  items: exportItems,
  pages: async () => ({ name: state.active.name, text: ops.listText(state.active, formatSize), mono: true }),
});

// Start-page deep links: ?task=new starts an empty archive
if (new URLSearchParams(location.search).get('task') === 'new') newArchive();

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
registerEntry({
  active: () => state.active,
  tasks: {
    open: files => openFiles(files),
    zip: files => (files.length ? addItems(ops.fromFileList(files)) : null),
    password: files => (files.length ? protectFiles(files) : actions.password()),
  },
});

// Expose for debugging and tests
window.archiveStudio = { state, app, viewer, sidebar, inspector, actions, tools, ops, openFile, openFiles, openNested, addItems, addDoc, newArchive, save, saveAs, saveTo, closeDoc, undo, redo, copy, paste, activate, dropFiles, cleanJunk };

// The window itself never scrolls
document.addEventListener('scroll', () => { for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; } }, true);
