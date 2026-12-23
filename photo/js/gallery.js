// gallery.js
// Choosing a template, passport photos and their print sheet, and putting photos
// into the frames of a design.

import { el, dialog, field, segmented, selectEl, checkboxEl, toast, pickFiles, nextFrame } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { uid } from './doc.js';
import { select } from './store.js';
import * as ops from './ops.js';
import { GROUPS, COLLAGE_SIZES, PASSPORTS, passportTemplate, sized, createDesign, previewDesign, samplePictures, templateFonts, emptySlots } from './templates.js';
import { cutAsset } from './ai.js';

let app = null;
export function initGallery(a) { app = a; }

const ACCEPT = 'image/*,.heic,.heif,.avif,.webp';
const MAX_SIDE = 3000;

// ─── Pictures in a design ─────────────────────────────────────────────────────

/** Read image files into assets of the document. Unreadable files are reported and left out. */
async function readPictures(doc, files) {
  const ids = [], failed = [];
  await app.withProgress('Opening…', async () => {
    for (const f of files) {
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const img = await ops.decodeImage(bytes, ops.sniffMime(bytes));
        ids.push(addPicture(doc, img.bitmap));
        img.bitmap.close?.();
        if (img.preview !== img.bitmap) img.preview.close?.();
      } catch (err) { console.warn(err); failed.push(f.name); }
    }
  });
  if (failed.length) toast(t('{n} files could not be read: {names}', { n: failed.length, names: failed.join(', ') }), { kind: 'warn', timeout: 7000 });
  return ids;
}

/** Keep a copy of a picture as an asset, no larger than a design can use. */
function addPicture(doc, source) {
  const k = Math.min(1, MAX_SIDE / Math.max(source.width, source.height));
  const c = ops.newCanvas(source.width * k, source.height * k);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return doc.addAsset(null, 'image/png', c);
}

const setPicture = (o, asset) => { Object.assign(o, { asset, zoom: 1, px: 0, py: 0, rot: 0, flipH: false, flipV: false }); delete o.original; };

/** Put pictures into the frame with id first, then into the empty frames that follow. */
async function placePictures(doc, ids, first = null) {
  const start = first && doc.findObject(first)?.obj;
  const slots = [...(start ? [start] : []), ...emptySlots(doc).filter(o => o !== start)];
  const filled = [];
  if (!ids.length) return;
  doc.change(ids.length > 1 ? 'Add photos' : 'Add photo', () => {
    ids.slice(0, slots.length).forEach((id, i) => { setPicture(slots[i], id); filled.push(slots[i].id); });
    for (const id of ids.slice(slots.length)) doc.objects.push(freePicture(doc, id));
  });
  if (filled.length) select('img', filled[0]);
  // Product frames show the product without its background
  for (const id of filled) {
    const o = doc.findObject(id)?.obj;
    if (o?.cut && !hasTransparency(doc.assets.get(o.asset).bitmap)) { if (!(await cutObject(doc, id))) break; }
  }
}

/** A picture that is not tied to a frame, about half the size of the document. */
function freePicture(doc, assetId) {
  const a = doc.assets.get(assetId), { W, H } = doc.oriented, c = doc.cropPx();
  const k = Math.min(c.w * 0.5 / a.w, c.h * 0.5 / a.h);
  const w = a.w * k / W, h = a.h * k / H;
  return { id: uid(), type: 'image', asset: assetId, x: (c.x + c.w / 2) / W - w / 2, y: (c.y + c.h / 2) / H - h / 2, w, h, zoom: 1, px: 0, py: 0, opacity: 1, slot: false };
}

function hasTransparency(canvas) {
  const c = ops.newCanvas(64, 64), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, 64, 64);
  const d = ctx.getImageData(0, 0, 64, 64).data;
  let clear = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 20) clear++;
  return clear > 40;
}

/** Remove the background of a picture on a design. */
export async function cutObject(doc, id) {
  const o = doc.findObject(id)?.obj;
  if (!o?.asset) return false;
  const before = o.asset;
  const asset = await cutAsset(doc, before, { trim: o.fit === 'contain' });
  const now = doc.findObject(id)?.obj;
  if (!asset || now?.asset !== before) return false;
  doc.change('Remove background', () => {
    now.original = before; now.asset = asset;
    if (o.fit === 'contain') { now.px = 0; now.py = 0; }
  });
  return true;
}

/** Choose photos for a frame (and the empty ones after it), or replace the one it holds. */
export async function chooseForFrame(id) {
  const doc = app.doc, o = doc?.findObject(id)?.obj;
  if (!o) return;
  const files = await pickFiles({ accept: ACCEPT, multiple: !o.asset && emptySlots(doc).length > 1 });
  if (files.length) await placePictures(doc, await readPictures(doc, files), id);
}

