// tools.js
// Whole-document tools that open a dialog: compress, watermark, page numbers,
// header & footer, properties, password, flatten, OCR, crop, split, export,
// remove blank pages.

import { el, dialog, field, selectEl, segmented, checkboxEl, colorRow, slider, toast, progress, download, formatBytes, row } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { pdfLib, openPdfjs } from './lib.js';
import * as ops from './ops.js';

let app = null;
export function initTools(a) { app = a; }

const stem = name => name.replace(/\.pdf$/i, '');

// ─── Shared bits ──────────────────────────────────────────────────────────────

function pagesChooser(doc, { allowSelected = true } = {}) {
  const sel = app.selectedPageIndexes();
  const options = [['all', 'All pages'], ['current', 'Current page']];
  if (allowSelected && sel.length > 1) options.push(['selected', `Selected pages (${sel.length})`]);
  options.push(['range', 'Pages…']);
  const range = el('input.input', { placeholder: t('e.g. 1-3, 5, 8-'), hidden: true });
  let mode = 'all';
  const s = selectEl(options, mode, v => { mode = v; range.hidden = v !== 'range'; if (v === 'range') range.focus(); });
  const node = el('div.row', s, range);
  node.get = () => {
    const n = doc.pages.length;
    if (mode === 'current') return [app.viewer.current];
    if (mode === 'selected') return sel;
    if (mode === 'range') {
      try { return ops.parseRanges(range.value, n); } catch { toast(t('Check the page range, for example 1-3, 5.'), { kind: 'error' }); return null; }
    }
    return Array.from({ length: n }, (_, i) => i);
  };
  return node;
}

const POS = [['top-left', '↖'], ['top-center', '↑'], ['top-right', '↗'], ['center', '•'], ['bottom-left', '↙'], ['bottom-center', '↓'], ['bottom-right', '↘']];

function positionGrid(value, onChange, { withCenter = true } = {}) {
  const grid = el('div.pos-grid');
  const cells = ['top-left', 'top-center', 'top-right', 'middle-left', 'center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'];
  for (const c of cells) {
    const allowed = POS.some(([v]) => v === c) && (withCenter || c !== 'center');
    const b = el('button', { type: 'button', disabled: !allowed, 'aria-pressed': String(c === value), 'aria-label': c });
    b.addEventListener('click', () => { grid.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', 'false')); b.setAttribute('aria-pressed', 'true'); onChange(c); });
    grid.append(b);
  }
  return grid;
}

/** Live preview of the current page with a transformation applied. */
function previewPane() {
  const canvas = el('canvas');
  const box = el('div.preview', canvas, el('div.preview-spin.spinner'));
  let token = 0;
  box.update = async make => {
    const my = ++token;
    box.classList.add('busy');
    try {
      const base = await app.doc.exportBytes({ only: [app.viewer.current] });
      if (my !== token) return;
      const bytes = await make(base);
      if (my !== token) return;
      const pdf = await openPdfjs(bytes);
      const page = await pdf.getPage(1);
      const vp0 = page.getViewport({ scale: 1 });
      const scale = Math.min(260 / vp0.width, 300 / vp0.height) * (window.devicePixelRatio || 1);
      const vp = page.getViewport({ scale });
      canvas.width = vp.width; canvas.height = vp.height;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
      pdf.destroy();
    } catch (err) { console.warn(err); }
    if (my === token) box.classList.remove('busy');
  };
  return box;
}

function debounce(fn, ms = 250) { let h; return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); }; }

async function withProgress(label, fn) {
  const p = progress(label);
  try { return await fn(f => p.set(f)); } finally { p.done(); }
}

// ─── Compress ─────────────────────────────────────────────────────────────────

