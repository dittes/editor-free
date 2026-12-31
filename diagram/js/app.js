// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts and the
// actions every part of the interface calls.

import { state, emit, on, setTool, select, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { DiagramDoc, uid, emptyData } from './doc.js';
import { Viewer } from './viewer.js';
import { Sidebar, buildTemplate } from './sidebar.js';
import { Inspector } from './inspector.js';
import * as tools from './tools.js';
import * as formats from './formats.js';
import { SHAPES } from './shapes.js';
import { context, resolve, normalize, subtree, growth, LAYOUTS } from './tree.js';
import { buildScene, boundsOf, sceneSVG } from './scene.js';
import { layered } from './arrange.js';
import { loadFonts } from './text.js';
import { symbolsByName } from './symbols.js';
import { TEMPLATES } from './templates.js';
import * as recent from './recent.js';
import { unsaved } from '../../shared/unsaved.js';

const APP = 'Diagram Studio';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const viewer = new Viewer($('#viewer'));
const actions = {};
viewer.actions = actions;
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), actions });
const inspector = new Inspector($('#inspector'), viewer, actions);

const app = { viewer, actions, get doc() { return state.active; }, newDoc, saveFile, insertOrOpen };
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
  viewer.finishEditing();
  select(null);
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
      el('span.tab-icon', { html: icon('diagram', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New diagram', 'data-key': 'Mod+Alt+N', html: icon('plus', 16), onclick: () => newDoc() }));
}

// A copy of unsaved work stays in this browser until it is saved or closed
const keeper = unsaved('diagramstudio', {
  typing: () => !!viewer.editing, active: () => state.active,
  write: async (doc, live) => (doc.undoStack.length || doc.restored || live ? structuredClone({ ...doc.data, assets: doc.assets }) : null),
});
async function openUnsaved(r) {
  try {
    const doc = new DiagramDoc(r.name, r.bytes);
    doc.saved = '';
    doc.restored = true;
    keeper.replaces(doc, r.id);
    addDoc(doc);
  } catch (err) { console.warn(err); toast(t('"{name}" could not be opened. The file may be damaged.', { name: r.name }), { kind: 'error' }); }
}

function addDoc(doc) {
  state.docs.push(doc);
  keeper.watch(doc);
  doc.addEventListener('change', e => {
    void e;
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

/** Open a new tab. Without data the canvas starts empty. */
function newDoc(data, name) {
  const doc = new DiagramDoc(name || t('Untitled diagram'), data || emptyData());
  if (data) doc.saved = '';
  doc.recentId = null;
  addDoc(doc);
  return doc;
}

/** A generated diagram goes into the empty document that is open, or into a new tab. */
function insertOrOpen(data, name) {
  const d = state.active;
  if (!d || d.nodes.length || d.edges.length) return newDoc(data, name);
  d.change('Insert diagram', x => { x.theme = data.theme || x.theme; x.nodes = data.nodes; x.edges = data.edges; });
  if (!d.fileHandle && name) { d.name = name; renderChrome(); }
  viewer.fit();
  return d;
}

// ─── Opening files ────────────────────────────────────────────────────────────

const OPEN = ['.svg', '.drawio', '.xml', '.mmd', '.mermaid', '.csv', '.tsv', '.md', '.txt'];
const canOpen = n => OPEN.some(x => n.toLowerCase().endsWith(x)) || /\.dio$/i.test(n);
const isPicture = f => /^image\/(png|jpe?g|webp|gif|avif)$/.test(f.type);

/** Reads any supported text file. Returns [{ data, name, native }]. */
async function readFile(text, name) {
  const native = formats.readNative(text);
  if (native) return [{ data: native, name, native: true }];
  const low = name.toLowerCase(), base = tools.stem(name);
  if (/<mxfile|<mxGraphModel/.test(text.slice(0, 4000)) || /\.(drawio|dio)$/.test(low)) {
    const pages = await formats.readDrawio(text);
    const skipped = pages.reduce((a, p) => a + p.skipped, 0);
    if (skipped) toast(t('{n} parts of the file could not be imported.', { n: skipped }), { kind: 'warn', timeout: 6000 });
    const simple = pages.reduce((a, p) => a + p.simplified, 0);
    if (simple) toast(t('{n} special symbols are shown as plain boxes.', { n: simple }), { timeout: 6000 });
    return pages.filter(p => p.data.nodes.length || p.data.edges.length || pages.length === 1).map(p => ({ data: p.data, name: pages.length > 1 && p.name ? `${base} – ${p.name}` : base }));
  }
  if (/\.svg$/.test(low)) { toast(t('"{name}" is a picture without an editable diagram. Diagram Studio can reopen the SVG files it saved.', { name }), { kind: 'warn', timeout: 7000 }); return null; }
  const kind = /\.(csv|tsv)$/.test(low) ? 'org' : /\.(mmd|mermaid)$/.test(low) || /^\s*(```mermaid|graph\s|flowchart\s|mindmap\b|sequenceDiagram\b|classDiagram\b|erDiagram\b|stateDiagram\b)/m.test(text) ? 'mermaid' : 'outline';
  const src = kind === 'mermaid' ? text.match(/```mermaid\s*\n([\s\S]*?)```/)?.[1] || text : text;
  const data = tools.parseText(kind, src);
  return data ? [{ data, name: base }] : null;
}

async function openText(text, name, { handle = null, recentId = null } = {}) {
  const p = progress('Opening…');
  try {
    const list = await readFile(text, name);
    if (!list) { if (!/\.svg$/i.test(name)) toast(t('"{name}" does not contain a diagram that can be read.', { name }), { kind: 'error', timeout: 6000 }); return null; }
    let doc = null;
    for (const f of list) {
      doc = new DiagramDoc(f.name, f.data);
      doc.fileHandle = f.native ? handle : null;
      doc.recentId = list.length === 1 ? recentId || uid('r') : null;
      addDoc(doc);
    }
    if (list.length === 1) {
      const bytes = new TextEncoder().encode(text), d = doc;
      recent.remember({ id: d.recentId, name, size: bytes.length, handle, bytes: handle ? null : bytes }).then(id => { d.recentId = id; renderStartIfVisible(); scheduleRecentThumb(d, 400); });
    }
    return doc;
  } catch (err) {
    console.warn(err);
    toast(t('"{name}" could not be opened. The file may be damaged.', { name }), { kind: 'error', timeout: 6000 });
    return null;
  } finally { p.done(); }
}

async function findOpenByHandle(handle) {
  for (const d of state.docs) if (d.fileHandle && await d.fileHandle.isSameEntry?.(handle).catch(() => false)) return d;
  return null;
}

async function openFiles(files, handles = []) {
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (isPicture(f)) { if (!state.active) newDoc(); await insertPicture(f); continue; }
    if (!canOpen(f.name)) { toast(t('"{name}" cannot be opened here. Diagram Studio opens its own SVG files, draw.io, Mermaid, CSV and text outlines.', { name: f.name }), { kind: 'warn', timeout: 6000 }); continue; }
    const existing = handles[i] && (await findOpenByHandle(handles[i]));
    if (existing) { activate(existing); continue; }
    await openText(await f.text(), f.name, { handle: handles[i] || null });
  }
}

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('Diagrams'), accept: { 'image/svg+xml': ['.svg'], 'application/xml': ['.drawio', '.dio', '.xml'], 'text/plain': ['.mmd', '.mermaid', '.txt'], 'text/csv': ['.csv', '.tsv'], 'text/markdown': ['.md'] } }] });
      return openFiles(await Promise.all(handles.map(h => h.getFile())), handles);
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  const files = await pick({ accept: [...OPEN, '.dio'].join(), multiple: true });
  if (files.length) openFiles(files);
}

// ─── Saving ───────────────────────────────────────────────────────────────────

async function buildOutput(doc) {
  viewer.finishEditing();
  const snap = doc.snapshot();
  return { snap, bytes: new TextEncoder().encode(await formats.writeNative(doc)) };
}
const svgName = name => `${tools.stem(name)}.svg`;

async function save() {
  const doc = state.active;
  if (!doc) return false;
  if (doc.fileHandle?.createWritable) {
    try {
      const { bytes, snap } = await buildOutput(doc);
      const w = await doc.fileHandle.createWritable();
      await w.write(bytes); await w.close();
      doc.markSaved(snap);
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
  let bytes, snap;
  try { ({ bytes, snap } = await buildOutput(doc)); } catch (err) { console.error(err); toast(t('The diagram could not be saved: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); return false; }
  const handle = await saveFile(bytes, svgName(doc.name), 'image/svg+xml', { quiet: true });
  if (handle === false) return false;
  if (handle) doc.fileHandle = handle;
  doc.name = handle?.name || svgName(doc.name);
  doc.markSaved(snap);
  if (!prefs('savedHint')) { prefs('savedHint', true); toast(t('Saved as an SVG picture. Open it here again to keep editing.'), { kind: 'success', timeout: 6000 }); }
  recent.remember({ id: doc.recentId || uid('r'), name: doc.name, size: bytes.length, handle: handle || null, bytes: handle ? null : bytes }).then(id => { doc.recentId = id; scheduleRecentThumb(doc, 300); });
  return true;
}

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveFile(bytes, name, mime = 'application/octet-stream', { quiet = false } = {}) {
  const ext = name.split('.').pop().toLowerCase();
  if (window.showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: ext.toUpperCase(), accept: { [mime]: [`.${ext}`] } }] });
      const w = await handle.createWritable();
      await w.write(bytes); await w.close();
      if (!quiet) toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' });
      return handle;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    }
  }
  download(new Blob([bytes], { type: mime }), name);
  return null;
}

// ─── Actions ──────────────────────────────────────────────────────────────────

const doc = () => state.active;
const need = () => state.active || newDoc();
const ctxNow = () => context(doc().data);
const isTree = n => !!(n && (n.tree || n.parent));
const isBox = n => !!SHAPES[n.shape]?.container;

/** A free spot for a new object: the middle of the view, moved on until nothing is hidden. */
function freeSpot(w, h) {
  let [x, y] = viewer.centre();
  x = Math.round((x - w / 2) / 10) * 10; y = Math.round((y - h / 2) / 10) * 10;
  const taken = () => doc().nodes.some(n => !isBox(n) && x < n.x + n.w + 10 && x + w > n.x - 10 && y < n.y + n.h + 10 && y + h > n.y - 10);
  for (let i = 0; i < 40 && taken(); i++) { y += h + 30; if (i % 6 === 5) { y -= 6 * (h + 30); x += w + 40; } }
  return [x, y];
}

/** Puts a new node into the data; containers go behind everything else. */
const insertNode = n => { if (isBox(n)) doc().nodes.unshift(n); else doc().nodes.push(n); };

Object.assign(actions, {
  run: name => runTool(name),
  reveal(id) { const o = doc().get(id); if (!o) return; let p = o; const c = ctxNow(); if (c.hidden(id)) doc().change('Expand branch', () => { while (p?.parent) { p = c.byId.get(p.parent); delete doc().get(p.id).collapsed; } }); select(id); if (o.x !== undefined) viewer.reveal(id); if (isMobile()) closeSheets(); },
  editText(id) { viewer.startEditing(id); },

  /** Add a shape: at a point (dropped), in a rectangle (drawn) or in a free spot. */
  addShape(shape, at, rect) {
    need();
    const s = SHAPES[shape];
    if (!s) return;
    const text = s.container ? t(shape === 'lane' ? 'Lane' : 'Container') : s.table ? `${t('Table')}\n${t('Row')} 1\n${t('Row')} 2\n${t('Row')} 3` : shape === 'card' ? `${t('Name')}\n${t('Job title')}` : '';
    const n = { id: uid(), shape, text, x: 0, y: 0, w: s.w, h: s.h };
    if (rect) Object.assign(n, rect); else { const [x, y] = at ? [at[0] - s.w / 2, at[1] - s.h / 2] : freeSpot(s.w, s.h); n.x = Math.round(x); n.y = Math.round(y); }
    if (shape === 'note') n.c = 2;
    if (s.cat === 'plan') { n.c = 7; n.look = shape === 'wall' ? 'solid' : 'outline'; }
    if (s.container) n.c = 7;
    doc().change('Add shape', () => insertNode(n));
    select(n.id);
    if (isMobile()) closeSheets();
    viewer.reveal(n.id);
    if (rect || shape === 'text') viewer.startEditing(n.id, { merge: true });
  },

  /** The arrow next to a shape: a new shape on that side, connected. */
  quickAdd(id, side, { x, y, edge } = {}) {
    const d = doc(), from = d.get(id), c = ctxNow(), st = resolve(from, c);
    const shape = ['decision', 'terminator', 'diamond', 'connector', 'text', 'icon', 'image', 'card'].includes(st.shape) && st.shape !== 'card' ? (st.def.cat === 'flow' ? 'process' : 'round') : st.shape;
    if (st.def.life) { // the next participant, with a message to it
      const at = edge?.a.at ?? viewer.lifeY ?? from.h / 2, lives = d.nodes.filter(q => SHAPES[q.shape]?.life), right = side !== 'w';
      const q = { id: uid(), shape: 'lifeline', text: '', c: lives.length % 6, x: Math.round(x !== undefined ? x - from.w / 2 : right ? Math.max(...lives.map(k => k.x + k.w)) + 60 : Math.min(...lives.map(k => k.x)) - 60 - from.w), y: from.y, w: from.w, h: from.h };
      d.change('Add shape', () => { d.nodes.push(q); d.edges.push({ ...(edge || { id: uid('e'), ...viewer.edgeDefaults() }), route: 'straight', a: { id, at }, b: { id: q.id, at } }); });
      select(q.id); viewer.reveal(q.id); viewer.startEditing(q.id, { merge: true });
      return;
    }
    const s = SHAPES[shape], same = shape === st.shape, w = same ? from.w : s.w, h = same ? from.h : s.h;
    const n = { id: uid(), shape, text: '', x: 0, y: 0, w, h };
    if (same) for (const k of ['c', 'look', 'fill', 'stroke', 'color', 'size', 'sw', 'dash', 'bold']) if (from[k] !== undefined) n[k] = from[k];
    if (x === undefined) {
      const cx = from.x + from.w / 2, cy = from.y + from.h / 2, G = 60;
      if (side === 'e' || side === 'w') { n.x = side === 'e' ? from.x + from.w + G : from.x - G - w; n.y = cy - h / 2; } else { n.x = cx - w / 2; n.y = side === 's' ? from.y + from.h + G : from.y - G - h; }
      const horiz = side === 'e' || side === 'w', hits = () => d.nodes.some(q => !isBox(q) && n.x < q.x + q.w + 12 && n.x + w > q.x - 12 && n.y < q.y + q.h + 12 && n.y + h > q.y - 12);
      const x0 = n.x, y0 = n.y;
      for (let i = 1; i < 30 && hits(); i++) { const o = Math.ceil(i / 2) * (i % 2 ? 1 : -1); if (horiz) n.y = y0 + o * (h + 24); else n.x = x0 + o * (w + 24); }
    } else { n.x = x - w / 2; n.y = y - h / 2; }
    n.x = Math.round(n.x); n.y = Math.round(n.y);
    const e = { ...(edge || { id: uid('e'), ...viewer.edgeDefaults() }), a: { id, ...(side ? { p: side } : {}) }, b: { id: n.id } };
    d.change('Add shape', () => { d.nodes.push(n); d.edges.push(e); });
    select(n.id);
    viewer.reveal(n.id);
    viewer.startEditing(n.id, { merge: true });
  },

  async addIcon(sym, at) {
    if (!sym) return;
    need();
    const d = doc(), sel = viewer.selectedNodes();
    if (!at && sel.length === 1 && sel[0].shape === 'icon') { d.change('Replace icon', () => { d.get(sel[0].id).icon = sym.d; }); return; }
    const s = SHAPES.icon, [x, y] = at ? [at[0] - s.w / 2, at[1] - s.h / 2] : freeSpot(s.w, s.h);
    const name = sym.n.replace(/-/g, ' ');
    const n = { id: uid(), shape: 'icon', icon: sym.d, text: LANG === 'en' ? name[0].toUpperCase() + name.slice(1) : '', x: Math.round(x), y: Math.round(y), w: s.w, h: s.h };
    d.change('Add icon', () => d.nodes.push(n));
    select(n.id);
    viewer.reveal(n.id);
    if (isMobile()) closeSheets();
  },

  // ─── Trees ───

  addTree(kind) {
    need();
    const [tree, text] = { mind: [{ layout: 'mind', look: 'mind', line: 'curve' }, t('Main topic')], org: [{ layout: 'down', look: 'org', line: 'elbow' }, `${t('Name')}\n${t('Job title')}`], tree: [{ layout: 'right', look: 'tree', line: 'elbow' }, t('Question')] }[kind];
    const [x, y] = freeSpot(160, 50), root = { id: uid(), text, x, y, w: 0, h: 0, tree, ...(kind === 'tree' ? { look: 'solid' } : {}) };
    const kid = (s, i) => ({ id: uid(), parent: root.id, text: s, x: 0, y: 0, w: 0, h: 0, i });
    const kids = (kind === 'org' ? [1, 2] : [1, 2, ...(kind === 'mind' ? [3, 4] : [])]).map(i => kid(kind === 'org' ? `${t('Name')} ${i}\n${t('Job title')}` : kind === 'mind' ? `${t('Topic')} ${i}` : `${t('Option')} ${i}`)).map(({ i, ...q }) => q);
    doc().change('Add tree', () => doc().nodes.push(root, ...kids));
    select(root.id);
    if (doc().nodes.length === kids.length + 1) viewer.fit(); else viewer.reveal(root.id);
    if (isMobile()) closeSheets();
  },

  addChild(id, { side } = {}) {
    const d = doc(), p = d.get(id), c = ctxNow(), info = c.info.get(id), org = info.root?.tree?.look === 'org';
    const n = { id: uid(), parent: id, text: org ? `${t('Name')}\n${t('Job title')}` : t('New topic'), x: 0, y: 0, w: 0, h: 0, ...(p.tree?.layout === 'mind' && side ? { side } : {}) };
    d.change('Add topic', () => { delete d.get(id).collapsed; d.nodes.push(n); });
    select(n.id); viewer.reveal(n.id);
    viewer.startEditing(n.id, { merge: true });
  },

  addSibling(id, before = false) {
    const d = doc(), o = d.get(id);
    if (!o.parent) return actions.addChild(id);
    const org = ctxNow().info.get(id).root.tree.look === 'org';
    const n = { id: uid(), parent: o.parent, text: org ? `${t('Name')}\n${t('Job title')}` : t('New topic'), x: 0, y: 0, w: 0, h: 0, ...(o.side ? { side: o.side } : {}), ...(o.shape ? { shape: o.shape } : {}), ...(o.look ? { look: o.look } : {}) };
    d.change('Add topic', () => d.nodes.splice(d.nodes.indexOf(d.get(id)) + (before ? 0 : 1), 0, n));
    select(n.id); viewer.reveal(n.id);
    viewer.startEditing(n.id, { merge: true });
  },

  toggleCollapse(id) {
    const d = doc();
    if (!ctxNow().kids(id).length) return;
    d.change(d.get(id).collapsed ? 'Expand branch' : 'Collapse branch', () => { const o = d.get(id); if (o.collapsed) delete o.collapsed; else o.collapsed = true; });
  },
  collapseAll(on_) { const d = doc(), c = ctxNow(); d.change(on_ ? 'Collapse all' : 'Expand all', () => { for (const n of d.nodes) if (isTree(n) && c.kids(n.id).length) { if (on_ && n.parent) n.collapsed = true; else delete n.collapsed; } }); },

  /** Hang a topic below another one (in), or next to it (before, after). */
  moveTopic(id, targetId, pos, side) {
    const d = doc(), c = ctxNow();
    if (subtree(id, c).includes(targetId)) return;
    d.change('Move topic', () => {
      const o = d.get(id), q = d.get(targetId);
      delete o.side; delete o.tree;
      d.nodes.splice(d.nodes.indexOf(o), 1);
      if (pos === 'in') { o.parent = targetId; if (q.tree?.layout === 'mind') o.side = side; delete q.collapsed; d.nodes.push(o); } else { o.parent = q.parent; if (q.side) o.side = q.side; d.nodes.splice(d.nodes.indexOf(q) + (pos === 'after' ? 1 : 0), 0, o); }
    });
    select(id);
  },

  detachTopic(id, dx, dy) {
    const d = doc(), root = ctxNow().info.get(id).root;
    d.change('Detach', () => { const o = d.get(id), c = resolveSlot(o); delete o.parent; delete o.side; o.c = c; o.tree = { ...root.tree }; o.x = Math.round(o.x + dx); o.y = Math.round(o.y + dy); });
    select(id);
  },

  // ─── Editing ───

  deleteSelection() {
    const d = doc();
    if (!d || !state.selection.length) return;
    const c = ctxNow(), ids = new Set(state.selection);
    let next = null;
    const only = state.selection.length === 1 && c.byId.get(state.selection[0]);
    if (only?.parent) { const sib = c.kids(only.parent), i = sib.indexOf(only); next = (sib[i + 1] || sib[i - 1])?.id || only.parent; }
    for (const id of [...ids]) if (c.byId.has(id)) { if (d.get(id).locked) ids.delete(id); else subtree(id, c).forEach(q => ids.add(q)); }
    d.change('Delete', x => { x.nodes = x.nodes.filter(n => !ids.has(n.id)); x.edges = x.edges.filter(e => !ids.has(e.id)); });
    select(next);
  },

  duplicate({ inPlace = false } = {}) {
    const d = doc();
    if (!d || !state.selection.length) return;
    const clip = grab();
    const go = () => put(clip, inPlace ? 0 : 20);
    if (inPlace) { const ids = go(); normalize(d.data); viewer.render(); select(ids); } else { let ids; d.change('Duplicate', () => { ids = go(); }); select(ids); }
  },

  group() { const ns = viewer.selectedNodes().filter(n => !n.parent); if (ns.length < 2) return; const g = uid('g'), ids = ns.map(n => n.id); doc().change('Group', () => ids.forEach(id => { doc().get(id).group = g; })); select(ids); },
  ungroup() { const ids = viewer.selectedNodes().filter(n => n.group).map(n => n.id); if (ids.length) doc().change('Ungroup', () => ids.forEach(id => { delete doc().get(id).group; })); inspector.render(); },
  toggleLock() { const ids = [...state.selection], on_ = !doc().get(ids[0])?.locked; doc().change(on_ ? 'Lock' : 'Unlock', () => ids.forEach(id => { const o = doc().get(id); if (on_) o.locked = true; else delete o.locked; })); },

  order(front) {
    const ids = new Set(state.selection);
    doc().change(front ? 'Bring to front' : 'Send to back', x => { for (const k of ['nodes', 'edges']) { const a = x[k].filter(o => ids.has(o.id)), b = x[k].filter(o => !ids.has(o.id)); x[k] = front ? [...b, ...a] : [...a, ...b]; } });
  },

  reverseEdges() { const ids = viewer.selectedEdges().map(e => e.id); doc().change('Swap direction', () => ids.forEach(id => { const e = doc().get(id); [e.a, e.b] = [e.b, e.a]; if (e.pts) e.pts.reverse(); if (e.lt !== undefined) e.lt = 1 - e.lt; })); },

  align(where) {
    const ns = viewer.selectedNodes().filter(n => !n.parent && !n.locked), ids = ns.map(n => n.id);
    if (ns.length < 2) return;
    const b = viewer.box(ns);
    doc().change('Align', () => ids.forEach(id => { const n = doc().get(id); if (where === 'left') n.x = b.x; if (where === 'hcenter') n.x = Math.round(b.x + (b.w - n.w) / 2); if (where === 'right') n.x = b.x + b.w - n.w; if (where === 'top') n.y = b.y; if (where === 'vcenter') n.y = Math.round(b.y + (b.h - n.h) / 2); if (where === 'bottom') n.y = b.y + b.h - n.h; }));
  },
  distribute(axis) {
    const s = axis === 'x' ? 'w' : 'h', ns = viewer.selectedNodes().filter(n => !n.parent && !n.locked).sort((a, b) => a[axis] - b[axis]);
    if (ns.length < 3) return;
    const span = ns.at(-1)[axis] + ns.at(-1)[s] - ns[0][axis], gap = (span - ns.reduce((a, n) => a + n[s], 0)) / (ns.length - 1), ids = ns.map(n => n.id);
    doc().change('Distribute', () => { let p = ns[0][axis]; for (const id of ids) { const n = doc().get(id); n[axis] = Math.round(p); p += n[s] + gap; } });
  },

  /** Lay out the selected flowchart shapes, or all of them, along their connectors. */
  arrangeFlow(dir) {
    const d = doc(), sel = new Set(viewer.selectedNodes().length > 1 ? state.selection : d.nodes.map(n => n.id));
    const ok = n => sel.has(n.id) && !isTree(n) && !n.locked && !isBox(n) && !SHAPES[n.shape]?.life;
    const linked = new Set(d.edges.flatMap(e => [e.a.id, e.b.id]));
    if (!d.nodes.some(n => ok(n) && linked.has(n.id))) { toast(t('Connect some shapes first. Then this lays them out along the connectors.')); return; }
    if (!dir) { const s = d.edges.reduce((a, e) => { const p = d.get(e.a.id || ''), q = d.get(e.b.id || ''); return p && q && ok(p) && ok(q) ? a + Math.abs(q.x - p.x) - Math.abs(q.y - p.y) : a; }, 0); dir = s > 0 ? 'right' : 'down'; }
    d.change('Arrange', () => { const ns = d.nodes.filter(n => ok(n) && (linked.has(n.id) || viewer.selectedNodes().length > 1)), ids = new Set(ns.map(n => n.id)); layered(ns, d.edges, dir); for (const e of d.edges) if (ids.has(e.a.id) && ids.has(e.b.id)) { delete e.pts; delete e.a.p; delete e.b.p; } });
    if (viewer.selectedNodes().length < 2) viewer.fit();
  },

  async useTemplate(tpl, { newTab = false } = {}) {
    const data = await buildTemplate(tpl);
    if (newTab) newDoc(data, t(tpl.name)); else insertOrOpen(data, t(tpl.name));
    if (isMobile()) closeSheets();
  },

  async copyOutline() { try { await navigator.clipboard.writeText(formats.dataToOutline(doc().data)); toast(t('Outline copied.'), { kind: 'success' }); } catch { toast(t('The browser did not allow copying.'), { kind: 'warn' }); } },
});

/** The colour slot a topic has now, so that it keeps its colour when it is moved out of its tree. */
function resolveSlot(o) { return ctxNow().info.get(o.id)?.slot ?? 0; }

async function insertPicture(file, at) {
  need();
  const src = await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(file); });
  const img = new Image();
  try { img.src = src; await img.decode(); } catch { toast(t('"{name}" could not be opened. The file may be damaged.', { name: file.name }), { kind: 'error' }); return; }
  const k = Math.min(1, 320 / Math.max(img.naturalWidth, img.naturalHeight)), w = Math.max(12, Math.round((img.naturalWidth || 160) * k)), h = Math.max(12, Math.round((img.naturalHeight || 120) * k));
  const [x, y] = at ? [at[0] - w / 2, at[1] - h / 2] : freeSpot(w, h), d = doc();
  const n = { id: uid(), shape: 'image', img: d.addAsset(src), text: '', x: Math.round(x), y: Math.round(y), w, h };
  d.change('Add picture', () => d.nodes.push(n));
  select(n.id);
}
async function pickPicture() { const [f] = await pick({ accept: 'image/png,image/jpeg,image/webp,image/gif' }); if (f) insertPicture(f); }

// ─── Clipboard ────────────────────────────────────────────────────────────────

let clipboard = null, pasteCount = 0;

/** The selection as an independent piece of diagram. */
function grab() {
  const d = doc(), c = ctxNow(), ids = new Set(state.selection);
  for (const id of [...ids]) { const n = c.byId.get(id); if (!n) continue; subtree(id, c).forEach(q => ids.add(q)); if (isBox(n)) d.nodes.forEach(q => { if (q !== n && formats.inBox(q, n)) subtree(q.id, c).forEach(k => ids.add(k)); }); }
  const nodes = d.nodes.filter(n => ids.has(n.id)).map(n => {
    const q = structuredClone(n);
    if (q.parent && !ids.has(q.parent)) { const info = c.info.get(n.id); q.c = info.slot; q.was = q.parent; delete q.parent; delete q.side; q.tree = { ...info.root.tree }; }
    return q;
  });
  const edges = d.edges.filter(e => (ids.has(e.id) || (e.a.id && e.b.id)) && [e.a, e.b].every(q => !q.id || ids.has(q.id))).map(e => structuredClone(e));
  const assets = Object.fromEntries(nodes.filter(n => n.img).map(n => [n.img, d.assets[n.img]]));
  return { nodes, edges, assets };
}

/** Adds a grabbed piece with new ids and returns the ids to select. */
function put(clip, off = 0, at) {
  const d = doc(), map = new Map(), groups = new Map(), one = clip.nodes.filter(n => n.tree && n.was);
  for (const n of clip.nodes) map.set(n.id, uid());
  let dx = off, dy = off;
  if (at && clip.nodes.length) { const b = viewer.box(clip.nodes); dx = at[0] - b.x - b.w / 2; dy = at[1] - b.y - b.h / 2; }
  // A copied topic goes next to the original, not somewhere on the canvas
  const home = !at && one.length === 1 && one[0].was && d.get(one[0].was) && clip.nodes.every(n => n === one[0] || n.parent) ? one[0].was : null;
  for (const src of clip.nodes) {
    const n = structuredClone(src);
    n.id = map.get(src.id);
    if (n.parent) n.parent = map.get(n.parent);
    if (n.group) { if (!groups.has(n.group)) groups.set(n.group, uid('g')); n.group = groups.get(n.group); }
    if (n.img) n.img = d.addAsset(clip.assets[n.img]);
    n.x = Math.round(n.x + dx); n.y = Math.round(n.y + dy);
    if (src === one[0] && home) { n.parent = home; delete n.tree; }
    delete n.was;
    if (isBox(n)) { const i = d.nodes.findIndex(q => !isBox(q)); d.nodes.splice(i < 0 ? d.nodes.length : i, 0, n); } else d.nodes.push(n);
  }
  const edges = clip.edges.map(src => {
    const e = structuredClone(src);
    e.id = uid('e');
    for (const k of ['a', 'b']) if (e[k].id) e[k].id = map.get(e[k].id); else { e[k].x += dx; e[k].y += dy; }
    if (e.pts) e.pts = e.pts.map(p => [p[0] + dx, p[1] + dy]);
    d.edges.push(e);
    return e.id;
  });
  const roots = clip.nodes.filter(n => !n.parent).map(n => map.get(n.id));
  return roots.length ? roots : edges;
}

function copySelection(cut = false) {
  if (!doc() || !state.selection.length) return false;
  clipboard = grab(); pasteCount = 0;
  if (!clipboard.nodes.length && !clipboard.edges.length) return false;
  // plain text for other apps: an outline of what was copied
  navigator.clipboard?.writeText(clipboard.nodes.map(n => n.text).filter(Boolean).join('\n') || ' ').then(async () => { clipboard.text = await navigator.clipboard.readText?.().catch(() => null); }).catch(() => {});
  if (cut) actions.deleteSelection();
  return true;
}

function paste(at) {
  const d = doc();
  if (!d || !clipboard) return false;
  let ids;
  d.change('Paste', () => { ids = put(clipboard, 20 * ++pasteCount, at); });
  select(ids);
  if (ids[0]) viewer.reveal(ids[0]);
  return true;
}

// ─── Tools ────────────────────────────────────────────────────────────────────

function chooseTool(name) {
  if (!state.active) return;
  viewer.finishEditing();
  if (name !== 'select') select(null);
  setTool(name);
  if (isMobile()) closeSheets();
}

async function runTool(name, arg) {
  viewer.finishEditing();
  const map = {
    export: () => tools.exportTool(arg), textTo: () => tools.textTool(arg), templates: tools.templateTool, copyImage: tools.copyImage,
    drawio: () => tools.exportText('drawio'), mermaid: () => tools.exportText('mermaid'), outline: () => tools.exportText('outline'),
  };
  try { await map[name]?.(); } catch (err) {
    console.error(err);
    toast(t('Something went wrong: {msg}', { msg: err.message || String(err) }), { kind: 'error', timeout: 8000 });
  }
}

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() {
  const d = doc();
  if (!d) return;
  viewer.finishEditing();
  const label = d.undo();
  if (label) toastStatus(t('Undo: {what}', { what: t(label) }));
}

function redo() {
  const d = doc();
  if (!d) return;
  viewer.finishEditing();
  const label = d.redo();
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
const noSel = () => !state.selection.length;
const noNodes = n => () => !state.active || viewer.selectedNodes().length < n;
const treeSel = () => (state.active && state.selection.length === 1 && isTree(doc().get(state.selection[0])) ? doc().get(state.selection[0]) : null);

const alignItems = () => [
  { label: 'Left', icon: 'alignL', action: () => actions.align('left') }, { label: 'Centre', icon: 'alignCH', action: () => actions.align('hcenter') }, { label: 'Right', icon: 'alignR', action: () => actions.align('right') }, '-',
  { label: 'Top', icon: 'alignT', action: () => actions.align('top') }, { label: 'Middle', icon: 'alignCV', action: () => actions.align('vcenter') }, { label: 'Bottom', icon: 'alignB', action: () => actions.align('bottom') }, '-',
  { label: 'Distribute horizontally', icon: 'distH', action: () => actions.distribute('x'), disabled: noNodes(3) }, { label: 'Distribute vertically', icon: 'distV', action: () => actions.distribute('y'), disabled: noNodes(3) },
];
const arrangeItems = () => [
  { label: 'Top to bottom', icon: 'treeDown', action: () => actions.arrangeFlow('down') }, { label: 'Left to right', icon: 'treeRight', action: () => actions.arrangeFlow('right') },
  { label: 'Bottom to top', icon: 'treeUp', action: () => actions.arrangeFlow('up') }, { label: 'Right to left', icon: 'treeLeft', action: () => actions.arrangeFlow('left') },
];

function menus() {
  return [
    ['File', [
      { label: 'New diagram', icon: 'filePlus', key: 'Mod+Alt+N', action: () => newDoc() },
      { label: 'New from template…', icon: 'template', action: () => runTool('templates') },
      { label: 'Text to diagram…', icon: 'textTo', key: 'Mod+Shift+T', action: () => runTool('textTo') },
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
      { label: 'Cut', key: 'Mod+X', action: () => copySelection(true), disabled: noSel },
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copySelection(), disabled: noSel },
      { label: 'Copy as picture', icon: 'image', key: 'Mod+Shift+C', action: () => runTool('copyImage'), disabled: noDoc },
      { label: 'Paste', key: 'Mod+V', action: () => paste(), disabled: () => !clipboard || noDoc() },
      { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: () => actions.duplicate(), disabled: noSel },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: actions.deleteSelection, disabled: noSel },
      '-',
      { label: 'Select all', icon: 'selectAll', key: 'Mod+A', action: selectAll, disabled: noDoc },
      { label: 'Find text…', icon: 'search', key: 'Mod+F', action: () => sidebar.focusFind(), disabled: noDoc },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Actual size', key: 'Mod+0', action: () => viewer.zoomTo(1), disabled: noDoc },
      { label: 'Fit diagram', icon: 'fitPage', key: 'Mod+1', action: () => viewer.fit(), disabled: noDoc, checked: () => viewer.mode === 'fit' },
      { label: 'Zoom to selection', key: 'Mod+2', action: zoomToSelection, disabled: noSel },
      '-',
      { label: 'Show grid', icon: 'grid', key: "Mod+'", action: () => { viewer.toggleGrid(); emit('view'); }, checked: () => viewer.grid, disabled: noDoc },
      { label: 'Snap to grid and shapes', icon: 'magnet', action: () => { viewer.toggleSnap(); emit('view'); }, checked: () => viewer.snap, disabled: noDoc },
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
    ['Insert', [
      { label: 'Rectangle', icon: 'rect', key: 'R', action: () => chooseTool('shape:round'), disabled: noDoc },
      { label: 'Ellipse', icon: 'ellipse', key: 'O', action: () => chooseTool('shape:ellipse'), disabled: noDoc },
      { label: 'Decision', icon: 'diamond', key: 'D', action: () => chooseTool('shape:decision'), disabled: noDoc },
      { label: 'Text', icon: 'text', key: 'T', action: () => chooseTool('text'), disabled: noDoc },
      { label: 'Connector', icon: 'connect', key: 'C', action: () => chooseTool('connect'), disabled: noDoc },
      { label: 'Sticky note', icon: 'note', key: 'N', action: () => chooseTool('shape:note'), disabled: noDoc },
      { label: 'Container', icon: 'template', key: 'F', action: () => chooseTool('shape:container'), disabled: noDoc },
      '-',
      { label: 'More shapes…', icon: 'shapes', action: () => sidebar.focus('shapes', $('#rail')), disabled: noDoc },
      { label: 'Icon…', icon: 'symbol', key: 'I', action: () => sidebar.focusIcons(), disabled: noDoc },
      { label: 'Picture…', icon: 'image', action: pickPicture, disabled: noDoc },
      '-',
      { label: 'Mind map', icon: 'mindmap', action: () => actions.addTree('mind') },
      { label: 'Org chart', icon: 'orgchart', action: () => actions.addTree('org') },
      { label: 'Logic tree', icon: 'treeRight', action: () => actions.addTree('tree') },
    ]],
    ['Topic', [
      { label: 'Add subtopic', icon: 'topicChild', key: 'Tab', action: () => actions.addChild(treeSel().id), disabled: () => !treeSel() },
      { label: 'Add next topic', icon: 'topicSibling', key: 'Enter', action: () => actions.addSibling(treeSel().id), disabled: () => !treeSel()?.parent },
      { label: 'Add topic before', key: 'Shift+Enter', action: () => actions.addSibling(treeSel().id, true), disabled: () => !treeSel()?.parent },
      { label: 'Edit text', icon: 'editText', key: 'F2', action: () => viewer.startEditing(state.selection[0]), disabled: () => state.selection.length !== 1 },
      '-',
      { label: 'Collapse or expand', icon: 'collapse', key: 'Mod+.', action: () => actions.toggleCollapse(treeSel().id), disabled: () => !treeSel() },
      { label: 'Collapse all', action: () => actions.collapseAll(true), disabled: () => !doc()?.nodes.some(n => n.tree) },
      { label: 'Expand all', action: () => actions.collapseAll(false), disabled: () => !doc()?.nodes.some(n => n.tree) },
      { label: 'Detach', icon: 'detach', action: () => actions.detachTopic(treeSel().id, 60, 60), disabled: () => !treeSel()?.parent },
      '-',
      { label: 'Tree layout', icon: 'treeMind', disabled: () => !treeSel(), submenu: LAYOUTS.map(([v, l, ic]) => ({ label: l, icon: ic, checked: () => rootOfSel()?.tree.layout === v, action: () => doc().change('Tree layout', () => { rootOfSel().tree.layout = v; }) })) },
    ]],
    ['Arrange', [
      { label: 'Arrange flowchart', icon: 'arrange', submenu: arrangeItems(), disabled: noDoc },
      { label: 'Align', icon: 'alignCH', submenu: alignItems(), disabled: noNodes(2) },
      '-',
      { label: 'Group', icon: 'group', key: 'Mod+G', action: actions.group, disabled: noNodes(2) },
      { label: 'Ungroup', icon: 'ungroup', key: 'Mod+Shift+G', action: actions.ungroup, disabled: () => !state.active || !viewer.selectedNodes().some(n => n.group) },
      '-',
      { label: 'Bring to front', icon: 'bringFront', key: 'Mod+Shift+]', action: () => actions.order(true), disabled: noSel },
      { label: 'Send to back', icon: 'sendBack', key: 'Mod+Shift+[', action: () => actions.order(false), disabled: noSel },
      { label: 'Lock or unlock', icon: 'lock', key: 'Mod+L', action: actions.toggleLock, disabled: noSel },
      '-',
      { label: 'Swap direction', icon: 'swapEnds', action: actions.reverseEdges, disabled: () => !state.active || !viewer.selectedEdges().length },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Diagram Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}
const rootOfSel = () => { const n = treeSel(); return n && doc().get(ctxNow().info.get(n.id).root.id); };

function selectAll() {
  if (!state.active) return;
  setTool('select');
  const c = ctxNow();
  select([...doc().nodes.filter(n => !c.hidden(n.id)).map(n => n.id), ...doc().edges.map(e => e.id)]);
}
function zoomToSelection() {
  const items = viewer.scene.items.filter(i => state.selection.includes(i.id));
  if (items.length) viewer.fit(boundsOf(items));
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
  { id: 'open', icon: 'open', tip: 'Open…', key: 'Mod+O', run: openDialog, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { tool: 'select', icon: 'select', tip: 'Select', key: 'V' },
  { tool: 'hand', icon: 'hand', tip: 'Hand', key: 'H' },
  '|',
  { tool: 'shape:round', icon: 'rect', tip: 'Rectangle', key: 'R' },
  { tool: 'shape:ellipse', icon: 'ellipse', tip: 'Ellipse', key: 'O' },
  { tool: 'shape:decision', icon: 'diamond', tip: 'Decision', key: 'D' },
  { tool: 'text', icon: 'text', tip: 'Text', key: 'T' },
  { tool: 'shape:note', icon: 'note', tip: 'Sticky note', key: 'N' },
  { tool: 'connect', icon: 'connect', tip: 'Connector', key: 'C', label: 'Connector' },
  '|',
  { id: 'child', icon: 'topicChild', tip: 'Add subtopic', key: 'Tab', run: () => actions.addChild(treeSel().id) },
  { id: 'sibling', icon: 'topicSibling', tip: 'Add next topic', key: 'Enter', run: () => actions.addSibling(treeSel().id) },
  '|',
  { id: 'arrange', icon: 'arrange', tip: 'Arrange flowchart', menu: arrangeItems },
  { id: 'align', icon: 'alignCH', tip: 'Align', menu: alignItems },
  '~',
  { id: 'templates', icon: 'template', tip: 'Templates', run: () => { sidebar.show('templates'); if (isMobile()) document.body.classList.add('side-open'); updateToolbar(); }, label: 'Templates' },
  { id: 'textTo', icon: 'textTo', tip: 'Text to diagram', key: 'Mod+Shift+T', run: () => runTool('textTo'), label: 'Text to diagram' },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: () => toggleInspector() },
];

function buildToolbar() {
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only.m-first')); continue; }
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'aria-label': t(item.tip), 'data-key': item.key || null, dataset: { id: item.id || '', tool: item.tool || '' }, html: icon(item.icon, 20) });
    if (item.mobile) b.classList.add('m-only'); else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    if (item.menu) { b.classList.add('has-menu'); b.append(el('span.tb-caret', { html: icon('chevronDown', 10) })); b.dataset.menuTrigger = ''; }
    b.addEventListener('click', () => {
      if (!state.active && !item.always) return;
      if (item.menu) { const r = b.getBoundingClientRect(); showMenu(item.menu(), r.left, r.bottom + 4); return; }
      if (item.tool) chooseTool(item.tool === state.tool && item.tool !== 'select' ? 'select' : item.tool); else item.run?.();
    });
    nodes.push(b);
  }
  $('#toolbar').replaceChildren(...nodes);
  updateToolbar();
}

function updateToolbar() {
  const d = state.active, tree = treeSel();
  document.body.classList.toggle('topic-selected', !!tree);
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const { tool, id } = b.dataset;
    b.disabled = !d && id !== 'open' && id !== 'sidebar' && id !== 'inspector';
    if (tool) { b.classList.toggle('on', state.tool === tool); b.setAttribute('aria-pressed', String(state.tool === tool)); }
    if (id === 'undo') b.disabled = !d?.canUndo;
    if (id === 'redo') b.disabled = !d?.canRedo;
    if (id === 'child') b.disabled = !tree;
    if (id === 'sibling') b.disabled = !tree?.parent;
    if (id === 'align') b.disabled = !d || viewer.selectedNodes().length < 2;
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}

on('tool', updateToolbar);
on('selection', () => { updateToolbar(); renderStatus(); });
on('layout', () => { if (viewer.mode === 'fit') viewer.fit(); });
on('zoom', () => renderZoom());
on('view', () => { renderStatus(); inspector.render(); });

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const zoomSel = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' });
  zoomSel.addEventListener('click', () => {
    const r = zoomSel.getBoundingClientRect();
    showMenu([{ label: 'Fit diagram', icon: 'fitPage', action: () => viewer.fit(), checked: viewer.mode === 'fit' }, '-',
      ...[0.25, 0.5, 1, 1.5, 2, 4].map(z => ({ label: `${Math.round(z * 100)} %`, raw: true, action: () => viewer.zoomTo(z), checked: viewer.mode === 'custom' && Math.abs(viewer.zoom - z) < 0.01 }))], r.left, r.top - 8 - 230);
  });
  $('#statusbar').replaceChildren(
    el('div.sb-group.sb-info', { id: 'sbInfo' }), el('div.sb-msg', { id: 'statusMsg' }), el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group',
      el('button.icon-btn.sm', { id: 'gridBtn', 'data-tip': 'Show grid', 'data-key': "Mod+'", html: icon('grid', 15), onclick: () => { viewer.toggleGrid(); emit('view'); } }),
      el('button.icon-btn.sm', { id: 'snapBtn', 'data-tip': 'Snap to grid and shapes', html: icon('magnet', 15), onclick: () => { viewer.toggleSnap(); emit('view'); } }),
      el('div.tb-sep'),
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', html: icon('zoomOut', 16), onclick: () => viewer.zoomStep(-1) }), zoomSel,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', html: icon('zoomIn', 16), onclick: () => viewer.zoomStep(1) }),
      el('button.icon-btn.sm', { id: 'fitBtn', 'data-tip': 'Fit diagram', 'data-key': 'Mod+1', html: icon('fitPage', 16), onclick: () => viewer.fit() })));
}

function renderStatus() {
  const d = state.active;
  document.body.classList.toggle('no-doc', !d);
  const info = $('#sbInfo');
  if (!info) return;
  if (!d) { info.textContent = ''; return; }
  const n = viewer.selectedNodes(), total = state.selection.length;
  info.textContent = total === 1 && treeSel() ? t('Tab: subtopic · Enter: next topic · F2: edit') : total === 1 && n.length ? `${t(SHAPES[n[0].shape]?.name || 'Shape')} · ${Math.round(n[0].w)} × ${Math.round(n[0].h)} px` : total ? t('{n} selected', { n: total }) : t('{n} shapes · {m} connectors', { n: d.nodes.length, m: d.edges.length });
  $('#gridBtn')?.classList.toggle('on', viewer.grid);
  $('#snapBtn')?.classList.toggle('on', viewer.snap);
  renderZoom();
}
function renderZoom() { const z = $('#zoomVal'); if (z) z.textContent = state.active ? `${Math.round(viewer.zoom * 100)} %` : ''; }

on('objmenu', ({ x, y }) => {
  const nodes = viewer.selectedNodes(), edges = viewer.selectedEdges(), tree = treeSel(), one = state.selection.length === 1;
  showMenu([
    one ? { label: 'Edit text', icon: 'editText', key: 'F2', action: () => viewer.startEditing(state.selection[0]) } : null,
    tree ? { label: 'Add subtopic', icon: 'topicChild', key: 'Tab', action: () => actions.addChild(tree.id) } : null,
    tree?.parent ? { label: 'Add next topic', icon: 'topicSibling', key: 'Enter', action: () => actions.addSibling(tree.id) } : null,
    tree && ctxNow().kids(tree.id).length ? { label: tree.collapsed ? 'Expand branch' : 'Collapse branch', icon: 'collapse', key: 'Mod+.', action: () => actions.toggleCollapse(tree.id) } : null,
    edges.length ? { label: 'Swap direction', icon: 'swapEnds', action: actions.reverseEdges } : null,
    '-',
    { label: 'Cut', key: 'Mod+X', action: () => copySelection(true) },
    { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copySelection() },
    { label: 'Copy as picture', icon: 'image', key: 'Mod+Shift+C', action: () => runTool('copyImage') },
    { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: () => actions.duplicate() },
    '-',
    nodes.length > 1 ? { label: 'Group', icon: 'group', key: 'Mod+G', action: actions.group } : null,
    nodes.some(n => n.group) ? { label: 'Ungroup', icon: 'ungroup', key: 'Mod+Shift+G', action: actions.ungroup } : null,
    nodes.length > 1 ? { label: 'Align', icon: 'alignCH', submenu: alignItems() } : null,
    { label: 'Bring to front', icon: 'bringFront', action: () => actions.order(true) },
    { label: 'Send to back', icon: 'sendBack', action: () => actions.order(false) },
    { label: 'Lock or unlock', icon: 'lock', key: 'Mod+L', action: actions.toggleLock },
    '-',
    { label: 'Delete', icon: 'trash', key: 'Delete', action: actions.deleteSelection },
  ].filter(Boolean), x, y);
});

on('canvasmenu', ({ x, y }) => {
  const at = viewer.menuAt;
  showMenu([
    { label: 'Add shape', icon: 'rect', action: () => { const s = SHAPES.round; actions.addShape('round', null, { x: Math.round(at[0] - s.w / 2), y: Math.round(at[1] - s.h / 2), w: s.w, h: s.h }); } },
    { label: 'Paste', key: 'Mod+V', action: () => paste(at), disabled: !clipboard },
    { label: 'Select all', icon: 'selectAll', key: 'Mod+A', action: selectAll },
    '-',
    { label: 'Arrange flowchart', icon: 'arrange', submenu: arrangeItems() },
    { label: 'Show grid', icon: 'grid', checked: viewer.grid, action: () => { viewer.toggleGrid(); emit('view'); } },
    { label: 'Fit diagram', icon: 'fitPage', key: 'Mod+1', action: () => viewer.fit() },
    '-',
    { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => runTool('export') },
  ], x, y);
});

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'shapes');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'shapes'); else sidebar.show(null);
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
    const mv = ev => { const w = Math.max(200, Math.min(480, start + ev.clientX - sx)); document.documentElement.style.setProperty('--side-w', `${w}px`); };
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); emit('layout'); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();

// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Tools', [['V', 'Select'], ['H', 'Hand (or hold Space)'], ['R', 'Rectangle'], ['O', 'Ellipse'], ['D', 'Decision'], ['T', 'Text'], ['N', 'Sticky note'], ['F', 'Container'], ['C', 'Connector'], ['I', 'Icons'], ['Escape', 'Back to Select']]],
    ['Mind maps and org charts', [['Tab', 'Add subtopic'], ['Enter', 'Add next topic'], ['Shift+Enter', 'Add topic before'], ['F2', 'Edit text'], ['Mod+.', 'Collapse or expand'], ['←↑→↓', 'Go to the next topic'], ['A–Z', 'Type over the topic']]],
    ['Editing', [['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Mod+C', 'Copy'], ['Mod+V', 'Paste'], ['Mod+D', 'Duplicate'], ['Delete', 'Delete'], ['Mod+A', 'Select all'], ['Mod+G', 'Group'], ['Mod+L', 'Lock or unlock'], ['←↑→↓', 'Nudge (Shift: 10 px)'], ['Alt', 'Drag a copy'], ['Mod+F', 'Find text…'], ['Mod+E', 'Export'], ['Mod+1', 'Fit diagram']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 820, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', keyLabel(k))), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About Diagram Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }), el('h2', APP),
      el('p', t('A diagram editor that runs entirely in your browser. Your diagrams are drawn, saved and exported on this computer and are never uploaded anywhere.')),
      el('p.muted', t('Built with pdf-lib, fontkit, fflate, Phosphor Icons and the Inter font. Works offline once loaded.'))),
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
      return openText(await f.text(), f.name, { handle: r.handle, recentId: r.id });
    }
    if (r.bytes) return openText(new TextDecoder().decode(r.bytes), r.name, { recentId: r.id });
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
  thumbTimers.set(d.id, setTimeout(async () => {
    try { recent.setThumb(d.recentId, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await sceneSVG(buildScene(d.data), { padding: 16 }))}`, 1); } catch { /* ignore */ }
  }, delay));
}

async function renderStartIfVisible() { recentCache = await recent.list(); if (!state.active) renderStart(); }

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), keeper.list()]);
  recentCache = list;
  if (state.active) return;
  const tpl = id => () => actions.useTemplate(TEMPLATES.find(x => x.id === id), { newTab: true });
  const card = (ic, title, desc, fn, id) => el('button.start-card', { onclick: fn, dataset: { task: id } }, el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.slice(0, 12).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('diagram', 32) })), el('div.recent-name', r.name), el('div.recent-meta', new Date(r.date).toLocaleDateString()),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  $('#start').replaceChildren(el('div.start-inner',
    el('div.start-hero', el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }), el('div', el('h1', APP), el('p', t('Draw flowcharts, mind maps and org charts. Everything happens on your computer; nothing is uploaded.')))),
    keeper.section(lost, { t, title: 'Unsaved diagrams from your last visit', open: openUnsaved, refresh: renderStart, icon: icon('diagram', 32), close: icon('close', 12) }),
    el('div.start-drop', { id: 'startDrop' }, el('div', { html: icon('open', 34) }), el('div.sd-title', t('Drop a diagram here to edit it')), el('div.sd-sub', t('SVG from Diagram Studio, draw.io, Mermaid, CSV or a text outline')),
      el('div.row.center', el('button.btn.primary.lg', { dataset: { task: 'new' }, onclick: () => newDoc() }, t('New diagram')), el('button.btn.lg', { onclick: openDialog }, t('Open…'))),
      el('div.sd-keys', `${keyLabel('Mod+Alt+N')} · ${keyLabel('Mod+O')}`)),
    el('div.start-grid',
      card('flowchart', 'Flowchart', 'Steps and decisions with connectors that route themselves', tpl('flowchart'), 'flowchart'),
      card('mindmap', 'Mind map', 'Type, press Tab and Enter, and the map lays itself out', tpl('mindmap'), 'mindmap'),
      card('orgchart', 'Org chart', 'Teams and reporting lines, also from a spreadsheet', tpl('org'), 'org'),
      card('template', 'All templates', 'Gantt, floor plan, family tree, UML, swimlanes, SWOT and more', () => runTool('templates'), 'templates'),
      card('textTo', 'Text to diagram', 'Turn an indented list into a mind map', () => runTool('textTo'), 'text'),
      card('fileText', 'CSV to org chart', 'Paste name, job title and manager from Excel', () => runTool('textTo', { kind: 'org' }), 'csv'),
      card('merge', 'Mermaid to diagram', 'Edit Mermaid code as a drawing', () => runTool('textTo', { kind: 'mermaid' }), 'mermaid'),
      card('open', 'Open draw.io files', 'Edit .drawio files and save them again', openDialog, 'drawio')),
    el('p.start-privacy', el('span', { html: icon('shield', 15) }), el('strong', t('Offline · private')), el('span.sep', '·'), t('Your diagrams never leave this device: no upload, no account, works offline.'), checkNote()),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent diagrams')), el('div.grow'), el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint'), has = (e, type) => [...(e.dataTransfer?.types || [])].includes(type);
  const own = e => has(e, 'text/x-diagram-shape') || has(e, 'text/x-diagram-icon');
  addEventListener('dragenter', e => { if (!has(e, 'Files')) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = t(state.active ? 'Drop to open in a new tab, or drop a picture to add it' : 'Drop to open'); });
  addEventListener('dragleave', e => { if (!has(e, 'Files')) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (has(e, 'Files') || own(e)) { e.preventDefault(); if (own(e)) e.dataTransfer.dropEffect = 'copy'; } });
  addEventListener('drop', async e => {
    if (own(e)) {
      e.preventDefault();
      if (!e.target.closest?.('#viewerWrap') || !state.active) return;
      const at = viewer.toWorld(e.clientX, e.clientY), shape = e.dataTransfer.getData('text/x-diagram-shape'), name = e.dataTransfer.getData('text/x-diagram-icon');
      if (shape) actions.addShape(shape, at); else actions.addIcon((await symbolsByName([name]))[name], at);
      return;
    }
    if (!has(e, 'Files')) return;
    e.preventDefault();
    depth = 0; document.body.classList.remove('dragging-files');
    const files = [...e.dataTransfer.files], at = state.active ? viewer.toWorld(e.clientX, e.clientY) : null;
    const handles = await Promise.all([...(e.dataTransfer.items || [])].map(i => i.getAsFileSystemHandle?.().catch(() => null) ?? null));
    if (at && files.length && files.every(isPicture)) { for (const f of files) await insertPicture(f, at); return; }
    openFiles(files, handles.length === files.length ? handles : []);
  });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));
