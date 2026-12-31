// app.js
// Application shell: menus, toolbar, tabs, file handling, shortcuts, start screen and
// the actions every part of the interface calls.

import { state, emit, on, setTool, prefs, options, setOption } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, confirmDialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, refresh as refreshExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { unsaved } from '../../shared/unsaved.js';
import { registerEntry } from '../../shared/entry.js';
import { FontDoc, uid } from './doc.js';
import { parseFont } from './otf/parse.js';
import { buildSfnt, readProject, fullName } from './otf/build.js';
import { FontError, wrap } from './otf/sfnt.js';
import { Viewer, MODES } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector } from './inspector.js';
import { boolean, removeOverlaps, fixDirections, reverse, area, cloneContours, toPathData } from './outline.js';
import { TEMPLATES } from './templates.js';
import { pangram } from './samples.js';
import * as tools from './tools.js';
import * as ops from './ops.js';
import * as recent from './recent.js';

const APP = 'Font Studio';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const actions = {};
const viewer = new Viewer($('#viewer'), actions);
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), viewer, actions });
const inspector = new Inspector($('#inspector'), viewer, actions);

const app = { viewer, sidebar, inspector, actions, get doc() { return state.active; }, saveFile, showGlyphs };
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
  if (state.active && state.mode === 'edit') actions.leaveGlyph();
  state.active = doc; refreshExport();
  document.body.classList.toggle('has-doc', !!doc);
  document.body.classList.toggle('no-doc', !doc);
  sidebar.setDoc(doc);
  viewer.setDoc(doc);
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
      el('span.tab-icon', { html: icon('textT', 14) }), el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? `<span class="dot"></span>${icon('close', 12)}` : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'Create a font', 'data-key': 'Mod+Alt+N', 'aria-label': t('Create a font'), html: icon('plus', 16), onclick: () => newFont() }));
  document.body.classList.toggle('multi-tab', state.docs.length > 1);
}

// A copy of unsaved work stays in this browser until it is saved or closed
const keeper = unsaved('fontstudio', {
  write: async d => (d.glyphs.length > 6000 ? null : buildSfnt(d, { project: !d.source })),
  thumb: d => thumbOf(d), extra: d => ({ format: d.format }), delay: 4000,
});
async function openUnsaved(r) {
  const d = await openFile(new File([r.bytes], r.name), { restore: true });
  if (!d) return;
  d.format = r.extra?.format || d.format; d.saved = {};
  d.emitChange();
  keeper.replaces(d, r.id);
}

function addDoc(doc) {
  state.docs.push(doc);
  keeper.watch(doc);
  doc.addEventListener('change', e => { if (doc === state.active && !e.detail?.live) renderChrome(); if (!e.detail?.live) scheduleRecentThumb(doc); });
  doc.addEventListener('saved', () => renderChrome());
  activate(doc);
  return doc;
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
  if (i < 0) return true;
  state.docs.splice(i, 1);
  if (state.active === doc) activate(state.docs[Math.min(i, state.docs.length - 1)] || null);
  else renderChrome();
  doc.destroy();
  return true;
}

// ─── Creating fonts ───────────────────────────────────────────────────────────

async function newFont(opts) {
  const res = await tools.newFont(opts);
  if (!res) return null;
  addDoc(res.doc);
  const a = res.doc.byUnicode(65) || res.doc.glyphs.find(g => g.unicodes[0] > 32);
  if (a) { viewer.openGlyph(a.id); setTool(res.tool); }
  return res.doc;
}
async function handwriting() {
  const files = await tools.handwriting();
  if (files === 'draw') return newFont({ brush: true });
  return files?.length ? readSheets(files, null, true) : null;
}
/** Filled-in handwriting sheets among pictures. Returns false when there are none. */
async function readSheets(files, into = null, wanted = false) {
  const res = await tools.fromSheets(files, into);
  if (!res) { if (wanted) toast(t('No handwriting sheet found in this picture. All four corner marks must be visible and the photo sharp.'), { kind: 'warn', timeout: 8000 }); return false; }
  if (res === 'cancelled') return true;
  if (!into) { addDoc(res); toast(t('Your handwriting is a font now. Try it under Preview, or open any letter to improve it.'), { kind: 'success', timeout: 6000 }); }
  return true;
}
async function sheetInto() {
  const files = await pick({ accept: 'image/*', multiple: true });
  if (files.length) readSheets(files, state.active, true);
}
async function newFromTemplate(id) {
  const doc = await tools.fromTemplate(id);
  if (!doc) return null;
  addDoc(doc);
  toast(t('Your font is ready. Open any letter to redraw it, or export it right away.'), { kind: 'success', timeout: 5000 });
  return doc;
}

// ─── Opening files ────────────────────────────────────────────────────────────

const isDrawing = f => /^image\//.test(f.type) || /\.(svg|png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name);
const docFormat = m => (m.source ? (m.format === 'woff' || m.format === 'woff2' ? m.format : m.source.kind === 'glyf' ? 'ttf' : 'otf') : 'ttf');