export async function compressTool() {
  let level = 'medium';
  const before = await app.exportForTool();
  const results = {};   // level -> Promise<bytes>
  const sizeEls = {};
  const LEVELS = [
    ['low', 'Gentle', 'Cleans up the file structure. Images are not touched.'],
    ['medium', 'Recommended', 'Images at 150 dpi. Good for screen and most printing.'],
    ['high', 'Strong', 'Images at 96 dpi. Smallest file, for e-mail and upload limits.'],
    ['max', 'Maximum', 'Images at 72 dpi and lower quality. For very strict size limits.'],
  ];
  const body = el('div.stack',
    el('div.compress-now', el('span', t('Current size')), el('strong', formatBytes(before.length))),
    el('div.choice-list', ...LEVELS.map(([v, title, desc]) => {
      const input = el('input', { type: 'radio', name: 'lvl', value: v, checked: v === level });
      input.addEventListener('change', () => { level = v; });
      sizeEls[v] = el('span.choice-size', t('Calculating…'));
      return el('label.choice', input, el('div.grow', el('strong', t(title)), el('span', t(desc))), sizeEls[v]);
    })),
    el('p.dlg-hint', t('Text stays sharp and selectable at every level.')),
  );
  // Work out every level in the background so the sizes can be shown before choosing
  let cancelled = false;
  (async () => {
    for (const [v] of LEVELS) {
      if (cancelled) return;
      results[v] = ops.compress(before, { level: v }).catch(() => null);
      const out = await results[v];
      if (cancelled) return;
      const e = sizeEls[v];
      if (!out || out.length >= before.length) { e.textContent = t('No gain'); e.className = 'choice-size none'; continue; }
      const pct = Math.round((1 - out.length / before.length) * 100);
      e.replaceChildren(el('b', formatBytes(out.length)), el('em', `−${pct} %`));
    }
  })();
  const ok = await dialog({ title: 'Compress PDF', body, width: 520, buttons: [{ label: 'Cancel', value: null }, { label: 'Compress', value: true, primary: true }] });
  if (!ok) { cancelled = true; return; }
  const out = await withProgress('Compressing…', async p => { p(0.5); return (await (results[level] || ops.compress(before, { level }))) || before; });
  cancelled = true;
  if (out.length >= before.length) { toast(t('This file is already as small as it gets at this level.')); return; }
  await app.replaceWithBytes(out, 'Compress');
  const pct = Math.round((1 - out.length / before.length) * 100);
  toast(t('Reduced from {a} to {b} ({p}% smaller).', { a: formatBytes(before.length), b: formatBytes(out.length), p: pct }), { kind: 'success', timeout: 6000 });
}

// ─── Watermark ────────────────────────────────────────────────────────────────

export async function watermarkTool() {
  const doc = app.doc;
  const o = { kind: 'text', text: 'CONFIDENTIAL', size: 60, color: '#e03131', opacity: 0.25, angle: 45, position: 'center', layout: 'single', bold: true, imageBytes: null, imageType: null, imageScale: 0.4 };
  const preview = previewPane();
  const refresh = debounce(() => preview.update(b => ops.watermark(b, { ...o, pages: [0], layout: o.layout })));
  const textInput = el('input.input', { value: o.text });
  textInput.addEventListener('input', () => { o.text = textInput.value || ' '; refresh(); });
  const imgBtn = el('button.btn', { type: 'button' }, el('span', { html: icon('image', 16) }), t('Choose image…'));
  imgBtn.addEventListener('click', async () => {
    const [f] = await app.pickFiles({ accept: 'image/*' });
    if (!f) return;
    const img = await ops.normalizeImage(f);
    o.imageBytes = img.bytes; o.imageType = img.mime;
    imgBtn.lastChild.textContent = f.name;
    refresh();
  });
  const textPart = el('div.stack', field('Text', textInput),
    row(field('Size', el('input.input.num', { type: 'number', value: o.size, min: 8, max: 300, oninput: e => { o.size = +e.target.value || 48; refresh(); } })),
      checkboxEl('Bold', o.bold, v => { o.bold = v; refresh(); })),
    field('Colour', colorRow(o.color, v => { o.color = v; refresh(); })));
  const imagePart = el('div.stack', { hidden: true }, imgBtn,
    field('Size', slider(0.1, 1, 0.05, o.imageScale, v => { o.imageScale = v; refresh(); }, v => `${Math.round(v * 100)}%`)));
  const pages = pagesChooser(doc);
  const body = el('div.split-dlg',
    el('div.stack',
      segmented([['text', 'Text'], ['image', 'Image']], 'text', v => { o.kind = v; textPart.hidden = v !== 'text'; imagePart.hidden = v !== 'image'; if (v === 'text') { o.imageBytes = null; } refresh(); }),
      textPart, imagePart,
      field('Opacity', slider(0.05, 1, 0.05, o.opacity, v => { o.opacity = v; refresh(); }, v => `${Math.round(v * 100)}%`)),
      field('Rotation', slider(-90, 90, 5, o.angle, v => { o.angle = v; refresh(); }, v => `${v}°`)),
      row(field('Position', positionGrid(o.position, v => { o.position = v; o.layout = 'single'; tile.input.checked = false; refresh(); })),
        el('div.stack', checkboxEl('Repeat across the page', false, v => { o.layout = v ? 'tile' : 'single'; refresh(); }))),
      field('Apply to', pages)),
    preview);
  const tile = body.querySelector('.check');
  const ok = await dialog({ title: 'Add watermark', body, width: 720, onOpen: () => refresh(), buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] });
  if (!ok) return;
  if (o.kind === 'image' && !o.imageBytes) { toast(t('Choose an image first.')); return; }
  const list = pages.get(); if (!list) return;
  const bytes = await app.exportForTool();
  const out = await withProgress('Adding watermark…', () => ops.watermark(bytes, { ...o, imageBytes: o.kind === 'image' ? o.imageBytes : null, pages: list }));
  await app.replaceWithBytes(out, 'Watermark');
}

