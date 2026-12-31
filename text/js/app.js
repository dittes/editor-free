// app.js
// Application shell of Text Studio: menus, toolbar, tabs, opening and saving
// files (with their exact encoding and line endings), the start screen,
// keyboard shortcuts, the phone layout and the actions every panel calls.

import { state, emit, on, saveToolOpts, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, confirmDialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { registerEntry } from '../../shared/entry.js';
import { TextDoc, uid, indentLabel } from './doc.js';
import { Viewer } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector } from './inspector.js';
import * as tools from './tools.js';
import * as ops from './ops.js';
import * as recent from './recent.js';
import * as writing from './writing.js';
import { keepDrafts } from '../../shared/drafts.js';
import { yaml as loadYaml } from './lib.js';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const viewer = new Viewer($('#viewer'));
const actions = {};
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), actions });
const inspector = new Inspector($('#inspector'), actions);

const app = {
  viewer, actions,
  get doc() { return state.active; },
  newDoc, saveBytesAs, openFiles, renderChrome, saveAs: () => saveAs(),
  pickFiles: pick,
};
tools.initTools(app);

applyTheme(getTheme());
initTooltips();
document.body.classList.toggle('mac', isMac);
if (prefs('inspector') === false) document.body.classList.add('insp-collapsed');

// ─── Phones and small tablets ─────────────────────────────────────────────────

const mobileQuery = matchMedia('(max-width: 760px)');
const isMobile = () => document.body.classList.contains('mobile');
function applyMobile() {
  const m = mobileQuery.matches;
  document.body.classList.toggle('mobile', m);
  document.body.classList.remove('side-open', 'insp-open');
  if ($('#toolbar').childElementCount) updateToolbar();
  viewer.refreshSettings();
}
mobileQuery.addEventListener('change', () => { applyMobile(); emit('layout'); });
applyMobile();
function closeSheets() {
  if (!document.body.classList.contains('side-open') && !document.body.classList.contains('insp-open')) return;
  document.body.classList.remove('side-open', 'insp-open');
  updateToolbar();
}
on('close-sheets', closeSheets);

// ─── Documents & tabs ─────────────────────────────────────────────────────────

function activate(doc) {
  if (state.active === doc && doc) return renderChrome();
  state.active = doc;
  closeSheets();
  viewer.setDoc(doc);
  sidebar.setDoc(doc);
  inspector.setDoc(doc);
  document.body.classList.toggle('has-doc', !!doc);
  if (!doc) renderStart();
  renderChrome();
}

function tabIcon(doc) {
  if (doc.viewMode === 'diff') return 'compare';
  if (doc.language === 'markdown') return 'markdown';
  if (doc.language === 'plain') return 'textFile';
  return 'codeFile';
}

function renderChrome() {
  renderTabs();
  const doc = state.active;
  const title = doc ? (doc.viewMode === 'diff' && doc.untitled ? t('Comparison') : doc.name) : 'Text Studio';
  $('#docTitle').textContent = doc ? `${title}${doc.dirty ? ' •' : ''}` : 'Text Studio';
  document.title = doc ? `${doc.dirty ? '• ' : ''}${title} – Text Studio` : (window.__seoTitle ??= document.title);
  renderStatus();
  updateToolbar();
}

