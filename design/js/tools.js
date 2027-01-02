// tools.js
// Dialogs: new size, change the size, export, print sheets, and many copies from a list.

import { state } from './store.js';
import { el, dialog, field, segmented, selectEl, checkboxEl, slider, progress, toast, pickFiles, formatBytes, canWebp } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { FORMATS, FORMAT_GROUPS, format, toUnits, fromUnits, sizeText } from './formats.js';
import { rasterBlob, svgText, pdfBytes, sheetPlan, PAPERS, safeScale, prepare } from './export.js';
import { pageCanvas } from './render.js';
import { fflate } from './lib.js';
import { MM, DesignDoc, blankPage } from './doc.js';
import { makeId } from './id.js';

let app;
export const initTools = a => { app = a; };
export const stem = name => name.replace(/\.[^.]+$/, '');
const clean = name => name.replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 100) || 'design';

// ─── Sizes ────────────────────────────────────────────────────────────────────

/** All formats as tiles, with a field for own sizes. Calls pick({ w, h, unit }) in units of the document. */
function sizePicker(pick, now = null) {
  const tile = f => { const k = 46 / Math.max(f.w, f.h); return el('button.ds-size-tile', { type: 'button', dataset: { format: f.id }, 'aria-pressed': String(!!now && f.unit === now.unit && Math.abs(toUnits(f.w, f.unit) - now.w) < 1 && Math.abs(toUnits(f.h, f.unit) - now.h) < 1), onclick: () => pick({ w: toUnits(f.w, f.unit), h: toUnits(f.h, f.unit), unit: f.unit, id: f.id }) }, el('span.ds-size-box', el('i', { style: { width: `${Math.max(6, f.w * k)}px`, height: `${Math.max(6, f.h * k)}px` } })), el('span', el('strong', t(f.name)), el('small', sizeText(toUnits(f.w, f.unit), toUnits(f.h, f.unit), f.unit)))); };
  const u0 = now?.unit || 'mm', w = el('input.input', { type: 'number', min: 1, step: 'any', value: now ? +fromUnits(now.w, u0).toFixed(1) : 210, 'aria-label': t('Width') }), h = el('input.input', { type: 'number', min: 1, step: 'any', value: now ? +fromUnits(now.h, u0).toFixed(1) : 297, 'aria-label': t('Height') }), u = selectEl([['mm', 'mm'], ['in', 'inch'], ['px', 'pixels']], u0);
  const own = () => { const a = toUnits(+w.value, u.value), b = toUnits(+h.value, u.value); if (!(a >= 8 && b >= 8 && a <= 12000 && b <= 12000)) { toast(t('This size is too small or too large.'), { kind: 'warn' }); return; } pick({ w: a, h: b, unit: u.value }); };
  u.setAttribute('aria-label', t('Unit'));
  return el('div.ds-sizes', el('div.ds-own', el('strong', t('Your own size')), w, el('span', '×'), h, u, el('button.btn', { type: 'button', onclick: own }, t('Use this size'))), ...FORMAT_GROUPS.flatMap(([g, name]) => [el('div.ds-h', t(name)), el('div.ds-size-grid', ...FORMATS.filter(f => f.group === g).map(tile))]));
}
export function newDialog() {
  return dialog({ title: 'New empty design', width: 760, className: 'ds-wide', buttons: [{ label: 'Cancel', value: null }], onOpen(box, close) { box.querySelector('.dlg-body').append(sizePicker(s => close(s))); }, body: '' });
}
export async function resizeDialog() {
  const d = state.active, both = d.undoStack.length || d.fileHandle || d.recentId;
  let copy = true;
  const s = await dialog({ title: 'Change the size', width: 760, className: 'ds-wide', buttons: [{ label: 'Cancel', value: null }], body: el('div.stack', el('p.dlg-text', t('The design is arranged for the new size. Look it over afterwards: text may need a nudge.')), checkboxEl('Keep this design and make a copy in the new size', copy, v => { copy = v; })), onOpen(box, close) { box.querySelector('.dlg-body').append(sizePicker(q => close(q), d)); } });
  if (!s) return;
  if (!copy || !both && !copy) { d.change('Change the size', x => x.resize(s.w, s.h, s.unit)); return; }
  const n = new DesignDoc(`${d.name} ${s.id ? t(format(s.id).name) : sizeText(s.w, s.h, s.unit)}`, d.data());
  n.assets = new Map(d.assets);
  n.resize(s.w, s.h, s.unit); n.fit(); n.dirty = true; n.savedSnap = null;
  app.addDoc(n);
}