// ─── Page numbers ─────────────────────────────────────────────────────────────

export async function pageNumbersTool() {
  const doc = app.doc;
  const o = { position: 'bottom-center', format: '{n}', startAt: 1, from: 1, to: doc.pages.length, size: 11, color: '#000000', margin: 28 };
  const preview = previewPane();
  const refresh = debounce(() => preview.update(b => ops.pageNumbers(b, { ...o, from: 1, to: 1, startAt: o.startAt + Math.max(0, app.viewer.current - (o.from - 1)), format: o.format.replaceAll('{total}', String(o.startAt - 1 + (o.to - o.from + 1))) })));
  const formats = [['{n}', '1'], ['Page {n}', 'Page 1'], ['{n} / {total}', '1 / 10'], ['Page {n} of {total}', 'Page 1 of 10'], ['- {n} -', '- 1 -']];
  const fmt = selectEl(formats.map(([v, l]) => [t(v), t(l)]), t(o.format), v => { o.format = v; refresh(); });
  o.format = t(o.format);
  const num = (label, key, min = 1) => field(label, el('input.input.num', { type: 'number', value: o[key], min, oninput: e => { o[key] = Math.max(min, +e.target.value || min); refresh(); } }));
  const body = el('div.split-dlg',
    el('div.stack',
      field('Position', positionGrid(o.position, v => { o.position = v; refresh(); }, { withCenter: false })),
      field('Format', fmt),
      row(num('First number', 'startAt'), num('Font size', 'size', 4), num('Margin (pt)', 'margin', 0)),
      row(num('From page', 'from'), num('To page', 'to')),
      field('Colour', colorRow(o.color, v => { o.color = v; refresh(); }))),
    preview);
  if (!await dialog({ title: 'Add page numbers', body, width: 720, onOpen: () => refresh(), buttons: [{ label: 'Cancel', value: null }, { label: 'Add numbers', value: true, primary: true }] })) return;
  o.to = Math.min(o.to, doc.pages.length); o.from = Math.min(o.from, o.to);
  const bytes = await app.exportForTool();
  const out = await withProgress('Adding page numbers…', () => ops.pageNumbers(bytes, o));
  await app.replaceWithBytes(out, 'Page numbers');
}

// ─── Header & footer ──────────────────────────────────────────────────────────

