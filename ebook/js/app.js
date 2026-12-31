// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts, start screen and
// the actions every part of the interface calls.

import { state, emit, on, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, confirmDialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac, nextFrame } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { BookDoc } from './doc.js';
import { readEpub, uid, extOf } from './epub.js';
import { KINDS, GROUPS } from './templates.js';
import { Viewer } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector, PARA_STYLES } from './inspector.js';
import { coverUrl } from './page.js';
import { shrinkImage } from './exporters.js';
import { basename, editHtml, headingText, isExternal, normalize, parseBody, rebase, relativePath, resolvePath, rewriteRefs } from './xhtml.js';
import * as tools from './tools.js';
import * as recent from './recent.js';
import * as drafts from './drafts.js';
import { onLeave, stored, notKept, isFull, RETRY } from '../../shared/safety.js';

const APP = 'E-book Studio';
const EPUB = 'application/epub+zip';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const viewer = new Viewer($('#viewer'));
const actions = {};
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), viewer, actions });
const inspector = new Inspector($('#inspector'), viewer, actions);
const { writer } = viewer;

const app = { viewer, sidebar, inspector, actions, addDoc, saveFile };
tools.initTools(app);

applyTheme(getTheme());
initTooltips();
document.body.classList.toggle('mac', isMac);
if (prefs('inspector') === false) document.body.classList.add('insp-collapsed');
new ResizeObserver(([e]) => writer.setNarrow(e.contentRect.width < 700)).observe($('#viewer'));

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
  viewer.flush();
  state.active = doc;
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
    const tab = el(`div.tab${doc === state.active ? '.on' : ''}`, { role: 'tab', title: doc.name },
      el('span.tab-icon', { html: icon('bookOpen', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New e-book', 'data-key': 'Mod+Alt+N', html: icon('plus', 16), onclick: () => tools.newBookTool() }));
  document.body.classList.toggle('multi-tab', state.docs.length > 1);
}

function addDoc(doc) {
  state.docs.push(doc);
  doc.addEventListener('change', () => {
    if (doc === state.active) renderChrome();
    scheduleDraft(doc);
    scheduleThumb(doc);
  });
  doc.addEventListener('saved', () => { renderChrome(); if (!doc.dirty) dropDraft(doc); });
  activate(doc);
  return doc;
}

async function closeDoc(doc, { force = false } = {}) {
  viewer.flush();
  if (doc.dirty && !force) {
    if (doc !== state.active) activate(doc);
    const res = await dialog({
      title: 'Save changes?', width: 440,
      body: el('p.dlg-text', t('Do you want to save the changes to "{name}" before closing?', { name: doc.name })),
      buttons: [{ label: "Don't save", value: 'discard' }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Save', value: 'save', primary: true }],
    });
    if (!res) return false;
    if (res === 'save') {
      if (!(await save())) return false;
      viewer.flush();
      if (doc.dirty) return closeDoc(doc); // edited while it was being saved
    }
  }
  const i = state.docs.indexOf(doc);
  if (i < 0) return true;
  state.docs.splice(i, 1);
  await dropDraft(doc);
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  doc.destroy();
  return true;
}

// ─── Drafts: unsaved books survive a crash or a closed tab ────────────────────

const SESSION = uid('s');
const lockName = s => `ebookstudio-${s}`;
navigator.locks?.request(lockName(SESSION), () => new Promise(() => {})); // held as long as this window lives
const draftTimers = new Map();

function scheduleDraft(doc) {
  if (draftTimers.has(doc.id)) return;
  const size = [...doc.resources.values()].reduce((s, r) => s + r.data.length, 0);
  draftTimers.set(doc.id, setTimeout(() => writeDraft(doc), Math.max(size > 4e7 ? 30000 : 3000, full + RETRY - Date.now())));
}
let full = 0; // when the storage was found full
async function writeDraft(doc) {
  clearTimeout(draftTimers.get(doc.id));
  draftTimers.delete(doc.id);
  if (!doc.dirty || !state.docs.includes(doc)) return;
  const { view, ...data } = doc.snapshot();
  try {
    await drafts.put({ id: doc.id, session: SESSION, name: doc.name, title: doc.meta.title, recentId: doc.recentId, data: { ...data, opfDir: doc.opfDir, sourceVersion: doc.sourceVersion } });
    full = 0;
    stored();
  } catch (err) {
    console.warn('draft', err);
    if (!isFull(err)) return;
    full = Date.now();
    notKept(doc.name);
    scheduleDraft(doc);
  }
}
onLeave(() => { for (const doc of state.docs) if (draftTimers.has(doc.id)) writeDraft(doc); });
function dropDraft(doc) {
  clearTimeout(draftTimers.get(doc.id));
  draftTimers.delete(doc.id);
  return drafts.remove(doc.id);
}
/** Drafts left over from windows that are gone. */
async function lostDrafts() {
  const all = await drafts.list();
  if (!all.length) return all;
  const held = new Set(((await navigator.locks?.query())?.held || []).map(l => l.name));
  return all.filter(d => !held.has(lockName(d.session)));
}
async function recoverDraft(d) {
  const doc = new BookDoc(d.name, d.data);
  doc.recentId = d.recentId || null;
  doc.savedSnap = { ...doc.savedSnap, css: null }; // counts as changed until it is saved
  doc.dirty = true;
  doc.id = d.id; // the draft stays until the next one replaces it
  addDoc(doc);
  await writeDraft(doc);
}

// ─── Opening files ────────────────────────────────────────────────────────────

const isEpub = f => /\.epub$/i.test(f.name) || f.type === EPUB;
const isPicture = f => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i.test(f.name);

async function openFile(file, { handle = null, recentId = null, quiet = false } = {}) {
  const p = quiet ? null : progress('Opening…');
  try {
    await nextFrame();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const doc = new BookDoc(file.name, await readEpub(bytes));
    doc.fileHandle = handle;
    doc.recentId = recentId || uid('r');
    addDoc(doc);
    remember(doc, bytes, handle);
    return doc;
  } catch (err) {
    console.warn(err);
    const why = {
      drm: () => t('"{name}" is protected by DRM. Protected e-books cannot be opened or edited.', { name: file.name }),
      'no-opf': () => t('"{name}" is not a complete EPUB file. The book description is missing.', { name: file.name }),
    }[err.code] || (() => t('"{name}" could not be opened. The file may be damaged.', { name: file.name }));
    toast(why(), { kind: 'error', timeout: 7000 });
    return null;
  } finally { p?.done(); }
}

/** Open anything the app understands: EPUB files, manuscripts, and pictures for the open book. */
async function openFiles(files, handles = []) {
  let last = null;
  const scripts = [], pics = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (isEpub(f)) last = (await openFile(f, { handle: handles[i] || null })) || last;
    else if (tools.MANUSCRIPTS.test(f.name)) scripts.push(f);
    else if (isPicture(f)) pics.push(f);
    else if (/\.(ttf|otf|woff2?)$/i.test(f.name) && state.active) await actions.addFont(f);
    else if (/\.(mobi|azw3?|kfx|prc)$/i.test(f.name)) toast(t('Kindle files cannot be opened. Open the EPUB version of the book instead.'), { kind: 'warn', timeout: 6000 });
    else toast(t('"{name}" is not an e-book or a manuscript.', { name: f.name }), { kind: 'warn', timeout: 5000 });
  }
  if (scripts.length) last = (await tools.importTool(scripts)) || last;
  if (pics.length) {
    if (state.active) await addPictureFiles(pics);
    else toast(t('Create or open a book first, then add pictures.'), { kind: 'warn' });
  }
  return last;
}

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('E-books and manuscripts'), accept: { [EPUB]: ['.epub'], 'text/plain': ['.docx', '.odt', '.md', '.txt', '.html', '.htm'] } }] });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles);
    } catch (err) { if (err.name === 'AbortError') return null; }
  }
  const files = await pick({ accept: '.epub,.docx,.odt,.ott,.md,.markdown,.txt,.html,.htm', multiple: true });
  return files.length ? openFiles(files) : null;
}
/** Ask for one EPUB file, then go on with a task. */
async function openThen(fn) {
  let doc = null;
  if (window.showOpenFilePicker) {
    try { const [h] = await showOpenFilePicker({ types: [{ description: 'EPUB', accept: { [EPUB]: ['.epub'] } }] }); doc = await openFile(await h.getFile(), { handle: h }); } catch (err) { if (err.name === 'AbortError') return; }
  }
  if (!doc) { const [f] = await pick({ accept: '.epub' }); if (f) doc = await openFile(f); }
  if (doc) { await viewer.job; fn(doc); }
}