async function openFile(file, { handle = null, recentId = null, index = null, restore = false } = {}) {
  let p = progress('Opening…');
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let model = await parseFont(bytes, index ?? 0);
    if (model.fonts > 1 && index === null) {
      const names = [];
      for (let i = 0; i < model.fonts && i < 60; i++) names.push(fullName((i ? await parseFont(bytes, i) : model).info));
      p.done();
      index = await tools.chooseFace(names, file.name);
      if (index === null) return null;
      p = progress('Opening…');
      model = await parseFont(bytes, index);
    }
    const own = await readProject(model.source.tables);
    const doc = own ? new FontDoc(file.name, FontDoc.modelFromJSON(own)) : new FontDoc(file.name, model);
    doc.format = own ? 'ttf' : docFormat(model);
    doc.fileSize = bytes.length;
    const collection = model.fonts > 1;
    if (collection) doc.name = `${fullName(model.info)}.${doc.format}`;
    doc.fileHandle = collection ? null : handle;
    addDoc(doc);
    if (model.source.color && !own) toast(t('This is a colour font. You see and edit the single-colour outlines; the colour layers stay in the file.'), { timeout: 7000 });
    if (!restore) recent.remember({ id: recentId || uid('r'), name: file.name, size: bytes.length, handle, bytes: handle || bytes.length > 12e6 ? null : bytes }).then(id => { doc.recentId = id; scheduleRecentThumb(doc, 300); });
    return doc;
  } catch (err) {
    console.info(file.name, err);
    toast(err instanceof FontError ? t('"{name}" is not a font this app can read. It opens TTF, OTF, WOFF, WOFF2 and TTC files.', { name: file.name }) : t('"{name}" could not be opened. The file may be damaged.', { name: file.name }), { kind: 'error', timeout: 7000 });
    return null;
  } finally { p.done(); }
}

async function openFiles(files, handles = []) {
  const drawings = [];
  for (let i = 0; i < files.length; i++) { if (isDrawing(files[i])) drawings.push(files[i]); else await openFile(files[i], { handle: handles[i] || null }); }
  if (!drawings.length) return;
  const photos = drawings.filter(f => !/svg/i.test(f.type || f.name));
  if (photos.length === drawings.length && await readSheets(photos, state.active)) return;
  if (!state.active) { toast(t('Create or open a font first. Then you can turn drawings into letters.'), { kind: 'warn', timeout: 6000 }); return; }
  tools.importDrawing(drawings);
}

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('Fonts'), accept: { 'font/ttf': ['.ttf', '.ttc'], 'font/otf': ['.otf', '.otc'], 'font/woff': ['.woff'], 'font/woff2': ['.woff2'] } }] });
      return openFiles(await Promise.all(handles.map(h => h.getFile())), handles);
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  const files = await pick({ accept: tools.FONT_ACCEPT, multiple: true });
  if (files.length) openFiles(files);
}

// ─── Saving ───────────────────────────────────────────────────────────────────

/** The document in its own format. Fonts made here also carry their editable drawing. */
const nativeBytes = async doc => wrap(await buildSfnt(doc, { project: !doc.source }), doc.format);
const nativeName = doc => `${tools.stem(doc.name).trim().replace(/\s+/g, '') || 'Font'}.${doc.format}`;

async function save() {
  const doc = state.active;
  if (!doc) return false;
  if (!doc.fileHandle?.createWritable || !new RegExp(`\\.${doc.format}$`, 'i').test(doc.fileHandle.name || '')) return saveAs();
  const p = progress('Saving…');
  try {
    const bytes = await nativeBytes(doc), w = await doc.fileHandle.createWritable();
    await w.write(bytes); await w.close();
    doc.fileSize = bytes.length; doc.markSaved();
    toast(t('Saved'), { kind: 'success', timeout: 1600 });
    return true;
  } catch (err) {
    if (err.name === 'AbortError') return false;
    console.warn(err);
  } finally { p.done(); }
  return saveAs();
}

async function saveAs() {
  const doc = state.active;
  if (!doc) return false;
  const p = progress('Saving…');
  let bytes;
  try { bytes = await nativeBytes(doc); } catch (err) { console.error(err); toast(t('That did not work: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); return false; } finally { p.done(); }
  const name = nativeName(doc), handle = await saveFile(bytes, name, tools.MIME[doc.format], { quiet: true });
  if (handle === false) return false;
  if (handle) { doc.fileHandle = handle; doc.name = handle.name; } else doc.name = name;
  doc.fileSize = bytes.length; doc.markSaved();
  recent.remember({ id: doc.recentId || uid('r'), name: doc.name, size: bytes.length, handle: handle || null, bytes: handle || bytes.length > 12e6 ? null : bytes }).then(id => { doc.recentId = id; scheduleRecentThumb(doc, 300); });
  return true;
}

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveFile(data, name, mime = 'application/octet-stream', { quiet = false } = {}) {
  const ext = name.split('.').pop().toLowerCase();
  if (window.showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: ext.toUpperCase(), accept: { [mime]: [`.${ext}`] } }] });
      const w = await handle.createWritable();
      await w.write(data); await w.close();
      if (!quiet) toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' });
      return handle;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      console.warn(err);
    }
  }
  download(new Blob([data], { type: mime }), name);
  return null;
}

// ─── Actions ──────────────────────────────────────────────────────────────────

const doc = () => state.active, ed = viewer.editor;
/** The glyph being edited, or the ones selected in the overview. */
const current = () => (state.mode === 'edit' && state.glyph !== null ? [state.glyph] : [...state.picked]);
const allDrawn = () => doc().glyphs.filter(g => g.unicodes.length && !doc().isEmpty(g)).map(g => g.id);

function showGlyphs(ids) {
  if (!ids.length) return;
  viewer.setMode('glyphs'); state.category = 'all'; state.query = ''; sidebar.search.value = ''; emit('filter');
  actions.pick(ids); viewer.grid.show(ids[0]);
}

