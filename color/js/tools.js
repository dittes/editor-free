// tools.js
// Dialogs for whole-palette work: export with a live preview of the code, and gradient pictures.

import { state, prefs } from './store.js';
import { el, dialog, toast, progress, field, selectEl, checkboxEl } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { FORMATS } from './color.js';
import * as f from './formats.js';

let app = null;
export function initTools(a) { app = a; }

const BIN = {
  ase: { label: 'Adobe Swatch Exchange (.ase)', note: 'For Photoshop, Illustrator, InDesign and Affinity.', mime: 'application/octet-stream', make: d => f.toASE(d) },
  aco: { label: 'Photoshop swatches (.aco)', note: 'For the Swatches panel of Photoshop.', mime: 'application/octet-stream', make: d => f.toACO(d) },
  swatches: { label: 'Procreate palette (.swatches)', note: 'For Procreate on the iPad. It holds up to 30 colours.', mime: 'application/octet-stream', make: d => f.toSwatches(d) },
  png: { label: 'Picture (PNG)', note: 'A clean sheet with all colours and their codes, to share or paste into a document.', mime: 'image/png', shades: true, make: (d, o) => f.sheetPNG(d, o) },
  svg: { label: 'Swatch sheet (SVG)', note: 'Vector sheet for Figma, Illustrator or Inkscape.', mime: 'image/svg+xml', shades: true, make: (d, o) => f.sheetSVG(d, o) },
  pdf: { label: 'Swatch sheet (PDF)', note: 'A4 page to print or send.', mime: 'application/pdf', shades: true, make: (d, o) => f.sheetPDF(d, o) },
};

/** Builds one export and returns { blob, name }. */
export async function buildExport(id, opts = {}) {
  const d = state.active, def = f.CODE[id] || BIN[id], o = { fmt: 'hex', shades: false, ...opts };
  const data = await def.make(d, o), base = f.safe(f.stem(d.name));
  return { blob: data instanceof Blob ? data : new Blob([data], { type: def.mime }), name: `${base}.${def.ext || id}` };
}

async function run(id, opts) {
  const p = progress('Exporting…');
  let out;
  try { out = await buildExport(id, opts); } catch (err) {
    console.error(err);
    toast(t('The export failed: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 });
    return;
  } finally { p.done(); }
  await app.saveFile(out.blob, out.name, out.blob.type);
}
export async function quickExport(id) { if (state.active) await run(id); }

export async function exportTool(start) {
  const d = state.active;
  if (!d) return;
  let id = start || prefs('exportAs') || 'css';
  if (!f.CODE[id] && !BIN[id]) id = 'css';
  const list = [...Object.entries(f.CODE).map(([k, v]) => [k, v.label]), ...Object.entries(BIN).map(([k, v]) => [k, v.label])];
  const kinds = el('div.exp-list', { role: 'radiogroup' }, ...list.map(([k, label]) => el('button', { type: 'button', role: 'radio', dataset: { exp: k }, 'aria-checked': String(k === id), onclick: () => { id = k; prefs('exportAs', k); refresh(); } }, t(label))));
  const fmt = selectEl(FORMATS.map(([k, l]) => [k, l]), prefs('copyAs') || 'hex', () => refresh());
  const fmtField = field('Colour format', fmt);
  const shades = checkboxEl('With all shades from 50 to 950', false, () => refresh());
  const box = el('div.exp-prev');
  const copy = el('button.btn.sm', { type: 'button', onclick: () => app.actions.copy(box.textContent, { quiet: true }) }, el('span', { html: icon('copy', 14) }), t('Copy'));
  let url = null;
  const refresh = () => {
    for (const b of kinds.children) b.setAttribute('aria-checked', String(b.dataset.exp === id));
    const code = f.CODE[id], def = code || BIN[id], o = { fmt: fmt.value, shades: shades.input.checked };
    fmtField.hidden = !def.fmt; shades.hidden = !def.shades; copy.hidden = !code;
    if (url) { URL.revokeObjectURL(url); url = null; }
    if (code) box.replaceChildren(el('pre', code.make(d, o)));
    else {
      url = URL.createObjectURL(new Blob([f.sheetSVG(d, def.shades ? o : {})], { type: 'image/svg+xml' }));
      box.replaceChildren(el('p', t(def.note)), el('img', { src: url, alt: '' }));
    }
  };
  refresh();
  const ok = await dialog({ title: 'Export palette', width: 760, className: 'exp-dlg', body: el('div.exp', kinds, el('div.exp-main', el('div.exp-opts', fmtField, shades, el('div.grow'), copy), box)),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Download', value: true, primary: true }] });
  if (url) URL.revokeObjectURL(url);
  if (ok) await run(id, { fmt: fmt.value, shades: shades.input.checked });
}

const SIZES = [['1920x1080', 'Desktop 1920 × 1080'], ['3840x2160', '4K 3840 × 2160'], ['1170x2532', 'Phone 1170 × 2532'], ['1080x1080', 'Square 1080 × 1080'], ['1200x630', 'Link preview 1200 × 630']];
export async function gradientTool() {
  const d = state.active;
  if (!d) return;
  const size = selectEl(SIZES, '1920x1080'), svgOk = d.gradient.type !== 'conic';
  const type = selectEl([['png', 'PNG'], ...(svgOk ? [['svg', 'SVG']] : [])], 'png');
  const ok = await dialog({ title: 'Save gradient as picture', width: 400, body: el('div.stack', field('Size', size), field('File type', type)), buttons: [{ label: 'Cancel', value: null }, { label: 'Download', value: true, primary: true }] });
  if (!ok) return;
  const [w, h] = size.value.split('x').map(Number), name = `${f.safe(f.stem(d.name))}-gradient`;
  if (type.value === 'svg') await app.saveFile(f.gradientSVG(d.gradient, d.hexes, w, h), `${name}.svg`, 'image/svg+xml');
  else await app.saveFile(await f.gradientPNG(d.gradient, d.hexes, w, h), `${name}.png`, 'image/png');
}
