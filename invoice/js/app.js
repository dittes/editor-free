// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts and the actions
// every part of the interface calls.

import { state, emit, on, select, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, progress, download, pickFiles, initTooltips, keyLabel, isMac } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { registerEntry } from '../../shared/entry.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { InvoiceDoc, blankData, newItem, uid, taxNote, hasEinvoice, introKey, reminderData } from './doc.js';
import { Viewer, prepareLayout, pageSvg } from './viewer.js';
import { Sidebar, findings } from './sidebar.js';
import { Inspector } from './inspector.js';
import { phoneViews } from '../../shared/phone.js';
import { defaultFormat } from './ids.js';
import { TEMPLATES, template } from './templates.js';
import { FAMILIES, loadFamily } from './fonts.js';
import { sampleData } from './samples.js';
import { newDialog, exportDialog, output, autoFormat, rateDialog, numbersDialog } from './tools.js';
import { readLogo, buildPdf } from './ops.js';
import { toCii, toUbl } from './einvoice.js';
import { check, blockers, secOf } from './check.js';
import { toFa } from './fa3.js';
import { openAny } from './eimport.js';
import { word, words, money, today, addDays, dateText } from './labels.js';
import * as contacts from './contacts.js';
import * as ledger from './ledger.js';
import { overviewDialog, openLine } from './overview.js';
import * as repeat from './repeat.js';
import { repeatDialog, repeatsDialog, dueLine } from './repeatview.js';
import * as recent from './recent.js';
import { onLeave, stored, notKept, isFull, askDiscard, NOT_SAVED, RETRY } from '../../shared/safety.js';

const APP = 'Invoice Studio';

// ─── Boot ─────────────────────────────────────────────────────────────────────

if (prefs('inspector') === false) document.body.classList.add('insp-collapsed');
const viewer = new Viewer($('#viewer'));
const actions = {};
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), viewer, actions });
const inspector = new Inspector($('#inspector'), viewer, actions);
// Phones start with large fields; the page is one tap away
const views = phoneViews([['form', 'Fill in'], ['page', 'Page']], v => { settle(); document.body.classList.remove('side-open', 'insp-open'); if (viewer.preview) viewer.setPreview(false); inspector.start(); if (v === 'page') select(null); updateToolbar(); emit('layout'); });
viewer.inForm = inspector.inForm = () => views.current === 'form';
on('openform', bind => { viewer.finishEditing(); views.set('form'); actions.goTo({ sec: secOf(bind), bind }); });
on('formfield', bind => actions.goTo({ sec: secOf(bind), bind }));

applyTheme(getTheme());
if (!prefs('sideWidth')) document.documentElement.style.setProperty('--side-w', '264px');
initTooltips();
document.body.classList.toggle('mac', isMac);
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

const KIND_ICON = { invoice: 'invoice', quote: 'quote', credit: 'credit', reminder: 'mail' };