// ─── Saving ───────────────────────────────────────────────────────────────────

const epubName = name => (/\.epub$/i.test(name) ? name : `${tools.stem(name)}.epub`);

/** { bytes, snap }: the finished file and the state of the book it holds. */
async function buildBytes(doc) {
  viewer.flush();
  const big = [...doc.resources.values()].reduce((s, r) => s + r.data.length, 0) > 8e6;
  const p = big ? progress('Saving…') : null;
  try {
    if (big) await nextFrame();
    // The book can be edited while the file is made and written, so one fixed state is saved
    const snap = doc.snapshot();
    return { snap, bytes: await tools.buildEpub(doc.frozen(snap)) };
  } catch (err) {
    console.error(err);
    toast(t('The book could not be saved: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 });
    return null;
  } finally { p?.done(); }
}

async function save() {
  const doc = state.active;
  if (!doc) return false;
  if (doc.fileHandle?.createWritable) {
    const built = await buildBytes(doc);
    if (!built) return false;
    const { bytes, snap } = built;
    try {
      const w = await doc.fileHandle.createWritable();
      await w.write(bytes); await w.close();
      doc.markSaved(snap);
      toast(t('Saved'), { kind: 'success', timeout: 1600 });
      remember(doc, bytes, doc.fileHandle);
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
  // The save window has to open right after the click, so the file is written once it is chosen
  let handle = null;
  const name = epubName(doc.name);
  if (window.showSaveFilePicker) {
    try { handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: 'EPUB', accept: { [EPUB]: ['.epub'] } }] }); } catch (err) { if (err.name === 'AbortError') return false; console.warn(err); }
  }
  const built = await buildBytes(doc);
  if (!built) return false;
  const { bytes, snap } = built;
  if (handle) {
    try { const w = await handle.createWritable(); await w.write(bytes); await w.close(); toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' }); } catch (err) { console.warn(err); handle = null; }
  }
  if (!handle) download(new Blob([bytes], { type: EPUB }), name);
  doc.fileHandle = handle;
  doc.name = handle ? handle.name : name;
  doc.markSaved(snap);
  remember(doc, bytes, handle);
  return true;
}

/** Ask where to save an exported file, or download it. */
async function saveFile(data, name, mime = 'application/octet-stream') {
  const ext = name.split('.').pop().toLowerCase();
  if (window.showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: ext.toUpperCase(), accept: { [mime]: [`.${ext}`] } }] });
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

function remember(doc, bytes, handle) {
  recent.remember({ id: doc.recentId || uid('r'), name: doc.name, size: bytes.length, handle: handle || null, bytes: handle || bytes.length > 6e7 ? null : bytes })
    .then(id => { doc.recentId = id; scheduleThumb(doc, 400); }).catch(err => console.warn(err));
}

// ─── Actions ──────────────────────────────────────────────────────────────────

/** Change every link in the book: fn(chapter, target path, fragment) → [path, fragment] or null. */
function relink(d, fn) {
  for (const c of d.chapters) {
    if (!/\b(href|src)=/.test(c.html)) continue;
    c.html = editHtml(c.html, body => rewriteRefs(body, c.path, (path, frag) => { const to = fn(c, path, frag); return to ? relativePath(c.path, to[0], to[1] || '') : null; }));
  }
  for (const i of d.toc.items) { const to = fn(null, i.path, i.frag); if (to) { [i.path, i.frag] = [to[0], to[1] || '']; } }
}

const undoToast = (text, kind = 'success') => toast(text, { kind, timeout: 4000, action: { label: t('Undo'), run: undo } });
const pageName = ch => (KINDS[ch.kind]?.special ? t(KINDS[ch.kind].label) : ch.title || t('Untitled'));

async function addPictureFiles(files) {
  const d = state.active, pics = await tools.readPictures(files);
  if (!d || !pics.length) return;
  const inText = state.mode === 'write' && writer.editable;
  const added = [];
  d.change('Add pictures', x => { for (const p of pics) added.push(x.addResource('images', p.name, p.data, p.mime)); });
  if (inText) for (const r of added) writer.insertImage(r.path);
  else sidebar.show('media');
}