async function headerFooter(bytes, o, { only, offset = 0, totalOverride } = {}) {
  const { rgb, degrees } = await pdfLib();
  const doc = await ops.loadDoc(bytes);
  const pages = doc.getPages();
  const total = totalOverride ?? pages.length;
  const date = new Date().toLocaleDateString();
  const fill = s => s.replaceAll('{n}', '\u0001').replaceAll('{total}', String(total)).replaceAll('{date}', date).replaceAll('{file}', o.file);
  const all = Object.values(o.slots).join(' ');
  const font = await ops.fontFor(doc, fill(all).replaceAll('\u0001', '0') + '0123456789');
  const c = ops.hexColor(o.color);
  pages.forEach((page, i) => {
    if (only && !only.includes(i)) return;
    const f = ops.frame(page);
    for (const [slot, raw] of Object.entries(o.slots)) {
      if (!raw.trim()) continue;
      const text = fill(raw).replaceAll('\u0001', String(i + 1 + offset));
      const w = font.widthOfTextAtSize(text, o.size);
      const [v, h] = slot.split('-');
      const x = h === 'left' ? o.margin : h === 'right' ? f.W - o.margin - w : (f.W - w) / 2;
      const y = v === 'top' ? f.H - o.margin - o.size * 0.8 : o.margin;
      const p = f.toPdf(x / f.W, 1 - y / f.H);
      page.drawText(text, { x: p.x, y: p.y, size: o.size, font, color: rgb(c.r, c.g, c.b), rotate: degrees(f.rot) });
    }
  });
  return doc.save();
}

export async function headerFooterTool() {
  const doc = app.doc;
  const o = { slots: { 'top-left': '', 'top-center': '', 'top-right': '', 'bottom-left': '', 'bottom-center': '', 'bottom-right': '' }, size: 9, color: '#495057', margin: 24, file: stem(doc.name) };
  const preview = previewPane();
  const refresh = debounce(() => preview.update(b => headerFooter(b, o, { offset: app.viewer.current, totalOverride: doc.pages.length })));
  const input = slot => { const i = el('input.input', { placeholder: t({ 'top-left': 'Left', 'top-center': 'Centre', 'top-right': 'Right', 'bottom-left': 'Left', 'bottom-center': 'Centre', 'bottom-right': 'Right' }[slot]) }); i.addEventListener('input', () => { o.slots[slot] = i.value; refresh(); }); return i; };
  const pages = pagesChooser(doc);
  const body = el('div.split-dlg',
    el('div.stack',
      el('div.field-label', t('Header')), el('div.row.three', input('top-left'), input('top-center'), input('top-right')),
      el('div.field-label', t('Footer')), el('div.row.three', input('bottom-left'), input('bottom-center'), input('bottom-right')),
      el('p.field-hint', t('Placeholders: {n} page number, {total} page count, {date} today, {file} file name')),
      row(field('Font size', el('input.input.num', { type: 'number', value: o.size, min: 4, oninput: e => { o.size = +e.target.value || 9; refresh(); } })),
        field('Margin (pt)', el('input.input.num', { type: 'number', value: o.margin, min: 0, oninput: e => { o.margin = +e.target.value || 0; refresh(); } }))),
      field('Colour', colorRow(o.color, v => { o.color = v; refresh(); })),
      field('Apply to', pages)),
    preview);
  if (!await dialog({ title: 'Header & footer', body, width: 760, onOpen: () => refresh(), buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] })) return;
  if (!Object.values(o.slots).some(s => s.trim())) return;
  const list = pages.get(); if (!list) return;
  const bytes = await app.exportForTool();
  const out = await headerFooter(bytes, o, { only: list });
  await app.replaceWithBytes(out, 'Header & footer');
}

// ─── Document properties ──────────────────────────────────────────────────────

