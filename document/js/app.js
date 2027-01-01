// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts, start screen and
// the actions every part of the interface calls.

import { state, emit, on, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, confirmDialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac, nextFrame } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems, savePdf } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { WordDoc, uid } from './doc.js';
import { readDocx, MIME } from './docx-read.js';
import { writeDocx, DOCX_MIME } from './docx-write.js';
import { fromMarkdown, fromHtmlFile, fromText, decodeText, preparePicture } from './importers.js';
import { Editor } from './editor.js';
import { Sidebar } from './sidebar.js';
import { Inspector, COLORS, MARKS, LINES } from './inspector.js';
import { TEMPLATES, today } from './templates.js';
import { applyDesign, styleLabel } from './styles.js';
import { MENU_FONTS, cssFamily } from './fonts.js';
import { LIST_KINDS, isBullet } from './lists.js';
import { insertToc, updateToc, target } from './toc.js';
import { thumbnail } from './thumb.js';
import { phoneViews } from '../../shared/phone.js';
import * as T from './tables.js';
import * as tools from './tools.js';
import * as recent from './recent.js';
import * as drafts from './drafts.js';
import { onLeave, stored, notKept, isFull, RETRY } from '../../shared/safety.js';

const APP = 'Document Studio';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const editor = new Editor($('#viewer'));
const actions = {};
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), editor, actions });
const inspector = new Inspector($('#inspector'), editor, actions);
const app = { editor, sidebar, inspector, actions, addDoc, saveFile };
tools.initTools(app);
editor.author = prefs('author') || '';

applyTheme(getTheme());
initTooltips();
document.body.classList.toggle('mac', isMac);
if (prefs('inspector') === false) document.body.classList.add('insp-collapsed');
if (prefs('marks')) editor.stage.classList.add('marks');

// ─── Phones and small tablets ─────────────────────────────────────────────────

const mobileQuery = matchMedia('(max-width: 760px)');
const isMobile = () => document.body.classList.contains('mobile');
function applyMobile() {
  document.body.classList.toggle('mobile', mobileQuery.matches);
  document.body.classList.remove('side-open', 'insp-open');
  if ($('#toolbar').childElementCount) updateToolbar();
}
// Phones show the text as wide as the screen; the real pages are one tap away
const views = phoneViews([['text', 'Text'], ['pages', 'Pages']], () => { closeSheets(); showView(); });
function showView() { editor.flush(); editor.setTextView(views.current === 'text'); renderStatus(); updateToolbar(); }
mobileQuery.addEventListener('change', () => { applyMobile(); showView(); });
applyMobile();
function closeSheets() {
  if (!document.body.classList.contains('side-open') && !document.body.classList.contains('insp-open')) return;
  document.body.classList.remove('side-open', 'insp-open');
  updateToolbar();
}

// ─── Documents & tabs ─────────────────────────────────────────────────────────

function activate(doc) {
  if (state.active === doc && doc) return renderChrome();
  editor.flush();
  state.active = doc;
  document.body.classList.toggle('has-doc', !!doc);
  document.body.classList.toggle('no-doc', !doc);
  editor.setDoc(doc);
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
      el('span.tab-icon', { html: icon('fileText', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New document', 'data-key': 'Mod+Alt+N', html: icon('plus', 16), onclick: () => tools.newTool() }));
  document.body.classList.toggle('multi-tab', state.docs.length > 1);
}

let chrome = '';
function addDoc(doc) {
  state.docs.push(doc);
  doc.addEventListener('change', () => {
    if (doc === state.active) { const sig = `${doc.id}${doc.dirty}${doc.name}`; if (sig !== chrome) { chrome = sig; renderChrome(); } else { updateToolbar(); statusSoon(); } }
    scheduleDraft(doc);
  });
  doc.addEventListener('saved', () => { chrome = ''; renderChrome(); dropDraft(doc); });
  activate(doc);
  return doc;
}

async function closeDoc(doc, { force = false } = {}) {
  editor.flush();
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
  await dropDraft(doc);
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  doc.destroy();
  return true;
}

// ─── Drafts: unsaved documents survive a crash or a closed tab ────────────────

const SESSION = uid('s');
const lockName = s => `documentstudio-${s}`;
navigator.locks?.request(lockName(SESSION), () => new Promise(() => {})); // held as long as this window lives
const draftTimers = new Map();

function scheduleDraft(doc) {
  if (draftTimers.has(doc.id)) return;
  const size = [...doc.media.values()].reduce((s, m) => s + m.data.length, 0);
  draftTimers.set(doc.id, setTimeout(() => writeDraft(doc), Math.max(size > 4e7 ? 30000 : 3000, full + RETRY - Date.now())));
}
let full = 0; // when the storage was found full
async function writeDraft(doc) {
  clearTimeout(draftTimers.get(doc.id));
  draftTimers.delete(doc.id);
  if (!doc.dirty || !state.docs.includes(doc)) return;
  try {
    await drafts.put({ id: doc.id, session: SESSION, name: doc.name, recentId: doc.recentId, data: doc.toDraft() });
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
  const doc = new WordDoc(d.name, d.data);
  doc.recentId = d.recentId || null;
  doc.saved = { ...doc.saved, body: [] }; // counts as changed until it is saved
  doc.dirty = true;
  doc.id = d.id; // the draft stays until the next one replaces it
  addDoc(doc);
  await writeDraft(doc);
}

// ─── Opening files ────────────────────────────────────────────────────────────

const ACCEPT = '.docx,.dotx,.docm,.odt,.ott,.md,.markdown,.txt,.html,.htm';
const extOf = name => name.split('.').pop().toLowerCase();
const isPicture = f => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i.test(f.name);

async function openFile(file, { handle = null, recentId = null, images = new Map() } = {}) {
  const p = progress('Opening…'), ext = extOf(file.name);
  try {
    await nextFrame();
    const bytes = new Uint8Array(await file.arrayBuffer()), zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
    let doc;
    if (zip || /^do[ct]/.test(ext)) {
      const data = await readDocx(bytes);
      doc = new WordDoc(file.name.replace(/\.(dotx|docm|dotm|odt|ott)$/i, '.docx'), data);
      for (const [m, cr] of data.crops) await doc.prepareCrop(m, cr);
    } else if (/^(md|markdown)$/.test(ext)) doc = await fromMarkdown(file.name, decodeText(bytes), images);
    else if (/^html?$/.test(ext)) doc = await fromHtmlFile(file.name, decodeText(bytes), images);
    else doc = fromText(file.name, decodeText(bytes));
    doc.fileHandle = ext === 'docx' ? handle : null;
    doc.recentId = recentId || uid('r');
    doc.saved = doc.snapshot();
    addDoc(doc);
    remember(doc, file, bytes, handle);
    if (doc.skippedPictures) toast(t('{n} pictures could not be found. Open the file together with its pictures to include them.', { n: doc.skippedPictures }), { kind: 'warn', timeout: 6000 });
    return doc;
  } catch (err) {
    console.warn(err);
    const why = {
      old: () => t('"{name}" is an old .doc file or protected with a password. Save it as .docx without a password in Word or LibreOffice first.', { name: file.name }),
      notword: () => t('"{name}" is not a Word document.', { name: file.name }),
    }[err.code] || (() => t('"{name}" could not be opened. The file may be damaged.', { name: file.name }));
    toast(why(), { kind: 'error', timeout: 7000 });
    return null;
  } finally { p.done(); }
}

/** Open anything the app understands; pictures go into the open document or belong to a Markdown or web page. */
async function openFiles(files, handles = []) {
  let last = null;
  const pics = files.filter(isPicture), texts = files.filter(f => /^(md|markdown|html?)$/.test(extOf(f.name))), images = new Map(pics.map(f => [f.name.toLowerCase(), f]));
  for (let i = 0; i < files.length; i++) {
    const f = files[i], ext = extOf(f.name);
    if (isPicture(f)) continue;
    if (ACCEPT.split(',').includes(`.${ext}`) || /^do[ct]/.test(ext) || /^text\//.test(f.type)) last = (await openFile(f, { handle: handles[i] || null, images })) || last;
    else toast(ext === 'pdf' ? t('PDF files open in PDF Studio, which you find in the menu at the top left.') : t('"{name}" is not a text document.', { name: f.name }), { kind: 'warn', timeout: 5000 });
  }
  if (pics.length && !texts.length) {
    if (!state.active) { await tools.createNew().ready; state.active.name = docxName(pics[0].name); renderChrome(); }
    await addPictures(pics);
  }
  return last;
}

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('Text documents'), accept: { [DOCX_MIME]: ['.docx', '.dotx', '.docm'], 'application/vnd.oasis.opendocument.text': ['.odt'], 'application/vnd.oasis.opendocument.text-template': ['.ott'], 'text/plain': ['.md', '.markdown', '.txt'], 'text/html': ['.html', '.htm'] } }] });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles);
    } catch (err) { if (err.name === 'AbortError') return null; }
  }
  const files = await pick({ accept: ACCEPT, multiple: true });
  return files.length ? openFiles(files) : null;
}
async function openPick(accept) { const files = await pick({ accept, multiple: true }); return files.length ? openFiles(files) : null; }

