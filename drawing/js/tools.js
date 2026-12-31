// tools.js
// Dialogs: new drawing, export, canvas and image size, adjustments with live preview,
// text, line-art clean-up, pen settings and the time-lapse video.

import { state, emit, prefs } from './store.js';
import { el, dialog, field, segmented, selectEl, checkboxEl, slider, toast, progress, formatBytes, canWebp } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { DrawDoc, MAX_SIDE, MAX_PIXELS, maxLayers, defaultGuides } from './doc.js';
import { makeCanvas, scaleCanvas, readPixels, blit, hexToRgb, clipped } from './canvas.js';
import * as px from './pixels.js';
import { curveEditor } from '../../shared/curves.js';
import { writePicture, writeOra, writePsdFile, writeLayerZip, stem, MIME } from './formats.js';
import { makeVideo, videoType } from './timelapse.js';

let app;
export const initTools = a => { app = a; };

// ─── New drawing ──────────────────────────────────────────────────────────────

/** [name, width, height, dpi] */
export const SIZES = [
  ['Screen sizes', [['Full HD', 1920, 1080, 72], ['Large sketch', 2400, 1600, 144], ['4K', 3840, 2160, 72], ['Tablet', 2048, 1536, 132], ['Phone wallpaper', 1440, 3120, 72]]],
  ['Print (300 dpi)', [['A5', 1748, 2480, 300], ['A4', 2480, 3508, 300], ['A3', 3508, 4961, 300], ['US Letter', 2550, 3300, 300], ['Postcard', 1748, 1240, 300], ['Comic page', 2063, 3150, 300]]],
  ['Social media', [['Square post', 1080, 1080, 72], ['Portrait post', 1080, 1350, 72], ['Story', 1080, 1920, 72], ['Profile picture', 800, 800, 72]]],
  ['Pixel art', [['16 × 16', 16, 16, 72], ['32 × 32', 32, 32, 72], ['64 × 64', 64, 64, 72], ['128 × 128', 128, 128, 72]]],
];

const PAPERS = [['#ffffff', 'White'], ['#fbf6e9', 'Cream'], ['#d9c7a8', 'Kraft'], ['#9ca3af', 'Grey'], ['#1f2329', 'Dark'], [null, 'Transparent']];

export function createDoc({ name, w, h, dpi = 72, bg = '#ffffff' }) {
  const doc = new DrawDoc(name || t('Drawing'), w, h, { dpi, bg });
  const l = doc.makeLayer(t('Layer {n}', { n: 1 }));
  doc.layers.push(l);
  doc.activeId = l.id;
  return doc;
}

const validSize = (w, h) => w >= 1 && h >= 1 && w <= MAX_SIDE && h <= MAX_SIDE && w * h <= MAX_PIXELS;
const sizeNote = (w, h, dpi) => (validSize(w, h) ? t('{cm} cm at {dpi} dpi · up to {n} layers', { cm: `${(w / dpi * 2.54).toFixed(1)} × ${(h / dpi * 2.54).toFixed(1)}`, dpi, n: maxLayers(w, h) }) : t('Too large. The limit is {side} px per side and {mp} megapixels.', { side: MAX_SIDE, mp: Math.round(MAX_PIXELS / 1e6) }));
const num = (value, on, attrs = {}) => { const i = el('input.input', { type: 'number', value: String(value), min: '1', ...attrs }); i.addEventListener('input', () => on(Math.round(+i.value) || 0)); return i; };