Object.assign(actions, {
  openGlyph(id) { closeSheets(); viewer.openGlyph(id); },
  pick(ids) { state.picked = new Set(ids); viewer.grid.draw(); emit('picked'); renderStatus(); },
  closeSheets,
  /** Space a letter that was just drawn, before moving on to the next one. */
  leaveGlyph() {
    const d = doc(), g = d?.byId(state.glyph);
    ed.finishPen();
    if (!g || !ed.touched || !options.autoSpace || d.source || !g.unicodes.length || g.comps.length || d.isEmpty(g)) return;
    ed.touched = false;
    d.change('Side bearings', x => ops.autoSpace(x, [g.id], options.sideBearing * x.metrics.upm / 1000));
  },
  nextEmpty() {
    const d = doc(); if (!d) return;
    const order = d.glyphs.filter(g => g.unicodes[0] > 32 && d.isEmpty(g) && !/\p{Z}|\p{Cf}/u.test(String.fromCodePoint(g.unicodes[0])));
    if (!order.length) { toast(t('Every character is drawn.'), { kind: 'success' }); return; }
    const at = d.byId(state.glyph)?.unicodes[0] ?? 64, rank = u => (u >= 65 && u <= 90 ? 0 : u >= 97 && u <= 122 ? 1 : u >= 48 && u <= 57 ? 2 : ops.recipe(u) ? 5 : u < 127 ? 3 : 4) * 0x200000 + u;
    const list = order.sort((a, b) => rank(a.unicodes[0]) - rank(b.unicodes[0]));
    viewer.openGlyph((list.find(g => rank(g.unicodes[0]) > rank(at)) || list[0]).id);
  },
  addChars: () => tools.addChars(),
  buildAccents: ids => tools.buildAccents(ids),
  fontInfo: () => tools.fontInfo(),
  spacing: ids => tools.spacing(ids),
  transform: ids => tools.transformTool(ids),
  transformShape: () => tools.transformTool(null, { shape: true }),
  mergeOverlaps: ids => tools.mergeOverlaps(ids),
  exportFont: opts => tools.exportFont(opts),
  specimen: () => tools.specimen(),
  async makeInstance() { const d = await tools.makeInstance(); if (d) addDoc(d); return d; },

  async deleteGlyphs(ids) {
    const d = doc(); if (!d || !ids.length) return;
    if (ids.length > 1 && !(await confirmDialog('Delete characters?', t('{n} characters are removed from the font. You can undo this.', { n: ids.length }), { ok: 'Delete', danger: true }))) return;
    d.change('Delete characters', x => x.deleteGlyphs(ids));
  },
  clearGlyphs(ids) { doc()?.change('Clear drawing', d => ids.forEach(id => d.setGlyph(id, { contours: [], comps: [], src: null }))); },
  duplicate(id) {
    const d = doc(), g = d.byId(id); d.outline(g);
    const n = d.change('Duplicate glyph', x => x.addGlyph({ name: `${g.name}.alt`, width: g.width, contours: cloneContours(g.contours), comps: g.comps.map(c => ({ ...c })) }));
    showGlyphs([n.id]);
  },

  setNodeType(type) { ed.setType(type); ed.sync(); },
  /** unite everything selected; subtract or intersect: the last selected shape against the rest */
  async combine(op) {
    const d = doc(), g = d.byId(state.glyph), cs = ed.contours, ids = ed.picked(), before = d.glyphs;
    if (!cs.length) return;
    let out;
    if (op === 'unite') { const s = ids.map(i => cs[i]), rest = cs.filter((_, i) => !ids.includes(i)); out = [...rest, ...await removeOverlaps(s, d.outerCW)]; }
    else {
      const sel = ed.sel.size ? ids : [cs.length - 1], cut = sel.map(i => cs[i]), rest = cs.filter((_, i) => !sel.includes(i));
      if (!rest.length) { toast(t('Select one shape that overlaps another one.'), { kind: 'warn' }); return; }
      const solid = cut.map(c => ((area(c) < 0) === d.outerCW ? c : reverse(c)));
      out = await boolean(op, rest, solid, d.outerCW);
    }
    if (d.glyphs !== before) return;
    d.change({ unite: 'Merge shapes', subtract: 'Subtract shape', intersect: 'Intersect shapes' }[op], x => x.setGlyph(g.id, { contours: out, src: null }));
    ed.sel.clear(); ed.sync();
  },
  reversePaths() { const ids = ed.picked(); ed.edit('Reverse paths', cs => cs.map((c, i) => (ids.includes(i) ? reverse(c) : c))); ed.sel.clear(); ed.sync(); },
  fixPaths() { ed.edit('Correct path directions', cs => fixDirections(cs, doc().outerCW)); ed.sel.clear(); ed.sync(); toast(t('Path directions corrected.'), { timeout: 1600 }); },
  setWidth(w) { doc().change('Change width', d => d.setGlyph(state.glyph, { width: w })); },

  glyphMenu() {
    const ids = [...state.picked], one = ids.length === 1;
    return [
      { label: 'Edit glyph', icon: 'nib', key: 'Enter', action: () => actions.openGlyph(ids[0]), disabled: !one },
      '-',
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: copy }, { label: 'Paste', key: 'Mod+V', action: () => paste(), disabled: !clip },
      { label: 'Import a drawing…', icon: 'image', action: () => tools.importDrawing(), disabled: !one },
      { label: 'Save as SVG', icon: 'exportFile', action: () => tools.glyphSVG(ids[0]), disabled: !one },
      '-',
      { label: 'Side bearings…', icon: 'kerning', action: () => tools.spacing(ids) },
      { label: 'Slant and scale…', icon: 'transform', action: () => tools.transformTool(ids) },
      { label: 'Build accented letters', icon: 'accent', action: () => tools.buildAccents(ids) },
      { label: 'Export only these…', icon: 'subset', action: () => tools.exportFont({ only: ids }) },
      '-',
      { label: 'Duplicate', icon: 'duplicate', action: () => actions.duplicate(ids[0]), disabled: !one },
      { label: 'Clear drawing', action: () => actions.clearGlyphs(ids) },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: () => actions.deleteGlyphs(ids) },
    ];
  },
  nodeMenu() {
    const h = ed.context, sel = ed.sel.size > 0;
    return [
      { label: 'Corner point', action: () => actions.setNodeType('corner'), disabled: !sel }, { label: 'Smooth point', action: () => actions.setNodeType('smooth'), disabled: !sel },
      { label: 'Straighten', icon: 'line', action: () => actions.setNodeType('line'), disabled: !sel },
      { label: 'Add point here', icon: 'plus', action: () => ed.addPoint(h), disabled: h?.kind !== 'segment' },
      { label: 'Open or close path', action: () => ed.toggleClosed(), disabled: !ed.contours.length },
      '-',
      { label: 'Cut', key: 'Mod+X', action: () => { copy(); ed.deleteSel(); }, disabled: !sel }, { label: 'Copy', icon: 'copy', key: 'Mod+C', action: copy }, { label: 'Paste', key: 'Mod+V', action: () => paste(), disabled: !clip },
      { label: 'Select all', key: 'Mod+A', action: () => ed.selectAll() },
      '-',
      { label: 'Merge shapes', icon: 'union', action: () => actions.combine('unite') }, { label: 'Subtract the selected shape', icon: 'subtract', action: () => actions.combine('subtract') },
      { label: 'Correct path directions', icon: 'verified', action: () => actions.fixPaths() },
      '-',
      { label: 'Delete', icon: 'trash', key: 'Delete', action: () => ed.deleteSel(), disabled: !sel && ed.comp < 0 },
    ];
  },
});

