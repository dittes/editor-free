// tools.js
// Dialogs for whole-file operations: print-ready export (SVG / PDF / PNG / WebP with live
// file sizes), the batch generator (pasted list or CSV → ZIP) and the camera scanner.

import { state } from './store.js';
import { el, dialog, toast, progress, download, pickFiles, formatBytes, field, checkboxEl, canWebp } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as ops from './ops.js';
import { startingLook } from './doc.js';

let app = null;
export function initTools(a) { app = a; }

export const stem = name => String(name || 'qr-code').replace(/\.qr\.svg$/i, '').replace(/\.[^.\/]{1,5}$/, '') || 'qr-code';
const safe = s => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '') || 'qr-code';

/** The scene of the active document, or a toast and null when there is nothing to export. */
function activeScene() {
  const doc = state.active;
  if (!doc) return null;
  const sc = app.viewer.scene;
  if (!sc) {
    toast(t(app.viewer.error === 'too-long' ? 'This content is too long for a QR code. Shorten it or use a lower error correction level.' : 'Fill in the content first.'), { kind: 'warn' });
    return null;
  }
  return sc;
}

/** Build an export and return { blob, name }. format: svg | png | webp | jpg | pdf */
export async function buildExport(format, { sizePx, widthMm = 50, a4 = false } = {}) {
  const doc = state.active, sc = app.viewer.scene;
  const base = safe(stem(doc.name));
  if (format === 'svg') return { blob: new Blob([ops.sceneToSVG(sc, { title: app.viewer.text.slice(0, 200) })], { type: 'image/svg+xml' }), name: `${base}.svg` };
  if (format === 'pdf') return { blob: new Blob([await ops.sceneToPDF(sc, { widthMm, a4, title: doc.name })], { type: 'application/pdf' }), name: `${base}.pdf` };
  const type = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg' }[format];
  return { blob: await ops.sceneToImage(sc, { type, sizePx: sizePx || doc.style.sizePx, quality: 0.95 }), name: `${base}.${format}` };
}

