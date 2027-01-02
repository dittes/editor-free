// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts and the
// actions every part of the interface calls.

import { state, emit, on, select, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles, initTooltips, keyLabel, isMac } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { ResumeDoc, blankData, newSection, newItem, SECTION_TYPES, HAS_BULLETS, uid, defaultName } from './doc.js';
import { Viewer, prepareLayout, pageSvg } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector } from './inspector.js';
import { phoneViews } from '../../shared/phone.js';
import { TEMPLATES, ACCENTS, ACCENT_NAMES, template } from './templates.js';
import { FAMILIES, loadFamily } from './fonts.js';
import { sampleData } from './samples.js';
import { newResumeDialog, exportPdfDialog } from './tools.js';
import { buildPdf, toJsonResume, toPlainText, shrinkPhoto, stats } from './ops.js';
import * as recent from './recent.js';
import { onLeave, stored, notKept, isFull, askDiscard, NOT_SAVED, RETRY } from '../../shared/safety.js';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const viewer = new Viewer($('#viewer'));
const actions = {};
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), viewer, actions });
const inspector = new Inspector($('#inspector'), viewer, actions);
// Phones start with large fields; the page is one tap away
const views = phoneViews([['form', 'Fill in'], ['page', 'Page']], () => { viewer.finishEditing(); document.activeElement?.blur?.(); document.body.classList.remove('side-open', 'insp-open'); if (viewer.preview) viewer.setPreview(false); select(null); inspector.render(); updateToolbar(); emit('layout'); });
viewer.inForm = inspector.inForm = () => views.current === 'form';

applyTheme(getTheme());
if (!prefs('sideWidth')) document.documentElement.style.setProperty('--side-w', '264px');
initTooltips();
document.body.classList.toggle('mac', isMac);
if (prefs('inspector') === false) document.body.classList.add('insp-collapsed');
loadFamily('inter').catch(() => {});

// ─── Phones and small tablets ─────────────────────────────────────────────────

const mobileQuery = matchMedia('(max-width: 760px)');
const isMobile = () => document.body.classList.contains('mobile');
function applyMobile() {
  document.body.classList.toggle('mobile', mobileQuery.matches);
  document.body.classList.remove('side-open', 'insp-open');
  if ($('#toolbar').childElementCount) updateToolbar();
}
mobileQuery.addEventListener('change', () => { viewer.finishEditing(); applyMobile(); inspector.render(); emit('layout'); });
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
  $('#docTitle').textContent = doc ? `${doc.name}${doc.dirty ? ' •' : ''}` : 'Resume Studio';
  document.title = doc ? `${doc.dirty ? '• ' : ''}${doc.name} – Resume Studio` : (window.__seoTitle ??= document.title);
  renderStatus();
  updateToolbar();
}