Object.assign(actions, {
  closeSheets,
  side(tab) { sidebar.show(tab); if (isMobile()) { document.body.classList.remove('insp-open'); document.body.classList.add('side-open'); updateToolbar(); } },
  inspector(tab) { inspector.show(tab); if (isMobile()) { document.body.classList.remove('side-open'); document.body.classList.add('insp-open'); } else document.body.classList.remove('insp-collapsed'); updateToolbar(); },
  mode: m => (state.active ? viewer.setMode(m) : null),

  // Pages
  addMenu(anchor) { const r = anchor.getBoundingClientRect(); showMenu(pageKindItems(), r.left, r.bottom + 4); },
  addPage(kind) {
    const d = state.active;
    if (!d) return;
    viewer.flush();
    const old = KINDS[kind].special && d.chapters.find(c => c.kind === kind);
    if (old) { emit('open', { id: old.id }); return; }
    if (kind === 'cover') { tools.coverTool(); return; }
    let ch;
    d.change('Add page', x => { ch = x.addPage(kind, state.chapterId); });
    closeSheets();
    emit('open', { id: ch.id });
    viewer.job?.then(() => { if (state.mode === 'write' && writer.editable) { writer.setCaret({ block: writer.leaves().length > 1 ? 1 : 0, off: 0 }); writer.focus(); } });
  },
  renamePage(id, title) { state.active.change('Rename page', d => d.rename(id, title)); },
  movePage(from, to, after) {
    state.active.change('Move page', d => {
      const ch = d.chapter(from);
      d.chapters = d.chapters.filter(c => c !== ch);
      d.chapters.splice(d.chapters.findIndex(c => c.id === to) + (after ? 1 : 0), 0, ch);
      // Hand-made contents follow when all entries of the page sit together
      if (!d.toc.auto) { const order = d.chapters.map(c => c.path); d.toc.items = d.toc.items.map((it, i) => [it, i]).sort((a, b) => (a[0].path === ch.path) === (b[0].path === ch.path) ? a[1] - b[1] : order.indexOf(a[0].path) - order.indexOf(b[0].path) || a[1] - b[1]).map(x => x[0]); }
    });
  },
  nudgePage(id, dir) { const l = state.active.chapters, i = l.findIndex(c => c.id === id), to = l[i + dir]; if (to) actions.movePage(id, to.id, dir > 0); },
  deletePage(id) {
    const d = state.active, ch = d?.chapter(id);
    if (!ch) return;
    if (d.chapters.length < 2) { toast(t('A book needs at least one page.'), { kind: 'warn' }); return; }
    viewer.flush();
    d.change('Delete page', x => { x.removeChapter(id); if (ch.kind === 'cover') x.cover = { path: '', spec: null, photo: null }; });
    undoToast(t('"{name}" deleted', { name: pageName(ch) }), 'info');
  },
  duplicatePage(id) {
    const d = state.active, ch = d.chapter(id);
    viewer.flush();
    let copy;
    d.change('Duplicate page', x => { copy = x.newChapter({ kind: ch.kind, title: ch.title, css: ch.css, bodyAttrs: ch.bodyAttrs }); copy = { ...copy, html: rebase(d.chapter(id).html, ch.path, copy.path), inToc: ch.inToc, lang: ch.lang }; x.chapters.splice(x.chapters.findIndex(c => c.id === id) + 1, 0, copy); });
    emit('open', { id: copy.id });
  },
  splitPage() {
    const d = state.active;
    if (!d || state.mode !== 'write' || !writer.editable) return;
    const ch = viewer.chapter, cut = writer.cutTail();
    if (!cut) { toast(t('Put the cursor where the new page should begin.'), { kind: 'warn' }); return; }
    let next;
    d.change('Split page', x => {
      const cur = x.chapter(ch.id), h = parseBody(cut.tail)?.querySelector('h1,h2,h3');
      next = x.newChapter({ kind: ['part', 'titlepage', 'copyright', 'dedication', 'epigraph'].includes(cur.kind) ? 'chapter' : cur.kind, title: (h && headingText(h)) || t('New page'), css: cur.css, bodyAttrs: cur.bodyAttrs });
      next.html = rebase(normalize(cut.tail) ?? '', cur.path, next.path);
      x.setHtml(cur.id, cut.head);
      x.chapters.splice(x.chapters.indexOf(cur) + 1, 0, next);
      const ids = new Set([...cut.tail.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
      const old = new Set([...cut.head.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
      relink(x, (c, path, frag) => (path === cur.path && ids.has(frag) && c !== next && !old.has(frag) ? [next.path, frag] : path === next.path && c === next && frag && !ids.has(frag) ? [cur.path, frag] : null));
    });
    emit('open', { id: next.id });
  },
  mergePage(id) {
    const d = state.active;
    viewer.flush();
    const i = d.chapters.findIndex(c => c.id === id), a = d.chapters[i - 1], b = d.chapters[i];
    if (!a || !b || KINDS[a.kind].special || KINDS[b.kind].special) return;
    d.change('Merge pages', x => {
      const A = x.chapter(a.id), B = x.chapter(b.id), taken = new Set([...A.html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1])), map = new Map();
      const tail = editHtml(B.html, body => {
        for (const n of body.querySelectorAll('[id]')) if (taken.has(n.id)) { let to = `${n.id}b`; while (taken.has(to)) to += 'b'; map.set(n.id, to); n.setAttribute('id', to); }
        rewriteRefs(body, B.path, (path, frag) => (path === B.path ? relativePath(A.path, A.path, map.get(frag) || frag) : relativePath(A.path, path, frag)));
      });
      // Footnotes stay at the end of the page
      let notes = '';
      const head = editHtml(A.html, body => { const n = [...body.querySelectorAll(':scope > aside.ef-note')]; if (!n.length) return false; notes = n.map(k => { const s = new XMLSerializer().serializeToString(k).replace(/ xmlns="[^"]*"/g, ''); k.remove(); return s; }).join('\n'); return true; });
      const own = tail.search(/<aside[^>]*class="ef-note"/);
      A.html = `${head.trim()}\n${own < 0 ? tail.trim() : tail.slice(0, own).trim()}${notes ? `\n${notes}` : ''}${own < 0 ? '' : `\n${tail.slice(own).trim()}`}`;
      x.chapters = x.chapters.filter(c => c !== B);
      if (!x.toc.auto) x.toc.items = x.toc.items.filter(it => it.path !== B.path || it.frag);
      relink(x, (c, path, frag) => (path === B.path ? [A.path, map.get(frag) || frag] : null));
    });
    emit('open', { id: a.id, force: true });
  },
  pageMenu(id, x, y) {
    const d = state.active, ch = d.chapter(id), k = KINDS[ch.kind], i = d.chapters.indexOf(ch), prev = d.chapters[i - 1];
    showMenu([
      ...(ch.kind === 'cover' ? [{ label: 'Design cover…', icon: 'image', action: () => tools.coverTool() }, '-'] : []),
      { label: 'New chapter after this', icon: 'filePlus', action: () => { d.change('Add page', z => { const n = z.addPage('chapter', id); setTimeout(() => emit('open', { id: n.id })); }); } },
      '-',
      ...(k.special ? [] : [
        { label: 'Rename', icon: 'rename', key: 'F2', action: () => sidebar.renameInline(id) },
        { label: 'Duplicate', icon: 'duplicate', action: () => actions.duplicatePage(id) },
        { label: 'Merge with the page above', icon: 'merge', disabled: !prev || KINDS[prev.kind].special, action: () => actions.mergePage(id) },
        { label: 'Show in the contents', checked: ch.inToc, action: () => d.change('Show in the contents', z => { z.chapter(id).inToc = !ch.inToc; }), disabled: !d.toc.auto },
        '-',
      ]),
      { label: 'Move up', icon: 'arrowUp', key: 'Alt+↑', disabled: i === 0, action: () => actions.nudgePage(id, -1) },
      { label: 'Move down', icon: 'arrowDown', key: 'Alt+↓', disabled: i === d.chapters.length - 1, action: () => actions.nudgePage(id, 1) },
      '-',
      { label: 'Delete', icon: 'trash', action: () => actions.deletePage(id) },
    ], x, y);
  },

  // Cover
  cover: () => tools.coverTool(),
  async pickCover() {
    const [pic] = await tools.pickPictures(false);
    if (!pic || !state.active) return;
    const small = await shrinkImage(pic, { maxSide: 2560, quality: 0.88 });
    state.active.change('Cover', d => { const r = d.addResource('images', `cover.${pic.name.split('.').pop()}`, small || pic.data, pic.mime); d.cover = { path: r.path, spec: null, photo: null }; if (!d.chapters.some(c => c.kind === 'cover')) d.addPage('cover'); });
    inspector.render();
  },
  useAsCover(path, relative = false) {
    const p = relative ? resolvePath(viewer.chapter.path, path || '').path : path;
    if (!state.active.resources.has(p)) return;
    state.active.change('Cover', d => { d.cover = { path: p, spec: null, photo: null }; if (!d.chapters.some(c => c.kind === 'cover')) d.addPage('cover'); });
    toast(t('This picture is now the cover.'), { kind: 'success' });
  },

  // Pictures and files
  async addPictures() { const files = await pick({ accept: 'image/*', multiple: true }); if (files.length) addPictureFiles(files); },
  insertPicture(path) { if (state.mode === 'write' && writer.editable) { writer.insertImage(path); closeSheets(); } },
  async replaceSelected() {
    const [pic] = await tools.pickPictures(false);
    if (!pic) return;
    let r;
    state.active.change('Add pictures', d => { r = d.addResource('images', pic.name, pic.data, pic.mime); });
    writer.updateImage({ path: r.path });
  },
  async replacePicture(path) {
    const [pic] = await tools.pickPictures(false);
    if (!pic) return;
    state.active.change('Replace picture', d => {
      const old = d.resources.get(path);
      if (extOf(path) === extOf(pic.name) || old.mime === pic.mime) { d.resources.set(path, { ...old, mime: pic.mime, data: pic.data }); return; }
      const r = d.addResource('images', pic.name, pic.data, pic.mime);
      relink(d, (c, p, frag) => (p === path ? [r.path, frag] : null));
      if (d.cover.path === path) d.cover = { ...d.cover, path: r.path };
      d.resources.delete(path);
    });
    if (state.mode === 'write') viewer.open(state.chapterId, { force: true });
  },
  saveResource(path) { const r = state.active.resources.get(path); saveFile(r.data, basename(path), r.mime); },
  async deleteResource(path) {
    const d = state.active;
    if (d.usage(path).length && !(await confirmDialog('Delete file', t('"{name}" is used in the book. The places that use it will stay empty.', { name: basename(path) }), { ok: 'Delete', danger: true }))) return;
    d.change('Delete file', x => {
      x.resources.delete(path);
      if (x.cover.path === path) x.cover = { path: '', spec: null, photo: null };
      for (const k of ['font', 'headingFont']) if (x.design[k] === `custom:${path}`) x.design = { ...x.design, [k]: '' };
    });
    undoToast(t('"{name}" deleted', { name: basename(path) }), 'info');
  },
  async editCss() { await viewer.setMode('code'); viewer.code.bar.querySelectorAll('.segmented button')[1].click(); },
  async addFont(file) {
    const f = file instanceof File ? file : (await pick({ accept: '.ttf,.otf,.woff,.woff2' }))[0];
    if (!f || !state.active) return;
    const mime = { ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' }[extOf(f.name)];
    const data = new Uint8Array(await f.arrayBuffer());
    try { if (!mime) throw new Error('type'); await new FontFace('ebs-test', data.slice().buffer).load(); } catch { toast(t('This is not a font that e-readers can use.'), { kind: 'error' }); return; }
    state.active.change('Add font', d => { const r = d.addResource('fonts', f.name, data, mime); if (d.design.theme !== 'original') d.design = { ...d.design, font: `custom:${r.path}` }; });
    inspector.render();
    toast(t('Font added. Make sure its licence allows use in e-books.'), { kind: 'success', timeout: 5000 });
  },
});

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() { viewer.flush(); const label = state.active?.undo(); if (label) status(t('Undo: {what}', { what: t(label) })); }
function redo() { viewer.flush(); const label = state.active?.redo(); if (label) status(t('Redo: {what}', { what: t(label) })); }

let statusTimer = 0;
function status(text) {
  const s = $('#statusMsg');
  if (!s) return;
  s.textContent = text;
  s.classList.add('show');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => s.classList.remove('show'), 2500);
}

// ─── Menus ────────────────────────────────────────────────────────────────────

const noDoc = () => !state.active;
const noText = () => !state.active || state.mode !== 'write' || !writer.editable;
const styleOf = () => writer.info?.().style;
const inTable = () => !noText() && !!writer.blockOf(writer.range()?.startContainer)?.closest('table');

function pageKindItems() {
  const d = state.active, has = k => d?.chapters.some(c => c.kind === k);
  return GROUPS.flatMap(([g, label]) => [{ header: label }, ...Object.entries(KINDS).filter(([id, k]) => k.group === g && !(k.special && has(id))).map(([id, k]) => ({ label: k.label, icon: k.icon, action: () => actions.addPage(id) }))]);
}
const styleItems = () => PARA_STYLES.map(([id, label], i) => ({ label, key: { p: 'Mod+Alt+0', h1: 'Mod+Alt+1', h2: 'Mod+Alt+2', h3: 'Mod+Alt+3' }[id], checked: () => styleOf() === id, action: () => writer.setStyle(id), disabled: noText, i }));
const alignItems = () => [['', 'As the design says', 'alignAuto'], ['left', 'Left', 'alignLeft'], ['center', 'Centre', 'alignCenter'], ['right', 'Right', 'alignRight'], ['justify', 'Justify', 'alignJustify']].map(([v, label, ic]) => ({ label, icon: ic, action: () => writer.align(v), disabled: noText }));
const tableItems = () => [
  { label: 'Insert table…', icon: 'table', action: tools.tableTool, disabled: noText }, '-',
  ...[['rowAbove', 'Insert row above'], ['rowBelow', 'Insert row below'], ['colLeft', 'Insert column left'], ['colRight', 'Insert column right'], '-', ['delRow', 'Delete row'], ['delCol', 'Delete column'], ['delTable', 'Delete table']].map(x => (x === '-' ? x : { label: x[1], action: () => writer.table(x[0]), disabled: () => !inTable() })),
];

function exportItems() {
  return [
    { label: 'EPUB e-book', icon: 'bookOpen', action: () => tools.exportAs('epub'), disabled: noDoc },
    { label: 'Word document (DOCX)', icon: 'fileText', action: () => tools.exportAs('docx'), disabled: noDoc },
    { label: 'One web page (HTML)', icon: 'globe', action: () => tools.exportAs('html'), disabled: noDoc },
    { label: 'Markdown', icon: 'markdown', action: () => tools.exportAs('md'), disabled: noDoc },
    { label: 'Plain text', icon: 'fileText', action: () => tools.exportAs('txt'), disabled: noDoc },
    { label: 'Cover picture (JPG)', icon: 'image', action: () => tools.exportAs('cover'), disabled: noDoc },
    '-',
    { label: 'Page size and print options…', icon: 'print', action: () => tools.printTool(), disabled: noDoc },
  ];
}

function insertItems() {
  return [
    { label: 'Picture…', icon: 'image', action: () => actions.addPictures(), disabled: noText },
    { label: 'Link…', icon: 'link', key: 'Mod+K', action: () => tools.linkTool(), disabled: noText },
    { label: 'Footnote', icon: 'footnote', key: 'Mod+Alt+F', action: () => writer.insertNote(), disabled: noText },
    { label: 'Table…', icon: 'table', action: () => tools.tableTool(), disabled: noText },
    { label: 'Scene break', icon: 'divider', action: () => writer.insertBreak(), disabled: noText },
    { label: 'Page break', icon: 'pageBreak', action: () => writer.insertBreak(true), disabled: noText },
    { label: 'Special character…', icon: 'chars', action: () => tools.charTool(), disabled: noText },
  ];
}

function menus() {
  const cur = viewer.chapter, special = !cur || KINDS[cur.kind]?.special;
  return [
    ['File', [
      { label: 'New e-book…', icon: 'filePlus', key: 'Mod+Alt+N', action: () => tools.newBookTool() },
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Import manuscript…', icon: 'word', action: () => tools.importTool() },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as…', key: 'Mod+Shift+S', action: saveAs, disabled: noDoc },
      { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => tools.exportTool(), disabled: noDoc },
      ...pdfPrintItems(),
      '-',
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo && !writer.pending },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      { label: 'Find and replace', icon: 'search', key: 'Mod+F', action: () => find(), disabled: noDoc },
      { label: 'Clear formatting', icon: 'clearFormat', action: () => writer.clearFormat(), disabled: noText },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Write', icon: 'pen', action: () => actions.mode('write'), checked: () => state.mode === 'write', disabled: noDoc },
      { label: 'Code', icon: 'code', action: () => actions.mode('code'), checked: () => state.mode === 'code', disabled: noDoc },
      { label: 'Reading preview', icon: 'device', key: 'F9', action: () => actions.mode('preview'), checked: () => state.mode === 'preview', disabled: noDoc },
      '-',
      { label: 'Next page', key: 'Alt+PageDown', action: () => go(1), disabled: noDoc },
      { label: 'Previous page', key: 'Alt+PageUp', action: () => go(-1), disabled: noDoc },
      '-',
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noText },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noText },
      { label: 'Actual size', key: 'Mod+0', action: () => viewer.zoomTo(1), disabled: noText },
      '-',
      { label: 'Sidebar', icon: 'panelLeft', key: 'F4', action: toggleSidebar, checked: () => !document.body.classList.contains('side-collapsed') },
      { label: 'Properties panel', icon: 'panelRight', key: 'F6', action: toggleInspector, checked: () => !document.body.classList.contains('insp-collapsed') },
      { label: 'Theme', icon: 'palette', submenu: [['light', 'Light'], ['dark', 'Dark'], ['system', 'Same as system']].map(([v, label]) => ({ label, checked: () => getTheme() === v, action: () => applyTheme(v) })) },
      { label: 'Full screen', icon: 'fullscreen', key: 'F11', action: toggleFullscreen },
    ]],
    ['Insert', insertItems()],
    ['Format', [
      { label: 'Paragraph style', icon: 'paragraph', submenu: styleItems(), disabled: noText },
      { label: 'Alignment', icon: 'alignLeft', submenu: alignItems(), disabled: noText },
      '-',
      { label: 'Bold', icon: 'bold', key: 'Mod+B', action: () => writer.inline('bold'), disabled: noText },
      { label: 'Italic', icon: 'italic', key: 'Mod+I', action: () => writer.inline('italic'), disabled: noText },
      { label: 'Underline', icon: 'underline', key: 'Mod+U', action: () => writer.inline('underline'), disabled: noText },
      { label: 'Strikethrough', icon: 'strike', action: () => writer.inline('strikethrough'), disabled: noText },
      { label: 'Small caps', icon: 'smallCaps', action: () => writer.wrapText('Small caps', 'span', { cls: 'ef-smallcaps' }), disabled: noText },
      '-',
      { label: 'Bulleted list', icon: 'list', key: 'Mod+Shift+8', action: () => writer.list('ul'), disabled: noText },
      { label: 'Numbered list', icon: 'numbered', key: 'Mod+Shift+7', action: () => writer.list('ol'), disabled: noText },
      { label: 'Table', icon: 'table', submenu: tableItems(), disabled: noText },
      '-',
      { label: 'Clear formatting', icon: 'clearFormat', action: () => writer.clearFormat(), disabled: noText },
    ]],
    ['Book', [
      { label: 'New chapter', icon: 'filePlus', key: 'Mod+Enter', action: () => actions.addPage('chapter'), disabled: noDoc },
      { label: 'Add page', icon: 'pages', submenu: state.active ? pageKindItems() : [], disabled: noDoc },
      { label: 'Split page at the cursor', icon: 'split', key: 'Mod+Shift+Enter', action: () => actions.splitPage(), disabled: noText },
      { label: 'Merge with the page above', icon: 'merge', action: () => actions.mergePage(state.chapterId), disabled: () => special || KINDS[state.active.chapters[state.active.chapters.indexOf(cur) - 1]?.kind || 'cover'].special },
      '-',
      { label: 'Title, author and details', icon: 'info', action: () => actions.inspector('book'), disabled: noDoc },
      { label: 'Design cover…', icon: 'image', action: () => tools.coverTool(), disabled: noDoc },
      { label: 'Table of contents', icon: 'list', action: () => actions.side('toc'), disabled: noDoc },
      { label: 'Book design', icon: 'palette', action: () => actions.inspector('design'), disabled: noDoc },
      { label: 'Own styles (CSS)', icon: 'css', action: () => actions.editCss(), disabled: noDoc },
      '-',
      { label: 'Check book…', icon: 'verified', key: 'F8', action: () => tools.checkTool(), disabled: noDoc },
      { label: 'Picture descriptions…', icon: 'images', action: () => tools.altTool(), disabled: noDoc },
      { label: 'Make pictures smaller…', icon: 'compress', action: () => tools.shrinkTool(), disabled: noDoc },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About E-book Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'shield', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}

function go(dir) { const l = state.active?.chapters || [], to = l[l.findIndex(c => c.id === state.chapterId) + dir]; if (to) emit('open', { id: to.id }); }
function find() { const s = state.mode === 'write' ? String(writer.sel || '') : ''; sidebar.focusSearch(s); }

function buildMenubar() {
  const mb = $('#menuBtn');
  mb.innerHTML = icon('menu', 20);
  mb.setAttribute('aria-label', t('Menu'));
  mb.addEventListener('click', () => {
    closeSheets();
    const r = mb.getBoundingClientRect();
    showMenu(menus().map(([label, items]) => ({ label, submenu: items })), r.left, r.bottom + 2);
  });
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
addEventListener('ebs-pointer', closeMenus);

// ─── Toolbar ──────────────────────────────────────────────────────────────────

const TOOLBAR = [
  { id: 'sidebar', icon: 'panelLeft', tip: 'Sidebar', run: () => toggleSidebar(), mobile: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'new', icon: 'filePlus', tip: 'New e-book', key: 'Mod+Alt+N', run: () => tools.newBookTool(), always: true },
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { id: 'style', icon: 'paragraph', tip: 'Paragraph style', menu: styleItems, label: 'Paragraph', text: true },
  { id: 'bold', icon: 'bold', tip: 'Bold', key: 'Mod+B', run: () => writer.inline('bold'), text: true },
  { id: 'italic', icon: 'italic', tip: 'Italic', key: 'Mod+I', run: () => writer.inline('italic'), text: true },
  { id: 'ul', icon: 'list', tip: 'Bulleted list', key: 'Mod+Shift+8', run: () => writer.list('ul'), text: true },
  { id: 'ol', icon: 'numbered', tip: 'Numbered list', key: 'Mod+Shift+7', run: () => writer.list('ol'), text: true },
  '|',
  { id: 'image', icon: 'image', tip: 'Insert picture', run: () => actions.addPictures(), text: true },
  { id: 'link', icon: 'link', tip: 'Link', key: 'Mod+K', run: () => tools.linkTool(), text: true },
  { id: 'note', icon: 'footnote', tip: 'Footnote', key: 'Mod+Alt+F', run: () => writer.insertNote(), text: true },
  { id: 'insert', icon: 'plus', tip: 'Insert', menu: insertItems, text: true },
  '~',
  { id: 'm-write', mode: 'write', icon: 'pen', tip: 'Write and edit', label: 'Write', run: () => actions.mode('write') },
  { id: 'm-code', mode: 'code', icon: 'code', tip: 'Edit the markup', label: 'Code', run: () => actions.mode('code') },
  { id: 'm-preview', mode: 'preview', icon: 'device', tip: 'See the book as on an e-reader', key: 'F9', label: 'Preview', run: () => actions.mode('preview') },
  '|',
  { id: 'cover', icon: 'book', tip: 'Design cover', label: 'Cover', run: () => tools.coverTool() },
  { id: 'check', icon: 'verified', tip: 'Check book', key: 'F8', run: () => tools.checkTool() },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: () => toggleInspector() },
];

function buildToolbar() {
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only.m-first')); continue; }
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, 'aria-label': t(item.tip), dataset: { id: item.id, mode: item.mode || '', always: item.always ? '1' : '', text: item.text ? '1' : '' } });
    if (item.id !== 'style') b.innerHTML = icon(item.icon, 20);
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    if (item.menu) { b.classList.add('has-menu'); b.append(el('span.tb-caret', { html: icon('chevronDown', 10) })); b.dataset.menuTrigger = ''; }
    b.addEventListener('mousedown', e => e.preventDefault()); // the cursor stays in the text
    b.addEventListener('click', () => {
      if (item.menu) { const r = b.getBoundingClientRect(); showMenu(item.menu(), r.left, r.bottom + 4); return; }
      item.run();
    });
    nodes.push(b);
  }
  $('#toolbar').replaceChildren(...nodes);
  updateToolbar();
}

let sel = { type: 'none' };
function updateToolbar() {
  const d = state.active, off = noText();
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const { id, mode, text } = b.dataset;
    b.disabled = id === 'sidebar' || id === 'inspector' ? !d && isMobile() : !d && !b.dataset.always || !!text && off;
    const set = v => { b.classList.toggle('on', v); b.setAttribute('aria-pressed', String(v)); };
    if (mode) set(!!d && state.mode === mode);
    if (['bold', 'italic', 'ul', 'ol'].includes(id)) set(!off && !!sel[id]);
    if (id === 'style') b.querySelector('.tb-label').textContent = t((!off && PARA_STYLES.find(s => s[0] === sel.style)?.[1]) || 'Paragraph');
    if (id === 'undo') b.disabled = !d?.canUndo && !(d && writer.pending);
    if (id === 'redo') b.disabled = !d?.canRedo;
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}

on('selection', s => { sel = s; updateToolbar(); });
on('typing', updateToolbar);
on('mode', () => { updateToolbar(); renderStatus(); });
on('chapter', () => { updateToolbar(); renderStatus(); });
on('shown', () => updateToolbar());
on('zoom', renderStatus);
on('undo', undo);
on('redo', redo);
on('coverclick', () => tools.coverTool());
on('dropfiles', files => openFiles(files));
on('followlink', ({ href, from }) => {
  if (isExternal(href)) { if (/^(https?|mailto):/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer'); return; }
  const r = resolvePath(from.path, href), ch = state.active.chapterByPath(r.path);
  if (ch) emit('open', { id: ch.id, frag: r.frag }); else toast(t('The target of this link does not exist.'), { kind: 'warn' });
});
on('pagemenu', ({ x, y }) => {
  if (noText()) { actions.pageMenu(state.chapterId, x, y); return; }
  const s = writer.info(), link = s.link;
  showMenu([
    ...(s.type === 'image' ? [{ label: 'Replace…', icon: 'open', action: () => actions.replaceSelected() }, { label: 'Use as cover', icon: 'image', action: () => actions.useAsCover(writer.image?.getAttribute('data-ebs-a-src'), true) }, { label: 'Delete', icon: 'trash', action: () => writer.removeImage() }] : [
      { label: 'Cut', key: 'Mod+X', action: () => { writer.win.focus(); writer.fd.execCommand('cut'); }, disabled: () => s.collapsed },
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => { writer.win.focus(); writer.fd.execCommand('copy'); }, disabled: () => s.collapsed },
      ...(navigator.clipboard?.readText ? [{ label: 'Paste', key: 'Mod+V', action: pasteText }] : []),
      '-',
      ...(link ? [{ label: 'Open link', icon: 'link', action: () => emit('followlink', { href: link, from: viewer.chapter }) }] : []),
      { label: link ? 'Edit link…' : 'Link…', icon: 'link', key: 'Mod+K', action: () => tools.linkTool() },
      { label: 'Footnote', icon: 'footnote', key: 'Mod+Alt+F', action: () => writer.insertNote() },
      '-',
      { label: 'Paragraph style', icon: 'paragraph', submenu: styleItems() },
      { label: 'Alignment', icon: 'alignLeft', submenu: alignItems() },
      ...(inTable() ? [{ label: 'Table', icon: 'table', submenu: tableItems() }] : []),
      { label: 'Clear formatting', icon: 'clearFormat', action: () => writer.clearFormat() },
      '-',
      { label: 'Split page at the cursor', icon: 'split', key: 'Mod+Shift+Enter', action: () => actions.splitPage() },
    ]),
  ], x, y);
});
async function pasteText() {
  try {
    let html = '';
    for (const item of (await navigator.clipboard.read?.()) || []) if (item.types.includes('text/html')) html = await (await item.getType('text/html')).text();
    const text = await navigator.clipboard.readText();
    writer.win.focus();
    writer.insertHtml(html, text);
  } catch { toast(t('Your browser only allows pasting with {key}.', { key: keyLabel('Mod+V') }), { kind: 'warn' }); }
}

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const zoomSel = el('button.zoom-val', { id: 'zoomVal', 'data-tip': 'Actual size', onclick: () => viewer.zoomTo(1) });
  $('#statusbar').replaceChildren(
    el('div.sb-group.sb-info', { id: 'sbInfo' }),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group', { id: 'sbZoom' },
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', html: icon('zoomOut', 16), onclick: () => viewer.zoomStep(-1) }),
      zoomSel,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', html: icon('zoomIn', 16), onclick: () => viewer.zoomStep(1) })));
}

function renderStatus() {
  const info = $('#sbInfo');
  if (!info) return;
  const d = state.active, ch = viewer.chapter;
  $('#sbZoom').hidden = !d || state.mode !== 'write';
  $('#zoomVal').textContent = `${Math.round(viewer.zoom * 100)} %`;
  if (!d || !ch) { info.textContent = ''; return; }
  const n = d.chapters.indexOf(ch) + 1, total = t('{n} words in the book', { n: d.totalWords.toLocaleString() });
  info.textContent = isMobile() ? `${n} / ${d.chapters.length} · ${total}` : [t('Page {n} of {m}', { n, m: d.chapters.length }), KINDS[ch.kind].special ? null : t('{n} words', { n: d.words(ch).toLocaleString() }), total].filter(Boolean).join(' · ');
}

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open) sidebar.show(sidebar.tab || 'pages');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  sidebar.show(document.body.classList.contains('side-collapsed') ? sidebar.tab || 'pages' : null);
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
    const mv = ev => { const w = Math.max(210, Math.min(480, start + ev.clientX - sx)); document.documentElement.style.setProperty('--side-w', `${w}px`); };
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();

// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Book', [['Mod+Alt+N', 'New e-book'], ['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as'], ['Mod+E', 'Export'], ['Mod+Enter', 'New chapter'], ['Mod+Shift+Enter', 'Split page at the cursor'], ['Alt+PageDown', 'Next page'], ['Alt+PageUp', 'Previous page'], ['F8', 'Check book']]],
    ['Text', [['Mod+B', 'Bold'], ['Mod+I', 'Italic'], ['Mod+U', 'Underline'], ['Mod+K', 'Link'], ['Mod+Alt+F', 'Footnote'], ['Mod+Alt+1', 'Chapter title'], ['Mod+Alt+2', 'Heading'], ['Mod+Alt+3', 'Subheading'], ['Mod+Alt+0', 'Paragraph'], ['Mod+Shift+8', 'Bulleted list'], ['Mod+Shift+7', 'Numbered list']]],
    ['View', [['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Mod+F', 'Find and replace'], ['F9', 'Reading preview'], ['Mod+=', 'Zoom in'], ['Mod+-', 'Zoom out'], ['Mod+0', 'Actual size'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 780, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', keyLabel(k))), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About E-book Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', APP),
      el('p', t('An e-book editor that runs entirely in your browser. Your books are opened, edited and saved on this computer and are never uploaded anywhere.')),
      el('p', t('It reads EPUB 2 and EPUB 3 and writes EPUB 3 files that also open on older e-readers.')),
      el('p.muted', t('Built with fflate, marked and the fonts Source Serif, IBM Plex Sans, Abril Fatface, Bebas Neue, DM Serif Display, Poppins and Great Vibes. Works offline once loaded.'))),
  });
}

// ─── Start screen & recent files ──────────────────────────────────────────────

let recentCache = [];

function recentMenuItems() {
  return recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'file', action: () => openRecent(r) }));
}