export async function newDialog(preset = {}) {
  const s = { w: 2400, h: 1600, dpi: 144, bg: '#ffffff', ...(prefs('lastSize') || {}), ...preset };
  if (s.w < 256 && !preset.w) Object.assign(s, { w: 2400, h: 1600, dpi: 144 });
  let auto = null;
  const note = el('p.dlg-hint'), w = num(s.w, v => { s.w = v; sync(); }, { name: 'w' }), h = num(s.h, v => { s.h = v; sync(); }, { name: 'h' }), dpi = num(s.dpi, v => { s.dpi = v || 72; sync(); }, { name: 'dpi' });
  const cards = SIZES.map(([group, list]) => el('div.size-group', el('h4', t(group)), el('div.size-grid', ...list.map(([label, cw, ch, d]) => {
    const k = 30 / Math.max(cw, ch), c = el('button.size-card', { type: 'button', dataset: { size: `${cw}x${ch}` } }, el('span.size-pic', { style: { width: `${Math.max(9, cw * k)}px`, height: `${Math.max(9, ch * k)}px` } }), el('span', el('strong', t(label)), label.includes('×') ? null : el('span', `${cw} × ${ch}`)));
    c.addEventListener('click', () => { Object.assign(s, { w: cw, h: ch, dpi: d }); w.value = cw; h.value = ch; dpi.value = d; auto = group === 'Pixel art'; sync(); });
    c.addEventListener('dblclick', () => c.closest('.dialog').querySelector('.btn.primary').click());
    return c;
  }))));
  const papers = el('div.papers', { role: 'radiogroup', 'aria-label': t('Background') }, ...PAPERS.map(([c, label]) => { const b = el('button.paper', { type: 'button', role: 'radio', 'aria-label': t(label), 'data-tip': label, style: c ? { background: c } : null }); if (!c) b.classList.add('none'); b.addEventListener('click', () => { s.bg = c; sync(); }); b.c = c; return b; }));
  const swap = el('button.icon-btn', { type: 'button', 'data-tip': 'Swap width and height', 'aria-label': t('Swap width and height'), html: icon('swap', 16), onclick: () => { [s.w, s.h] = [s.h, s.w]; w.value = s.w; h.value = s.h; sync(); } });
  const sync = () => { note.textContent = sizeNote(s.w, s.h, s.dpi || 72); note.classList.toggle('bad', !validSize(s.w, s.h)); for (const c of cards) for (const b of c.querySelectorAll('.size-card')) b.classList.toggle('on', b.dataset.size === `${s.w}x${s.h}`); for (const b of papers.children) b.setAttribute('aria-checked', String(b.c === s.bg)); };
  sync();
  const res = await dialog({
    title: 'New drawing', width: 640, className: 'new-dlg',
    body: el('div.stack', ...cards, el('div.row.size-row', field('Width (px)', w), swap, field('Height (px)', h), field('Resolution (dpi)', dpi)), note, el('div.prop', el('span.field-label', t('Paper')), papers)),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }],
    validate: () => validSize(s.w, s.h),
  });
  if (!res) return null;
  prefs('lastSize', { w: s.w, h: s.h, dpi: s.dpi, bg: s.bg });
  const doc = createDoc(s);
  if (auto || Math.max(s.w, s.h) <= 128) Object.assign(doc.guides, { grid: 'square', size: 1, ...(s.w >= 32 ? { size: 8 } : {}) });
  return app.addDoc(doc);
}

// ─── Export ───────────────────────────────────────────────────────────────────

const FORMATS = [
  ['png', 'PNG', 'Lossless, can be transparent. Best for most uses.'],
  ['jpg', 'JPEG', 'Small files for sharing, without transparency.'],
  ...(canWebp() ? [['webp', 'WebP', 'Smallest files for websites.']] : []),
  ['psd', 'Photoshop (PSD)', 'All layers with names, opacity and blend modes.'],
  ['ora', 'OpenRaster (ORA)', 'All layers, for Krita, GIMP and MyPaint.'],
  ['zip', 'Layers as PNG (ZIP)', 'Every layer as its own transparent picture.'],
];
const EXT_MIME = { ...MIME, psd: 'image/vnd.adobe.photoshop', ora: 'image/openraster', zip: 'application/zip' };

export async function makeFile(doc, o) {
  if (o.format === 'psd') return writePsdFile(doc);
  if (o.format === 'ora') return writeOra(doc, { lapse: false });
  if (o.format === 'zip') return writeLayerZip(doc);
  return writePicture(doc, o);
}

/** The finished picture as a PNG, to hand it to another editor. */
export const pictureFile = async doc => ({ bytes: await makeFile(doc, { format: 'png', transparent: !doc.bg }), name: `${stem(doc.name)}.png` });