// ─── Clipboard ────────────────────────────────────────────────────────────────

let clip = null;                                        // { contours, width? }: whole glyphs keep their width
function copy() {
  const d = doc(); if (!d) return;
  if (state.mode === 'edit') {
    const g = d.byId(state.glyph); if (!g) return;
    const some = ed.sel.size > 0, cs = some ? ed.picked().map(i => ed.contours[i]) : d.flat(g);
    if (!cs.length) return;
    clip = { contours: cloneContours(cs), width: some ? null : g.width, upm: d.metrics.upm };
  } else {
    const g = d.byId([...state.picked][0]); if (!g || d.isEmpty(g)) return;
    clip = { contours: cloneContours(d.flat(g)), width: g.width, upm: d.metrics.upm };
  }
  const h = d.metrics.ascender - d.metrics.descender;
  navigator.clipboard?.writeText(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.max(1, clip.width || d.metrics.upm)} ${h}"><path d="${toPathData(clip.contours, { dy: d.metrics.ascender, p: 1 })}"/></svg>`).catch(() => {});
  status(t('Copied'));
}
function paste() {
  const d = doc(); if (!d || !clip) return;
  const k = d.metrics.upm / clip.upm, fit = cs => cs.map(c => ({ ...c, n: c.n.map(p => ({ ...p, x: p.x * k, y: p.y * k, ix: p.ix === null ? null : p.ix * k, iy: p.iy === null ? null : p.iy * k, ox: p.ox === null ? null : p.ox * k, oy: p.oy === null ? null : p.oy * k })) }));
  if (state.mode === 'edit' && state.glyph !== null) {
    const empty = d.isEmpty(d.byId(state.glyph)), before = d.snapshot();
    if (empty && clip.width) d.setGlyph(state.glyph, { width: Math.round(clip.width * k) });
    const list = fit(clip.contours);
    d.editOutline(state.glyph, o => { o.contours.push(...list); });
    d.commitFrom('Paste', before);
    const at = ed.contours.length - list.length; ed.sel = new Set(list.flatMap((c, i) => c.n.map((_, n) => `${at + i}:${n}`))); ed.touched = !empty; ed.sync();
  } else if (state.mode === 'glyphs' && state.picked.size) d.change('Paste', x => { for (const id of state.picked) x.setGlyph(id, { contours: fit(clip.contours), comps: [], src: null, ...(clip.width !== null ? { width: Math.round(clip.width * k) } : {}) }); });
}

// ─── Undo / redo ──────────────────────────────────────────────────────────────

function undo() { ed.finishPen(); const label = doc()?.undo(); if (label) status(t('Undo: {what}', { what: t(label) })); }
function redo() { const label = doc()?.redo(); if (label) status(t('Redo: {what}', { what: t(label) })); }

let statusTimer = 0;
function status(text) {
  const s = $('#statusMsg');
  if (!s) return;
  s.textContent = text; s.classList.add('show');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => s.classList.remove('show'), 2500);
}

// ─── Menus ────────────────────────────────────────────────────────────────────

const noDoc = () => !state.active, notEdit = () => !state.active || state.mode !== 'edit';
const TOOLS = [['select', 'select', 'Select and move', 'V'], ['pen', 'nib', 'Pen: draw precise curves', 'P'], ['brush', 'brush', 'Brush: draw by hand', 'B'], ['rect', 'rect', 'Rectangle', 'R'], ['ellipse', 'ellipse', 'Ellipse', 'E'], ['hand', 'hand', 'Hand', 'H']];