function renderTabs() {
  const strip = $('#tabstrip');
  strip.replaceChildren(...state.docs.map(doc => {
    const name = doc.viewMode === 'diff' && doc.untitled ? t('Comparison') : doc.name;
    const tab = el(`div.tab${doc === state.active ? '.on' : ''}`, { role: 'tab', title: name, 'aria-selected': String(doc === state.active) },
      el('span.tab-icon', { html: icon(tabIcon(doc), 14) }),
      el('span.tab-name', name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    tab.addEventListener('contextmenu', e => { e.preventDefault(); tabMenu(doc, e.clientX, e.clientY); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New file', 'data-key': 'Mod+Alt+N', html: icon('plus', 16), onclick: () => newDoc() }));
}

function tabMenu(doc, x, y) {
  showMenu([
    { label: 'Close', action: () => closeDoc(doc) },
    { label: 'Close other tabs', disabled: state.docs.length < 2, action: async () => { for (const d of state.docs.filter(d2 => d2 !== doc)) if (!(await closeDoc(d))) return; } },
    '-',
    { label: 'Rename…', icon: 'editText', action: () => renameDoc(doc) },
    { label: 'Duplicate as new tab', icon: 'duplicate', action: () => newDoc({ name: `${tools.stem(doc.name)} 2${doc.name.includes('.') ? doc.name.slice(doc.name.lastIndexOf('.')) : ''}`, text: doc.text, language: doc.language }) },
    { label: 'Compare with…', icon: 'compare', submenu: state.docs.filter(d => d !== doc).map(d => ({ label: d.name, raw: true, action: () => compareDocs(doc, d) })), disabled: state.docs.length < 2 },
  ], x, y);
}

let changeTimer = 0;
function addDoc(doc) {
  state.docs.push(doc);
  doc.addEventListener('change', () => {
    if (doc !== state.active) return;
    clearTimeout(changeTimer);
    changeTimer = setTimeout(() => { renderChrome(); scheduleRecentThumb(doc); }, 60);
    renderStatusPos();
  });
  doc.addEventListener('view', () => { if (doc === state.active) renderChrome(); });
  doc.addEventListener('saved', () => renderChrome());
  drafts.track(doc);
  activate(doc);
  emit('docs');
}

// An empty new document is nothing to keep. A file that was emptied is a change like any other.
const nothing = doc => doc.untitled && !doc.text && !doc.diffRightText;

// Unsaved work survives a crash
const DRAFT_KEYS = ['text', 'diffRightText', 'eol', 'encoding', 'indent', 'language', 'wordWrap', 'viewMode', 'untitled', 'diffOptions'];
const drafts = keepDrafts({
  docs: () => state.docs,
  toDraft: doc => {
    if (nothing(doc)) return null;
    const data = Object.fromEntries(DRAFT_KEYS.map(k => [k, doc[k]]));
    if (doc.text.length < 1e7) return { data };
    return { data: { ...data, text: '' }, blobs: { text: new Blob([doc.text]) } };      // too large for a plain record
  },
  open: async ({ data, blobs, name, handle, recentId }) => {
    if (blobs.text) data.text = await blobs.text.text();
    const doc = new TextDoc({ ...data, name });
    Object.assign(doc, { diffRightText: data.diffRightText, diffOptions: data.diffOptions, untitled: data.untitled, fileHandle: handle, recentId, savedVersion: -1 });
    addDoc(doc);
    return doc;
  },
  changed: () => renderStartIfVisible(),
});

async function closeDoc(doc, { force = false } = {}) {
  if (doc.dirty && !force && !nothing(doc)) {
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
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  drafts.drop(doc);
  doc.destroy();
  emit('docs');
  return true;
}

function newDoc({ name, text = '', language = 'plain', viewMode = 'editor', hint = null, wordWrap } = {}) {
  const doc = new TextDoc({ name: name || tools.withExt(t('Untitled'), ops.extFor(language)), text, language, viewMode, wordWrap });
  doc.untitled = true;
  doc.hint = hint;
  doc.diffOptions = { ignoreWhitespace: state.opts.diff.ignoreWhitespace, hideUnchanged: state.opts.diff.hideUnchanged, inline: state.opts.diff.layout === 'inline' };
  addDoc(doc);
  return doc;
}

async function renameDoc(doc) {
  const input = el('input.input', { type: 'text', value: doc.name, spellcheck: false });
  const res = await dialog({ title: 'Rename', width: 380, body: el('div.stack', el('label.field', el('span.field-label', t('File name')), input)), onOpen: () => { const k = doc.name.lastIndexOf('.'); input.setSelectionRange(0, k > 0 ? k : doc.name.length); } });
  if (!res || !input.value.trim()) return;
  const name = input.value.trim();
  const lang = ops.languageForName(name);
  doc.setView({ name, language: lang === 'plain' && !/\.(txt|text|log)$/i.test(name) ? doc.language : lang });
  doc.fileHandle = null;
  viewer.applyMode();
  inspector.render();
  renderChrome();
}

// ─── Opening files ────────────────────────────────────────────────────────────

const TEXT_EXT = /\.(txt|text|log|md|markdown|json|jsonc|geojson|html?|xhtml|css|scss|less|sass|m?js|cjs|jsx|tsx?|mts|cts|py|pyw|sql|xml|svg|xsd|xsl|plist|ya?ml|toml|ini|cfg|conf|env|properties|csv|tsv|sh|bash|zsh|command|c|h|cpp|cc|hpp|cs|java|go|rs|php|rb|kt|kts|swift|lua|r|diff|patch|vue|svelte|gitignore|editorconfig|dockerfile|tex|bib|srt|vtt|rst|adoc|org|nfo)$/i;
const MAX_TEXT = 60 * 1024 * 1024;

async function openBytes(bytes, name, { handle = null, recentId = null } = {}) {
  if (ops.looksBinary(bytes)) {
    const ok = await confirmDialog('Open as text?', t('"{name}" looks like a binary file, not text. Opening it as text may show strange characters, and saving it may damage it.', { name }), { ok: 'Open anyway' });
    if (!ok) return null;
  }
  const p = progress('Opening…');
  try {
    const dec = ops.decodeBytes(bytes);
    const doc = new TextDoc({ name, text: dec.text, eol: dec.eol, encoding: dec.encoding, mixedEol: dec.mixedEol });
    doc.fileHandle = handle;
    doc.recentId = recentId || uid('r');
    doc.sourceBytes = bytes.length <= 25 * 1024 * 1024 ? bytes : null;
    doc.diffOptions = { ignoreWhitespace: state.opts.diff.ignoreWhitespace, hideUnchanged: state.opts.diff.hideUnchanged, inline: state.opts.diff.layout === 'inline' };
    if (doc.language === 'csv' || doc.language === 'plain') doc.wordWrap = doc.language === 'plain';
    p.done();
    // An untouched empty tab is replaced by the opened file
    const blank = state.active && state.active.untitled && !state.active.dirty && !state.active.text && state.active.viewMode === 'editor' ? state.active : null;
    addDoc(doc);
    if (blank) closeDoc(blank, { force: true });
    if (dec.mixedEol) toast(t('This file has mixed line endings. They will be saved as {eol}.', { eol: ops.eolLabel(dec.eol) }), { kind: 'warn', timeout: 6000 });
    if (doc.lines.length > 20000 && doc.wordWrap) doc.wordWrap = false;
    recent.remember({ id: doc.recentId, name, size: bytes.length, handle, bytes: handle ? null : bytes }).then(id => {
      doc.recentId = id;
      renderStartIfVisible();
      scheduleRecentThumb(doc, 300);
    });
    return doc;
  } finally { p.done(); }
}

async function openFiles(files, handles = []) {
  let last = null;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (f.size > MAX_TEXT) { toast(t('"{name}" is too large to edit here ({size}).', { name: f.name, size: formatBytes(f.size) }), { kind: 'error', timeout: 6000 }); continue; }
    const existing = state.docs.find(d => d.fileHandle && handles[i] && d.name === f.name && d.size === f.size);
    if (existing) { activate(existing); last = existing; continue; }
    const bytes = new Uint8Array(await f.arrayBuffer());
    last = await openBytes(bytes, f.name, { handle: handles[i] || null });
  }
  return last;
}

const TEXT_TYPES = [{ description: t('Text and code'), accept: { 'text/plain': ['.txt', '.md', '.json', '.html', '.css', '.js', '.ts', '.py', '.sql', '.xml', '.yaml', '.yml', '.csv', '.sh', '.log', '.ini', '.toml', '.diff', '.c', '.cpp', '.java', '.go', '.rs', '.php', '.rb'] } }];

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles);
    } catch (err) { if (err.name === 'AbortError') return null; }
  }
  const files = await pick({ accept: '', multiple: true });
  return files.length ? openFiles(files) : null;
}
void TEXT_TYPES;

async function readTextFile() {
  const files = await pick({ accept: '', multiple: false });
  if (!files.length) return null;
  const bytes = new Uint8Array(await files[0].arrayBuffer());
  return { name: files[0].name, ...ops.decodeBytes(bytes) };
}

// ─── Saving ───────────────────────────────────────────────────────────────────

async function encodeForSave(doc) {
  const bad = ops.unencodable(doc.text, doc.encoding);
  if (bad.count) {
    const ok = await confirmDialog('Some characters will be lost', t('{n} characters cannot be stored in {enc} and will be saved as “?”. Save as UTF-8 instead to keep them.', { n: bad.count, enc: t(ops.encodingLabel(doc.encoding)) }), { ok: 'Save anyway', extra: { label: 'Use UTF-8', value: 'utf8' } });
    if (!ok) return null;
    if (ok === 'utf8') doc.change('Change encoding', d => { d.encoding = 'utf-8'; });
  }
  return ops.encodeText(doc.text, doc.encoding, doc.eol);
}

async function save() {
  const doc = state.active;
  if (!doc) return false;
  if (doc.untitled || !doc.fileHandle) return saveAs();
  const bytes = await encodeForSave(doc);
  if (!bytes) return false;
  if (doc.fileHandle?.createWritable) {
    try {
      const w = await doc.fileHandle.createWritable();
      await w.write(bytes); await w.close();
      doc.markSaved();
      doc.mixedEol = false;
      toast(t('Saved'), { kind: 'success', timeout: 1600 });
      return true;
    } catch (err) { if (err.name === 'AbortError') return false; console.warn(err); }
  }
  return saveAs();
}

async function saveAs() {
  const doc = state.active;
  if (!doc) return false;
  const bytes = await encodeForSave(doc);
  if (!bytes) return false;
  let name = doc.name;
  if (!name.includes('.') && doc.language !== 'dockerfile') name = tools.withExt(name, ops.extFor(doc.language));
  const handle = await saveBytesAs(bytes, name, 'text/plain');
  if (handle === false) return false;
  if (handle) { doc.fileHandle = handle; doc.name = handle.name; }
  doc.mixedEol = false;
  doc.markSaved();
  return true;
}

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveBytesAs(bytes, name, mime = 'text/plain') {
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : 'txt';
  if (window.showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: ext.toUpperCase(), accept: { [mime]: [`.${ext}`] } }] });
      const w = await handle.createWritable();
      await w.write(bytes); await w.close();
      toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' });
      return handle;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    }
  }
  download(new Blob([bytes], { type: mime }), name);
  toast(t('Saved as {name}', { name }), { kind: 'success' });
  return null;
}

// ─── Actions used by panels and dialogs ───────────────────────────────────────

const ed = () => viewer.activeEditor();

