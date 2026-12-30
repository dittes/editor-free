// export.js (shared by all editor-free.com apps)
// The prominent "Export" button in every app's title bar. Each app registers what it can
// export (its own formats) and how to turn the open document into printable pages; this
// module adds "Save as PDF…", "Print…" and "Open in…" for every app in the same way.
//
//   registerExport({
//     savePdf, print: optional, when the app has its own PDF dialog or print path
//     enabled: () => !!state.active,          // grey out without a document
//     items:   () => [...menu items],         // the app's own export formats (showMenu items)
//     openIn:  { png: () => ({ blob, name }), … }, // how "Open in…" gets the file for another editor, see open-in.js
//     pages:   async () => ({ name, ...one of:
//       { pdf: Uint8Array }                     // the app already writes a real PDF
//       { images: [{ canvas | blob, width, height }] }  // width/height in PDF points
//       { text: string, mono?: true }           // selectable text, wrapped onto A4 pages
//       { html: string }                        // a full HTML document, printed by the browser
//     }),
//   });
//
// Everything runs locally: pdf-lib, fontkit and the DejaVu font are self-hosted in shared/vendor.

import { LANG } from './i18n.js';
import { showMenu, toast, download, closeMenus } from './ui.js';
import { openInMenu } from './open-in.js';

const V = new URL('./vendor/', import.meta.url).href;

const TEXT = {
  en: { exp: 'Export', pdf: 'Save as PDF…', print: 'Print…', open: 'Open a file first.', busy: 'Preparing PDF…', saved: 'PDF saved', html: 'Choose “Save as PDF” as the printer to get a PDF.', fail: 'Could not create the PDF: {msg}', page: 'Page {n} of {m}', formats: 'Formats' },
  de: { exp: 'Exportieren', pdf: 'Als PDF speichern…', print: 'Drucken…', open: 'Öffne zuerst eine Datei.', busy: 'PDF wird erstellt…', saved: 'PDF gespeichert', html: 'Wähle „Als PDF speichern“ als Drucker, um ein PDF zu erhalten.', fail: 'PDF konnte nicht erstellt werden: {msg}', page: 'Seite {n} von {m}', formats: 'Formate' },
  fr: { exp: 'Exporter', pdf: 'Enregistrer en PDF…', print: 'Imprimer…', open: 'Ouvrez d’abord un fichier.', busy: 'Création du PDF…', saved: 'PDF enregistré', html: 'Choisissez « Enregistrer au format PDF » comme imprimante pour obtenir un PDF.', fail: 'Impossible de créer le PDF : {msg}', page: 'Page {n} sur {m}', formats: 'Formats' },
  es: { exp: 'Exportar', pdf: 'Guardar como PDF…', print: 'Imprimir…', open: 'Abre primero un archivo.', busy: 'Creando PDF…', saved: 'PDF guardado', html: 'Elige «Guardar como PDF» como impresora para obtener un PDF.', fail: 'No se pudo crear el PDF: {msg}', page: 'Página {n} de {m}', formats: 'Formatos' },
  cs: { exp: 'Exportovat', pdf: 'Uložit jako PDF…', print: 'Tisk…', open: 'Nejprve otevřete soubor.', busy: 'Vytváření PDF…', saved: 'PDF uloženo', html: 'Jako tiskárnu zvolte „Uložit jako PDF“.', fail: 'PDF se nepodařilo vytvořit: {msg}', page: 'Strana {n} z {m}', formats: 'Formáty' },
  pl: { exp: 'Eksportuj', pdf: 'Zapisz jako PDF…', print: 'Drukuj…', open: 'Najpierw otwórz plik.', busy: 'Tworzenie PDF…', saved: 'Zapisano PDF', html: 'Wybierz „Zapisz jako PDF” jako drukarkę, aby otrzymać PDF.', fail: 'Nie udało się utworzyć PDF: {msg}', page: 'Strona {n} z {m}', formats: 'Formaty' },
};
export const T = TEXT[LANG] || TEXT.en;
const fill = (s, p) => s.replace(/\{(\w+)\}/g, (_, k) => p[k]);

const SVG = {
  export: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3.5M7 8.5l5-5 5 5M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13"/></svg>',
  caret: '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
};

let reg = null;

function once(factory) {
  let p = null;
  return () => (p ||= factory().catch(err => { p = null; throw err; }));
}
const pdfLib = once(() => import(`${V}pdf-lib/pdf-lib.esm.min.js`));
const fontkit = once(() => new Promise((resolve, reject) => {
  if (window.fontkit) return resolve(window.fontkit);
  const s = document.createElement('script');
  s.src = `${V}pdf-lib/fontkit.umd.min.js?v=2`; // ?v: libraries are cached first, a new number replaces the copy visitors have
  s.onload = () => resolve(window.fontkit);
  s.onerror = () => reject(new Error('fontkit'));
  document.head.append(s);
}));
const monoFont = once(async () => new Uint8Array(await (await fetch(`${V}fonts/DejaVuSansMono.ttf`)).arrayBuffer()));

