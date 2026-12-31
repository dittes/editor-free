// app.js
// Application shell: menus, toolbar, tabs, files, clipboard, shortcuts, start screen and the
// actions every part of the interface calls.

import { state, emit, on, setTool, prefs } from './store.js';
import { $, el, showMenu, closeMenus, toast, dialog, confirmDialog, promptDialog, progress, download, pickFiles as pick, initTooltips, keyLabel, isMac } from './ui.js';
import { icon } from './icons.js';
import { t, LANG, LANGUAGES, setLang } from './i18n.js';
import { registerExport, pdfPrintItems } from '../../shared/export.js';
import { checkLink, checkNote } from '../../shared/suite.js';
import { registerEntry } from '../../shared/entry.js';
import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';
import { MemeDoc, uid, makeText, makePanel, U } from './doc.js';
import { Viewer } from './viewer.js';
import { Sidebar } from './sidebar.js';
import { Inspector } from './inspector.js';
import * as tools from './tools.js';
import * as library from './library.js';
import { buildTemplate, byId } from './templates.js';
import { stickerSize } from './art.js';
import { readPicture, readClip, isVideo, isPicture } from './media.js';
import { renderCanvas, prepare, timing } from './render.js';
import { writeMeme, readMeme, stillBlob, movingBlob, thumb } from './files.js';
import * as recent from './recent.js';
import { askDiscard } from '../../shared/safety.js';

const APP = 'Meme Studio';
const actions = {};
const viewer = new Viewer($('#viewer'), actions);
const sidebar = new Sidebar({ rail: $('#rail'), panel: $('#sidePanel'), actions });
const inspector = new Inspector($('#inspector'), actions);
const app = { viewer, sidebar, inspector, actions, saveFile };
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

// ─── Documents and tabs ───────────────────────────────────────────────────────

const doc = () => state.active;

function activate(d) {
  if (state.active === d && d) return renderChrome();
  state.active = d;
  document.body.classList.toggle('has-doc', !!d);
  document.body.classList.toggle('no-doc', !d);
  viewer.setDoc(d);
  sidebar.setDoc(d);
  inspector.setDoc(d);
  if (state.tool !== 'select') setTool('select');
  if (!d) renderStart();
  renderChrome();
}

function renderChrome() {
  renderTabs();
  const d = state.active;
  $('#docTitle').textContent = d ? `${d.name}${d.dirty ? ' •' : ''}` : APP;
  document.title = d ? `${d.dirty ? '• ' : ''}${d.name} – ${APP}` : (window.__seoTitle ??= document.title);
  renderStatus();
  updateToolbar();
}

function renderTabs() {
  $('#tabstrip').replaceChildren(...state.docs.map(d => {
    const tab = el(`div.tab${d === state.active ? '.on' : ''}`, { role: 'tab', title: d.name },
      el('span.tab-icon', { html: icon(timing(d).dur ? 'film' : 'meme', 14) }), el('span.tab-name', d.name),
      el('button.tab-close', { 'aria-label': t('Close'), html: d.dirty ? '<span class="dot"></span>' + icon('close', 12) : icon('close', 12), onclick: e => { e.stopPropagation(); closeDoc(d); } }));
    if (d.dirty) tab.classList.add('dirty');
    tab.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('.tab-close')) activate(d); });
    tab.addEventListener('auxclick', e => { if (e.button === 1) closeDoc(d); });
    return tab;
  }), el('button.icon-btn.tab-add', { 'data-tip': 'New meme', 'data-key': 'Mod+Alt+N', 'aria-label': t('New meme'), html: icon('plus', 16), onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(newItems(), r.left, r.bottom + 4); } }));
  document.body.classList.toggle('multi-tab', state.docs.length > 1);
}

function addDoc(d) {
  // A template that was only looked at makes room for the next one
  const old = state.active;
  if (old?.untouched && !old.undoStack.length && !old.fileHandle) { state.docs.splice(state.docs.indexOf(old), 1); old.closed = true; old.release?.(); }
  state.docs.push(d);
  d.release = library.hold(d.id);
  d.addEventListener('live', () => { if (viewer.editing) { d.typing = true; library.keep(d, pack); } });      // words count before the box is closed
  d.addEventListener('change', () => {
    d.typing = false;
    if (d === state.active) renderChrome();
    if (d.dirty) library.keep(d, pack); else library.drop(d.id);
    rememberThumb(d);
  });
  d.addEventListener('saved', () => { if (d.dirty) library.keep(d, pack); else library.drop(d.id); renderChrome(); });
  activate(d);
  return d;
}

const pack = async d => ({ bytes: await writeMeme(d), thumb: await thumb(d) });

async function closeDoc(d, { force = false } = {}) {
  if (d === state.active) viewer.stopEdit();
  if (d.dirty && !force) {
    if (d !== state.active) activate(d);
    const res = await dialog({
      title: 'Save changes?', width: 440,
      body: el('p.dlg-text', t('Do you want to save the changes to "{name}" before closing?', { name: d.name })),
      buttons: [{ label: "Don't save", value: 'discard' }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Save', value: 'save', primary: true }],
    });
    if (!res) return false;
    if (res === 'save' && (!(await save()) || d.dirty)) return false;
  }
  d.closed = true;
  library.drop(d.id);
  d.release?.();
  const i = state.docs.indexOf(d);
  state.docs.splice(i, 1);
  if (state.active === d) activate(state.docs[Math.min(i, state.docs.length - 1)] || null); else renderChrome();
  d.destroy();
  return true;
}
addEventListener('beforeunload', e => { if (state.docs.some(d => d.dirty)) e.preventDefault(); });

/** Open a template in a new tab, optionally with a picture for its first panel. */
async function newFrom(id, { name } = {}) {
  const { data, assets } = await buildTemplate(id);
  const d = new MemeDoc(name || t(byId(id).name), data);
  for (const a of assets) d.assets.set(a.id, a);
  d.untouched = true;
  addDoc(d);
  if (isMobile()) closeSheets();
  return d;
}

// ─── Pictures ─────────────────────────────────────────────────────────────────

/** Read a picture, animation or video into an asset, asking for the part of a video. Null when cancelled. */
async function readAsset(file) {
  let part = null;
  if (isVideo(file)) {
    try { part = await tools.clipDialog(file); }
    catch (err) { toast(err.message, { kind: 'error', timeout: 6000 }); return null; }
    if (!part) return null;
  }
  const p = progress(part ? 'Reading the video…' : 'Opening…');
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (part) return await readClip(bytes, { name: file.name, mime: file.type, ...part, onProgress: f => p.set(f) });
    return await readPicture(bytes, { name: file.name, mime: file.type });
  } catch (err) {
    console.info('picture', err);
    toast(/\.hei[cf]$/i.test(file.name) ? t('This browser cannot read iPhone HEIC photos. Convert it to JPG in Photo Studio first.') : t('"{name}" could not be opened. The file may be damaged or in a format this browser does not know.', { name: file.name }), { kind: 'error', timeout: 7000 });
    return null;
  } finally { p.done(); }
}