Object.assign(actions, {
  activeEditor: () => viewer.activeEditor(),
  activateDoc: doc => activate(doc),
  goToLine: (line, col = 0) => { viewer.goToLine(line, col); closeSheets(); },
  revealMatch(doc, from, to) {
    if (doc !== state.active) activate(doc);
    if (doc.viewMode === 'diff') viewer.diff.left.focus();
    requestAnimationFrame(() => viewer.selectRange(from, to));
  },

  /** Apply fn(string) → string to the selection, or to the whole text. */
  transformText(label, fn) {
    const doc = state.active, e = ed();
    if (!doc || !e.doc) return;
    const { start, end } = e.getSelection();
    const whole = end <= start;
    const from = whole ? 0 : start, to = whole ? e.text.length : end;
    const before = e.text.slice(from, to);
    const after = fn(before);
    if (after === before) { toastStatus(t('Nothing to change')); return; }
    const field = e.field;
    doc.change(label, d => { d[field] = d[field].slice(0, from) + after + d[field].slice(to); }, { selection: whole ? { start: Math.min(start, from + after.length), end: Math.min(start, from + after.length) } : { start: from, end: from + after.length } });
    toastStatus(t(label));
    closeSheets();
  },

  /** Markdown marks: bold, italic, …, h1–h3, list, numbered, tasks, quote, link, table, rule. */
  markdown(kind) {
    const doc = state.active, e = ed();
    if (!doc || !e.doc) return;
    const { start, end } = e.getSelection(), text = e.text;
    const [label, make] = {
      bold: ['Bold'], italic: ['Italic'], strike: ['Strikethrough'], code: ['Code'],
      h1: ['Heading 1'], h2: ['Heading 2'], h3: ['Heading 3'], list: ['Bulleted list'], numbered: ['Numbered list'], tasks: ['Task list'], quote: ['Quote'],
      link: ['Link', () => writing.mdLink(text, start, end)],
      rule: ['Divider', () => writing.mdBlock('---', text, end)],
      table: ['Table', () => writing.mdBlock(`| ${t('Column')} 1 | ${t('Column')} 2 |\n| --- | --- |\n|  |  |\n|  |  |`, text, end)],
    }[kind];
    const r = make ? make() : (['bold', 'italic', 'strike', 'code'].includes(kind) ? writing.mdWrap : writing.mdLines)(kind, text, start, end);
    const field = e.field;
    doc.change(label, d => { d[field] = text.slice(0, r.from) + r.insert + text.slice(r.to); }, { selection: { start: r.start, end: r.end } });
    closeSheets();
    e.focus();
  },

  /** CSV and JSON as another kind of table, in a new tab; the original stays as it is. */
  table(kind) {
    const doc = state.active;
    if (!doc) return;
    try {
      const sep = doc.csvDelim, stem = tools.stem(doc.name);
      const [out, language, ext] = {
        json: () => [writing.csvToJson(doc.text, sep), 'json', '.json'],
        markdown: () => [writing.csvToMarkdown(doc.text, sep), 'markdown', '.md'],
        csv: () => [writing.jsonToCsv(doc.text, LANG === 'en' ? ',' : ';'), 'csv', '.csv'],
      }[kind]();
      if (!out) { toast(t('There is no table in this file. It needs a list of entries.'), { kind: 'warn', timeout: 5000 }); return; }
      const made = newDoc({ name: stem + ext, text: '', language, wordWrap: false });
      made.change('Convert', d => { d.text = out; }, { selection: { start: 0, end: 0 } });
      toast(t('Opened in a new tab.'), { timeout: 2500 });
    } catch (err) { toast(t('This is not valid JSON.'), { kind: 'error', timeout: 6000 }); console.warn(err.message); }
  },
  separator(sep) {
    const doc = state.active;
    if (!doc) return;
    if (doc.csvDelim === sep) { toastStatus(t('Nothing to change')); return; }
    const rows = writing.parseCsv(doc.text, doc.csvDelim);
    doc.change('Change separator', d => { d.text = writing.writeCsv(rows, sep); }, { selection: { start: 0, end: 0 } });
    // the ending of .tsv and .psv files says which separator they use
    if (doc.csvDelim !== sep) doc.setView({ name: tools.withExt(doc.name, sep === '\t' ? 'tsv' : 'csv'), fileHandle: null });
    inspector.render();
    toastStatus(t('Change separator'));
    closeSheets();
  },

  /** Apply fn(lines) → lines to the selected lines, or to all lines. */
  transformLines(label, fn) {
    const doc = state.active, e = ed();
    if (!doc || !e.doc) return;
    const { start, end } = e.getSelection();
    const whole = end <= start;
    const r = whole ? { from: 0, to: e.text.length, lines: e.text.split('\n') } : e.selectedLineRange();
    let lines = r.lines;
    const trailing = whole && lines.length > 1 && lines[lines.length - 1] === '';
    if (trailing) lines = lines.slice(0, -1);
    const out = fn(lines);
    const joined = out.join('\n') + (trailing ? '\n' : '');
    if (joined === e.text.slice(r.from, r.to)) { toastStatus(t('Nothing to change')); return; }
    const field = e.field;
    doc.change(label, d => { d[field] = d[field].slice(0, r.from) + joined + d[field].slice(r.to); }, { selection: whole ? { start: 0, end: 0 } : { start: r.from, end: r.from + joined.length } });
    const diff = lines.length - out.length;
    toastStatus(diff > 0 ? t('{what}: {n} lines removed', { what: t(label), n: diff.toLocaleString() }) : t(label));
    closeSheets();
  },

  async validate() {
    const doc = state.active;
    if (!doc) return undefined;
    const Y = doc.language === 'yaml' ? await loadYaml() : null;
    return ops.validate(doc.language, ed().text, Y);
  },

  /** Pretty-print, minify or sort keys in the document's own language. */
  async format(kind) {
    const doc = state.active;
    if (!doc) return;
    const lang = doc.language;
    const e = ed();
    const field = e.field;
    const indent = doc.indent || state.opts.format.indent;
    let out;
    try {
      if (lang === 'json') out = ops.formatJson(e.text, { indent, minify: kind === 'minify', sortKeys: kind === 'sortKeys' }) + (kind === 'minify' ? '' : '\n');
      else if (lang === 'xml' || lang === 'svg') out = ops.formatXml(e.text, { indent, minify: kind === 'minify' });
      else if (lang === 'css') out = ops.formatCss(e.text, { indent, minify: kind === 'minify' });
      else if (lang === 'yaml') { const Y = await loadYaml(); const err = ops.validateYaml(Y, e.text); if (err) throw err; out = Y.dump(Y.load(e.text), { lineWidth: -1, noRefs: true, indent: indent === 'spaces:4' ? 4 : 2 }); }
      else { tools.formatTool(); return; }
    } catch (err) {
      if (err instanceof ops.FormatError) {
        const { errorText } = await import('./inspector.js');
        toast(`${t('Line {line}, column {col}', { line: err.line, col: err.column })}: ${errorText(err)}`, { kind: 'error', timeout: 7000, action: { label: t('Go to the error'), run: () => actions.goToLine(err.line - 1, err.column - 1) } });
      } else toast(err.message, { kind: 'error' });
      return;
    }
    if (out === e.text) { toastStatus(t('Already formatted')); return; }
    const label = kind === 'minify' ? 'Minify' : kind === 'sortKeys' ? 'Sort keys' : 'Format document';
    doc.change(label, d => { d[field] = out; }, { selection: { start: 0, end: 0 } });
    toastStatus(t(label));
  },

  async convert(kind) {
    const doc = state.active;
    if (!doc) return;
    const Y = await loadYaml();
    const e = ed();
    let out, lang;
    try {
      if (kind === 'json2yaml') { out = ops.jsonToYaml(Y, e.text); lang = 'yaml'; }
      else { out = ops.yamlToJson(Y, e.text, doc.indent); lang = 'json'; }
    } catch (err) {
      if (err instanceof ops.FormatError) {
        const { errorText } = await import('./inspector.js');
        toast(`${t('Line {line}, column {col}', { line: err.line, col: err.column })}: ${errorText(err)}`, { kind: 'error', timeout: 7000 });
      } else toast(err.message, { kind: 'error' });
      return;
    }
    const field = e.field;
    doc.change(kind === 'json2yaml' ? 'JSON → YAML' : 'YAML → JSON', d => { d[field] = out; if (field === 'text') { d.language = lang; d.name = tools.withExt(d.name, ops.extFor(lang)); } }, { selection: { start: 0, end: 0 } });
    inspector.render();
    renderChrome();
  },

  setEncoding(enc) {
    const doc = state.active;
    if (!doc || doc.encoding === enc) return;
    doc.change('Change encoding', d => { d.encoding = enc; });
    const bad = ops.unencodable(doc.text, enc);
    if (bad.count) toast(t('{n} characters cannot be stored in this encoding and would be saved as “?”.', { n: bad.count }), { kind: 'warn', timeout: 6000 });
    else toastStatus(t('Will be saved as {enc} · {eol}.', { enc: t(ops.encodingLabel(enc)), eol: ops.eolLabel(doc.eol) }));
  },

  setEol(eol) {
    const doc = state.active;
    if (!doc || (doc.eol === eol && !doc.mixedEol)) return;
    doc.change(eol === '\r\n' ? 'Line endings: CRLF' : 'Line endings: LF', d => { d.eol = eol; d.mixedEol = false; });
    toastStatus(t('Will be saved as {enc} · {eol}.', { enc: t(ops.encodingLabel(doc.encoding)), eol: ops.eolLabel(eol) }));
  },

  setLanguage(lang) {
    const doc = state.active;
    if (!doc || doc.language === lang) return;
    doc.change('Change language', d => { d.language = lang; if (d.untitled) d.name = tools.withExt(d.name, ops.extFor(lang)); });
    viewer.applyMode();
    inspector.render();
    renderChrome();
  },

  setIndent(indent) {
    const doc = state.active;
    if (!doc || doc.indent === indent) return;
    doc.change('Change indentation', d => { d.indent = indent; });
  },

  reopenAs(encoding) {
    const doc = state.active;
    if (!doc?.sourceBytes) return;
    const b = doc.sourceBytes;
    let text;
    if (encoding === 'utf-8') text = new TextDecoder('utf-8').decode(b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? b.subarray(3) : b);
    else if (encoding === 'utf-16le') text = new TextDecoder('utf-16le').decode(b[0] === 0xff && b[1] === 0xfe ? b.subarray(2) : b);
    else { const one = ops.encodeText('', 'utf-8'); void one; text = Array.from(b, c => (c >= 0x80 && c <= 0x9f ? new TextDecoder('windows-1252').decode(Uint8Array.of(c)) : String.fromCharCode(c))).join(''); }
    doc.change('Reopen with encoding', d => { d.text = text.replace(/\r\n?/g, '\n'); d.encoding = encoding; }, { selection: { start: 0, end: 0 } });
    toast(t('Read again as {enc}.', { enc: t(ops.encodingLabel(encoding)) }), { kind: 'success' });
  },

  setMode(mode) {
    let doc = state.active;
    if (!doc) {
      if (mode === 'diff') return newComparison();
      if (mode === 'markdownSplit') doc = newDoc({ language: 'markdown', viewMode: 'markdownSplit', wordWrap: true });
      return;
    }
    if (doc.viewMode === mode) mode = 'editor';
    if (mode === 'markdownSplit' && doc.language !== 'markdown' && !doc.text.trim()) doc.change('Change language', d => { d.language = 'markdown'; if (d.untitled) d.name = tools.withExt(d.name, 'md'); });
    else if (mode === 'markdownSplit' && doc.language !== 'markdown') toastStatus(t('Showing the preview of the text as Markdown.'));
    doc.setView({ viewMode: mode });
    renderChrome();
  },

  toggleWrap() {
    const doc = state.active;
    if (!doc) return;
    if (!doc.wordWrap && doc.lines.length > 20000) { toast(t('Word wrap is off for files with more than 20,000 lines, to keep editing fast.'), { kind: 'warn' }); return; }
    doc.setView({ wordWrap: !doc.wordWrap });
    state.opts.editor.wordWrap = doc.wordWrap; saveToolOpts();
    viewer.refreshSettings();
    updateToolbar();
    toastStatus(doc.wordWrap ? t('Word wrap on') : t('Word wrap off'));
  },

  fontSize(step) {
    const o = state.opts.editor;
    o.fontSize = step === 0 ? 13 : Math.max(9, Math.min(28, o.fontSize + step));
    saveToolOpts();
    viewer.refreshSettings();
    renderStatus();
  },

  run: name => runTool(name),
});

