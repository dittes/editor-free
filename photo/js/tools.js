// tools.js
// Dialogs for whole-image tasks: resize, compress, convert / export,
// watermark and batch conversion. Each one ends in an undo step or a download.

import { state, select, prefs } from './store.js';
import { el, dialog, field, segmented, selectEl, checkboxEl, colorRow, slider, toast, formatBytes, pickFiles, nextFrame } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { uid, ADJUST_DEFAULTS } from './doc.js';
import { PRESETS } from './pixels.js';
import * as ops from './ops.js';
import { emptySlots } from './templates.js';

let app = null;
export function initTools(a) { app = a; }

const isMobile = () => document.body.classList.contains('mobile');

// ─── Resize ───────────────────────────────────────────────────────────────────

export const SIZE_PRESETS = [
  ['', 'Custom'],
  ['1080x1080', 'Instagram post (1080 × 1080)'],
  ['1080x1350', 'Instagram portrait (1080 × 1350)'],
  ['1080x1920', 'Story / Reel (1080 × 1920)'],
  ['1200x630', 'Facebook / LinkedIn link (1200 × 630)'],
  ['1600x900', 'X / Twitter post (1600 × 900)'],
  ['1280x720', 'YouTube thumbnail (1280 × 720)'],
  ['1920x1080', 'Full HD (1920 × 1080)'],
  ['3840x2160', '4K UHD (3840 × 2160)'],
  ['800x800', 'Online shop product (800 × 800)'],
  ['400x400', 'Profile picture (400 × 400)'],
];

export async function resizeTool() {
  const doc = app.doc;
  const crop = doc.cropPx();
  const cur = doc.outputSize;
  let unit = 'px', lock = Math.abs(doc.scale.x - doc.scale.y) < 1e-6, preset = '';
  const wIn = el('input.input.num', { type: 'number', min: 1, max: 30000, value: cur.w });
  const hIn = el('input.input.num', { type: 'number', min: 1, max: 30000, value: cur.h });
  const unitLabel = () => (unit === 'px' ? 'px' : '%');
  const uw = el('span.unit', 'px'), uh = el('span.unit', 'px');
  const ratio = crop.w / crop.h;
  const info = el('p.dlg-hint');
  const note = el('p.dlg-hint.warn-text');
  const values = () => {
    const a = +wIn.value || 1, b = +hIn.value || 1;
    return unit === 'px' ? { w: Math.round(a), h: Math.round(b) } : { w: Math.round(crop.w * a / 100), h: Math.round(crop.h * b / 100) };
  };
  const update = () => {
    const v = values();
    const mp = (v.w * v.h / 1e6).toFixed(1);
    info.textContent = t('New size: {w} × {h} px ({mp} megapixels). Original: {ow} × {oh} px.', { w: v.w, h: v.h, mp, ow: Math.round(crop.w), oh: Math.round(crop.h) });
    note.textContent = v.w > crop.w * 1.01 || v.h > crop.h * 1.01 ? t('Enlarging cannot add detail; the photo may look soft.') : '';
    const pr = preset && preset.split('x').map(Number);
    if (pr && Math.abs(pr[0] / pr[1] - ratio) > 0.01) note.textContent = t('The photo will be cropped from the centre to fit {w} × {h}.', { w: pr[0], h: pr[1] });
  };
  const sync = from => {
    preset = '';
    presetSel.value = '';
    if (!lock) return update();
    if (unit === '%') { if (from === 'w') hIn.value = wIn.value; else wIn.value = hIn.value; }
    else if (from === 'w') hIn.value = Math.max(1, Math.round(+wIn.value / ratio));
    else wIn.value = Math.max(1, Math.round(+hIn.value * ratio));
    update();
  };
  wIn.addEventListener('input', () => sync('w'));
  hIn.addEventListener('input', () => sync('h'));
  const lockBox = checkboxEl('Keep proportions', lock, v => { lock = v; if (v) sync('w'); });
  const presetSel = selectEl(SIZE_PRESETS, '', v => {
    preset = v;
    if (!v) return update();
    const [w, h] = v.split('x').map(Number);
    unit = 'px'; unitSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.textContent === 'px')));
    uw.textContent = uh.textContent = 'px';
    wIn.value = w; hIn.value = h;
    update();
  });
  const unitSeg = segmented([['px', 'px'], ['%', '%']], unit, v => {
    const cv = values();
    unit = v;
    uw.textContent = uh.textContent = unitLabel();
    if (v === '%') { wIn.value = Math.round(cv.w / crop.w * 100); hIn.value = Math.round(cv.h / crop.h * 100); }
    else { wIn.value = cv.w; hIn.value = cv.h; }
    update();
  });
  const quick = el('div.row.gap.wrap', ...[25, 50, 75, 100].map(p => el('button.chip', { type: 'button', onclick: () => {
    unit = 'px'; uw.textContent = uh.textContent = 'px';
    unitSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.textContent === 'px')));
    wIn.value = Math.round(crop.w * p / 100); hIn.value = Math.round(crop.h * p / 100); lock = true; lockBox.input.checked = true; preset = ''; presetSel.value = ''; update();
  } }, `${p} %`)));
  update();
  const body = el('div.stack',
    field('Preset', presetSel),
    el('div.row.gap.end',
      field('Width', el('div.row', wIn, uw)),
      el('span.times', '×'),
      field('Height', el('div.row', hIn, uh)),
      el('div.grow'), unitSeg),
    lockBox, quick, info, note);
  const ok = await dialog({ title: 'Resize image', body, width: 480, buttons: [{ label: 'Cancel', value: null }, { label: 'Resize', value: true, primary: true }] });
  if (!ok) return;
  const v = values();
  const pr = preset && preset.split('x').map(Number);
  doc.change('Resize image', () => {
    if (pr && Math.abs(pr[0] / pr[1] - ratio) > 0.01) {
      // Crop the centre to the preset's shape first
      const { W, H } = doc.oriented;
      const r = pr[0] / pr[1];
      let cw = crop.w, ch = crop.h;
      if (cw / ch > r) cw = ch * r; else ch = cw / r;
      const cx = crop.x + crop.w / 2, cy = crop.y + crop.h / 2;
      doc.crop = { x: (cx - cw / 2) / W, y: (cy - ch / 2) / H, w: cw / W, h: ch / H };
    }
    const c = doc.cropPx();
    doc.scale = { x: v.w / c.w, y: v.h / c.h };
  });
  toast(t('Resized to {w} × {h} px', { w: v.w, h: v.h }), { kind: 'success' });
}