let nudgeTimer = 0, nudgeBefore = null;
const endNudge = () => { clearTimeout(nudgeTimer); if (nudgeBefore) { const b = nudgeBefore; nudgeBefore = null; b.doc.commitFrom('Move', b.snap); } };

/** Arrow keys in a tree: the closest topic in that direction. */
function goTo(key, from) {
  const c = ctxNow(), root = c.info.get(from.id).root, D = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
  const cx = from.x + from.w / 2, cy = from.y + from.h / 2;
  let best = null;
  for (const n of doc().nodes) {
    if (n === from || c.info.get(n.id).root !== root || c.hidden(n.id)) continue;
    const dx = n.x + n.w / 2 - cx, dy = n.y + n.h / 2 - cy, ahead = dx * D[0] + dy * D[1], off = Math.abs(dx * D[1]) + Math.abs(dy * D[0]);
    const beyond = D[0] ? (D[0] > 0 ? n.x >= from.x + from.w - 4 : n.x + n.w <= from.x + 4) : D[1] > 0 ? n.y >= from.y + from.h - 4 : n.y + n.h <= from.y + 4;
    if (!beyond) continue;
    const kin = n.parent === from.id || from.parent === n.id || (n.parent && n.parent === from.parent) ? 0 : 120;
    const cost = ahead + off * 2 + kin;
    if (!best || cost < best[0]) best = [cost, n];
  }
  if (best) { select(best[1].id); viewer.reveal(best[1].id); }
}

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase(), typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show') || document.querySelector('.menu')) return;
  if (!e.key.startsWith('Arrow')) endNudge();

  if (mod && !e.altKey) {
    const handled = {
      o: openDialog, s: () => (e.shiftKey ? saveAs() : save()), e: () => state.active && runTool('export'), f: () => state.active && sidebar.focusFind(),
      '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1), 0: () => viewer.zoomTo(1), 1: () => viewer.fit(), 2: zoomToSelection,
      "'": () => { viewer.toggleGrid(); emit('view'); }, w: () => isMac && state.active && closeDoc(state.active),
    }[k];
    if (handled && (state.active || k === 'o') && !(typing && ['=', '+', '-', '0', '1', '2', "'"].includes(k))) { e.preventDefault(); handled(); return; }
    if (k === 't' && e.shiftKey) { e.preventDefault(); runTool('textTo'); return; }
    if (typing || !state.active) return;
    const act = { z: () => (e.shiftKey ? redo() : undo()), y: redo, d: () => actions.duplicate(), a: selectAll, g: () => (e.shiftKey ? actions.ungroup() : actions.group()), l: () => state.selection.length && actions.toggleLock(), '.': () => treeSel() && actions.toggleCollapse(treeSel().id) }[k]
      || (e.code === 'BracketRight' && (() => actions.order(true))) || (e.code === 'BracketLeft' && (() => actions.order(false)))
      || (k === 'c' && e.shiftKey && (() => runTool('copyImage'))) || (state.selection.length && { c: () => copySelection(), x: () => copySelection(true) }[k]);
    if (act) { e.preventDefault(); act(); }
    return;
  }
  if (mod && e.altKey && e.code === 'KeyN') { e.preventDefault(); newDoc(); return; }
  if (e.key === 'F4' && !e.ctrlKey) { e.preventDefault(); toggleSidebar(); return; }
  if (!isMac && e.ctrlKey && e.key === 'F4' && state.active) { e.preventDefault(); closeDoc(state.active); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (typing || !state.active) { if (e.key === '?' && !typing) showShortcuts(); return; }
  // Buttons keep Enter, Space and Tab for themselves
  const onCanvas = !e.target.closest?.('button, a, summary, [role="menuitem"]');

  if (e.key === 'Escape') { if (viewer.cancel()) return; if (state.tool !== 'select') setTool('select'); else select(null); return; }
  const tree = treeSel(), one = state.selection.length === 1 ? state.selection[0] : null;
  if (tree && onCanvas) {
    if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); actions.addChild(tree.id); return; }
    if (e.key === 'Enter') { e.preventDefault(); actions.addSibling(tree.id, e.shiftKey); return; }
    if (e.key.startsWith('Arrow')) { e.preventDefault(); goTo(e.key, tree); return; }
  }
  if (one && (e.key === 'F2' || (e.key === 'Enter' && onCanvas))) { e.preventDefault(); viewer.startEditing(one); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && state.selection.length) { e.preventDefault(); actions.deleteSelection(); return; }
  if (e.key.startsWith('Arrow') && state.selection.length) {
    e.preventDefault();
    const d = doc(), step = e.shiftKey ? 10 : 1, dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    nudgeBefore ||= { doc: d, snap: d.snapshot() };
    clearTimeout(nudgeTimer);
    const ids = new Set(state.selection);
    for (const n of viewer.selectedNodes()) if (isBox(n)) d.nodes.forEach(q => { if (!q.parent && formats.inBox(q, n)) ids.add(q.id); });
    for (const n of d.nodes) if (ids.has(n.id) && !n.parent && !n.locked) { n.x += dx; n.y += dy; }
    for (const q of viewer.selectedEdges()) for (const s of ['a', 'b']) if (!q[s].id) { q[s].x += dx; q[s].y += dy; }
    normalize(d.data); d.cached = undefined;
    viewer.render(); emit('objchange');
    nudgeTimer = setTimeout(endNudge, 450);
    return;
  }
  if (e.key === ' ' && onCanvas) { e.preventDefault(); if (!viewer.spaceDown) { viewer.spaceDown = true; viewer.root.classList.add('space-pan'); } return; }
  // Typing on a selected topic replaces its text
  if (tree && onCanvas && e.key.length === 1 && !e.altKey && !e.ctrlKey && !e.metaKey && /[\p{L}\p{N}]/u.test(e.key)) { e.preventDefault(); viewer.startEditing(tree.id, { replace: e.key }); return; }
  if (e.key === '?') { showShortcuts(); return; }
  if (e.altKey || e.shiftKey || e.ctrlKey || e.metaKey) return;
  if (k === 'i') { e.preventDefault(); sidebar.focusIcons(); return; }
  const tool = { v: 'select', h: 'hand', r: 'shape:round', o: 'shape:ellipse', d: 'shape:decision', t: 'text', n: 'shape:note', f: 'shape:container', c: 'connect' }[k];
  if (tool) { e.preventDefault(); chooseTool(tool); }
});
document.addEventListener('keyup', e => { if (e.key === ' ') { viewer.spaceDown = false; viewer.root.classList.remove('space-pan'); } });