function newComparison(left = '', right = '', { name, language } = {}) {
  const doc = newDoc({ name: name || tools.withExt(t('Comparison'), 'txt'), text: left, language: language || 'plain', viewMode: 'diff', wordWrap: false });
  doc.diffRightText = right;
  doc.mtab = null;
  viewer.applyMode();
  if (!left && !right) requestAnimationFrame(() => viewer.diff.left.focus());
  return doc;
}

function compareDocs(a, b) {
  const doc = newComparison(a.text, b.text, { name: `${a.name} ↔ ${b.name}`, language: a.language });
  doc.untitled = true;
  renderChrome();
}

async function compareWithFile() {
  const f = await readTextFile();
  if (!f) return;
  let doc = state.active;
  if (!doc) { newComparison('', f.text, { language: ops.languageForName(f.name) }); return; }
  doc.change('Compare with file', d => { d.diffRightText = f.text; });
  doc.setView({ viewMode: 'diff' });
  renderChrome();
  toast(t('Comparing with {name}', { name: f.name }));
}

on('diff-open', async side => {
  const f = await readTextFile();
  if (!f) return;
  const doc = state.active;
  if (!doc) return;
  const field = side === 'left' ? 'text' : 'diffRightText';
  doc.change('Open file', d => { d[field] = f.text; if (field === 'text' && d.untitled && d.language === 'plain') d.language = ops.languageForName(f.name); });
});

on('cmd:undo', () => undo());
on('cmd:redo', () => redo());
on('status', msg => toastStatus(msg));
on('hint-open', async () => {
  const doc = state.active;
  const files = await pick({ accept: '', multiple: false });
  if (!files.length || !doc) return;
  const bytes = new Uint8Array(await files[0].arrayBuffer());
  const dec = ops.decodeBytes(bytes);
  doc.change('Open file', d => { d.text = dec.text; d.eol = dec.eol; d.encoding = dec.encoding; d.name = files[0].name; d.language = ops.languageForName(files[0].name); }, { selection: { start: 0, end: 0 } });
  doc.untitled = false;
  viewer.applyMode(); inspector.render(); renderChrome();
  runPendingTask(doc);
});
on('hint-paste', async () => {
  const doc = state.active;
  try {
    const text = await navigator.clipboard.readText();
    if (!doc) return;
    doc.change('Paste', d => { d.text = text.replace(/\r\n?/g, '\n'); }, { selection: { start: 0, end: 0 } });
    emit('pasted-into-empty', doc);
  } catch { toast(t('The browser did not allow reading the clipboard. Press {key} to paste instead.', { key: keyLabel('Mod+V') }), { kind: 'warn', timeout: 5000 }); viewer.editor.focus(); }
});

// Pasting into an empty untitled tab: guess the language, then run the task
// that tab was opened for (format, sort…).
on('pasted-into-empty', doc => {
  if (!doc.untitled) return;
  if (doc.language === 'plain' || doc.pendingTask === 'format') {
    const lang = ops.sniffLanguage(doc.text);
    if (lang !== doc.language && lang !== 'plain') {
      doc.language = lang;
      doc.name = tools.withExt(doc.name, ops.extFor(lang));
      viewer.applyMode(); inspector.render(); renderChrome();
      toastStatus(t('Detected {lang}', { lang: t(ops.LANG[lang].label) }));
    }
  }
  runPendingTask(doc);
});

function runPendingTask(doc) {
  const task = doc.pendingTask;
  if (!task) return;
  doc.pendingTask = null;
  doc.hint = null;
  viewer.updateHint();
  setTimeout(() => runTool(task), 50);
}

// ─── Clipboard (menus; the keyboard uses the browser's own) ───────────────────

async function clip(kind) {
  const e = ed();
  if (!e?.doc) return;
  e.focus();
  const { start, end } = e.getSelection();
  if (kind === 'paste') {
    try {
      const text = (await navigator.clipboard.readText()).replace(/\r\n?/g, '\n');
      e.replace(start, end, text, { label: 'Paste' });
    } catch { toast(t('The browser did not allow reading the clipboard. Press {key} to paste instead.', { key: keyLabel('Mod+V') }), { kind: 'warn', timeout: 5000 }); }
    return;
  }
  if (end <= start) return;
  const text = e.text.slice(start, end);
  try { await navigator.clipboard.writeText(text); } catch { document.execCommand(kind); return; }
  if (kind === 'cut') e.replace(start, end, '', { label: 'Cut' });
}

// ─── Tools ────────────────────────────────────────────────────────────────────

async function runTool(name) {
  const map = {
    newFile: () => tools.newFileTool(), format: () => tools.formatTool(), regex: tools.regexTool, sort: tools.sortTool,
    encoding: () => tools.encodingTool(), encode: () => tools.encodeTool(), export: tools.exportTool, goto: tools.gotoLineTool,
  };
  if (!state.active && !['newFile', 'encode'].includes(name)) return;
  try { await map[name]?.(); } catch (err) {
    console.error(err);
    toast(t('Something went wrong: {msg}', { msg: err.message || String(err) }), { kind: 'error', timeout: 8000 });
  }
}

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() {
  const doc = state.active; if (!doc) return;
  const label = doc.undo();
  if (label) toastStatus(t('Undo: {what}', { what: t(label) }));
  afterHistory(doc);
}

function redo() {
  const doc = state.active; if (!doc) return;
  const label = doc.redo();
  if (label) toastStatus(t('Redo: {what}', { what: t(label) }));
  afterHistory(doc);
}