const outWidth = a => Math.max(600, Math.min(2048, a.w));

function putInPanel(d, panel, a, { adopt = false } = {}) {
  d.assets.set(a.id, a);
  panel.asset = a.id; panel.zoom = 1; panel.ox = panel.oy = 0; panel.rot = 0; panel.flip = false;
  if (adopt) { d.setPictureHeight(Math.max(300, Math.min(2500, U * a.h / a.w))); d.out = outWidth(a); }
}

/** A new meme from a picture, with captions ready to type. */
async function memeFromFile(file, template = prefs('photoTemplate') || 'classic') {
  const a = await readAsset(file);
  if (!a) return null;
  const { data } = await buildTemplate(template), d = new MemeDoc(tools.stem(file.name), data);
  putInPanel(d, d.panels[0], a, { adopt: d.panels.length === 1 });
  d.dirty = true; d.savedSnap = null;
  addDoc(d);
  library.keep(d, pack);
  return d;
}

const ACCEPT = 'image/*,video/*,.meme';
async function openFile(file, { handle = null, recentId = null } = {}) {
  if (/\.meme$/i.test(file.name)) {
    const p = progress('Opening…');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const d = await readMeme(bytes, tools.stem(file.name), f => p.set(f));
      d.fileHandle = handle;
      d.recentId = recentId || uid('r');
      addDoc(d);
      recent.remember({ id: d.recentId, name: file.name, size: bytes.length, handle, bytes: handle ? null : bytes }).then(id => { d.recentId = id; rememberThumb(d, 300); });
      return d;
    } catch (err) {
      console.info('open', err);
      toast(t('"{name}" could not be opened: {msg}', { name: file.name, msg: err.message }), { kind: 'error', timeout: 7000 });
      return null;
    } finally { p.done(); }
  }
  if (!isPicture(file) && !isVideo(file)) { toast(t('"{name}" is not a picture, a video or a Meme Studio file.', { name: file.name }), { kind: 'warn', timeout: 5000 }); return null; }
  return memeFromFile(file);
}

