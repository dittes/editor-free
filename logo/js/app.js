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
import { LogoDoc, uid } from './doc.js';
import { Viewer, reId } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector } from './inspector.js';
import * as tools from './tools.js';
import * as ops from './ops.js';
import { buildTemplate } from './templates.js';
import { describe, box, aabb, unionBounds, moveBy, flipAbout, refit } from './objects.js';
import { ensureFonts, fontsUsed, fitCurved } from './text.js';
import { symbolByName } from './symbols.js';
import { sceneSVG } from './render.js';
import * as recent from './recent.js';
import { combine, strokeToShape, splitParts } from './shapes.js';
import { unsaved } from '../../shared/unsaved.js';

const APP = 'Logo Studio';

// ─── Boot ─────────────────────────────────────────────────────────────────────

const viewer = new Viewer($('#viewer'));
const actions = {};
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), viewer, actions });
const inspector = new Inspector($('#inspector'), viewer, actions);

const app = {
  viewer, actions,
  get doc() { return state.active; },
  newDoc, saveFile, applyTemplate: (...a) => actions.applyTemplate(...a),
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
      el('span.tab-icon', { html: icon('symbol', 14) }),
      el('span.tab-name', doc.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: doc.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(doc); } }));
    if (doc.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(doc); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(doc); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New logo', 'data-key': 'Mod+Alt+N', html: icon('plus', 16), onclick: () => tools.newDocTool() }));
}