function afterHistory(doc) {
  const e = ed();
  if (e?.doc === doc) { const s = doc[e.selKey]; e.setSelection(s.start, s.end); e.updateCaretDecor(); }
  inspector.render();
  renderChrome();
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
const noSel = () => { const e = ed(); if (!e?.doc) return true; const s = e.getSelection(); return s.end <= s.start; };
const langIs = (...l) => () => !state.active || !l.includes(state.active.language);

function caseMenu() {
  const T = (label, fn) => ({ label, raw: /case|Case|UPPER|lower/.test(label) && !/^(Title|Sentence)/.test(label), action: () => actions.transformText(label, fn) });
  return [
    T('UPPERCASE', ops.CASES.upper), T('lowercase', ops.CASES.lower), T('Title Case', ops.CASES.title), T('Sentence case', ops.CASES.sentence), T('Invert case', ops.CASES.invert),
    '-', T('camelCase', ops.CASES.camel), T('PascalCase', ops.CASES.pascal), T('snake_case', ops.CASES.snake), T('kebab-case', ops.CASES.kebab), T('CONSTANT_CASE', ops.CASES.constant),
  ].map(x => (x === '-' ? x : { ...x, raw: ['UPPERCASE', 'lowercase', 'camelCase', 'PascalCase', 'snake_case', 'kebab-case', 'CONSTANT_CASE'].includes(x.label) }));
}

function sortMenu() {
  const L = (label, order) => ({ label, action: () => actions.transformLines(label, l => ops.sortLines(l, { order })) });
  return [L('Sort A–Z', 'az'), L('Sort Z–A', 'za'), L('Sort naturally', 'natural'), L('Sort numerically', 'num'), L('Sort numerically, descending', 'numdesc'), L('Sort by length', 'length'), '-',
    { label: 'Reverse lines', action: () => actions.transformLines('Reverse lines', ops.LINE_OPS.reverse) },
    { label: 'Shuffle lines', action: () => actions.transformLines('Shuffle lines', l => ops.sortLines(l, { order: 'shuffle' })) }];
}

function menus() {
  const doc = state.active;
  const mode = doc?.viewMode || 'editor';
  return [
    ['File', [
      { label: 'New text file', icon: 'filePlus', key: 'Mod+Alt+N', action: () => newDoc() },
      { label: 'New code file…', icon: 'codeFile', action: () => runTool('newFile') },
      { label: 'New Markdown document', icon: 'markdown', action: () => newDoc({ language: 'markdown', viewMode: 'markdownSplit', wordWrap: true }) },
      { label: 'New comparison', icon: 'compare', action: () => newComparison() },
      '-',
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      { label: 'Compare with file…', icon: 'compare', action: compareWithFile },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as…', key: 'Mod+Shift+S', action: saveAs, disabled: noDoc },
      { label: 'Export…', icon: 'download', key: 'Mod+E', action: () => runTool('export'), disabled: noDoc },
      ...pdfPrintItems(),
      '-',
      { label: 'Rename…', icon: 'editText', action: () => renameDoc(state.active), disabled: noDoc },
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: doc?.undoLabel ? `${t('Undo')} ${t(doc.undoLabel)}` : 'Undo', raw: !!doc?.undoLabel, icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo },
      { label: doc?.redoLabel ? `${t('Redo')} ${t(doc.redoLabel)}` : 'Redo', raw: !!doc?.redoLabel, icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      { label: 'Cut', icon: 'scissors', key: 'Mod+X', action: () => clip('cut'), disabled: noSel },
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => clip('copy'), disabled: noSel },
      { label: 'Paste', icon: 'paste', key: 'Mod+V', action: () => clip('paste'), disabled: noDoc },
      { label: 'Select all', key: 'Mod+A', action: () => { const e = ed(); e.focus(); e.setSelection(0, e.text.length, false); e.updateCaretDecor(); }, disabled: noDoc },
      '-',
      { label: 'Find', icon: 'search', key: 'Mod+F', action: () => viewer.findBar.open(false), disabled: noDoc },
      { label: 'Replace', key: isMac ? 'Mod+Alt+F' : 'Mod+H', action: () => viewer.findBar.open(true), disabled: noDoc },
      { label: 'Regex find & replace…', icon: 'regex', key: 'Mod+Shift+H', action: () => runTool('regex'), disabled: noDoc },
      { label: 'Find in all open files', key: 'Mod+Shift+F', action: () => emit('find-all', state.search), disabled: noDoc },
      { label: 'Go to line…', icon: 'gotoLine', key: isMac ? 'Mod+L' : 'Mod+G', action: () => runTool('goto'), disabled: noDoc },
      '-',
      { label: 'Toggle comment', icon: 'comment', key: 'Mod+/', action: () => ed().toggleComment(), disabled: noDoc },
      { label: 'Indent', key: 'Tab', action: () => ed().indentLines(1), disabled: noDoc },
      { label: 'Outdent', key: 'Shift+Tab', action: () => ed().indentLines(-1), disabled: noDoc },
      { label: 'Move line up', key: 'Alt+↑', action: () => ed().moveLines(-1), disabled: noDoc },
      { label: 'Move line down', key: 'Alt+↓', action: () => ed().moveLines(1), disabled: noDoc },
      { label: 'Duplicate line', key: 'Shift+Alt+↓', action: () => ed().duplicateLines(1), disabled: noDoc },
      { label: 'Delete line', key: 'Mod+Shift+K', action: () => ed().deleteLines(), disabled: noDoc },
    ]],
    ['View', [
      { label: 'Editor', icon: 'textFile', checked: () => mode === 'editor', action: () => doc?.setView({ viewMode: 'editor' }), disabled: noDoc },
      { label: 'Markdown preview', icon: 'eye', key: 'Mod+Shift+V', checked: () => mode === 'markdownSplit', action: () => actions.setMode('markdownSplit') },
      { label: 'Compare (diff)', icon: 'compare', key: 'Mod+Shift+D', checked: () => mode === 'diff', action: () => actions.setMode('diff') },
      '-',
      { label: 'Word wrap', icon: 'wrap', key: 'Alt+Z', checked: () => !!doc?.wordWrap, action: actions.toggleWrap, disabled: noDoc },
      { label: 'Bigger text', icon: 'zoomIn', key: 'Mod+=', action: () => actions.fontSize(1) },
      { label: 'Smaller text', icon: 'zoomOut', key: 'Mod+-', action: () => actions.fontSize(-1) },
      { label: 'Reset text size', key: 'Mod+0', action: () => actions.fontSize(0) },
      '-',
      { label: 'Sidebar', icon: 'panelLeft', key: 'F4', action: toggleSidebar, checked: () => !document.body.classList.contains('side-collapsed') },
      { label: 'Tools panel', icon: 'panelRight', key: 'F6', action: toggleInspector, checked: () => !document.body.classList.contains('insp-collapsed') },
      '-',
      { label: 'Theme', icon: 'palette', submenu: [
        { label: 'Light', checked: () => getTheme() === 'light', action: () => applyTheme('light') },
        { label: 'Dark', checked: () => getTheme() === 'dark', action: () => applyTheme('dark') },
        { label: 'Same as system', checked: () => getTheme() === 'system', action: () => applyTheme('system') },
      ] },
      { label: 'Full screen', icon: 'fullscreen', key: 'F11', action: toggleFullscreen },
    ]],
    ['Text', [
      { label: 'Change case', icon: 'caseIcon', submenu: caseMenu(), disabled: noDoc },
      { label: 'Sort lines', icon: 'sort', submenu: sortMenu(), disabled: noDoc },
      { label: 'Sort & deduplicate…', icon: 'dedupe', action: () => runTool('sort'), disabled: noDoc },
      '-',
      { label: 'Remove duplicate lines', icon: 'dedupe', action: () => actions.transformLines('Remove duplicates', l => ops.dedupeLines(l)), disabled: noDoc },
      { label: 'Remove blank lines', icon: 'filter', action: () => actions.transformLines('Remove blank lines', ops.LINE_OPS.removeBlank), disabled: noDoc },
      { label: 'Trim whitespace', icon: 'trimIcon', action: () => actions.transformLines('Trim whitespace', ops.LINE_OPS.trim), disabled: noDoc },
      { label: 'Trim line ends', action: () => actions.transformLines('Trim line ends', ops.LINE_OPS.trimEnd), disabled: noDoc },
      { label: 'Join lines', icon: 'joinLines', action: () => actions.transformLines('Join lines', ops.LINE_OPS.join), disabled: noDoc },
      { label: 'Number lines', icon: 'numbers', action: () => actions.transformLines('Number lines', ops.LINE_OPS.number), disabled: noDoc },
      '-',
      { label: 'Tabs to spaces', action: () => actions.transformLines('Tabs to spaces', l => ops.LINE_OPS.tabsToSpaces(l, ed().tab)), disabled: noDoc },
      { label: 'Spaces to tabs', action: () => actions.transformLines('Spaces to tabs', l => ops.LINE_OPS.spacesToTabs(l, ed().tab)), disabled: noDoc },
      { label: 'Regex find & replace…', icon: 'regex', action: () => runTool('regex'), disabled: noDoc },
    ]],
    ['Format', [
      { label: 'Format document', icon: 'pretty', key: 'Shift+Alt+F', action: () => actions.format('pretty'), disabled: noDoc },
      { label: 'Minify', icon: 'minify', action: () => actions.format('minify'), disabled: langIs('json', 'xml', 'css') },
      { label: 'Format & validate JSON / XML / YAML…', icon: 'braces', action: () => runTool('format'), disabled: noDoc },
      { label: 'YAML → JSON', action: () => actions.convert('yaml2json'), disabled: langIs('yaml') },
      { label: 'JSON → YAML', action: () => actions.convert('json2yaml'), disabled: langIs('json') },
      '-',
      { label: 'Encode, decode & hash…', icon: 'hash', action: () => runTool('encode') },
      { label: 'Base64 encode', action: () => actions.transformText('Base64 encode', s => ops.base64Encode(s)), disabled: noDoc },
      { label: 'Base64 decode', action: () => guarded(() => actions.transformText('Base64 decode', s => ops.base64Decode(s.trim()))), disabled: noDoc },
      { label: 'URL encode', action: () => actions.transformText('URL encode', s => ops.urlEncode(s)), disabled: noDoc },
      { label: 'URL decode', action: () => guarded(() => actions.transformText('URL decode', s => ops.urlDecode(s))), disabled: noDoc },
      '-',
      { label: 'Language', icon: 'code', disabled: noDoc, submenu: ops.LANGUAGES.map(l => ({ label: l.label, checked: () => state.active?.language === l.id, action: () => actions.setLanguage(l.id) })) },
      { label: 'Line endings', icon: 'lineEnd', disabled: noDoc, submenu: [
        { label: 'LF (Unix, macOS, Linux)', checked: () => state.active?.eol === '\n', action: () => actions.setEol('\n') },
        { label: 'CRLF (Windows)', checked: () => state.active?.eol === '\r\n', action: () => actions.setEol('\r\n') },
      ] },
      { label: 'Encoding', icon: 'encoding', disabled: noDoc, submenu: ops.ENCODINGS.map(([id, label]) => ({ label, checked: () => state.active?.encoding === id, action: () => actions.setEncoding(id) })) },
      { label: 'Indentation', disabled: noDoc, submenu: [['spaces:2', 'Spaces: 2'], ['spaces:4', 'Spaces: 4'], ['tabs', 'Tabs']].map(([id, label]) => ({ label, checked: () => state.active?.indent === id, action: () => actions.setIndent(id) })) },
      { label: 'Convert encoding & line endings…', icon: 'encoding', action: () => runTool('encoding'), disabled: noDoc },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'Interface language', icon: 'globe', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
      { label: 'About Text Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}

function guarded(fn) { try { fn(); } catch (err) { toast(t(err.message), { kind: 'error', timeout: 6000 }); } }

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

function recentMenuItems() {
  return recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'fileText', action: () => openRecent(r) }));
}

// ─── Toolbar ──────────────────────────────────────────────────────────────────

const TOOLBAR = [
  { id: 'sidebar', icon: 'panelLeft', tip: 'Sidebar', run: () => toggleSidebar(), mobile: true },
  { id: 'inspector', icon: 'wand', tip: 'Tools panel', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'new', icon: 'filePlus', tip: 'New file', key: 'Mod+Alt+N', run: () => newDoc(), always: true },
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { id: 'find', icon: 'search', tip: 'Find', key: 'Mod+F', run: () => viewer.findBar.open(false) },
  { id: 'replace', icon: 'regex', tip: 'Replace', key: isMac ? 'Mod+Alt+F' : 'Mod+H', run: () => viewer.findBar.open(true) },
  { id: 'wrap', icon: 'wrap', tip: 'Word wrap', key: 'Alt+Z', run: () => actions.toggleWrap() },
  '|',
  { id: 'mode-editor', icon: 'textFile', tip: 'Editor', run: () => state.active?.setView({ viewMode: 'editor' }), mode: 'editor' },
  { id: 'mode-md', icon: 'eye', tip: 'Markdown preview', key: 'Mod+Shift+V', run: () => actions.setMode('markdownSplit'), mode: 'markdownSplit', label: 'Preview' },
  { id: 'mode-diff', icon: 'compare', tip: 'Compare (diff)', key: 'Mod+Shift+D', run: () => actions.setMode('diff'), mode: 'diff', label: 'Compare', always: true },
  '~',
  { id: 'format', icon: 'braces', tip: 'Format document', key: 'Shift+Alt+F', run: () => actions.format('pretty'), label: 'Format' },
  { id: 'transform', icon: 'wand', tip: 'Transform text', menu: () => menus().find(m => m[0] === 'Text')[1], label: 'Transform' },
  { id: 'export', icon: 'download', tip: 'Export', key: 'Mod+E', run: () => runTool('export'), label: 'Export' },
  { id: 'inspector', icon: 'panelRight', tip: 'Tools panel', key: 'F6', run: toggleInspector },
];

function buildToolbar() {
  const bar = $('#toolbar');
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only.m-first')); continue; }
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, 'aria-label': t(item.tip), dataset: { id: item.id || '' } });
    b.innerHTML = icon(item.icon, 20);
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    if (item.menu) { b.classList.add('has-menu'); b.append(el('span.tb-caret', { html: icon('chevronDown', 10) })); b.dataset.menuTrigger = ''; }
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
  const always = new Set(TOOLBAR.filter(x => x.always).map(x => x.id));
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const id = b.dataset.id;
    b.disabled = !doc && !always.has(id) && id !== 'sidebar' && id !== 'inspector';
    if (id === 'undo') b.disabled = !doc?.canUndo;
    if (id === 'redo') b.disabled = !doc?.canRedo;
    if (id === 'wrap') b.classList.toggle('on', !!doc?.wordWrap);
    if (id?.startsWith('mode-')) { const m = TOOLBAR.find(x => x.id === id).mode; b.classList.toggle('on', !!doc && doc.viewMode === m); b.setAttribute('aria-pressed', String(!!doc && doc.viewMode === m)); }
    if (id === 'format') b.disabled = !doc;
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}