function exportItems() {
  return [
    { label: 'Export font…', icon: 'exportFile', key: 'Mod+E', action: () => tools.exportFont(), disabled: noDoc },
    '-',
    ...[['ttf', 'TrueType (TTF)'], ['otf', 'OpenType (OTF)'], ['woff2', 'WOFF2'], ['woff', 'WOFF']].map(([f, label]) => ({ label, action: () => tools.quickExport(f), disabled: noDoc })),
    '-',
    { label: 'Web-font kit (ZIP)…', icon: 'web', action: () => tools.webKit(), disabled: noDoc },
    { label: 'Specimen as PDF', icon: 'fileText', action: () => tools.specimen(), disabled: noDoc },
  ];
}
function menus() {
  const sel = () => (current().length ? current() : null);
  return [
    ['File', [
      { label: 'Create a font…', icon: 'filePlus', key: 'Mod+Alt+N', action: () => newFont() },
      { label: 'Turn handwriting into a font…', icon: 'brush', action: () => handwriting() },
      { label: 'Start from a template…', icon: 'template', key: 'Mod+Shift+T', action: () => newFromTemplate() },
      '-',
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentMenuItems(), disabled: !recentCache.length },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as…', key: 'Mod+Shift+S', action: saveAs, disabled: noDoc },
      { label: 'Export', icon: 'exportFile', disabled: noDoc, submenu: exportItems() },
      { label: 'Convert several fonts…', icon: 'convert', action: () => tools.batchConvert() },
      ...pdfPrintItems(),
      '-',
      { label: 'Font info…', icon: 'info', key: 'Mod+I', action: () => tools.fontInfo(), disabled: noDoc },
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      { label: 'Copy', icon: 'copy', key: 'Mod+C', action: copy, disabled: noDoc },
      { label: 'Paste', key: 'Mod+V', action: () => paste(), disabled: () => !clip || noDoc() },
      { label: 'Select all', key: 'Mod+A', action: selectAll, disabled: noDoc },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: deleteCurrent, disabled: noDoc },
      '-',
      { label: 'Find a character', icon: 'search', key: 'Mod+F', action: () => sidebar.focusSearch(), disabled: noDoc },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      ...MODES.map(([id, label, ic], i) => ({ label, icon: ic, key: `Alt+${i + 1}`, action: () => viewer.setMode(id), disabled: noDoc, checked: () => state.mode === id })),
      '-',
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Fit to window', icon: 'fitPage', key: 'Mod+1', action: () => viewer.fit(), disabled: noDoc },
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
    ['Glyph', [
      { label: 'Tools', icon: 'nib', disabled: noDoc, submenu: TOOLS.map(([id, ic, label, key]) => ({ label, icon: ic, key, checked: () => state.mode === 'edit' && state.tool === id, action: () => pickTool(id) })) },
      { label: 'Previous glyph', key: 'PageUp', action: () => viewer.step(-1), disabled: notEdit }, { label: 'Next glyph', key: 'PageDown', action: () => viewer.step(1), disabled: notEdit },
      { label: 'Draw the next letter', icon: 'nextLetter', key: 'N', action: () => actions.nextEmpty(), disabled: noDoc },
      '-',
      { label: 'Import a drawing (SVG, photo)…', icon: 'image', action: () => tools.importDrawing(), disabled: noDoc },
      { label: 'Read a handwriting sheet…', icon: 'brush', action: sheetInto, disabled: noDoc },
      { label: 'Merge shapes', icon: 'union', action: () => (state.mode === 'edit' ? actions.combine('unite') : tools.mergeOverlaps(current())), disabled: () => noDoc() || !current().length },
      { label: 'Slant and scale…', icon: 'transform', action: () => (state.mode === 'edit' ? actions.transformShape() : tools.transformTool(sel() || allDrawn())), disabled: noDoc },
      { label: 'Correct path directions', icon: 'verified', action: () => actions.fixPaths(), disabled: notEdit },
      { label: 'Clear drawing', action: () => actions.clearGlyphs(current()), disabled: () => noDoc() || !current().length },
    ]],
    ['Font', [
      { label: 'Add characters…', icon: 'plus', action: () => tools.addChars(), disabled: noDoc },
      { label: 'Build accented letters', icon: 'accent', action: () => tools.buildAccents(), disabled: noDoc },
      { label: 'Side bearings…', icon: 'kerning', action: () => tools.spacing(state.mode === 'glyphs' && state.picked.size > 1 ? [...state.picked] : null), disabled: noDoc },
      { label: 'Slant and scale the whole font…', icon: 'transform', action: () => tools.transformTool(allDrawn()), disabled: noDoc },
      { label: 'Merge overlaps in the whole font', icon: 'union', action: () => tools.mergeOverlaps(allDrawn()), disabled: noDoc },
      '-',
      { label: 'Font check', icon: 'verified', action: () => { sidebar.show('check'); if (isMobile()) document.body.classList.add('side-open'); }, disabled: noDoc },
      { label: 'Create a static font…', icon: 'duplicate', action: () => { viewer.setMode('preview'); actions.makeInstance(); }, disabled: () => !state.active?.source?.variable },
      { label: 'Font info…', icon: 'info', key: 'Mod+I', action: () => tools.fontInfo(), disabled: noDoc },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Font Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}

function pickTool(id) { if (!state.active) return; if (state.mode !== 'edit') viewer.setMode('edit'); setTool(id); viewer.editor.root.focus({ preventScroll: true }); }
function selectAll() { if (state.mode === 'edit') ed.selectAll(); else if (state.mode === 'glyphs') actions.pick(viewer.grid.list.map(g => g.id)); }
function deleteCurrent() { if (state.mode === 'edit') ed.deleteSel(); else if (state.mode === 'glyphs') actions.deleteGlyphs([...state.picked]); }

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
  { id: 'new', icon: 'filePlus', tip: 'Create a font', key: 'Mod+Alt+N', run: () => newFont(), always: true },
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: () => openDialog(), always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: () => save() },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  ...TOOLS.map(([tool, ic, tip, key]) => ({ tool, icon: ic, tip, key })),
  { id: 'image', icon: 'image', tip: 'Import a drawing (SVG, photo)…', run: () => tools.importDrawing() },
  '|',
  { id: 'next', icon: 'nextLetter', tip: 'Draw the next letter', key: 'N', run: () => actions.nextEmpty() },
  { id: 'accents', icon: 'accent', tip: 'Build accented letters', run: () => tools.buildAccents() },
  { id: 'bearings', icon: 'kerning', tip: 'Side bearings…', run: () => tools.spacing(state.mode === 'glyphs' && state.picked.size > 1 ? [...state.picked] : null) },
  '~',
  { id: 'templates', icon: 'template', tip: 'Start from a template', key: 'Mod+Shift+T', run: () => newFromTemplate(), label: 'Templates', always: true },
  { id: 'convert', icon: 'convert', tip: 'Convert several fonts…', run: () => tools.batchConvert(), label: 'Convert', always: true },
  { id: 'info', icon: 'info', tip: 'Font info…', key: 'Mod+I', run: () => tools.fontInfo(), label: 'Font info' },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: () => toggleInspector() },
];