export async function quickExport(format, extra = {}) {
  const doc = app.doc, p = progress('Exporting…');
  try {
    app.viewer.applyTransform();
    const bytes = await makeFile(doc, { format, transparent: format !== 'jpg' && !doc.bg, ...extra });
    p.done();
    await app.saveFile(bytes, `${stem(doc.name)}.${format}`, EXT_MIME[format]);
  } catch (err) { console.error(err); toast(t('The export failed: {msg}', { msg: err.message }), { kind: 'error', timeout: 7000 }); } finally { p.done(); }
}

export async function exportTool() {
  const doc = app.doc;
  if (!doc) return;
  app.viewer.applyTransform();
  const small = Math.max(doc.w, doc.h) <= 256;
  const o = { format: 'png', scale: 1, quality: 0.9, transparent: !doc.bg, crisp: small, ...(prefs('export') || {}) };
  if (!FORMATS.some(f => f[0] === o.format)) o.format = 'png';
  o.scale = 1; o.transparent = !doc.bg; o.crisp = small;
  const out = el('div.export-size'), opts = el('div.stack');
  let run = 0, bytes = null, timer = 0, ready = null;
  const estimate = () => {
    bytes = null;
    const id = ++run;
    out.textContent = t('Calculating size…');
    clearTimeout(timer);
    ready = new Promise(res => { timer = setTimeout(async () => {
      try {
        const b = await makeFile(doc, o);
        if (id !== run) return;
        bytes = b;
        const pic = MIME[o.format], w = Math.round(doc.w * (pic ? o.scale : 1)), h = Math.round(doc.h * (pic ? o.scale : 1));
        out.replaceChildren(el('strong', formatBytes(b.length)), ` · ${w} × ${h} px`);
      } catch (err) { if (id === run) out.textContent = err.message; }
      res();
    }, 220); });
  };
  const renderOpts = () => {
    const pic = !!MIME[o.format], scales = small ? [[1, '1×'], [4, '4×'], [8, '8×'], [16, '16×']] : [[0.25, '25 %'], [0.5, '50 %'], [1, '100 %'], [2, '200 %']];
    opts.replaceChildren(...[
      pic ? el('div.prop', el('span.field-label', t('Size')), segmented(scales.filter(([v]) => doc.w * v * doc.h * v <= 80e6 && Math.max(doc.w, doc.h) * v <= 16000), o.scale, v => { o.scale = v; estimate(); })) : null,
      o.format === 'jpg' || o.format === 'webp' ? el('div.prop', el('span.field-label', t('Quality')), slider(0.3, 1, 0.01, o.quality, (v, done) => { o.quality = v; if (done) estimate(); }, v => `${Math.round(v * 100)} %`)) : null,
      o.format === 'png' || o.format === 'webp' ? checkboxEl('Transparent background', o.transparent, v => { o.transparent = v; estimate(); }) : null,
      pic && small ? checkboxEl('Keep hard pixel edges', o.crisp, v => { o.crisp = v; estimate(); }) : null,
      out].filter(Boolean));
  };
  const list = el('div.choice-list', ...FORMATS.map(([id, name, desc]) => {
    const r = el('input', { type: 'radio', name: 'fmt', value: id, checked: id === o.format });
    r.addEventListener('change', () => { o.format = id; renderOpts(); estimate(); });
    return el('label.choice', { dataset: { fmt: id } }, r, el('div', el('strong', t(name)), el('span', t(desc))));
  }));
  renderOpts(); estimate();
  const res = await dialog({ title: 'Export', width: 660, className: 'export-dlg', body: el('div.export-body', list, opts), buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] });
  if (!res) { run++; clearTimeout(timer); return; }
  prefs('export', { format: o.format, quality: o.quality });
  const p = progress('Exporting…');
  try {
    if (!bytes) await ready;
    bytes ||= await makeFile(doc, o);
    p.done();
    await app.saveFile(bytes, `${stem(doc.name)}.${o.format}`, EXT_MIME[o.format]);
  } catch (err) { console.error(err); toast(t('The export failed: {msg}', { msg: err.message }), { kind: 'error', timeout: 7000 }); } finally { p.done(); }
}

// ─── Canvas and image size ────────────────────────────────────────────────────