/** Photos dropped on, pasted into or inserted into the open document. */
export async function insertPhotos(files = null, frameId = null) {
  const doc = app.doc;
  files ||= await pickFiles({ accept: ACCEPT, multiple: true });
  if (!files.length) return;
  const ids = await readPictures(doc, files);
  await placePictures(doc, ids, frameId);
  if (!doc.template && ids.length) select('img', doc.objects.at(-1).id);
}

// ─── Opening a design ─────────────────────────────────────────────────────────

/** Open a template in a new tab; the photo that is open now goes into its first frame. */
export async function openDesign(tpl, { files = null } = {}) {
  const from = app.doc;
  let picture = null;
  if (!files?.length && from && !from.template) {
    const s = from.outputSize, k = Math.min(1, MAX_SIDE / Math.max(s.w, s.h));
    picture = ops.renderDoc(from, { width: s.w * k, height: s.h * k });
  }
  const doc = await createDesign(tpl);
  app.addDoc(doc);
  if (files?.length) await insertPhotos(files);
  else if (picture) await placePictures(doc, [addPicture(doc, picture)]);
  else if (tpl.kind === 'passport') await chooseForFrame(doc.objects[0].id);
  return doc;
}

// ─── Template gallery ─────────────────────────────────────────────────────────

let collageSize = COLLAGE_SIZES[0][0];

export async function templatesTool({ group = 'social', files = null } = {}) {
  await templateFonts();
  const pictures = { ...samplePictures() };
  const from = app.doc, own = from && !from.template;
  if (own) {
    // Show the designs with the photo that is open
    const s = from.outputSize, k = 480 / Math.max(s.w, s.h);
    const c = document.createElement('canvas');
    ops.renderDoc(from, { width: s.w * k, height: s.h * k, canvas: c });
    pictures.photos = [c, ...pictures.photos];
  }
  const cards = el('div.tpl-grid');
  const sizeSel = selectEl(COLLAGE_SIZES, collageSize, v => { collageSize = v; draw(); });
  const sizeField = field('Size', sizeSel);
  let close = null, token = 0;
  const draw = async () => {
    const my = ++token;
    sizeField.style.display = group === 'collage' ? '' : 'none';
    const list = GROUPS.find(g => g.id === group).items.map(it => sized(it, collageSize));
    const canvases = list.map(() => document.createElement('canvas'));
    cards.replaceChildren(...list.map((tpl, i) => el('button.tpl-card', { type: 'button', dataset: { id: tpl.id }, onclick: () => close(tpl) },
      el('span.tpl-pic', canvases[i]), el('strong', t(tpl.name)), el('span', `${tpl.w} × ${tpl.h}`))));
    for (let i = 0; i < list.length; i++) {
      await nextFrame();
      if (my !== token) return;
      const tpl = list[i], k = 400 / Math.max(tpl.w, tpl.h);
      ops.renderDoc(previewDesign(tpl, pictures, own ? 0 : i), { width: tpl.w * k, height: tpl.h * k, canvas: canvases[i] });
    }
  };
  const tabs = segmented([...GROUPS.map(g => [g.id, g.name]), ['passport', 'Passport photo']], group, v => { if (v === 'passport') close('passport'); else { group = v; draw(); } });
  const body = el('div.stack', el('div.row.gap.wrap.end', tabs, el('div.grow'), sizeField), cards);
  const res = await dialog({ title: 'Templates', body, width: 860, className: 'tpl-dialog', buttons: [{ label: 'Cancel', value: null }], onOpen: (_, c) => { close = c; draw(); } });
  token++;
  if (res === 'passport') return passportTool({ files });
  if (res) return openDesign(res, { files });
}

// ─── Passport photo ───────────────────────────────────────────────────────────

export async function passportTool({ files = null } = {}) {
  let spec = { ...(PASSPORTS.find(p => p.id === localStorage.getItem('photostudio.passport')) || PASSPORTS[0]) };
  const wIn = el('input.input.num', { type: 'number', min: 15, max: 120, step: 0.1, value: spec.w, oninput: () => { spec.w = +wIn.value; } });
  const hIn = el('input.input.num', { type: 'number', min: 15, max: 120, step: 0.1, value: spec.h, oninput: () => { spec.h = +hIn.value; } });
  const own = el('div.row.gap.end', field('Width', el('div.row', wIn, el('span.unit', 'mm'))), el('span.times', '×'), field('Height', el('div.row', hIn, el('span.unit', 'mm'))));
  const info = el('p.dlg-hint');
  const update = () => {
    own.style.display = spec.id === 'custom' ? '' : 'none';
    info.textContent = spec.max ? t('Head from chin to crown: {min} to {max} mm. A guide on the photo helps you place it.', { min: spec.min, max: spec.max }) : '';
  };
  const sel = selectEl(PASSPORTS.map(p => [p.id, p.name]), spec.id, v => { spec = { ...PASSPORTS.find(p => p.id === v) }; if (v === 'custom') { spec.w = +wIn.value; spec.h = +hIn.value; } update(); });
  update();
  const body = el('div.stack', field('Country or size', sel), own, info,
    el('p.dlg-hint.tpl-note', el('span', { html: icon('info', 15) }), el('span', t('Check the rules of your office before you hand it in. Many offices, for example in the US and the UK, refuse photos changed with software, and Germany only takes digital photos sent by a photographer or taken at the office.'))));
  const app0 = app.doc && !app.doc.template;
  const ok = await dialog({ title: 'Passport photo', body, width: 500, buttons: [{ label: 'Cancel', value: null }, { label: app0 || files?.length ? 'Continue' : 'Choose photo…', value: true, primary: true }],
    validate: () => { if (!(spec.w >= 15 && spec.w <= 120 && spec.h >= 15 && spec.h <= 120)) { toast(t('Enter a size between 15 and 120 mm.'), { kind: 'warn' }); return false; } return true; } });
  if (!ok) return;
  localStorage.setItem('photostudio.passport', spec.id);
  return openDesign(passportTemplate(spec), { files: files?.slice(0, 1) });
}