async function openDialog() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await showOpenFilePicker({ multiple: true, types: [{ description: t('Pictures, videos and memes'), accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.svg', '.bmp'], 'video/*': ['.mp4', '.webm', '.mov'], 'application/x-meme': ['.meme'] } }] });
      for (const h of handles) await openFile(await h.getFile(), { handle: /\.meme$/i.test(h.name) ? h : null });
      return;
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  for (const f of await pick({ accept: ACCEPT, multiple: true })) await openFile(f);
}

// ─── Saving ───────────────────────────────────────────────────────────────────

async function save() {
  const d = doc();
  if (!d) return false;
  viewer.stopEdit();
  if (d.fileHandle?.createWritable) {
    try {
      const snap = d.snapshot(), bytes = await writeMeme(d), w = await d.fileHandle.createWritable();
      await w.write(bytes); await w.close();
      d.markSaved(snap);
      toast(t('Saved'), { kind: 'success', timeout: 1600 });
      return true;
    } catch (err) { if (err.name === 'AbortError') return false; console.warn(err); }
  }
  return saveAs();
}

async function saveAs() {
  const d = doc();
  if (!d) return false;
  viewer.stopEdit();
  const snap = d.snapshot(), bytes = await writeMeme(d), name = `${tools.stem(d.name)}.meme`;
  const handle = await saveFile(new Blob([bytes], { type: 'application/x-meme' }), name, { quiet: true });
  if (handle === false) return false;
  if (handle) { d.fileHandle = handle; d.name = tools.stem(handle.name); }
  d.untouched = false;
  d.markSaved(snap);
  recent.remember({ id: d.recentId || uid('r'), name, size: bytes.length, handle: handle || null, bytes: handle ? null : bytes }).then(id => { d.recentId = id; rememberThumb(d, 300); });
  if (!prefs('memeHint')) { prefs('memeHint', true); toast(t('Saved as a .meme file you can edit again. Use Export for a picture to share.'), { timeout: 6000 }); }
  return true;
}

/** Ask where to save (File System Access API) or download. Returns the handle, null after a download, or false when cancelled. */
async function saveFile(blob, name, { quiet = false } = {}) {
  const ext = name.split('.').pop().toLowerCase();
  if (window.showSaveFilePicker) {
    try {
      const handle = await showSaveFilePicker({ suggestedName: name, types: [{ description: ext.toUpperCase(), accept: { [blob.type || 'application/octet-stream']: [`.${ext}`] } }] });
      const w = await handle.createWritable();
      await w.write(blob); await w.close();
      if (quiet !== true) toast(t('Saved as {name}', { name: handle.name }), { kind: 'success' });
      return handle;
    } catch (err) { if (err.name === 'AbortError') return false; console.info('picker', err.message); }
  }
  download(blob, name);
  return null;
}

const thumbTimers = new Map();
function rememberThumb(d, delay = 2500) {
  if (!d.recentId) return;
  clearTimeout(thumbTimers.get(d.id));
  thumbTimers.set(d.id, setTimeout(async () => { if (!d.closed) recent.setThumb(d.recentId, await thumb(d), 1); }, delay));
}

// ─── Actions ──────────────────────────────────────────────────────────────────

const middle = () => { const d = doc(); return { x: U / 2, y: d.top + d.ph / 2 }; };
/** Add an object and select it. */
function add(label, o) {
  const d = doc();
  setTool('select');
  d.change(label, x => { x.objects.push(o); });
  d.select(o.id);
  if (isMobile()) closeSheets();
  return o;
}

Object.assign(actions, {
  useTemplate: id => newFrom(id),

  async useOwnTemplate(m) {
    try {
      const d = await readMeme(m.bytes, m.name);
      d.untouched = true;
      addDoc(d);
      if (isMobile()) closeSheets();
    } catch (err) { toast(t('"{name}" could not be opened: {msg}', { name: m.name, msg: err.message }), { kind: 'error' }); }
  },
  async removeTemplate(m) {
    if (!await confirmDialog('Delete template', t('Delete the template "{name}"? This cannot be undone.', { name: m.name }), { ok: 'Delete', danger: true })) return;
    await library.templates.remove(m.id);
    emit('templates');
  },
  async saveTemplate() {
    const d = doc();
    if (!d) return;
    viewer.stopEdit();
    const name = await promptDialog('Save as template', 'Name', d.name);
    if (!name?.trim()) return;
    // Captions become hints in the template, so it opens ready to type
    const copy = new MemeDoc(name.trim(), d.data());
    copy.assets = d.assets;
    const shot = await thumb(copy, 300);
    for (const o of copy.objects) if (o.type === 'text' && o.style !== 'emoji' && o.text) { o.ph = o.text; o.text = ''; }
    await library.templates.add({ id: uid('t'), name: name.trim(), date: Date.now(), bytes: await writeMeme(copy), thumb: shot });
    emit('templates');
    sidebar.cat = 'mine'; sidebar.show('templates'); sidebar.renderTemplates();
    toast(t('Template saved in this browser.'), { kind: 'success' });
  },

  addText(style = 'classic') {
    const d = doc();
    if (!d) return;
    // Find a free place: top, bottom, then the middle
    const h = 150, spots = [d.top + 24, d.top + d.ph - h - 24, d.top + (d.ph - h) / 2];
    const free = y => !d.objects.some(o => o.type === 'text' && o.y < y + h && o.y + o.h > y);
    const y = spots.find(free) ?? Math.min(d.height - h, spots[2] + d.objects.length * 14 % 120);
    const o = add('Add caption', makeText(style, { x: 40, y, w: 920, h }));
    if (isMobile()) viewer.startEdit(o); else setTimeout(() => $(`#inspector textarea[data-id="${o.id}"]`)?.focus(), 0);
  },
  addSticker(ref) {
    const { w, h } = stickerSize(ref), m = middle(), s = Math.min(320 / Math.max(w, h), 1.6), n = doc().objects.length % 5 * 18;
    add('Add sticker', { id: uid(), type: 'sticker', ref, x: m.x - w * s / 2 + n, y: m.y - h * s / 2 + n, w: w * s, h: h * s, rot: 0, opacity: 1 });
  },
  addEmoji(ch) {
    const m = middle();
    add('Add emoji', makeText('modern', { style: 'emoji', text: ch, ph: '', x: m.x - 100, y: m.y - 100, w: 200, h: 200, max: 150, align: 'center', strokeW: 0 }));
  },
  async addPictureFile(file) {
    file ||= (await pick({ accept: 'image/*,video/*' }))[0];
    const a = file && doc() && await readAsset(file);
    if (!a) return;
    const d = doc(), m = middle(), s = Math.min(480 / a.w, 480 / a.h, d.ph * 0.6 / a.h);
    d.assets.set(a.id, a);
    add('Add picture', { id: uid(), type: 'image', asset: a.id, x: m.x - a.w * s / 2, y: m.y - a.h * s / 2, w: a.w * s, h: a.h * s, rot: 0, opacity: 1 });
  },
  addCensor(mode = 'pixelate') {
    const m = middle();
    add('Hide something', { id: uid(), type: 'censor', mode, amount: 45, color: '#000000', x: m.x - 140, y: m.y - (mode === 'bar' ? 40 : 100), w: 280, h: mode === 'bar' ? 80 : 200, rot: 0, opacity: 1 });
  },

  async pickPanelPicture(id, file) {
    const d = doc();
    file ||= (await pick({ accept: 'image/*,video/*' }))[0];
    const a = file && await readAsset(file);
    if (!a || doc() !== d) return;
    const panel = d.panels.find(p => p.id === id) || d.panels[0], first = d.panels.length === 1 && !panel.asset;
    const plain = d.panels.length === 1 && panel.w === 1;
    d.change('Add picture', x => putInPanel(x, x.panels.find(p => p.id === panel.id), a, { adopt: plain && (first || !d.assets.get(panel.asset)?.scene) }));
    d.select([], panel.id);
    if (isMobile()) closeSheets();
  },
  panelZoom(f) { const d = doc(), p = d?.currentPanel; if (p) d.change('Picture size', x => { const q = x.panels.find(i => i.id === p.id); q.zoom = Math.max(0.2, Math.min(4, q.zoom * f)); }, { merge: true }); },
  panelTurn() { const d = doc(), id = d?.panel; if (id) d.change('Turn', x => { const q = x.panels.find(i => i.id === id); q.rot = (q.rot + 90) % 360; }); },
  imageToBackground() {
    const d = doc(), o = d?.current;
    if (o?.type !== 'image') return;
    d.change('Use as background', x => { const a = x.assets.get(o.asset); x.objects = x.objects.filter(q => q.id !== o.id); putInPanel(x, x.panels[0], a, { adopt: x.panels.length === 1 }); });
  },

  flip() {
    const d = doc();
    if (!d) return;
    if (d.selected.length) d.change('Mirror', x => { for (const id of d.selection) { const o = x.get(id); if (o.type !== 'text' || o.style === 'emoji') o.flip = !o.flip; } });
    else if (d.panel) d.change('Mirror', x => { const p = x.currentPanel; p.flip = !p.flip; p.ox = -p.ox; });
  },
  order(dir) {
    const d = doc(), id = d?.selection[0];
    if (!id) return;
    d.change(dir > 0 ? 'Bring forward' : 'Send backward', x => {
      const i = x.objects.findIndex(o => o.id === id), j = Math.abs(dir) > 1 ? (dir > 0 ? x.objects.length - 1 : 0) : Math.max(0, Math.min(x.objects.length - 1, i + dir));
      x.objects.splice(j, 0, ...x.objects.splice(i, 1));
    });
  },
  duplicate() {
    const d = doc();
    if (!d?.selection.length) return;
    const copies = d.selected.map(o => ({ ...structuredClone(o), id: uid(), x: o.x + 30, y: o.y + 30 }));
    d.change('Duplicate', x => { x.objects.push(...copies); });
    d.select(copies.map(o => o.id));
  },
  remove() {
    const d = doc();
    if (!d) return;
    if (d.selection.length) { const ids = new Set(d.selection); d.change('Delete', x => { x.objects = x.objects.filter(o => !ids.has(o.id)); }); d.select([]); }
    else if (d.currentPanel?.asset) d.change('Remove picture', x => { x.currentPanel.asset = null; });
  },

  setLayout(rects) {
    const d = doc();
    if (!d) return;
    d.change('Layout', x => {
      const old = x.panels, lost = old.slice(rects.length).filter(p => p.asset).length;
      x.panels = rects.map((r, i) => { const o = old[i]; return makePanel(...r, o ? { id: o.id, asset: o.asset, color: o.color, zoom: o.zoom, flip: o.flip, rot: o.rot, fit: o.fit } : {}); });
      if (rects.length > 1 && !x.gap) x.gap = 10;
      if (lost) toast(t('Pictures that no longer have a panel were removed. Undo brings them back.'), { timeout: 4500, action: { label: t('Undo'), run: undo } });
    });
  },
  fitToPicture() {
    const d = doc(), p = d?.panels.find(q => q.asset), a = p && d.assets.get(p.asset);
    if (!a) return;
    d.change('Shape', x => { const wide = p.rot % 180 ? a.w / a.h : a.h / a.w; x.setPictureHeight(Math.min(4000, wide * p.w * U / p.h)); });
  },
});

// ─── Clipboard ────────────────────────────────────────────────────────────────

let clip = null;    // copied objects; also marks the system clipboard so that a newer copy wins
const MARK = 'meme-studio-objects:';

async function copyMeme() {
  const d = doc();
  if (!d) return;
  viewer.stopEdit();
  if (!window.ClipboardItem || !navigator.clipboard?.write) { toast(t('This browser does not allow copying pictures. Use Export instead.'), { kind: 'warn' }); return; }
  try {
    // Safari needs the promise inside the item, created during the click
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': stillBlob(d, 'png', { time: viewer.time }) })]);
    toast(t('Meme copied. Paste it into a chat.'), { kind: 'success', timeout: 2200 });
  } catch (err) { console.info('copy', err); toast(t('This browser does not allow copying pictures. Use Export instead.'), { kind: 'warn' }); }
}

function copyObjects(cut = false) {
  const d = doc();
  if (!d?.selection.length) return false;
  clip = { key: uid('c'), items: structuredClone(d.selected), assets: d.selected.filter(o => o.asset).map(o => d.assets.get(o.asset)) };
  navigator.clipboard?.writeText?.(MARK + clip.key).catch(() => {});
  if (cut) actions.remove();
  return true;
}
function pasteObjects() {
  const d = doc();
  if (!clip || !d) return;
  for (const a of clip.assets) if (a && !d.assets.has(a.id)) d.assets.set(a.id, a);
  const items = clip.items.map(o => ({ ...structuredClone(o), id: uid(), x: o.x + 30, y: o.y + 30 }));
  clip.items = structuredClone(items);
  d.change('Paste', x => { x.objects.push(...items); });
  d.select(items.map(o => o.id));
}

document.addEventListener('paste', async e => {
  if (isTyping(e.target) || document.querySelector('.backdrop.show')) return;
  const files = [...(e.clipboardData?.files || [])].filter(f => isPicture(f) || isVideo(f));
  const text = e.clipboardData?.getData('text/plain') || '';
  if (files.length) { e.preventDefault(); await takeFile(files[0]); return; }
  if (!doc()) return;
  if (clip && (text === MARK + clip.key || !text)) { e.preventDefault(); pasteObjects(); return; }
  if (text.trim() && !text.startsWith(MARK)) { e.preventDefault(); add('Paste', makeText('classic', { text: text.trim().slice(0, 500), x: 40, y: middle().y - 75, w: 920, h: 150 })); }
});

/** A picture that was dropped or pasted: fills an empty panel, else becomes an object, else a new meme. */
async function takeFile(file, at = null) {
  const d = doc();
  if (!d) return openFile(file);
  const p = (at && viewer.panelAt(at.x, at.y)) || d.currentPanel || d.panels.find(q => !q.asset);
  if (p && (!p.asset || p === d.currentPanel)) return actions.pickPanelPicture(p.id, file);
  return actions.addPictureFile(file);
}

// ─── Undo and redo ────────────────────────────────────────────────────────────

function undo() { viewer.stopEdit(); const label = doc()?.undo(); if (label) say(t('Undo: {what}', { what: t(label) })); }
function redo() { viewer.stopEdit(); const label = doc()?.redo(); if (label) say(t('Redo: {what}', { what: t(label) })); }

let statusTimer = 0;
function say(text) {
  const s = $('#statusMsg');
  s.textContent = text;
  s.classList.add('show');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => s.classList.remove('show'), 2500);
}

// ─── Menus ────────────────────────────────────────────────────────────────────

const noDoc = () => !state.active;
const noSel = () => !state.active?.selection.length;
const noText = () => noSel() || state.active.current?.type !== 'text';

const newItems = () => [
  { label: 'From a picture or video…', icon: 'image', action: openDialog },
  { label: 'Choose a template', icon: 'template', action: chooseTemplate },
  '-',
  ...['classic', 'above', 'beforeafter', 'fourcomic', 'starter', 'poster'].map(id => ({ label: byId(id).name, action: () => newFrom(id) })),
];
const exportItems = () => [
  { label: 'Copy meme', icon: 'copy', key: 'Mod+Shift+C', action: copyMeme, disabled: noDoc },
  ...(tools.canShare() ? [{ label: 'Share…', icon: 'share', action: tools.shareTool, disabled: noDoc }] : []),
  { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => tools.exportTool(), disabled: noDoc },
  '-',
  ...(state.active && timing(state.active).dur ? [{ label: 'GIF', icon: 'film', action: () => tools.quickExport('gif') }] : []),
  { label: 'PNG', icon: 'image', action: () => tools.quickExport('png'), disabled: noDoc },
  { label: 'JPG', icon: 'image', action: () => tools.quickExport('jpg'), disabled: noDoc },
  '-',
  { label: 'Many memes from a list…', icon: 'batch', action: tools.bulkTool, disabled: noDoc },
];
const censorItems = () => [['pixelate', 'Pixelate'], ['blur', 'Blur'], ['bar', 'Censor bar']].map(([m, label]) => ({ label, action: () => actions.addCensor(m) }));

function menus() {
  return [
    ['File', [
      { label: 'New', icon: 'filePlus', submenu: newItems() },
      { label: 'Open…', icon: 'open', key: 'Mod+O', action: openDialog },
      { label: 'Open recent', submenu: recentCache.slice(0, 10).map(r => ({ label: r.name, raw: true, icon: 'file', action: () => openRecent(r) })), disabled: !recentCache.length },
      '-',
      { label: 'Save', icon: 'save', key: 'Mod+S', action: save, disabled: noDoc },
      { label: 'Save as…', key: 'Mod+Shift+S', action: saveAs, disabled: noDoc },
      { label: 'Save as template…', icon: 'template', action: actions.saveTemplate, disabled: noDoc },
      '-',
      { label: 'Export', icon: 'exportFile', disabled: noDoc, submenu: exportItems() },
      ...pdfPrintItems(),
      '-',
      { label: 'Close', key: isMac ? 'Mod+W' : 'Mod+F4', action: () => state.active && closeDoc(state.active), disabled: noDoc },
    ]],
    ['Edit', [
      { label: 'Undo', icon: 'undo', key: 'Mod+Z', action: undo, disabled: () => !state.active?.canUndo },
      { label: 'Redo', icon: 'redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', action: redo, disabled: () => !state.active?.canRedo },
      '-',
      { label: 'Copy meme', icon: 'copy', key: 'Mod+Shift+C', action: copyMeme, disabled: noDoc },
      { label: 'Copy selection', key: 'Mod+C', action: () => copyObjects(), disabled: noSel },
      { label: 'Cut', key: 'Mod+X', action: () => copyObjects(true), disabled: noSel },
      { label: 'Paste', action: pasteObjects, disabled: () => noDoc() || !clip },
      { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: actions.duplicate, disabled: noSel },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: actions.remove, disabled: () => noDoc() || (noSel() && !state.active.currentPanel?.asset) },
      { label: 'Select all', key: 'Mod+A', action: () => doc().select(doc().objects.map(o => o.id)), disabled: noDoc },
      '-',
      { label: 'Bring to front', icon: 'bringFront', action: () => actions.order(2), disabled: noSel },
      { label: 'Send to back', icon: 'sendBack', action: () => actions.order(-2), disabled: noSel },
      '-',
      { label: 'Language', submenu: LANGUAGES.map(([code, name]) => ({ label: name, raw: true, checked: LANG === code, action: () => setLang(code) })) },
    ]],
    ['View', [
      { label: 'Zoom in', icon: 'zoomIn', key: 'Mod+=', action: () => viewer.zoomStep(1), disabled: noDoc },
      { label: 'Zoom out', icon: 'zoomOut', key: 'Mod+-', action: () => viewer.zoomStep(-1), disabled: noDoc },
      { label: 'Actual size', key: 'Mod+0', action: () => viewer.zoomTo(1), disabled: noDoc },
      { label: 'Fit to window', icon: 'fitPage', key: 'Mod+1', action: () => viewer.fit(), disabled: noDoc, checked: () => viewer.mode === 'fit' },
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
      { label: 'Caption', icon: 'textT', key: 'T', action: () => actions.addText(), disabled: noDoc },
      { label: 'Speech bubble', icon: 'comments', action: speechBubble, disabled: noDoc },
      { label: 'Sticker', icon: 'smile', action: () => showTab('stickers'), disabled: noDoc },
      { label: 'Picture…', icon: 'image', action: () => actions.addPictureFile(), disabled: noDoc },
      { label: 'Hide something', icon: 'blur', submenu: censorItems(), disabled: noDoc },
      { label: 'Draw by hand', icon: 'pen', key: 'P', action: () => setTool('pen'), disabled: noDoc },
      '-',
      { label: 'Edit text', icon: 'editText', key: 'Enter', action: () => viewer.startEdit(doc().current), disabled: noText },
    ]],
    ['Tools', [
      { label: 'Deep fry', icon: 'sparkle', action: deepFry, disabled: noDoc },
      { label: 'Many memes from a list…', icon: 'batch', action: tools.bulkTool, disabled: noDoc },
      { label: 'Layout', icon: 'grid', action: () => showTab('layout'), disabled: noDoc },
      { label: 'Layers', icon: 'layers', action: () => showTab('layers'), disabled: noDoc },
      { label: 'Play or pause', icon: 'play', key: 'Space', action: () => viewer.togglePlay(), disabled: () => noDoc() || !timing(state.active).dur },
    ]],
    ['Help', [
      { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', action: showShortcuts },
      { label: 'About Meme Studio', icon: 'info', action: showAbout },
      { label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },
      { label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },
    ]],
  ];
}

function showTab(id) { sidebar.show(id); if (isMobile()) { document.body.classList.remove('insp-open'); document.body.classList.add('side-open'); updateToolbar(); } }
function chooseTemplate() {
  if (state.active) { showTab('templates'); return; }
  $('#startTemplates')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}
function speechBubble() {
  const m = middle();
  const b = { id: uid(), type: 'sticker', ref: 'speech', x: m.x - 230, y: m.y - 170, w: 460, h: 330, rot: 0, opacity: 1 };
  const txt = makeText('bubble', { x: b.x + 40, y: b.y + 28, w: 380, h: 200, max: 70, ph: t('Say something') });
  doc().change('Add speech bubble', d => { d.objects.push(b, txt); });
  doc().select(txt.id);
}
function deepFry() {
  const d = doc(), on_ = d.effects.jpeg === 55 && d.effects.sharpen === 60;
  d.select([]);
  inspector.root.querySelector(`[data-fx="${on_ ? 'nuked' : 'fried'}"]`)?.click();
}

function buildMenubar() {
  const mb = $('#menuBtn');
  if (!mb.firstChild) {
    mb.innerHTML = icon('menu', 20);
    mb.setAttribute('aria-label', t('Menu'));
    mb.addEventListener('click', () => { closeSheets(); const r = mb.getBoundingClientRect(); showMenu(menus().map(([label, items]) => ({ label, submenu: items })), r.left, r.bottom + 2); });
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
    b.addEventListener('pointerdown', e => { e.preventDefault(); if (b.classList.contains('open')) closeMenus(); else open(); });
    b.addEventListener('pointerenter', () => { if (bar.querySelector('.open') && !b.classList.contains('open')) open(); });
    return b;
  }));
}

on('canvasmenu', ({ x, y }) => {
  const d = doc(), o = d.current;
  showMenu([
    ...(o ? [
      o.type === 'text' ? { label: 'Edit text', icon: 'editText', key: 'Enter', action: () => viewer.startEdit(o) } : null,
      { label: 'Copy selection', key: 'Mod+C', action: () => copyObjects() }, { label: 'Duplicate', icon: 'duplicate', key: 'Mod+D', action: actions.duplicate },
      { label: 'Bring to front', icon: 'bringFront', action: () => actions.order(2) }, { label: 'Send to back', icon: 'sendBack', action: () => actions.order(-2) },
      { label: 'Delete', icon: 'trash', key: 'Delete', action: actions.remove }, '-'] : []),
    ...(d.currentPanel ? [{ label: d.currentPanel.asset ? 'Replace picture…' : 'Add picture…', icon: 'image', action: () => actions.pickPanelPicture(d.panel) }, '-'] : []),
    { label: 'Add caption', icon: 'textT', key: 'T', action: () => actions.addText() },
    ...(clip ? [{ label: 'Paste', action: pasteObjects }] : []),
    { label: 'Copy meme', icon: 'copy', key: 'Mod+Shift+C', action: copyMeme },
    { label: 'Export…', icon: 'exportFile', key: 'Mod+E', action: () => tools.exportTool() },
  ].filter(Boolean), x, y);
});

// ─── Toolbar ──────────────────────────────────────────────────────────────────

const TOOLBAR = [
  { id: 'sidebar', icon: 'panelLeft', tip: 'Sidebar', run: () => toggleSidebar(), mobile: true },
  { id: 'inspector', icon: 'panelRight', tip: 'Captions and properties', run: () => toggleInspector(), mobile: true },
  '|m',
  { id: 'new', icon: 'filePlus', tip: 'New meme', menu: newItems, always: true },
  { id: 'open', icon: 'open', tip: 'Open', key: 'Mod+O', run: openDialog, always: true },
  { id: 'save', icon: 'save', tip: 'Save', key: 'Mod+S', run: () => save() },
  '|',
  { id: 'undo', icon: 'undo', tip: 'Undo', key: 'Mod+Z', run: undo },
  { id: 'redo', icon: 'redo', tip: 'Redo', key: isMac ? 'Mod+Shift+Z' : 'Mod+Y', run: redo },
  '|',
  { tool: 'select', icon: 'select', tip: 'Select', key: 'V' },
  { tool: 'hand', icon: 'hand', tip: 'Hand', key: 'H' },
  '|',
  { id: 'text', icon: 'textT', tip: 'Add caption', key: 'T', run: () => actions.addText(), label: 'Caption' },
  { id: 'sticker', icon: 'smile', tip: 'Stickers', run: () => showTab('stickers'), label: 'Sticker' },
  { id: 'picture', icon: 'image', tip: 'Add a picture', run: () => actions.addPictureFile() },
  { tool: 'pen', icon: 'pen', tip: 'Draw by hand', key: 'P' },
  { id: 'censor', icon: 'blur', tip: 'Hide something', menu: censorItems },
  '~',
  { id: 'fry', icon: 'sparkle', tip: 'Deep fry the meme', run: () => deepFry(), label: 'Deep fry' },
  { id: 'copy', icon: 'copy', tip: 'Copy the finished meme', key: 'Mod+Shift+C', run: () => copyMeme(), label: 'Copy' },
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
    if (item.menu) { b.classList.add('has-menu'); b.append(el('span.tb-caret', { html: icon('chevronDown', 10) })); b.dataset.menuTrigger = ''; }
    b.addEventListener('click', () => {
      if (item.menu) { const r = b.getBoundingClientRect(); showMenu(item.menu(), r.left, r.bottom + 4); return; }
      if (item.tool) setTool(state.tool === item.tool && item.tool !== 'select' ? 'select' : item.tool); else item.run();
    });
    return b;
  }));
  updateToolbar();
}

