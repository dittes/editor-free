// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts, the start
// screen and the actions every part of the interface calls.

import { state, emit, on, setTool, select, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac, promptDialog, confirmDialog } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { SiteDoc, uid, VIEWPORTS } from './doc.js';
import { Viewer, describeEl } from './viewer.js';
import { Sidebar, ELEMENTS } from './sidebar.js';
import { Inspector } from './inspector.js';
import * as tools from './tools.js';
import * as ops from './ops.js';
import { BLOCKS, EMAIL_BLOCKS, blockById, cssFor, assetFile, placeholderSvg } from './blocks.js';
import { initCheck, replaceTool, checkTool } from './check.js';
import { localize } from './samples.js';
import * as recent from './recent.js';
import { keepDrafts } from '../../shared/drafts.js';

const APP = 'Website Studio';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const viewer = new Viewer($('#viewer'));
const actions = {};
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), viewer, actions });
const inspector = new Inspector($('#inspector'), viewer, actions);

const app = {
  viewer, actions,
  get doc() { return state.active; },
  newDoc, saveFile, undo: () => undo(), addAssetFile: (f, o) => addAssetFile(f, o),
};
tools.initTools(app);
initCheck(app);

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
  viewer.flushCode();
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
      el('span.tab-icon', { html: icon(doc.kind === 'email' ? 'email' : 'globe', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New landing page', 'data-key': 'Mod+Alt+N', html: icon('plus', 16), onclick: () => runTool('newSite') }));
}

function addDoc(doc) {
  state.docs.push(doc);
  doc.addEventListener('change', e => {
    if (doc === state.active) renderChrome();
    if (!e.detail?.same) scheduleRecentThumb(doc);
  });
  doc.addEventListener('page', () => { if (doc === state.active) { renderStatus(); updateToolbar(); } });
  doc.addEventListener('saved', () => renderChrome());
  drafts.track(doc);
  activate(doc);
}

// Unsaved work survives a crash; text that is being typed right now counts too
const typing = doc => doc === state.active && state.editing && state.editing.innerHTML !== viewer.editBefore;
const drafts = keepDrafts({
  docs: () => state.docs,
  isDirty: doc => doc.dirty || !!typing(doc),
  toDraft: doc => {
    const data = { ...JSON.parse(doc.snapshot()), kind: doc.kind, activePageId: doc.activePageId, viewMode: doc.viewMode, fileKind: doc.fileKind };
    if (typing(doc)) data.pages.find(p => p.id === doc.page.id).bodyHtml = viewer.serialize();
    return { data, blobs: Object.fromEntries(doc.assets.map(a => [a.id, a.blob])) };
  },
  open: ({ data, blobs, name, handle, recentId }) => {
    const doc = newDoc({ ...data, assets: data.assets.map(a => ({ ...a, blob: blobs[a.id] })).filter(a => a.blob) }, name);
    Object.assign(doc, { fileHandle: handle, fileKind: data.fileKind, recentId });
    if (data.activePageId) doc.setActivePage(data.activePageId);
    return doc;
  },
  changed: () => renderStartIfVisible(),
});
viewer.onTyping = () => { if (state.active) drafts.soon(state.active); };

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
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  drafts.drop(doc);
  doc.destroy();
  return true;
}

/** Open a new tab from { pages, css, assets, kind }. */
function newDoc(data, name, { dirty = true } = {}) {
  const doc = new SiteDoc(name || t('Untitled website'), { viewport: isMobile() ? 'mobile' : 'desktop', ...data });
  doc.recentId = null;
  if (dirty) { doc.dirty = true; doc.savedVersion = -1; }
  addDoc(doc);
  renderChrome();
  return doc;
}

// ─── Opening files ────────────────────────────────────────────────────────────

const isHtmlName = n => /\.(html?|xhtml)$/i.test(n);
const isZipName = n => /\.zip$/i.test(n);
const isImage = f => /^image\//.test(f.type) || /\.(png|jpe?g|gif|webp|avif|svg|ico)$/i.test(f.name);

async function openBytes(bytes, name, { handle = null, recentId = null } = {}) {
  const p = progress('Opening…');
  try {
    let doc;
    if (isZipName(name)) {
      let data;
      try { data = await ops.importZip(bytes); } catch (err) {
        toast(err.message === 'no-html' ? t('"{name}" has no HTML pages in it.', { name }) : t('"{name}" could not be opened. The file may be damaged.', { name }), { kind: 'error', timeout: 6000 });
        return null;
      }
      doc = new SiteDoc(tools.stem(name), { ...data, viewport: isMobile() ? 'mobile' : 'desktop' });
      doc.fileKind = 'zip';
    } else {
      const text = new TextDecoder().decode(bytes);
      const { page, css, lang } = ops.importHtml(text, name);
      const email = /<table[\s>]/i.test(page.bodyHtml) && /width=["']?600/.test(page.bodyHtml) && !/<(header|nav|section)\b/i.test(page.bodyHtml);
      doc = new SiteDoc(name, { pages: [page], css, lang: lang || 'en', kind: email ? 'email' : 'site', viewport: isMobile() ? 'mobile' : 'desktop' });
      doc.fileKind = 'html';
      const missing = countMissingRefs(page.bodyHtml);
      if (missing) setTimeout(() => toast(t('{n} images on this page use files that are not part of it. Add them under Assets so they show up.', { n: missing }), { kind: 'warn', timeout: 7000 }), 600);
      if (/<script[\s>]/i.test(text)) setTimeout(() => toast(t('Scripts on this page are paused while you edit. They stay in the file and run on the exported site.')), 300);
    }
    doc.fileHandle = handle;
    doc.recentId = recentId || uid('r');
    addDoc(doc);
    recent.remember({ id: doc.recentId, name, size: bytes.length, handle, bytes: handle ? null : bytes }).then(id => {
      doc.recentId = id;
      renderStartIfVisible();
      scheduleRecentThumb(doc, 800);
    });
    return doc;
  } catch (err) {
    console.error(err);
    toast(t('"{name}" could not be opened. The file may be damaged.', { name }), { kind: 'error', timeout: 6000 });
    return null;
  } finally { p.done(); }
}

function countMissingRefs(html) {
  const body = ops.parseFragment(html);
  return [...body.querySelectorAll('img[src]')].filter(i => { const s = i.getAttribute('src'); return s && !/^(https?:|data:|\/\/|blob:)/i.test(s); }).length;
}

async function findOpenByHandle(handle) {
  for (const d of state.docs) if (d.fileHandle && await d.fileHandle.isSameEntry?.(handle).catch(() => false)) return d;
  return null;
}

async function openFiles(files, handles = [], { overViewer = false } = {}) {
  const images = files.filter(f => isImage(f) && !isHtmlName(f.name));
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (images.includes(f)) continue;
    if (!isHtmlName(f.name) && !isZipName(f.name) && f.type !== 'text/html') {
      toast(t('"{name}" is not an HTML file. Website Studio opens .html pages and .zip sites.', { name: f.name }), { kind: 'warn', timeout: 5000 });
      continue;
    }
    const existing = handles[i] && (await findOpenByHandle(handles[i]));
    if (existing) { activate(existing); continue; }
    await openBytes(new Uint8Array(await f.arrayBuffer()), f.name, { handle: handles[i] || null });
  }
  if (images.length) {
    if (!state.active) { toast(t('Open or create a website first, then add images to it.'), { kind: 'warn' }); return; }
    const added = await actions.addAssets(images);
    if (overViewer && added.length === 1 && viewer.ready) actions.insertImage(added[0]);
  }
}

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('Web pages'), accept: { 'text/html': ['.html', '.htm'], 'application/zip': ['.zip'] } }] });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles);
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  const files = await pick({ accept: '.html,.htm,.zip,text/html,application/zip', multiple: true });
  if (files.length) openFiles(files);
}

