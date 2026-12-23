// tools.js
// Dialogs: export with preview, pasting a table, and the quick exports of the menu.

import { state, prefs } from './store.js';
import { el, dialog, toast, progress, field, selectEl, checkboxEl, canWebp, formatBytes } from './ui.js';
import { t, LANG } from './i18n.js';
import { toSVG } from './scene.js';
import { theme } from './theme.js';
import * as x from './export.js';
import { draw } from './viewer.js';

let app = null;
export function initTools(a) { app = a; }

export const KINDS = {
  png: ['Picture (PNG)', 'For documents, slides and messages.', 'image/png'],
  svg: ['Vector graphic (SVG)', 'Sharp at any size. For websites, Figma, Illustrator and Inkscape. The font is inside.', 'image/svg+xml'],
  pdf: ['PDF', 'Sharp shapes and text you can select, ready to print.', 'application/pdf'],
  html: ['Interactive web page (HTML)', 'One file that opens in any browser, also without internet: values on hover, a legend that highlights, and a table to sort.', 'text/html'],
  ...(canWebp() ? { webp: ['Small picture (WebP)', 'For websites: much smaller than PNG.', 'image/webp'] } : {}),
  csv: ['Values in the chart (CSV)', 'The numbers behind the chart as a table, after adding up and sorting.', 'text/csv'],
};

/** Builds one export and returns { blob, name }. */
export async function buildExport(id, { k = 2, clear = false } = {}) {
  const d = state.active, spec = clear && ['png', 'svg', 'webp'].includes(id) ? { ...d.spec, clear: true } : d.spec, title = d.spec.title;
  await d.ready();
  const sc = draw(d, spec);
  if (sc.empty) throw new Error(t('There is no chart yet.'));
  const make = { png: () => x.pngFile(sc, k), webp: () => x.pngFile(sc, k, 'image/webp'), svg: () => x.svgFile(sc, title || t('Chart')), pdf: () => x.pdfFile(sc, title), html: () => x.htmlFile(sc, { title, lang: LANG, T: t, theme: theme(d.spec) }), csv: () => x.csvFile(sc, t, LANG) };
  const data = await make[id]();
  return { blob: data instanceof Blob ? data : new Blob([data], { type: KINDS[id][2] }), name: `${x.safe(title || x.stem(d.name))}.${id}` };
}
async function run(id, opts) {
  const p = progress('Exporting…'); let out;
  try { out = await buildExport(id, opts); } catch (err) { console.warn(err); toast(t('The export failed: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); return; } finally { p.done(); }
  await app.saveFile(out.blob, out.name, out.blob.type);
}
export async function quickExport(id) { if (state.active) await run(id); }

export async function copyPicture() {
  if (!state.active) return;
  try {
    const { blob } = await buildExport('png');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    toast(t('The picture is on the clipboard.'), { kind: 'success' });
  } catch (err) { console.warn(err); toast(t('Your browser does not allow copying here.'), { kind: 'warn' }); }
}

export async function exportTool(start) {
  const d = state.active; if (!d) return;
  await d.ready();
  if (draw(d).empty) { toast(t('There is no chart yet.'), { kind: 'warn' }); return; }
  let id = start || prefs('exportAs') || 'png'; if (!KINDS[id]) id = 'png';
  const kinds = el('div.exp-list', { role: 'radiogroup' }, ...Object.entries(KINDS).map(([k, [label]]) => el('button', { type: 'button', role: 'radio', dataset: { exp: k }, 'aria-checked': String(k === id), onclick: () => { id = k; prefs('exportAs', k); refresh(); } }, t(label))));
  const { w, h } = d.spec, scale = selectEl([1, 2, 3, 4].map(k => [k, '']), 2, () => refresh());
  for (const o of scale.options) o.textContent = `${w * o.value} × ${h * o.value} px`;
  const size = field('Size', scale), clear = checkboxEl('Transparent background', !!d.spec.clear, () => refresh()), note = el('p.exp-note'), box = el('div.exp-prev'), bytes = el('span.exp-size');
  let job = 0;
  const refresh = async () => {
    for (const b of kinds.children) b.setAttribute('aria-checked', String(b.dataset.exp === id));
    const pic = id === 'png' || id === 'webp'; size.hidden = !pic; clear.hidden = !pic && id !== 'svg'; note.textContent = t(KINDS[id][1]); bytes.textContent = '';
    const mine = ++job, sc = draw(d, clear.input.checked && !clear.hidden ? { ...d.spec, clear: true } : d.spec);
    if (id === 'csv') box.replaceChildren(el('pre', new TextDecoder().decode(x.csvFile(sc, t, LANG)).split('\r\n').slice(0, 60).join('\n')));
    else { box.innerHTML = toSVG(sc, { fluid: true }); box.classList.toggle('checks', clear.input.checked && !clear.hidden); }
    try { const out = await buildExport(id, { k: +scale.value, clear: clear.input.checked }); if (mine === job) bytes.textContent = formatBytes(out.blob.size); } catch (err) { console.warn(err); }
  };
  refresh();
  const ok = await dialog({ title: 'Export chart', width: 780, className: 'exp-dlg', body: el('div.exp', kinds, el('div.exp-main', note, box, el('div.exp-opts', size, clear, el('div.grow'), bytes))),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Download', value: true, primary: true }] });
  job++;
  if (ok) await run(id, { k: +scale.value, clear: clear.input.checked });
}

export async function pasteTool() {
  const area = el('textarea.input.mono', { rows: 12, spellcheck: 'false', autofocus: true, 'aria-label': t('Table'), placeholder: t('Month;Revenue\nJanuary;1200\nFebruary;1350') });
  const ok = await dialog({ title: 'Paste a table', width: 620, body: el('div.stack', el('p.dlg-text', t('Copy the cells in Excel, Google Sheets, a web page or an email and paste them here. Commas, semicolons, tabs and Markdown tables are recognised.')), area),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Show charts', value: true, primary: true }], validate: () => { const has = !!area.value.trim(); if (!has) area.focus(); return has; } });
  return ok ? area.value : null;
}