/** Give every layer (and the selection) a new canvas. draw(ctx, oldCanvas). */
export function rebuild(doc, label, w, h, draw, extra = null) {
  app.viewer.applyTransform();
  doc.change(label, d => {
    for (const l of d.layers) { const c = makeCanvas(w, h); draw(c.getContext('2d'), l.canvas); l.canvas = c; l.version++; }
    d.selection = null;
    const same = w === d.w && h === d.h;
    if (!same) { const g = d.guides; d.guides = { ...defaultGuides(w, h), symmetry: g.symmetry, segments: g.segments, mirror: g.mirror, grid: g.grid, size: g.size, assist: g.assist }; }
    d.w = w; d.h = h;
    extra?.(d);
  });
  emit('guides');
}

export function cropTo(doc, r, label = 'Crop') { rebuild(doc, label, r.w, r.h, (x, c) => x.drawImage(c, -r.x, -r.y)); }

export async function canvasSizeTool() {
  const doc = app.doc, s = { w: doc.w, h: doc.h, ax: 0.5, ay: 0.5 }, note = el('p.dlg-hint');
  const sync = () => { note.textContent = sizeNote(s.w, s.h, doc.dpi); note.classList.toggle('bad', !validSize(s.w, s.h)); };
  const grid = el('div.pos-grid', ...[0, 0.5, 1].flatMap(y => [0, 0.5, 1].map(x => { const b = el('button', { type: 'button', 'aria-label': `${x * 100} % / ${y * 100} %`, 'aria-pressed': String(x === 0.5 && y === 0.5) }); b.addEventListener('click', () => { s.ax = x; s.ay = y; grid.querySelectorAll('button').forEach(q => q.setAttribute('aria-pressed', String(q === b))); }); return b; })));
  sync();
  const ok = await dialog({ title: 'Canvas size', width: 420, body: el('div.stack', el('p.dlg-text', t('Adds or removes room around the drawing. The drawing itself keeps its size.')), el('div.row', field('Width (px)', num(doc.w, v => { s.w = v; sync(); })), field('Height (px)', num(doc.h, v => { s.h = v; sync(); }))), note, el('div.prop', el('span.field-label', t('Position of the drawing')), grid)), validate: () => validSize(s.w, s.h) });
  if (!ok || (s.w === doc.w && s.h === doc.h)) return;
  const dx = Math.round((s.w - doc.w) * s.ax), dy = Math.round((s.h - doc.h) * s.ay);
  rebuild(doc, 'Canvas size', s.w, s.h, (x, c) => x.drawImage(c, dx, dy));
}

export async function imageSizeTool() {
  const doc = app.doc, s = { w: doc.w, h: doc.h, dpi: doc.dpi, smooth: Math.max(doc.w, doc.h) > 256 }, note = el('p.dlg-hint'), k = doc.w / doc.h;
  const w = num(s.w, v => { s.w = v; s.h = Math.max(1, Math.round(v / k)); h.value = s.h; sync(); }), h = num(s.h, v => { s.h = v; s.w = Math.max(1, Math.round(v * k)); w.value = s.w; sync(); });
  const sync = () => { note.textContent = sizeNote(s.w, s.h, s.dpi); note.classList.toggle('bad', !validSize(s.w, s.h)); };
  sync();
  const ok = await dialog({ title: 'Image size', width: 420, body: el('div.stack', el('p.dlg-text', t('Scales the whole drawing with all layers.')), el('div.row', field('Width (px)', w), field('Height (px)', h), field('Resolution (dpi)', num(s.dpi, v => { s.dpi = v || 72; sync(); }))), note, checkboxEl('Smooth (switch off for pixel art)', s.smooth, v => { s.smooth = v; })), validate: () => validSize(s.w, s.h) });
  if (!ok) return;
  if (s.w === doc.w && s.h === doc.h) { if (s.dpi !== doc.dpi) doc.change('Image size', d => { d.dpi = s.dpi; }); return; }
  const gs = doc.guides.size * s.w / doc.w;
  rebuild(doc, 'Image size', s.w, s.h, (x, c) => x.drawImage(scaleCanvas(c, s.w, s.h, c.width, c.height, s.smooth), 0, 0), d => { d.dpi = s.dpi; d.guides.size = Math.max(1, Math.round(gs)); });
}