// A copy of unsaved work stays in this browser until it is saved or closed
const keeper = unsaved('logostudio', {
  write: async doc => { await ops.prepare(doc); return new TextEncoder().encode(ops.serializeDoc(doc)); },
  thumb: doc => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sceneSVG(doc, { width: 240, height: 240, padding: 0.06 }).svg)}`,
  busy: () => !!viewer.drag, typing: () => !!state.editingId, active: () => state.active,
});

async function openUnsaved(r) {
  const data = ops.readNative(new TextDecoder().decode(r.bytes));
  if (!data) return;
  await ensureFonts(fontsUsed(data.objects)).catch(() => {});
  keeper.replaces(newDoc(data, r.name), r.id);
}

function addDoc(doc) {
  state.docs.push(doc);
  keeper.watch(doc);
  doc.addEventListener('change', e => {
    if (doc === state.active && !e.detail?.live) renderChrome();
    else if (doc === state.active) renderStatus();
    if (!e.detail?.live) scheduleRecentThumb(doc);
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

/** Open a new tab from { artboard, objects }. */
function newDoc(data, name, { dirty = true } = {}) {
  const doc = new LogoDoc(name || t('Untitled logo'), data);
  doc.recentId = null;
  addDoc(doc);
  doc.dirty = dirty;
  if (dirty) { doc.savedVersion = -1; if (doc.objects.length) doc.emitChange(); }
  ensureFonts(fontsUsed(doc.objects)).then(() => viewer.render()).catch(() => {});
  renderChrome();
  return doc;
}

// ─── Opening files ────────────────────────────────────────────────────────────

const isSvgName = n => /\.svg$/i.test(n);
const isPicture = f => /^image\/(?!svg)/.test(f.type) || /\.(png|jpe?g|jfif|webp|gif|bmp|avif)$/i.test(f.name);

async function openText(text, name, { handle = null, recentId = null } = {}) {
  const native = ops.readNative(text);
  const p = progress('Opening…');
  try {
    let doc;
    if (native) {
      await ensureFonts(fontsUsed(native.objects));
      doc = new LogoDoc(name, native);
    } else {
      let data;
      try { data = ops.importSVG(text); } catch {
        toast(t('"{name}" is not an SVG file.', { name }), { kind: 'error' });
        return null;
      }
      await ops.finishImportedText(data.objects, data.artboard.width, data.artboard.height);
      doc = new LogoDoc(name, data);
      if (data.skipped) toast(t('{n} elements (such as embedded photos) could not be imported and were left out.', { n: data.skipped }), { kind: 'warn', timeout: 6000 });
      else if (!data.objects.length) toast(t('This SVG has no shapes that can be edited.'), { kind: 'warn' });
    }
    doc.fileHandle = native ? handle : null;
    doc.recentId = recentId || uid('r');
    addDoc(doc);
    const bytes = new TextEncoder().encode(text);
    recent.remember({ id: doc.recentId, name, size: bytes.length, handle, bytes: handle ? null : bytes }).then(id => {
      doc.recentId = id;
      renderStartIfVisible();
      scheduleRecentThumb(doc, 400);
    });
    return doc;
  } catch (err) {
    console.error(err);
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
    if (isPicture(f)) { await runTool('vectorize', f); continue; }
    if (!isSvgName(f.name) && f.type !== 'image/svg+xml') {
      toast(t('"{name}" is not an SVG file. Logo Studio opens SVG files and pictures.', { name: f.name }), { kind: 'warn', timeout: 5000 });
      continue;
    }
    const existing = handles[i] && (await findOpenByHandle(handles[i]));
    if (existing) { activate(existing); continue; }
    await openText(await f.text(), f.name, { handle: handles[i] || null });
  }
}

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: 'SVG, PNG, JPG', accept: { 'image/svg+xml': ['.svg'], 'image/png': ['.png'], 'image/jpeg': ['.jpg', '.jpeg'], 'image/webp': ['.webp'] } }] });
      const files = await Promise.all(handles.map(h => h.getFile()));
      return openFiles(files, handles);
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  const files = await pick({ accept: 'image/svg+xml,.svg,image/png,image/jpeg,image/webp', multiple: true });
  if (files.length) openFiles(files);
}

// ─── Saving ───────────────────────────────────────────────────────────────────

async function buildOutput(doc) {
  viewer.finishEditing();
  await ops.prepare(doc);
  return new TextEncoder().encode(ops.serializeDoc(doc));
}

const svgName = name => (/\.svg$/i.test(name) ? name : `${tools.stem(name)}.svg`);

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
  try { bytes = await buildOutput(doc); } catch (err) { console.error(err); toast(t('The logo could not be saved: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); return false; }
  const handle = await saveFile(bytes, svgName(doc.name), 'image/svg+xml', { quiet: true });
  if (handle === false) return false;
  if (handle) { doc.fileHandle = handle; doc.name = handle.name; }
  else doc.name = svgName(doc.name);
  doc.markSaved();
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

// ─── Object actions ───────────────────────────────────────────────────────────

const doc = () => state.active;
const W = () => doc().artboard.width, H = () => doc().artboard.height;
const selected = () => viewer.selectedObjects();

/** Selection reduced to objects whose parent is not also selected, with their lists. */
function selectedEntries() {
  const d = doc();
  return state.selection.map(id => d.find(id)).filter(Boolean).filter(f => !f.parent || !state.selection.includes(f.parent.id));
}

Object.assign(actions, {
  deleteSelection() {
    const d = doc();
    if (!d || !state.selection.length) return;
    const n = state.selection.length;
    d.change(n === 1 ? `Delete ${describe(d.get(state.selection[0]) || {}).toLowerCase()}` : 'Delete objects', () => {
      for (const id of state.selection) { const f = d.find(id); if (f) f.list.splice(f.index, 1); }
      cleanGroups(d.objects);
    });
    select(null);
  },

  duplicate() {
    const d = doc();
    if (!d || !state.selection.length) return;
    const ids = [];
    d.change('Duplicate', () => {
      for (const f of selectedEntries()) {
        const c = reId(structuredClone(f.obj));
        moveBy(c, 20 / W(), 20 / H());
        f.list.splice(f.list.indexOf(f.obj) + 1, 0, c);
        ids.push(c.id);
      }
    });
    select(ids);
  },

  group() {
    const d = doc();
    const entries = selectedEntries();
    if (entries.length < 2) return;
    const list = entries[0].list;
    if (!entries.every(e => e.list === list)) { toast(t('Objects in different groups cannot be grouped together.'), { kind: 'warn' }); return; }
    const g = { id: uid(), type: 'group', children: [] };
    d.change('Group', () => {
      const idx = entries.map(e => list.indexOf(e.obj)).sort((a, b) => a - b);
      g.children = idx.map(i => list[i]);
      const at = idx.at(-1) - (idx.length - 1);
      for (const i of [...idx].reverse()) list.splice(i, 1);
      list.splice(at, 0, g);
    });
    select(g.id);
  },

  ungroup() {
    const d = doc();
    const groups = selectedEntries().filter(e => e.obj.type === 'group');
    if (!groups.length) return;
    const ids = [];
    d.change('Ungroup', () => {
      for (const e of groups) {
        const i = e.list.indexOf(e.obj);
        if (e.obj.opacity !== undefined) e.obj.children.forEach(c => { c.opacity = (c.opacity ?? 1) * e.obj.opacity; });
        e.list.splice(i, 1, ...e.obj.children);
        ids.push(...e.obj.children.map(c => c.id));
      }
    });
    select(ids);
  },

  arrange(where) {
    const d = doc();
    const entries = selectedEntries();
    if (!entries.length) return;
    const label = { front: 'Bring to front', back: 'Send to back', forward: 'Bring forward', backward: 'Send backward' }[where];
    d.change(label, () => {
      const byList = new Map();
      for (const e of entries) { if (!byList.has(e.list)) byList.set(e.list, []); byList.get(e.list).push(e.obj); }
      for (const [list, objs] of byList) {
        if (where === 'front' || where === 'back') {
          const rest = list.filter(o => !objs.includes(o));
          const sorted = list.filter(o => objs.includes(o));
          list.splice(0, list.length, ...(where === 'front' ? [...rest, ...sorted] : [...sorted, ...rest]));
        } else {
          const order = where === 'forward' ? [...list.keys()].reverse() : [...list.keys()];
          for (const i of order) {
            const o = list[i];
            if (!objs.includes(o)) continue;
            const j = where === 'forward' ? i + 1 : i - 1;
            if (j < 0 || j >= list.length || objs.includes(list[j])) continue;
            [list[i], list[j]] = [list[j], list[i]];
          }
        }
      }
    });
  },

  align(where) {
    const d = doc();
    const sel = selected();
    if (!sel.length) return;
    const many = sel.length > 1;
    const ref = many ? unionBounds(sel, W(), H()) : { x: 0, y: 0, w: W(), h: H() };
    d.change('Align', () => {
      for (const o of selected()) {
        const b = aabb(o, W(), H());
        let dx = 0, dy = 0;
        if (where === 'left') dx = ref.x - b.x;
        if (where === 'hcenter') dx = ref.x + ref.w / 2 - (b.x + b.w / 2);
        if (where === 'right') dx = ref.x + ref.w - (b.x + b.w);
        if (where === 'top') dy = ref.y - b.y;
        if (where === 'vcenter') dy = ref.y + ref.h / 2 - (b.y + b.h / 2);
        if (where === 'bottom') dy = ref.y + ref.h - (b.y + b.h);
        moveBy(o, dx / W(), dy / H());
      }
    });
  },

  distribute(axis) {
    const d = doc();
    const sel = selected();
    if (sel.length < 3) return;
    d.change('Distribute', () => {
      const items = selected().map(o => ({ o, b: aabb(o, W(), H()) })).sort((a, b) => (axis === 'x' ? a.b.x - b.b.x : a.b.y - b.b.y));
      const first = items[0].b, last = items.at(-1).b;
      const span = axis === 'x' ? last.x + last.w - first.x : last.y + last.h - first.y;
      const total = items.reduce((n, i) => n + (axis === 'x' ? i.b.w : i.b.h), 0);
      const gap = (span - total) / (items.length - 1);
      let pos = axis === 'x' ? first.x : first.y;
      for (const it of items) {
        const cur = axis === 'x' ? it.b.x : it.b.y;
        if (axis === 'x') moveBy(it.o, (pos - cur) / W(), 0); else moveBy(it.o, 0, (pos - cur) / H());
        pos += (axis === 'x' ? it.b.w : it.b.h) + gap;
      }
    });
  },

  flip(axis) {
    const d = doc();
    const sel = selected();
    if (!sel.length) return;
    const b = unionBounds(sel, W(), H());
    const c = axis === 'x' ? b.x + b.w / 2 : b.y + b.h / 2;
    d.change(axis === 'x' ? 'Flip horizontally' : 'Flip vertically', () => selected().forEach(o => flipAbout(o, axis, c, W(), H())));
  },

  toggleProp(id, prop) {
    const d = doc();
    const o = d?.get(id);
    if (!o) return;
    const label = prop === 'hidden' ? (o.hidden ? 'Show layer' : 'Hide layer') : (o.locked ? 'Unlock layer' : 'Lock layer');
    d.change(label, () => { const x = d.get(id); if (x[prop]) delete x[prop]; else x[prop] = true; });
    if (prop === 'hidden' && d.get(id)?.hidden) select(state.selection.filter(s => s !== id));
  },

  /** Move a layer above/below/into another (in z-order terms; the list shows the top first). */
  moveLayer(id, targetId, pos) {
    const d = doc();
    if (id === targetId) return;
    const src = d.find(id), dst = d.find(targetId);
    if (!src || !dst) return;
    if (src.obj.type === 'group' && d.find(targetId, src.obj.children)) return;
    d.change('Move layer', () => {
      const s = d.find(id);
      s.list.splice(s.index, 1);
      const t_ = d.find(targetId);
      if (pos === 'into' && t_.obj.type === 'group') t_.obj.children.push(s.obj);
      else t_.list.splice(pos === 'above' ? t_.index + 1 : t_.index, 0, s.obj);
      cleanGroups(d.objects);
    });
    select(id);
  },

  async addIcon(sym, at) {
    const d = doc();
    if (!d) { toast(t('Create or open a logo first.')); return; }
    const sel = selected();
    if (!at && sel.length === 1 && sel[0].type === 'icon') {
      d.change('Replace icon', () => { const o = d.get(sel[0].id); o.icon = sym.n; o.d = sym.d; if (sym.rule) o.rule = sym.rule; else delete o.rule; });
      return;
    }
    const s = Math.min(W(), H()) * 0.36;
    const cx = at ? at.x : W() / 2, cy = at ? at.y : H() / 2;
    const fill = typeof state.opts.shape.fill === 'string' ? state.opts.shape.fill : '#1f2328';
    const o = { id: uid(), type: 'icon', icon: sym.n, d: sym.d, vb: 256, x: (cx - s / 2) / W(), y: (cy - s / 2) / H(), w: s / W(), h: s / H(), fill };
    if (sym.rule) o.rule = sym.rule;
    d.change('Add icon', () => d.objects.push(o));
    select(o.id);
    setTool('select');
    if (isMobile()) closeSheets();
  },

  async applyTemplate(tpl, brand, { newTab = false } = {}) {
    let data;
    try { data = await buildTemplate(tpl, brand); } catch (err) { console.error(err); toast(t('This template could not be loaded.'), { kind: 'error' }); return; }
    const d = doc();
    const name = (brand?.name || '').trim() || t(tpl.name);
    if (!newTab && d && !d.objects.length) {
      d.change('Apply template', () => { d.artboard = { ...d.artboard, ...data.artboard }; d.objects = data.objects; });
      viewer.fit();
      if (!d.fileHandle && /^Untitled|^Unbenannt/.test(d.name)) { d.name = name; renderChrome(); }
    } else newDoc(data, name);
    if (isMobile()) closeSheets();
  },

  async outlineText(onlySelection = false) {
    const d = doc();
    if (!d) return;
    await ops.prepare(d);
    if (onlySelection) {
      const ids = [...state.selection];
      let n = 0;
      d.change('Convert to outlines', () => {
        for (const id of ids) {
          const f = d.find(id);
          if (!f) continue;
          if (f.obj.type === 'group') n += ops.outlineTexts(f.obj.children, W(), H());
          else if (f.obj.type === 'text' || f.obj.type === 'curvedText') { const p = ops.toPathObject(f.obj, W(), H()); if (p) { f.list[f.index] = p; n++; } }
        }
      });
      if (n) toast(t('{n} text objects converted to outlines.', { n }), { kind: 'success' });
      viewer.render();
      return;
    }
    const count = ops.countTexts(d.objects);
    if (!count) { toast(t('There is no text to convert in this logo.')); return; }
    d.change('Outline all text', () => ops.outlineTexts(d.objects, W(), H()));
    toast(t('{n} text objects converted to outlines.', { n: count }), { kind: 'success', action: { label: t('Undo'), run: () => undo() } });
  },

  async toPath() {
    const d = doc();
    await ops.prepare(d);
    const ids = [];
    d.change('Convert to path', () => {
      for (const id of [...state.selection]) {
        const f = d.find(id);
        if (!f || f.obj.type === 'group' || f.obj.type === 'path') continue;
        const p = ops.toPathObject(f.obj, W(), H());
        if (p) { f.list[f.index] = p; ids.push(p.id); }
      }
    });
    select(ids);
  },

  /** Join, cut or overlap the selected shapes into one. */
  async combine(op) {
    const d = doc();
    if (!d) return;
    const ids = new Set(selectedEntries().map(e => e.obj.id));
    if (ids.size < 2) { toast(t('Select two or more shapes that overlap.'), { kind: 'warn' }); return; }
    await ops.prepare(d);
    const objs = d.all().filter(o => ids.has(o.id));
    const res = await combine(op, objs, W(), H());
    if (!res) { toast(t('Nothing would be left, because these shapes do not overlap that way.'), { kind: 'warn' }); return; }
    if (doc() !== d) return;
    d.change({ unite: 'Join shapes', subtract: 'Cut out', intersect: 'Keep the overlap', exclude: 'Remove the overlap' }[op], () => {
      const top = d.find(objs.at(-1).id);
      top.list.splice(top.index, 1, res);
      for (const o of objs.slice(0, -1)) { const f = d.find(o.id); f.list.splice(f.index, 1); }
      cleanGroups(d.objects);
    });
    select(res.id);
  },

  async strokeToShape() {
    const d = doc();
    await ops.prepare(d);
    d.change('Outline stroke', () => {
      const walk = (list, ids) => list.forEach((o, i) => {
        if (o.type === 'group') { walk(o.children, ids && ids.has(o.id) ? null : ids); return; }
        if (ids && !ids.has(o.id)) return;
        const n = strokeToShape(o, W(), H());
        if (n) list[i] = n;
      });
      walk(d.objects, new Set(state.selection));
    });
  },

  async splitParts() {
    const d = doc(), o = selected()[0];
    if (!o || o.type === 'group') return;
    await ops.prepare(d);
    const parts = await splitParts(o, W(), H());
    if (parts.length < 2) { toast(t('This shape is already one piece.')); return; }
    d.change('Split into parts', () => { const f = d.find(o.id); f.list.splice(f.index, 1, ...parts); });
    select(parts.map(p => p.id));
  },

  /** Edit the points of the selected shape; other shapes become a path first. */
  async editPoints() {
    const o = selected()[0];
    if (!o || o.type === 'group') return;
    if (o.type !== 'path') await actions.toPath();
    viewer.editNodes(o.id);
    if (isMobile()) closeSheets();
  },

  recolor: () => runTool('recolor'),

  toCurved() {
    const d = doc();
    const o = selected()[0];
    if (!o || o.type !== 'text') return;
    d.change('Bend into a circle', () => {
      const f = d.find(o.id);
      const b = box(o, W(), H());
      const n = { id: o.id, type: 'curvedText', text: o.text.replace(/\n/g, ' '), font: o.font, size: o.size, ls: Math.max(o.ls || 0, 0.08), side: 'top', radius: Math.max(b.w / Math.PI, Math.min(W(), H()) * 0.18) / W(), arc: 0, fill: o.fill, x: (b.x + b.w / 2) / W(), y: (b.y + b.h / 2) / H(), w: 0, h: 0 };
      for (const k of ['stroke', 'sw', 'opacity', 'rot']) if (o[k] !== undefined) n[k] = o[k];
      fitCurved(n, W(), H());
      f.list[f.index] = n;
    });
  },

  resizeArtboard(w, h) {
    const d = doc();
    if (!d || (w === d.artboard.width && h === d.artboard.height)) return;
    const oldW = W(), oldH = H();
    // Keep objects the same size in px and centred on the new artboard
    d.change('Artboard size', () => {
      d.artboard.width = w; d.artboard.height = h;
      const sx = oldW / w, sy = oldH / h, ox = (w - oldW) / 2 / w, oy = (h - oldH) / 2 / h;
      const remap = o => {
        if (o.type === 'group') { o.children.forEach(remap); return; }
        if (o.type === 'line') { o.x1 = o.x1 * sx + ox; o.x2 = o.x2 * sx + ox; o.y1 = o.y1 * sy + oy; o.y2 = o.y2 * sy + oy; if (o.sw) o.sw *= sx; return; }
        o.x = o.x * sx + ox; o.y = o.y * sy + oy; o.w *= sx; o.h *= sy;
        for (const k of ['sw', 'size', 'radius', 'r']) if (o[k]) o[k] *= sx;
      };
      d.objects.forEach(remap);
    });
    viewer.fit();
  },

  status: text => toastStatus(text),
  run: name => runTool(name),
  objectMenu: (x, y) => emit('objmenu', { x, y }),
});

function cleanGroups(list) {
  for (let i = list.length - 1; i >= 0; i--) {
    const o = list[i];
    if (o.type !== 'group') continue;
    cleanGroups(o.children);
    if (!o.children.length) list.splice(i, 1);
    else if (o.children.length === 1) list.splice(i, 1, o.children[0]);
  }
}

// ─── Clipboard ────────────────────────────────────────────────────────────────

let clipboard = null;
function copySelection(cut = false) {
  const d = doc();
  if (!d || !state.selection.length) return false;
  clipboard = { objs: selectedEntries().map(e => structuredClone(e.obj)), W: W(), H: H(), from: d.id };
  // also offer the artwork to other apps as SVG text
  try {
    const { svg } = sceneSVG({ artboard: d.artboard, objects: clipboard.objs }, { background: false });
    navigator.clipboard?.writeText(svg).catch(() => {});
  } catch { /* fonts may be loading */ }
  if (cut) actions.deleteSelection();
  return true;
}

function pasteObjects() {
  const d = doc();
  if (!d || !clipboard) return false;
  const ids = [];
  const k = clipboard.W / W();
  d.change('Paste', () => {
    for (const src of clipboard.objs) {
      const o = reId(structuredClone(src));
      if (clipboard.W !== W() || clipboard.H !== H()) {
        // keep the size in px on an artboard of another size
        const remap = x => {
          if (x.type === 'group') return x.children.forEach(remap);
          if (x.type === 'line') { x.x1 *= k; x.x2 *= k; x.y1 *= clipboard.H / H(); x.y2 *= clipboard.H / H(); return; }
          x.x *= k; x.w *= k; x.y *= clipboard.H / H(); x.h *= clipboard.H / H();
          for (const key of ['sw', 'size', 'radius', 'r']) if (x[key]) x[key] *= k;
        };
        remap(o);
      }
      const same = clipboard.from === d.id && d.objects.some(x => Math.abs(aabb(x, W(), H()).x - aabb(o, W(), H()).x) < 0.5);
      if (same) moveBy(o, 20 / W(), 20 / H());
      d.objects.push(o);
      ids.push(o.id);
    }
  });
  clipboard.objs = clipboard.objs.map(o => { const c = structuredClone(o); if (clipboard.from === d.id) moveBy(c, 20 / W(), 20 / H()); return c; });
  select(ids);
  return true;
}

async function pasteSvgText(text) {
  const d = doc();
  let data;
  try { data = ops.importSVG(text); } catch { return false; }
  if (!data.objects.length) return false;
  await ops.finishImportedText(data.objects, data.artboard.width, data.artboard.height);
  // fit the pasted artwork into 60 % of the artboard, centred
  const tmp = new LogoDoc('tmp', data);
  const b = unionBounds(tmp.objects, data.artboard.width, data.artboard.height);
  const k = Math.min((W() * 0.6) / Math.max(b.w, 1), (H() * 0.6) / Math.max(b.h, 1));
  const g = { id: uid(), type: 'group', name: t('Pasted SVG'), children: [] };
  const conv = o => {
    if (o.type === 'group') return o.children.forEach(conv);
    const sx = data.artboard.width / W(), sy = data.artboard.height / H();
    const px = (x, y) => [((x * data.artboard.width - b.x) * k + (W() - b.w * k) / 2) / W(), ((y * data.artboard.height - b.y) * k + (H() - b.h * k) / 2) / H()];
    if (o.type === 'line') { [o.x1, o.y1] = px(o.x1, o.y1); [o.x2, o.y2] = px(o.x2, o.y2); if (o.sw) o.sw *= k * sx; return; }
    [o.x, o.y] = px(o.x, o.y); o.w *= k * sx; o.h *= k * sy;
    for (const key of ['sw', 'size', 'radius', 'r']) if (o[key]) o[key] *= k * sx;
  };
  tmp.objects.forEach(conv);
  g.children = tmp.objects;
  const obj = g.children.length === 1 ? g.children[0] : g;
  d.change('Paste SVG', () => d.objects.push(obj));
  select(obj.id);
  return true;
}

// ─── Tools ────────────────────────────────────────────────────────────────────

function chooseTool(name) {
  if (!state.active) return;
  viewer.finishEditing();
  if (name !== 'select') select(null);
  setTool(name);
  if (isMobile() && name !== 'select' && name !== 'hand') closeSheets();
}

async function runTool(name, arg) {
  viewer.finishEditing();
  const needsDoc = ['exportPng', 'exportSvg', 'export', 'favicon', 'variants', 'brandKit', 'mockups', 'recolor'];
  if (needsDoc.includes(name) && !state.active) {
    toast(t('Open or create a logo first. Opening one now…'));
    await openDialog();
    if (!state.active) return;
  }
  const map = {
    export: () => tools.exportTool(), exportPng: () => tools.exportTool({ format: 'png' }), exportSvg: () => tools.exportTool({ format: 'svg' }),
    favicon: tools.faviconTool, variants: tools.variantsTool, brandKit: tools.brandKitTool, mockups: tools.mockupTool,
    newDoc: tools.newDocTool, templates: tools.templateTool, monogram: tools.monogramTool, emblem: tools.emblemTool,
    vectorize: tools.vectorizeTool, recolor: tools.recolorTool,
  };
  try { await map[name]?.(arg); } catch (err) {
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

function menus() {
  return [
    ['File', [
      { label: 'New logo…', icon: 'filePlus', key: 'Mod+Alt+N', action: () => runTool('newDoc') },
      { label: 'New from template…', icon: 'template', action: () => runTool('templates') },
      { label: 'Monogram Maker…', icon: 'monogram', action: () => runTool('monogram') },
      { label: 'Curved Text Emblem…', icon: 'emblem', action: () => runTool('emblem') },
      { label: 'Picture to shapes…', icon: 'vectorize', action: () => runTool('vectorize') },
      '-',
      { label: 'Open SVG…', icon: 'open', key: 'Mod+O', action: openDialog },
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
      { label: 'Paste', key: 'Mod+V', action: pasteObjects, disabled: () => !clipboard || noDoc() },
      { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: actions.duplicate, disabled: noSel },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: actions.deleteSelection, disabled: noSel },
      '-',
      { label: 'Select all', icon: 'selectAll', key: 'Mod+A', action: selectAll, disabled: noDoc },
      { label: 'Find icons…', icon: 'search', key: 'Mod+F', action: () => sidebar.focusSearch(), disabled: noDoc },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Actual size', key: 'Mod+0', action: () => viewer.zoomTo(1), disabled: noDoc },
      { label: 'Fit artboard', icon: 'fitPage', key: 'Mod+1', action: () => viewer.fit(), disabled: noDoc, checked: () => viewer.mode === 'fit' },
      '-',
      { label: 'Grid', icon: 'grid', key: "Mod+'", action: () => viewer.toggleGrid(), checked: () => viewer.grid, disabled: noDoc },
      { label: 'Safe zone', icon: 'safe', key: 'Mod+Shift+\'', action: () => viewer.toggleSafe(), checked: () => viewer.safe, disabled: noDoc },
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
      { label: 'Text', icon: 'text', key: 'T', action: () => chooseTool('text'), disabled: noDoc },
      { label: 'Curved text', icon: 'curvedText', key: 'C', action: () => chooseTool('curvedText'), disabled: noDoc },
      '-',
      { label: 'Rectangle', icon: 'rect', key: 'R', action: () => chooseTool('rect'), disabled: noDoc },
      { label: 'Ellipse', icon: 'ellipse', key: 'O', action: () => chooseTool('circle'), disabled: noDoc },
      { label: 'Polygon', icon: 'polygon', key: 'Y', action: () => chooseTool('polygon'), disabled: noDoc },
      { label: 'Star', icon: 'star', key: 'S', action: () => chooseTool('star'), disabled: noDoc },
      { label: 'Line', icon: 'line', key: 'L', action: () => chooseTool('line'), disabled: noDoc },
      { label: 'Pen', icon: 'pen', key: 'P', action: () => chooseTool('pen'), disabled: noDoc },
      '-',
      { label: 'Icon…', icon: 'symbol', key: 'I', action: () => sidebar.focusSearch(), disabled: noDoc },
      { label: 'Template…', icon: 'template', action: () => { sidebar.show('templates'); if (isMobile()) document.body.classList.add('side-open'); }, disabled: noDoc },
      { label: 'SVG artwork…', icon: 'image', action: insertSvgFile, disabled: noDoc },
      { label: 'Picture as shapes…', icon: 'vectorize', action: () => runTool('vectorize'), disabled: noDoc },
    ]],
    ['Object', [
      { label: 'Group', icon: 'group', key: 'Mod+G', action: actions.group, disabled: () => selectedEntries().length < 2 },
      { label: 'Ungroup', icon: 'ungroup', key: 'Mod+Shift+G', action: actions.ungroup, disabled: () => !selected().some(o => o.type === 'group') },
      '-',
      { label: 'Bring to front', icon: 'bringFront', key: 'Mod+Shift+]', action: () => actions.arrange('front'), disabled: noSel },
      { label: 'Bring forward', icon: 'bringForward', key: 'Mod+]', action: () => actions.arrange('forward'), disabled: noSel },
      { label: 'Send backward', icon: 'sendBackward', key: 'Mod+[', action: () => actions.arrange('backward'), disabled: noSel },
      { label: 'Send to back', icon: 'sendBack', key: 'Mod+Shift+[', action: () => actions.arrange('back'), disabled: noSel },
      '-',
      { label: 'Align', icon: 'alignCH', disabled: noSel, submenu: [
        { label: 'Left', icon: 'alignL', action: () => actions.align('left') },
        { label: 'Centre', icon: 'alignCH', action: () => actions.align('hcenter') },
        { label: 'Right', icon: 'alignR', action: () => actions.align('right') },
        '-',
        { label: 'Top', icon: 'alignT', action: () => actions.align('top') },
        { label: 'Middle', icon: 'alignCV', action: () => actions.align('vcenter') },
        { label: 'Bottom', icon: 'alignB', action: () => actions.align('bottom') },
        '-',
        { label: 'Distribute horizontally', icon: 'distH', action: () => actions.distribute('x'), disabled: () => selected().length < 3 },
        { label: 'Distribute vertically', icon: 'distV', action: () => actions.distribute('y'), disabled: () => selected().length < 3 },
      ] },
      { label: 'Flip horizontally', icon: 'flipH', key: 'Shift+H', action: () => actions.flip('x'), disabled: noSel },
      { label: 'Flip vertically', icon: 'flipV', key: 'Shift+V', action: () => actions.flip('y'), disabled: noSel },
      '-',
      { label: 'Combine shapes', icon: 'unite', disabled: () => selectedEntries().length < 2, submenu: combineItems() },
      { label: 'Split into parts', icon: 'split', action: actions.splitParts, disabled: () => !canSplit() },
      { label: 'Edit points', icon: 'nodes', key: 'Enter', action: actions.editPoints, disabled: () => !canEditPoints() },
      { label: 'Outline stroke', icon: 'strokeShape', action: actions.strokeToShape, disabled: () => !selected().some(hasStroke) },
      { label: 'Convert to path', icon: 'toPath', action: actions.toPath, disabled: () => !selected().some(o => o.type !== 'group' && o.type !== 'path') },
      { label: 'Outline all text', icon: 'outlineText', key: 'Mod+Shift+O', action: () => actions.outlineText(), disabled: noDoc },
      '-',
      { label: 'Recolour logo…', icon: 'recolor', action: actions.recolor, disabled: noDoc },
      '-',
      { label: 'Lock', icon: 'lock', key: 'Mod+L', action: () => toggleSel('locked'), disabled: noSel },
      { label: 'Hide', icon: 'eyeOff', key: 'Mod+Shift+H', action: () => toggleSel('hidden'), disabled: noSel },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Logo Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}

const hasStroke = o => (o.type === 'group' ? o.children.some(hasStroke) : !!o.stroke && o.sw > 0);
const canEditPoints = () => { const s = selected(); return s.length === 1 && !['group', 'text', 'curvedText'].includes(s[0].type) && !s[0].locked; };
const canSplit = () => { const s = selected(); return s.length === 1 && s[0].type !== 'group' && s[0].type !== 'line'; };
function combineItems() {
  return [
    { label: 'Join', icon: 'unite', action: () => actions.combine('unite') },
    { label: 'Cut out', icon: 'subtract', action: () => actions.combine('subtract') },
    { label: 'Keep the overlap', icon: 'intersect', action: () => actions.combine('intersect') },
    { label: 'Remove the overlap', icon: 'exclude', action: () => actions.combine('exclude') },
  ];
}

function toggleSel(prop) {
  for (const id of [...state.selection]) actions.toggleProp(id, prop);
}

function selectAll() {
  if (!state.active) return;
  setTool('select');
  select(state.active.objects.filter(o => !o.hidden && !o.locked).map(o => o.id));
}

async function insertSvgFile() {
  const [f] = await pick({ accept: 'image/svg+xml,.svg' });
  if (!f) return;
  if (!(await pasteSvgText(await f.text()))) toast(t('"{name}" is not an SVG file.', { name: f.name }), { kind: 'error' });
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

const shapeTools = ['rect', 'circle', 'polygon', 'star', 'line'];
let lastShape = prefs('lastShape') || 'rect';
const SHAPE_ICON = { rect: 'rect', circle: 'ellipse', polygon: 'polygon', star: 'star', line: 'line' };

const TOOLBAR = [
  { id: 'sidebar', icon: 'panelLeft', tip: 'Sidebar', run: () => toggleSidebar(), mobile: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'open', icon: 'open', tip: 'Open SVG', key: 'Mod+O', run: openDialog, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: save },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { tool: 'select', icon: 'select', tip: 'Select', key: 'V' },
  { tool: 'hand', icon: 'hand', tip: 'Hand', key: 'H' },
  '|',
  { tool: 'shape', icon: 'rect', tip: 'Shapes', key: 'R', menu: () => [
    { label: 'Rectangle', icon: 'rect', key: 'R', action: () => pickShape('rect'), checked: () => lastShape === 'rect' },
    { label: 'Ellipse', icon: 'ellipse', key: 'O', action: () => pickShape('circle'), checked: () => lastShape === 'circle' },
    { label: 'Polygon', icon: 'polygon', key: 'Y', action: () => pickShape('polygon'), checked: () => lastShape === 'polygon' },
    { label: 'Star', icon: 'star', key: 'S', action: () => pickShape('star'), checked: () => lastShape === 'star' },
    { label: 'Line', icon: 'line', key: 'L', action: () => pickShape('line'), checked: () => lastShape === 'line' },
  ] },
  { tool: 'pen', icon: 'pen', tip: 'Pen', key: 'P' },
  { tool: 'text', icon: 'text', tip: 'Text', key: 'T', label: 'Text' },
  { tool: 'curvedText', icon: 'curvedText', tip: 'Curved text', key: 'C' },
  { id: 'icons', icon: 'symbol', tip: 'Icons', key: 'I', run: () => sidebar.focusSearch(), label: 'Icons' },
  '|',
  { id: 'group', icon: 'group', tip: 'Group', key: 'Mod+G', run: () => actions.group() },
  { id: 'align', icon: 'alignCH', tip: 'Align', menu: () => menus().find(m => m[0] === 'Object')[1].find(i => i.label === 'Align').submenu },
  { id: 'combine', icon: 'unite', tip: 'Combine shapes', menu: () => combineItems() },
  { id: 'grid', icon: 'grid', tip: 'Grid', key: "Mod+'", run: () => { viewer.toggleGrid(); updateToolbar(); } },
  '~',
  { id: 'templates', icon: 'template', tip: 'Templates', run: () => { sidebar.show('templates'); if (isMobile()) document.body.classList.add('side-open'); updateToolbar(); }, label: 'Templates' },
  { id: 'mockups', icon: 'mockup', tip: 'See the logo on products', run: () => runTool('mockups'), label: 'Mockups' },
  { id: 'export', icon: 'exportFile', tip: 'Export', key: 'Mod+E', run: () => runTool('export'), label: 'Export' },
  { id: 'kit', icon: 'zip', tip: 'Brand kit', menu: () => menus()[0][1].find(i => i.label === 'Export').submenu, label: 'Brand kit' },
  { id: 'inspector', icon: 'panelRight', tip: 'Properties panel', key: 'F6', run: toggleInspector },
];

function pickShape(name) { lastShape = name; prefs('lastShape', name); chooseTool(name); }

function buildToolbar() {
  const bar = $('#toolbar');
  const nodes = [];
  for (const item of TOOLBAR) {
    if (item === '|') { nodes.push(el('div.tb-sep')); continue; }
    if (item === '~') { nodes.push(el('div.grow')); continue; }
    if (item === '|m') { nodes.push(el('div.tb-sep.m-only.m-first')); continue; }
    const b = el('button.tb-btn', { 'data-tip': item.tip, 'data-key': item.key || null, dataset: { id: item.id || '', tool: item.tool || '' } });
    b.innerHTML = icon(item.tool === 'shape' ? SHAPE_ICON[lastShape] : item.icon, 20);
    if (item.mobile) b.classList.add('m-only');
    else if (item.id === 'inspector') b.classList.add('d-only');
    if (item.label) { b.classList.add('labeled'); b.append(el('span.tb-label', t(item.label))); }
    if (item.menu) {
      b.classList.add('has-menu');
      b.append(el('span.tb-caret', { html: icon('chevronDown', 10) }));
      b.dataset.menuTrigger = '';
    }
    b.addEventListener('click', e => {
      if (!state.active && !item.always) return;
      if (item.menu && (item.id || e.target.closest('.tb-caret'))) {
        const r = b.getBoundingClientRect();
        showMenu(item.menu(), r.left, r.bottom + 4);
        return;
      }
      if (item.tool === 'shape') { chooseTool(shapeTools.includes(state.tool) ? 'select' : lastShape); return; }
      if (item.tool) chooseTool(item.tool === state.tool && item.tool !== 'select' ? 'select' : item.tool);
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
    const tool = b.dataset.tool, id = b.dataset.id;
    b.disabled = !d && id !== 'open' && id !== 'sidebar' && id !== 'inspector';
    if (tool) {
      const active = tool === 'shape' ? shapeTools.includes(state.tool) : state.tool === tool;
      b.classList.toggle('on', active);
      b.setAttribute('aria-pressed', String(active));
      if (tool === 'shape') { const svg = b.querySelector('svg'); const want = SHAPE_ICON[shapeTools.includes(state.tool) ? state.tool : lastShape]; if (svg && b.dataset.icon !== want) { svg.outerHTML = icon(want, 20); b.dataset.icon = want; } }
    }
    if (id === 'undo') b.disabled = !d?.canUndo;
    if (id === 'redo') b.disabled = !d?.canRedo;
    if (id === 'group' || id === 'combine') b.disabled = !d || selectedEntries().length < 2;
    if (id === 'grid') b.classList.toggle('on', viewer.grid);
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? document.body.classList.contains('insp-open') : !document.body.classList.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', document.body.classList.contains('side-open'));
  }
}

on('tool', tool => { if (shapeTools.includes(tool)) { lastShape = tool; prefs('lastShape', tool); } updateToolbar(); });
on('selection', () => { updateToolbar(); renderStatus(); });
on('layout', () => { if (viewer.mode === 'fit') viewer.fit(); });
on('zoom', () => renderZoom());

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const bar = $('#statusbar');
  const zoomSel = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' });
  zoomSel.addEventListener('click', () => {
    const r = zoomSel.getBoundingClientRect();
    showMenu([
      { label: 'Fit artboard', icon: 'fitPage', action: () => viewer.fit(), checked: viewer.mode === 'fit' },
      '-',
      ...[0.25, 0.5, 1, 2, 4, 8].map(z => ({ label: `${Math.round(z * 100)} %`, raw: true, action: () => viewer.zoomTo(z), checked: viewer.mode === 'custom' && Math.abs(viewer.zoom - z) < 0.01 })),
    ], r.left, r.top - 8 - 250);
  });
  bar.replaceChildren(
    el('div.sb-group.sb-info', { id: 'sbInfo' }),
    el('div.sb-msg', { id: 'statusMsg' }),
    el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group',
      el('button.icon-btn.sm', { id: 'gridBtn', 'data-tip': 'Grid', 'data-key': "Mod+'", html: icon('grid', 15), onclick: () => { viewer.toggleGrid(); renderStatus(); updateToolbar(); } }),
      el('button.icon-btn.sm', { id: 'safeBtn', 'data-tip': 'Safe zone', html: icon('safe', 15), onclick: () => { viewer.toggleSafe(); renderStatus(); } }),
      el('div.tb-sep'),
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', html: icon('zoomOut', 16), onclick: () => viewer.zoomStep(-1) }),
      zoomSel,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', html: icon('zoomIn', 16), onclick: () => viewer.zoomStep(1) }),
      el('button.icon-btn.sm', { id: 'fitP', 'data-tip': 'Fit artboard', 'data-key': 'Mod+1', html: icon('fitPage', 16), onclick: () => viewer.fit() })),
  );
}

function renderStatus() {
  const d = state.active;
  document.body.classList.toggle('no-doc', !d);
  const info = $('#sbInfo');
  if (!info) return;
  if (!d) { info.textContent = ''; return; }
  const sel = selected();
  const ab = `${d.artboard.width} × ${d.artboard.height} px`;
  if (!sel.length) info.textContent = `${t('Artboard')} ${ab} · ${t('{n} objects', { n: d.objects.length })}`;
  else {
    const b = sel.length === 1 && sel[0].type !== 'group' && sel[0].type !== 'line' ? box(sel[0], W(), H()) : unionBounds(sel, W(), H());
    info.textContent = `${sel.length === 1 ? t(describe(sel[0])) : t('{n} objects', { n: sel.length })} · ${Math.round(b.w)} × ${Math.round(b.h)} px`;
  }
  $('#gridBtn')?.classList.toggle('on', viewer.grid);
  $('#safeBtn')?.classList.toggle('on', viewer.safe);
  renderZoom();
}

function renderZoom() {
  const z = $('#zoomVal');
  if (z) z.textContent = state.active ? `${Math.round(viewer.zoom * 100)} %` : '';
}

on('objmenu', ({ x, y }) => {
  const sel = selected();
  if (!sel.length) return;
  const single = sel.length === 1 ? sel[0] : null;
  showMenu([
    single && (single.type === 'text' || single.type === 'curvedText') ? { label: 'Edit text', icon: 'editText', action: () => viewer.startEditing(single.id) } : null,
    { label: 'Cut', key: 'Mod+X', action: () => copySelection(true) },
    { label: 'Copy', icon: 'copy', key: 'Mod+C', action: () => copySelection() },
    { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: actions.duplicate },
    '-',
    sel.length > 1 ? { label: 'Combine shapes', icon: 'unite', submenu: combineItems() } : null,
    canEditPoints() ? { label: 'Edit points', icon: 'nodes', key: 'Enter', action: actions.editPoints } : null,
    sel.length > 1 ? { label: 'Group', icon: 'group', key: 'Mod+G', action: actions.group } : null,
    single?.type === 'group' ? { label: 'Ungroup', icon: 'ungroup', key: 'Mod+Shift+G', action: actions.ungroup } : null,
    { label: 'Bring to front', icon: 'bringFront', action: () => actions.arrange('front') },
    { label: 'Send to back', icon: 'sendBack', action: () => actions.arrange('back') },
    { label: 'Flip horizontally', icon: 'flipH', action: () => actions.flip('x') },
    { label: 'Flip vertically', icon: 'flipV', action: () => actions.flip('y') },
    '-',
    single && single.type !== 'group' && single.type !== 'path' ? { label: 'Convert to path', icon: 'toPath', action: actions.toPath } : null,
    { label: single?.locked ? 'Unlock' : 'Lock', icon: single?.locked ? 'unlock' : 'lock', key: 'Mod+L', action: () => toggleSel('locked') },
    '-',
    { label: 'Delete', icon: 'trash', key: 'Delete', action: actions.deleteSelection },
  ].filter(Boolean), x, y);
});

on('canvasmenu', ({ x, y }) => {
  showMenu([
    { label: 'Paste', key: 'Mod+V', action: pasteObjects, disabled: !clipboard },
    { label: 'Select all', icon: 'selectAll', key: 'Mod+A', action: selectAll },
    '-',
    { label: 'Grid', icon: 'grid', checked: viewer.grid, action: () => { viewer.toggleGrid(); renderStatus(); } },
    { label: 'Safe zone', icon: 'safe', checked: viewer.safe, action: () => { viewer.toggleSafe(); renderStatus(); } },
    { label: 'Fit artboard', icon: 'fitPage', key: 'Mod+1', action: () => viewer.fit() },
    '-',
    { label: 'Export image…', icon: 'png', key: 'Mod+E', action: () => runTool('export') },
  ], x, y);
});

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'layers');
    document.body.classList.toggle('side-open', open);
    updateToolbar();
    return;
  }
  if (document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab || 'layers'); else sidebar.show(null);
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
    ['Tools', [['V', 'Select'], ['H', 'Hand (or hold Space)'], ['R', 'Rectangle'], ['O', 'Ellipse'], ['Y', 'Polygon'], ['S', 'Star'], ['L', 'Line'], ['P', 'Pen'], ['T', 'Text'], ['C', 'Curved text'], ['I', 'Icons'], ['Escape', 'Back to Select']]],
    ['Editing', [['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo'], ['Enter', 'Edit points or text'], ['Mod+C', 'Copy'], ['Mod+V', 'Paste'], ['Mod+D', 'Duplicate'], ['Delete', 'Delete selection'], ['Mod+A', 'Select all'], ['Mod+G', 'Group'], ['Mod+Shift+G', 'Ungroup'], ['Mod+]', 'Bring forward'], ['Mod+[', 'Send backward'], ['←↑→↓', 'Nudge (Shift: 10 px)'], ['Shift', 'Keep proportions / snap angles while dragging'], ['Alt', 'Drag a copy / resize from the centre']]],
    ['Document', [['Mod+Alt+N', 'New logo'], ['Mod+O', 'Open SVG'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as'], ['Mod+E', 'Export image'], ['Mod+Shift+O', 'Outline all text'], ['Mod+=', 'Zoom in'], ['Mod+-', 'Zoom out'], ['Mod+0', 'Actual size'], ['Mod+1', 'Fit artboard'], ["Mod+'", 'Grid'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({
    title: 'Keyboard shortcuts', width: 760, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', k.includes('+') || k.length <= 6 ? keyLabel(k) : t(k))), el('dd', t(d))]))))),
  });
}

function showAbout() {
  dialog({
    title: 'About Logo Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }),
      el('h2', APP),
      el('p', t('A logo editor that runs entirely in your browser. Your logos are designed, edited and exported on this computer and are never uploaded anywhere.')),
      el('p.muted', t('Built with opentype.js, fflate, Phosphor Icons and fonts under the SIL Open Font License. Works offline once loaded.'))),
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
    try {
      await ops.prepare(d);
      const { svg } = sceneSVG(d, { width: 240, height: 240, padding: 0.06 });
      recent.setThumb(d.recentId, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, d.objects.length);
    } catch { /* ignore */ }
  }, delay));
}

async function renderStartIfVisible() {
  recentCache = await recent.list();
  if (!state.active) renderStart();
}

async function renderStart() {
  const lost = await keeper.list();
  recentCache = await recent.list();
  const start = $('#start');
  if (state.active) return;
  const card = (ic, title, desc, fn, id) => el('button.start-card', { onclick: fn, dataset: { task: id } },
    el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const recentEls = recentCache.slice(0, 12).map(r => el('button.recent', { title: r.name, onclick: () => openRecent(r) },
    el('div.recent-thumb.checker', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('symbol', 32) })),
    el('div.recent-name', r.name),
    el('div.recent-meta', new Date(r.date).toLocaleDateString()),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await recent.forget(r.id); renderStart(); } })));
  start.replaceChildren(el('div.start-inner',
    el('div.start-hero',
      el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }),
      el('div', el('h1', APP), el('p', t('Design logos, monograms, badges and favicons. Everything happens on your computer; nothing is uploaded.')))),
    el('div.start-drop', { id: 'startDrop' },
      el('div', { html: icon('open', 34) }),
      el('div.sd-title', t('Drop an SVG or a picture of a logo here')),
      el('div.sd-sub', t('or')),
      el('div.row.center',
        el('button.btn.primary.lg', { onclick: () => runTool('newDoc') }, t('New logo…')),
        el('button.btn.lg', { onclick: openDialog }, t('Open SVG…'))),
      el('div.sd-keys', `${keyLabel('Mod+Alt+N')} · ${keyLabel('Mod+O')}`)),
    keeper.section(lost, { t, title: 'Unsaved logos from your last visit', open: openUnsaved, refresh: renderStart, icon: icon('symbol', 32), close: icon('close', 12) }),
    el('div.start-grid',
      card('template', 'New from template', 'Wordmarks, monograms, badges and icon + text layouts', () => runTool('templates'), 'templates'),
      card('open', 'Edit existing SVG', 'Import an SVG and change its shapes, colours and text', openDialog, 'svg'),
      card('monogram', 'Monogram Maker', 'Your initials in a circle, hexagon, shield and more', () => runTool('monogram'), 'monogram'),
      card('vectorize', 'Picture to shapes', 'Turn a PNG, JPG or sketch into a sharp logo you can edit', () => runTool('vectorize'), 'vectorize'),
      card('emblem', 'Curved Text Emblem', 'Round stamps and badges with text along the circle', () => runTool('emblem'), 'emblem'),
      card('favicon', 'Favicon & app icon pack', '.ico plus 16, 32, 180, 192 and 512 px PNGs in one ZIP', () => runTool('favicon'), 'favicon'),
      card('variants', 'Brand colour variants', 'Full colour, pure white and pure black versions', () => runTool('variants'), 'variants'),
      card('mockup', 'Mockups', 'Your logo on business cards, a shirt, a shop sign and more', () => runTool('mockups'), 'mockups')),
    el('p.start-privacy', el('span', { html: icon('shield', 15) }), el('strong', t('Offline · private')), el('span.sep', '·'), t('Your logos never leave this device: no upload, no account, works offline.'), checkNote()),
    recentEls.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent logos')), el('div.grow'),
      el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentEls)) : null,
  ));
}

// ─── Drag and drop ────────────────────────────────────────────────────────────

(() => {
  let depth = 0;
  const hint = $('#dropHint');
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  const isIcon = e => [...(e.dataTransfer?.types || [])].includes('text/x-logo-icon');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); hint.firstChild.textContent = state.active ? t('Drop to open in a new tab') : t('Drop to open'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e) || isIcon(e)) { e.preventDefault(); if (isIcon(e)) e.dataTransfer.dropEffect = 'copy'; } });
  addEventListener('drop', async e => {
    if (isIcon(e)) {
      e.preventDefault();
      const name = e.dataTransfer.getData('text/x-logo-icon');
      const sym = await symbolByName(name);
      if (sym && state.active && e.target.closest?.('#viewer')) actions.addIcon(sym, viewer.toArt(e.clientX, e.clientY));
      else if (sym) actions.addIcon(sym);
      return;
    }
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
let nudgeTimer = 0, nudgeBefore = null;

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const k = e.key.toLowerCase();
  const typing = isTyping(e.target);
  if (document.querySelector('.backdrop.show')) return;

  if (mod && !e.altKey) {
    const handled = {
      o: () => (e.shiftKey ? state.active && actions.outlineText() : openDialog()),
      s: () => (e.shiftKey ? saveAs() : save()),
      e: () => runTool('export'),
      f: () => state.active && sidebar.focusSearch(),
      '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1),
      0: () => viewer.zoomTo(1), 1: () => viewer.fit(),
      "'": () => (e.shiftKey ? viewer.toggleSafe() : viewer.toggleGrid()), '"': () => viewer.toggleSafe(),
      w: () => isMac && state.active && closeDoc(state.active),
    }[k];
    if (handled && !(typing && ['=', '+', '-', '0', '1', "'"].includes(k))) { e.preventDefault(); handled(); renderStatus(); updateToolbar(); return; }
    if (typing) return;
    if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (k === 'y') { e.preventDefault(); redo(); return; }
    if (!state.active) return;
    if (k === 'd') { e.preventDefault(); actions.duplicate(); return; }
    if (k === 'a') { e.preventDefault(); if (viewer.nodes) viewer.nodes.selectAll(); else selectAll(); return; }
    if (k === 'g') { e.preventDefault(); e.shiftKey ? actions.ungroup() : actions.group(); return; }
    if (k === 'l') { e.preventDefault(); toggleSel('locked'); return; }
    if (k === 'h' && e.shiftKey) { e.preventDefault(); toggleSel('hidden'); return; }
    if (e.code === 'BracketRight') { e.preventDefault(); actions.arrange(e.shiftKey ? 'front' : 'forward'); return; }
    if (e.code === 'BracketLeft') { e.preventDefault(); actions.arrange(e.shiftKey ? 'back' : 'backward'); return; }
    if (k === 'c' && state.selection.length) { e.preventDefault(); copySelection(); return; }
    if (k === 'x' && state.selection.length) { e.preventDefault(); copySelection(true); return; }
    return;
  }
  if (mod && e.altKey && (k === 'n' || e.code === 'KeyN')) { e.preventDefault(); runTool('newDoc'); return; }
  if (e.key === 'F4') { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (!isMac && e.ctrlKey && e.key === 'F4' && state.active) { e.preventDefault(); closeDoc(state.active); return; }
  if (typing || !state.active) { if (e.key === '?' && !typing) showShortcuts(); return; }

  if (viewer.nodes && !e.altKey) {
    const n = viewer.nodes;
    if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); viewer.endNodes(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); n.remove(); return; }
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const s = e.shiftKey ? 10 : 1;
      n.nudge(e.key === 'ArrowLeft' ? -s : e.key === 'ArrowRight' ? s : 0, e.key === 'ArrowUp' ? -s : e.key === 'ArrowDown' ? s : 0);
      return;
    }
  }
  if (e.key === 'Escape') {
    if (viewer.pen) { viewer.finishPen(); setTool('select'); return; }
    if (state.tool !== 'select') setTool('select'); else select(null);
    return;
  }
  if (e.key === 'Enter') {
    if (viewer.pen) { e.preventDefault(); viewer.finishPen(); return; }
    const s = selected();
    if (s.length === 1 && (s[0].type === 'text' || s[0].type === 'curvedText')) { e.preventDefault(); viewer.startEditing(s[0].id); }
    else if (s.length === 1 && s[0].type === 'path' && !s[0].locked) { e.preventDefault(); actions.editPoints(); }
    return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && state.selection.length) { e.preventDefault(); actions.deleteSelection(); return; }
  if (e.key.startsWith('Arrow') && state.selection.length) {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const dx = (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0) / W();
    const dy = (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0) / H();
    clearTimeout(nudgeTimer);
    if (!nudgeBefore) nudgeBefore = state.active.snapshot();
    for (const o of selected()) if (!o.locked) moveBy(o, dx, dy);
    viewer.render();
    emit('objchange');
    nudgeTimer = setTimeout(() => { state.active.commitFrom('Move', nudgeBefore); nudgeBefore = null; }, 400);
    return;
  }
  if (e.key === ' ' && !viewer.spaceDown) { e.preventDefault(); viewer.spaceDown = true; viewer.root.classList.add('space-pan'); return; }
  if (e.key === '?') { showShortcuts(); return; }
  if (e.altKey) return;
  if (e.shiftKey && k === 'h') { actions.flip('x'); return; }
  if (e.shiftKey && k === 'v') { actions.flip('y'); return; }
  if (e.shiftKey) return;
  const toolKeys = { v: 'select', h: 'hand', r: 'rect', o: 'circle', e: 'circle', y: 'polygon', s: 'star', l: 'line', p: 'pen', t: 'text', c: 'curvedText' };
  if (k === 'i') { e.preventDefault(); sidebar.focusSearch(); return; }
  if (toolKeys[k]) { e.preventDefault(); chooseTool(toolKeys[k]); }
});

document.addEventListener('keyup', e => {
  if (e.key === ' ') { viewer.spaceDown = false; viewer.root.classList.remove('space-pan'); }
});

document.addEventListener('paste', async e => {
  if (isTyping(e.target) || !state.active) return;
  const text = e.clipboardData?.getData('text/plain') || '';
  const files = [...(e.clipboardData?.files || [])], svgFile = files.find(f => f.type === 'image/svg+xml'), picture = files.find(isPicture);
  if (picture && !text) { e.preventDefault(); runTool('vectorize', picture); return; }
  // our own objects first: the system clipboard holds the same artwork as SVG
  if (clipboard && (!text || text.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'))) { e.preventDefault(); pasteObjects(); return; }
  if (svgFile) { e.preventDefault(); await pasteSvgText(await svgFile.text()); return; }
  if (/<svg[\s>]/i.test(text)) { e.preventDefault(); if (await pasteSvgText(text)) return; }
  if (text.trim()) {
    e.preventDefault();
    const d = state.active;
    const { fitText } = await import('./text.js');
    const o = { id: uid(), type: 'text', text: text.trim().slice(0, 500), font: state.opts.text.font, size: state.opts.text.size, ls: 0, lh: 1.2, align: 'center', fill: state.opts.text.fill, x: 0.5, y: 0.5, w: 0, h: 0 };
    await ensureFonts([o.font]);
    fitText(o, W(), H());
    o.x = 0.5 - o.w / 2; o.y = 0.5 - o.h / 2;
    d.change('Paste text', () => d.objects.push(o));
    select(o.id);
  }
});

addEventListener('beforeunload', e => {
  if (state.docs.some(d => d.dirty)) { e.preventDefault(); e.returnValue = ''; }
});

// ─── Installed app: open files from the OS ────────────────────────────────────

if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async params => {
    for (const handle of params.files || []) {
      await openFiles([await handle.getFile()], [handle]);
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
  if (e.target.closest('.layer') && !e.target.closest('button')) setTimeout(closeSheets, 150);
});
buildStatus();
activate(null);
ensureFonts([state.opts.text.font, state.opts.curvedText.font]).catch(() => {});
on('fonts', () => renderStatus());

// Expose for debugging and tests
window.logoStudio = { keeper, state, app, viewer, sidebar, inspector, actions, openText, save, ops, tools, newDoc, undo, redo, setTool, select };

// The window itself never scrolls
document.addEventListener('scroll', () => {
  for (const n of [document.documentElement, document.body]) if (n.scrollTop || n.scrollLeft) { n.scrollTop = 0; n.scrollLeft = 0; }
}, true);

void refit;

// ─── Export button (shared title-bar button; Save as PDF and Print in every app) ───
function exportItems() {
  return [
        { label: 'Export image…', icon: 'png', key: 'Mod+E', action: () => runTool('export') },
        { label: 'Transparent PNG…', icon: 'png', action: () => runTool('exportPng') },
        { label: 'SVG file…', icon: 'exportFile', action: () => runTool('exportSvg') },
        '-',
        { label: 'Favicon & app icon pack…', icon: 'favicon', action: () => runTool('favicon') },
        { label: 'Brand colour variants…', icon: 'variants', action: () => runTool('variants') },
        { label: 'Brand kit…', icon: 'zip', action: () => runTool('brandKit') },
        '-',
        { label: 'Mockups…', icon: 'mockup', action: () => runTool('mockups') },];
}
registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {
    png: async () => { const d = state.active; return { bytes: await ops.rasterize(d, { ...ops.fitSize(d, 2000), format: 'png' }), name: `${tools.stem(d.name)}.png` }; },
    svg: () => { const d = state.active; return { data: sceneSVG(d, { liveText: false, title: tools.stem(d.name) }).svg, name: `${tools.stem(d.name)}.svg` }; },
  },
  enabled: () => !!state.active,
  items: exportItems,
  pages: async () => {
    const doc = state.active;
    const { width, height } = ops.fitSize(doc, 2400);
    const bytes = await ops.rasterize(doc, { width, height, format: 'png' });
    return { name: doc.name, images: [{ blob: new Blob([bytes], { type: 'image/png' }) }] };
  },
});

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
registerEntry({ active: () => state.active, noFile: ['templates'], tasks: { open: files => openFiles(files), templates: () => runTool('templates') } });