async function addPictures(files) {
  const doc = state.active, list = [];
  if (!doc) return;
  for (const f of files) {
    try {
      const ext = extOf(f.name), pic = await preparePicture(new Uint8Array(await f.arrayBuffer()), f.type || MIME[ext] || 'image/png');
      list.push({ m: doc.addMedia(pic.data, pic.mime, { w: pic.w * 0.75, h: pic.h * 0.75 }), w: pic.w * 0.75, h: pic.h * 0.75 });
    } catch (err) { console.warn(err); toast(t('"{name}" could not be read as a picture.', { name: f.name }), { kind: 'warn' }); }
  }
  if (list.length && doc === state.active) { editor.insertImages(list); closeSheets(); }
}

// ─── Saving ───────────────────────────────────────────────────────────────────

const docxName = name => (/\.docx$/i.test(name) ? name : `${tools.stem(name)}.docx`);

async function buildBytes(doc) {
  editor.flush();
  tools.freshToc();
  const big = [...doc.media.values()].reduce((s, m) => s + m.data.length, 0) > 8e6, p = big ? progress('Saving…') : null;
  try { if (big) await nextFrame(); return await writeDocx(doc); } catch (err) {
    console.error(err);
    toast(t('The document could not be saved: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 });
    return null;
  } finally { p?.done(); }
}

async function save() {
  const doc = state.active;
  if (!doc) return false;
  if (doc.fileHandle?.createWritable) {
    const bytes = await buildBytes(doc);
    if (!bytes) return false;
    try {
      const w = await doc.fileHandle.createWritable();
      await w.write(bytes); await w.close();
      doc.markSaved();
      toast(t('Saved'), { kind: 'success', timeout: 1600 });
      remember(doc, null, bytes, doc.fileHandle);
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
  const name = docxName(doc.name);
  if (window.showSaveFilePicker) {
    try { handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: t('Word document'), accept: { [DOCX_MIME]: ['.docx'] } }] }); } catch (err) { if (err.name === 'AbortError') return false; console.warn(err); }
  }
  const bytes = await buildBytes(doc);
  if (!bytes) return false;
  if (handle) {
    try { const w = await handle.createWritable(); await w.write(bytes); await w.close(); toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' }); } catch (err) { console.warn(err); handle = null; }
  }
  if (!handle) download(new Blob([bytes], { type: DOCX_MIME }), name);
  doc.fileHandle = handle;
  doc.name = handle ? handle.name : name;
  doc.markSaved();
  remember(doc, null, bytes, handle);
  return true;
}

/** Ask where to save an exported file, or download it. */
async function saveFile(data, name, mime = 'application/octet-stream') {
  const ext = extOf(name);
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

function remember(doc, file, bytes, handle) {
  recent.remember({ id: doc.recentId || uid('r'), name: file?.name || doc.name, size: bytes.length, handle: handle || null, bytes: handle || bytes.length > 6e7 ? null : bytes })
    .then(async id => { doc.recentId = id; await editor.job; setTimeout(() => { if (state.active !== doc) return; const [url, pages] = editor.paged(() => [thumbnail(editor), editor.pager.pages.length]); if (url) recent.setThumb(id, url, pages); }, 500); }).catch(err => console.warn(err));
}

// ─── Actions ──────────────────────────────────────────────────────────────────

Object.assign(actions, {
  closeSheets,
  side(tab) { sidebar.show(tab); if (isMobile()) { document.body.classList.remove('insp-open'); document.body.classList.add('side-open'); updateToolbar(); } },
  inspector(tab) { inspector.show(tab); if (isMobile()) { document.body.classList.remove('side-open'); document.body.classList.add('insp-open'); } else document.body.classList.remove('insp-collapsed'); updateToolbar(); },

  // Comments and changes
  comment: () => { if (state.active) tools.commentTool(); },
  track() { const d = state.active; if (!d) return; actions.withName(() => { d.change('Track changes', x => { x.track = !x.track; }); status(t(d.track ? 'Changes are tracked' : 'Changes are no longer tracked')); updateToolbar(); }); },
  async deleteComments() { const d = state.active; if (await confirmDialog('Delete all comments', 'All comments in this document will be deleted.', { ok: 'Delete', danger: true })) { for (const id of Object.keys(d.comments).filter(k => !d.comments[k].parent)) editor.deleteComment(id); } },
  /** Comments and tracked changes carry a name; it is asked for once. */
  async withName(fn) { if (!editor.author && !(await actions.askName())) { if (!editor.author) editor.author = t('Author'); } fn(); },
  async askName() { const n = (await tools.askName())?.trim(); if (n) { prefs('author', n); editor.author = n; } return n; },

  // Styles
  newStyle: () => tools.newStyleTool(), editStyle: id => tools.editStyleTool(id), deleteStyle: id => tools.deleteStyle(id), styleFromSelection: id => tools.styleFromSelection(id),
  design(id) { state.active.change('Design', d => { d.styles = applyDesign(d.styles, id); }); },

  // Pictures
  async addPictures() { const files = await pick({ accept: 'image/*', multiple: true }); if (files.length) addPictures(files); },
  async replaceImage() {
    const img = editor.image, [f] = await pick({ accept: 'image/*' });
    if (!f || !img?.isConnected) return;
    try {
      const pic = await preparePicture(new Uint8Array(await f.arrayBuffer()), f.type || 'image/png'), old = JSON.parse(img.dataset.i);
      editor.pickImage(img);
      editor.updateImage({ m: state.active.addMedia(pic.data, pic.mime, { w: pic.w * 0.75, h: pic.h * 0.75 }), cr: undefined, h: Math.round(old.w * pic.h / pic.w * 10) / 10 }, 'Replace picture');
    } catch { toast(t('"{name}" could not be read as a picture.', { name: f.name }), { kind: 'warn' }); }
  },
  cropImage() { if (editor.image) tools.cropTool(JSON.parse(editor.image.dataset.i)); },
  async originalSize() {
    const i = JSON.parse(editor.image.dataset.i), m = state.active.media.get(i.m); if (!m) return;
    const b = m.w ? m : await createImageBitmap(new Blob([m.data], { type: m.mime })).then(x => ({ w: x.width * 0.75, h: x.height * 0.75 })), [l, tp, r, bt] = i.cr || [0, 0, 0, 0];
    editor.updateImage({ w: Math.round(b.w * (1 - l - r) * 10) / 10, h: Math.round(b.h * (1 - tp - bt) * 10) / 10 }, 'Resize picture');
  },

  // Page
  hf(kind) { closeSheets(); if (views.current) views.set('pages'); editor.editHf(kind); },
  pageNumberItems: () => [['ftr', 'Page numbers at the bottom'], ['hdr', 'Page numbers at the top']].flatMap(([w, label]) => [{ header: label }, { label: 'Left', action: () => numbers('n', 'left', w) }, { label: 'Centred', action: () => numbers('n', 'center', w) }, { label: 'Right', action: () => numbers('n', 'right', w) }, { label: 'Page 1 of 9', action: () => numbers('of', 'center', w) }]).concat(['-', { label: 'Remove page numbers', action: () => tools.removePageNumbers() }]),
  borderItems: () => [['all', 'All lines'], ['outside', 'Outer border'], ['inside', 'Inner lines'], ['none', 'No borders']].map(([k, label]) => ({ label, action: () => T.borders(editor, k) })),
});

/** Headers and footers are only on the real pages. */
function numbers(...a) { if (views.current) views.set('pages'); return tools.pageNumbers(...a); }

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() { editor.flush(); const label = state.active?.undo(); if (label) status(t('Undo: {what}', { what: t(label) })); }
function redo() { editor.flush(); const label = state.active?.redo(); if (label) status(t('Redo: {what}', { what: t(label) })); }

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

let sel = { type: 'none' };
const noDoc = () => !state.active;
const off = noDoc;
const notBody = () => !state.active || (sel.root && sel.root !== 'body');
const inTable = () => !!state.active && !!sel.cell;
const run = fn => () => { fn(); if (state.active && !document.querySelector('.backdrop.show')) editor.focus(); };

const styleItems = () => {
  const { map } = state.active.styles, order = ['normal', 'title', 'subtitle', 'heading 1', 'heading 2', 'heading 3', 'heading 4', 'quote', 'code'], at = s => { const i = order.indexOf(s.name.toLowerCase()); return i < 0 ? 99 : i; };
  return Object.values(map).filter(s => s.type === 'paragraph' && !s.hidden && (s.q || s.custom || s.id === sel.style)).sort((a, b) => at(a) - at(b)).slice(0, 26)
    .map(s => ({ label: styleLabel(s), raw: true, key: { normal: 'Mod+Alt+0', 'heading 1': 'Mod+Alt+1', 'heading 2': 'Mod+Alt+2', 'heading 3': 'Mod+Alt+3' }[s.name.toLowerCase()], checked: !sel.mixedStyle && s.id === sel.style, action: run(() => editor.setStyle(s.id)) }));
};
const fontItems = () => [...new Set([...(sel.rp?.font ? [sel.rp.font] : []), ...MENU_FONTS])].sort().map(f => ({ label: f, raw: true, checked: sel.rp?.font === f, action: run(() => editor.format({ font: f }, 'Font')) }));
const alignItems = () => [['left', 'Left', 'alignLeft', 'L'], ['center', 'Centred', 'alignCenter', 'E'], ['right', 'Right', 'alignRight', 'R'], ['justify', 'Justified', 'alignJustify', 'J']].map(([v, label, ic, k]) => ({ label, icon: ic, key: `Mod+Shift+${k}`, action: run(() => editor.formatPara({ al: v }, 'Alignment')), disabled: off }));
const lineItems = () => LINES.map(([v, label]) => ({ label, action: run(() => editor.formatPara({ ls: +v, lx: undefined, lm: undefined }, 'Line spacing')), disabled: off }));
const listItems = numbered => [...Object.entries(LIST_KINDS).filter(([k]) => isBullet(k) !== numbered).map(([k, v]) => ({ label: v.label, checked: sel.list === k, action: run(() => editor.list(k)) })),
  '-', { label: 'Increase indent', icon: 'indent', key: 'Tab', action: run(() => editor.indent(1)) }, { label: 'Decrease indent', icon: 'outdent', key: 'Shift+Tab', action: run(() => editor.indent(-1)) },
  ...(numbered ? ['-', { label: 'Start again at 1', action: run(() => editor.restart()), disabled: !sel.list }, { label: 'Continue the list above', action: run(() => editor.continueList()), disabled: !sel.list }] : [])];
const tableItems = () => [
  { label: 'Insert table…', icon: 'table', action: () => tools.tableTool(), disabled: off }, '-',
  ...[['Row above', () => T.addRow(editor, false)], ['Row below', () => T.addRow(editor, true)], ['Column left', () => T.addColumn(editor, false)], ['Column right', () => T.addColumn(editor, true)], '-',
    ['Merge cells', () => T.mergeCells(editor)], ['Split cell', () => T.splitCell(editor)], ['Even columns', () => T.evenColumns(editor)], '-',
    ['Select table', () => T.selectTable(editor)], ['Delete row', () => T.deleteRows(editor)], ['Delete column', () => T.deleteColumns(editor)], ['Delete table', () => T.deleteTable(editor)]].map(x => (x === '-' ? x : { label: x[0], action: run(x[1]), disabled: () => !inTable() })),
];
const dateItems = () => { const d = new Date(); return [today(), d.toLocaleDateString(LANG), d.toLocaleDateString(LANG, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), d.toLocaleDateString(LANG, { month: 'long', year: 'numeric' }), d.toLocaleTimeString(LANG, { hour: '2-digit', minute: '2-digit' })].map(x => ({ label: x, raw: true, action: run(() => editor.insertText(x)) })); };

function exportItems() {
  return [
    { label: 'Word document (DOCX)', icon: 'word', action: saveAs, disabled: noDoc },
    { label: 'Web page (HTML)', icon: 'globe', action: () => tools.exportAs('html'), disabled: noDoc },
    { label: 'Markdown', icon: 'markdown', action: () => tools.exportAs('md'), disabled: noDoc },
    { label: 'Plain text', icon: 'fileText', action: () => tools.exportAs('txt'), disabled: noDoc },
  ];
}

function insertItems() {
  return [
    { label: 'Picture…', icon: 'image', action: () => actions.addPictures(), disabled: off },
    { label: 'Table…', icon: 'table', action: () => tools.tableTool(), disabled: off },
    { label: 'Link…', icon: 'link', key: 'Mod+K', action: () => tools.linkTool(), disabled: off },
    { label: 'Comment…', icon: 'commentAdd', key: 'Mod+Alt+M', action: () => actions.comment(), disabled: notBody },
    '-',
    { label: 'Footnote', icon: 'footnote', key: 'Mod+Alt+F', action: () => editor.insertNote(), disabled: notBody },
    { label: 'Endnote', icon: 'endnote', key: 'Mod+Alt+D', action: () => editor.insertNote('endnote'), disabled: notBody },
    { label: 'Table of contents', icon: 'toc', action: () => insertToc(editor), disabled: notBody },
    '-',
    { label: 'Header', icon: 'header', action: () => actions.hf('hdr'), disabled: off },
    { label: 'Footer', icon: 'footer', action: () => actions.hf('ftr'), disabled: off },
    { label: 'Page numbers', icon: 'pageNo', submenu: actions.pageNumberItems(), disabled: off },
    '-',
    { label: 'Page break', icon: 'pageBreak', key: 'Mod+Enter', action: run(() => editor.insertBreak('page')), disabled: notBody },
    { label: 'Section break', icon: 'section', submenu: [{ label: 'On a new page', key: 'Mod+Shift+Enter', action: run(() => editor.insertBreak('section')) }, { label: 'On the same page', action: run(() => editor.insertBreak('continuous')) }], disabled: notBody },
    { label: 'Date and time', icon: 'calendar', submenu: dateItems(), disabled: off },
    { label: 'Special character…', icon: 'chars', action: () => tools.charTool(), disabled: off },
  ];
}
const newItems = () => TEMPLATES.map(([id, label]) => ({ label, action: () => tools.createNew({ template: id }) }));

function menus() {
  return [
    ['File', [
      { label: 'New…', icon: 'filePlus', key: 'Mod+Alt+N', action: () => tools.newTool() },
      { label: 'New from template', submenu: newItems() },
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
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
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo && !editor.waiting },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      ...clipItems(),
      { label: 'Select all', icon: 'selectAll', key: 'Mod+A', action: run(() => editor.selectAll()), disabled: off },
      '-',
      { label: 'Find and replace', icon: 'search', key: 'Mod+F', action: find, disabled: noDoc },
      { label: 'Track changes', icon: 'track', checked: () => !!state.active?.track, action: () => actions.track(), disabled: noDoc },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => editor.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => editor.zoomStep(-1), disabled: noDoc },
      { label: 'Actual size', key: 'Mod+0', action: () => editor.zoomTo(1), disabled: noDoc },
      { label: 'Fit width', icon: 'fitWidth', key: 'Mod+9', action: () => editor.fitWidth(), disabled: noDoc },
      { label: 'Whole page', icon: 'page', action: () => editor.fitPage(), disabled: noDoc },
      '-',
      { label: 'Formatting marks', icon: 'marks', key: 'F8', action: toggleMarks, checked: () => editor.stage.classList.contains('marks') },
      { label: 'Sidebar', icon: 'panelLeft', key: 'F4', action: toggleSidebar, checked: () => !document.body.classList.contains('side-collapsed') },
      { label: 'Properties panel', icon: 'panelRight', key: 'F6', action: toggleInspector, checked: () => !document.body.classList.contains('insp-collapsed') },
      { label: 'Theme', icon: 'palette', submenu: [['light', 'Light'], ['dark', 'Dark'], ['system', 'Same as system']].map(([v, label]) => ({ label, checked: () => getTheme() === v, action: () => applyTheme(v) })) },
      { label: 'Full screen', icon: 'fullscreen', key: 'F11', action: toggleFullscreen },
    ]],
    ['Insert', insertItems()],
    ['Format', [
      { label: 'Paragraph style', icon: 'paragraph', submenu: state.active ? styleItems() : [], disabled: off },
      { label: 'Font', icon: 'text', submenu: fontItems(), disabled: off },
      '-',
      ...[['Bold', 'bold', 'b', 'Mod+B'], ['Italic', 'italic', 'i', 'Mod+I'], ['Underline', 'underline', 'u', 'Mod+U'], ['Strikethrough', 'strike', 'strike', 'Mod+Shift+X'], ['Superscript', 'superscript', 'super', 'Mod+.'], ['Subscript', 'subscript', 'sub', 'Mod+,'], ['Small caps', 'smallCaps', 'sc'], ['All caps', null, 'caps']].map(([label, ic, k, key]) => ({ label, icon: ic, key, action: run(() => editor.toggle(k)), disabled: off })),
      { label: 'Larger text', icon: 'textLarger', key: 'Mod+Shift+.', action: run(() => bigger(1)), disabled: off }, { label: 'Smaller text', icon: 'textSmaller', key: 'Mod+Shift+,', action: run(() => bigger(-1)), disabled: off },
      '-',
      { label: 'Alignment', icon: 'alignLeft', submenu: alignItems(), disabled: off },
      { label: 'Line spacing', icon: 'spacing', submenu: lineItems(), disabled: off },
      { label: 'Bulleted list', icon: 'list', submenu: listItems(false), disabled: off },
      { label: 'Numbered list', icon: 'numbered', submenu: listItems(true), disabled: off },
      { label: 'Table', icon: 'table', submenu: tableItems(), disabled: off },
      '-',
      { label: 'Page size and margins', icon: 'page', action: () => actions.inspector('page'), disabled: noDoc },
      { label: 'Design', icon: 'palette', action: () => actions.inspector('doc'), disabled: noDoc },
      { label: 'Clear formatting', icon: 'clearFormat', key: 'Mod+\\', action: run(() => editor.clearFormat()), disabled: off },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Document Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'shield', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}
const clipItems = () => [
  { label: 'Cut', key: 'Mod+X', action: () => { editor.focus(); document.execCommand('cut'); }, disabled: () => !state.active || sel.collapsed && !editor.image },
  { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => { editor.focus(); document.execCommand('copy'); }, disabled: () => !state.active || sel.collapsed && !editor.image },
  ...(navigator.clipboard?.readText ? [{ label: 'Paste', key: 'Mod+V', action: () => paste(false), disabled: off }, { label: 'Paste without formatting', key: 'Mod+Shift+V', action: () => paste(true), disabled: off }] : []),
];
async function paste(plain) {
  try {
    const dt = new DataTransfer();
    if (!plain) for (const item of (await navigator.clipboard.read?.()) || []) for (const type of item.types) { const b = await item.getType(type); if (type === 'text/html') dt.setData('text/html', await b.text()); else if (type.startsWith('image/')) dt.items.add(new File([b], 'picture.png', { type })); }
    const text = await navigator.clipboard.readText();
    editor.focus();
    if (plain) { editor.insertPlain(text); return; }
    dt.setData('text/plain', text);
    await editor.paste({ clipboardData: dt, preventDefault() {}, stopPropagation() {} });
  } catch { toast(t('Your browser only allows pasting with {key}.', { key: keyLabel(plain ? 'Mod+Shift+V' : 'Mod+V') }), { kind: 'warn' }); }
}
const SIZES = [6, 7, 8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 60, 72, 96];
function bigger(d) { const s = sel.rp?.size || 11; editor.format({ size: d > 0 ? SIZES.find(x => x > s) || Math.round(s + 12) : SIZES.findLast(x => x < s) || Math.max(1, s - 1) }, 'Font size'); }
function find() { const s = String(getSelection() || '').trim(); sidebar.focusSearch(editor.rootOf(getSelection().focusNode) ? s : ''); }
function toggleMarks() { prefs('marks', editor.stage.classList.toggle('marks')); updateToolbar(); }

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

// ─── Toolbar ──────────────────────────────────────────────────────────────────

const TOOLBAR = [
  { id: 'sidebar', icon: 'panelLeft', tip: 'Sidebar', run: () => toggleSidebar(), mobile: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'new', icon: 'filePlus', tip: 'New document', key: 'Mod+Alt+N', run: () => tools.newTool(), always: true, phone: false },
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: () => openDialog(), always: true, phone: false },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: () => save() },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { id: 'style', tip: 'Paragraph style', select: 128, menu: styleItems, phone: false },
  { id: 'font', tip: 'Font', select: 118, menu: fontItems, phone: false },
  { id: 'size', tip: 'Font size', size: true, phone: false },
  '|',
  { id: 'bold', icon: 'bold', tip: 'Bold', key: 'Mod+B', run: () => editor.toggle('b') },
  { id: 'italic', icon: 'italic', tip: 'Italic', key: 'Mod+I', run: () => editor.toggle('i') },
  { id: 'underline', icon: 'underline', tip: 'Underline', key: 'Mod+U', run: () => editor.toggle('u') },
  { id: 'color', icon: 'textColor', tip: 'Text colour', colors: 'color' },
  { id: 'hl', icon: 'highlight', tip: 'Highlight', colors: 'hl', phone: false },
  '|',
  { id: 'align', icon: 'alignLeft', tip: 'Alignment', menu: alignItems, phone: false },
  { id: 'ul', icon: 'list', tip: 'Bulleted list', key: 'Mod+Shift+8', run: () => editor.list(isBullet(sel.list) ? sel.list : 'bullet') },
  { id: 'ol', icon: 'numbered', tip: 'Numbered list', key: 'Mod+Shift+7', run: () => editor.list(sel.list && !isBullet(sel.list) ? sel.list : 'decimal'), phone: false },
  '|',
  { id: 'image', icon: 'image', tip: 'Insert picture', run: () => actions.addPictures(), phone: false },
  { id: 'table', icon: 'table', tip: 'Insert table', run: () => (inTable() ? actions.inspector('text') : tools.tableTool()), phone: false },
  { id: 'link', icon: 'link', tip: 'Link', key: 'Mod+K', run: () => tools.linkTool(), phone: false },
  { id: 'comment', icon: 'commentAdd', tip: 'Add comment', key: 'Mod+Alt+M', run: () => actions.comment(), phone: false },
  { id: 'insert', icon: 'plus', tip: 'Insert', menu: insertItems },
  '~',
  { id: 'track', icon: 'track', tip: 'Track changes', run: () => actions.track(), phone: false },
  { id: 'marks', icon: 'marks', tip: 'Formatting marks', key: 'F8', run: () => toggleMarks(), phone: false },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: () => toggleInspector() },
];