export function rotateCanvas(turn) {   // 1 right, -1 left, 2 half turn
  const doc = app.doc, { w, h } = doc, side = turn !== 2, W = side ? h : w, H = side ? w : h;
  rebuild(doc, 'Rotate drawing', W, H, (x, c) => { x.translate(W / 2, H / 2); x.rotate(turn * Math.PI / 2); x.drawImage(c, -w / 2, -h / 2); });
}
export function flipCanvas(axis) {
  const doc = app.doc, { w, h } = doc;
  rebuild(doc, axis === 'x' ? 'Flip drawing horizontally' : 'Flip drawing vertically', w, h, (x, c) => { if (axis === 'x') { x.translate(w, 0); x.scale(-1, 1); } else { x.translate(0, h); x.scale(1, -1); } x.drawImage(c, 0, 0); });
}

// ─── Adjustments ──────────────────────────────────────────────────────────────

/** Change the pixels of the active layer (inside the selection) with a function on ImageData. */
export function adjust(label, fn) {
  app.viewer.applyTransform();
  const doc = app.doc, layer = app.viewer.paintable();
  if (!layer) return;
  const r = doc.contentBounds(layer, doc.selection?.bounds);
  if (!r) { toast(t('This layer is empty.'), { kind: 'warn' }); return; }
  const c = processed(layer, r, fn);
  doc.pixels(label, layer, r, ctx => replaceInside(ctx, r, c));
}

function processed(layer, r, fn) {
  const img = readPixels(layer.canvas, r), c = makeCanvas(r.w, r.h);
  fn(img);
  c.getContext('2d').putImageData(img, 0, 0);
  return c;
}

function replaceInside(ctx, r, c) {
  const sel = app.doc.selection;
  if (!sel) { ctx.clearRect(r.x, r.y, r.w, r.h); ctx.drawImage(c, r.x, r.y); return; }
  const tmp = app.doc.scratch('tmp'), x = tmp.getContext('2d');
  clipped(x, r, () => { x.clearRect(r.x, r.y, r.w, r.h); x.drawImage(c, r.x, r.y); x.globalCompositeOperation = 'destination-in'; blit(x, sel.mask, r); });
  ctx.globalCompositeOperation = 'destination-out'; blit(ctx, sel.mask, r);
  ctx.globalCompositeOperation = 'lighter'; blit(ctx, tmp, r);
  ctx.globalCompositeOperation = 'source-over';
}

/** A dialog whose sliders change the picture live behind it. */
async function liveDialog(title, controls, defaults, apply, { pad = 0, label = title } = {}) {
  const doc = app.doc;
  app.viewer.applyTransform();
  const layer = app.viewer.paintable();
  if (!layer) return false;
  let r = doc.contentBounds(layer, doc.selection?.bounds);
  if (!r) { toast(t('This layer is empty.'), { kind: 'warn' }); return false; }
  if (pad) { const b = doc.selection?.bounds || doc.full, x = Math.max(b.x, r.x - pad), y = Math.max(b.y, r.y - pad); r = { x, y, w: Math.min(b.x + b.w, r.x + r.w + pad) - x, h: Math.min(b.y + b.h, r.y + r.h + pad) - y }; }
  const o = { ...defaults }, src = readPixels(layer.canvas, r);
  let out = null, raf = 0;
  o.source = src;
  const run = () => {
    raf = 0;
    const img = new ImageData(new Uint8ClampedArray(src.data), r.w, r.h);
    apply(img, o);
    out = makeCanvas(r.w, r.h);
    out.getContext('2d').putImageData(img, 0, 0);
    doc.live = { layer, draw: ctx => replaceInside(ctx, r, out) };
    doc.invalidate(r);
  };
  const set = (k, v) => { o[k] = v; raf ||= setTimeout(run, 16); };
  run();
  const ok = await dialog({ title, width: 340, className: 'live-dlg', body: el('div.stack', ...controls(o, set)), onOpen: box => box.closest('.backdrop').classList.add('clear'), buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] });
  if (raf) { clearTimeout(raf); if (ok) run(); }
  doc.live = null;
  if (ok) doc.pixels(label, layer, r, ctx => replaceInside(ctx, r, out)); else doc.invalidate(r);
  return !!ok;
}