document.addEventListener('paste', async e => {
  if (isTyping(e.target) || !state.active || document.querySelector('.backdrop.show')) return;
  const text = e.clipboardData?.getData('text/plain') || '', pic = [...(e.clipboardData?.files || [])].find(isPicture);
  e.preventDefault();
  const same = s => s.replace(/\r/g, '').trim();
  if (pic) { insertPicture(pic); return; }
  if (clipboard && (!text.trim() || same(text) === same(clipboard.text ?? (clipboard.nodes.map(n => n.text).filter(Boolean).join('\n'))))) { paste(); return; }
  if (!text.trim()) return;
  if (/^\s*(graph|flowchart|mindmap|sequenceDiagram|classDiagram|erDiagram|stateDiagram)\b/.test(text)) { runTool('textTo', { kind: 'mermaid', text }); return; }
  if (/<mxGraphModel|<mxfile/.test(text)) { openText(text, `${t('Pasted diagram')}.drawio`); return; }
  // Lines pasted on a topic become its subtopics
  const tree = treeSel(), rows = formats.parseOutline(text).slice(0, 500), d = doc();
  if (tree) {
    const path = [tree.id];
    d.change('Paste text', () => { delete d.get(tree.id).collapsed; for (const q of rows) { const n = { id: uid(), parent: path[q.level], text: q.text, x: 0, y: 0, w: 0, h: 0 }; path[q.level + 1] = n.id; d.nodes.push(n); } });
    return;
  }
  const [x, y] = freeSpot(200, 60), n = { id: uid(), shape: 'text', text: text.trim().slice(0, 5000), x, y, w: 260, h: 32, align: 'left' };
  d.change('Paste text', () => d.nodes.push(n));
  select(n.id);
});

