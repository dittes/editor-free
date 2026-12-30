// tools2.js
// Dialogs for the additional tools: PowerPoint export, repair, web optimisation,
// remove password, extract images, greyscale, pages per sheet, page size,
// compare documents and scanning with the camera.

import { el, dialog, field, selectEl, segmented, checkboxEl, toast, download, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as ops from './ops.js';
import * as extra from './extra.js';
import { stem, withProgress } from './tools.js';
import { renderPages } from './ops.js';

let app = null;
export function initTools2(a) { app = a; }

const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

// ─── Simple conversions ───────────────────────────────────────────────────────

export async function pptxFile() {
  const bytes = await app.exportForTool();
  const out = await withProgress('Converting to PowerPoint…', p => extra.pdfToPptx(bytes, { onProgress: p }));
  return { blob: new Blob([out], { type: PPTX }), name: `${stem(app.doc.name)}.pptx` };
}
export async function exportPptTool() { const f = await pptxFile(); download(f.blob, f.name); }

export async function extractImagesTool() {
  const bytes = await app.exportForTool();
  const imgs = await withProgress('Looking for images…', p => extra.extractImages(bytes, p));
  if (!imgs.length) { toast(t('This PDF contains no images.'), { kind: 'warn' }); return; }
  const base = stem(app.doc.name);
  await app.downloadMany(imgs.map((im, i) => ({ name: `${base}-image-${String(i + 1).padStart(2, '0')}.${im.ext}`, bytes: im.bytes })), `${base}-images.zip`);
}

export async function repairTool() {
  const before = await app.exportForTool();
  const out = await withProgress('Repairing…', () => extra.repair(app.doc.sources.values().next().value?.bytes || before));
  await app.replaceWithBytes(out, 'Repair');
  toast(t('The file structure was rebuilt. Save to keep the repaired version.'), { kind: 'success', timeout: 6000 });
}

export async function optimizeWebTool() {
  const bytes = await app.exportForTool();
  const out = await withProgress('Optimising…', () => extra.linearize(bytes));
  await app.saveBytesAs(out, `${stem(app.doc.name)}-web.pdf`);
}

export async function removePasswordTool() {
  const doc = app.doc;
  const protectedSrc = [...doc.sources.values()].some(s => s.wasEncrypted);
  if (!protectedSrc) { toast(t('This PDF has no password.')); return; }
  const ok = await dialog({
    title: 'Remove password',
    body: el('p.dlg-text', t('The PDF was opened with its password. Saving it now creates a copy that opens without a password and has no restrictions.')),
    width: 440, buttons: [{ label: 'Cancel', value: null }, { label: 'Save without password', value: true, primary: true }],
  });
  if (!ok) return;
  const bytes = await app.exportForTool();
  await app.saveBytesAs(bytes, `${stem(doc.name)}-unlocked.pdf`);
}

// ─── Greyscale, pages per sheet, page size ────────────────────────────────────

export async function grayscaleTool() {
  const ok = await dialog({
    title: 'Convert to greyscale',
    body: el('p.dlg-text', t('All colours become shades of grey. The pages are turned into images, so run Recognise text (OCR) afterwards if you need to search or copy the text.')),
    width: 440, buttons: [{ label: 'Cancel', value: null }, { label: 'Convert', value: true, primary: true }],
  });
  if (!ok) return;
  const bytes = await app.exportForTool();
  const out = await withProgress('Converting…', p => extra.grayscale(bytes, { onProgress: p }));
  await app.replaceWithBytes(out, 'Greyscale');
}

export async function nUpTool() {
  const o = { perSheet: 2, size: 'a4', border: false };
  const body = el('div.stack',
    el('p.dlg-text', t('Print several pages on one sheet to save paper.')),
    field('Pages per sheet', segmented([[2, '2'], [4, '4'], [6, '6'], [9, '9'], [16, '16']], o.perSheet, v => { o.perSheet = +v; })),
    field('Sheet size', selectEl([['a4', 'A4'], ['a3', 'A3'], ['letter', 'Letter']], o.size, v => { o.size = v; })),
    checkboxEl('Thin border around each page', o.border, v => { o.border = v; }));
  if (!await dialog({ title: 'Pages per sheet', body, width: 420, buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }] })) return;
  const bytes = await app.exportForTool();
  const out = await withProgress('Creating PDF…', () => extra.nUp(bytes, o));
  await app.openBytes(out, `${stem(app.doc.name)}-${o.perSheet}up.pdf`);
}