function activate(doc) {
  if (state.active === doc && doc) return renderChrome();
  viewer.finishEditing();
  document.activeElement?.blur?.();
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
  $('#tabstrip').replaceChildren(...state.docs.map(doc => {
    const tab = el(`div.tab${doc === state.active ? '.on' : ''}`, { role: 'tab', title: doc.name },
      el('span.tab-icon', { html: icon(KIND_ICON[doc.kind], 14) }), el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: (doc.dirty ? '<span class="dot"></span>' : '') + icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New document', 'aria-label': t('New document'), 'data-key': 'Mod+Alt+N', html: icon('plus', 16), onclick: () => newDoc() }));
}

function addDoc(doc) {
  state.docs.push(doc);
  doc.addEventListener('change', e => {
    if (!e.detail?.live) contacts.trackNumber(doc);
    if (doc === state.active) { if (e.detail?.live) { $('#docTitle').textContent = `${doc.name} •`; renderStatus(); } else renderChrome(); }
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


// ─── Autosave ─────────────────────────────────────────────────────────────────
// Every document is kept in this browser's recent list while you work, so a closed
// tab or a crash never loses an invoice.

const timers = new Map();
function scheduleAutosave(doc, delay = 1200) {
  clearTimeout(timers.get(doc.id));
  // Typing without a pause must not put the copy off forever
  if (!waiting.has(doc)) waiting.set(doc, Date.now());
  timers.set(doc.id, setTimeout(() => autosave(doc), Math.max(50, Math.min(delay, waiting.get(doc) + 15000 - Date.now()), full + RETRY - Date.now())));
}
const waiting = new Map(); // document → since when it has changes that are not stored yet
let full = 0;              // when the storage was found full
/** Resolves true once the document is stored. */
async function autosave(doc) {
  clearTimeout(timers.get(doc.id));
  waiting.delete(doc);
  if (!state.docs.includes(doc)) return false;
  const bytes = new TextEncoder().encode(JSON.stringify(doc.data));
  doc.recentId ||= doc.id;
  try {
    await recent.remember({ id: doc.recentId, name: doc.name, size: bytes.length, handle: null, bytes, unsaved: doc.dirty });
    full = 0;
    stored();
  } catch (err) {
    if (isFull(err)) { full = Date.now(); notKept(doc.name); scheduleAutosave(doc); }
    return false;
  }
  try {
    const res = await prepareLayout(doc.data), svg = pageSvg(res.pages[0], { thumb: true });
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    // Pictures of the page use system fonts in the list, as an image can't load the app's fonts
    await recent.setThumb(doc.recentId, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.outerHTML.replace(/font-family="[^"]*"/g, 'font-family="sans-serif"'))}`, res.pages.length);
  } catch { /* the list works without a picture */ }
  recentCache = await recent.list();
  return true;
}
onLeave(() => { for (const doc of [...waiting.keys()]) autosave(doc); });

/** Your company's details, bank account and design carry over to the next document. */
on('edited', bind => { const d = state.active?.data; if (d && /^(seller\.|pay\.(iban|bic|bank|holder|means|qr)|style\.|logo|taxMode|cashAcc)/.test(bind) && state.active.ownSeller) contacts.saveCompany(d); });

// ─── New and open ─────────────────────────────────────────────────────────────

/** A format of one country starts with a company there, as long as you have not entered yours. */
const HOME = { ksef: { party: { country: 'PL' } }, peppol: { party: { country: 'BE' } } };
/** A new document with your company's details, or with example content. */
function create({ kind = 'invoice', templateId = null, sample = false, lang = LANG, format = null } = {}) {
  settle();
  const co = contacts.company(), tpl = templateId || co?.style?.template || 'classic';
  const data = sample ? sampleData(kind, { lang, templateId: tpl, format }) : blankData(kind, { seller: co || HOME[format] || null, lang, templateId: tpl });
  if (!sample) {
    data.meta.number = contacts.suggestNumber(kind, lang, state.docs);
    if (co?.style && co.style.template !== tpl) { const tp = template(tpl); Object.assign(data.style, { template: tp.id, font: tp.font, accent: tp.accent, size: tp.size }); }
  }
  if (sample) data.origin = { type: 'sample', number: data.meta.number };
  if (format) data.eformat = format;
  const doc = new InvoiceDoc(data);
  if (!sample) doc.suggested.add(data.meta.number);
  addDoc(doc);
  if (format && kind !== 'quote') select('einv');
  return doc;
}

/** Finish typing, so that a number just entered counts before the next one is chosen. */
function settle() { viewer.finishEditing(); document.activeElement?.blur?.(); }

async function newDoc(kind = 'invoice', format = null) { const r = await newDialog({ kind, format }); return r ? create({ ...r, format }) : null; }

/** Turn the open document into another: quote → invoice, invoice → credit note, copy. */
function derive(kind) {
  const src = state.active; if (!src) return null;
  settle();
  const d = structuredClone(src.data), date = today(), was = d.kind;
  d.kind = kind; d.docId = uid(); d.series = ''; d.planned = '';
  if (d.origin) d.origin = { ...d.origin, notes: [], derived: true };
  const ksef = kind === 'credit' ? src.data.meta.ksefNo : '';
  Object.assign(d.meta, { ksefNo: '', refKsef: ksef });
  if (kind === 'credit') { d.meta.refNo = src.data.meta.number; d.meta.refDate = src.data.meta.date; d.paid = 0; } else { d.meta.refNo = ''; d.meta.refDate = ''; }
  const days = src.data.meta.due ? Math.round((Date.parse(src.data.meta.due) - Date.parse(src.data.meta.date)) / 864e5) : 14;
  d.meta.date = date;
  if (kind === 'invoice' && was === 'quote' && d.meta.deliveryMode === 'none') d.meta.deliveryMode = 'date';
  if (kind !== 'credit' && d.meta.deliveryMode === 'date') d.meta.delivery = date;
  d.meta.due = kind === 'invoice' ? addDays(date, days) : ''; d.meta.valid = kind === 'quote' ? addDays(date, 30) : '';
  if (kind === 'invoice' && was === 'invoice') d.paid = 0;
  d.meta.number = contacts.suggestNumber(kind, d.lang, state.docs);
  if (was !== kind) { d.text.title = ''; d.text.terms = ''; if (Object.values(words[`intro_${was}`]).includes(d.text.intro)) d.text.intro = words[`intro_${kind}`][d.lang]; }
  d.items.forEach(i => { i.id = uid(); });
  if (d.origin?.type === 'sample') d.origin.number = d.meta.number;
  const doc = new InvoiceDoc(d);
  doc.suggested.add(d.meta.number);
  addDoc(doc);
  doc.savedSnap = ''; doc.emitChange({});
  toast(t({ invoice: 'Invoice created', quote: 'Quote created', credit: 'Credit note created' }[kind]), { kind: 'success' });
  return doc;
}

// ─── Overview and payment reminders ───────────────────────────────────────────

function openOverview() {
  settle();
  return overviewDialog({
    open: openEntry, create: () => newDoc('invoice'),
    invoice: async e => { if (await openEntry(e)) derive('invoice'); },
    remind: async e => { const d = await ledger.documentOf(e.id); remind(e, d); },
    saveText: (text, name) => saveBytesAs(new TextEncoder().encode(text), name, 'csv'),
  }).then(() => { if (!state.active) renderStart(); });
}

// ─── Repeating invoices ───────────────────────────────────────────────────────

/** Makes the open invoice the pattern for the next ones, or updates the series it belongs to. */
async function repeatActive() {
  const doc = state.active;
  if (doc?.kind !== 'invoice') return null;
  settle();
  const e = await repeatDialog(structuredClone(doc.data), repeat.repeatOf(doc.data.series));
  if (!e) return null;
  // The invoice remembers its series; that is no edit of yours to undo
  const saved = !doc.dirty;
  doc.data.series = e.id;
  if (saved) doc.savedSnap = doc.snapshot();
  doc.emitChange({});
  toast(t('Saved. The next invoice is due on {date}.', { date: dateText(repeat.nextDate(e), LANG) }), { kind: 'success', action: { label: t('Show'), run: openRepeats } });
  return e;
}

/** Writes the invoices that are due; list: [{ id, date }]. You check them before they go out. */
async function createRepeats(list) {
  settle();
  const made = [];
  for (const { id, date } of list) {
    const e = repeat.repeatOf(id), tpl = e && await repeat.templateOf(id);
    if (!tpl) { toast(t('The pattern of this repeating invoice is missing. Set it up again from an invoice.'), { kind: 'error', timeout: 9000 }); continue; }
    const number = contacts.suggestNumber('invoice', tpl.lang, state.docs), doc = new InvoiceDoc(repeat.invoiceFor(tpl, e, date, { number }).data);
    doc.suggested.add(number);
    addDoc(doc);
    doc.savedSnap = ''; doc.emitChange({});
    // The date counts as done only once the new invoice is stored; otherwise it stays due
    if (!(await autosave(doc))) { toast(t('This browser could not store the repeating invoice. Free some space or leave private browsing, then try again.'), { kind: 'error', timeout: 9000 }); break; }
    repeat.advance(id);
    made.push(doc);
  }
  if (made.length) toast(t(made.length === 1 ? 'Invoice created. Check it, then save or export it.' : '{n} invoices created. Check them, then save or export them.', { n: made.length }), { kind: 'success' });
  return made;
}

function openRepeats() {
  settle();
  return repeatsDialog({ create: createRepeats, current: state.active?.kind === 'invoice' ? repeatActive : null, blank: () => newDoc('invoice'), saveText: (text, name) => saveBytesAs(new TextEncoder().encode(text), name, 'ics') })
    .then(() => { if (!state.active) renderStart(); });
}

/** Opens a document of the overview: the open tab, or the copy stored with the entry. */
async function openEntry(e) {
  const open = state.docs.find(d => d.data.docId === e.id);
  if (open) { activate(open); return open; }
  const data = await ledger.documentOf(e.id);
  if (!data) { toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' }); return null; }
  return addDoc(new InvoiceDoc(data));
}

/** A payment reminder for an entry of the overview; data is the invoice itself, when it is known. */
function remind(e, data = null) {
  settle();
  const co = contacts.company(), lang = data?.lang || prefs('docLang') || LANG;
  const seller = data ? { party: data.seller, logo: data.logo, pay: data.pay, style: data.style } : co;
  const doc = new InvoiceDoc(reminderData({ claims: [{ no: e.no, date: e.date, due: e.due, cents: e.open }], buyer: data?.buyer || { name: e.buyer }, currency: e.currency, lang, seller, claim: e.id, level: Math.min(3, e.reminders.length + 1) }));
  if (data?.text.outro) doc.data.text.outro = data.text.outro;
  if (data?.origin) doc.data.origin = { ...data.origin, notes: [], derived: true };
  addDoc(doc);
  doc.savedSnap = ''; doc.emitChange({});
  toast(t('Payment reminder created'), { kind: 'success' });
  return doc;
}
/** A reminder for the invoice you are looking at, whether or not it is in the overview. */
function remindActive() {
  const doc = state.active;
  if (doc?.kind !== 'invoice') return null;
  settle();
  const known = ledger.overview().find(x => x.id === doc.data.docId), m = doc.data.meta;
  if (known && !known.open) { toast(t('This invoice is settled. Nothing is open.')); return null; }
  return remind({ id: doc.data.docId, no: m.number, date: m.date, due: m.due, currency: doc.data.currency, open: known?.open ?? doc.totals().due, reminders: known?.reminders || [] }, doc.data);
}

async function openBytes(bytes, name, { handle = null, recentId = null } = {}) {
  try {
    const res = await openAny(bytes);
    if (res.book) { await loadBookData(res.book); if (!state.active) renderStart(); return null; }
    const isPdf = bytes[0] === 0x25 || /\.pdf$/i.test(name);
    if (!res.exact) res.data.origin = { type: 'import', name, notes: res.notes };
    const doc = new InvoiceDoc(res.data, recentId ? { name } : { name: name.replace(/\.(pdf|xml|json)$/i, ''), handle: res.exact && isPdf ? handle : null });
    doc.recentId = recentId;
    if (recentId) doc.autoName = false;
    addDoc(doc);
    // Also when an opened invoice comes back from the recent list or from a saved PDF
    const from = doc.data.origin;
    if (from?.notes.length) showNotes(from.name || name, from.notes);
    return doc;
  } catch (err) {
    if (err.constructor.name !== 'OpenError') console.error(err);
    toast(t('"{name}" could not be opened: {msg}', { name, msg: t(err.message) }), { kind: 'error', timeout: 9000 });
    return null;
  }
}

function showNotes(name, notes) {
  dialog({ title: 'Opened with changes', width: 500, buttons: [{ label: 'OK', value: true, primary: true }],
    body: el('div', el('p.dlg-text', t('“{name}” was made with another program. A few things are different here:', { name })), el('ul.note-list', ...notes.map(([k, p]) => el('li', t(k, p))))) });
}

async function openFiles(files, handles = []) {
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (/^image\//.test(f.type)) { if (state.active) await setLogo(f); else toast(t('Open or create a document first.'), { kind: 'warn' }); continue; }
    await openBytes(new Uint8Array(await f.arrayBuffer()), f.name, { handle: handles[i] || null });
  }
}

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('Invoices (PDF, XML, JSON)'), accept: { 'application/pdf': ['.pdf'], 'application/xml': ['.xml'], 'application/json': ['.json'] } }] });
      return openFiles(await Promise.all(handles.map(h => h.getFile())), handles);
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  return openFiles(await pickFiles({ accept: '.pdf,.xml,.json,application/pdf,application/xml,text/xml,application/json', multiple: true }));
}

// ─── Saving & export ──────────────────────────────────────────────────────────

async function withBusy(label, fn) {
  const p = progress(label);
  try { return await fn(f => p.set(f)); } finally { p.done(); }
}


/** Save writes a PDF that opens here again, with the e-invoice inside once it is complete. */
async function save() {
  const doc = state.active;
  if (!doc) return false;
  viewer.finishEditing();
  if (!doc.fileHandle?.createWritable) return saveAs();
  try {
    const out = await withBusy('Saving…', () => output(doc, autoFormat(doc)));
    const w = await doc.fileHandle.createWritable();
    await w.write(out.bytes); await w.close();
    done(doc);
    toast(t('Saved'), { kind: 'success', timeout: 1600 });
    return true;
  } catch (err) {
    if (err.name === 'AbortError') return false;
    console.warn(err);
    return saveAs();
  }
}

async function saveAs() {
  const doc = state.active;
  if (!doc) return false;
  viewer.finishEditing();
  let out;
  try { out = await withBusy('Saving…', () => output(doc, autoFormat(doc))); } catch (err) { console.error(err); toast(t('The file could not be created: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); return false; }
  const handle = await saveBytesAs(out.bytes, out.name, 'pdf');
  if (handle === false) return false;
  if (handle) { doc.fileHandle = handle; doc.name = handle.name.replace(/\.pdf$/i, ''); }
  done(doc);
  return true;
}

/** The document left the app: its number is used and it belongs in the overview. */
function sent(doc) { contacts.trackNumber(doc, { sent: true }); ledger.record(doc); }
function done(doc) { sent(doc); doc.markSaved(); }

const TYPES = {
  pdf: { description: 'PDF', accept: { 'application/pdf': ['.pdf'] }, mime: 'application/pdf' },
  xml: { description: 'XML', accept: { 'application/xml': ['.xml'] }, mime: 'application/xml' },
  csv: { description: 'CSV', accept: { 'text/csv': ['.csv'] }, mime: 'text/csv' },
  ics: { description: 'iCalendar', accept: { 'text/calendar': ['.ics'] }, mime: 'text/calendar' },
  json: { description: 'JSON', accept: { 'application/json': ['.json'] }, mime: 'application/json' },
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


async function exportAs(format = null) {
  const doc = state.active;
  if (!doc) return;
  viewer.finishEditing();
  const res = await exportDialog(doc, { saveBytes: saveBytesAs, goTo: actions.goTo, format });
  if (!res) return;
  // Only a PDF with its editable data can be opened again without losing anything
  if (['zugferd', 'pdf'].includes(res.fmt) && res.source) { if (res.handle && !doc.fileHandle) doc.fileHandle = res.handle; done(doc); } else sent(doc);
}

async function printDoc() {
  const doc = state.active;
  if (!doc) return;
  viewer.finishEditing();
  const { bytes } = await withBusy('Saving…', () => output(doc, 'pdf', { source: false }));
  sent(doc);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const frame = el('iframe', { style: { position: 'fixed', right: '0', bottom: '0', width: '1px', height: '1px', border: '0', opacity: '0' }, src: url });
  document.body.append(frame);
  frame.addEventListener('load', () => {
    setTimeout(() => { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch { window.open(url, '_blank'); } }, 300);
    setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 120000);
  });
}

// ─── Editing actions ──────────────────────────────────────────────────────────

const D = () => state.active;

/** Texts written by the app follow the language of the document. */
function translateIntro(d, to) {
  const k = introKey(d);
  if (Object.values(words[k]).includes(d.text.intro)) d.text.intro = words[k][to];
}

Object.assign(actions, {
  setTemplate(id) {
    const tp = template(id);
    D()?.change('Change template', d => Object.assign(d.style, { template: tp.id, font: tp.font, accent: tp.accent, size: tp.size }));
    emit('edited', 'style.template');
  },
  setKind(kind) {
    const doc = D(); if (!doc || doc.kind === kind) return;
    doc.change('Change type', d => {
      const was = d.kind, auto = contacts.autoNumber(doc);
      if (Object.values(words[`intro_${was}`]).includes(d.text.intro)) d.text.intro = words[`intro_${kind}`][d.lang];
      d.kind = kind;
      if (was === 'quote' && d.meta.deliveryMode === 'none') Object.assign(d.meta, { deliveryMode: 'date', delivery: d.meta.date || today() });
      if (!d.meta.number || auto) { d.meta.number = contacts.suggestNumber(kind, d.lang, state.docs.filter(x => x !== doc)); doc.suggested.add(d.meta.number); }
      if (kind === 'invoice' && !d.meta.due) d.meta.due = addDays(d.meta.date || today(), 14);
      if (kind === 'quote' && !d.meta.valid) d.meta.valid = addDays(d.meta.date || today(), 30);
    });
  },
  /** How urgent a payment reminder is, 1 to 3. */
  setLevel(level) {
    D()?.change('Change type', d => { const own = !Object.values(words[introKey(d)]).includes(d.text.intro); d.level = level; if (!own) d.text.intro = words[introKey(d)][d.lang]; });
  },
  addFee() { actions.addItem(null, { name: word(D().data.lang, 'fee'), vat: 0 }); viewer.editAfterRender(`item.${state.selection.item}.price`); },
  overview: () => openOverview(),
  repeats: () => openRepeats(),
  repeatInvoice: () => repeatActive(),
  /** The number the next new document of this kind will get. */
  nextNumber: kind => contacts.suggestNumber(kind, D()?.data.lang || LANG, state.docs),
  async editNumbers() { settle(); if (await numbersDialog({ lang: D()?.data.lang || LANG, openDocs: state.docs, kind: D()?.kind })) { toast(t('Numbers saved'), { kind: 'success' }); inspector.render(); } },
  exportEinvoice: () => exportAs(),
  setDocLang(lang) {
    D()?.change('Change language', d => { translateIntro(d, lang); d.lang = lang; });
    prefs('docLang', lang);
  },
  goTo(finding) {
    const { sec, bind } = finding;
    if (bind === 'items') { actions.addItem(); return; }
    if (sec === 'item') { select('item', bind.split('.')[1]); showInspector(); inspector.focus('item', bind); return; }
    select(sec); showInspector();
    inspector.focus(sec, bind);
  },
  addItem(afterId = null, init = {}) {
    const doc = D(); if (!doc) return;
    viewer.finishEditing();
    const list = doc.data.items, i = afterId ? list.findIndex(x => x.id === afterId) + 1 : list.length, near = list[Math.max(0, i - 1)];
    const it = newItem({ vat: near?.vat ?? doc.data.shipping.vat, unit: near?.unit ?? 'C62', ...init });
    doc.change('Add item', d => { d.items.splice(i, 0, it); });
    select('item', it.id);
    if (!init.name) viewer.editAfterRender(`item.${it.id}.name`);
  },
  duplicateItem(id) {
    const doc = D(), i = doc?.data.items.findIndex(x => x.id === id) ?? -1; if (i < 0) return;
    const copy = { ...structuredClone(doc.data.items[i]), id: uid() };
    doc.change('Duplicate item', d => { d.items.splice(i + 1, 0, copy); });
    select('item', copy.id);
  },
  deleteItem(id) {
    const doc = D(); if (!doc) return;
    viewer.finishEditing();
    doc.change('Delete item', d => { d.items = d.items.filter(x => x.id !== id); });
    select(null);
    toast(t('Item deleted'), { action: { label: t('Undo'), run: undo } });
  },
  moveItem(id, dir) {
    const doc = D(); if (!doc) return;
    const i = doc.data.items.findIndex(x => x.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= doc.data.items.length) return;
    doc.change('Move item', d => { const [x] = d.items.splice(i, 1); d.items.splice(j, 0, x); });
  },
  async pickLogo() { if (!D()) return; const [f] = await pickFiles({ accept: 'image/*' }); if (f) await setLogo(f); },
  useCustomer(c) {
    const doc = D(); if (!doc) return;
    const { id, ...buyer } = c; void id;
    doc.change('Choose customer', d => { d.buyer = { ...d.buyer, ...buyer }; });
    select('buyer');
  },
  useProduct(p) {
    const doc = D(); if (!doc) return;
    const { id, ...rest } = p; void id;
    const only = doc.data.items.length === 1 && doc.data.items[0];
    if (only && !only.name && !only.price) { doc.change('Add item', () => Object.assign(only, rest)); select('item', only.id); } else actions.addItem(null, rest);
  },
  customerMenu(anchor) {
    const r = anchor.getBoundingClientRect(), list = contacts.customers();
    showMenu(list.length ? list.slice(0, 40).map(c => ({ label: `${c.name}${c.city ? `, ${c.city}` : ''}`, raw: true, action: () => actions.useCustomer(c) })) : [{ label: 'No saved customers yet', disabled: true }], r.left, r.bottom + 4);
  },
  async saveBook() { return saveBytesAs(new TextEncoder().encode(JSON.stringify({ ...contacts.exportBook(), ...(await ledger.exportLedger()), ...(await repeat.exportRepeats()) }, null, 1)), `Invoice Studio ${today()}.json`, 'json'); },
  async loadBook() {
    const [f] = await pickFiles({ accept: '.json,application/json' });
    if (f) await openBytes(new Uint8Array(await f.arrayBuffer()), f.name);
  },
});

async function loadBookData(b) { contacts.importBook(b); await ledger.importLedger(b); await repeat.importRepeats(b); emit('book'); toast(t('Customers and products loaded'), { kind: 'success' }); }

async function setLogo(file) {
  const doc = D(); if (!doc) return;
  try {
    const url = await readLogo(file);
    doc.change('Add logo', d => { d.logo = url; });
    emit('edited', 'logo');
    select('design');
  } catch { toast(t('This picture could not be read.'), { kind: 'error' }); }
}

on('additem', after => actions.addItem(after));
on('dupitem', id => actions.duplicateItem(id));
on('delitem', id => actions.deleteItem(id));
on('logo', () => actions.pickLogo());
on('focusfield', ({ sec, bind }) => { select(sec); if (isMobile() || !document.body.classList.contains('insp-collapsed')) { showInspector(); inspector.focus(sec, bind); } });
on('otherrate', async bind => { const v = await rateDialog(); if (v !== null) D()?.change('Change VAT', () => D().set(bind, v)); });
on('itemmenu', ({ x, y, item }) => showMenu([
  { label: 'Add item below', icon: 'plus', key: 'Mod+Enter', action: () => actions.addItem(item) },
  { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: () => actions.duplicateItem(item) },
  '-',
  { label: 'Move up', icon: 'arrowUp', key: 'Alt+↑', action: () => actions.moveItem(item, -1) },
  { label: 'Move down', icon: 'arrowDown', key: 'Alt+↓', action: () => actions.moveItem(item, 1) },
  '-',
  { label: 'Delete item', icon: 'trash', key: 'Delete', action: () => actions.deleteItem(item) },
], x, y));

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
const selItem = () => (state.selection?.sec === 'item' && state.active?.item(state.selection.item) ? state.selection.item : null);
const styleItem = (label, change, edited) => () => { state.active?.change(label, d => change(d.style)); emit('edited', edited); };

const templateItems = () => TEMPLATES.map(tp => ({ label: tp.name, checked: state.active?.style.template === tp.id, action: () => actions.setTemplate(tp.id), disabled: noDoc }));
const fontItems = () => Object.entries(FAMILIES).map(([k, f]) => ({ label: f.label, raw: true, checked: state.active?.style.font === k, action: styleItem('Change font', s => { s.font = k; }, 'style.font'), disabled: noDoc }));
const newItems = () => Object.entries({ invoice: 'New invoice…', quote: 'New quote…', credit: 'New credit note…' }).map(([k, label]) => ({ label, icon: KIND_ICON[k], key: k === 'invoice' ? 'Mod+Alt+N' : null, action: () => newDoc(k) }));

function menus() {
  const doc = state.active, kind = doc?.kind;
  return [
    ['File', [
      ...newItems(),
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open and paid invoices…', icon: 'list', action: openOverview },
      { label: 'Repeating invoices…', icon: 'repeat', action: openRepeats },
      { label: 'Open recent', submenu: recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'fileText', action: () => openRecent(r) })), disabled: !recentCache.length },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as…', key: 'Mod+Shift+S', action: saveAs, disabled: noDoc },
      { label: 'Export e-invoice', icon: 'download', disabled: () => !doc || !hasEinvoice(kind), submenu: exportItems() },
      '-',
      ...pdfPrintItems(),
      '-',
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => doc && closeDoc(doc), disabled: noDoc },
    ]],
    ['Edit', [
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !doc?.canUndo },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !doc?.canRedo },
      '-',
      { label: 'Add item', icon: 'plus', key: 'Mod+Enter', action: () => actions.addItem(selItem()), disabled: noDoc },
      { label: 'Duplicate item', icon: 'duplicate', key: 'Mod+D', action: () => actions.duplicateItem(selItem()), disabled: () => !selItem() },
      { label: 'Move up', icon: 'arrowUp', key: 'Alt+↑', action: () => actions.moveItem(selItem(), -1), disabled: () => !selItem() },
      { label: 'Move down', icon: 'arrowDown', key: 'Alt+↓', action: () => actions.moveItem(selItem(), 1), disabled: () => !selItem() },
      { label: 'Delete item', icon: 'trash', key: 'Delete', action: () => actions.deleteItem(selItem()), disabled: () => !selItem() },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Actual size', key: 'Mod+0', action: () => viewer.zoomTo(1), disabled: noDoc },
      { label: 'Fit width', icon: 'fitWidth', key: 'Mod+1', action: () => viewer.fit('fit-width'), disabled: noDoc, checked: () => viewer.mode === 'fit-width' },
      { label: 'Fit page', icon: 'fitPage', key: 'Mod+2', action: () => viewer.fit('fit-page'), disabled: noDoc, checked: () => viewer.mode === 'fit-page' },
      '-',
      { label: 'Preview', icon: 'preview', key: 'Mod+Shift+P', action: togglePreview, checked: () => viewer.preview, disabled: noDoc },
      { label: 'Sidebar', icon: 'panelLeft', key: 'F4', action: toggleSidebar, checked: () => !document.body.classList.contains('side-collapsed') },
      { label: 'Properties panel', icon: 'panelRight', key: 'F6', action: toggleInspector, checked: () => !document.body.classList.contains('insp-collapsed') },
      '-',
      { label: 'Theme', icon: 'palette', submenu: [['Light', 'light'], ['Dark', 'dark'], ['Same as system', 'system']].map(([label, v]) => ({ label, checked: getTheme() === v, action: () => applyTheme(v) })) },
      { label: 'Full screen', icon: 'fullscreen', key: 'F11', action: toggleFullscreen },
    ]],
    ['Document', [
      { label: 'Create invoice from this quote', icon: 'invoice', action: () => derive('invoice'), disabled: kind !== 'quote' },
      { label: 'Create credit note for this invoice', icon: 'credit', action: () => derive('credit'), disabled: kind !== 'invoice' },
      { label: 'Write a payment reminder', icon: 'mail', action: remindActive, disabled: kind !== 'invoice' },
      { label: 'Repeat this invoice…', icon: 'repeat', action: repeatActive, disabled: kind !== 'invoice' },
      { label: 'Duplicate with a new number', icon: 'duplicate', action: () => derive(kind), disabled: () => !doc || kind === 'reminder' },
      '-',
      { label: 'E-invoice', icon: 'code', action: () => actions.goTo({ sec: 'einv' }), disabled: () => !doc || !hasEinvoice(kind) },
      { label: 'Invoice numbers…', icon: 'hash', action: actions.editNumbers },
      '-',
      { label: 'Customer', icon: 'user', action: () => actions.goTo({ sec: 'buyer', bind: 'buyer.name' }), disabled: noDoc },
      { label: 'Your company', icon: 'briefcase', action: () => actions.goTo({ sec: 'seller', bind: 'seller.name' }), disabled: noDoc },
      { label: 'VAT, discount, shipping', icon: 'percent', action: () => actions.goTo({ sec: 'tax', bind: 'taxMode' }), disabled: noDoc },
      { label: 'Payment', icon: 'bank', action: () => actions.goTo({ sec: 'pay', bind: 'pay.iban' }), disabled: noDoc },
      '-',
      { label: 'Check', icon: 'okCircle', action: () => showSidebarTab('check'), disabled: noDoc },
      { label: 'Customers and products', icon: 'user', action: () => showSidebarTab('book'), disabled: noDoc },
    ]],
    ['Design', [
      { label: 'Template', icon: 'template', submenu: templateItems(), disabled: noDoc },
      { label: 'Font', icon: 'typography', submenu: fontItems(), disabled: noDoc },
      { label: 'Accent colour', icon: 'palette', disabled: noDoc, action: () => actions.goTo({ sec: 'design' }) },
      { label: 'Logo…', icon: 'image', action: actions.pickLogo, disabled: noDoc },
      { label: 'Page size', icon: 'resize', disabled: noDoc, submenu: [['A4', 'A4'], ['US Letter', 'Letter']].map(([label, v]) => ({ label, checked: doc?.style.pageSize === v, action: styleItem('Change page size', s => { s.pageSize = v; }, 'style.pageSize') })) },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About e-invoices', icon: 'info', action: showEinvoiceHelp },
      { label: 'About Invoice Studio', icon: 'info', action: showAbout },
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
  { id: 'new', icon: 'filePlus', tip: 'New document', menu: newItems, always: true, phone: false },
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true, phone: false },
  { id: 'overview', icon: 'list', tip: 'Open and paid invoices', run: openOverview, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  { id: 'print', icon: 'print', tip: 'Print', key: 'Mod+P', run: printDoc },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { id: 'item', icon: 'plus', tip: 'Add item', key: 'Mod+Enter', label: 'Item', run: () => actions.addItem(selItem()) },
  { id: 'customer', icon: 'user', tip: 'Customer', label: 'Customer', run: () => actions.goTo({ sec: 'buyer', bind: 'buyer.name' }), phone: false },
  { id: 'template', icon: 'template', tip: 'Template', label: 'Template', menu: templateItems },
  { id: 'logo', icon: 'image', tip: 'Logo', run: () => actions.pickLogo(), phone: false },
  '|',
  { id: 'preview', icon: 'preview', tip: 'Preview', key: 'Mod+Shift+P', run: () => togglePreview(), phone: false },
  '~',
  { id: 'einvoice', icon: 'code', tip: 'Export e-invoice', key: 'Mod+E', label: 'E-invoice', run: () => exportAs() },
  { id: 'check', icon: 'okCircle', tip: 'Check', label: 'Check', run: () => showSidebarTab('check') },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: () => toggleInspector() },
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
    if (item.menu) {
      b.classList.add('has-menu');
      b.append(el('span.tb-caret', { html: icon('chevronDown', 10) }));
      b.dataset.menuTrigger = '';
    }
    b.addEventListener('click', () => {
      if (!state.active && !item.always) return;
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
    b.disabled = !doc && !TOOLBAR.find(x => x.id === id)?.always;
    if (id === 'einvoice' && doc && !hasEinvoice(doc.kind)) b.disabled = true;
    if (id === 'undo') b.disabled = !doc?.canUndo;
    if (id === 'redo') b.disabled = !doc?.canRedo;
    if (id === 'preview') b.classList.toggle('on', viewer.preview);
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}

on('layout', () => { if (viewer.mode !== 'custom') requestAnimationFrame(() => viewer.applyFit()); });

/** The Check button shows whether something is still missing. */
on('rendered', () => {
  const b = $('#toolbar [data-id="check"]'), doc = state.active;
  if (!b || !doc) return;
  const n = findings(doc).filter(i => i.level === 'error' && i.scope !== 'xr').length;
  b.classList.toggle('good', !n);
  b.querySelector('.ico').outerHTML = icon(n ? 'warnTri' : 'okCircle', 20);
});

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
    el('div.sb-words', { id: 'sumInfo' }),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.p-form.m-total.m-only', { id: 'phoneSum' }),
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
  const doc = state.active, info = $('#pageInfo');
  document.body.classList.toggle('no-doc', !doc);
  if (!info) return;
  if (!doc) { info.textContent = ''; $('#zoomVal').textContent = ''; $('#sumInfo').textContent = ''; return; }
  info.textContent = t('Page {n} of {total}', { n: viewer.current + 1, total: Math.max(1, viewer.pageCount) });
  $('#zoomVal').textContent = `${Math.round(viewer.zoom * 100)} %`;
  $('#sumInfo').textContent = $('#phoneSum').textContent = t('Total {sum}', { sum: money(doc.totals().gross, doc.data.currency, LANG) });
  $('#fitW')?.classList.toggle('on', viewer.mode === 'fit-width');
  $('#fitP')?.classList.toggle('on', viewer.mode === 'fit-page');
}
for (const ev of ['page', 'zoom', 'rendered']) on(ev, renderStatus);

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'check');
    document.body.classList.toggle('side-open', open);
    if (open) sidebar.refresh();
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'check'); else sidebar.show(null);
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


function togglePreview() {
  if (!state.active) return;
  if (views.current === 'form') views.set('page');
  viewer.setPreview(!viewer.preview);
  select(null);
  updateToolbar();
  toastStatus(t(viewer.preview ? 'Preview: exactly what the PDF will look like' : 'Editing'));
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
    ['Editing', [['Click', 'Edit text on the page'], ['Tab', 'Next field'], ['Shift+Tab', 'Previous field'], ['Escape', 'Finish editing'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo']]],
    ['Items', [['Mod+Enter', 'Add item'], ['Mod+D', 'Duplicate item'], ['Alt+↑', 'Move up'], ['Alt+↓', 'Move down'], ['Delete', 'Delete item']]],
    ['Document', [['Mod+Alt+N', 'New document'], ['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as'], ['Mod+E', 'Export'], ['Mod+P', 'Print'], ['Mod+Shift+P', 'Preview'], ['Mod+0', 'Actual size'], ['Mod+1', 'Fit width'], ['Mod+2', 'Fit page'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 720, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', k === 'Click' ? t(k) : k.includes('+') ? keyLabel(k) : k)), el('dd', t(d))]))))),
  });
}

function showEinvoiceHelp() {
  const p = s => el('p', t(s));
  dialog({
    title: 'About e-invoices', width: 560, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.help-text',
      p('An e-invoice carries its details as data, so the recipient’s software can read them. A plain PDF does not count as one.'),
      el('h3', 'ZUGFeRD'), p('A PDF with the data attached. It looks like any invoice and suits business customers. Factur-X is the French name of the same format.'),
      el('h3', 'XRechnung'), p('A data file without a page. Public authorities in Germany ask for it, together with their Leitweg-ID.'),
      el('h3', 'KSeF'), p('The national system of Poland. The app writes the XML file in structure FA(3); you add it in the free Aplikacja Podatnika KSeF, which sends it and gives you its KSeF number. Customers abroad and private customers also need the QR code from that app on the page.'),
      el('h3', 'Peppol'), p('A network that carries e-invoices between companies, required in Belgium. The app writes the XML file; an accounting program or a Peppol service delivers it.'),
      el('h3', t('Who has to send them')),
      el('p', el('strong', t('Germany')), ' ', t('Businesses with more than 800,000 euros of turnover in 2026 send e-invoices to other German businesses for sales from 1 January 2027, all others from 1 January 2028.')),
      p('Exceptions include invoices to private customers, invoices up to 250 euros and invoices from small businesses under § 19 UStG. Every business has to be able to receive e-invoices since 2025.'),
      el('p', el('strong', t('Poland')), ' ', t('Since 1 January 2027 all businesses issue their invoices to other businesses in KSeF, including the smallest. Invoices to private customers are voluntary there.')),
      el('p', el('strong', t('Belgium')), ' ', t('Since 1 January 2026 companies registered for VAT send e-invoices to each other, usually through Peppol. A PDF alone is not enough.')),
      el('p.dlg-hint', t('As of January 2027, without guarantee. Ask your tax adviser if in doubt.'))),
  });
}

function showAbout() {
  dialog({
    title: 'About Invoice Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }), el('h2', APP),
      el('p', t('Invoices, quotes and credit notes as PDF, ZUGFeRD, XRechnung, KSeF and Peppol files. Everything runs in your browser; nothing is uploaded.')),
      el('p.muted', t('Built with pdf-lib, fontkit and qrcodegen. Fonts: Inter, Source Serif 4, IBM Plex Sans and DejaVu Sans (open licences). Works offline once loaded.'))),
  });
}

// ─── Start screen & recent files ──────────────────────────────────────────────

let recentCache = [];

async function openRecent(r) {
  const open = state.docs.find(d => d.recentId === r.id || d.id === r.id);
  if (open) { activate(open); return null; }
  if (r.bytes) {
    const doc = await openBytes(r.bytes, r.name, { recentId: r.id });
    if (doc && r.unsaved) { doc.savedSnap = ''; doc.dirty = true; renderChrome(); }
    return doc;
  }
  toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
  return null;
}

/** Numbers of drafts removed from the list can be used again. */
function freeNumbers(entries) {
  for (const r of entries) if (r.bytes?.[0] === 0x7b) try { contacts.releaseDraft(JSON.parse(new TextDecoder().decode(r.bytes)).docId); } catch { /* not one of ours */ }
}

/** The list also holds work that was never saved as a file: ask before that goes. */
const mayClear = async list => { const own = list.filter(r => r.unsaved); return !own.length || askDiscard(own.map(r => r.name)); };

/** The e-invoice formats on the start screen, that of your own country first. */
function formatCards() {
  const own = defaultFormat(contacts.company()?.party?.country || { pl: 'PL', nl: 'BE' }[LANG]);
  const cards = [['fileText', 'E-invoice (ZUGFeRD)', 'PDF with the e-invoice inside, for companies', 'zugferd'], ['code', 'E-invoice (XRechnung)', 'For public authorities in Germany', 'xrechnung'], ['code', 'KSeF invoice (Poland)', 'FA(3) file for the national system', 'ksef'], ['code', 'Peppol invoice (Belgium)', 'For companies in Belgium', 'peppol']];
  return cards.sort((a, b) => (b[3] === own) - (a[3] === own)).map(([ic, title, desc, f]) => [ic, title, desc, () => newDoc('invoice', f)]);
}

async function renderStart() {
  recentCache = await recent.list();
  const start = $('#start');
  if (state.active) return;
  const card = (ic, title, desc, fn, primary) => el(`button.start-card${primary ? '.primary' : ''}`, { onclick: fn }, el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.filter((r, i) => i < 12 || r.unsaved).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('fileText', 32) })),
    el('div.recent-name', r.name), el('div.recent-meta', [new Date(r.date).toLocaleDateString(LANG), r.unsaved ? NOT_SAVED : ''].filter(Boolean).join(' · ')),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); if (r.unsaved && !(await askDiscard([r.name]))) return; await recent.forget(r.id); freeNumbers([r]); renderStart(); } })));
  const due = openLine(), again = dueLine();
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero', el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP), el('p', t('Write invoices and quotes with your logo and send them as PDF or e-invoice. Everything happens on your computer; nothing is uploaded.')))),
    el('div.start-drop', { id: 'startDrop' }, el('div', { html: icon('open', 34) }), el('div.sd-title', t('Drop an invoice here (PDF, XML or JSON)')), el('div.sd-sub', t('or')),
      el('div.row.sd-btns', el('button.btn.primary.lg', { onclick: () => newDoc() }, t('New invoice…')), el('button.btn.lg', { onclick: openDialog }, t('Open a file…'))), el('div.sd-keys', keyLabel('Mod+O'))),
    el('div.start-grid',
      card('invoice', 'Invoice', 'With VAT, your logo and a QR code for payment', () => newDoc('invoice'), true),
      card('quote', 'Quote', 'Becomes an invoice with one click', () => newDoc('quote')),
      card('credit', 'Credit note', 'Correct or cancel an invoice', () => newDoc('credit')),
      card('repeat', 'Repeating invoices', 'Every month or year with a new number and date', openRepeats),
      card('preview', 'Read an e-invoice', 'Show XRechnung, ZUGFeRD, Peppol and KSeF files as a page', openDialog),
      card('list', 'Open and paid invoices', 'See who still has to pay and write reminders', openOverview),
      ...formatCards().map(f => card(...f)),
      card('info', 'About e-invoices', 'What they are and who has to send them', showEinvoiceHelp)),
    el('p.start-privacy', el('span', { html: icon('shield', 14) }), t('Offline · private: your invoices never leave this computer. No account, no upload.'), checkNote()),
    again ? el('button.start-due.repeat', { type: 'button', onclick: openRepeats }, el('span', { html: icon('repeat', 18) }), el('strong', again), el('div.grow'), el('span', t('Show'))) : null,
    due ? el('button.start-due', { type: 'button', onclick: openOverview }, el('span', { html: icon('invoice', 18) }), el('strong', due.text), due.late ? el('span.late', due.late) : null, el('div.grow'), el('span', t('Show'))) : null,
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent documents')), el('div.grow'), el('button.link-btn', { onclick: async () => { const all = await recent.list(); if (!(await mayClear(all))) return; await recent.clear(); freeNumbers(all); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = state.active ? t('Drop an invoice to open it, or a picture to use as your logo.') : t('Drop to open'); });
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
  const mod = isMac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase(), typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show')) return;
  if (mod && !e.altKey) {
    const view = { '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1), 0: () => viewer.zoomTo(1), 1: () => viewer.fit('fit-width'), 2: () => viewer.fit('fit-page') };
    const run = {
      o: openDialog, s: () => (e.shiftKey ? saveAs() : save()), p: () => (e.shiftKey ? togglePreview() : printDoc()), e: () => exportAs(),
      ...(isMac && state.active ? { w: () => closeDoc(state.active) } : {}), ...(state.active ? view : {}),
      // Inside a text field of the panel, undo belongs to the field
      ...(!typing || viewer.isEditing ? { z: () => (e.shiftKey ? redo() : undo()), y: redo } : {}),
      ...(selItem() && !typing ? { d: () => actions.duplicateItem(selItem()) } : {}),
      ...(state.active ? { enter: () => actions.addItem(selItem()) } : {}),
    }[k];
    if (run) { e.preventDefault(); run(); return; }
  }
  if (mod && e.altKey && (k === 'n' || e.code === 'KeyN')) { e.preventDefault(); newDoc(); return; }
  if (e.key === 'F4' && e.ctrlKey && !isMac && state.active) { e.preventDefault(); closeDoc(state.active); return; }
  const fkeys = { F4: toggleSidebar, F6: toggleInspector, F11: toggleFullscreen }[e.key];
  if (fkeys) { e.preventDefault(); fkeys(); return; }
  if (typing) return;
  if (e.key === '?') { showShortcuts(); return; }
  if (!state.active) return;
  if (e.key === 'Escape') { if (viewer.preview) togglePreview(); else select(null); return; }
  const it = selItem();
  const act = it && { Delete: () => actions.deleteItem(it), Backspace: () => actions.deleteItem(it), Enter: () => viewer.startEditing(`item.${it}.name`), ...(e.altKey ? { ArrowUp: () => actions.moveItem(it, -1), ArrowDown: () => actions.moveItem(it, 1) } : {}) }[e.key];
  if (act && e.target.tagName !== 'BUTTON') { e.preventDefault(); act(); return; }
  if (e.key === 'PageDown') { e.preventDefault(); viewer.scrollToIndex(Math.min(viewer.pageCount - 1, viewer.current + 1)); }
  if (e.key === 'PageUp') { e.preventDefault(); viewer.scrollToIndex(Math.max(0, viewer.current - 1)); }
});