async function openRecent(r) {
  const open = state.docs.find(d => d.recentId === r.id);
  if (open) { activate(open); return; }
  try {
    if (r.handle) {
      if ((await r.handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
        const res = await r.handle.requestPermission?.({ mode: 'readwrite' });
        if (res !== 'granted' && (await r.handle.requestPermission?.({ mode: 'read' })) !== 'granted') return;
      }
      await openFile(await r.handle.getFile(), { handle: r.handle, recentId: r.id });
      return;
    }
    if (r.bytes) { await openFile(new File([r.bytes], r.name, { type: EPUB }), { recentId: r.id }); return; }
  } catch (err) { console.warn(err); }
  toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
}

const thumbTimers = new Map();
function scheduleThumb(d, delay = 4000) {
  if (!d.recentId) return;
  clearTimeout(thumbTimers.get(d.id));
  thumbTimers.set(d.id, setTimeout(async () => {
    try {
      const url = state.docs.includes(d) && await coverUrl(d);
      if (!url) return;
      const img = new Image(); img.src = url; await img.decode();
      const c = document.createElement('canvas'); c.width = 180; c.height = Math.round(180 * img.naturalHeight / img.naturalWidth);
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
      recent.setThumb(d.recentId, c.toDataURL('image/jpeg', 0.8), d.chapters.length);
    } catch { /* no picture then */ }
  }, delay));
}

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), lostDrafts()]);
  recentCache = list;
  if (state.active) return;
  const card = (ic, title, desc, fn, id) => el('button.start-card', { onclick: fn, dataset: { task: id } },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const tile = (r, { name, meta, thumb, tip, open, remove }) => el('button.recent', { title: name, onclick: open },
    el('div.recent-thumb', thumb ? el('img', { src: thumb, alt: '' }) : el('span', { html: icon('bookOpen', 32) })),
    el('div.recent-name', name), el('div.recent-meta', meta),
    el('span.recent-x', { 'data-tip': tip, html: icon('close', 12), onclick: async e => { e.stopPropagation(); await remove(); renderStart(); } }));
  $('#start').replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP), el('p', t('Write, edit and publish EPUB e-books. Everything happens on your computer; nothing is uploaded.')))),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('bookOpen', 34) }),
      el('div.sd-title', t('Drop an EPUB, Word, Markdown or text file here')),
      el('div.sd-sub', t('or')),
      el('div.row.center',
        el('button.btn.primary.lg', { onclick: () => tools.newBookTool() }, t('New e-book')),
        el('button.btn.lg', { onclick: openDialog }, t('Open…'))),
      el('div.sd-keys', `${keyLabel('Mod+Alt+N')} · ${keyLabel('Mod+O')}`)),
    lost.length ? el('div.start-recent.start-lost', el('div.start-h', el('span', t('Not saved yet'))), el('p.field-hint', t('These books were open when the window closed. Nothing is lost.')),
      el('div.recent-grid', ...lost.map(d => tile(d, { name: d.title || d.name, meta: new Date(d.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }), tip: 'Discard', open: () => recoverDraft(d), remove: async () => { if (await confirmDialog('Discard draft', t('Delete the unsaved version of "{name}"?', { name: d.title || d.name }), { ok: 'Discard', danger: true })) await drafts.remove(d.id); } })))) : null,
    el('div.start-grid',
      card('bookOpen', 'Write a new e-book', 'Novel, guide or poetry, with ready-made pages', () => tools.newBookTool(), 'new'),
      card('pen', 'Edit an EPUB file', 'Change text, pictures, chapters and design', () => openThen(() => {}), 'edit'),
      card('word', 'Word to EPUB', 'Headings become chapters, footnotes and pictures stay', () => importPick('.docx,.odt,.ott'), 'word'),
      card('markdown', 'Markdown or text to EPUB', 'Also web pages, several files at once', () => importPick('.md,.markdown,.txt,.html,.htm'), 'markdown'),
      card('image', 'Design a book cover', 'Eight layouts with your own picture and colours', coverTask, 'cover'),
      card('print', 'EPUB to PDF', 'In book format with page numbers', () => openThen(() => tools.printTool()), 'pdf'),
      card('info', 'Edit title, author and cover', 'Fix the details your e-reader shows', () => openThen(() => actions.inspector('book')), 'details'),
      card('verified', 'Check an EPUB', 'Find broken links, missing pictures and descriptions', () => openThen(() => tools.checkTool()), 'check')),
    el('p.start-privacy', el('span', { html: icon('shield', 15) }), el('strong', t('Offline · private')), el('span.sep', '·'), t('Your books never leave this device: no upload, no account, works offline.'), checkNote()),
    list.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent books')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))),
    el('div.recent-grid', ...list.slice(0, 12).map(r => tile(r, { name: r.name, meta: new Date(r.date).toLocaleDateString(), thumb: r.thumb, tip: 'Remove from list', open: () => openRecent(r), remove: () => recent.forget(r.id) })))) : null,
  ));
}