// ─── Export ───────────────────────────────────────────────────────────────────

const TYPES = { png: ['PNG', 'image/png'], jpg: ['JPG', 'image/jpeg'], webp: ['WebP', 'image/webp'], svg: ['SVG', 'image/svg+xml'], pdf: ['PDF', 'application/pdf'] };
const pageName = (d, i, ext) => `${clean(d.name)}${d.pages.length > 1 ? `-${String(i + 1).padStart(String(d.pages.length).length, '0')}` : ''}.${ext}`;

/** "1-3, 5" → page numbers from 0. Empty: all. */
function parsePages(s, n) { const out = new Set(); for (const m of s.matchAll(/(\d+)\s*(?:[-–]\s*(\d+))?/g)) for (let i = +m[1]; i <= Math.min(+(m[2] || m[1]), n); i++) if (i > 0) out.add(i - 1); return [...out].sort((a, b) => a - b); }

export async function exportTool(kind = null) {
  const d = state.active;
  if (!d) return;
  app.viewer.stopEdit();
  const o = { type: kind || (d.print ? 'pdf' : 'png'), scale: 1, quality: 92, clear: false, pages: d.pages.length > 1 ? 'all' : 'this', range: `1-${d.pages.length}`, layout: 'page', paper: LANG === 'en' && navigator.language === 'en-US' ? 'letter' : 'a4', fill: d.pages.length > 2 ? 'each' : 'same', duplex: d.pages.length === 2, bleed: false, marks: false };
  const note = el('p.insp-note'), box = el('div.stack.ds-export'), small = Math.min(...['a4', 'a3'].map(p => (sheetPlan(d, p).count > 1 ? 0 : 1))) === 0;
  const draw = () => {
    const pdf = o.type === 'pdf', pix = ['png', 'jpg', 'webp'].includes(o.type), k = d.exportScale * o.scale, real = safeScale(d, k), parts = [];
    parts.push(segmented([['png', 'PNG'], ['jpg', 'JPG'], ...(canWebp() ? [['webp', 'WebP']] : []), ['svg', 'SVG'], ['pdf', 'PDF']], o.type, v => { o.type = v; draw(); }));
    parts.push(el('p.insp-note', t({ png: 'Best for social media and websites. Sharp, and can have a clear background.', jpg: 'Small files, good for photos and email.', webp: 'Very small files for websites.', svg: 'Drawing that stays sharp at every size. Letters become outlines.', pdf: 'Best for printing at home or at a print shop. Stays sharp at every size.' }[o.type])));
    if (d.pages.length > 1) parts.push(field('Pages', el('div.row', selectEl([['all', 'All pages'], ['this', 'Only this page'], ['some', 'These pages']], o.pages, v => { o.pages = v; draw(); }), o.pages === 'some' ? (() => { const i = el('input.input', { value: o.range, 'aria-label': t('Pages') }); i.addEventListener('input', () => { o.range = i.value; }); return i; })() : null)));
    if (pix) {
      parts.push(field('Size', selectEl([[0.5, t('Half')], [1, d.print ? t('Print quality (300 dpi)') : t('As designed')], [2, d.print ? '600 dpi' : t('Double')], ...(d.print ? [] : [[3, t('Triple')]])].map(([v, l]) => [v, `${l}: ${Math.round(d.w * safeScale(d, d.exportScale * v))} × ${Math.round(d.h * safeScale(d, d.exportScale * v))} px`]), o.scale, v => { o.scale = +v; draw(); })));
      if (real < k * 0.99) parts.push(el('p.insp-note', t('This is the largest picture a browser can make. For printing, choose PDF.')));
      if (o.type !== 'png') parts.push(field('Quality', slider(30, 100, 1, o.quality, v => { o.quality = v; }, v => `${v} %`)));
      if (o.type !== 'jpg') parts.push(checkboxEl('Clear background', o.clear, v => { o.clear = v; }));
    }
    if (o.type === 'svg') parts.push(checkboxEl('Clear background', o.clear, v => { o.clear = v; }));
    if (pdf) {
      if (small) parts.push(field('Print layout', segmented([['page', 'One per page'], ['sheet', 'Many on one sheet']], o.layout, v => { o.layout = v; draw(); })));
      if (o.layout === 'sheet') {
        const P = sheetPlan(d, o.paper, { margin: o.marks ? 8 : 5, gap: o.bleed ? 6 * MM : 0 });
        parts.push(el('div.row', field('Paper', selectEl(Object.entries(PAPERS).map(([id, p]) => [id, p[2]]), o.paper, v => { o.paper = v; draw(); })), d.pages.length > 1 ? field('What goes on the sheet', selectEl([['same', 'The same design everywhere'], ['each', 'Every page once']], o.fill, v => { o.fill = v; draw(); })) : null));
        if (d.pages.length > 1 && d.pages.length % 2 === 0) parts.push(checkboxEl('Front and back (pages 1 and 2 belong together)', o.duplex, v => { o.duplex = v; draw(); }));
        parts.push(el('p.insp-note', P.count ? t('{n} fit on one sheet.', { n: P.count }) + (o.duplex ? ` ${t('Print on both sides and turn on the long edge.')}` : '') : t('The design is too large for this paper.')));
      }
      parts.push(checkboxEl('3 mm extra at the edges (bleed) for the print shop', o.bleed, v => { o.bleed = v; draw(); }), checkboxEl('Cutting marks', o.marks, v => { o.marks = v; draw(); }));
      if (d.print) parts.push(el('p.insp-note', t('Colours are saved as RGB. Most online print shops convert them; bright colours can look a little calmer on paper.')));
    }
    parts.push(note);
    box.replaceChildren(...parts);
  };
  draw();
  const go = await dialog({ title: 'Export', width: 500, body: box, buttons: [...(canShare() ? [{ label: 'Share…', value: 'share' }, { spacer: true }] : []), { label: 'Cancel', value: null }, { label: 'Export', value: 'save', primary: true }], validate: () => { if (o.pages === 'some' && !parsePages(o.range, d.pages.length).length) { toast(t('Type the pages you want, such as 1-3, 5.'), { kind: 'warn' }); return false; } return true; } });
  if (!go) return;
  const list = o.pages === 'all' ? d.pages : o.pages === 'this' ? [d.page] : parsePages(o.range, d.pages.length).map(i => d.pages[i]);
  const p = progress(o.type === 'pdf' ? 'Creating the PDF…' : 'Creating the picture…');
  let out;
  try { out = await make(d, list, o, f => p.set(f)); } catch (err) { console.warn(err); toast(t(err.message === 'too large' ? 'The design is too large for this paper.' : 'The file could not be made. Try a smaller size.'), { kind: 'error', timeout: 6000 }); return; } finally { p.done(); }
  if (go === 'share') return share([out]);
  return app.saveFile(out.blob, out.name);
}
/** One file: the picture or PDF, or a ZIP of several pictures. */
export async function make(d, list, o, set = () => {}) {
  if (o.type === 'pdf') return { blob: new Blob([await pdfBytes(d, { pages: list, bleed: o.bleed ? 3 : 0, marks: o.marks, sheet: o.layout === 'sheet' ? { paper: o.paper, fill: o.fill, duplex: o.duplex && list.length % 2 === 0 } : null, onProgress: set })], { type: 'application/pdf' }), name: `${clean(d.name)}.pdf` };
  const one = async page => (o.type === 'svg' ? new Blob([await svgText(d, page, { background: !o.clear })], { type: 'image/svg+xml' }) : rasterBlob(d, page, { type: o.type, scale: d.exportScale * (o.scale || 1), quality: (o.quality || 92) / 100, transparent: o.clear }));
  if (list.length === 1) return { blob: await one(list[0]), name: list[0] === d.page && d.pages.length > 1 ? pageName(d, d.index, o.type) : `${clean(d.name)}.${o.type}` };
  const files = {};
  for (const [i, page] of list.entries()) { files[pageName(d, d.pages.indexOf(page), o.type)] = [new Uint8Array(await (await one(page)).arrayBuffer()), { level: o.type === 'svg' ? 6 : 0 }]; set((i + 1) / list.length); await new Promise(r => setTimeout(r)); }
  return { blob: new Blob([(await fflate()).zipSync(files)], { type: 'application/zip' }), name: `${clean(d.name)}.zip` };
}
export async function quickExport(type) {
  const d = state.active; if (!d) return;
  app.viewer.stopEdit();
  const p = progress(type === 'pdf' ? 'Creating the PDF…' : 'Creating the picture…');
  try { const f = await make(d, d.pages, { type }, x => p.set(x)); p.done(); return await app.saveFile(f.blob, f.name); } catch (err) { console.warn(err); toast(t('The file could not be made. Try a smaller size.'), { kind: 'error' }); } finally { p.done(); }
}
export const canShare = () => { try { return matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [new File(['x'], 'x.png', { type: 'image/png' })] }); } catch { return false; } };
async function share(list) { try { await navigator.share({ files: list.map(f => new File([f.blob], f.name, { type: f.blob.type })) }); } catch (err) { if (err.name !== 'AbortError') for (const f of list) await app.saveFile(f.blob, f.name); } }
export async function shareTool() { const d = state.active; app.viewer.stopEdit(); return share([await make(d, [d.page], { type: 'png' })]); }