export async function propertiesTool() {
  const doc = app.doc;
  const firstSrc = doc.sources.get(doc.pages.find(p => p.src)?.src);
  let meta = doc.meta;
  let info = {};
  if (firstSrc) {
    try {
      const m = await firstSrc.pdf.getMetadata();
      info = m.info || {};
      meta ||= { title: info.Title || '', author: info.Author || '', subject: info.Subject || '', keywords: info.Keywords || '', creator: info.Creator || '' };
    } catch { /* no metadata */ }
  }
  meta ||= { title: '', author: '', subject: '', keywords: '', creator: '' };
  const inputs = {};
  const f = (label, key) => field(label, inputs[key] = el('input.input', { value: meta[key] || '' }));
  const fmtDate = d => { try { const x = window.pdfjsLib?.PDFDateString?.toDateObject?.(d); return x ? x.toLocaleString() : d || '—'; } catch { return d || '—'; } };
  const size = [...doc.sources.values()].reduce((s, x) => s + x.bytes.length, 0);
  const body = el('div.stack',
    f('Title', 'title'), f('Author', 'author'), f('Subject', 'subject'), f('Keywords', 'keywords'), f('Application', 'creator'),
    el('dl.info.small',
      el('dt', t('Producer')), el('dd', info.Producer || '—'),
      el('dt', t('PDF version')), el('dd', info.PDFFormatVersion || '—'),
      el('dt', t('Created')), el('dd', fmtDate(info.CreationDate)),
      el('dt', t('Modified')), el('dd', fmtDate(info.ModDate)),
      el('dt', t('Pages')), el('dd', String(doc.pages.length)),
      el('dt', t('Size')), el('dd', formatBytes(size))),
  );
  const res = await dialog({ title: 'Document properties', body, width: 480, buttons: [{ label: 'Remove all metadata', value: 'clear' }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Save', value: true, primary: true }] });
  if (!res) return;
  const next = res === 'clear' ? { title: '', author: '', subject: '', keywords: '', creator: '' } : Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value.trim()]));
  doc.change('Document properties', () => { doc.meta = next; });
  toast(t(res === 'clear' ? 'Metadata will be removed when you save.' : 'Properties updated.'));
}

// ─── Password protection ──────────────────────────────────────────────────────

export async function protectTool() {
  const doc = app.doc;
  const pw = el('input.input', { type: 'password', autocomplete: 'new-password' });
  const pw2 = el('input.input', { type: 'password', autocomplete: 'new-password' });
  const owner = el('input.input', { type: 'password', autocomplete: 'new-password', placeholder: t('Optional') });
  const perms = { print: true, copy: true, modify: true };
  const body = el('div.stack',
    el('p.dlg-text', t('Saves an encrypted copy (AES-256). The open document stays unprotected so you can keep editing.')),
    field('Password to open', pw), field('Repeat password', pw2),
    el('details.adv', el('summary', t('Permissions')),
      el('div.stack',
        field('Owner password', owner, 'Needed to change permissions. Uses the open password if empty.'),
        checkboxEl('Allow printing', true, v => { perms.print = v; }),
        checkboxEl('Allow copying text and images', true, v => { perms.copy = v; }),
        checkboxEl('Allow editing', true, v => { perms.modify = v; }))));
  const ok = await dialog({
    title: 'Protect with password', body, width: 440,
    buttons: [{ label: 'Cancel', value: null }, { label: 'Save protected copy…', value: true, primary: true }],
    validate: () => {
      if (!pw.value) { toast(t('Enter a password.')); pw.focus(); return false; }
      if (pw.value !== pw2.value) { toast(t('The passwords do not match.'), { kind: 'error' }); pw2.focus(); return false; }
      return true;
    },
  });
  if (!ok) return;
  const bytes = await app.exportForTool();
  const out = await withProgress('Encrypting…', () => ops.protect(bytes, { userPassword: pw.value, ownerPassword: owner.value || pw.value, allowPrint: perms.print, allowCopy: perms.copy, allowModify: perms.modify }));
  await app.saveBytesAs(out, `${stem(doc.name)}-protected.pdf`);
}

// ─── Flatten ──────────────────────────────────────────────────────────────────

export async function flattenTool() {
  const ok = await dialog({
    title: 'Flatten', width: 440,
    body: el('p.dlg-text', t('Turns form fields and comments into regular page content. Filled-in values stay visible but can no longer be changed.')),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Flatten', value: true, primary: true }],
  });
  if (!ok) return;
  const bytes = await app.doc.exportBytes({ flattenForms: true });
  const out = await withProgress('Flattening…', () => ops.flatten(bytes, { removeAnnotations: false }));
  await app.replaceWithBytes(out, 'Flatten');
}

// ─── OCR ──────────────────────────────────────────────────────────────────────

// Each entry needs its data file in vendor/tesseract/lang/.
const OCR_LANGS = [['eng', 'English'], ['deu', 'German'], ['fra', 'French'], ['spa', 'Spanish'], ['ces', 'Czech'], ['pol', 'Polish']];
const OCR_BY_UI = { de: 'deu', fr: 'fra', es: 'spa', cs: 'ces', pl: 'pol' };