// ─── Compress ─────────────────────────────────────────────────────────────────

const LEVELS = [
  ['high', 'High quality', 'Hardly any visible difference', 0.9],
  ['balanced', 'Balanced', 'Good for web pages and e-mail', 0.78],
  ['small', 'Small file', 'For messengers and slow connections', 0.6],
  ['target', 'Target size', 'Pick the size the file must not exceed', null],
];
const PNG_LEVELS = [
  ['high', 'Lossless', 'Same pixels, better compression', 0],
  ['balanced', '256 colours', 'Usually much smaller; fine for graphics and screenshots', 256],
  ['small', '64 colours', 'Smallest; can show banding in photos', 64],
];

export async function compressTool() {
  const doc = app.doc;
  const support = { webp: await ops.canEncode('webp') };
  const srcFmt = ops.formatFromMime(doc.mime);
  let format = (doc.template ? doc.isTransparent : srcFmt === 'png' || doc.isTransparent) ? 'png' : srcFmt === 'webp' && support.webp ? 'webp' : 'jpeg';
  let level = 'balanced', maxSide = 0, targetKB = doc.template ? 500 : Math.max(50, Math.round(doc.sourceBytes.length / 1024 / 3 / 10) * 10);
  const original = doc.template ? 0 : doc.sourceBytes.length;   // a design has no file to compare with
  const results = {};
  let canvas = null, token = 0;
  const list = el('div.choice-list');
  const targetIn = el('input.input.num', { type: 'number', min: 5, max: 100000, value: targetKB, style: { width: '84px' } });
  const now = !original ? null : el('div.compress-now', el('span', t('Current file')), el('strong', formatBytes(original)));

  const buildList = () => {
    const lv = format === 'png' ? PNG_LEVELS : LEVELS;
    if (!lv.some(l => l[0] === level)) level = 'balanced';
    list.replaceChildren(...lv.map(([id, title, desc]) => {
      const input = el('input', { type: 'radio', name: 'clevel', checked: id === level, onchange: () => { level = id; } });
      const size = el('span.choice-size', t('Calculating…'));
      results[id] = { el: size };
      return el('label.choice', input, el('div.grow', el('strong', t(title)), el('span', t(desc)),
        id === 'target' ? el('div.row.gap', targetIn, el('span', 'KB')) : null), size);
    }));
  };
  let builtFor = null;
  const compute = async () => {
    const my = ++token;
    // Rebuild the cards only when switching between PNG and lossy formats, so the KB field keeps focus
    if (builtFor !== (format === 'png')) { buildList(); builtFor = format === 'png'; }
    else for (const r of Object.values(results)) { r.el.textContent = t('Calculating…'); r.el.className = 'choice-size'; delete r.bytes; }
    await nextFrame();
    const s = doc.outputSize;
    const k = maxSide && Math.max(s.w, s.h) > maxSide ? maxSide / Math.max(s.w, s.h) : 1;
    canvas = ops.renderDoc(doc, { width: s.w * k, height: s.h * k, fast: false });
    const lv = format === 'png' ? PNG_LEVELS : LEVELS;
    for (const [id, , , q] of lv) {
      if (my !== token) return;
      let bytes, quality = q;
      try {
        if (id === 'target') ({ bytes, quality } = await ops.encodeToTarget(canvas, format, (+targetIn.value || 1) * 1024));
        else bytes = await ops.encodeCanvas(canvas, { format, quality: q, colors: format === 'png' ? q : undefined });
      } catch (err) { results[id].el.textContent = err.message; continue; }
      if (my !== token) return;
      Object.assign(results[id], { bytes, quality });
      const saved = 1 - bytes.length / original;
      results[id].el.replaceChildren(...[el('b', formatBytes(bytes.length)), !original ? null : saved > 0.005 ? el('em', `−${Math.round(saved * 100)} %`) : el('span', t('No gain')),
        quality && format !== 'png' && id === 'target' ? el('span', t('Quality {q}', { q: Math.round(quality * 100) })) : null].filter(Boolean));
    }
  };
  targetIn.addEventListener('change', () => { level = 'target'; compute(); });
  const fmtSeg = segmented([['jpeg', 'JPEG'], ...(support.webp ? [['webp', 'WebP']] : []), ['png', 'PNG']], format, v => { format = v; compute(); });
  const sideSel = selectEl([[0, 'Keep size'], [3840, '3840 px (4K)'], [2560, '2560 px'], [1920, '1920 px (Full HD)'], [1280, '1280 px'], [800, '800 px']], 0, v => { maxSide = +v; compute(); });
  const body = el('div.stack', now,
    el('div.row.gap.wrap', field('Format', fmtSeg), field('Longest side', sideSel)),
    list,
    el('p.dlg-hint', t('Sizes are the real results for this photo, calculated on your device. Metadata is removed.')));
  setTimeout(compute, 30);
  const ok = await dialog({ title: 'Compress image', body, width: 520, buttons: [{ label: 'Cancel', value: null }, { label: 'Save compressed copy…', value: true, primary: true }],
    validate: async () => { while (!results[level]?.bytes) await new Promise(r => setTimeout(r, 80)); return true; } });
  token++;
  if (!ok) return;
  const name = `${ops.stem(doc.name)}-compressed.${ops.FORMATS[format].ext}`;
  await app.saveBytesAs(results[level].bytes, name, format);
}