on('mode', () => updateToolbar());

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const sbBtn = (id, tip, menu) => {
    const b = el('button.sb-btn.sb-doc', { id, 'data-tip': tip, 'data-menu-trigger': '' });
    b.addEventListener('click', () => { const r = b.getBoundingClientRect(); const items = menu(); showMenu(items, r.left, r.top - 8 - Math.min(innerHeight * 0.7, items.length * 30)); });
    return b;
  };
  $('#statusbar').replaceChildren(
    el('div.sb-group', el('button.sb-btn.sb-pos.sb-doc', { id: 'sbPos', 'data-tip': 'Go to line', onclick: () => runTool('goto') })),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('span.sb-doc.sb-hide-m', { id: 'sbDiff' }),
    sbBtn('sbIndent', 'Indentation', () => [['spaces:2', 'Spaces: 2'], ['spaces:4', 'Spaces: 4'], ['tabs', 'Tabs']].map(([id, label]) => ({ label, checked: state.active?.indent === id, action: () => actions.setIndent(id) }))),
    sbBtn('sbEnc', 'Encoding', () => [...ops.ENCODINGS.map(([id, label]) => ({ label, checked: state.active?.encoding === id, action: () => actions.setEncoding(id) })), '-', { label: 'Convert encoding & line endings…', action: () => runTool('encoding') }]),
    sbBtn('sbEol', 'Line endings', () => [{ label: 'LF (Unix, macOS, Linux)', checked: state.active?.eol === '\n', action: () => actions.setEol('\n') }, { label: 'CRLF (Windows)', checked: state.active?.eol === '\r\n', action: () => actions.setEol('\r\n') }]),
    sbBtn('sbLang', 'Language', () => ops.LANGUAGES.map(l => ({ label: l.label, checked: state.active?.language === l.id, action: () => actions.setLanguage(l.id) }))),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group.sb-hide-m',
      el('button.icon-btn.sm', { 'data-tip': 'Smaller text', 'data-key': 'Mod+-', html: icon('zoomOut', 16), onclick: () => actions.fontSize(-1) }),
      el('button.sb-btn', { id: 'zoomVal', 'data-tip': 'Reset text size', 'data-key': 'Mod+0', onclick: () => actions.fontSize(0) }),
      el('button.icon-btn.sm', { 'data-tip': 'Bigger text', 'data-key': 'Mod+=', html: icon('zoomIn', 16), onclick: () => actions.fontSize(1) })),
  );
}