function updateToolbar() {
  const d = state.active, B = document.body.classList;
  for (const b of document.querySelectorAll('#toolbar .tb-btn')) {
    const { tool, id } = b.dataset;
    b.disabled = !d && !b.dataset.always;
    if (tool) { const on_ = state.tool === tool; b.classList.toggle('on', on_); b.setAttribute('aria-pressed', String(on_)); }
    if (id === 'undo') b.disabled = !d?.canUndo;
    if (id === 'redo') b.disabled = !d?.canRedo;
    if (id === 'inspector') b.classList.toggle('on', isMobile() ? B.contains('insp-open') : !B.contains('insp-collapsed'));
    if (id === 'sidebar') b.classList.toggle('on', B.contains('side-open'));
  }
}
on('tool', () => updateToolbar());
on('layout', () => { if (viewer.mode === 'fit') viewer.fit(); });
on('zoom', z => { const b = $('#zoomVal'); if (b) b.textContent = `${Math.round(z * 100)} %`; });

// ─── Status bar ───────────────────────────────────────────────────────────────

function buildStatus() {
  const zoomSel = el('button.zoom-val', { id: 'zoomVal', 'data-menu-trigger': '', 'data-tip': 'Zoom' }, '100 %');
  zoomSel.addEventListener('click', () => {
    const r = zoomSel.getBoundingClientRect();
    showMenu([{ label: 'Fit to window', icon: 'fitPage', action: () => viewer.fit(), checked: viewer.mode === 'fit' }, '-',
      ...[0.25, 0.5, 1, 2].map(z => ({ label: `${Math.round(z * 100)} %`, raw: true, action: () => viewer.zoomTo(z), checked: viewer.mode === 'custom' && Math.abs(viewer.zoom - z) < 0.01 }))], r.left, r.top - 178);
  });
  $('#statusbar').replaceChildren(
    el('div.sb-group.sb-info', { id: 'sbInfo' }), el('div.sb-msg', { id: 'statusMsg' }), el('div.grow'),
    el('a.sb-privacy', { ...checkLink(), 'data-tip': 'Your files are processed on this computer and are never uploaded.' }, el('span', { html: icon('shield', 14) }), t('Offline · private')),
    el('div.sb-group',
      el('button.icon-btn.sm', { 'data-tip': 'Zoom out', 'data-key': 'Mod+-', 'aria-label': t('Zoom out'), html: icon('zoomOut', 16), onclick: () => viewer.zoomStep(-1) }), zoomSel,
      el('button.icon-btn.sm', { 'data-tip': 'Zoom in', 'data-key': 'Mod+=', 'aria-label': t('Zoom in'), html: icon('zoomIn', 16), onclick: () => viewer.zoomStep(1) }),
      el('button.icon-btn.sm', { id: 'fitP', 'data-tip': 'Fit to window', 'data-key': 'Mod+1', 'aria-label': t('Fit to window'), html: icon('fitPage', 16), onclick: () => viewer.fit() })));
}
function renderStatus() {
  const d = state.active;
  $('#sbInfo').textContent = d ? `${d.out} × ${Math.round(d.height * d.out / U)} px` : '';
}