const S = (label, key, min, max, o, set, fmt) => el('div.prop', el('span.field-label', t(label)), slider(min, max, 1, o[key], v => set(key, v), fmt || String));

export const hueTool = () => liveDialog('Hue, saturation, lightness', (o, set) => [S('Hue', 'hue', -180, 180, o, set, v => `${v}°`), S('Saturation', 'saturation', -100, 100, o, set), S('Lightness', 'lightness', -100, 100, o, set)], { hue: 0, saturation: 0, lightness: 0 }, px.hueSatLight);
export const brightnessTool = () => liveDialog('Brightness and contrast', (o, set) => [S('Brightness', 'brightness', -100, 100, o, set), S('Contrast', 'contrast', -100, 100, o, set)], { brightness: 0, contrast: 0 }, px.brightContrast);
export const blurTool = () => liveDialog('Blur', (o, set) => [S('Radius', 'radius', 1, 80, o, set, v => `${v} px`)], { radius: 8 }, (img, o) => px.blur(img, o.radius), { pad: 100 });
export const sharpenTool = () => liveDialog('Sharpen', (o, set) => [S('Strength', 'amount', 5, 300, o, set, v => `${v} %`), S('Radius', 'radius', 1, 20, o, set, v => `${v} px`)], { amount: 80, radius: 2 }, px.sharpen);
export const levelsTool = () => liveDialog('Levels and curves', (o, set) => {
  const hist = px.histogram(o.source), signed = v => (v > 0 ? `+${v}` : `${v}`);
  return [S('Black point', 'black', 0, 250, o, set), S('Midtones', 'mid', -100, 100, o, set, signed), S('White point', 'white', 5, 255, o, set),
    curveEditor({ get: () => o.curve, histogram: () => hist, live: c => set('curve', c), commit: c => set('curve', c) })];
}, { black: 0, mid: 0, white: 255, curve: null }, px.levels);

const SEL_KINDS = [['grow', 'Grow'], ['shrink', 'Shrink'], ['soft', 'Soften edge'], ['border', 'Border']];
/** Grow, shrink or soften the selection, or keep only a ring along its edge; shown live on the canvas. */
export async function selectionTool(kind) {
  const doc = app.doc, old = doc?.selection;
  if (!old) { toast(t('Select an area first.'), { kind: 'info' }); return; }
  const o = { size: Math.max(2, Math.round(Math.min(doc.w, doc.h) / 100)), ...(prefs('selection') || {}), ...(typeof kind === 'string' ? { kind } : {}) };
  o.kind ||= 'grow';
  let next = old, timer = 0;
  const run = () => { timer = 0; next = doc.selectionFrom(px.changeMask(old.mask, old.bounds, o.kind, o.size)); doc.selection = next; doc.invalidate(); };
  const soon = () => { timer ||= setTimeout(run, 40); };
  run();
  const ok = await dialog({ title: 'Change selection', width: 340, className: 'live-dlg', onOpen: box => box.closest('.backdrop').classList.add('clear'), buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }],
    body: el('div.stack', selectEl(SEL_KINDS, o.kind, v => { o.kind = v; soon(); }), el('div.prop', el('span.field-label', t('Width')), slider(1, Math.max(50, Math.round(Math.min(doc.w, doc.h) / 5)), 1, o.size, v => { o.size = v; soon(); }, v => `${v} px`))) });
  if (timer) { clearTimeout(timer); if (ok) run(); }
  doc.selection = old;
  doc.invalidate();
  if (!ok) return;
  prefs('selection', { kind: o.kind, size: o.size });
  if (!next) { toast(t('Nothing is left of the selection.'), { kind: 'warn' }); return; }
  doc.change('Change selection', () => { doc.selection = next; });
}