function renderStatusPos() {
  const doc = state.active, n = $('#sbPos');
  if (!n || !doc) return;
  const e = ed();
  if (!e?.doc) return;
  const { start, end } = e.getSelection();
  const p = e.posAt(end);
  let s = t('Ln {line}, Col {col}', { line: (p.line + 1).toLocaleString(), col: (p.col + 1).toLocaleString() });
  if (end > start) {
    const part = e.text.slice(start, end);
    const lines = part.split('\n').length;
    s += ` (${lines > 1 ? t('{n} lines', { n: lines.toLocaleString() }) + ', ' : ''}${t('{n} selected', { n: [...part].length.toLocaleString() })})`;
  }
  n.textContent = s;
}

function renderStatus() {
  const doc = state.active;
  document.body.classList.toggle('no-doc', !doc);
  if (!$('#sbPos')) return;
  $('#zoomVal').textContent = `${Math.round(state.opts.editor.fontSize / 13 * 100)} %`;
  if (!doc) return;
  $('#sbLang').textContent = t(ops.LANG[doc.language]?.label || 'Plain Text');
  $('#sbEol').textContent = ops.eolLabel(doc.eol);
  $('#sbEol').classList.toggle('sb-warn', !!doc.mixedEol);
  $('#sbEnc').textContent = t(ops.encodingLabel(doc.encoding));
  $('#sbIndent').textContent = t(indentLabel(doc.indent));
  $('#sbIndent').classList.add('sb-hide-m');
  renderStatusPos();
  if (doc.viewMode !== 'diff') $('#sbDiff').textContent = '';
}

on('caret', () => renderStatusPos());
on('diff-stats', s => { const n = $('#sbDiff'); if (n) n.textContent = s.added + s.removed + s.changed ? `+${s.added + s.changed} −${s.removed + s.changed}` : ''; });

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'outline');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'outline'); else sidebar.show(null);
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
  const changed = document.documentElement.dataset.theme !== (dark ? 'dark' : 'light');
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const btn = $('#themeBtn');
  if (btn) { btn.innerHTML = icon(dark ? 'sun' : 'moon', 16); btn.dataset.tip = dark ? 'Light mode' : 'Dark mode'; btn.setAttribute('aria-label', t(dark ? 'Light mode' : 'Dark mode')); }
  if (changed && typeof viewer !== 'undefined' && state.active?.viewMode === 'markdownSplit') { viewer.preview.ready = false; viewer.updatePreview(); }
}
onThemeChange(applyTheme);
$('#themeBtn').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));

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
    ['Editing', [['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Tab', 'Indent'], ['Shift+Tab', 'Outdent'], ['Mod+/', 'Toggle comment'], ['Alt+↑↓', 'Move lines up or down'], ['Shift+Alt+↓', 'Duplicate line'], ['Mod+Shift+K', 'Delete line'], ['Mod+A', 'Select all'], ['Shift+Alt+F', 'Format document'], ['Mod+B', 'Bold (Markdown)'], ['Mod+I', 'Italic (Markdown)'], ['Mod+K', 'Link (Markdown)']]],
    ['Find', [['Mod+F', 'Find'], [isMac ? 'Mod+Alt+F' : 'Mod+H', 'Replace'], ['Enter', 'Next match'], ['Shift+Enter', 'Previous match'], ['Alt+C', 'Match case'], ['Alt+W', 'Whole word'], ['Alt+R', 'Regular expression'], ['Mod+Shift+H', 'Regex find & replace'], ['Mod+Shift+F', 'Find in all open files'], [isMac ? 'Mod+L' : 'Mod+G', 'Go to line']]],
    ['Files and views', [['Mod+Alt+N', 'New file'], ['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as'], ['Mod+E', 'Export'], ['Mod+Shift+V', 'Markdown preview'], ['Mod+Shift+D', 'Compare (diff)'], ['F7', 'Next change'], ['Alt+Z', 'Word wrap'], ['Mod+=', 'Bigger text'], ['Mod+-', 'Smaller text'], ['F4', 'Sidebar'], ['F6', 'Tools panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 800, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', /[+]/.test(k) && !/[↑↓]/.test(k) || k.length <= 6 ? keyLabel(k) : t(k))), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About Text Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', 'Text Studio'),
      el('p', t('A text and code editor that runs entirely in your browser. Your files are opened, edited and saved on this computer and are never uploaded anywhere.')),
      el('p.muted', t('Built with marked (Markdown) and js-yaml (YAML). Syntax highlighting, diff, formatting, encodings and hashes are written for Text Studio.')),
      el('p.muted', 'editor-free.com/text')),
  });
}

// ─── Start screen and recent files ────────────────────────────────────────────

let recentCache = [];