async function importPick(accept) { const files = await pick({ accept, multiple: true }); if (files.length) tools.importTool(files); }
async function coverTask() {
  tools.createNew({ template: 'blank', author: prefs('author') || '' });
  await viewer.job;
  tools.coverTool();
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = t(state.active ? 'Drop a book, a manuscript or pictures' : 'Drop a book or a manuscript to open it'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0; document.body.classList.remove('dragging-files');
    const files = [...e.dataTransfer.files];
    const waits = [...(e.dataTransfer.items || [])].map(i => i.getAsFileSystemHandle?.().catch(() => null) ?? null); // must be asked for at once
    const handles = await Promise.all(waits);
    openFiles(files, handles.length === files.length ? handles : []);
  });
  // Dropping onto the page itself never reaches this window's dragleave
  on('dropfiles', () => { depth = 0; document.body.classList.remove('dragging-files'); });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));

function onKey(e) {
  if (document.querySelector('.backdrop.show')) return;
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase(), d = state.active;
  const inFrame = e.view !== window, typing = !inFrame && isTyping(e.target);
  const run = fn => { e.preventDefault(); fn(); };
  if (e.isComposing) return;

  if (mod && e.altKey && !e.getModifierState('AltGraph')) {
    if (e.code === 'KeyN') return run(() => tools.newBookTool());
    if (inFrame && e.code === 'KeyF' && !noText()) return run(() => writer.insertNote());
    const st = { Digit0: 'p', Digit1: 'h1', Digit2: 'h2', Digit3: 'h3' }[e.code];
    if (inFrame && st && !noText()) return run(() => writer.setStyle(st));
    return;
  }
  if (mod && !e.altKey) {
    const fixed = { o: openDialog, s: () => (e.shiftKey ? saveAs() : save()), e: () => d && tools.exportTool(), f: () => d && find(), w: isMac && d ? () => closeDoc(d) : null }[k];
    if (fixed) return run(fixed);
    if (!isMac && e.key === 'F4' && d) return run(() => closeDoc(d));
    if (!d) return;
    if (e.key === 'Enter' && !typing) return run(() => (e.shiftKey ? actions.splitPage() : actions.addPage('chapter')));
    if (!typing) {
      if (k === 'z') return run(e.shiftKey ? redo : undo);
      if (k === 'y') return run(redo);
      if (k === '=' || k === '+') return run(() => viewer.zoomStep(1));
      if (k === '-') return run(() => viewer.zoomStep(-1));
      if (k === '0') return run(() => viewer.zoomTo(1));
    }
    if (inFrame && !noText()) {
      if (e.shiftKey && e.code === 'Digit8') return run(() => writer.list('ul'));
      if (e.shiftKey && e.code === 'Digit7') return run(() => writer.list('ol'));
      const f = { b: () => writer.inline('bold'), i: () => writer.inline('italic'), u: () => writer.inline('underline'), k: () => tools.linkTool() }[k];
      if (f && !e.shiftKey) return run(f);
    }
    return;
  }
  const fn = { F4: toggleSidebar, F6: toggleInspector, F8: () => d && tools.checkTool(), F9: () => d && actions.mode(state.mode === 'preview' ? 'write' : 'preview'), F11: toggleFullscreen }[e.key];
  if (fn) return run(fn);
  if (e.altKey && d && /^Page(Up|Down)$/.test(e.key)) return run(() => go(e.key === 'PageDown' ? 1 : -1));
  if (typing || inFrame) return;
  if (e.key === '?') { showShortcuts(); return; }
  if (d && state.mode === 'preview' && !e.target.closest?.('#sidebar')) viewer.preview.key(e);
}
document.addEventListener('keydown', onKey);
on('framekey', onKey);