// ─── Many from a list ─────────────────────────────────────────────────────────

const HOLE = /\{\{\s*([^{}]+?)\s*\}\}/g;
/** Names of the gaps {{Name}} in a design. */
export const gaps = d => { const s = new Set(); for (const p of d.pages) for (const o of p.objects) for (const v of [o.text, o.data]) if (v) for (const m of v.matchAll(HOLE)) s.add(m[1]); return [...s]; };

/** Rows from a table copied out of a spreadsheet, or a CSV file. */
export function parseTable(s) {
  s = s.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const line = s.split('\n')[0] || '', sep = ['\t', ';', ','].map(c => [c, line.split(c).length]).sort((a, b) => b[1] - a[1])[0], c = sep[1] > 1 ? sep[0] : '\t', rows = [];
  let row = [''], quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) { if (ch === '"') { if (s[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else quoted = false; } else row[row.length - 1] += ch; }
    else if (ch === '"' && !row.at(-1)) quoted = true;
    else if (ch === c) row.push('');
    else if (ch === '\n') { rows.push(row); row = ['']; } else row[row.length - 1] += ch;
  }
  rows.push(row);
  return rows.map(r => r.map(v => v.trim())).filter(r => r.some(Boolean));
}
/** The design once for every row: gaps are filled, long names get smaller letters. */
export async function fillRows(d, rows) {
  const names = rows[0].map(n => n.toLowerCase()), pages = [], { shrink, fitBox } = await import('./text.js');
  await prepare(d);
  for (const row of rows.slice(1)) for (const p of d.pages) {
    const q = structuredClone(p); q.id = makeId('p');
    const put = s => s.replace(HOLE, (all, n) => { const i = names.indexOf(n.toLowerCase()); return i < 0 ? all : row[i] ?? ''; });
    for (const o of q.objects) {
      o.id = makeId();
      if (o.data) o.data = put(o.data) || ' ';
      if (o.type === 'text' && HOLE.test(o.text)) { HOLE.lastIndex = 0; const h = o.h; o.text = put(o.text) || ' '; if (!o.curve) shrink(o, h * 1.02); fitBox(o); }
      HOLE.lastIndex = 0;
    }
    pages.push(q);
  }
  return pages;
}
export async function bulkTool() {
  const d = state.active;
  if (!d) return;
  app.viewer.stopEdit();
  const names = gaps(d);
  if (!names.length) {
    const go = await dialog({ title: 'Many from a list', width: 480, body: el('div.stack', el('p.dlg-text', t('Make one certificate, badge or card for every person on a list.')), el('p.dlg-text', t('First mark the words that change: write {{Name}} in a text of your design. You can use several, such as {{Name}} and {{Company}}.'))), buttons: [{ label: 'Cancel', value: null }, { label: 'Add a text with {{Name}}', value: true, primary: true }] });
    if (go) app.actions.addText({ text: t('Add a text with {{Name}}').match(/\{\{.+?\}\}/)[0], font: d.pair?.[0] || 'Poppins', wt: 700, k: 0.08, align: 'center' });
    return;
  }
  const isNo = n => ['number', 'nummer', 'numéro', 'número', 'číslo', 'numer', 'no', 'nr', t('Number').toLowerCase()].includes(n.toLowerCase()), area = el('textarea.input.ds-list', { rows: 8, spellcheck: 'false', 'aria-label': t('Your list') }), info = el('div.ds-bulkinfo'), rest = names.filter(n => !isNo(n)), auto = names.find(isNo), count = el('input.input.ds-num', { type: 'number', min: 1, max: 500, value: 24, 'aria-label': t('How many') });
  area.placeholder = rest.length ? [rest.join('\t'), ...['Anna', 'Ben'].map(v => rest.map((_, i) => (i ? '…' : v)).join('\t'))].join('\n') : '';
  const read = () => {
    if (!rest.length) { const n = Math.max(1, Math.min(500, Math.round(+count.value) || 1)); return [[auto], ...Array.from({ length: n }, (_, i) => [String(i + 1).padStart(3, '0')])]; }
    let rows = parseTable(area.value);
    if (!rows.length) return null;
    const head = rows[0].map(v => v.toLowerCase());
    if (!rest.some(n => head.includes(n.toLowerCase()))) rows = [rest, ...rows];       // no headings: the columns are the gaps in order
    if (auto && !rows[0].some(isNo)) rows = rows.map((r, i) => [...r, i ? String(i).padStart(3, '0') : auto]);
    return rows.slice(0, 501);
  };
  const show = () => { const r = read(), n = r ? r.length - 1 : 0, lost = r ? rest.filter(x => !r[0].some(h => h.toLowerCase() === x.toLowerCase())) : []; info.replaceChildren(el('strong', n ? t('{n} copies', { n }) : ''), lost.length ? el('span', t('Not in your list: {names}', { names: lost.join(', ') })) : ''); return n; };
  area.addEventListener('input', show); count.addEventListener('input', show);
  const body = el('div.stack', rest.length ? el('p.dlg-text', t('Copy the cells from your spreadsheet and paste them here, or open a CSV file. The first line can hold the headings: {names}.', { names: rest.join(', ') })) : el('p.dlg-text', t('This design only needs a running number.')),
    rest.length ? area : field('How many', count), rest.length ? el('div.row', el('button.btn.sm', { type: 'button', onclick: async () => { const [f] = await pickFiles({ accept: '.csv,.tsv,.txt,text/csv' }); if (f) { area.value = await f.text(); show(); } } }, el('span', { html: icon('open', 14) }), t('Open a CSV file…'))) : null, info);
  show();
  const ok = await dialog({ title: 'Many from a list', width: 560, body, buttons: [{ label: 'Cancel', value: null }, { label: 'Make the copies', value: true, primary: true }], validate: () => { if (show()) return true; toast(t('Add at least one line to the list.'), { kind: 'warn' }); return false; } });
  if (!ok) return;
  const rows = read(), p = progress('Making the copies…');
  try {
    await new Promise(r => setTimeout(r, 30));
    const n = new DesignDoc(`${d.name} (${rows.length - 1})`, { ...d.data(), pages: await fillRows(d, rows) });
    n.assets = new Map(d.assets); n.dirty = true; n.savedSnap = null;
    app.addDoc(n);
    toast(t('{n} copies made. Look them over, then export them as one PDF or as pictures.', { n: rows.length - 1 }), { kind: 'success', timeout: 7000, action: { label: t('Export…'), run: () => exportTool('pdf') } });
    return n;
  } finally { p.done(); }
}
export { formatBytes, pageCanvas, blankPage };