function renderTabs() {
  const strip = $('#tabstrip');
  strip.replaceChildren(...state.docs.map(doc => {
    const tab = el(`div.tab${doc === state.active ? '.on' : ''}`, { role: 'tab', title: doc.name },
      el('span.tab-icon', { html: icon(doc.kind === 'coverLetter' ? 'letter' : 'fileText', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New resume', 'data-key': 'Mod+Alt+N', html: icon('plus', 16), onclick: () => newResume() }));
}

function addDoc(doc) {
  state.docs.push(doc);
  doc.addEventListener('change', e => {
    // Unsaved documents are named after the person until they are saved under a file name
    if (doc.autoName && !doc.fileHandle) doc.name = defaultName(doc.data);
    if (doc === state.active) renderChrome();
    scheduleAutosave(doc);
  });
  doc.addEventListener('saved', () => { renderChrome(); scheduleAutosave(doc, 50); });
  activate(doc);
  scheduleAutosave(doc, 800);
  return doc;
}

async function closeDoc(doc, { force = false } = {}) {
  if (doc === state.active) viewer.finishEditing();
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
  waiting.delete(doc);
  if (doc.dirty && doc.recentId) recent.letGo(doc.recentId);
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  return true;
}

// ─── Autosave (recent files) ──────────────────────────────────────────────────
// Every document is kept in this browser's recent list while you work, so a
// closed tab or a crash never loses a resume.

const autosaveTimers = new Map();
function scheduleAutosave(doc, delay = 1500) {
  clearTimeout(autosaveTimers.get(doc.id));
  // Typing without a pause must not put the copy off forever
  if (!waiting.has(doc)) waiting.set(doc, Date.now());
  autosaveTimers.set(doc.id, setTimeout(() => autosave(doc), Math.max(50, Math.min(delay, waiting.get(doc) + 15000 - Date.now()), full + RETRY - Date.now())));
}
const waiting = new Map(); // document → since when it has changes that are not stored yet
let full = 0;              // when the storage was found full
async function autosave(doc) {
  clearTimeout(autosaveTimers.get(doc.id));
  waiting.delete(doc);
  if (!state.docs.includes(doc)) return;
  const bytes = new TextEncoder().encode(JSON.stringify(doc.data));
  doc.recentId ||= doc.id;
  try {
    await recent.remember({ id: doc.recentId, name: doc.name, size: bytes.length, handle: null, bytes, unsaved: doc.dirty });
    full = 0;
    stored();
  } catch (err) {
    if (isFull(err)) { full = Date.now(); notKept(doc.name); scheduleAutosave(doc); }
    return;
  }
  try {
    const res = await prepareLayout(doc.data, { mode: 'print', maxPages: 1 });
    const svg = pageSvg(res.pages[0], { thumb: true });
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const thumb = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.outerHTML)}`;
    await recent.setThumb(doc.recentId, thumb, viewer.doc === doc ? viewer.pageCount : null);
  } catch { /* ignore */ }
  recentCache = await recent.list();
}
onLeave(() => { for (const doc of [...waiting.keys()]) autosave(doc); });

// ─── Opening files ────────────────────────────────────────────────────────────

function looksLikePdf(bytes) {
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 1024));
  return head.includes('%PDF-');
}

async function openBytes(bytes, name, { handle = null, recentId = null } = {}) {
  try {
    if (looksLikePdf(bytes)) {
      const p = progress('Reading PDF…');
      let res;
      try {
        const { fromPdf } = await import('./importers.js');
        res = await fromPdf(bytes, { onProgress: f => p.set(f) });
      } finally { p.done(); }
      const doc = new ResumeDoc(res.data, { name: name.replace(/\.pdf$/i, ''), handle: res.exact ? handle : null });
      doc.recentId = recentId;
      if (!res.exact) {
        doc.undoStack = [];
        doc.savedSnap = '';
        doc.dirty = true;
        toast(t('Imported "{name}". Check the sections: automatic import is never perfect.', { name }), { kind: 'warn', timeout: 7000 });
      }
      return addDoc(doc);
    }
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      const { fromDocx } = await import('./importers.js');
      let data;
      try { data = await fromDocx(bytes); } catch (err) { if (/^(zip|docx)$/.test(err.message)) throw new Error(t('This is not a Word document (.docx).')); throw err; }
      const doc = new ResumeDoc(data, { name: name.replace(/\.docx$/i, '') });
      doc.recentId = recentId; doc.savedSnap = ''; doc.dirty = true;
      toast(t('Imported "{name}". Check the sections: automatic import is never perfect.', { name }), { kind: 'warn', timeout: 7000 });
      return addDoc(doc);
    }
    if (/\.(doc|rtf|odt)$/i.test(name)) throw new Error(t('Save it as .docx or PDF first.'));
    const text = new TextDecoder().decode(bytes);
    const { fromJsonText } = await import('./importers.js');
    const data = fromJsonText(text);
    const doc = new ResumeDoc(data, { name: name.replace(/(\.resume)?\.json$/i, '') });
    doc.recentId = recentId;
    if (!/^\s*\{[\s\S]*"sections"/.test(text) || !recentId) { doc.savedSnap = ''; doc.dirty = !recentId; }
    if (recentId) doc.markSaved();
    return addDoc(doc);
  } catch (err) {
    console.error(err);
    toast(t('"{name}" could not be opened: {msg}', { name, msg: err.message }), { kind: 'error', timeout: 7000 });
    return null;
  }
}

async function openFiles(files, handles = []) {
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (/^image\//.test(f.type) && state.active) { await setPhoto(f); continue; }
    await openBytes(new Uint8Array(await f.arrayBuffer()), f.name, { handle: handles[i] || null });
  }
}

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('Resume (PDF, Word or JSON)'), accept: { 'application/pdf': ['.pdf'], 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'], 'application/json': ['.json'] } }] });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles);
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  const files = await pickFiles({ accept: '.pdf,.docx,.json,application/pdf,application/json', multiple: true });
  return openFiles(files);
}

async function newResume() {
  const res = await newResumeDialog();
  if (!res) return null;
  const data = res.sample ? sampleData(res.templateId) : blankData('resume', res.templateId);
  data.style.pageSize = res.pageSize;
  const doc = new ResumeDoc(data);
  doc.autoName = true;
  if (!res.sample) { doc.savedSnap = ''; }
  return addDoc(doc);
}

/** A cover letter with the same name, contact details and design as the active resume. */
function newCoverLetter() {
  const src = state.active?.kind === 'resume' ? state.active : null;
  const data = src ? { ...blankData('coverLetter'), profile: structuredClone(src.data.profile), style: structuredClone(src.data.style), meta: structuredClone(src.data.meta) } : sampleData(prefs('lastTemplate') || 'modern', 'coverLetter');
  data.linkedId = src?.id || null;
  const doc = new ResumeDoc(data);
  doc.autoName = true;
  doc.savedSnap = '';
  addDoc(doc);
  toast(t(src ? 'Cover letter created with your resume\'s design. Click the text to write.' : 'Cover letter created. Click the text to write.'), { kind: 'success' });
  return doc;
}

// ─── Saving & export ──────────────────────────────────────────────────────────

async function withBusy(label, fn) {
  const p = progress(label);
  try { return await fn(f => p.set(f)); } finally { p.done(); }
}

async function buildOutput(doc) {
  viewer.finishEditing();
  return withBusy('Saving…', async p => {
    const res = await prepareLayout(doc.data, { mode: 'print' });
    return buildPdf(doc.data, res, { attach: prefs('attachSource') ?? true, onProgress: p });
  });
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
  try { bytes = await buildOutput(doc); } catch (err) { console.error(err); toast(t('The PDF could not be created: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); return false; }
  const handle = await saveBytesAs(bytes, `${doc.name}.pdf`, 'pdf');
  if (handle === false) return false;
  if (handle) { doc.fileHandle = handle; doc.name = handle.name.replace(/\.pdf$/i, ''); doc.autoName = false; }
  doc.markSaved();
  return true;
}

const TYPES = {
  pdf: { description: 'PDF', accept: { 'application/pdf': ['.pdf'] }, mime: 'application/pdf' },
  docx: { description: 'Word', accept: { 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'] }, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  json: { description: 'JSON', accept: { 'application/json': ['.json'] }, mime: 'application/json' },
  txt: { description: 'Text', accept: { 'text/plain': ['.txt'] }, mime: 'text/plain' },
};

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveBytesAs(bytes, name, kind = 'pdf') {
  const type = TYPES[kind];
  if (window.showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: type.description, accept: type.accept }] });
      const w = await handle.createWritable();
      await w.write(bytes); await w.close();
      toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' });
      return handle;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    }
  }
  download(new Blob([bytes], { type: type.mime }), name);
  toast(t('Saved as {name}', { name }), { kind: 'success' });
  return null;
}

async function exportPdf() {
  const doc = state.active;
  if (!doc) return;
  viewer.finishEditing();
  const handle = await exportPdfDialog(doc, { saveBytes: saveBytesAs });
  if (handle && !doc.fileHandle) { doc.fileHandle = handle; doc.markSaved(); }
}

async function exportJson() {
  const doc = state.active;
  if (!doc) return;
  viewer.finishEditing();
  const json = JSON.stringify(toJsonResume(doc.data), null, 2);
  await saveBytesAs(new TextEncoder().encode(json), `${doc.name}.json`, 'json');
}

async function exportWord() {
  const doc = state.active;
  if (!doc) return;
  viewer.finishEditing();
  const { toDocx } = await import('./docx.js');
  await saveBytesAs(await toDocx(doc.data, { title: doc.name }), `${doc.name}.docx`, 'docx');
}

async function exportText() {
  const doc = state.active;
  if (!doc) return;
  viewer.finishEditing();
  await saveBytesAs(new TextEncoder().encode(toPlainText(doc.data)), `${doc.name}.txt`, 'txt');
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

// ─── Editing actions ──────────────────────────────────────────────────────────

const D = () => state.active;

Object.assign(actions, {
  setTemplate(id) {
    const doc = D(); if (!doc) return;
    const tp = template(id);
    viewer.finishEditing();
    doc.change('Change template', d => { d.style.templateId = tp.id; d.style.fontFamily = tp.font; d.style.accentColor = tp.accent; if (tp.fontSize) d.style.fontSize = tp.fontSize; });
    prefs('lastTemplate', tp.id);
    toastStatus(t('Template: {name}', { name: t(tp.name) }));
  },
  showTemplates() { if (isMobile()) { document.body.classList.add('side-open'); document.body.classList.remove('insp-open'); } sidebar.show('templates'); },
  toggleSection(id) {
    const doc = D(); const s = doc?.section(id); if (!s) return;
    doc.change(s.visible ? 'Hide section' : 'Show section', () => { s.visible = !s.visible; });
  },
  moveSection(id, dir) {
    const doc = D(); if (!doc) return;
    const i = doc.sections.findIndex(s => s.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= doc.sections.length) return;
    doc.change('Move section', d => { const [s] = d.sections.splice(i, 1); d.sections.splice(j, 0, s); });
  },
  reorderSection(from, to) {
    D()?.change('Move section', d => { const [s] = d.sections.splice(from, 1); d.sections.splice(to, 0, s); });
  },
  deleteSection(id) {
    const doc = D(); if (!doc) return;
    const s = doc.section(id);
    doc.change('Delete section', d => { d.sections = d.sections.filter(x => x.id !== id); });
    select(null);
    toast(t('Section "{name}" deleted', { name: s?.title || '' }), { action: { label: t('Undo'), run: undo } });
  },
  revealSection(id) {
    const n = document.querySelector(`.rb-heading[data-sec="${CSS.escape(id)}"]`) || document.querySelector(`.rb-section[data-sec="${CSS.escape(id)}"]`);
    if (n) { const r = n.getBoundingClientRect(), vr = $('#viewer').getBoundingClientRect(); if (r.top < vr.top + 20 || r.bottom > vr.bottom - 20) $('#viewer').scrollBy({ top: r.top - vr.top - 60, behavior: 'smooth' }); }
    if (isMobile()) setTimeout(closeSheets, 120);
  },
  addSection(type) {
    const doc = D(); if (!doc || doc.kind !== 'resume') return;
    const sec = newSection(type);
    const tp = template(doc.style.templateId);
    sec.items.push(type === 'skills' ? newItem(type) : newItem(type, HAS_BULLETS.has(type) ? { bullets: [''] } : {}));
    const idx = state.selection?.sec ? doc.sections.findIndex(s => s.id === state.selection.sec) + 1 : doc.sections.length;
    doc.change('Add section', d => { d.sections.splice(idx > 0 ? idx : d.sections.length, 0, sec); });
    void tp;
    select(sec.id, sec.items[0].id);
    const field = sec.type === 'summary' ? 'text' : 'title';
    viewer.editAfterRender(`i:${sec.id}:${sec.items[0].id}:${field}`);
  },
  addSectionItems() {
    const doc = D();
    const has = type => doc?.sections.some(s => s.type === type);
    return Object.entries(SECTION_TYPES).map(([type, def]) => ({ label: def.title, icon: def.icon, action: () => actions.addSection(type), disabled: !doc || doc.kind !== 'resume' || (def.single && has(type)) }));
  },
  addItem(secId, afterId) {
    const doc = D(); const sec = doc?.section(secId); if (!sec) return;
    if (sec.type === 'summary' && sec.items.length) return;
    const it = newItem(sec.type, HAS_BULLETS.has(sec.type) ? { bullets: [''] } : {});
    const idx = afterId ? sec.items.findIndex(i => i.id === afterId) + 1 : sec.items.length;
    doc.change('Add entry', () => { sec.items.splice(idx, 0, it); if (!sec.visible) sec.visible = true; });
    select(sec.id, it.id);
    viewer.editAfterRender(`i:${sec.id}:${it.id}:${sec.type === 'summary' ? 'text' : 'title'}`);
  },
  duplicateItem(secId, itemId) {
    const doc = D(); const sec = doc?.section(secId); if (!sec) return;
    const i = sec.items.findIndex(x => x.id === itemId);
    if (i < 0 || sec.type === 'summary') return;
    const copy = { ...structuredClone(sec.items[i]), id: uid() };
    doc.change('Duplicate entry', () => sec.items.splice(i + 1, 0, copy));
    select(sec.id, copy.id);
  },
  deleteItem(secId, itemId) {
    const doc = D(); const sec = doc?.section(secId); if (!sec) return;
    viewer.finishEditing();
    doc.change('Delete entry', () => { sec.items = sec.items.filter(x => x.id !== itemId); });
    select(sec.id);
    toastStatus(t('Entry deleted'));
  },
  sectionMenu(anchor) { const r = anchor.getBoundingClientRect(); showMenu(actions.addSectionItems(), r.left, r.top - 8); },
  moveItem(secId, itemId, dir) {
    const doc = D(); const sec = doc?.section(secId); if (!sec) return;
    const i = sec.items.findIndex(x => x.id === itemId), j = i + dir;
    if (i < 0 || j < 0 || j >= sec.items.length) return;
    doc.change('Move entry', () => { const [x] = sec.items.splice(i, 1); sec.items.splice(j, 0, x); });
  },
  addSkill(word) {
    const doc = D(); if (!doc || doc.kind !== 'resume') return;
    let sec = doc.sections.find(s => s.type === 'skills');
    doc.change('Add skill', d => {
      if (!sec) { sec = newSection('skills'); d.sections.push(sec); } else sec = d.sections.find(s => s.id === sec.id);
      const empty = sec.items.find(i => !i.title.trim());
      if (empty) empty.title = word; else sec.items.push(newItem('skills', { title: word }));
      sec.visible = true;
    });
    toastStatus(t('Added "{word}" to skills', { word }));
  },
  pickPhoto: async () => { const [f] = await pickFiles({ accept: 'image/*' }); if (f) await setPhoto(f); },
  async fitOnePage() {
    const doc = D(); if (!doc) return;
    viewer.finishEditing();
    const before = doc.snapshot();
    const pagesOf = async () => (await prepareLayout(doc.data, { mode: 'print' })).pages.length;
    if (await pagesOf() <= 1) { toast(t('It already fits on one page.'), { kind: 'success' }); return; }
    const st = doc.data.style;
    const steps = [() => { st.spacing = Math.max(0.6, +(st.spacing - 0.1).toFixed(2)); }, () => { st.margins = Math.max(10, st.margins - 1); }, () => { st.lineHeight = Math.max(1.15, +(st.lineHeight - 0.05).toFixed(2)); }, () => { st.fontSize = Math.max(8.5, st.fontSize - 0.5); }];
    for (let k = 0; k < 40; k++) {
      steps[k % steps.length]();
      if (await pagesOf() <= 1) { doc.commitFrom('Fit to one page', before); toast(t('Now fits on one page.'), { kind: 'success' }); return; }
    }
    doc.restore(before);
    doc.emitChange({});
    toast(t('There is too much content for one page. Shorten some entries or hide a section.'), { kind: 'warn', timeout: 6000 });
  },
});

async function setPhoto(file) {
  const doc = D(); if (!doc) return;
  try {
    const url = await shrinkPhoto(file);
    doc.change('Add photo', d => { d.profile.photoDataUrl = url; d.style.showPhoto = true; });
    select(null);
  } catch (err) { console.warn(err); toast(t('This image could not be read.'), { kind: 'error' }); }
}

on('additem', ({ sec, after }) => actions.addItem(sec, after));
on('dupitem', ({ sec, item }) => actions.duplicateItem(sec, item));
on('delitem', ({ sec, item }) => actions.deleteItem(sec, item));
on('photo', () => actions.pickPhoto());

on('itemmenu', ({ x, y, sec, item }) => {
  const doc = D(); const s = doc?.section(sec);
  if (!s) return;
  showMenu([
    s.type !== 'summary' ? { label: 'Add entry below', icon: 'plus', action: () => actions.addItem(sec, item) } : null,
    HAS_BULLETS.has(s.type) ? { label: 'Add bullet', icon: 'list', action: () => viewer.addBullet(sec, item, (doc.item(sec, item).bullets || []).length) } : null,
    s.type !== 'summary' ? { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: () => actions.duplicateItem(sec, item) } : null,
    '-',
    { label: 'Move up', icon: 'arrowUp', key: 'Alt+↑', action: () => actions.moveItem(sec, item, -1) },
    { label: 'Move down', icon: 'arrowDown', key: 'Alt+↓', action: () => actions.moveItem(sec, item, 1) },
    '-',
    { label: 'Delete entry', icon: 'trash', key: 'Delete', action: () => actions.deleteItem(sec, item) },
  ], x, y);
});

on('sectionmenu', ({ x, y, sec }) => {
  const doc = D(); const s = doc?.section(sec);
  if (!s) return;
  const tp = template(doc.style.templateId);
  showMenu([
    !(s.type === 'summary' && s.items.length) ? { label: 'Add entry', icon: 'plus', action: () => actions.addItem(sec) } : null,
    { label: 'Rename…', icon: 'editText', action: () => { select(sec); viewer.startEditing(`s:${sec}`); } },
    { label: s.visible ? 'Hide section' : 'Show section', icon: s.visible ? 'eyeOff' : 'eye', action: () => actions.toggleSection(sec) },
    tp.layout !== 'single' && s.type !== 'summary' ? { label: s.column === 'side' ? 'Move to main column' : 'Move to sidebar', icon: 'template', action: () => doc.change('Move section', () => { s.column = s.column === 'side' ? 'main' : 'side'; }) } : null,
    '-',
    { label: 'Move up', icon: 'arrowUp', action: () => actions.moveSection(sec, -1) },
    { label: 'Move down', icon: 'arrowDown', action: () => actions.moveSection(sec, 1) },
    '-',
    { label: 'Delete section', icon: 'trash', action: () => actions.deleteSection(sec) },
  ], x, y);
});

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() {
  const doc = D(); if (!doc) return;
  viewer.finishEditing();
  const label = doc.undo();
  if (label) toastStatus(t('Undo: {what}', { what: t(label) }));
}

function redo() {
  const doc = D(); if (!doc) return;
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
const noResume = () => state.active?.kind !== 'resume';
const selItem = () => (state.selection?.item ? state.selection : null);

async function needDoc() {
  if (state.active) return true;
  await openDialog();
  return !!state.active;
}

function templateItems() {
  return TEMPLATES.map(tp => ({ label: tp.name, icon: 'template', checked: () => state.active?.style.templateId === tp.id, action: () => actions.setTemplate(tp.id), disabled: noDoc }));
}
function fontItems() {
  return Object.entries(FAMILIES).map(([k, f]) => ({ label: f.label, raw: true, checked: () => state.active?.style.fontFamily === k, action: () => state.active?.change('Change font', d => { d.style.fontFamily = k; }), disabled: noDoc }));
}
function accentItems() {
  return ACCENTS.map((c, i) => ({ label: ACCENT_NAMES[i], icon: `sw${i}`, checked: () => state.active?.style.accentColor === c, action: () => state.active?.change('Change colour', d => { d.style.accentColor = c; }), disabled: noDoc }));
}

function menus() {
  return [
    ['File', [
      { label: 'New resume…', icon: 'filePlus', key: 'Mod+Alt+N', action: newResume },
      { label: 'New cover letter', icon: 'letter', action: newCoverLetter },
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      { label: 'Import', icon: 'importFile', submenu: [
        { label: 'Existing resume (PDF or Word)…', icon: 'importFile', action: importPdf },
        { label: 'JSON Resume (.json)…', icon: 'code', action: importJson },
      ] },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as…', key: 'Mod+Shift+S', action: saveAs, disabled: noDoc },
      { label: 'Export', icon: 'download', disabled: noDoc, submenu: exportItems() },
      '-',
      ...pdfPrintItems(),
      '-',
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      { label: 'Duplicate entry', icon: 'duplicate', key: 'Mod+D', action: () => selItem() && actions.duplicateItem(selItem().sec, selItem().item), disabled: () => !selItem() },
      { label: 'Move entry up', icon: 'arrowUp', key: 'Alt+↑', action: () => selItem() && actions.moveItem(selItem().sec, selItem().item, -1), disabled: () => !selItem() },
      { label: 'Move entry down', icon: 'arrowDown', key: 'Alt+↓', action: () => selItem() && actions.moveItem(selItem().sec, selItem().item, 1), disabled: () => !selItem() },
      { label: 'Delete entry', icon: 'trash', key: 'Delete', action: () => selItem() && actions.deleteItem(selItem().sec, selItem().item), disabled: () => !selItem() },
      '-',
      { label: 'Personal details…', icon: 'user', action: () => { select('profile'); showInspector(); }, disabled: noDoc },
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Actual size', key: 'Mod+0', action: () => viewer.zoomTo(1), disabled: noDoc },
      { label: 'Fit width', icon: 'fitWidth', key: 'Mod+1', action: () => viewer.fit('fit-width'), disabled: noDoc, checked: () => viewer.mode === 'fit-width' },
      { label: 'Fit page', icon: 'fitPage', key: 'Mod+2', action: () => viewer.fit('fit-page'), disabled: noDoc, checked: () => viewer.mode === 'fit-page' },
      '-',
      { label: 'Preview (hide hints)', icon: 'preview', key: 'Mod+Shift+P', action: togglePreview, checked: () => viewer.preview, disabled: noDoc },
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
      { label: 'Section', icon: 'sections', submenu: actions.addSectionItems(), disabled: noResume },
      { label: 'Entry in selected section', icon: 'plus', key: 'Mod+Enter', action: () => state.selection?.sec && state.selection.sec !== 'profile' && actions.addItem(state.selection.sec, state.selection.item), disabled: () => !state.selection?.sec || state.selection.sec === 'profile' || noResume() },
      { label: 'Bullet point', icon: 'list', action: addBulletToSelection, disabled: () => !selItem() || !HAS_BULLETS.has(state.active?.section(selItem().sec)?.type) },
      '-',
      { label: 'Photo…', icon: 'photo', action: actions.pickPhoto, disabled: noDoc },
    ]],
    ['Design', [
      { label: 'Template', icon: 'template', submenu: templateItems(), disabled: noDoc },
      { label: 'Font', icon: 'typography', submenu: fontItems(), disabled: noDoc },
      { label: 'Accent colour', icon: 'palette', submenu: accentItems(), disabled: noDoc },
      { label: 'Page size', icon: 'resize', disabled: noDoc, submenu: [
        { label: 'A4', checked: () => state.active?.style.pageSize === 'A4', action: () => state.active.change('Change page size', d => { d.style.pageSize = 'A4'; }) },
        { label: 'US Letter', checked: () => state.active?.style.pageSize === 'Letter', action: () => state.active.change('Change page size', d => { d.style.pageSize = 'Letter'; }) },
      ] },
      '-',
      { label: 'Fit to one page', icon: 'fit', action: () => actions.fitOnePage(), disabled: noDoc },
      { label: 'Browse templates', icon: 'template', action: () => actions.showTemplates(), disabled: noDoc },
    ]],
    ['Tools', [
      { label: 'ATS check', icon: 'ats', action: () => showAts(), disabled: noDoc },
      { label: 'Tailor to job description…', icon: 'target', action: () => tailor(), disabled: noDoc },
      { label: 'Matching cover letter', icon: 'letter', action: newCoverLetter },
      '-',
      { label: 'Export PDF…', icon: 'fileText', key: 'Mod+E', action: exportPdf, disabled: noDoc },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Resume Studio', icon: 'info', action: showAbout },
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
  bar.replaceChildren(...menus().map(([label], k) => {
    const b = el('button.menubar-item', { role: 'menuitem', 'data-menu-trigger': '' }, t(label));
    const open = () => {
      const r = b.getBoundingClientRect();
      bar.querySelectorAll('.open').forEach(n => n.classList.remove('open'));
      b.classList.add('open');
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
  { id: 'new', icon: 'filePlus', tip: 'New resume', key: 'Mod+Alt+N', run: newResume, always: true, phone: false },
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true, phone: false },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  { id: 'print', icon: 'print', tip: 'Print', key: 'Mod+P', run: printDoc },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { id: 'template', icon: 'template', tip: 'Template', label: 'Template', menu: templateItems },
  { id: 'font', icon: 'typography', tip: 'Font', menu: fontItems, phone: false },
  { id: 'accent', icon: 'palette', tip: 'Accent colour', menu: accentItems, swatch: true, phone: false },
  { id: 'section', icon: 'sections', tip: 'Add section', label: 'Section', menu: () => actions.addSectionItems() },
  { id: 'photo', icon: 'photo', tip: 'Photo', run: () => actions.pickPhoto(), phone: false },
  '|',
  { id: 'preview', icon: 'preview', tip: 'Preview (hide hints)', key: 'Mod+Shift+P', run: togglePreview, phone: false },
  '~',
  { id: 'ats', icon: 'ats', tip: 'ATS check', label: 'ATS Check', run: () => showAts() },
  { id: 'letter', icon: 'letter', tip: 'Matching cover letter', label: 'Cover letter', run: newCoverLetter },
  { id: 'export', icon: 'download', tip: 'Export PDF', key: 'Mod+E', label: 'Export PDF', run: exportPdf, primary: true, phone: false },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: toggleInspector },
];

function buildToolbar() {
  const bar = $('#toolbar');
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only.m-first')); continue; }
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, 'aria-label': t(item.tip), dataset: { id: item.id } });
    b.innerHTML = icon(item.icon, 20);
    if (item.phone === false) b.classList.add('p-hide');
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.primary) b.classList.add('tb-primary');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    if (item.swatch) b.append(el('span.tb-swatch'));
    if (item.menu) {
      b.classList.add('has-menu');
      b.append(el('span.tb-caret', { html: icon('chevronDown', 10) }));
      b.dataset.menuTrigger = '';
    }
    b.addEventListener('click', () => {
      if (!state.active && !item.always && item.id !== 'letter') return;
      if (item.menu) { const r = b.getBoundingClientRect(); showMenu(item.menu(), r.left, r.bottom + 4); return; }
      item.run?.();
    });
    nodes.push(b);
  }
  bar.replaceChildren(...nodes);
  updateToolbar();
}

function updateToolbar() {
  const doc = state.active;
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const id = b.dataset.id;
    const item = TOOLBAR.find(x => x.id === id);
    b.disabled = !doc && !item?.always && id !== 'letter';
    if (id === 'undo') b.disabled = !doc?.canUndo;
    if (id === 'redo') b.disabled = !doc?.canRedo;
    if (id === 'section' || id === 'template' && false) b.disabled = !doc || doc.kind !== 'resume';
    if (id === 'preview') b.classList.toggle('on', viewer.preview);
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
    const sw = b.querySelector('.tb-swatch');
    if (sw) sw.style.background = doc?.style.accentColor || 'var(--border)';
  }
}

on('layout', () => { if (viewer.mode !== 'custom') requestAnimationFrame(() => viewer.applyFit()); });

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const bar = $('#statusbar');
  const zoomSel = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' });
  zoomSel.addEventListener('click', () => {
    const r = zoomSel.getBoundingClientRect();
    showMenu([
      { label: 'Fit width', icon: 'fitWidth', action: () => viewer.fit('fit-width'), checked: viewer.mode === 'fit-width' },
      { label: 'Fit page', icon: 'fitPage', action: () => viewer.fit('fit-page'), checked: viewer.mode === 'fit-page' },
      '-',
      ...[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map(z => ({ label: `${Math.round(z * 100)} %`, raw: true, action: () => viewer.zoomTo(z), checked: viewer.mode === 'custom' && Math.abs(viewer.zoom - z) < 0.01 })),
    ], r.left, r.top - 8 - 300);
  });
  bar.replaceChildren(views.control,
    el('div.sb-group.d-only',
      el('button.icon-btn.sm', { 'data-tip': 'Previous page', 'data-key': 'PageUp', 'aria-label': t('Previous page'), html: icon('chevronLeft', 16), onclick: () => viewer.scrollToIndex(Math.max(0, viewer.current - 1)) }),
      el('span.sb-pages', { id: 'pageInfo' }),
      el('button.icon-btn.sm', { 'data-tip': 'Next page', 'data-key': 'PageDown', 'aria-label': t('Next page'), html: icon('chevronRight', 16), onclick: () => viewer.scrollToIndex(Math.min(viewer.pageCount - 1, viewer.current + 1)) })),
    el('div.sb-words', { id: 'wordInfo' }),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group.p-page',
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', 'aria-label': t('Zoom out'), html: icon('zoomOut', 16), onclick: () => viewer.zoomStep(-1) }),
      zoomSel,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', 'aria-label': t('Zoom in'), html: icon('zoomIn', 16), onclick: () => viewer.zoomStep(1) }),
      el('div.tb-sep'),
      el('button.icon-btn.sm', { id: 'fitW', 'data-tip': 'Fit width', 'data-key': 'Mod+1', 'aria-label': t('Fit width'), html: icon('fitWidth', 16), onclick: () => viewer.fit('fit-width') }),
      el('button.icon-btn.sm', { id: 'fitP', 'data-tip': 'Fit page', 'data-key': 'Mod+2', 'aria-label': t('Fit page'), html: icon('fitPage', 16), onclick: () => viewer.fit('fit-page') })),
  );
}

function renderStatus() {
  const doc = state.active;
  document.body.classList.toggle('no-doc', !doc);
  const info = $('#pageInfo');
  if (!info) return;
  if (!doc) { info.textContent = ''; $('#zoomVal').textContent = ''; $('#wordInfo').textContent = ''; return; }
  info.textContent = t('Page {n} of {total}', { n: viewer.current + 1, total: Math.max(1, viewer.pageCount) });
  $('#zoomVal').textContent = `${Math.round(viewer.zoom * 100)} %`;
  $('#wordInfo').textContent = t('{n} words', { n: stats(doc.data).words });
  $('#fitW')?.classList.toggle('on', viewer.mode === 'fit-width');
  $('#fitP')?.classList.toggle('on', viewer.mode === 'fit-page');
}

on('page', renderStatus);
on('zoom', renderStatus);
on('rendered', renderStatus);

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'templates');
    document.body.classList.toggle('side-open', open);
    if (open) sidebar.refresh();
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'templates'); else sidebar.show(null);
}

function toggleInspector() {
  if (views.current === 'form') return;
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

function showInspector() {
  if (views.current === 'form') { closeSheets(); return; }
  if (isMobile()) { document.body.classList.add('insp-open'); document.body.classList.remove('side-open'); updateToolbar(); return; }
  if (document.body.classList.contains('insp-collapsed')) toggleInspector();
}

function showSidebarTab(tab) {
  if (isMobile()) { document.body.classList.add('side-open'); document.body.classList.remove('insp-open'); updateToolbar(); }
  sidebar.show(tab);
}

async function showAts() { if (await needDoc()) showSidebarTab('ats'); }
async function tailor() {
  if (!(await needDoc())) return;
  if (isMobile()) { document.body.classList.add('side-open'); document.body.classList.remove('insp-open'); updateToolbar(); }
  sidebar.focusJobDescription();
}

function togglePreview() {
  if (!state.active) return;
  if (views.current === 'form') views.set('page');
  viewer.setPreview(!viewer.preview);
  select(null);
  updateToolbar();
  toastStatus(t(viewer.preview ? 'Preview: exactly what the PDF will look like' : 'Editing'));
}

on('openform', bind => { viewer.finishEditing(); views.set('form'); inspector.focusBind(bind); });
on('formfield', bind => inspector.focusBind(bind));

function addBulletToSelection() {
  const s = selItem(); if (!s) return;
  const it = state.active.item(s.sec, s.item);
  viewer.addBullet(s.sec, s.item, (it.bullets || []).length);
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
    const mv = ev => { const w = Math.max(200, Math.min(520, start + ev.clientX - sx)); document.documentElement.style.setProperty('--side-w', `${w}px`); };
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); emit('layout'); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();

// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Editing', [['Click', 'Edit text on the page'], ['Tab', 'Next field'], ['Shift+Tab', 'Previous field'], ['Enter', 'New bullet point (in a bullet)'], ['Backspace', 'Join with the bullet above (at its start)'], ['Mod+B', 'Bold (in bullets and paragraphs)'], ['Escape', 'Finish editing'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo']]],
    ['Entries', [['Mod+Enter', 'Add entry'], ['Mod+D', 'Duplicate entry'], ['Alt+↑', 'Move entry up'], ['Alt+↓', 'Move entry down'], ['Delete', 'Delete entry']]],
    ['Document', [['Mod+Alt+N', 'New resume'], ['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as'], ['Mod+E', 'Export PDF'], ['Mod+P', 'Print'], ['Mod+Shift+P', 'Preview'], ['Mod+=', 'Zoom in'], ['Mod+-', 'Zoom out'], ['Mod+0', 'Actual size'], ['Mod+1', 'Fit width'], ['Mod+2', 'Fit page'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  const label = k => (k.includes('+') && k !== 'Shift+Tab' ? keyLabel(k) : k === 'Shift+Tab' ? keyLabel('Shift+Tab') : k === 'Click' ? t('Click') : k);
  dialog({
    title: 'Keyboard shortcuts', width: 720, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', label(k))), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About Resume Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', 'Resume Studio'),
      el('p', t('Write a resume and cover letter that applicant tracking systems can read. Everything runs in your browser; nothing is uploaded.')),
      el('p.muted', t('Built with pdf-lib, fontkit and PDF.js (Mozilla). Fonts: Inter, Source Serif 4, IBM Plex Sans and DejaVu Sans (open licences). Works offline once loaded.'))),
  });
}

// ─── Start screen & recent files ──────────────────────────────────────────────

let recentCache = [];

function recentMenuItems() {
  return recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'fileText', action: () => openRecent(r) }));
}

async function openRecent(r) {
  const open = state.docs.find(d => d.recentId === r.id || d.id === r.id);
  if (open) { activate(open); return; }
  try {
    if (r.bytes) {
      const doc = await openBytes(r.bytes, r.name, { recentId: r.id });
      if (doc && r.unsaved) { doc.savedSnap = ''; doc.dirty = true; renderChrome(); }
      return doc;
    }
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  } catch (err) {
    console.warn(err);
    toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  }
}

async function importPdf() {
  const [f] = await pickFiles({ accept: '.pdf,.docx,application/pdf' });
  if (f) await openBytes(new Uint8Array(await f.arrayBuffer()), f.name);
}
async function importJson() {
  const [f] = await pickFiles({ accept: '.json,application/json' });
  if (f) await openBytes(new Uint8Array(await f.arrayBuffer()), f.name);
}

/** The list also holds work that was never saved as a file: ask before that goes. */
const mayClear = async list => { const own = list.filter(r => r.unsaved); return !own.length || askDiscard(own.map(r => r.name)); };

async function renderStart() {
  recentCache = await recent.list();
  const start = $('#start');
  if (state.active) return;
  const card = (ic, title, desc, fn, primary) => el(`button.start-card${primary ? '.primary' : ''}`, { onclick: fn },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.filter((r, i) => i < 12 || r.unsaved).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('fileText', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', [r.pages ? t('{n} pages', { n: r.pages }) : '', new Date(r.date).toLocaleDateString(), r.unsaved ? NOT_SAVED : ''].filter(Boolean).join(' · ')),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); if (r.unsaved && !(await askDiscard([r.name]))) return; await recent.forget(r.id); renderStart(); } })));
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', 'Resume Studio'), el('p', t('Write a resume that applicant tracking systems can read, with a matching cover letter. Everything happens on your computer; nothing is uploaded.')))),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('open', 34) }),
      el('div.sd-title', t('Drop a resume here (PDF, Word or JSON)')),
      el('div.sd-sub', t('or')),
      el('div.row.sd-btns', el('button.btn.primary.lg', { onclick: newResume }, t('New resume…')), el('button.btn.lg', { onclick: openDialog }, t('Open a file…'))),
      el('div.sd-keys', keyLabel('Mod+O'))),
    el('div.start-grid',
      card('filePlus', 'New ATS resume', 'Pick one of 10 templates and start typing', newResume, true),
      card('importFile', 'Import PDF or Word', 'Turn your current resume into editable sections', importPdf),
      card('code', 'Import / export JSON Resume', 'Portable backup in the open jsonresume.org format', async () => { if (state.active) exportJson(); else importJson(); }),
      card('template', 'Switch template', 'Restyle instantly; your content stays as it is', async () => { if (state.active) actions.showTemplates(); else newResume(); }),
      card('target', 'Tailor to a job ad', 'See which keywords of the job description you are missing', tailor),
      card('ats', 'ATS compatibility check', 'Offline audit of contact details, layout, length and wording', showAts),
      card('letter', 'Matching cover letter', 'Same name, contacts and design as your resume', newCoverLetter),
      card('download', 'Export PDF', 'Clean PDF with real text, no watermark', async () => { if (await needDoc()) exportPdf(); })),
    el('p.start-privacy', el('span', { html: icon('shield', 14) }), t('Offline · private: your resume never leaves this computer. No account, no upload.'), checkNote()),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent documents')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { if (await mayClear(await recent.list())) { await recent.clear(); renderStart(); } } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
  ));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = state.active ? t('Drop a PDF, Word or JSON file to open it in a new tab, or a picture to use as your photo.') : t('Drop to open'); });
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
      p: () => (e.shiftKey ? togglePreview() : printDoc()),
      e: () => exportPdf(),
      '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1),
      0: () => viewer.zoomTo(1), 1: () => viewer.fit('fit-width'), 2: () => viewer.fit('fit-page'),
      w: () => isMac && state.active && closeDoc(state.active),
    }[k];
    if (handled && !(typing && ['=', '+', '-', '0', '1', '2'].includes(k))) { e.preventDefault(); handled(); return; }
    if (k === 'z' && !(typing && !viewer.isEditing)) {
      if (viewer.isEditing) { viewer.finishEditing(); }
      e.preventDefault(); e.shiftKey ? redo() : undo(); return;
    }
    if (k === 'y' && !(typing && !viewer.isEditing)) { if (viewer.isEditing) viewer.finishEditing(); e.preventDefault(); redo(); return; }
    if (!typing && k === 'd' && selItem()) { e.preventDefault(); actions.duplicateItem(selItem().sec, selItem().item); return; }
    if (k === 'enter' && state.selection?.sec && state.selection.sec !== 'profile') { e.preventDefault(); viewer.finishEditing(); actions.addItem(state.selection.sec, state.selection.item); return; }
  }
  if (mod && e.altKey && (k === 'n' || e.code === 'KeyN')) { e.preventDefault(); newResume(); return; }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (!isMac && e.ctrlKey && e.key === 'F4' && state.active) { e.preventDefault(); closeDoc(state.active); return; }
  if (typing || !state.active) { if (e.key === '?' && !typing) showShortcuts(); return; }

  if (e.key === 'Escape') {
    if (viewer.preview) { togglePreview(); return; }
    select(null);
    return;
  }
  const s = selItem();
  if ((e.key === 'Delete' || e.key === 'Backspace') && s) { e.preventDefault(); actions.deleteItem(s.sec, s.item); return; }
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && s) { e.preventDefault(); actions.moveItem(s.sec, s.item, e.key === 'ArrowUp' ? -1 : 1); return; }
  if (e.key === 'Enter' && s) {
    e.preventDefault();
    const sec = state.active.section(s.sec);
    viewer.startEditing(`i:${s.sec}:${s.item}:${sec.type === 'summary' ? 'text' : 'title'}`);
    return;
  }
  if (e.key === 'PageDown') { e.preventDefault(); viewer.scrollToIndex(Math.min(viewer.pageCount - 1, viewer.current + 1)); return; }
  if (e.key === 'PageUp') { e.preventDefault(); viewer.scrollToIndex(Math.max(0, viewer.current - 1)); return; }
  if (e.key === '?') { showShortcuts(); }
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
  if (!isMobile()) return;
  if (e.target.closest('.tpl-card, .sec-row')) setTimeout(closeSheets, 150);
});
buildStatus();
activate(null);

// Expose for debugging and tests
window.resumeStudio = { state, viewer, sidebar, inspector, actions, openBytes, save, saveAs, exportPdf, newCoverLetter, addDoc, ResumeDoc, sampleData, blankData, buildPdf, prepareLayout, toJsonResume, toPlainText, undo, redo, menus, defaultName };

// The window itself never scrolls; focus moves into off-screen helpers must not shift the app.
document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);

// ─── Export button (shared title-bar button; Save as PDF and Print in every app) ───
function exportItems() {
  return [
        { label: 'PDF…', icon: 'fileText', key: 'Mod+E', action: exportPdf },
        { label: 'Word (.docx)', icon: 'fileText', action: exportWord },
        { label: 'JSON Resume (.json)', icon: 'code', action: exportJson },
        { label: 'Plain text (.txt)', icon: 'text', action: exportText },];
}
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {
    pdf: async () => { const doc = state.active; return { bytes: await buildOutput(doc), name: `${doc.name}.pdf` }; },
    docx: async () => { viewer.finishEditing(); const { toDocx } = await import('./docx.js'); return { data: await toDocx(state.active.data, { title: state.active.name }), name: `${state.active.name}.docx` }; },
    txt: () => { viewer.finishEditing(); return { data: toPlainText(state.active.data), name: `${state.active.name}.txt` }; },
  },
  enabled: () => !!state.active,
  ownPrintKey: true,
  print: printDoc,
  savePdf: exportPdf,
  items: exportItems,
});

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
registerEntry({ active: () => state.active, noFile: ['new'], tasks: { open: files => openFiles(files), new: newResume } });