addEventListener('beforeunload', e => {
  viewer.flush();
  if (state.docs.some(d => d.dirty)) { e.preventDefault(); e.returnValue = ''; }
});

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async params => {
    const handles = [...(params.files || [])];
    if (handles.length) openFiles(await Promise.all(handles.map(h => h.getFile())), handles);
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
document.body.classList.add('no-doc');
activate(null);

// Shared title-bar Export button (Save as PDF and Print in every app)
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: { docx: () => tools.buildExport('docx'), html: () => tools.buildExport('html'), txt: () => tools.buildExport('txt') },
  enabled: () => !!state.active,
  items: exportItems,
  pages: async () => { viewer.flush(); return { name: state.active.name, html: await tools.printHtml(state.active) }; },
});

// Start-page deep links: ?new=novel, ?task=cover
{
  const q = new URLSearchParams(location.search);
  if (q.has('new')) tools.newBookTool({ template: ['novel', 'nonfiction', 'poetry', 'blank'].includes(q.get('new')) ? q.get('new') : 'novel' });
  if (q.get('task') === 'cover') coverTask();
}

// Expose for debugging and tests
window.ebookStudio = { state, app, viewer, writer, sidebar, inspector, actions, tools, addDoc, openFile, openFiles, save, saveAs, undo, redo, closeDoc, activate, recoverDraft, lostDrafts, BookDoc };

// The window itself never scrolls
document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);

// ─── Entry pages, main page and "Open in…": ?task=<name>, with files (see shared/entry.js) ───
registerEntry({ active: () => !!state.active, tasks: { open: files => openFiles(files) } });