// ─── Layout toggles ───────────────────────────────────────────────────────────

function toggleSidebar() {
  if (isMobile()) {
    const open = !document.body.classList.contains('side-open');
    document.body.classList.remove('insp-open');
    if (open && document.body.classList.contains('side-collapsed')) sidebar.show(sidebar.tab);
    document.body.classList.toggle('side-open', open);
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
  emit('layout');
}
$('#mBackdrop').addEventListener('click', closeSheets);
function toggleFullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); }

function applyTheme(theme) {
  setTheme(theme);
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const btn = $('#themeBtn');
  btn.innerHTML = icon(dark ? 'sun' : 'moon', 16);
  btn.dataset.tip = dark ? 'Light mode' : 'Dark mode';
  btn.setAttribute('aria-label', t(btn.dataset.tip));
}
onThemeChange(applyTheme);
$('#themeBtn').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));

{ // Sidebar splitter
  const split = $('#sideSplitter'), saved = prefs('sideWidth');
  if (saved) document.documentElement.style.setProperty('--side-w', `${saved}px`);
  split.addEventListener('pointerdown', e => {
    e.preventDefault();
    split.setPointerCapture(e.pointerId);
    const panel = $('#sidePanel'), start = panel.getBoundingClientRect().width, sx = e.clientX;
    const mv = ev => document.documentElement.style.setProperty('--side-w', `${Math.max(240, Math.min(480, start + ev.clientX - sx))}px`);
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); prefs('sideWidth', panel.getBoundingClientRect().width); emit('layout'); };
    split.addEventListener('pointermove', mv);
    split.addEventListener('pointerup', up);
  });
}