export async function resizeTool() {
  let size = 'a4';
  const body = el('div.stack',
    el('p.dlg-text', t('Scale every page to a standard paper size. Content keeps its proportions and is centred.')),
    field('Page size', selectEl([['a4', 'A4'], ['a3', 'A3'], ['a5', 'A5'], ['letter', 'Letter'], ['legal', 'Legal']], size, v => { size = v; })));
  if (!await dialog({ title: 'Change page size', body, width: 420, buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] })) return;
  const bytes = await app.exportForTool();
  const out = await withProgress('Resizing pages…', () => extra.resizePages(bytes, { size }));
  await app.replaceWithBytes(out, 'Change page size');
}

// ─── Compare two PDFs ─────────────────────────────────────────────────────────

export async function compareTool() {
  const [file] = await app.pickFiles({ accept: 'application/pdf,.pdf' });
  if (!file) return;
  const left = await app.exportForTool();
  const right = new Uint8Array(await file.arrayBuffer());
  let A, B, runs;
  try {
    ({ A, B, runs } = await withProgress('Comparing…', async p => {
      const A = await extra.documentWords(left, f => p(f * 0.45));
      const B = await extra.documentWords(right, f => p(0.45 + f * 0.45));
      const runs = extra.diffWords(A.words, B.words);
      p(1);
      return { A, B, runs };
    }));
  } catch (err) {
    toast(t('"{name}" could not be opened. The file may be damaged.', { name: file.name }), { kind: 'error' });
    return;
  }
  showCompare({ bytes: left, name: app.doc.name, ...A }, { bytes: right, name: file.name, ...B }, runs);
}