export async function ocrTool() {
  let lang = OCR_BY_UI[document.documentElement.lang.slice(0, 2)] || 'eng';
  let second = lang === 'eng' ? '' : 'eng';
  const body = el('div.stack',
    el('p.dlg-text', t('Recognises text in scanned pages and adds an invisible text layer, so you can search, select and copy. The pages look exactly the same.')),
    el('div.row',
      field('Language', selectEl(OCR_LANGS, lang, v => { lang = v; })),
      field('Second language', selectEl([['', 'No second language'], ...OCR_LANGS], second, v => { second = v; }))),
    el('p.field-hint', t('Runs on your computer. Takes a few seconds per page.')));
  if (!await dialog({ title: 'Recognise text (OCR)', body, width: 460, buttons: [{ label: 'Cancel', value: null }, { label: 'Recognise text', value: true, primary: true }] })) return;
  const bytes = await app.exportForTool();
  const langs = second && second !== lang ? `${lang}+${second}` : lang;
  const { pdf } = await withProgress('Recognising text…', p => ops.ocrPdf(bytes, { lang: langs, onProgress: p }));
  await app.replaceWithBytes(pdf, 'Recognise text');
  toast(t('Text recognised. You can now search and select it.'), { kind: 'success' });
}

// ─── Crop ─────────────────────────────────────────────────────────────────────

export async function cropTool() {
  const doc = app.doc;
  const m = { top: 0, right: 0, bottom: 0, left: 0 };
  const pages = pagesChooser(doc);
  const preview = el('div.crop-preview');
  const canvas = el('canvas');
  const shade = el('div.crop-box');
  preview.append(canvas, shade);
  const page = doc.pages[app.viewer.current];
  const disp = doc.displaySize(page);
  const mm = v => v * 72 / 25.4;
  const draw = () => {
    shade.style.left = `${mm(m.left) / disp.w * 100}%`;
    shade.style.top = `${mm(m.top) / disp.h * 100}%`;
    shade.style.right = `${mm(m.right) / disp.w * 100}%`;
    shade.style.bottom = `${mm(m.bottom) / disp.h * 100}%`;
  };
  const inputs = {};
  const num = (label, key) => field(label, inputs[key] = el('input.input.num', { type: 'number', min: 0, step: 1, value: 0, oninput: e => { m[key] = Math.max(0, +e.target.value || 0); draw(); } }));
  const auto = el('button.btn', { type: 'button', onclick: async () => {
    const found = await detectMargins(canvas);
    if (!found) { toast(t('No empty margins found.')); return; }
    for (const k of Object.keys(m)) { m[k] = Math.max(0, Math.floor(found[k] * (k === 'left' || k === 'right' ? disp.w : disp.h) / 72 * 25.4) - 2); inputs[k].value = m[k]; }
    draw();
  } }, el('span', { html: icon('wand', 16) }), t('Detect margins'));
  const body = el('div.split-dlg',
    el('div.stack',
      el('p.dlg-text', t('Cut away the edges of pages (in millimetres).')),
      el('div.row', num('Top', 'top'), num('Bottom', 'bottom')),
      el('div.row', num('Left', 'left'), num('Right', 'right')),
      auto,
      field('Apply to', pages)),
    preview);
  const ok = await dialog({
    title: 'Crop pages', body, width: 700,
    onOpen: async () => {
      const scale = Math.min(260 / disp.w, 320 / disp.h) * (window.devicePixelRatio || 1);
      const bytes = await doc.exportBytes({ only: [app.viewer.current] });
      const pdf = await openPdfjs(bytes);
      const p = await pdf.getPage(1);
      const vp = p.getViewport({ scale });
      canvas.width = vp.width; canvas.height = vp.height;
      await p.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
      pdf.destroy();
      draw();
    },
    buttons: [{ label: 'Cancel', value: null }, { label: 'Crop', value: true, primary: true }],
  });
  if (!ok) return;
  const list = pages.get(); if (!list) return;
  const bytes = await app.exportForTool();
  const rects = {};
  const all = await ops.loadDoc(bytes);
  all.getPages().forEach((p, i) => {
    if (!list.includes(i)) return;
    const f = ops.frame(p);
    const l = mm(m.left) / f.W, r = mm(m.right) / f.W, tp = mm(m.top) / f.H, b = mm(m.bottom) / f.H;
    if (l + r >= 0.95 || tp + b >= 0.95) return;
    rects[i] = { x: l, y: tp, w: 1 - l - r, h: 1 - tp - b };
  });
  const out = await ops.cropPages(bytes, rects);
  await app.replaceWithBytes(out, 'Crop');
}