const baseName = name => (name || 'document').replace(/\.[^.\/]{1,6}$/, '') || 'document';
const canvasBlob = (c, type = 'image/png', q) => c.convertToBlob ? c.convertToBlob({ type, quality: q }) : new Promise(r => c.toBlob(r, type, q));

/** A4 portrait, in points. */
const A4 = [595.28, 841.89];

async function textToPdf(PDFLib, text, name, mono) {
  const doc = await PDFLib.PDFDocument.create();
  doc.registerFontkit(await fontkit());
  const font = await doc.embedFont(await monoFont(), { subset: true });
  const size = mono ? 8.6 : 9.5, lead = size * 1.42, margin = 48;
  const [W, H] = A4;
  const cw = font.widthOfTextAtSize('M', size);
  const cols = Math.max(20, Math.floor((W - 2 * margin) / cw));
  const rows = Math.floor((H - 2 * margin - 24) / lead);
  // Wrap long lines by characters (monospace), keeping tabs as four spaces.
  const lines = [];
  for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\t/g, '    ').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '·');
    const chars = [...line];
    if (!chars.length) { lines.push(''); continue; }
    for (let i = 0; i < chars.length; i += cols) lines.push(chars.slice(i, i + cols).join(''));
  }
  const MAX_PAGES = 600;
  const pageCount = Math.min(MAX_PAGES, Math.max(1, Math.ceil(lines.length / rows)));
  const glyphOk = ch => { try { return font.widthOfTextAtSize(ch, size) >= 0; } catch { return false; } };
  const safe = s => [...s].map(ch => (glyphOk(ch) ? ch : '?')).join('');
  for (let p = 0; p < pageCount; p++) {
    const page = doc.addPage(A4);
    page.drawText(safe(name), { x: margin, y: H - margin + 14, size: 7.5, font, color: PDFLib.rgb(0.45, 0.45, 0.5) });
    const label = fill(T.page, { n: p + 1, m: pageCount });
    page.drawText(label, { x: W - margin - font.widthOfTextAtSize(label, 7.5), y: margin - 22, size: 7.5, font, color: PDFLib.rgb(0.45, 0.45, 0.5) });
    let y = H - margin - 10;
    for (const line of lines.slice(p * rows, (p + 1) * rows)) {
      if (line) page.drawText(safe(line), { x: margin, y, size, font, color: PDFLib.rgb(0.1, 0.1, 0.12) });
      y -= lead;
    }
  }
  return doc.save();
}

async function imagesToPdf(PDFLib, images) {
  const doc = await PDFLib.PDFDocument.create();
  for (const im of images) {
    let blob = im.blob;
    if (!blob && im.canvas) blob = await canvasBlob(im.canvas);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
    const img = isJpg ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
    if (im.width && im.height) {
      const page = doc.addPage([im.width, im.height]);
      page.drawImage(img, { x: 0, y: 0, width: im.width, height: im.height });
      continue;
    }
    // Fit onto an A4 page in the image's orientation, never enlarging past 150 dpi.
    const land = img.width > img.height;
    const [W, H] = land ? [A4[1], A4[0]] : A4;
    const m = 28;
    const s = Math.min((W - 2 * m) / img.width, (H - 2 * m) / img.height, 72 / 150 * (im.dpiScale || 1) * 2);
    const w = img.width * s, h = img.height * s;
    const page = doc.addPage([W, H]);
    page.drawImage(img, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
  }
  return doc.save();
}

/** Turns the app's pages into PDF bytes, or returns { html } for documents only the browser can lay out. */
async function buildPdf(out) {
  if (out.pdf) return out.pdf;
  if (out.html) return null;
  const PDFLib = await pdfLib();
  if (out.text != null) return textToPdf(PDFLib, out.text, out.name || '', out.mono);
  if (out.images?.length) return imagesToPdf(PDFLib, out.images);
  throw new Error('nothing to export');
}

function printUrl(url, cleanup) {
  const frame = document.createElement('iframe');
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '1px', height: '1px', border: '0', opacity: '0' });
  frame.src = url;
  document.body.append(frame);
  frame.addEventListener('load', () => {
    setTimeout(() => {
      try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch { window.open(url, '_blank'); }
    }, 300);
    setTimeout(() => { frame.remove(); cleanup?.(); }, 120000);
  });
}

/** Makes a document safe to print in this origin: no scripts, event handlers, javascript: URLs or embeds. */
function inertHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html'); // parsing never runs anything
  doc.querySelectorAll('script, iframe, frame, object, embed, base, meta[http-equiv]').forEach(n => n.remove());
  for (const node of doc.querySelectorAll('*')) {
    for (const a of [...node.attributes]) {
      if (/^on/i.test(a.name) || /^\s*(javascript|vbscript|data:text\/html)/i.test(a.value) && /^(href|src|action|formaction|xlink:href|srcdoc)$/i.test(a.name)) node.removeAttribute(a.name);
    }
  }
  // A second line of defence: the page itself forbids any script.
  const csp = doc.createElement('meta');
  csp.httpEquiv = 'Content-Security-Policy';
  csp.content = "script-src 'none'; object-src 'none'; frame-src 'none'";
  doc.head.prepend(csp);
  return '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
}