const PAPERS = [
  ['10x15', 'Photo paper 10 × 15 cm', 102, 152, 600], ['13x18', 'Photo paper 13 × 18 cm', 127, 178, 600], ['a4', 'A4', 210, 297, 300],
];

/** Where the copies go on a sheet, in millimetres: as many as fit, in the better orientation. */
export function sheetLayout(paper, pw, ph, limit = Infinity) {
  const [, , a, b] = PAPERS.find(p => p[0] === paper);
  const margin = 5, gap = 2;
  const fit = (W, H) => ({ W, H, cols: Math.floor((W - 2 * margin + gap) / (pw + gap)), rows: Math.floor((H - 2 * margin + gap) / (ph + gap)) });
  const best = [fit(a, b), fit(b, a)].sort((p, q) => q.cols * q.rows - p.cols * p.rows)[0];
  const x0 = (best.W - best.cols * (pw + gap) + gap) / 2, y0 = (best.H - best.rows * (ph + gap) + gap) / 2;
  const cells = [];
  for (let r = 0; r < best.rows; r++) for (let c = 0; c < best.cols; c++) if (cells.length < limit) cells.push({ x: x0 + c * (pw + gap), y: y0 + r * (ph + gap) });
  return { W: best.W, H: best.H, cells };
}

export async function printSheetTool() {
  const doc = app.doc;
  if (!doc?.guide) return;
  if (emptySlots(doc).length) return toast(t('Choose a photo first.'), { kind: 'warn' });
  const { w: pw, h: ph } = doc.guide;
  let paper = '10x15', lines = true;
  const full = ops.renderDoc(doc, { fast: false });
  const canvas = el('canvas.wm-preview'), count = el('p.dlg-hint');
  const plan = () => sheetLayout(paper, pw, ph);
  const draw = () => {
    const s = plan(), k = 300 / Math.max(s.W, s.H) * 2;
    canvas.width = s.W * k; canvas.height = s.H * k;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high'; ctx.strokeStyle = '#adb5bd';
    for (const c of s.cells) { ctx.drawImage(full, c.x * k, c.y * k, pw * k, ph * k); if (lines) ctx.strokeRect(c.x * k, c.y * k, pw * k, ph * k); }
    count.textContent = t('{n} photos of {w} × {h} mm on one sheet. Print it at 100\u00a0%, without fitting to the page.', { n: s.cells.length, w: pw, h: ph });
  };
  draw();
  const body = el('div.split-dlg',
    el('div.stack', field('Paper', selectEl(PAPERS.map(p => [p[0], p[1]]), paper, v => { paper = v; draw(); })), checkboxEl('Cutting lines', lines, v => { lines = v; draw(); }), count),
    el('div.preview', canvas));
  const ok = await dialog({ title: 'Print sheet', body, width: 640, buttons: [{ label: 'Cancel', value: null }, { label: 'Create sheet', value: true, primary: true }] });
  if (!ok) return;
  const s = plan(), dpi = PAPERS.find(p => p[0] === paper)[4], px = mm => mm / 25.4 * dpi;
  if (!s.cells.length) return;
  const sheet = await createDesign({
    id: 'sheet', kind: 'sheet', name: 'Passport photo sheet', w: Math.round(px(s.W)), h: Math.round(px(s.H)), dpi,
    make: () => s.cells.flatMap(c => {
      const at = { x: px(c.x), y: px(c.y), w: px(pw), h: px(ph) };
      return [{ type: 'image', ...at, copy: true }, ...(lines ? [{ type: 'rect', ...at, fill: null, stroke: '#adb5bd', width: 0.0012, radius: 0, opacity: 1 }] : [])];
    }),
  });
  const asset = addPicture(sheet, full);
  for (const o of sheet.objects) if (o.type === 'image') o.asset = asset;
  sheet.initial = sheet.snapshot();
  app.addDoc(sheet);
  sheet.dirty = true;
  app.renderChrome();
}