addEventListener('beforeunload', e => { if (state.docs.some(d => d.dirty)) { e.preventDefault(); e.returnValue = ''; } });

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async params => { const hs = params.files || []; openFiles(await Promise.all(hs.map(h => h.getFile())), hs); });
}
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !navigator.webdriver) navigator.serviceWorker.register('sw.js').catch(() => {});

// ─── Export button (shared title-bar button; Save as PDF and Print in every app) ───

function exportItems() {
  return [
    { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => runTool('export') },
    { label: 'PNG picture…', icon: 'png', action: () => runTool('export', { format: 'png' }) },
    { label: 'SVG file…', icon: 'diagram', action: () => runTool('export', { format: 'svg' }) },
    { label: 'Copy as picture', icon: 'image', key: 'Mod+Shift+C', action: () => runTool('copyImage') },
    '-',
    { label: 'draw.io file…', icon: 'flowchart', action: () => runTool('drawio') },
    { label: 'Mermaid code…', icon: 'merge', action: () => runTool('mermaid') },
    { label: 'Outline as Markdown…', icon: 'outlineList', action: () => runTool('outline') },
  ];
}
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {
    can: () => !!(state.active.nodes.length || state.active.edges.length),
    png: async () => { viewer.finishEditing(); return { ...await tools.render(state.active, { format: 'png', background: true }), name: `${tools.stem(state.active.name)}.png` }; },
    mmd: () => { viewer.finishEditing(); return { data: formats.dataToMermaid(state.active.data), name: `${tools.stem(state.active.name)}.mmd` }; },
  },
  enabled: () => !!state.active, items: exportItems,
  savePdf: () => runTool('export', { format: 'pdf' }),
  pages: async () => { viewer.finishEditing(); return { name: state.active.name, pdf: (await tools.render(state.active, { format: 'pdf', page: 'a4', background: true })).bytes }; },
});

// ─── Start ────────────────────────────────────────────────────────────────────

buildMenubar();
buildToolbar();
$('#mBackdrop').addEventListener('click', closeSheets);
buildStatus();
activate(null);
// Text is measured with Inter: lay everything out again once the font is there
loadFonts().then(() => { for (const d of state.docs) normalize(d.data); viewer.render(); emit('fonts'); document.body.classList.add('fonts-ready'); }).catch(err => console.warn('fonts', err));

window.diagramStudio = { state, app, viewer, sidebar, inspector, actions, openText, save, tools, formats, newDoc, undo, redo, setTool, select, context, growth, TEMPLATES };

// The window itself never scrolls
document.addEventListener('scroll', () => { for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; } }, true);

// ─── Links to one template: ?new=<id> ───
{
  const tpl = TEMPLATES.find(x => x.id === new URLSearchParams(location.search).get('new'));
  if (tpl) actions.useTemplate(tpl, { newTab: true });
}

// ─── Entry pages, main page and "Open in…": ?task=<name>, with files (see shared/entry.js) ───
registerEntry({ active: () => !!state.active, tasks: { open: files => openFiles(files) } });