async function openRecent(r) {
  let file = null;
  if (r.handle) {
    try {
      if ((await r.handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') await r.handle.requestPermission?.({ mode: 'readwrite' });
      file = await r.handle.getFile();
    } catch { file = null; }
  }
  if (file) return openBytes(new Uint8Array(await file.arrayBuffer()), file.name, { handle: r.handle, recentId: r.id });
  if (r.bytes) return openBytes(r.bytes, r.name, { recentId: r.id });
  toast(t('"{name}" is no longer available. Open it again from your files.', { name: r.name }), { kind: 'warn' });
  await recent.forget(r.id);
  renderStartIfVisible();
  return null;
}

const thumbTimers = new Map();
function scheduleRecentThumb(doc, delay = 2500) {
  if (!doc.recentId || doc.untitled) return;
  clearTimeout(thumbTimers.get(doc.id));
  thumbTimers.set(doc.id, setTimeout(() => {
    const c = document.createElement('canvas');
    c.width = 240; c.height = 150;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 240, 150);
    ctx.fillStyle = '#f0f9ff'; ctx.fillRect(0, 0, 22, 150);
    ctx.font = '9px ui-monospace, Menlo, Consolas, monospace';
    const lines = doc.lines.slice(0, 13);
    const states = ops.lineStates(doc.language, lines);
    const colors = { kw: '#a626a4', str: '#50a14f', num: '#986801', com: '#9a9ba3', fn: '#4078f2', type: '#c18401', prop: '#e45649', tag: '#e45649', head: '#e45649', lit: '#0184bc', attr: '#986801' };
    lines.forEach((l, i) => {
      ctx.fillStyle = '#a3a3ad';
      ctx.fillText(String(i + 1).padStart(2, ' '), 4, 13 + i * 11);
      let x = 28;
      for (const tk of ops.tokenizeLine(doc.language, l.slice(0, 60), states[i], i).tokens) {
        ctx.fillStyle = colors[tk.c] || '#333';
        const s = tk.t.replace(/\t/g, '  ');
        ctx.fillText(s, x, 13 + i * 11);
        x += ctx.measureText(s).width;
        if (x > 240) break;
      }
    });
    recent.setThumb(doc.recentId, c.toDataURL('image/jpeg', 0.82), doc.lines.length);
  }, delay));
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
  const card = (ic, title, desc, fn, id) => el('button.start-card', { onclick: fn, dataset: { task: id } },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.slice(0, 12).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('fileText', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', [r.pages ? (r.pages === 1 ? t('1 line') : t('{n} lines', { n: r.pages.toLocaleString() })) : '', new Date(r.date).toLocaleDateString()].filter(Boolean).join(' · ')),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  const task = (opts, pending) => () => { const d = newDoc(opts); d.pendingTask = pending; viewer.updateHint(); };
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', 'Text Studio'), el('p', t('Edit, compare, format and convert text and code. Everything happens on your computer; nothing is uploaded.')))),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('textFile', 34) }),
      el('div.sd-title', t('Drop text or code files here')),
      el('div.sd-sub', t('or')),
      el('div.sd-btns', el('button.btn.primary.lg', { onclick: openDialog }, t('Open a file…')), el('button.btn.lg', { onclick: () => newDoc() }, t('New text file'))),
      el('div.sd-keys', `${keyLabel('Mod+O')} · ${t('TXT, MD, JSON, CSV, HTML, CSS, JS, PY, SQL, XML, YAML and more')}`),
      el('div.sd-privacy', el('span', { html: icon('shield', 14) }), t('Offline · private: your text never leaves this device.'), checkNote())),
    lost,
    el('div.start-grid',
      card('codeFile', 'New text or code file', 'Plain text or one of 28 languages with highlighting', () => runTool('newFile'), 'new'),
      card('compare', 'Compare two texts', 'Side by side or inline, down to the character', () => newComparison(), 'diff'),
      card('markdown', 'Markdown editor', 'Write with a live preview, export as HTML', () => newDoc({ language: 'markdown', viewMode: 'markdownSplit', wordWrap: true, text: '' }), 'markdown'),
      card('braces', 'JSON, XML & YAML formatter', 'Validate with the exact line and column, pretty-print, minify', task({ language: 'json', hint: { icon: 'braces', title: 'Paste JSON, XML or YAML', text: 'It is checked right away; then choose how to format it.' } }, 'format'), 'format'),
      card('regex', 'Regex find & replace', 'Live preview of every match, $1 groups and flags', task({ hint: { icon: 'regex', title: 'Paste the text to search in', text: 'Then write a regular expression and see every match before replacing.' } }, 'regex'), 'regex'),
      card('sort', 'Sort & remove duplicates', 'A–Z, numeric, natural or by length; unique lines only', task({ hint: { icon: 'sort', title: 'Paste a list, one item per line', text: 'Then choose the order and whether to remove duplicates.' } }, 'sort'), 'sort'),
      card('encoding', 'Convert encoding & line endings', 'UTF-8, UTF-8 BOM, UTF-16, Windows CRLF ↔ Unix LF', async () => { const d = await openDialog(); if (d) tools.encodingTool({ andSave: true }); }, 'encoding'),
      card('hash', 'Encode, decode & hash', 'Base64, URL, HTML entities, JWT, SHA-256', () => tools.encodeTool(), 'encode')),
    el('div.start-new', el('button.link-btn', { onclick: () => newDoc() }, t('Start with an empty file'))),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent files')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
  ));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = state.active?.viewMode === 'diff' ? t('Drop on a side to compare it, or elsewhere to open it in a new tab.') : t('Drop to open'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0; document.body.classList.remove('dragging-files');
    const files = [...e.dataTransfer.files];
    const side = document.elementFromPoint(e.clientX, e.clientY)?.closest('.dv-in');
    if (side && state.active?.viewMode === 'diff' && files[0]) {
      const dec = ops.decodeBytes(new Uint8Array(await files[0].arrayBuffer()));
      const field = side === side.parentNode.firstElementChild ? 'text' : 'diffRightText';
      state.active.change('Open file', d => { d[field] = dec.text; });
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

const isTyping = n => n && (n.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName) && !['range', 'checkbox', 'radio', 'button'].includes(n.type)));
const isEditor = n => n?.classList?.contains('ed-ta');

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase();
  const typing = isTyping(e.target);
  const inEditor = isEditor(e.target);
  if (document.querySelector('.backdrop.show')) return;
  if (e.key === 'Escape' && document.querySelector('.menu')) { closeMenus(); return; }

  if (mod && !e.altKey) {
    const handled = {
      o: () => openDialog(),
      s: () => (e.shiftKey ? saveAs() : save()),
      e: () => runTool('export'),
      f: () => (e.shiftKey ? emit('find-all', state.search) : viewer.findBar.open(false)),
      h: () => (e.shiftKey ? runTool('regex') : viewer.findBar.open(true)),
      g: () => runTool('goto'),
      '=': () => actions.fontSize(1), '+': () => actions.fontSize(1), '-': () => actions.fontSize(-1), 0: () => actions.fontSize(0),
      w: () => isMac && state.active && closeDoc(state.active),
    }[k];
    if (isMac && k === 'l' && state.active) { e.preventDefault(); runTool('goto'); return; }
    if (e.shiftKey && k === 'v' && state.active !== undefined) { e.preventDefault(); actions.setMode('markdownSplit'); return; }
    if (e.shiftKey && k === 'd') { e.preventDefault(); actions.setMode('diff'); return; }
    if (handled && (!typing || inEditor || ['o', 's', 'e'].includes(k))) {
      if ((k === 'w' && !isMac) || ((k === 'f' || k === 'h' || k === 'g' || k === 'e') && !state.active)) { /* nothing */ }
      else { e.preventDefault(); handled(); return; }
    }
    const mark = !e.shiftKey && inEditor && state.active?.language === 'markdown' && { b: 'bold', i: 'italic', k: 'link' }[k];
    if (mark) { e.preventDefault(); actions.markdown(mark); return; }
    if (k === 'z' || k === 'y') {
      if (typing && !inEditor) return;
      e.preventDefault();
      if (k === 'y' || e.shiftKey) redo(); else undo();
      return;
    }
  }
  if (isMac && e.metaKey && e.altKey && (k === 'f' || e.code === 'KeyF')) { e.preventDefault(); viewer.findBar.open(true); return; }
  if (mod && e.altKey && (k === 'n' || e.code === 'KeyN')) { e.preventDefault(); newDoc(); return; }
  if (e.altKey && !mod && (k === 'z' || e.code === 'KeyZ') && (!typing || inEditor)) { e.preventDefault(); actions.toggleWrap(); return; }
  if (e.altKey && e.shiftKey && !mod && (k === 'f' || e.code === 'KeyF') && (!typing || inEditor)) { e.preventDefault(); actions.format('pretty'); return; }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F7' && state.active?.viewMode === 'diff') { e.preventDefault(); viewer.diff.nav(e.shiftKey ? -1 : 1); return; }
  if (e.key === 'F3' && state.active) { e.preventDefault(); if (!viewer.findBar.isOpen) viewer.findBar.open(false); else viewer.findBar.step(e.shiftKey ? -1 : 1); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (!isMac && e.ctrlKey && e.key === 'F4' && state.active) { e.preventDefault(); closeDoc(state.active); return; }
  if (typing) return;
  if (e.key === '?') { showShortcuts(); return; }
  if (e.key === 'Escape' && viewer.findBar.isOpen) { viewer.findBar.close(); return; }
  // Typing anywhere else goes to the editor
  if (state.active && !mod && !e.altKey && e.key.length === 1 && !e.target.closest?.('button, .menu, .dialog')) { ed().focus(); }
});

addEventListener('beforeunload', e => {
  if (state.docs.some(d => d.dirty && !nothing(d))) { e.preventDefault(); e.returnValue = ''; }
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
activate(null);

// Expose for debugging and tests
window.textStudio = { state, app, viewer, sidebar, inspector, actions, tools, ops, openBytes, openFiles, newDoc, newComparison, save, saveAs, undo, redo, runTool };

document.addEventListener('scroll', e => {
  if (e.target !== document && e.target !== document.documentElement && e.target !== document.body) return;
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);
void TEXT_EXT;

// ─── Export button (shared title-bar button; Save as PDF and Print in every app) ───
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {
    file: () => {
      const doc = state.active, name = doc.name.includes('.') ? doc.name : tools.withExt(doc.name, ops.extFor(doc.language));
      return { name, make: () => ({ data: doc.text, name }) };
    },
  },
  enabled: () => !!state.active,
  items: () => [
    { label: 'Export…', icon: 'download', key: 'Mod+E', action: () => runTool('export') },
    { label: 'Save as…', key: 'Mod+Shift+S', action: saveAs },
  ],
  pages: async () => {
    const doc = state.active;
    return { name: doc.name, text: doc.text, mono: true };
  },
});

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
{
  const paste = (language, icon, title, text, pending) => {
    const d = newDoc({ language, hint: title ? { icon, title, text } : null });
    if (pending) { d.pendingTask = pending; viewer.updateHint(); }
  };
  const format = files => (files.length ? openFiles(files).then(d => d && runTool('format'))
    : paste('json', 'braces', 'Paste JSON, XML or YAML', 'It is checked right away; then choose how to format it.', 'format'));
  registerEntry({
    active: () => state.active,
    noFile: ['json', 'xml', 'sql', 'compare'],
    tasks: {
      open: openFiles,
      json: format,
      xml: files => (files.length ? openFiles(files) : format(files)),
      sql: files => (files.length ? openFiles(files) : newDoc({ language: 'sql' })),
      compare: async files => {
        if (files.length < 2) { if (files.length) { const d = await openFiles(files); if (d) newComparison(d.text, '', { name: d.name, language: d.language }); } else newComparison(); return; }
        const a = await openFiles(files.slice(0, 1)), b = await openFiles(files.slice(1, 2));
        if (a && b) compareDocs(a, b);
      },
    },
  });
}