// ─── Help dialogs ─────────────────────────────────────────────────────────────

function showShortcuts() {
  const groups = [
    ['File', [['Mod+O', 'Open'], ['Mod+S', 'Save'], ['Mod+Shift+S', 'Save as'], ['Mod+E', 'Export'], ['Mod+Shift+C', 'Copy meme'], ['Mod+V', 'Paste a picture or text']]],
    ['Editing', [['T', 'Add caption'], ['Enter', 'Edit text'], ['P', 'Draw by hand'], ['Mod+D', 'Duplicate'], ['Delete', 'Delete'], ['↑ ↓ ← →', 'Move (Shift: further)'], ['Mod+Z', 'Undo'], [isMac ? 'Mod+Shift+Z' : 'Mod+Y', 'Redo']]],
    ['View', [['V', 'Select'], ['H', 'Hand'], ['Space', 'Play or pause'], ['Mod+=', 'Zoom in'], ['Mod+-', 'Zoom out'], ['Mod+1', 'Fit to window'], ['F4', 'Sidebar'], ['F6', 'Properties panel']]],
  ];
  dialog({ title: 'Keyboard shortcuts', width: 760, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.shortcuts', ...groups.map(([title, list]) => el('div', el('h3', t(title)), el('dl', ...list.flatMap(([k, d]) => [el('dt', el('kbd', keyLabel(k))), el('dd', t(d))]))))) });
}
function showAbout() {
  dialog({ title: 'About Meme Studio', width: 460, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.about', el('img', { src: 'icons/icon.svg', width: 56, height: 56, alt: '' }), el('h2', APP),
      el('p', t('A meme maker that runs entirely in your browser. Your pictures stay on this computer and are never uploaded anywhere.')),
      el('p', t('All drawings were made for Meme Studio. You can use them freely, also commercially.')),
      el('p.muted', t('Caption fonts: Anton, Inter, Bangers, Comic Neue, Permanent Marker, Press Start 2P, Libre Caslon and Special Elite. Files are packed with fflate. Works offline once loaded.'))) });
}

// ─── Start screen ─────────────────────────────────────────────────────────────

let recentCache = [];
async function openRecent(r) {
  try {
    if (r.handle) {
      if ((await r.handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted' && (await r.handle.requestPermission?.({ mode: 'readwrite' })) !== 'granted') return;
      return openFile(await r.handle.getFile(), { handle: r.handle, recentId: r.id });
    }
    if (r.bytes) return openFile(new File([r.bytes], r.name), { recentId: r.id });
  } catch (err) { console.info('recent', err); }
  toast(t('This file is no longer available. Open it again from your computer.'), { kind: 'warn' });
}
async function restore(r) {
  const p = progress('Opening…');
  try {
    const d = await readMeme(r.bytes, r.name);
    d.id = r.id;                  // the copy stays until a new one replaces it
    d.dirty = true; d.savedSnap = null;
    addDoc(d);
    library.keep(d, pack, 500);
  } catch (err) { toast(t('"{name}" could not be opened: {msg}', { name: r.name, msg: err.message }), { kind: 'error' }); } finally { p.done(); }
}

async function withPicture(template) {
  const [f] = await pick({ accept: 'image/*,video/*' });
  if (f) return memeFromFile(f, template);
}

async function renderStart() {
  const [list, lost] = await Promise.all([recent.list(), library.lost()]);
  recentCache = list;
  if (state.active) return;
  const card = (ic, title, desc, fn, id) => el('button.start-card', { onclick: fn, dataset: { task: id } }, el('span.sc-icon', { html: icon(ic, 26) }), el('span.sc-text', el('strong', t(title)), el('span', t(desc))));
  const tile = (r, run, forget) => el('button.recent', { title: r.name, onclick: run },
    el('div.recent-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon('meme', 32) })), el('div.recent-name', r.name), el('div.recent-meta', new Date(r.date).toLocaleDateString(LANG)),
    el('span.recent-x', { 'data-tip': 'Remove from list', html: icon('close', 12), onclick: async e => { e.stopPropagation(); await forget(); renderStart(); } }));
  const { templateThumb } = await import('./sidebar.js');
  const pop = ['sideeye', 'noyes', 'capyzen', 'doors', 'plan', 'conspiracy', 'levels', 'sign'].map(id => {
    const img = el('img', { alt: '' });
    templateThumb(id).then(src => { img.src = src; });
    return el('button.mm-tpl', { type: 'button', dataset: { tpl: id }, onclick: () => newFrom(id) }, img, el('span', t(byId(id).name)));
  });
  $('#start').replaceChildren(el('div.start-inner',
    el('div.start-hero', el('img', { src: 'icons/icon.svg', width: 54, height: 54, alt: '' }), el('div', el('h1', APP), el('p', t('Make memes from your own pictures, GIFs and videos, or from a drawing. No upload, no watermark.')))),
    lost.length ? el('div.start-recent.mm-lost', el('div.start-h', el('span', t('Unsaved memes from your last visit')), el('div.grow'), el('button.link-btn', { onclick: async () => { if (await askDiscard(lost.map(r => r.name))) { for (const r of lost) await library.drop(r.id); renderStart(); } } }, t('Discard all'))), el('div.recent-grid', ...lost.map(r => tile(r, () => restore(r), async () => { if (await askDiscard([r.name])) await library.drop(r.id); })))) : null,
    el('div.start-drop', { id: 'startDrop' }, el('div', { html: icon('images', 34) }), el('div.sd-title', t('Drop a picture, GIF or video here')), el('div.sd-sub', t('or')),
      el('div.row.center', el('button.btn.primary.lg', { onclick: openDialog }, t('Open a picture…')), el('button.btn.lg', { onclick: chooseTemplate }, t('Choose a template'))),
      el('div.sd-keys', `${keyLabel('Mod+O')} · ${keyLabel('Mod+V')}`),
      el('div.sd-check', t('Your files are processed on this computer and are never uploaded.'), ' ', checkNote())),
    el('div.start-grid',
      card('meme', 'Classic meme', 'Bold white text at the top and bottom of your picture', () => withPicture('classic'), 'classic'),
      card('captionAbove', 'Caption above', 'Black text in a white bar above the picture', () => withPicture('above'), 'above'),
      card('film', 'GIF meme', 'Put a caption on a GIF or on a part of a video', () => gifTask(), 'gif'),
      card('sparkle', 'Deep fry a picture', 'Too much colour, sharpness and JPEG, on purpose', fryTask, 'fry'),
      card('compare', 'Before and after', 'Two pictures side by side with a label each', () => newFrom('beforeafter'), 'compare'),
      card('grid', 'Starter pack', 'Six pictures and a title', () => newFrom('starter'), 'starter'),
      card('comments', 'Four-panel comic', 'Tell a short story with your own pictures', () => newFrom('fourcomic'), 'comic'),
      card('batch', 'Many memes from a list', 'One picture, many captions, saved as a ZIP', bulkTask, 'bulk')),
    el('div.start-recent', { id: 'startTemplates' }, el('div.start-h', el('span', t('Original drawings to caption')), el('div.grow'), el('button.link-btn', { onclick: async () => { await newFrom('classic'); sidebar.cat = 'all'; sidebar.renderTemplates(); showTab('templates'); } }, t('Show all'))), el('div.mm-start-tpls', ...pop)),
    recentCache.length ? el('div.start-recent', el('div.start-h', el('span', t('Recent memes')), el('div.grow'), el('button.link-btn', { onclick: async () => { await recent.clear(); renderStart(); } }, t('Clear list'))), el('div.recent-grid', ...recentCache.slice(0, 12).map(r => tile(r, () => openRecent(r), () => recent.forget(r.id))))) : null));
}

async function gifTask(file) {
  const f = file || (await pick({ accept: 'image/gif,image/webp,image/png,video/*' }))[0];
  if (!f) return;
  shakeStill(await memeFromFile(f, 'above'));
}
/** A picture that does not move gets a shake, so it can become a GIF. */
function shakeStill(d) {
  if (d && !timing(d).dur) { d.change('Movement', x => { x.motion.kind = 'shake'; }); toast(t('This picture does not move, so Meme Studio shakes it. Change it under Movement.'), { timeout: 6000 }); }
}
async function fryTask() { const d = await withPicture('classic'); if (d) deepFry(); }
async function bulkTask() { const d = await withPicture('classic'); if (d) tools.bulkTool(); }

// ─── Drag and drop ────────────────────────────────────────────────────────────

{
  let depth = 0;
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; document.body.classList.add('dragging-files'); $('#dropHint').firstElementChild.textContent = t('Drop a picture onto a panel, or anywhere to add it'); });
  addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging-files'); });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    document.body.classList.remove('dragging-files');
    const at = state.active && viewer.point(e), files = [...e.dataTransfer.files];
    const handles = await Promise.all([...e.dataTransfer.items].filter(i => i.kind === 'file').map(i => i.getAsFileSystemHandle?.().catch(() => null)));
    for (const [i, f] of files.entries()) {
      if (/\.meme$/i.test(f.name) || !state.active) await openFile(f, { handle: /\.meme$/i.test(f.name) ? handles[i] : null });
      else if (isPicture(f) || isVideo(f)) await takeFile(f, files.length === 1 ? at : null);
      else await openFile(f);
    }
  });
}