function buildToolbar() {
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only.m-first')); continue; }
    const data = { 'data-tip': item.tip, 'data-key': item.key || null, 'aria-label': t(item.tip), dataset: { id: item.id, always: item.always ? '1' : '' } };
    if (item.size) {
      const n = el('input.tb-size', { type: 'text', inputmode: 'decimal', ...data });
      const set = () => { const v = parseFloat(n.value.replace(',', '.')); if (v > 0 && v !== sel.rp?.size) editor.format({ size: Math.min(400, Math.round(v * 2) / 2) }, 'Font size'); };
      n.addEventListener('focus', () => n.select());
      n.addEventListener('change', set);
      n.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); n.blur(); editor.focus(); } if (e.key === 'Escape') { n.value = sel.rp?.size || ''; editor.focus(); } if (/^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); bigger(e.key === 'ArrowUp' ? 1 : -1); n.focus(); } });
      if (item.phone === false) n.classList.add('p-hide');
      nodes.push(n);
      continue;
    }
    const b = el(item.select ? 'button.tb-select' : 'button.tb-btn', data);
    if (item.select) { b.style.width = `${item.select}px`; b.append(el('span')); b.dataset.menuTrigger = ''; } else b.innerHTML = icon(item.icon, 20);
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector') b.classList.add('d-only');
    if (!item.select && (item.menu || item.colors)) { b.classList.add('has-menu'); b.append(el('span.tb-caret', { html: icon('chevronDown', 10) })); b.dataset.menuTrigger = ''; }
    b.addEventListener('mousedown', e => e.preventDefault()); // the cursor stays in the text
    b.addEventListener('click', () => {
      const r = b.getBoundingClientRect();
      if (item.colors) { colorMenu(item.colors, r); return; }
      if (item.menu) { const m = showMenu(item.menu(), r.left, r.bottom + 4); if (item.id === 'font') m.querySelectorAll('.menu-item, [role=menuitem]').forEach(x => { x.style.fontFamily = cssFamily(x.textContent.trim()); }); return; }
      item.run();
    });
    if (item.phone === false) b.classList.add('p-hide');
    nodes.push(b);
  }
  $('#toolbar').replaceChildren(...nodes);
  updateToolbar();
}
function colorMenu(kind, r) {
  const text = kind === 'color', set = v => { closeMenus(); prefs(kind, v); editor.format(text ? { color: v || undefined } : { hl: v || undefined, shd: undefined }, text ? 'Text colour' : 'Highlight'); editor.focus(); updateToolbar(); };
  const well = el('input.sw.custom', { type: 'color', value: /^#/.test(sel.rp?.color || '') ? sel.rp.color : '#1d4ed8', 'aria-label': t('Own colour'), onchange: e => set(e.target.value) });
  const m = showMenu([{ label: text ? 'Automatic' : 'No highlight', action: () => set('') }], r.left, r.bottom + 4, { minWidth: 178 });
  m.append(el('div.swatches', { style: { padding: '6px 10px 8px', maxWidth: '170px' } }, ...(text ? COLORS.map(c => [c, c]) : MARKS).map(([k, c]) => el('button.sw', { type: 'button', 'aria-label': c, style: { '--c': c }, onclick: () => set(k) })), text ? well : null));
}

function updateToolbar() {
  const d = state.active, rp = sel.rp || {};
  for (const b of document.querySelectorAll('#toolbar [data-id]')) {
    const { id } = b.dataset;
    b.disabled = id === 'sidebar' || id === 'inspector' ? !d && isMobile() : !d && !b.dataset.always;
    const set = v => { b.classList.toggle('on', !!v); b.setAttribute('aria-pressed', String(!!v)); };
    if (id === 'bold') set(d && rp.b); if (id === 'italic') set(d && rp.i); if (id === 'underline') set(d && rp.u && rp.u !== 'none');
    if (id === 'ul') set(d && sel.list && isBullet(sel.list)); if (id === 'ol') set(d && sel.list && !isBullet(sel.list));
    if (id === 'style') b.firstChild.textContent = d && d.styles.map[sel.style] && !sel.mixedStyle ? styleLabel(d.styles.map[sel.style]) : d ? t('Several styles') : t('Paragraph style');
    if (id === 'font') b.firstChild.textContent = (d && rp.font) || (d ? '' : t('Font'));
    if (id === 'size' && document.activeElement !== b) b.value = (d && rp.size) || '';
    if (id === 'color') b.querySelector('.ic-color')?.setAttribute('style', `stroke:${/^#/.test(rp.color || '') && rp.color !== '#000000' ? rp.color : 'currentColor'}`);
    if (id === 'hl') b.querySelector('.ic-color')?.setAttribute('style', `stroke:${MARKS.find(m => m[0] === rp.hl)?.[1] || 'currentColor'}`);
    if (id === 'comment') b.disabled = notBody();
    if (id === 'track') set(d?.track); if (id === 'marks') set(editor.stage.classList.contains('marks'));
    if (id === 'undo') b.disabled = !d?.canUndo && !(d && editor.waiting);
    if (id === 'redo') b.disabled = !d?.canRedo;
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
  const al = document.querySelector('#toolbar [data-id=align] svg'), want = { center: 'alignCenter', right: 'alignRight', justify: 'alignJustify' }[sel.pp?.al] || 'alignLeft';
  if (al && al.parentElement.dataset.ic !== want) { al.parentElement.dataset.ic = want; al.outerHTML = icon(want, 20); }
}

on('selection', s => { sel = s; updateToolbar(); });
on('typing', () => { updateToolbar(); statusSoon(); });
on('shown', () => { if (state.active && !editor.lastSel?.a.p.isConnected) emit('selection', editor.info()); updateToolbar(); renderStatus(); });
on('layout', () => statusSoon());
on('zoom', renderStatus);
on('undo', undo);
on('redo', redo);
on('dropfiles', files => openFiles(files));
on('endnote', id => tools.endnoteTool(id));
on('imagedialog', () => actions.inspector('text'));
on('comment', () => { if (!isMobile() && !document.body.classList.contains('side-collapsed')) sidebar.show('review'); });
on('hf', hf => { if (hf) status(t('Press Esc or double-click the page to go back to the text')); });
on('toc', ({ link }) => { const p = link && target(editor, link.replace(/^#/, '')); if (p) { editor.select({ p, o: 0 }); editor.show(p); } });
on('followlink', url => {
  if (url.startsWith('#')) { const p = target(editor, url.slice(1)); if (p) editor.show(p); else toast(t('The target of this link does not exist.'), { kind: 'warn' }); return; }
  if (/^(https?|mailto|tel):/i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
});
$('#viewer').addEventListener('scroll', () => statusSoon(), { passive: true });
$('#viewer').addEventListener('contextmenu', e => {
  if (!state.active || !editor.rootOf(e.target) || e.shiftKey) return;
  e.preventDefault();
  editor.flush();
  const s = editor.info(), url = s.link?.url;
  showMenu([
    ...clipItems(), '-',
    ...(s.type === 'image' ? [{ label: 'Replace…', icon: 'open', action: () => actions.replaceImage() }, { label: 'Crop…', action: () => actions.cropImage() }, { label: 'Original size', action: () => actions.originalSize() }] : [
      ...(e.target.closest('.toc') ? [{ label: 'Update contents', icon: 'toc', action: () => updateToc(editor) }, '-'] : []),
      ...(url ? [{ label: 'Open link', icon: 'link', action: () => emit('followlink', url) }] : []),
      { label: url ? 'Edit link…' : 'Link…', icon: 'link', key: 'Mod+K', action: () => tools.linkTool() },
      { label: 'Comment…', icon: 'commentAdd', key: 'Mod+Alt+M', action: () => actions.comment(), disabled: notBody },
      '-',
      { label: 'Paragraph style', icon: 'paragraph', submenu: styleItems() },
      ...(s.list && !isBullet(s.list) ? [{ label: 'Start again at 1', action: run(() => editor.restart()) }, { label: 'Continue the list above', action: run(() => editor.continueList()) }] : []),
      ...(s.cell ? [{ label: 'Table', icon: 'table', submenu: tableItems() }] : []),
      { label: 'Clear formatting', icon: 'clearFormat', action: run(() => editor.clearFormat()) },
    ]),
  ], e.clientX, e.clientY);
});

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  $('#statusbar').replaceChildren(
    views.control, el('div.sb-group.sb-info', { id: 'sbInfo' }),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group', { id: 'sbZoom' },
      el('button.icon-btn.sm.v-page', { 'data-tip': 'Fit width', 'data-key': 'Mod+9', html: icon('fitWidth', 16), onclick: () => editor.fitWidth() }),
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', html: icon('zoomOut', 16), onclick: () => editor.zoomStep(-1) }),
      el('button.zoom-val', { id: 'zoomVal', 'data-tip': 'Actual size', onclick: () => editor.zoomTo(1) }),
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', html: icon('zoomIn', 16), onclick: () => editor.zoomStep(1) })));
}
let stTimer = 0, words = null;
function statusSoon() { if (!stTimer) stTimer = setTimeout(() => { stTimer = 0; renderStatus(); }, 250); }
function renderStatus() {
  const info = $('#sbInfo');
  if (!info) return;
  const d = state.active, page = d && editor.currentPage();
  $('#sbZoom').hidden = !d;
  $('#zoomVal').textContent = `${Math.round(editor.zoom * 100)} %`;
  if (!d || !page) { info.textContent = ''; return; }
  if (words?.body !== d.body) words = { body: d.body, n: d.counts().words };
  const n = page.i + 1, m = editor.pager.pages.length;
  info.textContent = isMobile() ? (views.current === 'text' ? '' : `${n} / ${m}`) : `${t('Page {n} of {m}', { n, m })} · ${t('{n} words', { n: words.n.toLocaleString(LANG) })}`;
}

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    document.body.classList.toggle('side-open', open);
    if (open) sidebar.show(sidebar.tab);
    updateToolbar();
    return;
  }
  sidebar.show(document.body.classList.contains('side-collapsed') ? sidebar.tab : null);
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
    ['Document', [['Mod+Alt+N', 'New document'], ['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as'], ['Mod+E', 'Export'], ['Mod+P', 'Print'], ['Mod+F', 'Find and replace'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['F4', 'Sidebar'], ['F6', 'Properties panel'], ['F8', 'Formatting marks']]],
    ['Text', [['Mod+B', 'Bold'], ['Mod+I', 'Italic'], ['Mod+U', 'Underline'], ['Mod+Shift+X', 'Strikethrough'], ['Mod+.', 'Superscript'], ['Mod+,', 'Subscript'], ['Mod+Shift+.', 'Larger text'], ['Mod+Shift+,', 'Smaller text'], ['Mod+K', 'Link'], ['Mod+Shift+V', 'Paste without formatting'], ['Mod+\\', 'Clear formatting']]],
    ['Paragraph and page', [['Mod+Alt+0', 'Normal text'], ['Mod+Alt+1', 'Heading 1'], ['Mod+Alt+2', 'Heading 2'], ['Mod+Alt+3', 'Heading 3'], ['Mod+Shift+L', 'Left'], ['Mod+Shift+E', 'Centred'], ['Mod+Shift+R', 'Right'], ['Mod+Shift+J', 'Justified'], ['Mod+Shift+8', 'Bulleted list'], ['Mod+Shift+7', 'Numbered list'], ['Mod+Enter', 'Page break'], ['Mod+Alt+F', 'Footnote'], ['Mod+Alt+M', 'Comment']]],
  ];
  const name = d => (/^Heading \d$/.test(d) ? t('Heading {n}', { n: d.slice(-1) }) : t(d));
  dialog({
    title: 'Keyboard shortcuts', width: 820, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', keyLabel(k))), el('dd', name(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About Document Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', APP),
      el('p', t('A word processor that runs entirely in your browser. Your documents are opened, edited and saved on this computer and are never uploaded anywhere.')),
      el('p', t('Parts of a Word file that cannot be edited here, such as charts and formulas, are kept and saved unchanged.')),
      el('p.muted', t('Built with pdf-lib, fontkit, fflate, marked and the fonts Carlito, Caladea, Liberation, Gelasio, Inter and DejaVu, which stand in for the usual Office fonts. Works offline once loaded.'))),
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
    if (r.bytes) { await openFile(new File([r.bytes], r.name), { recentId: r.id }); return; }
  } catch (err) { console.warn(err); }
  toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
}

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), lostDrafts()]);
  recentCache = list;
  if (state.active) return;
  const card = (ic, title, desc, fn, id) => el('button.start-card', { onclick: fn, dataset: { task: id } },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const tile = ({ name, meta, thumb, tip, open, remove }) => el('button.recent', { title: name, onclick: open },
    el('div.recent-thumb', thumb ? el('img', { src: thumb, alt: '' }) : el('span', { html: icon('fileText', 32) })),
    el('div.recent-name', name), el('div.recent-meta', meta),
    el('span.recent-x', { 'data-tip': tip, html: icon('close', 12), onclick: async e => { e.stopPropagation(); await remove(); renderStart(); } }));
  const from = id => () => tools.createNew({ template: id });
  $('#start').replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP), el('p', t('Open, edit and write Word documents. Everything happens on your computer; nothing is uploaded.')))),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('word', 34) }),
      el('div.sd-title', t('Drop a Word, Markdown, web page or text file here')),
      el('div.sd-sub', t('or')),
      el('div.row.center',
        el('button.btn.primary.lg', { onclick: () => tools.createNew() }, t('New document')),
        el('button.btn.lg', { onclick: openDialog }, t('Open…'))),
      el('div.sd-keys', `${keyLabel('Mod+Alt+N')} · ${keyLabel('Mod+O')}`)),
    lost.length ? el('div.start-recent.start-lost', el('div.start-h', el('span', t('Not saved yet'))), el('p.field-hint', t('These documents were open when the window closed. Nothing is lost.')),
      el('div.recent-grid', ...lost.map(d => tile({ name: d.name, meta: new Date(d.date).toLocaleString(LANG, { dateStyle: 'medium', timeStyle: 'short' }), tip: 'Discard', open: () => recoverDraft(d), remove: async () => { if (await confirmDialog('Discard draft', t('Delete the unsaved version of "{name}"?', { name: d.name }), { ok: 'Discard', danger: true })) await drafts.remove(d.id); } })))) : null,
    el('div.start-grid',
      card('word', 'Edit a Word file', 'Text, tables, pictures, comments and tracked changes', () => openPick('.docx,.dotx,.docm,.odt,.ott'), 'edit'),
      card('fileText', 'Word to PDF', 'Real text, links and bookmarks', () => openThenPdf(), 'pdf'),
      card('letter', 'Write a letter', 'Business letter with address and reference line', from('letter'), 'letter'),
      card('bookOpen', 'Write a report', 'With title page, contents and page numbers', from('report'), 'report'),
      card('table', 'Write an invoice', 'Table of items, total and bank details', from('invoice'), 'invoice'),
      card('quote', 'Write an essay', 'With footnotes, quotations and references', from('essay'), 'essay'),
      card('markdown', 'Markdown to Word', 'Also web pages and plain text', () => openPick('.md,.markdown,.txt,.html,.htm,image/*'), 'markdown'),
      card('palette', 'All templates', 'Minutes, notice, cancellation and more', () => tools.newTool({ template: 'letter' }), 'templates')),
    el('p.start-privacy', el('span', { html: icon('shield', 15) }), el('strong', t('Offline · private')), el('span.sep', '·'), t('Your documents never leave this device: no upload, no account, works offline.'), checkNote()),
    list.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent documents')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))),
    el('div.recent-grid', ...list.slice(0, 12).map(r => tile({ name: r.name, meta: new Date(r.date).toLocaleDateString(LANG), thumb: r.thumb, tip: 'Remove from list', open: () => openRecent(r), remove: () => recent.forget(r.id) })))) : null,
  ));
}
async function openThenPdf() { const doc = await openPick('.docx,.dotx,.docm,.odt,.ott'); if (doc) { await editor.job; savePdf(); } }

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  const reset = () => { depth = 0; document.body.classList.remove('dragging-files'); };
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = t(state.active ? 'Drop a document to open it, or a picture to insert it' : 'Drop a document to open it'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) reset(); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    reset();
    if (e.defaultPrevented) return; // dropped into the text, which reports it itself
    e.preventDefault();
    const files = [...e.dataTransfer.files];
    const waits = [...(e.dataTransfer.items || [])].map(i => i.getAsFileSystemHandle?.().catch(() => null) ?? null); // must be asked for at once
    const handles = await Promise.all(waits);
    openFiles(files, handles.length === files.length ? handles : []);
  });
  on('dropfiles', reset);
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));