function printHtml(html) {
  const url = URL.createObjectURL(new Blob([inertHtml(html)], { type: 'text/html' }));
  printUrl(url, () => URL.revokeObjectURL(url));
}

async function getPages() {
  if (!reg?.pages || (reg.enabled && !reg.enabled())) { toast(T.open); return null; }
  return reg.pages();
}

export async function savePdf() {
  closeMenus();
  let out;
  try {
    if (reg?.savePdf && (!reg.enabled || reg.enabled())) return await reg.savePdf();
    out = await getPages();
    if (!out) return;
    if (out.html) { toast(T.html, { timeout: 6000 }); printHtml(out.html); return; }
    const busy = (out.pdf ? null : toast(T.busy, { timeout: 60000 }));
    const bytes = await buildPdf(out);
    busy?.remove?.();
    const name = `${baseName(out.name)}.pdf`;
    if (reg.saveBytes) { await reg.saveBytes(bytes, name); return; } // the app reports the result itself
    download(new Blob([bytes], { type: 'application/pdf' }), name);
    toast(T.saved, { kind: 'success' });
  } catch (err) {
    console.error(err);
    toast(fill(T.fail, { msg: err.message || err }), { kind: 'error', timeout: 8000 });
  }
}

export async function printDoc() {
  closeMenus();
  try {
    if (reg?.print && (!reg.enabled || reg.enabled())) return await reg.print();
    const out = await getPages();
    if (!out) return;
    if (out.html) return printHtml(out.html);
    const bytes = await buildPdf(out);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    printUrl(url, () => URL.revokeObjectURL(url));
  } catch (err) {
    console.error(err);
    toast(fill(T.fail, { msg: err.message || err }), { kind: 'error', timeout: 8000 });
  }
}

/** What "Open in…" can hand over. Every app that can print pages can also give another editor a PDF. */
function makers() {
  if (!reg?.openIn || (reg.enabled && !reg.enabled())) return null;
  const pdf = reg.pages && (async () => {
    const out = await reg.pages();
    return out && { bytes: await buildPdf(out), name: `${baseName(out.name)}.pdf`, mime: 'application/pdf' };
  });
  return { ...(pdf ? { pdf } : {}), ...reg.openIn };
}

/** The "Open in…" entry alone, for a context menu. */
export const openInItem = () => openInMenu(makers());

/** Menu items "Save as PDF…", "Print…" and "Open in…", for the app's own File menu. */
export function pdfPrintItems() {
  const off = () => !!(reg?.enabled && !reg.enabled());
  return [
    { label: T.pdf, raw: true, icon: 'fileText', key: 'Mod+Alt+P', action: savePdf, disabled: off },
    { label: T.print, raw: true, icon: 'print', key: 'Mod+P', action: printDoc, disabled: off },
    openInMenu(makers()),
  ];
}

function openMenu(btn) {
  const own = (reg?.items?.() || []).filter(Boolean);
  const items = [...own, ...(own.length ? ['-'] : []), ...pdfPrintItems()];
  const r = btn.getBoundingClientRect();
  btn.classList.add('open');
  showMenu(items, r.right, r.bottom + 4, { align: 'right', minWidth: 230, onClose: () => btn.classList.remove('open') });
}

function mount() {
  const right = document.querySelector('.titlebar-right');
  if (!right || document.getElementById('efExport')) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'efExport';
  btn.className = 'ef-export';
  btn.setAttribute('data-menu-trigger', '');
  btn.setAttribute('aria-haspopup', 'menu');
  btn.innerHTML = `${SVG.export}<span>${T.exp}</span>${SVG.caret}`;
  btn.addEventListener('click', e => {
    e.stopPropagation();
    if (btn.classList.contains('open')) { closeMenus(); return; }
    openMenu(btn);
  });
  right.prepend(btn);
  refresh();
}

/** Re-checks whether the button is enabled (call after opening or closing a document). */
export function refresh() {
  const btn = document.getElementById('efExport');
  if (btn) btn.classList.toggle('idle', !!(reg?.enabled && !reg.enabled()));
}

export function registerExport(options) {
  reg = options;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  // Ctrl/Cmd+Alt+P saves a PDF in every app; Ctrl/Cmd+P prints unless the app handles it itself.
  addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod || e.shiftKey) return;
    if (e.altKey && (e.code === 'KeyP')) { e.preventDefault(); savePdf(); }
    else if (!e.altKey && e.key.toLowerCase() === 'p' && !options.ownPrintKey) { e.preventDefault(); printDoc(); }
  });
  setInterval(refresh, 800);
}