// ─── Keyboard ─────────────────────────────────────────────────────────────────

const isTyping = n => n && (n.isContentEditable || /^(TEXTAREA|SELECT)$/.test(n.tagName) || (n.tagName === 'INPUT' && !/^(range|checkbox|radio|color|button)$/.test(n.type)));

document.addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase(), typing = isTyping(e.target), d = state.active;
  if (document.querySelector('.backdrop.show')) return;
  if (mod && !e.altKey) {
    const run = {
      o: openDialog, s: () => (e.shiftKey ? saveAs() : save()), e: () => d && tools.exportTool(),
      '=': () => viewer.zoomStep(1), '+': () => viewer.zoomStep(1), '-': () => viewer.zoomStep(-1), 0: () => viewer.zoomTo(1), 1: () => viewer.fit(),
      w: isMac && d ? () => closeDoc(d) : null,
    }[k];
    if (run) { e.preventDefault(); run(); return; }
    if (k === 'c' && e.shiftKey && d) { e.preventDefault(); copyMeme(); return; }
    // Undo belongs to the document also while a caption field has the focus
    if (k === 'z' && d) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (k === 'y' && d) { e.preventDefault(); redo(); return; }
    if (typing || !d) return;
    if (k === 'c' && copyObjects()) e.preventDefault();
    if (k === 'x' && copyObjects(true)) e.preventDefault();
    if (k === 'd') { e.preventDefault(); actions.duplicate(); }
    if (k === 'a') { e.preventDefault(); d.select(d.objects.map(o => o.id)); }
    return;
  }
  if (mod && e.altKey && e.code === 'KeyN') { e.preventDefault(); newFrom('classic'); return; }
  if (e.key === 'F4' && !e.ctrlKey) { e.preventDefault(); toggleSidebar(); return; }
  if (e.key === 'F6') { e.preventDefault(); toggleInspector(); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (!isMac && e.ctrlKey && e.key === 'F4' && d) { e.preventDefault(); closeDoc(d); return; }
  if (typing) { if (e.key === 'Escape') { e.target.blur(); viewer.root.focus(); } return; }
  if (e.key === '?') { showShortcuts(); return; }
  if (!d || e.altKey || e.ctrlKey || e.metaKey) return;
  const onButton = e.target.closest?.('button, [role=button], input, .menu');
  if (e.key === 'Escape') { if (state.tool !== 'select') setTool('select'); else d.select([]); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); actions.remove(); return; }
  if (e.key === ' ' && !onButton) { e.preventDefault(); if (timing(d).dur) { if (!e.repeat) viewer.togglePlay(); } else { viewer.spaceDown = true; viewer.root.classList.add('space-pan'); } return; }
  if (e.key === 'Enter' && !onButton && d.current?.type === 'text') { e.preventDefault(); viewer.startEdit(d.current); return; }
  if (/^Arrow/.test(e.key) && d.selection.length && e.target.type !== 'range') {
    e.preventDefault();
    const n = e.shiftKey ? 20 : 2, [dx, dy] = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key];
    d.change('Move', () => { for (const o of d.selected) { o.x += dx; o.y += dy; } }, { merge: true });
    return;
  }
  if (e.shiftKey || e.repeat) return;
  if (k === 'v') setTool('select');
  if (k === 'h') setTool('hand');
  if (k === 'p') setTool('pen');
  if (k === 't') { e.preventDefault(); actions.addText(); }
});
document.addEventListener('keyup', e => { if (e.key === ' ') { viewer.spaceDown = false; viewer.root.classList.remove('space-pan'); } });