document.addEventListener('keydown', e => {
  if (document.querySelector('.backdrop.show') || e.isComposing) return;
  const mod = isMac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase(), d = state.active;
  const inText = !!editor.rootOf(e.target), typing = isTyping(e.target) && !inText;
  const go = fn => { e.preventDefault(); e.stopPropagation(); fn(); };

  if (mod && e.altKey && !e.getModifierState('AltGraph')) {
    if (e.code === 'KeyN') return go(() => tools.newTool());
    if (!d || typing) return undefined;
    // sel follows a frame later, too late for a shortcut right after a click: ask the editor itself
    const elsewhere = () => editor.selection()?.root !== editor.flow;
    if (e.code === 'KeyF') return elsewhere() ? undefined : go(() => editor.insertNote());
    if (e.code === 'KeyD') return elsewhere() ? undefined : go(() => editor.insertNote('endnote'));
    if (e.code === 'KeyM') return go(() => actions.comment());
    const lv = { Digit0: 'Normal', Digit1: 'Heading1', Digit2: 'Heading2', Digit3: 'Heading3', Digit4: 'Heading4' }[e.code];
    if (lv) return go(() => editor.setStyle(lv === 'Normal' ? d.styles.normal : lv));
    return undefined;
  }
  if (mod && !e.altKey) {
    if (e.shiftKey && inText) {
      const f = { KeyL: () => editor.formatPara({ al: 'left' }, 'Alignment'), KeyE: () => editor.formatPara({ al: 'center' }, 'Alignment'), KeyR: () => editor.formatPara({ al: 'right' }, 'Alignment'), KeyJ: () => editor.formatPara({ al: 'justify' }, 'Alignment'), KeyX: () => editor.toggle('strike'), Digit8: () => editor.list('bullet'), Digit7: () => editor.list('decimal'), Period: () => bigger(1), Comma: () => bigger(-1) }[e.code];
      if (f) return go(f);
    }
    const fixed = { o: openDialog, s: () => (e.shiftKey ? saveAs() : save()), e: () => d && !e.shiftKey && tools.exportTool(), f: () => d && find(), h: isMac ? null : () => d && find(), w: isMac && d ? () => closeDoc(d) : null }[k];
    if (fixed) return go(fixed);
    if (!isMac && e.key === 'F4' && d) return go(() => closeDoc(d));
    if (!d || typing) return undefined;
    if (k === 'z') return go(e.shiftKey ? redo : undo);
    if (k === 'y') return go(redo);
    if (k === '=' || k === '+') return go(() => editor.zoomStep(1));
    if (k === '-') return go(() => editor.zoomStep(-1));
    if (k === '0') return go(() => editor.zoomTo(1));
    if (k === '9') return go(() => editor.fitWidth());
    if (inText && !e.shiftKey) {
      const f = { b: () => editor.toggle('b'), i: () => editor.toggle('i'), u: () => editor.toggle('u'), k: () => tools.linkTool(), '.': () => editor.toggle('super'), ',': () => editor.toggle('sub'), '\\': () => editor.clearFormat() }[k];
      if (f) return go(f);
    }
    return undefined;
  }
  const fn = { F4: toggleSidebar, F6: toggleInspector, F8: () => d && toggleMarks(), F11: toggleFullscreen }[e.key];
  if (fn) return go(fn);
  if (!typing && !inText && e.key === '?') showShortcuts();
  if (typing && e.key === 'Escape' && d && $('#sidePanel').contains(e.target)) return go(() => editor.focus());
  return undefined;
}, true);