function buildToolbar() {
  $('#toolbar').replaceChildren(...TOOLBAR.map(item => {
    if (item === '|') return el('div.tb-sep');
    if (item === '~') return el('div.grow');
    if (item === '|m') return el('div.tb-sep.m-only.m-first');
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, 'aria-label': t(item.tip), dataset: { id: item.id || '', tool: item.tool || '', always: item.always ? '1' : '' } });
    b.innerHTML = icon(item.icon, 20);
    if (item.mobile) b.classList.add('m-only'); else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    b.addEventListener('click', () => { if (!state.active && !item.always && !item.mobile) return; if (item.tool) pickTool(item.tool); else item.run?.(); });
    return b;
  }));
  updateToolbar();
}

function updateToolbar() {
  const d = state.active;
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const { tool, id } = b.dataset;
    b.disabled = !d && !b.dataset.always;
    if (tool) { const on_ = !!d && state.mode === 'edit' && state.tool === tool; b.classList.toggle('on', on_); b.setAttribute('aria-pressed', String(on_)); }
    if (id === 'undo') b.disabled = !d?.canUndo;
    if (id === 'redo') b.disabled = !d?.canRedo;
    if (id === 'next') b.hidden = !!d?.source;
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}
on('tool', updateToolbar);
on('mode', () => { updateToolbar(); renderStatus(); });
on('zoom', renderZoom);

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const zoom = el('button.zoom-val', { id: 'zoomVal', 'data-tip': 'Fit to window' });
  zoom.addEventListener('click', () => viewer.fit());
  $('#statusbar').replaceChildren(
    el('div.sb-group.sb-info', { id: 'sbInfo' }), el('div.sb-msg', { id: 'statusMsg' }), el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group',
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', 'aria-label': t('Zoom out'), html: icon('zoomOut', 16), onclick: () => viewer.zoomStep(-1) }), zoom,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', 'aria-label': t('Zoom in'), html: icon('zoomIn', 16), onclick: () => viewer.zoomStep(1) }),
      el('button.icon-btn.sm', { 'data-tip': 'Fit to window', 'data-key': 'Mod+1', 'aria-label': t('Fit to window'), html: icon('fitPage', 16), onclick: () => viewer.fit() })),
  );
}
function renderStatus() {
  const d = state.active, info = $('#sbInfo');
  if (!info) return;
  if (!d) { info.textContent = ''; return; }
  const parts = [d.format.toUpperCase(), t('{n} glyphs', { n: d.glyphs.length.toLocaleString() })];
  if (state.mode === 'glyphs' && state.picked.size > 1) parts.push(t('{n} selected', { n: state.picked.size }));
  info.textContent = parts.join(' · ');
  renderZoom();
}
function renderZoom() { const z = $('#zoomVal'); if (z) z.textContent = state.active ? viewer.zoomText : ''; }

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
    const mv = ev => document.documentElement.style.setProperty('--side-w', `${Math.max(200, Math.min(460, start + ev.clientX - sx))}px`);
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
})();

// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['Font', [['Mod+Alt+N', 'Create a font'], ['Mod+Shift+T', 'Start from a template'], ['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+E', 'Export font'], ['Mod+I', 'Font info'], ['Mod+F', 'Find a character'], ['Alt+1', 'Overview'], ['Alt+2', 'Draw'], ['Alt+3', 'Spacing'], ['Alt+4', 'Preview']]],
    ['Drawing', [['V', 'Select and move'], ['P', 'Pen'], ['B', 'Brush'], ['R', 'Rectangle'], ['E', 'Ellipse'], ['Space', 'Hold to move the view'], ['N', 'Draw the next letter'], ['PageDown', 'Next glyph'], ['PageUp', 'Previous glyph'], ['Shift', 'Keep to straight lines and proportions'], ['Alt', 'Break a smooth point while dragging']]],
    ['Editing', [['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Mod+C', 'Copy'], ['Mod+V', 'Paste'], ['Mod+A', 'Select all'], ['Delete', 'Delete'], ['← ↑ → ↓', 'Move by 1 unit, with Shift by 10'], ['Mod+=', 'Zoom in'], ['Mod+-', 'Zoom out'], ['Mod+1', 'Fit to window']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 800, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', keyLabel(k))), el('dd', t(d))]))))),
  });
}
function showAbout() {
  dialog({
    title: 'About Font Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }), el('h2', APP),
      el('p', t('Create your own fonts and edit existing ones, entirely in your browser. Your files stay on this computer and are never uploaded.')),
      el('p', t('Fonts you draw or create from a template belong to you. For other fonts, check their licence before you change, convert or share them.')),
      el('p.muted', t('Built with HarfBuzz, Google’s WOFF2 library, Paper.js, pdf-lib and fflate. Works offline once loaded.'))),
  });
}