// ─── Saving ───────────────────────────────────────────────────────────────────

/** A single page without assets saves back as .html; anything else as a site ZIP. */
const saveKind = d => (d.pages.length === 1 && !d.assets.length && d.fileKind !== 'zip' ? 'html' : 'zip');

async function buildOutput(d, kind) {
  viewer.finishEditing();
  viewer.flushCode();
  if (kind === 'html') return new TextEncoder().encode(ops.pageDocument(d.site, d.page, { css: 'inline', pretty: d.fileKind === 'html' ? 'keep' : true }));
  return ops.exportZip(d.site, { pretty: true });
}

const outName = (d, kind) => (kind === 'html' ? (isHtmlName(d.name) ? d.name : `${ops.slugify(tools.stem(d.name))}.html`) : `${ops.slugify(tools.stem(d.name))}.zip`);

async function save() {
  const d = state.active;
  if (!d) return false;
  const kind = saveKind(d);
  if (d.fileHandle?.createWritable && (kind === 'zip') === isZipName(d.fileHandle.name)) {
    try {
      const bytes = await buildOutput(d, kind);
      const w = await d.fileHandle.createWritable();
      await w.write(bytes); await w.close();
      d.markSaved();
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
  const d = state.active;
  if (!d) return false;
  const kind = saveKind(d);
  let bytes;
  try { bytes = await buildOutput(d, kind); } catch (err) { console.error(err); toast(t('The website could not be saved: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); return false; }
  const handle = await saveFile(bytes, outName(d, kind), kind === 'html' ? 'text/html' : 'application/zip', { quiet: true });
  if (handle === false) return false;
  if (handle) { d.fileHandle = handle; d.name = handle.name; } else d.name = outName(d, kind);
  d.fileKind = kind;
  d.markSaved();
  if (kind === 'zip' && !handle) toast(t('Saved as a ZIP with all pages, styles and images. Open it here again to keep editing.'), { kind: 'success', timeout: 5000 });
  recent.remember({ id: d.recentId || uid('r'), name: d.name, size: bytes.length, handle: handle || null, bytes: handle ? null : bytes }).then(id => { d.recentId = id; scheduleRecentThumb(d, 300); });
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

// ─── Element actions ──────────────────────────────────────────────────────────

const doc = () => state.active;
const sel = () => (state.selection && state.selection !== viewer.body && state.selection.isConnected ? state.selection : null);

const ELEMENT_HTML = {
  heading: () => '<h2>New heading</h2>',
  paragraph: () => '<p>New paragraph. Double-click to write your text.</p>',
  button: () => '<a class="btn" href="#">Button</a>',
  list: () => '<ul>\n  <li>First item</li>\n  <li>Second item</li>\n  <li>Third item</li>\n</ul>',
  columns: () => '<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 2rem;">\n  <div>\n    <h3>First column</h3>\n    <p>Some text for the first column.</p>\n  </div>\n  <div>\n    <h3>Second column</h3>\n    <p>Some text for the second column.</p>\n  </div>\n</div>',
  divider: () => '<hr>',
  spacer: () => '<div style="height: 3rem;" aria-hidden="true"></div>',
};
const EMAIL_ELEMENT_HTML = {
  heading: () => '<h2>New heading</h2>',
  paragraph: () => '<p>New paragraph. Double-click to write your text.</p>',
  button: () => '<a class="button" href="#">Button</a>',
  divider: () => '<div class="divider">&nbsp;</div>',
  spacer: () => '<div style="height: 24px; line-height: 24px; font-size: 1px;">&nbsp;</div>',
};

Object.assign(actions, {
  deleteSelection() {
    const n = sel();
    if (!n) return;
    const next = n.nextElementSibling || n.previousElementSibling || n.parentElement;
    viewer.commit(`Delete ${describeEl(n).split(/[.#]/)[0]}`, () => n.remove());
    select(next && next !== viewer.body ? next : null);
  },

  duplicate() {
    const n = sel();
    if (!n) return;
    const c = n.cloneNode(true);
    c.removeAttribute('id');
    viewer.commit('Duplicate', () => n.after(c));
    select(c);
  },

  moveUp() { const n = sel(); if (n) viewer.move(n, -1); },
  moveDown() { const n = sel(); if (n) viewer.move(n, 1); },

  selectParent() {
    const n = sel();
    if (!n) return;
    const p = n.parentElement;
    select(p && p !== viewer.body ? p : null);
  },

  selectChild() {
    const n = state.selection || viewer.body;
    const c = n?.firstElementChild;
    if (c) select(c);
  },

  selectSibling(dir) {
    const n = sel();
    if (!n) { const first = viewer.body?.firstElementChild; if (first) select(first); return; }
    const s = dir > 0 ? n.nextElementSibling : n.previousElementSibling;
    if (s) select(s);
  },

  editText() {
    const n = sel();
    const tg = n && viewer.textTarget(n);
    if (tg) viewer.startEditing(tg);
    else if (n?.localName === 'img') actions.replaceImage(n);
  },

  insertBlock(id, where = null) {
    const d = doc();
    if (!d) { toast(t('Create or open a website first.')); return; }
    if (d.viewMode === 'code') viewer.setViewMode('split');
    const b = blockById(id) || EMAIL_BLOCKS.find(x => x.id === id);
    if (!b) return;
    viewer.finishEditing();
    const before = d.snapshot();
    // the block's styles and placeholder images come along, once
    const extraCss = BLOCKS.includes(b) && d.kind !== 'email' ? cssFor([id], d.css) : '';
    if (extraCss) d.css = `${d.css.replace(/\s*$/, '')}\n\n${extraCss}\n`;
    for (const a of b.assets || []) if (!d.assetByName(a.filename)) d.assets.push(d.storeAsset(assetFile(a)));
    if (d.css !== JSON.parse(before).css) viewer.sync();
    const node = viewer.insertHtml(b.html, `Insert ${b.name}`, where);
    // merge the CSS/asset change into the same undo step
    const top = d.undoStack.at(-1);
    if (top && node) top.snap = before;
    if (isMobile()) closeSheets();
  },

  insertElement(kind) {
    const d = doc();
    if (!d) return;
    if (kind === 'image') { actions.pickImage(); return; }
    const html = localize((d.kind === 'email' ? EMAIL_ELEMENT_HTML : ELEMENT_HTML)[kind]?.() || '');
    if (!html) return;
    const label = ELEMENTS.find(e => e[0] === kind)?.[2] || 'element';
    viewer.insertHtml(html, `Insert ${label.toLowerCase()}`, null, { section: false });
    if (isMobile()) closeSheets();
  },

  async pickImage() {
    const files = await pick({ accept: 'image/*', multiple: false });
    if (!files.length) return;
    const [a] = await actions.addAssets(files, { quiet: true });
    if (a) actions.insertImage(a);
  },

  insertImage(a) {
    const alt = a.filename.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
    viewer.insertHtml(`<img src="assets/${a.filename}" alt="${alt}">`, 'Insert image', null, { section: false });
  },

  async replaceImage(img) {
    const files = await pick({ accept: 'image/*', multiple: false });
    if (!files.length) return;
    const [a] = await actions.addAssets(files, { quiet: true });
    if (!a || !img.isConnected) return;
    viewer.commit('Replace image', () => { img.setAttribute('src', doc().assetUrl(a)); img.removeAttribute('srcset'); });
    select(img);
  },

  /** Add image files to the site's assets (one undo step). */
  async addAssets(files, { quiet = false } = {}) {
    const d = doc();
    if (!d || !files.length) return [];
    const added = [];
    const taken = new Set(d.assets.map(a => a.filename));
    const items = [];
    for (const f of files) {
      const filename = ops.uniqueName(ops.safeFilename(f.name, 'image'), taken);
      taken.add(filename);
      items.push({ filename, mime: f.type || ops.mimeOf(filename), blob: f });
    }
    d.change(items.length === 1 ? 'Add image' : 'Add images', () => { for (const it of items) { const a = d.storeAsset(it); d.assets.push(a); added.push(a); } });
    if (!quiet) toast(t('{n} files added to Assets.', { n: added.length }), { kind: 'success', timeout: 2200 });
    return added;
  },

  async importAssets() {
    const files = await pick({ accept: 'image/*,.svg,.ico', multiple: true });
    if (files.length) actions.addAssets(files);
  },

  assetMenu(a, x, y) {
    const d = doc();
    const img = sel()?.localName === 'img' ? sel() : null;
    const isImg = a.mime.startsWith('image/');
    showMenu([
      isImg ? { label: 'Insert on page', icon: 'image', action: () => actions.insertImage(a) } : null,
      img && isImg ? { label: 'Use for the selected image', icon: 'image', action: () => viewer.commit('Replace image', () => { img.setAttribute('src', d.assetUrl(a)); img.removeAttribute('srcset'); }) } : null,
      isImg ? { label: 'Use as social sharing image', icon: 'globe', action: () => d.change('Edit SEO settings', () => { d.page.meta.ogImage = `assets/${a.filename}`; }) } : null,
      isImg ? { label: 'Use as favicon', icon: 'favicon', action: () => d.change('Edit SEO settings', () => { for (const p of d.pages) p.meta.favicon = `assets/${a.filename}`; }) } : null,
      { label: 'Copy path', icon: 'copy', action: () => tools.copyText(`assets/${a.filename}`) },
      { label: 'Download', icon: 'download', action: () => download(a.blob, a.filename) },
      '-',
      { label: 'Rename…', icon: 'rename', action: () => actions.renameAsset(a) },
      { label: 'Delete', icon: 'trash', action: () => actions.deleteAsset(a) },
    ].filter(Boolean), x, y);
  },

  async renameAsset(a) {
    const d = doc();
    const name = await promptDialog('Rename file', 'File name', a.filename);
    if (!name || name === a.filename) return;
    const taken = new Set(d.assets.filter(x => x !== a).map(x => x.filename));
    let fn = ops.safeFilename(name, 'file');
    if (!/\.[a-z0-9]+$/i.test(fn)) fn += a.filename.match(/\.[^.]+$/)?.[0] || '';
    fn = ops.uniqueName(fn, taken);
    const re = new RegExp(`(\\./)?assets/${a.filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.-])`, 'g');
    d.change('Rename file', () => {
      for (const p of d.pages) { p.bodyHtml = p.bodyHtml.replace(re, `assets/${fn}`); for (const k of Object.keys(p.meta)) p.meta[k] = String(p.meta[k] || '').replace(re, `assets/${fn}`); }
      d.css = d.css.replace(re, `assets/${fn}`);
      d.assets.find(x => x.id === a.id).filename = fn;
    });
  },

  async deleteAsset(a) {
    const d = doc();
    const used = d.assetUsage(a.filename);
    if (used.total) {
      const ok = await confirmDialog('Delete file?', t('"{name}" is used {n} times on your pages. Those images will no longer show.', { name: a.filename, n: used.total }), { ok: 'Delete', danger: true });
      if (!ok) return;
    }
    d.change('Delete file', () => { d.assets = d.assets.filter(x => x.id !== a.id); });
  },

  changeTag(n, tag) {
    if (!n || n.localName === tag) return;
    const r = viewer.fdoc.createElement(tag);
    for (const a of n.attributes) r.setAttribute(a.name, a.value);
    viewer.commit('Change type', () => { r.append(...n.childNodes); n.replaceWith(r); });
    select(r);
  },

  async copyHtml() {
    const n = sel();
    if (n) await tools.copyText(viewer.outerHtml(n));
  },

  // ─── Pages ───
  addPage() { return tools.newPageTool(); },

  addPageNamed(name, copyChrome) {
    const d = doc();
    const taken = new Set(d.pages.map(p => p.filename));
    const filename = ops.uniqueName(`${ops.slugify(name)}.html`, taken);
    let body = '';
    if (copyChrome) {
      const cur = ops.parseFragment(d.page.bodyHtml);
      const header = [...cur.children].find(c => c.localName === 'header' || c.classList.contains('navbar'));
      const footer = [...cur.children].reverse().find(c => c.localName === 'footer' || c.classList.contains('footer'));
      const main = `<section class="section">\n  <div class="container">\n    <h1>${name.replace(/</g, '&lt;')}</h1>\n    <p class="lead">Write the content of this page here.</p>\n  </div>\n</section>`;
      body = [header?.outerHTML, main, footer?.outerHTML].filter(Boolean).join('\n');
      body = `${ops.beautifyHtml(body)}\n`;
    }
    const page = { id: uid('pg'), filename, title: name, meta: { description: '', ogTitle: '', ogDescription: '', ogImage: '', favicon: d.page.meta.favicon || '' }, bodyHtml: body, bodyAttrs: { ...d.page.bodyAttrs }, headExtra: [] };
    d.change('Add page', () => { d.pages.push(page); });
    d.setActivePage(page.id);
    return page;
  },

  async renamePage(id) {
    const d = doc();
    const p = d.pageById(id);
    const name = await promptDialog('Rename page', 'File name', p.filename);
    if (name) actions.renamePageTo(id, name);
  },

  renamePageTo(id, name) {
    const d = doc();
    const p = d.pageById(id);
    let fn = ops.safeFilename(String(name).trim(), 'page');
    if (!/\.html?$/i.test(fn)) fn = `${fn.replace(/\.[^.]*$/, '')}.html`;
    if (fn === p.filename) return;
    fn = ops.uniqueName(fn, new Set(d.pages.filter(x => x !== p).map(x => x.filename)));
    const old = p.filename;
    const re = new RegExp(`(href=["'])(\\./)?${old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=["'#?])`, 'g');
    d.change('Rename page', () => {
      d.pageById(id).filename = fn;
      // keep links between the pages working
      for (const x of d.pages) x.bodyHtml = x.bodyHtml.replace(re, `$1${fn}`);
    });
    if (fn !== old) toast(t('Renamed to {name}. Links to it were updated.', { name: fn }), { timeout: 2500 });
  },

  duplicatePage(id) {
    const d = doc();
    const p = d.pageById(id);
    const copy = { ...structuredClone(p), id: uid('pg'), filename: ops.uniqueName(p.filename.replace(/\.html$/, '-copy.html'), new Set(d.pages.map(x => x.filename))) };
    d.change('Duplicate page', () => { d.pages.splice(d.pages.indexOf(p) + 1, 0, copy); });
    d.setActivePage(copy.id);
  },

  async deletePage(id) {
    const d = doc();
    if (d.pages.length < 2) return;
    const p = d.pageById(id);
    const ok = await confirmDialog('Delete page?', t('"{name}" will be removed from this website. You can undo this.', { name: p.filename }), { ok: 'Delete', danger: true });
    if (!ok) return;
    const i = d.pages.indexOf(p);
    if (d.activePageId === id) d.setActivePage(d.pages[i === 0 ? 1 : i - 1].id);
    d.change('Delete page', () => { d.pages = d.pages.filter(x => x.id !== id); });
  },

  makeHome(id) {
    const d = doc();
    const p = d.pageById(id);
    const oldHome = d.pages[0];
    d.change('Make home page', () => {
      d.pages = [d.pageById(id), ...d.pages.filter(x => x.id !== id)];
      if (p.filename !== 'index.html' && oldHome.filename === 'index.html') {
        // swap the file names so the home page is index.html
        const other = ops.uniqueName(p.filename, new Set(['index.html']));
        const hp = d.pageById(id), op = d.pageById(oldHome.id);
        for (const x of d.pages) x.bodyHtml = x.bodyHtml.replace(/(href=["'])(\.\/)?index\.html/g, '$1__WS_HOME__').replace(new RegExp(`(href=["'])(\\./)?${hp.filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g'), '$1index.html').replace(/__WS_HOME__/g, other);
        op.filename = other;
        hp.filename = 'index.html';
      }
    });
  },

  movePage(id, dir) {
    const d = doc();
    const i = d.pages.findIndex(p => p.id === id);
    const j = i + dir;
    if (j < 0 || j >= d.pages.length) return;
    d.change('Move page', () => { const [p] = d.pages.splice(i, 1); d.pages.splice(j, 0, p); });
  },

  elementMenu: (x, y) => emit('elmenu', { x, y }),
  run: name => runTool(name),
});

// ─── Clipboard ────────────────────────────────────────────────────────────────

let clipboard = null;
function copySelection(cut = false) {
  const n = sel();
  if (!n) return false;
  clipboard = viewer.outerHtml(n);
  navigator.clipboard?.writeText(clipboard).catch(() => {});
  if (cut) actions.deleteSelection();
  else toastStatus(t('Copied {what}', { what: describeEl(n) }));
  return true;
}

function pasteHtml(html) {
  const d = doc();
  if (!d || !html) return false;
  const body = ops.parseFragment(html);
  if (!body.children.length) return false;
  const section = [...body.children].every(c => /^(section|header|footer|main|nav|article|aside|table)$/.test(c.localName));
  viewer.insertHtml(html, 'Paste', null, { section });
  return true;
}

async function handlePaste(e) {
  const d = doc();
  if (!d || state.editing) return;
  const files = [...(e.clipboardData?.files || [])].filter(isImage);
  if (files.length) { e.preventDefault(); const added = await actions.addAssets(files, { quiet: true }); for (const a of added) actions.insertImage(a); return; }
  const html = e.clipboardData?.getData('text/html') || '';
  const text = e.clipboardData?.getData('text/plain') || '';
  e.preventDefault();
  if (clipboard && (text === clipboard || !text)) { pasteHtml(clipboard); return; }
  if (/^\s*</.test(text) && /<\/?[a-z][\s\S]*>/i.test(text)) { pasteHtml(text); return; }
  if (html) { const { html: clean } = ops.cleanHtml(html.replace(/^[\s\S]*<!--StartFragment-->|<!--EndFragment-->[\s\S]*$/g, '')); if (pasteHtml(clean)) return; }
  if (text.trim()) {
    const paras = text.trim().split(/\n\s*\n/).map(p => `<p>${p.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`).join('\n');
    viewer.insertHtml(paras, 'Paste text', null, { section: false });
  }
}

// ─── Tools ────────────────────────────────────────────────────────────────────

function chooseTool(name) {
  if (!state.active) return;
  viewer.finishEditing();
  if (name !== 'select') select(null);
  setTool(name);
}

/** Make sure a document is open: offer to open a file or start from a template. */
async function ensureDoc() {
  if (state.active) return true;
  const res = await dialog({
    title: 'Open a page first', width: 460,
    body: el('p.dlg-text', t('This tool works on a web page. Open an HTML file from your computer, or start from a template.')),
    buttons: [{ label: 'Cancel', value: null }, { spacer: true }, { label: 'Use a template…', value: 'template' }, { label: 'Open file…', value: 'open', primary: true }],
  });
  if (res === 'open') await openDialog();
  if (res === 'template') await tools.newSiteTool();
  return !!state.active;
}

async function runTool(name) {
  viewer.finishEditing();
  viewer.flushCode();
  const needsDoc = ['export', 'exportZip', 'exportSingle', 'exportEmail', 'seo', 'responsive', 'inline', 'split', 'replace', 'check'];
  if (needsDoc.includes(name) && !(await ensureDoc())) return;
  const map = {
    newSite: () => tools.newSiteTool(), newEmail: tools.newEmailTool, clean: tools.cleanTool, inline: tools.inlineTool,
    seo: tools.seoTool, responsive: tools.responsiveTool,
    export: () => tools.exportTool(), exportZip: () => tools.exportTool('zip'), exportSingle: () => tools.exportTool('single'), exportEmail: () => tools.exportTool('email'),
    split: () => viewer.setViewMode('split'), newPage: tools.newPageTool,
    replace: replaceTool, check: checkTool,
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
  viewer.flushCode();
  const label = d.undo();
  if (label) toastStatus(t('Undo: {what}', { what: tLabel(label) }));
}

function redo() {
  const d = doc();
  if (!d) return;
  viewer.finishEditing();
  const label = d.redo();
  if (label) toastStatus(t('Redo: {what}', { what: tLabel(label) }));
}

/** Undo labels such as "Insert Hero" are built from parts; translate the parts. */
function tLabel(label) {
  const m = label.match(/^(Insert|Delete) (.+)$/);
  if (m && !['Insert image', 'Delete page', 'Delete file'].includes(label)) return `${t(m[1])} ${t(m[2])}`;
  if (/^Change [a-z-]+$/.test(label) && !['Change style', 'Change theme', 'Change image', 'Change link', 'Change type', 'Change language', 'Change description', 'Change field', 'Change open'].includes(label)) return t('Change attribute');
  return t(label);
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
const noSel = () => !sel();

function blockItems() {
  const email = state.active?.kind === 'email';
  return (email ? EMAIL_BLOCKS : BLOCKS).map(b => ({ label: b.name, icon: b.icon, action: () => actions.insertBlock(b.id) }));
}
function elementItems() {
  const email = state.active?.kind === 'email';
  return ELEMENTS.filter(([id]) => !email || !['columns', 'list'].includes(id)).map(([id, ic, label]) => ({ label, icon: ic, action: () => actions.insertElement(id) }));
}

function menus() {
  const d = state.active;
  return [
    ['File', [
      { label: 'New landing page…', icon: 'filePlus', key: 'Mod+Alt+N', action: () => runTool('newSite') },
      { label: 'New HTML e-mail…', icon: 'email', action: () => runTool('newEmail') },
      '-',
      { label: 'Open HTML or ZIP…', icon: 'open', key: 'Mod+O', action: openDialog },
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
      { label: 'Paste', key: 'Mod+V', action: () => pasteHtml(clipboard), disabled: () => !clipboard || noDoc() },
      { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: actions.duplicate, disabled: noSel },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: actions.deleteSelection, disabled: noSel },
      '-',
      { label: 'Find and replace…', icon: 'search', key: 'Mod+F', action: () => runTool('replace'), disabled: noDoc },
      '-',
      { label: 'Edit text', icon: 'editText', key: 'Enter', action: actions.editText, disabled: noSel },
      { label: 'Select parent', icon: 'parent', key: 'Escape', action: actions.selectParent, disabled: noSel },
      { label: 'Move up', icon: 'arrowUp', key: 'Alt+↑', action: actions.moveUp, disabled: noSel },
      { label: 'Move down', icon: 'arrowDown', key: 'Alt+↓', action: actions.moveDown, disabled: noSel },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Visual', icon: 'visual', key: 'Alt+1', action: () => viewer.setViewMode('visual'), checked: () => d?.viewMode === 'visual', disabled: noDoc },
      { label: 'Split: visual + code', icon: 'splitView', key: 'Alt+2', action: () => viewer.setViewMode('split'), checked: () => d?.viewMode === 'split', disabled: noDoc },
      { label: 'Code', icon: 'code', key: 'Alt+3', action: () => viewer.setViewMode('code'), checked: () => d?.viewMode === 'code', disabled: noDoc },
      '-',
      { label: 'Desktop (1280 px)', icon: 'desktop', key: 'Alt+7', action: () => viewer.setViewport('desktop'), checked: () => d?.viewport === 'desktop', disabled: noDoc },
      { label: 'Tablet (768 px)', icon: 'tablet', key: 'Alt+8', action: () => viewer.setViewport('tablet'), checked: () => d?.viewport === 'tablet', disabled: noDoc },
      { label: 'Mobile (375 px)', icon: 'phone', key: 'Alt+9', action: () => viewer.setViewport('mobile'), checked: () => d?.viewport === 'mobile', disabled: noDoc },
      { label: 'All sizes side by side…', icon: 'responsive', action: () => runTool('responsive'), disabled: noDoc },
      '-',
      { label: 'Preview (links work, no outlines)', icon: 'play', key: 'P', action: () => chooseTool(state.tool === 'preview' ? 'select' : 'preview'), checked: () => state.tool === 'preview', disabled: noDoc },
      { label: 'Element outlines', icon: 'outlines', key: "Mod+'", action: toggleOutlines, checked: () => viewer.outlines, disabled: noDoc },
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Fit to window', icon: 'fitWidth', key: 'Mod+0', action: () => viewer.fit(), checked: () => viewer.zoomMode === 'fit', disabled: noDoc },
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
    ['Insert', [
      { label: 'Section', icon: 'blocks', disabled: noDoc, submenu: blockItems() },
      '-',
      ...elementItems().map(i => ({ ...i, disabled: noDoc })),
      '-',
      { label: 'Images to Assets…', icon: 'upload', action: () => actions.importAssets(), disabled: noDoc },
    ]],
    ['Page', [
      { label: 'New page…', icon: 'filePlus', action: () => runTool('newPage'), disabled: () => noDoc() || d?.kind === 'email' },
      { label: 'Duplicate page', icon: 'duplicate', action: () => actions.duplicatePage(d.activePageId), disabled: () => noDoc() || d?.kind === 'email' },
      { label: 'Rename page…', icon: 'rename', action: () => actions.renamePage(d.activePageId), disabled: noDoc },
      { label: 'Delete page', icon: 'trash', action: () => actions.deletePage(d.activePageId), disabled: () => noDoc() || d.pages.length < 2 },
      '-',
      { label: 'Go to page', icon: 'page', disabled: () => noDoc() || d.pages.length < 2, submenu: (d?.pages || []).map(p => ({ label: p.filename, raw: true, checked: p.id === d.activePageId, action: () => d.setActivePage(p.id) })) },
      '-',
      { label: 'SEO & meta tags…', icon: 'seo', action: () => runTool('seo'), disabled: noDoc },
    ]],
    ['Tools', [
      { label: 'Check website…', icon: 'check', action: () => runTool('check'), disabled: noDoc },
      { label: 'Find and replace…', icon: 'search', key: 'Mod+F', action: () => runTool('replace'), disabled: noDoc },
      '-',
      { label: 'Clean & format HTML…', icon: 'clean', action: () => runTool('clean') },
      { label: 'Inline CSS for e-mail…', icon: 'inline', action: () => runTool('inline'), disabled: noDoc },
      { label: 'Format code', icon: 'format', key: 'Mod+Shift+F', action: formatAll, disabled: noDoc },
      '-',
      { label: 'SEO & meta tags…', icon: 'seo', action: () => runTool('seo'), disabled: noDoc },
      { label: 'Responsive preview…', icon: 'responsive', action: () => runTool('responsive'), disabled: noDoc },
      '-',
      { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => runTool('export'), disabled: noDoc },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Website Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}

function formatAll() {
  const d = doc();
  if (!d) return;
  viewer.flushCode();
  d.change('Format code', () => { d.page.bodyHtml = `${ops.beautifyHtml(d.page.bodyHtml)}\n`; d.css = ops.formatCss(d.css); });
  toastStatus(t('Code formatted'));
}

function toggleOutlines() {
  viewer.setOutlines(!viewer.outlines);
  prefs('outlines', viewer.outlines);
  renderStatus(); updateToolbar();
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
  { id: 'open', icon: 'open', tip: 'Open HTML or ZIP', key: 'Mod+O', run: openDialog, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { tool: 'select', icon: 'select', tip: 'Edit: select and change elements', key: 'V' },
  { tool: 'preview', icon: 'play', tip: 'Preview: links work, no outlines', key: 'P' },
  '|',
  { id: 'insert', icon: 'blocks', tip: 'Insert a section', label: 'Insert', menu: () => [...blockItems(), '-', ...elementItems()] },
  { id: 'image', icon: 'image', tip: 'Insert an image', run: () => actions.pickImage() },
  '|',
  { mode: 'visual', icon: 'visual', tip: 'Visual', key: 'Alt+1' },
  { mode: 'split', icon: 'splitView', tip: 'Split: visual + code', key: 'Alt+2' },
  { mode: 'code', icon: 'code', tip: 'Code', key: 'Alt+3' },
  '|',
  { vp: 'desktop', icon: 'desktop', tip: 'Desktop (1280 px)', key: 'Alt+7' },
  { vp: 'tablet', icon: 'tablet', tip: 'Tablet (768 px)', key: 'Alt+8' },
  { vp: 'mobile', icon: 'phone', tip: 'Mobile (375 px)', key: 'Alt+9' },
  '~',
  { id: 'seo', icon: 'seo', tip: 'SEO & meta tags', run: () => runTool('seo'), label: 'SEO' },
  { id: 'responsive', icon: 'responsive', tip: 'All sizes side by side', run: () => runTool('responsive') },
  { id: 'export', icon: 'exportFile', tip: 'Export', key: 'Mod+E', run: () => runTool('export'), label: 'Export', primary: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: toggleInspector },
];

function buildToolbar() {
  const bar = $('#toolbar');
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only.m-first')); continue; }
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, 'aria-label': t(item.tip), dataset: { id: item.id || '', tool: item.tool || '', mode: item.mode || '', vp: item.vp || '' } });
    b.innerHTML = icon(item.icon, 20);
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.primary) b.classList.add('tb-primary');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    if (item.menu) {
      b.classList.add('has-menu');
      b.append(el('span.tb-caret', { html: icon('chevronDown', 10) }));
      b.dataset.menuTrigger = '';
    }
    b.addEventListener('click', () => {
      if (!state.active && !item.always) return;
      if (item.menu) { const r = b.getBoundingClientRect(); showMenu(item.menu(), r.left, r.bottom + 4); return; }
      if (item.tool) chooseTool(item.tool === state.tool && item.tool !== 'select' ? 'select' : item.tool);
      else if (item.mode) viewer.setViewMode(item.mode);
      else if (item.vp) viewer.setViewport(item.vp);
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
    const { tool, id, mode, vp } = b.dataset;
    b.disabled = !d && id !== 'open' && id !== 'sidebar' && id !== 'inspector';
    if (tool) { const on_ = state.tool === tool; b.classList.toggle('on', on_); b.setAttribute('aria-pressed', String(on_)); }
    if (mode) { const on_ = d?.viewMode === mode; b.classList.toggle('on', on_); b.setAttribute('aria-pressed', String(on_)); }
    if (vp) { const on_ = d?.viewport === vp; b.classList.toggle('on', on_); b.setAttribute('aria-pressed', String(on_)); b.disabled = !d || d.viewMode === 'code'; }
    if (id === 'undo') b.disabled = !d?.canUndo;
    if (id === 'redo') b.disabled = !d?.canRedo;
    if (id === 'image' || id === 'insert') b.disabled = !d;
    if (id === 'seo') b.disabled = !d || d.kind === 'email';
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}

on('tool', () => { viewer.applyTool(); updateToolbar(); renderStatus(); });
on('selection', () => { updateToolbar(); renderStatus(); if (isMobile() && sel() && !document.body.classList.contains('side-open')) { /* keep the sheet as it is */ } });
on('layout', () => viewer.layout());
on('zoom', () => renderZoom());
on('viewmode', () => { updateToolbar(); renderStatus(); });
on('viewport', () => { updateToolbar(); renderStatus(); });
on('action', name => ({ moveUp: actions.moveUp, moveDown: actions.moveDown, selectParent: actions.selectParent, duplicate: actions.duplicate, delete: actions.deleteSelection })[name]?.());
on('replaceImage', img => actions.replaceImage(img));
on('dropBlock', ({ id, where }) => actions.insertBlock(id, where));
on('showBlocks', () => { sidebar.show('blocks'); if (isMobile()) document.body.classList.add('side-open'); });
on('framekey', e => onKey(e));
on('framepaste', e => handlePaste(e));

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const bar = $('#statusbar');
  const zoomSel = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' });
  zoomSel.addEventListener('click', () => {
    const r = zoomSel.getBoundingClientRect();
    showMenu([
      { label: 'Fit to window', icon: 'fitWidth', action: () => viewer.fit(), checked: viewer.zoomMode === 'fit' },
      '-',
      ...[0.5, 0.75, 1, 1.25, 1.5].map(z => ({ label: `${Math.round(z * 100)} %`, raw: true, action: () => viewer.zoomTo(z), checked: viewer.zoomMode === 'custom' && Math.abs(viewer.zoom - z) < 0.01 })),
    ], r.left, r.top - 8 - 200);
  });
  bar.replaceChildren(
    el('div.sb-group.sb-info', { id: 'sbInfo' }),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group',
      el('button.icon-btn.sm', { id: 'outlineBtn', 'data-tip': 'Element outlines', 'data-key': "Mod+'", html: icon('outlines', 15), onclick: toggleOutlines }),
      el('div.tb-sep'),
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', html: icon('zoomOut', 16), onclick: () => viewer.zoomStep(-1) }),
      zoomSel,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', html: icon('zoomIn', 16), onclick: () => viewer.zoomStep(1) }),
      el('button.icon-btn.sm', { id: 'fitP', 'data-tip': 'Fit to window', 'data-key': 'Mod+0', html: icon('fitWidth', 16), onclick: () => viewer.fit() })),
  );
}

function renderStatus() {
  const d = state.active;
  document.body.classList.toggle('no-doc', !d);
  const info = $('#sbInfo');
  if (!info) return;
  if (!d) { info.textContent = ''; return; }
  const n = sel();
  const vp = `${t({ desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' }[d.viewport])} ${VIEWPORTS[d.viewport]} px`;
  const parts = [d.page.filename, vp];
  if (n) parts.push(n.offsetWidth || n.offsetHeight ? `${describeEl(n)} · ${Math.round(n.offsetWidth)} × ${Math.round(n.offsetHeight)}` : describeEl(n));
  else if (state.tool === 'preview') parts.push(t('Preview'));
  info.textContent = parts.join(' · ');
  $('#outlineBtn')?.classList.toggle('on', viewer.outlines);
  renderZoom();
}

function renderZoom() {
  const z = $('#zoomVal');
  if (z) z.textContent = state.active ? `${Math.round(viewer.zoom * 100)} %` : '';
}

on('elmenu', ({ x, y }) => {
  const n = sel();
  if (!n) return;
  const canText = !!viewer.textTarget(n);
  showMenu([
    canText ? { label: 'Edit text', icon: 'editText', key: 'Enter', action: actions.editText } : null,
    n.localName === 'img' ? { label: 'Replace image…', icon: 'image', action: () => actions.replaceImage(n) } : null,
    { label: 'Select parent', icon: 'parent', key: 'Escape', action: actions.selectParent },
    '-',
    { label: 'Cut', key: 'Mod+X', action: () => copySelection(true) },
    { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copySelection() },
    { label: 'Paste after', key: 'Mod+V', action: () => pasteHtml(clipboard), disabled: !clipboard },
    { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: actions.duplicate },
    '-',
    { label: 'Move up', icon: 'arrowUp', key: 'Alt+↑', action: actions.moveUp },
    { label: 'Move down', icon: 'arrowDown', key: 'Alt+↓', action: actions.moveDown },
    { label: 'Insert after', icon: 'plus', submenu: elementItems() },
    { label: 'Copy HTML', icon: 'code', action: actions.copyHtml },
    '-',
    { label: 'Delete', icon: 'trash', key: 'Delete', action: actions.deleteSelection },
  ].filter(Boolean), x, y);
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
  if (btn) { btn.innerHTML = icon(dark ? 'sun' : 'moon', 16); btn.dataset.tip = dark ? 'Light mode' : 'Dark mode'; btn.setAttribute('aria-label', t(btn.dataset.tip)); }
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
    ['Editing', [['Enter', 'Edit the selected text'], ['Escape', 'Finish editing / select parent'], ['Delete', 'Delete element'], ['Mod+D', 'Duplicate'], ['Alt+↑', 'Move up'], ['Alt+↓', 'Move down'], ['↑ ↓', 'Previous / next element'], ['← →', 'Parent / first child'], ['Mod+C', 'Copy'], ['Mod+X', 'Cut'], ['Mod+V', 'Paste'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo']]],
    ['Text', [['Mod+B', 'Bold'], ['Mod+I', 'Italic'], ['Mod+U', 'Underline'], ['Mod+K', 'Link'], ['Mod+F', 'Find and replace'], ['Shift+Enter', 'Line break']]],
    ['View & file', [['V', 'Edit mode'], ['P', 'Preview mode'], ['Alt+1', 'Visual'], ['Alt+2', 'Split: visual + code'], ['Alt+3', 'Code'], ['Alt+7', 'Desktop'], ['Alt+8', 'Tablet'], ['Alt+9', 'Mobile'], ["Mod+'", 'Element outlines'], ['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+E', 'Export'], ['Mod+Shift+F', 'Format code'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 760, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', /^[A-Z]$|\+|^F\d+$|^Enter$|^Escape$|^Delete$/.test(k) ? keyLabel(k) : k)), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About Website Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', APP),
      el('p', t('A website and HTML e-mail editor that runs entirely in your browser. Your pages are built, edited and exported on this computer and are never uploaded anywhere.')),
      el('p.muted', t('Built with fflate. The preview runs without scripts, so nothing on an opened page can reach the internet while you edit. Works offline once loaded.'))),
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

/** A small picture of the page: its HTML and CSS drawn through an SVG <foreignObject>. */
function pageThumb(d) {
  const W = 1280, H = 960;
  // In a document without a window: there, handlers in an opened page (ontoggle, onerror …) never run.
  const div = document.implementation.createHTMLDocument('').createElement('div');
  div.className = 'ws-root';
  const css = d.css.replace(/(^|[\s,}])(:root|html|body)(?=[\s,{.:[#>])/g, '$1.ws-root');
  div.innerHTML = `<style>${css.replace(/</g, '\\3c ')} .ws-root{width:${W}px;min-height:${H}px;overflow:hidden}</style>${d.page.bodyHtml}`;
  div.querySelectorAll('script, img, video, iframe, link').forEach(n => { if (n.localName === 'img') n.removeAttribute('src'); else n.remove(); });
  const xhtml = new XMLSerializer().serializeToString(div);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><foreignObject width="${W}" height="${H}">${xhtml}</foreignObject></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const thumbTimers = new Map();
function scheduleRecentThumb(d, delay = 2500) {
  if (!d.recentId) return;
  clearTimeout(thumbTimers.get(d.id));
  thumbTimers.set(d.id, setTimeout(() => {
    try { const url = pageThumb(d); if (url.length < 600000) recent.setThumb(d.recentId, url, d.pages.length); } catch { /* ignore */ }
  }, delay));
}

async function renderStartIfVisible() {
  recentCache = await recent.list();
  if (!state.active) renderStart();
}

async function splitTask() { if (await ensureDoc()) viewer.setViewMode('split'); }
async function responsiveTask() { if (await ensureDoc()) runTool('responsive'); }

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), drafts.section()]);
  recentCache = list;
  const start = $('#start');
  if (state.active) return;
  const card = (ic, title, desc, fn, id) => el('button.start-card', { onclick: fn, dataset: { task: id } },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.slice(0, 12).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb.web', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon(isZipName(r.name) ? 'zip' : 'html', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', new Date(r.date).toLocaleDateString()),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP), el('p', t('Build landing pages, edit any HTML file visually and design e-mails. Everything happens on your computer; nothing is uploaded.')))),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('open', 34) }),
      el('div.sd-title', t('Drop an HTML file or a website ZIP here to edit it')),
      el('div.sd-sub', t('or')),
      el('div.row.center',
        el('button.btn.primary.lg', { onclick: () => runTool('newSite') }, t('New landing page…')),
        el('button.btn.lg', { onclick: openDialog }, t('Open HTML file…'))),
      el('div.sd-keys', `${keyLabel('Mod+Alt+N')} · ${keyLabel('Mod+O')}`)),
    lost,
    el('div.start-grid',
      card('template', 'New Landing Page', 'Restaurant, event, club, portfolio, wedding and more', () => runTool('newSite'), 'new'),
      card('editText', 'Open & Edit HTML File', 'Change any .html page visually, right in the preview', openDialog, 'open'),
      card('email', 'HTML Email Template', 'Table-safe layouts with one-click CSS inliner', () => runTool('newEmail'), 'email'),
      card('splitView', 'Split Visual + Code Editor', 'Click on the page or type HTML and CSS: both stay in sync', splitTask, 'split'),
      card('clean', 'Clean & Format HTML', 'Strip Word and Google Docs junk, beautify or minify', () => runTool('clean'), 'clean'),
      card('responsive', 'Responsive Preview', 'See your page on desktop, tablet and phone at once', responsiveTask, 'responsive'),
      card('seo', 'SEO & Meta Tag Editor', 'Title, description, social preview and favicon', () => runTool('seo'), 'seo'),
      card('zip', 'Export Static Site ZIP', 'Deploy-ready ZIP or one self-contained HTML file', () => runTool('export'), 'export')),
    el('p.start-privacy', el('span', { html: icon('shield', 15) }), el('strong', t('Offline · private')), el('span.sep', '·'), t('Your pages never leave this device: no upload, no account, works offline.'), checkNote()),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent websites')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
  ));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = state.active ? t('Drop pages to open them, or images to add them') : t('Drop to open'); });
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
    openFiles(files, handles.length === files.length ? handles : [], { overViewer: !!e.target.closest?.('#viewer') });
  });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));

function onKey(e) {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase();
  const typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show') || document.querySelector('.rp')) return;

  if (mod && !e.altKey) {
    const handled = {
      o: () => openDialog(),
      s: () => (e.shiftKey ? saveAs() : save()),
      e: () => runTool('export'),
      '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1),
      0: () => viewer.fit(),
      "'": () => toggleOutlines(),
      w: () => isMac && state.active && closeDoc(state.active),
    }[k];
    if (handled && !(typing && ['=', '+', '-', '0', "'"].includes(k))) { e.preventDefault(); handled(); renderStatus(); updateToolbar(); return; }
    if (k === 'f' && e.shiftKey && state.active) { e.preventDefault(); formatAll(); return; }
    if (k === 'f' && state.active) { e.preventDefault(); runTool('replace'); return; }
    if (typing) return;
    if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (k === 'y') { e.preventDefault(); redo(); return; }
    if (!state.active) return;
    if (k === 'd') { e.preventDefault(); actions.duplicate(); return; }
    if (k === 'c' && sel()) { e.preventDefault(); copySelection(); return; }
    if (k === 'x' && sel()) { e.preventDefault(); copySelection(true); return; }
    return;
  }
  if (mod && e.altKey && (k === 'n' || e.code === 'KeyN')) { e.preventDefault(); runTool('newSite'); return; }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (typing || !state.active) { if (e.key === '?' && !typing) showShortcuts(); return; }

  if (e.altKey && !mod) {
    const map = { Digit1: () => viewer.setViewMode('visual'), Digit2: () => viewer.setViewMode('split'), Digit3: () => viewer.setViewMode('code'), Digit7: () => viewer.setViewport('desktop'), Digit8: () => viewer.setViewport('tablet'), Digit9: () => viewer.setViewport('mobile'), ArrowUp: actions.moveUp, ArrowDown: actions.moveDown };
    if (map[e.code]) { e.preventDefault(); map[e.code](); return; }
  }
  if (e.key === 'Escape') {
    if (state.tool !== 'select') { setTool('select'); return; }
    if (sel()) actions.selectParent(); else select(null);
    return;
  }
  if (e.key === 'Enter' && sel()) { e.preventDefault(); actions.editText(); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel()) { e.preventDefault(); actions.deleteSelection(); return; }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); actions.selectSibling(e.key === 'ArrowDown' ? 1 : -1); return; }
  if (e.key === 'ArrowLeft' && sel()) { e.preventDefault(); actions.selectParent(); return; }
  if (e.key === 'ArrowRight') { e.preventDefault(); actions.selectChild(); return; }
  if (e.key === '?') { showShortcuts(); return; }
  if (e.shiftKey || e.altKey || mod) return;
  if (k === 'v') { e.preventDefault(); chooseTool('select'); return; }
  if (k === 'p') { e.preventDefault(); chooseTool(state.tool === 'preview' ? 'select' : 'preview'); }
}

document.addEventListener('keydown', onKey);

document.addEventListener('paste', e => {
  if (isTyping(e.target) || !state.active || document.querySelector('.backdrop.show')) return;
  handlePaste(e);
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
buildStatus();
viewer.outlines = !!prefs('outlines');
activate(null);

// Expose for debugging and tests
window.websiteStudio = { state, app, viewer, sidebar, inspector, actions, openBytes, save, saveAs, ops, tools, newDoc, undo, redo, setTool, select, placeholderSvg };

// The window itself never scrolls
document.addEventListener('scroll', e => {
  if (e.target !== document && e.target !== document.documentElement && e.target !== document.body) return;
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);

async function addAssetFile(file, opts) {
  const [a] = await actions.addAssets([file], opts);
  return a;
}

// ─── Export button (shared title-bar button; Save as PDF and Print in every app) ───
function exportItems() {
  return [
        { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => runTool('export') },
        '-',
        { label: 'Static site ZIP…', icon: 'zip', action: () => runTool('exportZip'), disabled: () => state.active?.kind === 'email' },
        { label: 'Single HTML file…', icon: 'html', action: () => runTool('exportSingle') },
        { label: 'E-mail HTML (inlined CSS)…', icon: 'email', action: () => runTool('exportEmail') },];
}
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {
    html: async () => { const doc = state.active; viewer.finishEditing(); viewer.flushCode(); return { data: await ops.exportSingle(doc.site, doc.page), name: doc.page.filename }; },
  },
  enabled: () => !!state.active,
  items: exportItems,
  pages: async () => {
    const doc = state.active;
    viewer.finishEditing();
    viewer.flushCode();
    const html = await ops.exportSingle(doc.site, doc.page, { pretty: false });
    // Printed by the browser itself; shared/export.js strips scripts and event handlers first.
    return { name: doc.page.filename || doc.name, html };
  },
});

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
registerEntry({
  active: () => state.active,
  noFile: ['new'],
  tasks: { open: openFiles, new: () => runTool('newSite') },
});
// Links to one template: ?new=<id>
tools.newSiteFrom(new URLSearchParams(location.search).get('new'));