addEventListener('beforeunload', e => {
  editor.flush();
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

for (const f of ['Inter', 'Calibri', 'Cambria']) cssFamily(f);
buildMenubar();
buildToolbar();
$('#mBackdrop').addEventListener('click', closeSheets);
buildStatus();
document.body.classList.add('no-doc');
showView();
activate(null);

// Shared title-bar Export button (Save as PDF and Print in every app)
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {
    docx: async () => { const doc = state.active, bytes = await buildBytes(doc); return bytes && { bytes, name: docxName(doc.name) }; },
    html: () => tools.buildExport('html'),
    txt: () => tools.buildExport('txt'),
  },
  enabled: () => !!state.active,
  items: exportItems,
  pages: async () => ({ name: state.active.name, pdf: await tools.pdfBytes() }),
});

// Start-page deep links: ?new=letter, ?task=templates
{
  const q = new URLSearchParams(location.search), id = q.get('new');
  if (q.has('new')) tools.createNew({ template: TEMPLATES.some(x => x[0] === id) ? id : 'blank' });
}
registerEntry({
  active: () => state.active,
  noFile: ['templates'],
  tasks: {
    open: openFiles,
    templates: () => tools.newTool({ template: 'letter' }),
    // Asks first: the click also lets every browser show its save dialog.
    'word-to-pdf': async files => {
      await openFiles(files);
      await editor.job;
      if (state.active && await confirmDialog('Word to PDF', 'Real text, links and bookmarks', { ok: 'Export' })) savePdf();
    },
  },
});

// Expose for debugging and tests
window.documentStudio = { state, app, editor, sidebar, inspector, actions, tools, tables: T, addDoc, openFile, openFiles, save, saveAs, undo, redo, closeDoc, activate, recoverDraft, lostDrafts, writeDocx, readDocx, WordDoc, updateToc, insertToc, find };

// The window itself never scrolls
document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);