async function detectMargins(canvas) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  if (!w) return null;
  const d = ctx.getImageData(0, 0, w, h).data;
  const ink = (x, y) => { const i = (y * w + x) * 4; return d[i] + d[i + 1] + d[i + 2] < 720; };
  let top = 0, bottom = h - 1, left = 0, right = w - 1;
  const rowHas = y => { for (let x = 0; x < w; x++) if (ink(x, y)) return true; return false; };
  const colHas = x => { for (let y = 0; y < h; y++) if (ink(x, y)) return true; return false; };
  while (top < h && !rowHas(top)) top++;
  while (bottom > top && !rowHas(bottom)) bottom--;
  while (left < w && !colHas(left)) left++;
  while (right > left && !colHas(right)) right--;
  if (top >= bottom || left >= right) return null;
  return { top: top / h, bottom: (h - 1 - bottom) / h, left: left / w, right: (w - 1 - right) / w };
}

// ─── Split ────────────────────────────────────────────────────────────────────

export async function splitTool() {
  const doc = app.doc;
  const n = doc.pages.length;
  let mode = 'every';
  const every = el('input.input.num', { type: 'number', min: 1, max: n, value: 1 });
  const ranges = el('input.input', { placeholder: t('e.g. 1-3, 4-6, 7-') });
  const body = el('div.stack',
    el('p.dlg-text', t('Split this document into several PDF files. They are downloaded as one ZIP file.')),
    el('div.choice-list',
      el('label.choice', el('input', { type: 'radio', name: 'split', checked: true, onchange: () => { mode = 'every'; } }),
        el('div', el('strong', t('Every few pages')), el('div.row', el('span', t('New file every')), every, el('span', t('pages'))))),
      el('label.choice', el('input', { type: 'radio', name: 'split', onchange: () => { mode = 'ranges'; } }),
        el('div', el('strong', t('By page ranges')), ranges, el('span', t('Each range becomes one file.'))))),
  );
  if (!await dialog({ title: 'Split document', body, width: 460, buttons: [{ label: 'Cancel', value: null }, { label: 'Split', value: true, primary: true }] })) return;
  let groups;
  if (mode === 'every') {
    const k = Math.max(1, +every.value || 1);
    groups = [];
    for (let i = 0; i < n; i += k) groups.push(Array.from({ length: Math.min(k, n - i) }, (_, j) => i + j));
  } else {
    try { groups = ops.parseRangeGroups(ranges.value, n); } catch { toast(t('Check the page range, for example 1-3, 5.'), { kind: 'error' }); return; }
  }
  const bytes = await app.exportForTool();
  const files = await withProgress('Splitting…', () => ops.splitGroups(bytes, groups, stem(doc.name)));
  await app.downloadMany(files, `${stem(doc.name)}-split.zip`);
}

// ─── Export ───────────────────────────────────────────────────────────────────

export async function exportImagesTool({ format = 'png' } = {}) {
  const doc = app.doc;
  let fmt = format, dpi = 150;
  const pages = pagesChooser(doc);
  const body = el('div.stack',
    field('Format', segmented([['png', 'PNG'], ['jpg', 'JPG']], fmt, v => { fmt = v; })),
    field('Resolution', selectEl([[72, '72 dpi (screen)'], [150, '150 dpi (standard)'], [300, '300 dpi (print)']], dpi, v => { dpi = +v; })),
    field('Pages', pages));
  if (!await dialog({ title: 'Export as images', body, width: 420, buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] })) return;
  const list = pages.get(); if (!list) return;
  const bytes = await app.exportForTool();
  const mime = fmt === 'png' ? 'image/png' : 'image/jpeg';
  const imgs = await withProgress('Rendering pages…', p => ops.renderPages(bytes, { pages: list, dpi, mime, quality: 0.9, onPage: p }));
  const files = imgs.map(im => ({ name: `${stem(doc.name)}-${im.index + 1}.${fmt}`, bytes: im.bytes }));
  await app.downloadMany(files, `${stem(doc.name)}-images.zip`);
}