export async function exportTool({ format = 'svg' } = {}) {
  const sc = activeScene();
  if (!sc) return;
  const doc = state.active;
  let choice = format;
  const sizeIn = el('input.input.num', { type: 'number', min: 256, max: 4096, step: 64, value: Math.max(256, Math.min(4096, format === 'png' ? Math.max(2048, doc.style.sizePx) : doc.style.sizePx)) });
  const mmIn = el('input.input.num', { type: 'number', min: 15, max: 300, step: 1, value: 50 });
  const a4 = checkboxEl('Centre on an A4 page', false, () => refresh());
  const sizes = {};
  const OPTS = [
    ['svg', 'SVG vector', 'Sharp at any size. For designers, print shops and the web.'],
    ['pdf', 'PDF vector', 'Print-ready vector file with the code at an exact physical size.'],
    ['png', 'PNG image', 'Pixel image for documents, slides and social media.'],
    ...(canWebp() ? [['webp', 'WebP image', 'Smaller pixel image for websites.']] : []),
  ];
  const cards = OPTS.map(([v, title, desc]) => {
    const input = el('input', { type: 'radio', name: 'fmt', value: v, checked: v === choice });
    input.addEventListener('change', () => { choice = v; toggle(); });
    sizes[v] = el('span.choice-size', '…');
    return el('label.choice', { dataset: { fmt: v } }, input, el('div', el('strong', t(title)), el('span', t(desc))), sizes[v]);
  });
  const rasterRow = el('div.row', field('Width in pixels', sizeIn));
  const pdfRow = el('div.row', field('Code width in mm', mmIn), a4);
  const toggle = () => { rasterRow.hidden = !['png', 'webp'].includes(choice); pdfRow.hidden = choice !== 'pdf'; };
  toggle();
  let seq = 0;
  const refresh = async () => {
    const id = ++seq;
    const px = Math.max(256, Math.min(4096, +sizeIn.value || 1024));
    for (const [v] of OPTS) {
      try {
        const { blob } = await buildExport(v, { sizePx: px, widthMm: +mmIn.value || 50, a4: a4.input.checked });
        if (id !== seq) return;
        sizes[v].textContent = formatBytes(blob.size);
      } catch (err) { console.warn(err); sizes[v].textContent = '–'; }
    }
  };
  sizeIn.addEventListener('change', refresh);
  mmIn.addEventListener('change', refresh);
  refresh();
  const body = el('div.export-dlg',
    el('div.choice-list', ...cards), rasterRow, pdfRow,
    el('p.dlg-hint', t('All exports are static codes: they never expire and keep working without this website.')));
  const ok = await dialog({ title: 'Export QR code', body, width: 500, buttons: [{ label: 'Cancel', value: null }, { label: 'Download', value: true, primary: true }] });
  seq++;
  if (!ok) return;
  const p = progress('Exporting…');
  try {
    const { blob, name } = await buildExport(choice, { sizePx: Math.max(256, Math.min(4096, +sizeIn.value || 1024)), widthMm: Math.max(15, Math.min(300, +mmIn.value || 50)), a4: a4.input.checked });
    await app.saveFile(blob, name, blob.type);
  } catch (err) {
    console.error(err);
    toast(t('The export failed: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 });
  } finally { p.done(); }
}

/** Quick download in one format without the dialog. */
export async function quickExport(format) {
  if (!activeScene()) return;
  const p = progress('Exporting…');
  try { const { blob, name } = await buildExport(format); await app.saveFile(blob, name, blob.type); }
  catch (err) { console.error(err); toast(t('The export failed: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); }
  finally { p.done(); }
}

// ─── Batch ──────────────────────────────────────────────────────────────────

export async function batchTool() {
  const area = el('textarea.input.mono', { rows: 9, placeholder: 'https://example.com/a\nhttps://example.com/b\nhttps://example.com/c, Label C', spellcheck: 'false', name: 'batch' });
  const count = el('span.muted');
  const upd = () => { const n = ops.parseBatch(area.value).length; count.textContent = t('{n} codes', { n }); };
  area.addEventListener('input', upd);
  const csvBtn = el('button.btn.sm', { type: 'button', onclick: async () => {
    const [f] = await pickFiles({ accept: '.csv,.txt,.tsv,text/csv,text/plain' });
    if (f) { area.value = await f.text(); upd(); }
  } }, el('span', { html: icon('open', 14) }), t('Upload CSV…'));
  const svg = checkboxEl('SVG', true, () => {});
  const png = checkboxEl('PNG', true, () => {});
  const sizeIn = el('input.input.num', { type: 'number', min: 256, max: 4096, step: 64, value: 1024 });
  const style = checkboxEl('Use the style of the open code', !!state.active, () => {});
  if (!state.active) style.input.disabled = true;
  upd();
  const body = el('div.batch-dlg',
    el('p.dlg-text', t('One code per line. In a CSV file the first column is the content and an optional second column the file name.')),
    area, el('div.row', csvBtn, el('div.grow'), count),
    el('div.row', el('span.field-label', t('Formats')), svg, png, field('PNG width', sizeIn)),
    style,
    el('p.dlg-hint', t('Everything is generated on this device. You get one ZIP file with every code and an index.csv.')));
  const res = await dialog({
    title: 'Bulk QR code generator', body, width: 540,
    buttons: [{ label: 'Cancel', value: null }, { label: 'Create ZIP', value: true, primary: true }],
    validate: () => (ops.parseBatch(area.value).length ? true : (toast(t('Add at least one line.'), { kind: 'warn' }), false)),
  });
  if (!res) return;
  const rows = ops.parseBatch(area.value);
  const formats = [svg.input.checked && 'svg', png.input.checked && 'png'].filter(Boolean);
  if (!formats.length) formats.push('svg');
  const d = state.active;
  const look = style.input.checked && d ? { ecc: d.ecc, style: d.style, logo: d.logo, frame: d.frame } : startingLook();
  const p = progress(t('Creating {n} codes…', { n: rows.length }));
  try {
    const zip = await ops.batchZip({ rows, look, formats, sizePx: Math.max(256, Math.min(4096, +sizeIn.value || 1024)), onProgress: f => p.set(f) });
    await app.saveFile(new Blob([zip], { type: 'application/zip' }), `qr-codes-${rows.length}.zip`, 'application/zip');
    toast(t('{n} codes created.', { n: rows.length }), { kind: 'success' });
  } catch (err) {
    console.error(err);
    toast(t('The export failed: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 });
  } finally { p.done(); }
}

// ─── Camera ─────────────────────────────────────────────────────────────────

/** Scan with the camera. Without camera access (http, no permission) it falls back to the phone's camera app via a file input. */
export async function cameraTool() {
  const fallback = async () => {
    const f = await new Promise(resolve => {
      const input = el('input', { type: 'file', accept: 'image/*', capture: 'environment' });
      input.addEventListener('change', () => resolve(input.files[0] || null));
      input.addEventListener('cancel', () => resolve(null));
      input.click();
    });
    if (f) { app.sidebar.show('scan'); await app.sidebar.decodeFile(f); }
  };
  if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) return fallback();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false }); }
  catch (err) { console.warn(err); toast(t('The camera is not available. Choose a photo instead.'), { kind: 'warn' }); return fallback(); }
  const video = el('video.cam-video', { autoplay: true, playsinline: true, muted: true });
  video.srcObject = stream;
  const hint = el('p.dlg-hint', t('Hold the QR code inside the frame.'));
  let found = null, stop = false;
  const canvas = document.createElement('canvas');
  const loop = async () => {
    while (!stop) {
      await new Promise(r => setTimeout(r, 180));
      if (!video.videoWidth) continue;
      const k = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * k); canvas.height = Math.round(video.videoHeight * k);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const text = await ops.decodeImageData(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (text != null) { found = text; document.querySelector('.dialog .dlg-footer .btn.primary')?.click(); return; }
    }
  };
  loop();
  const res = await dialog({ title: 'Scan with camera', body: el('div.cam-box', video, el('div.cam-frame'), hint), width: 480,
    buttons: [{ label: 'Choose photo…', value: 'photo' }, { spacer: true }, { label: 'Close', value: null }, { label: 'Use code', value: 'found', primary: true }] });
  stop = true;
  stream.getTracks().forEach(tr => tr.stop());
  if (res === 'photo') return fallback();
  if (found != null) { app.sidebar.show('scan'); if (document.body.classList.contains('mobile')) document.body.classList.add('side-open'); app.sidebar.showDecoded(found, t('Camera')); }
}