function showCompare(L, R, runs) {
  const changes = [];
  for (const r of runs) {
    if (r.op === '=') continue;
    const last = changes[changes.length - 1];
    // A removal directly followed by an insertion is one replacement
    if (last && last.op === '-' && r.op === '+' && last.a[1] === r.a[0]) { last.op = '~'; last.b = r.b; continue; }
    changes.push({ ...r });
  }
  const text = (words, [i, j]) => words.slice(i, j).map(w => w.t).join(' ');
  const overlay = el('div.compare');
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  document.addEventListener('keydown', onKey, true);

  const colL = el('div.cmp-col'), colR = el('div.cmp-col');
  const list = el('div.cmp-list');
  const summary = changes.length ? t('{n} changes', { n: changes.length }) : t('No differences in the text.');
  overlay.append(
    el('div.cmp-head',
      el('div.cmp-title', el('span', { html: icon('compare', 18) }), el('strong', t('Compare documents')), el('span.cmp-sum', summary)),
      el('div.grow'),
      el('span.cmp-legend.del', t('Removed')), el('span.cmp-legend.ins', t('Added')),
      el('button.btn', { onclick: close }, t('Close'))),
    el('div.cmp-body',
      el('div.cmp-side', el('div.cmp-name', L.name), colL),
      el('div.cmp-side', el('div.cmp-name', R.name), colR),
      list));
  document.body.append(overlay);

  // Pages with highlight boxes
  const marks = { L: new Map(), R: new Map() };
  changes.forEach((c, n) => {
    for (let i = c.a[0]; i < c.a[1]; i++) { const w = L.words[i]; (marks.L.get(w.page) || marks.L.set(w.page, []).get(w.page)).push({ w, n, kind: 'del' }); }
    for (let j = c.b[0]; j < c.b[1]; j++) { const w = R.words[j]; (marks.R.get(w.page) || marks.R.set(w.page, []).get(w.page)).push({ w, n, kind: 'ins' }); }
  });
  const build = async (col, doc, side) => {
    const imgs = await renderPages(doc.bytes, { dpi: 96, mime: 'image/jpeg', quality: 0.8 });
    for (const im of imgs) {
      const url = URL.createObjectURL(new Blob([im.bytes], { type: 'image/jpeg' }));
      const page = el('div.cmp-page', { dataset: { page: im.index } }, el('img', { src: url, alt: '' }));
      for (const m of marks[side].get(im.index) || []) {
        page.append(el(`div.cmp-mark.${m.kind}`, { dataset: { n: m.n }, style: { left: `${m.w.x * 100}%`, top: `${m.w.y * 100}%`, width: `${m.w.w * 100}%`, height: `${m.w.h * 100}%` } }));
      }
      col.append(page);
    }
  };
  build(colL, L, 'L'); build(colR, R, 'R');

  const focus = n => {
    overlay.querySelectorAll('.cmp-mark.focus, .cmp-item.focus').forEach(e => e.classList.remove('focus'));
    overlay.querySelectorAll(`.cmp-mark[data-n="${n}"]`).forEach(e => e.classList.add('focus'));
    list.querySelector(`.cmp-item[data-n="${n}"]`)?.classList.add('focus');
    for (const col of [colL, colR]) col.querySelector(`.cmp-mark[data-n="${n}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  if (!changes.length) list.append(el('div.cmp-empty', t('No differences in the text.')));
  changes.forEach((c, n) => {
    const kind = c.op === '-' ? t('Removed') : c.op === '+' ? t('Added') : t('Changed');
    const page = c.op === '+' ? R.words[c.b[0]]?.page : L.words[c.a[0]]?.page;
    list.append(el('button.cmp-item', { dataset: { n }, onclick: () => focus(n) },
      el('div.cmp-kind', el('b', kind), el('span', t('Page {n}', { n: (page ?? 0) + 1 }))),
      c.op !== '+' ? el('div.cmp-del', text(L.words, c.a).slice(0, 160)) : null,
      c.op !== '-' ? el('div.cmp-ins', text(R.words, c.b).slice(0, 160)) : null));
  });
}

// ─── Scan with the camera ─────────────────────────────────────────────────────

export async function scanTool() {
  const shots = [];      // { canvas, crop, thumb }
  let mode = 'color', stream = null;
  const video = el('video.scan-video', { autoplay: true, playsInline: true, muted: true });
  const strip = el('div.scan-strip');
  const status = el('div.scan-status');
  const fileInput = el('input', { type: 'file', accept: 'image/*', capture: 'environment', multiple: true, style: { display: 'none' } });
  const addCanvas = canvas => {
    const crop = extra.detectPaper(canvas);
    const shot = { canvas, crop };
    shots.push(shot);
    renderStrip();
  };
  const renderStrip = () => {
    strip.replaceChildren(...shots.map((s, i) => {
      const prev = extra.enhanceScan(s.canvas, s.crop, mode);
      prev.className = 'scan-thumb-img';
      return el('div.scan-thumb', prev,
        el('span.scan-num', String(i + 1)),
        el('button.icon-btn.xs', { title: t('Delete'), html: icon('trash', 14), onclick: () => { shots.splice(i, 1); renderStrip(); } }));
    }));
    status.textContent = shots.length === 1 ? t('1 page') : shots.length ? t('{n} pages', { n: shots.length }) : t('No pages yet.');
  };
  fileInput.addEventListener('change', async () => {
    for (const f of fileInput.files) {
      try {
        const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
        const c = document.createElement('canvas');
        c.width = bmp.width; c.height = bmp.height;
        c.getContext('2d').drawImage(bmp, 0, 0);
        addCanvas(c);
      } catch { toast(t('That image could not be read.'), { kind: 'warn' }); }
    }
    fileInput.value = '';
  });
  const capture = () => {
    if (!video.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = video.videoWidth; c.height = video.videoHeight;
    c.getContext('2d').drawImage(video, 0, 0);
    addCanvas(c);
    video.classList.add('flash'); setTimeout(() => video.classList.remove('flash'), 180);
  };
  const camBox = el('div.scan-cam', video,
    el('button.scan-shutter', { type: 'button', title: t('Take photo'), onclick: capture }));
  const noCam = el('div.scan-nocam', el('div', { html: icon('camera', 34) }), el('p', t('Take photos of your pages with the camera, or choose photos you already have.')));
  const body = el('div.scan',
    camBox, noCam,
    el('div.scan-row',
      el('button.btn', { type: 'button', onclick: () => fileInput.click() }, el('span', { html: icon('image', 16) }), t('Choose photos…')),
      el('div.grow'),
      segmented([['color', 'Colour'], ['gray', 'Grey'], ['bw', 'Black & white'], ['original', 'Original']], mode, v => { mode = v; renderStrip(); })),
    strip, status, fileInput);
  renderStrip();
  camBox.style.display = 'none';
  if (navigator.mediaDevices?.getUserMedia && window.isSecureContext) {
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 2560 }, height: { ideal: 1920 } }, audio: false })
      .then(s => { stream = s; video.srcObject = s; camBox.style.display = ''; noCam.style.display = 'none'; })
      .catch(() => { /* no camera or permission denied: photos only */ });
  }
  const ok = await dialog({ title: 'Scan with camera', body, width: 720, buttons: [{ label: 'Cancel', value: null }, { label: 'Create PDF', value: true, primary: true }] });
  stream?.getTracks().forEach(tr => tr.stop());
  if (!ok || !shots.length) return;
  const images = [];
  for (const s of shots) {
    const c = extra.enhanceScan(s.canvas, s.crop, mode);
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', mode === 'bw' ? 0.8 : 0.85));
    images.push({ bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/jpeg' });
  }
  const bytes = await withProgress('Creating PDF…', p => ops.imagesToPdf(images, { size: 'a4', margin: 0 }, p));
  await app.openBytes(bytes, t('Scan.pdf'));
}