/** The document in another format: { blob, name }, or null when it holds no text. */
export async function convertTo(format) {
  const name = `${stem(app.doc.name)}.${format}`, bytes = await app.exportForTool();
  if (format === 'txt') {
    const text = await withProgress('Extracting text…', p => ops.pdfToText(bytes, p));
    if (!text.trim()) { toast(t('No text found. If this is a scan, run Recognise text (OCR) first.'), { kind: 'warn', timeout: 6000 }); return null; }
    return { blob: new Blob([text], { type: 'text/plain;charset=utf-8' }), name };
  }
  if (format === 'png') {   // the page in view
    const page = app.viewer.current;
    const [im] = await withProgress('Rendering pages…', p => ops.renderPages(bytes, { pages: [page], dpi: 200, mime: 'image/png', onPage: p }));
    return { blob: new Blob([im.bytes], { type: 'image/png' }), name: `${stem(app.doc.name)}-${page + 1}.png` };
  }
  const out = format === 'docx' ? await withProgress('Converting to Word…', p => ops.pdfToDocx(bytes, { mode: 'text', onProgress: p }))
    : await withProgress('Converting to Excel…', p => ops.pdfToXlsx(bytes, { onProgress: p }));
  return { blob: new Blob([out], { type: OFFICE[format] }), name };
}
const OFFICE = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
const save = async format => { const f = await convertTo(format); if (f) download(f.blob, f.name); };

export const exportTextTool = () => save('txt');
export const exportWordTool = () => save('docx');
export const exportExcelTool = () => save('xlsx');

// ─── Remove blank pages ───────────────────────────────────────────────────────

export async function removeBlankTool() {
  const doc = app.doc;
  const blank = [];
  await withProgress('Looking for blank pages…', async p => {
    const { renderPageCanvas } = await import('./viewer.js');
    for (let i = 0; i < doc.pages.length; i++) {
      const page = doc.pages[i];
      if (page.objects.length) continue;
      const c = document.createElement('canvas');
      const task = await renderPageCanvas(doc, page, 0.5, c);
      if (task) await task.promise;
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let dark = 0;
      for (let k = 0; k < d.length; k += 16) if (d[k] + d[k + 1] + d[k + 2] < 690) dark++;
      if (dark / (d.length / 16) < 0.0015) blank.push(page.id);
      p((i + 1) / doc.pages.length);
    }
  });
  if (!blank.length) { toast(t('No blank pages found.')); return; }
  if (blank.length === doc.pages.length) { toast(t('Every page looks blank, so nothing was removed.')); return; }
  const ok = await dialog({ title: 'Remove blank pages', width: 420, body: el('p.dlg-text', t('Found {n} blank pages. Remove them?', { n: blank.length })), buttons: [{ label: 'Cancel', value: null }, { label: 'Remove', value: true, primary: true }] });
  if (ok) app.actions.deletePages(blank, { confirm: false });
}

// ─── Images to PDF (new document) ─────────────────────────────────────────────

export async function imagesToPdfTool(files) {
  files ||= await app.pickFiles({ accept: 'image/*', multiple: true });
  if (!files.length) return;
  let size = 'a4';
  const body = el('div.stack',
    el('p.dlg-text', t('{n} images, one per page.', { n: files.length })),
    field('Page size', selectEl([['a4', 'A4'], ['letter', 'Letter'], ['fit', 'Same as image']], size, v => { size = v; })));
  if (!await dialog({ title: 'Create PDF from images', body, width: 400, buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }] })) return;
  const images = [];
  for (const f of files) { try { images.push(await ops.normalizeImage(f)); } catch { toast(t('Skipped {name}: not a supported image.', { name: f.name }), { kind: 'warn' }); } }
  if (!images.length) return;
  const bytes = await withProgress('Creating PDF…', p => ops.imagesToPdf(images, { size, margin: size === 'fit' ? 0 : 28 }, p));
  await app.openBytes(bytes, files.length === 1 ? `${files[0].name.replace(/\.[^.]+$/, '')}.pdf` : t('Images.pdf'));
}

export { stem, withProgress, pagesChooser };