// ─── Start screen & recent files ──────────────────────────────────────────────

let recentCache = [];
const recentMenuItems = () => recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'textT', action: () => openRecent(r) }));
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

const thumbTimers = new Map();
function scheduleRecentThumb(d, delay = 2500) {
  if (!d.recentId) return;
  clearTimeout(thumbTimers.get(d.id));
  thumbTimers.set(d.id, setTimeout(() => { const url = thumbOf(d); if (url) recent.setThumb(d.recentId, url, d.glyphs.length); }, delay));
}
function thumbOf(d) {
    try {
      const has = s => [...s].every(c => { const g = d.byUnicode(c.codePointAt(0)); return g && !d.isEmpty(g); }), first = d.glyphs.find(g => g.unicodes[0] > 32 && !d.isEmpty(g));
      const text = ['Ag', 'Aa', 'A'].find(has) || (first && String.fromCodePoint(first.unicodes[0]));
      if (!text) return null;
      const m = d.metrics, h = m.ascender - m.descender, w = d.layout(text).width, s = Math.min(200 / h, 180 / Math.max(1, w));
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" fill="#fff"/><path fill="#1c1c21" d="${ops.textPath(d, text, s * m.upm, (200 - w * s) / 2, 100 + (m.ascender + m.descender) / 2 * s)}"/></svg>`;
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    } catch { return null; }
}

async function renderStart() {
  const lost = await keeper.list();
  recentCache = await recent.list();
  if (state.active) return;
  const card = (ic, title, desc, fn, id) => el('button.start-card', { onclick: fn, dataset: { task: id } }, el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const needs = then => async () => { const [f] = await pick({ accept: tools.FONT_ACCEPT }); if (f && await openFile(f)) then(); };
  const recentEls = recentCache.slice(0, 12).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('textT', 32) })), el('div.recent-name', r.name), el('div.recent-meta', new Date(r.date).toLocaleDateString()),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  $('#start').replaceChildren(el('div.start-inner',
    el('div.start-hero', el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }), el('div', el('h1', APP), el('p', t('Create your own fonts, edit and convert existing ones. Everything happens on your computer; nothing is uploaded.')))),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('textT', 34) }), el('div.sd-title', t('Drop a font here to edit or convert it')), el('div.sd-sub', t('TTF, OTF, WOFF or WOFF2, or start your own')),
      el('div.row.center', el('button.btn.primary.lg', { onclick: () => newFont() }, t('Create a font')), el('button.btn.lg', { onclick: openDialog }, t('Open…'))),
      el('div.sd-keys', `${keyLabel('Mod+Alt+N')} · ${keyLabel('Mod+O')}`)),
    keeper.section(lost, { t, title: 'Unsaved fonts from your last visit', open: openUnsaved, refresh: renderStart, icon: icon('textT', 32), close: icon('close', 12) }),
    el('div.start-grid',
      card('filePlus', 'Create your own font', 'Draw letters with pen, shapes or curves', () => newFont(), 'new'),
      card('template', 'Start from a template', '{n} finished designs to adjust and redraw', () => newFromTemplate(), 'template'),
      card('brush', 'Turn handwriting into a font', 'Print a sheet, fill it in by hand and take a photo', () => handwriting(), 'brush'),
      card('nib', 'Edit a font', 'Change letters, spacing, kerning and names', openDialog, 'edit'),
      card('convert', 'Convert fonts', 'TTF, OTF, WOFF2 and WOFF, many at once', () => tools.batchConvert(), 'convert'),
      card('web', 'Web-font kit', 'WOFF2, stylesheet and demo page in a ZIP', needs(() => tools.webKit()), 'web'),
      card('subset', 'Make a font smaller', 'Keep only the characters you need', needs(() => tools.exportFont({ format: 'woff2' })), 'subset'),
      card('info', 'Rename a font', 'Family, style, author and licence details', needs(() => tools.fontInfo()), 'rename')),
    el('p.start-privacy', el('span', { html: icon('shield', 15) }), el('strong', t('Offline · private')), el('span.sep', '·'), t('Your fonts never leave this device: no upload, no account, works offline.'), checkNote()),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent fonts')), el('div.grow'), el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
  ));
  const tpl = $('#start [data-task="template"] .sc-text span'); if (tpl) tpl.textContent = t('{n} finished designs to adjust and redraw', { n: TEMPLATES.length });
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint'), hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = t('Drop fonts to open them, or a drawing for the selected letter'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    depth = 0; document.body.classList.remove('dragging-files');
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (document.querySelector('.backdrop.show')) return;
    const files = [...e.dataTransfer.files], items = [...(e.dataTransfer.items || [])];
    const handles = await Promise.all(items.map(i => i.getAsFileSystemHandle?.().catch(() => null) ?? null));
    openFiles(files, handles.length === files.length ? handles : []);
  });
})();

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(TEXTAREA|SELECT)$/.test(n.tagName) || (n.tagName === 'INPUT' && !/^(checkbox|radio|range|button)$/.test(n.type)));

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase(), typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show')) return;
  if (mod && !e.altKey) {
    const handled = {
      o: () => openDialog(), s: () => (e.shiftKey ? saveAs() : save()), e: () => state.active && tools.exportFont(), i: () => tools.fontInfo(), f: () => state.active && sidebar.focusSearch(),
      t: e.shiftKey ? () => newFromTemplate() : null, '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1), 1: () => viewer.fit(), 0: () => viewer.fit(),
      w: isMac ? () => state.active && closeDoc(state.active) : null, f4: !isMac ? () => state.active && closeDoc(state.active) : null,
    }[k];
    if (handled) { e.preventDefault(); if (state.active || 'ot'.includes(k)) handled(); return; }
    if (typing || !state.active) return;
    const edit = { z: () => (e.shiftKey ? redo() : undo()), y: redo, a: selectAll, c: copy, x: () => { if (state.mode === 'edit' && ed.sel.size) { copy(); ed.deleteSel(); } } }[k];
    if (edit) { e.preventDefault(); edit(); }
    return;
  }
  if (mod && e.altKey && e.code === 'KeyN') { e.preventDefault(); newFont(); return; }
  const fn = { F4: toggleSidebar, F6: toggleInspector, F11: toggleFullscreen }[e.key];
  if (fn) { e.preventDefault(); fn(); return; }
  if (e.altKey && !mod && state.active && /^Digit[1-4]$/.test(e.code)) { e.preventDefault(); viewer.setMode(MODES[+e.code.at(-1) - 1][0]); return; }
  if (state.active && state.mode === 'edit' && (e.key === 'PageDown' || e.key === 'PageUp')) { e.preventDefault(); if (typing) e.target.blur(); viewer.step(e.key === 'PageDown' ? 1 : -1); return; }
  if (typing) return;
  if (e.key === '?') { showShortcuts(); return; }
  if (!state.active || e.altKey || mod) return;
  const inEdit = state.mode === 'edit';
  if (e.key === ' ' && inEdit && e.target.tagName !== 'BUTTON') { e.preventDefault(); ed.space = true; ed.root.classList.add('space-pan'); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteCurrent(); return; }
  if (inEdit) {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (d) { e.preventDefault(); const n = e.shiftKey ? 10 : 1; if (!ed.nudge(d[0] * n, d[1] * n) && !d[1]) viewer.step(d[0]); return; }
    if (e.key === 'Escape') { if (ed.pen) ed.finishPen(); else if (ed.sel.size || ed.comp >= 0) ed.selectNone(); else if (state.tool !== 'select') setTool('select'); else viewer.setMode('glyphs'); return; }
    if (e.key === 'Enter') { ed.finishPen(); return; }
  }
  if (e.shiftKey) return;
  if (k === 'n' && !state.active.source) { actions.nextEmpty(); return; }
  const tool = TOOLS.find(x => x[3].toLowerCase() === k);
  if (tool) pickTool(tool[0]);
});
document.addEventListener('keyup', e => { if (e.key === ' ') { ed.space = false; ed.root.classList.remove('space-pan'); } });