// ─── Convert / export ─────────────────────────────────────────────────────────

/**
 * Save a copy in any format. Used for File → Export, Save as and the Convert task.
 * Returns {bytes, format, name} when saved, or null.
 */
export async function convertTool({ title = 'Convert format', save = true, defaultFormat } = {}) {
  const doc = app.doc;
  const support = { webp: await ops.canEncode('webp'), avif: await ops.canEncode('avif') };
  const srcFmt = ops.formatFromMime(doc.mime);
  const convert = title === 'Convert format';
  let format = support[defaultFormat] === false ? 'png' : defaultFormat;   // Safari cannot write WebP
  if (!format && convert) format = srcFmt === 'jpeg' ? (support.webp ? 'webp' : 'png') : 'jpeg';
  if (!format) format = srcFmt && srcFmt !== 'ico' && (support[srcFmt] ?? true) ? srcFmt : 'jpeg';
  if (!defaultFormat && doc.isTransparent && !ops.FORMATS[format].alpha) format = 'png';
  if (!defaultFormat && doc.template && !doc.isTransparent) format = 'jpeg';
  const empty = emptySlots(doc).length;
  if (empty) toast(t('Frames without a photo stay empty: {n}', { n: empty }), { kind: 'warn', timeout: 5000 });
  let quality = 0.9;
  const sizes = {};
  let canvas = null, token = 0;
  const cards = el('div.format-cards');
  const fmts = [['jpeg', 'JPG', 'Photos. Small files, no transparency.'], ['png', 'PNG', 'Graphics and screenshots. Lossless, keeps transparency.'],
    ['webp', 'WebP', 'Modern web format. Smaller than JPG, keeps transparency.'], ['avif', 'AVIF', 'Newest format. The smallest files.'],
    ['ico', 'ICO', 'Website and Windows icon (16–256 px).']];
  const qRow = slider(0.3, 1, 0.01, quality, v => { quality = v; compute(true); }, v => `${Math.round(v * 100)} %`);
  const qField = field('Quality', qRow);
  const metaNote = el('p.dlg-hint');
  const nameIn = el('input.input', { value: `${ops.stem(doc.name)}.${ops.FORMATS[format].ext}` });
  const draw = () => {
    cards.replaceChildren(...fmts.map(([id, label, desc]) => {
      const ok = support[id] ?? true;
      const b = el(`button.format-card${id === format ? '.on' : ''}`, { type: 'button', disabled: !ok, onclick: () => { format = id; nameIn.value = `${ops.stem(nameIn.value)}.${ops.FORMATS[id].ext}`; draw(); compute(); } },
        el('strong', label), el('span', ok ? t(desc) : t('Not supported by this browser')),
        el('b.fc-size', sizes[`${id}`] ? formatBytes(sizes[id]) : ok ? '…' : ''));
      return b;
    }));
    qField.style.display = ops.FORMATS[format].lossy ? '' : 'none';
    const keeps = format === 'jpeg' && doc.mime === 'image/jpeg' && doc.meta !== 'none';
    metaNote.textContent = format === 'ico' ? t('Square icon sizes 16, 24, 32, 48, 64, 128 and 256 px; non-square photos get transparent padding.')
      : keeps ? t(doc.meta === 'all' ? 'Camera details and location are kept (change this in the Metadata panel).' : 'Camera details are kept, the location is removed (change this in the Metadata panel).')
      : t('No metadata is included.');
  };
  const compute = async (onlyCurrent = false) => {
    const my = ++token;
    await nextFrame();
    if (!canvas) { const s = doc.outputSize; canvas = ops.renderDoc(doc, { width: s.w, height: s.h, fast: false }); }
    const list = onlyCurrent ? [format] : [format, ...fmts.map(f => f[0]).filter(f => f !== format)];
    for (const f of list) {
      if (my !== token) return;
      if (!(support[f] ?? true)) continue;
      try { sizes[f] = (await ops.encodeCanvas(canvas, { format: f, quality })).length; } catch { sizes[f] = 0; }
      if (my !== token) return;
      draw();
    }
  };
  draw();
  setTimeout(compute, 30);
  const body = el('div.stack', cards, qField, field('File name', nameIn), metaNote);
  const ok = await dialog({ title, body, width: 560, buttons: [{ label: 'Cancel', value: null }, { label: save ? 'Save…' : 'Export', value: true, primary: true }] });
  token++;
  if (!ok) return null;
  const out = await app.withProgress('Exporting…', () => ops.exportDoc(doc, { format, quality }));
  const name = nameIn.value.trim() || `${ops.stem(doc.name)}.${ops.FORMATS[format].ext}`;
  const handle = await app.saveBytesAs(out.bytes, name, format);
  if (handle === false) return null;
  return { bytes: out.bytes, format, quality, name: handle?.name || name, handle };
}