addEventListener('beforeunload', e => { if (state.docs.some(d => d.dirty)) { e.preventDefault(); e.returnValue = ''; } });

// ─── Installed app: open files from the system ────────────────────────────────

if ('launchQueue' in window) window.launchQueue.setConsumer(async params => {
  for (const handle of params.files || []) { const f = await handle.getFile(); await openBytes(new Uint8Array(await f.arrayBuffer()), f.name, { handle }); }
});
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !navigator.webdriver) navigator.serviceWorker.register('sw.js').catch(() => {});

// ─── Start ────────────────────────────────────────────────────────────────────

function exportItems() {
  // The plain PDF is in the same menu as "Save as PDF"; a quote has no e-invoice
  if (state.active && !hasEinvoice(state.active.kind)) return [];
  return [
    { label: 'E-invoice (ZUGFeRD, PDF)…', icon: 'invoice', action: () => exportAs('zugferd') },
    { label: 'E-invoice (XRechnung, XML)…', icon: 'code', action: () => exportAs('xrechnung') },
    { label: 'E-invoice (KSeF, XML)…', icon: 'code', action: () => exportAs('ksef') },
    { label: 'E-invoice (Peppol, XML)…', icon: 'code', action: () => exportAs('peppol') },
  ];
}

buildMenubar();
buildToolbar();
$('#mBackdrop').addEventListener('click', closeSheets);
$('#sidebar').addEventListener('click', e => { if (isMobile() && e.target.closest('.tpl-card, .book-use')) setTimeout(closeSheets, 150); });
buildStatus();
activate(null);
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: { pdf: () => { viewer.finishEditing(); return withBusy('Saving…', () => output(state.active, autoFormat(state.active))); } },
  enabled: () => !!state.active, ownPrintKey: true, print: printDoc, savePdf: () => exportAs('pdf'), items: exportItems });

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
registerEntry({
  active: () => state.active,
  noFile: ['new'],
  tasks: {
    open: files => openFiles(files),
    new: () => newDoc('invoice'),
  },
});

// For debugging and tests
window.invoiceStudio = { state, viewer, sidebar, inspector, actions, contacts, openBytes, openFiles, save, exportAs, create, derive, closeDoc, addDoc, InvoiceDoc, sampleData, blankData, ledger, openOverview, remind, remindActive, prepareLayout, buildPdf, output, toCii, toUbl, toFa, check, blockers, findings, undo, redo, menus, taxNote };

// The window itself never scrolls; focus moving into off-screen helpers must not shift the app.
document.addEventListener('scroll', () => { for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; } }, true);