document.addEventListener('paste', async e => {
  if (isTyping(e.target) || !state.active || document.querySelector('.backdrop.show')) return;
  const img = [...(e.clipboardData?.files || [])].find(isDrawing), text = e.clipboardData?.getData('text/plain') || '';
  e.preventDefault();
  if (img) { tools.importDrawing([img]); return; }
  // Our own copy also lands on the system clipboard as SVG; paste it with full precision.
  if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(text) && !(clip && text.includes(toPathData(clip.contours.slice(0, 1), { dy: state.active.metrics.ascender, p: 1 })))) { tools.importDrawing([new File([text], 'pasted.svg', { type: 'image/svg+xml' })]); return; }
  paste();
});

addEventListener('beforeunload', e => { if (state.docs.some(d => d.dirty)) { e.preventDefault(); e.returnValue = ''; } });

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) window.launchQueue.setConsumer(async params => { for (const handle of params.files || []) await openFile(await handle.getFile(), { handle }); });
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !navigator.webdriver) navigator.serviceWorker.register('sw.js').catch(() => {});

// ─── Start ────────────────────────────────────────────────────────────────────

buildMenubar();
buildToolbar();
$('#mBackdrop').addEventListener('click', closeSheets);
buildStatus();
activate(null);

// Shared title-bar Export button (Save as PDF and Print in every app)
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {},
  enabled: () => !!state.active,
  items: exportItems,
  pages: async () => { const d = state.active; return { name: `${tools.fileBase(d)}-specimen`, pdf: await ops.specimenPDF(d, { pangram, title: fullName(d.info) }) }; },
});

// Start-page deep links: ?task=new, template, brush or convert
{
  const run = { new: () => newFont(), template: () => newFromTemplate(), brush: () => handwriting(), convert: () => tools.batchConvert() }[new URLSearchParams(location.search).get('task')];
  run?.();
}

// Expose for debugging and tests
window.fontStudio = { keeper, readSheets, state, app, viewer, sidebar, inspector, actions, tools, ops, options, setOption, openFile, addDoc, save, saveAs, closeDoc, undo, redo, setTool, copy, paste, nativeBytes, activate };

// The window itself never scrolls
document.addEventListener('scroll', () => { for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; } }, true);

// ─── Entry pages, main page and "Open in…": ?task=<name>, with files (see shared/entry.js) ───
registerEntry({ active: () => !!state.active, tasks: { open: files => openFiles(files) } });