// ─── Watermark ────────────────────────────────────────────────────────────────

export async function watermarkTool() {
  const doc = app.doc;
  const prev = JSON.parse(localStorage.getItem('photostudio.watermark') || 'null');
  const o = { id: uid(), type: 'watermark', text: prev?.text || '© ' + new Date().getFullYear(), color: prev?.color || '#ffffff', opacity: prev?.opacity ?? 0.5, size: prev?.size ?? 0.05, angle: prev?.angle ?? 0, tiled: prev?.tiled ?? false, pos: prev?.pos || 'br', font: 'sans' };
  let kind = 'text', assetId = null;
  const canvas = el('canvas.wm-preview');
  const drawPreview = () => {
    const s = doc.outputSize;
    const k = Math.min(1, (isMobile() ? 320 : 300) / Math.max(s.w, s.h));
    doc.objects.push(o);
    try { ops.renderDoc(doc, { width: s.w * k, height: s.h * k, canvas }); } finally { doc.objects.pop(); }
  };
  let raf = 0;
  const redraw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(drawPreview); };
  const textIn = el('input.input', { value: o.text, oninput: e => { o.text = e.target.value; redraw(); } });
  const imgBtn = el('button.btn', { type: 'button', onclick: async () => {
    const [f] = await pickFiles({ accept: 'image/*' });
    if (!f) return;
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const img = await ops.decodeImage(bytes, ops.sniffMime(bytes));
      assetId = doc.addAsset(bytes, f.type, img.preview);
      o.asset = assetId; o.size = Math.max(o.size, 0.06);
      imgBtn.textContent = f.name;
      redraw();
    } catch { toast(t('That image could not be read.'), { kind: 'error' }); }
  } }, t('Choose image…'));
  const textFields = el('div.stack', field('Text', textIn), field('Colour', colorRow(o.color, v => { o.color = v; redraw(); })));
  const imgFields = el('div.stack', field('Logo or signature image', imgBtn), el('p.dlg-hint', t('PNG with a transparent background works best.')));
  imgFields.style.display = 'none';
  const posGrid = el('div.pos-grid', ...['tl', 'tc', 'tr', 'cl', 'cc', 'cr', 'bl', 'bc', 'br'].map(p => el('button', { type: 'button', 'aria-label': p, 'aria-pressed': String(o.pos === p), onclick: e => {
    o.pos = p; o.tiled = false; tileBox.input.checked = false;
    posGrid.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
    redraw();
  } })));
  const tileBox = checkboxEl('Tile across the photo', o.tiled, v => { o.tiled = v; redraw(); });
  const body = el('div.split-dlg',
    el('div.stack',
      segmented([['text', 'Text'], ['image', 'Image']], kind, v => {
        kind = v; textFields.style.display = v === 'text' ? '' : 'none'; imgFields.style.display = v === 'image' ? '' : 'none';
        if (v === 'text') delete o.asset; else if (assetId) o.asset = assetId;
        redraw();
      }),
      textFields, imgFields,
      field('Size', slider(0.02, 0.25, 0.005, o.size, v => { o.size = v; redraw(); }, v => `${Math.round(v * 100)} %`)),
      field('Opacity', slider(0.05, 1, 0.05, o.opacity, v => { o.opacity = v; redraw(); }, v => `${Math.round(v * 100)} %`)),
      field('Angle', slider(-90, 90, 1, o.angle, v => { o.angle = v; redraw(); }, v => `${v}°`)),
      field('Placement', el('div.row.gap', posGrid, tileBox))),
    el('div.preview', canvas));
  setTimeout(drawPreview, 20);
  const ok = await dialog({ title: 'Add watermark', body, width: 680, buttons: [{ label: 'Cancel', value: null }, { label: 'Add watermark', value: true, primary: true }],
    validate: () => { if (kind === 'image' && !o.asset) { toast(t('Choose an image first.'), { kind: 'warn' }); return false; } if (kind === 'text' && !o.text.trim()) return false; return true; } });
  if (!ok) return;
  localStorage.setItem('photostudio.watermark', JSON.stringify({ text: o.text, color: o.color, opacity: o.opacity, size: o.size, angle: o.angle, tiled: o.tiled, pos: o.pos }));
  doc.change('Add watermark', () => doc.objects.push(o));
  select('img', o.id);
}