export const lineArtTool = () => liveDialog('Clean up line art', (o, set) => [
  el('p.dlg-text', t('Removes the paper from a scan or photo of a sketch and keeps the lines on a transparent layer.')),
  S('Remove paper and smudges', 'threshold', 0, 100, o, set), S('Softness of the lines', 'softness', 0, 100, o, set),
  checkboxEl('Colour the lines with the current colour', false, v => set('color', v ? hexToRgb(state.color) : null))], { threshold: 35, softness: 40, color: null }, px.lineArt);

// ─── Text ─────────────────────────────────────────────────────────────────────

const FONTS = [['Handwriting', '"Segoe Print", "Bradley Hand", "Comic Sans MS", "Chalkboard SE", cursive'], ['Sans serif', 'system-ui, "Segoe UI", Helvetica, Arial, sans-serif'], ['Serif', 'Georgia, "Times New Roman", serif'], ['Monospace', 'ui-monospace, Menlo, Consolas, monospace'], ['Poster', 'Impact, "Arial Black", "Helvetica Neue", sans-serif']];

export async function textTool(at) {
  const doc = app.doc, o = { font: FONTS[0][0], size: Math.max(6, Math.round(doc.h / 18)), bold: false, italic: false, align: 'center', ...(prefs('text') || {}) };
  o.size = Math.min(Math.max(4, o.size), doc.h);
  const area = el('textarea.input.text-area', { rows: 3, placeholder: t('Text'), 'aria-label': t('Text') }), size = num(o.size, v => { o.size = v; show(); });
  const css = s => `${o.italic ? 'italic ' : ''}${o.bold ? '700 ' : ''}${s}px ${FONTS.find(f => f[0] === o.font)?.[1] || FONTS[1][1]}`;
  const show = () => { area.style.font = css(24); area.style.textAlign = o.align; };
  show();
  const ok = await dialog({ title: 'Add text', width: 460, validate: () => !!area.value.trim() && o.size > 0, buttons: [{ label: 'Cancel', value: null }, { label: 'Add', value: true, primary: true }],
    body: el('div.stack', area, el('div.row', field('Font', selectEl(FONTS.map(f => [f[0], f[0]]), o.font, v => { o.font = v; show(); })), field('Size (px)', size)), el('div.row', checkboxEl('Bold', o.bold, v => { o.bold = v; show(); }), checkboxEl('Italic', o.italic, v => { o.italic = v; show(); }), el('div.grow'), segmented([['left', 'Align left', 'alignLeft'], ['center', 'Align centre', 'alignCenter'], ['right', 'Align right', 'alignRight']], o.align, v => { o.align = v; show(); }))) });
  if (!ok) return;
  prefs('text', o);
  const lines = area.value.replace(/\s+$/, '').split('\n'), probe = makeCanvas(1, 1).getContext('2d'), lead = o.size * 1.25, pad = Math.ceil(o.size * 0.35);
  probe.font = css(o.size);
  const W = Math.max(...lines.map(l => probe.measureText(l).width)), c = makeCanvas(Math.min(MAX_SIDE, W + 2 * pad), Math.min(MAX_SIDE, lines.length * lead + 2 * pad)), x = c.getContext('2d');
  x.font = css(o.size); x.fillStyle = state.color; x.textBaseline = 'middle'; x.textAlign = o.align;
  lines.forEach((l, i) => x.fillText(l, o.align === 'left' ? pad : o.align === 'right' ? pad + W : pad + W / 2, pad + lead * (i + 0.5)));
  app.place(c, lines[0].trim().slice(0, 30), { at, label: 'Add text' });
}

// ─── Pen settings ─────────────────────────────────────────────────────────────