// ─── Start ────────────────────────────────────────────────────────────────────

registerExport({
  // "Open in…": how the file for another editor is made (shared/open-in.js)
  openIn: {
    can: form => form !== 'gif' || timing(state.active).dur > 0,
    png: async () => { const d = state.active; viewer.stopEdit(); return { blob: await stillBlob(d, 'png', { time: viewer.time }), name: `${tools.stem(d.name)}.png` }; },
    gif: async () => {
      const d = state.active, p = progress('Creating the animation…');
      viewer.stopEdit();
      try { return { blob: await movingBlob(d, 'gif', { width: Math.min(640, d.out), onProgress: f => p.set(f) }), name: `${tools.stem(d.name)}.gif` }; } finally { p.done(); }
    },
  },
  enabled: () => !!state.active,
  items: exportItems,
  pages: async () => { await prepare(state.active); return { name: state.active.name, images: [{ canvas: await renderCanvas(state.active, Math.max(1200, state.active.out), { time: viewer.time }) }] }; },
});

document.body.classList.add('no-doc');
buildMenubar();
buildToolbar();
buildStatus();
renderChrome();
renderStart();

if ('launchQueue' in window) launchQueue.setConsumer(async params => { for (const h of params.files || []) openFile(await h.getFile(), { handle: /\.meme$/i.test(h.name) ? h : null }); });
if ('serviceWorker' in navigator && !navigator.webdriver && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});

// ─── Entry pages: ?task=<name>, with files chosen there (see shared/entry.js) ───
registerEntry({
  active: () => state.active,
  noFile: ['templates'],
  tasks: {
    open: async files => { for (const f of files) await openFile(f); },
    gif: files => (files.length ? gifTask(files[0]) : shakeStill(state.active)),
    templates: async () => { await newFrom('classic'); showTab('templates'); },
  },
});

window.memeStudio = { state, app, viewer, sidebar, inspector, actions, tools, library, recent, newFrom, openFile, memeFromFile, save, saveAs, undo, redo, setTool, closeDoc, copyMeme, writeMeme, readMeme, stillBlob, timing, renderStart };