// ─── Batch convert ────────────────────────────────────────────────────────────

export async function batchTool(initialFiles = null) {
  let files = initialFiles ? [...initialFiles] : [];
  const support = { webp: await ops.canEncode('webp'), avif: await ops.canEncode('avif') };
  let format = 'jpeg', quality = 0.85, maxSide = 0, meta = 'none', suffix = '', look = '';
  const copied = prefs('look');
  const listEl = el('div.batch-list');
  const count = el('span.muted');
  const renderList = () => {
    count.textContent = files.length ? t('{n} files, {size}', { n: files.length, size: formatBytes(files.reduce((a, f) => a + f.size, 0)) }) : '';
    listEl.replaceChildren(...(files.length ? files.map((f, i) => el('div.batch-item',
      el('span', { html: icon('photo', 15) }), el('span.bi-name', f.name), el('span.muted', formatBytes(f.size)),
      el('button.icon-btn.sm', { type: 'button', 'aria-label': t('Remove'), html: icon('close', 13), onclick: () => { files.splice(i, 1); renderList(); } })))
      : [el('div.batch-empty', el('span', { html: icon('images', 28) }), el('span', t('Add photos, or drop them here.')))]));
  };
  const add = list => { files.push(...[...list].filter(f => /^image\//.test(f.type) || ops.isImageName(f.name))); renderList(); };
  const addBtn = el('button.btn', { type: 'button', onclick: async () => add(await pickFiles({ accept: 'image/*,.heic,.heif,.tif,.tiff,.dng,.cr2,.cr3,.nef,.arw,.orf,.rw2,.raf', multiple: true })) }, el('span', { html: icon('plus', 15) }), t('Add photos…'));
  listEl.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); });
  listEl.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); add(e.dataTransfer.files); });
  const qField = field('Quality', slider(0.3, 1, 0.01, quality, v => { quality = v; }, v => `${Math.round(v * 100)} %`));
  const fmtSel = selectEl([['jpeg', 'JPG'], ['png', 'PNG'], ...(support.webp ? [['webp', 'WebP']] : []), ...(support.avif ? [['avif', 'AVIF']] : [])], format, v => { format = v; qField.style.display = ops.FORMATS[v].lossy ? '' : 'none'; });
  renderList();
  const body = el('div.stack',
    el('div.row.gap', addBtn, el('div.grow'), count),
    listEl,
    el('div.row.gap.wrap', field('Convert to', fmtSel),
      field('Longest side', selectEl([[0, 'Keep size'], [3840, '3840 px'], [2560, '2560 px'], [1920, '1920 px'], [1280, '1280 px'], [1080, '1080 px'], [800, '800 px']], 0, v => { maxSide = +v; })),
      field('Look', selectEl([['', 'Unchanged'], ...(copied ? [['copied', 'Copied adjustments']] : []), ...PRESETS.filter(([id]) => !['none', 'auto'].includes(id))], '', v => { look = v; }))),
    qField,
    field('Metadata', segmented([['none', 'Remove all (incl. GPS)'], ['camera', 'Keep camera details']], meta, v => { meta = v; }), 'Camera details can only be kept in JPG files. The location is always removed.'),
    field('Add to file names', el('input.input', { placeholder: t('e.g. -web'), oninput: e => { suffix = e.target.value; } })));
  const ok = await dialog({ title: 'Batch convert & strip EXIF', body, width: 560,
    buttons: [{ label: 'Cancel', value: null }, { label: 'Convert & download', value: true, primary: true }],
    validate: () => { if (!files.length) { toast(t('Add photos first.'), { kind: 'warn' }); return false; } return true; } });
  if (!ok) return;
  const out = [];
  const failed = [];
  const used = new Set();
  await app.withProgress('Converting…', async set => {
    for (let i = 0; i < files.length; i++) {
      set(i / files.length, t('Converting {i} of {n}…', { i: i + 1, n: files.length }));
      try {
        const bytes = new Uint8Array(await files[i].arrayBuffer());
        const r = await ops.convertFile(bytes, { format, quality, maxSide, keepCamera: meta === 'camera', name: files[i].name,
          adjustments: look && { ...ADJUST_DEFAULTS, ...(look === 'copied' ? copied : { filterPreset: look }) } });
        let name = `${ops.stem(files[i].name)}${suffix}.${ops.FORMATS[format].ext}`;
        for (let n = 2; used.has(name); n++) name = `${ops.stem(files[i].name)}${suffix}-${n}.${ops.FORMATS[format].ext}`;
        used.add(name);
        out.push({ name, bytes: r.bytes });
      } catch (err) { console.warn(err); failed.push(files[i].name); }
    }
    set(1);
  });
  if (out.length) await app.downloadMany(out, `photos-${ops.FORMATS[format].ext}.zip`);
  const before = files.reduce((a, f) => a + f.size, 0), after = out.reduce((a, f) => a + f.bytes.length, 0);
  if (failed.length) toast(t('{n} files could not be read: {names}', { n: failed.length, names: failed.join(', ') }), { kind: 'warn', timeout: 7000 });
  else toast(t('{n} photos converted: {before} → {after}', { n: out.length, before: formatBytes(before), after: formatBytes(after) }), { kind: 'success', timeout: 5000 });
}

void state;