export async function penTool() {
  const p = { ...state.pen }, c = el('canvas.pen-curve', { width: 320, height: 160 }), pad = el('canvas.pen-pad', { width: 760, height: 260 }), read = el('span.muted', t('Draw here with your pen to test it.'));
  let last = null;
  const curve = () => { const x = c.getContext('2d'), ac = getComputedStyle(document.documentElement).getPropertyValue('--accent'); x.clearRect(0, 0, 320, 160); x.strokeStyle = 'rgba(128,128,140,.35)'; x.strokeRect(1, 1, 318, 158); x.strokeStyle = ac; x.lineWidth = 3; x.beginPath(); for (let i = 0; i <= 60; i++) x.lineTo(i / 60 * 320, 160 - Math.pow(i / 60, p.gamma) * 158); x.stroke(); if (last !== null) { x.fillStyle = ac; x.beginPath(); x.arc(last * 320, 160 - Math.pow(last, p.gamma) * 158, 7, 0, 7); x.fill(); } };
  let prev = null;
  const pt = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 760, (e.clientY - r.top) / r.height * 260]; };
  pad.addEventListener('pointerdown', e => { pad.setPointerCapture(e.pointerId); prev = pt(e); });
  pad.addEventListener('pointermove', e => {
    if (!prev) return;
    const q = pt(e), x = pad.getContext('2d');
    last = e.pointerType === 'pen' ? e.pressure : 0.5;
    x.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--text'); x.lineCap = 'round'; x.lineWidth = 1 + Math.pow(last, p.gamma) * 26;
    x.beginPath(); x.moveTo(...prev); x.lineTo(...q); x.stroke();
    prev = q;
    read.textContent = e.pointerType === 'pen' ? t('Pressure {p} %', { p: Math.round(last * 100) }) : t('This is not a pen, so there is no pressure to measure.');
    curve();
  });
  for (const n of ['pointerup', 'pointercancel']) pad.addEventListener(n, () => { prev = null; });
  curve();
  const g = Math.log2(p.gamma);
  const ok = await dialog({ title: 'Pen, mouse and touch', width: 440, body: el('div.stack',
    el('div.prop', el('span.field-label', t('Pen response (soft to firm)')), slider(-1.5, 1.5, 0.05, g, v => { p.gamma = 2 ** v; curve(); }, v => (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1)))), c, pad, read,
    checkboxEl('Vary the line with mouse and finger (slow is heavy, fast is light)', p.simulate, v => { p.simulate = v; }),
    checkboxEl('Hold still at the end of a stroke to get a perfect shape', p.quickShape, v => { p.quickShape = v; }),
    field('One finger', selectEl([['auto', 'Draws until a pen is used, then moves the canvas'], ['draw', 'Always draws'], ['pan', 'Always moves the canvas']], p.finger, v => { p.finger = v; }))) });
  if (ok) { state.pen = p; prefs('pen', p); }
}

// ─── Time-lapse ───────────────────────────────────────────────────────────────

export async function timelapseTool() {
  const doc = app.doc, n = doc.lapse.length;
  if (n < 3) { toast(t('Draw a little first. The time-lapse grows with every stroke.'), { kind: 'info', timeout: 5000 }); return; }
  if (!videoType()) { toast(t('Your browser cannot record videos.'), { kind: 'warn' }); return; }
  let i = 0, seconds = 10;
  const img = el('img.lapse-pic', { alt: '' }), urls = doc.lapse.map(b => URL.createObjectURL(b));
  img.src = urls[0];
  const timer = setInterval(() => { i = (i + 1) % (n + 12); img.src = urls[Math.min(i, n - 1)]; }, 90);
  const res = await dialog({ title: 'Time-lapse video', width: 480, body: el('div.stack', el('div.lapse-stage', img), el('p.dlg-text', t('{n} steps recorded. The video is made on this device and takes as long as it plays.', { n })), el('div.prop', el('span.field-label', t('Length')), segmented([[5, '5 s'], [10, '10 s'], [20, '20 s'], [30, '30 s']], seconds, v => { seconds = v; }))), buttons: [{ label: 'Cancel', value: null }, { label: 'Save video', value: true, primary: true }] });
  clearInterval(timer);
  urls.forEach(u => URL.revokeObjectURL(u));
  if (!res) return;
  const p = progress('Recording video…');
  try {
    const v = await makeVideo(doc, { seconds, onProgress: f => p.set(f) });
    p.done();
    await app.saveFile(new Uint8Array(await v.blob.arrayBuffer()), `${stem(doc.name)}.${v.ext}`, v.blob.type);
  } catch (err) { console.error(err); toast(t('The export failed: {msg}', { msg: err.message }), { kind: 'error', timeout: 7000 }); } finally { p.done(); }
}
