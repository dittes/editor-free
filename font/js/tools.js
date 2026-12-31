// tools.js
// Dialogs for whole-font work: new font, font info, export with subsetting, web-font kit,
// batch conversion, characters, spacing, slant and scale, importing drawings and instances.

import { state, options, setOption, prefs } from './store.js';
import { el, dialog, toast, progress, pickFiles, formatBytes, field, checkboxEl, selectEl, segmented, slider, nextFrame } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { fflate } from './lib.js';
import { FontDoc } from './doc.js';
import { parseFont } from './otf/parse.js';
import { buildSfnt, outlineKind, staticModel, WEIGHTS, psName, fullName } from './otf/build.js';
import { wrap } from './otf/sfnt.js';
import { subset } from './otf/hb.js';
import { CHARSETS, SETS_FOR_SUBSET, parseCodes } from './charsets.js';
import { bounds, transform, toPathData, removeOverlaps } from './outline.js';
import * as ops from './ops.js';
import { fitCanvas, cssVar } from './grid.js';
import { pangram } from './samples.js';
import { PAGES, sheetPDF, readSheet, cellContours } from './sheet.js';
import { TEMPLATES, defaultsOf, sampleGlyph, templateFont } from './templates.js';

let app = null;
export const initTools = a => { app = a; };

const FONT_EXT = /\.(ttf|otf|woff2?|ttc|otc)$/i;
export const FONT_ACCEPT = '.ttf,.otf,.woff,.woff2,.ttc,.otc,font/ttf,font/otf,font/woff,font/woff2';
export const MIME = { ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2', zip: 'application/zip' };
export const isFontFile = f => FONT_EXT.test(f.name) || /^(font\/|application\/(x-)?font)/.test(f.type);
export const stem = name => String(name || 'font').replace(FONT_EXT, '') || 'font';
export const fileBase = doc => psName(doc.info) || 'Font';
const failed = err => { console.error(err); toast(t('That did not work: {msg}', { msg: err.message || String(err) }), { kind: 'error', timeout: 8000 }); };
async function busy(label, fn) {
  const p = progress(label);
  await nextFrame();
  try { return await fn(p); } catch (err) { failed(err); return undefined; } finally { p.done(); }
}
const textIn = (value = '', props = {}) => el('input.input', { type: 'text', value, spellcheck: 'false', ...props });
const numIn = (value, props = {}) => el('input.input', { type: 'number', value, ...props });
const two = (...kids) => el('div.two', ...kids);

// ─── New font ───────────────────────────────────────────────────────────────

/** Ask for name, style and characters. Returns a new FontDoc or null. */
export async function newFont({ brush = false } = {}) {
  const name = textIn('', { name: 'family', placeholder: t('My font'), maxlength: 60 });
  const weight = selectEl(Object.entries(WEIGHTS).map(([v, l]) => [v, l]), 400);
  const italic = checkboxEl('Italic', false), mono = checkboxEl('Monospaced: every character has the same width', false);
  const sets = Object.fromEntries(CHARSETS.map(([id, label, codes, desc]) => {
    const input = el('input', { type: 'checkbox', name: `set-${id}`, checked: ['basic', 'typo', 'west'].includes(id) });
    input.addEventListener('change', count);
    return [id, { input, node: el('label.set', input, el('span', el('strong', t(label)), el('small', `${desc.includes(',') && !/[A-Z]–|[^\x00-\x7f]/.test(desc) ? t(desc) : t(desc)}`)), el('span.set-n', String(new Set(codes).size))) }];
  }));
  const total = el('strong');
  const extra = textIn('', { name: 'extra', placeholder: 'ß € ♥' });
  extra.addEventListener('input', count);
  function chosen() { return Object.keys(sets).filter(id => sets[id].input.checked); }
  function count() { const s = new Set(CHARSETS.filter(c => sets[c[0]].input.checked).flatMap(c => c[2])); for (const ch of extra.value) if (ch !== ' ') s.add(ch.codePointAt(0)); total.textContent = t('{n} characters', { n: s.size }); }
  count();
  let start = brush ? 'brush' : 'pen';
  const body = el('div.dlg-stack', field('Font name', name), two(field('Style', weight), el('div.dlg-checks', italic, mono)),
    el('div', el('div.field-label', t('Characters')), el('div.sets', ...Object.values(sets).map(s => s.node))),
    field('More characters', extra), el('div.row.spread', total),
    el('div', el('div.field-label', t('How do you want to draw?')), segmented([['pen', 'Precise curves with the pen tool'], ['brush', 'By hand with the brush']], start, v => { start = v; })),
    el('p.dlg-hint', t('Nothing is fixed yet: name, characters and measurements can be changed at any time.')));
  const ok = await dialog({ title: 'Create your own font', body, width: 560, className: 'dlg-new', buttons: [{ label: 'Cancel', value: null }, { label: 'Create font', value: true, primary: true }] });
  if (!ok) return null;
  const w = +weight.value, it = italic.input.checked, family = name.value.trim() || t('My font');
  const style = [w === 400 && it ? '' : WEIGHTS[w], it ? 'Italic' : ''].filter(Boolean).join(' ');
  const model = ops.newFontModel({ family, style, sets: chosen(), extra: extra.value, metrics: { weight: w, bold: w >= 700, italic: it, italicAngle: it ? -10 : 0, mono: mono.input.checked } });
  if (mono.input.checked) model.glyphs = model.glyphs.map(g => (g.unicodes.some(u => u >= 0x300 && u < 0x370) ? g : { ...g, width: 600 }));
  const doc = new FontDoc(`${fullName(model.info)}.ttf`, model);
  doc.saved = {};                                        // unsaved until it is stored somewhere
  setOption('template', { on: options.template.on });
  return { doc, tool: start };
}

// ─── Handwriting sheet ──────────────────────────────────────────────────────

/** Print a sheet, write on it, read the photos back in. Resolves to a new FontDoc, 'draw' (write on the screen instead) or null. */
export async function handwriting() {
  const picked = new Set(prefs('sheetPages') || ['1', '2']);
  const boxes = Object.entries(PAGES).map(([n, [, label, chars]]) => {
    const input = el('input', { type: 'checkbox', checked: picked.has(n) });
    input.addEventListener('change', () => { if (input.checked) picked.add(n); else picked.delete(n); prefs('sheetPages', [...picked]); });
    return el('label.set', input, el('span', el('strong', t(label)), el('small', `${[...chars].slice(0, 9).join(' ')} …`)), el('span.set-n', String([...chars].length)));
  });
  const save = async () => {
    if (!picked.size) { toast(t('Choose at least one page.'), { kind: 'warn' }); return; }
    const bytes = await busy('Building the PDF…', () => sheetPDF([...picked].map(Number).sort(), { title: t('Handwriting sheet'), steps: t('Write each character on the thick line with a dark pen. Then photograph the page from above or scan it, with all four corner marks visible.') }));
    if (bytes) await app.saveFile(bytes, `${t('Handwriting sheet')}.pdf`, 'application/pdf');
  };
  let files = null;
  const close = () => document.querySelector('.dlg-sheet .dlg-x')?.click();
  const step = (n, title, ...kids) => el('div.step', el('span.step-n', n), el('div.dlg-stack.tight', el('strong', t(title)), ...kids));
  const body = el('div.dlg-stack',
    step('1', 'Print the sheet', el('div.sets', ...boxes), el('button.btn', { type: 'button', onclick: save }, el('span', { html: icon('fileText', 16) }), t('Save the sheet as PDF'))),
    step('2', 'Write one character in each box', el('p.dlg-hint', t('Use a dark pen and keep to the thick line. Boxes that you leave empty stay empty in the font. Accented letters such as é or ü are put together for you.'))),
    step('3', 'Photograph or scan the pages', el('p.dlg-hint', t('Lay the page flat in good light, and keep all four corner marks in the picture.')),
      el('button.btn.primary', { type: 'button', onclick: async () => { files = await pickFiles({ accept: 'image/*', multiple: true }); if (files.length) close(); } }, el('span', { html: icon('image', 16) }), t('Choose photos or scans…'))));
  const res = await dialog({ title: 'Turn handwriting into a font', body, width: 560, className: 'dlg-sheet', buttons: [{ label: 'Write on the screen instead', value: 'draw' }, { spacer: true }, { label: 'Close', value: null }] });
  return res === 'draw' ? 'draw' : files;
}

/** Read filled-in sheets: shows what was found, then fills `doc` or a new font. Null when no picture is a sheet. */
export async function fromSheets(files, doc = null) {
  const cells = new Map(), bad = [];
  await busy('Reading your handwriting…', async p => {
    for (let i = 0; i < files.length; i++) {
      p.set(i / files.length);
      await nextFrame();
      const s = await readSheet(files[i]).catch(() => null);
      if (!s) bad.push(files[i].name); else for (const c of s.cells) cells.set(c.ch, c);
    }
  });
  if (!cells.size) return null;
  if (bad.length) toast(t('No sheet found in: {names}. All four corner marks must be visible.', { names: bad.slice(0, 4).join(', ') }), { kind: 'warn', timeout: 9000 });
  const metrics = doc ? doc.metrics : ops.defaultMetrics(), outerCW = doc ? doc.outerCW : true;
  let level = 0.36, glyphs = new Map(), timer;
  const name = textIn('', { name: 'family', placeholder: t('My handwriting'), maxlength: 60 }), cv = el('canvas'), view = el('div.im-view.sheet-view', cv), info = el('p.dlg-hint');
  const compute = () => {
    glyphs = new Map();
    for (const c of cells.values()) { const cs = cellContours(c, metrics, { level, outerCW }); if (cs.length) glyphs.set(c.ch, cs); }
    info.textContent = t('Characters found: {n}. Empty boxes: {m}.', { n: glyphs.size, m: cells.size - glyphs.size });
    draw();
  };
  const draw = () => {
    const w = view.clientWidth, h = view.clientHeight; if (!w) return;
    const ctx = fitCanvas(cv, w, h), n = Math.max(1, glyphs.size), cols = Math.ceil(Math.sqrt(n * w / h * 1.25)), rows = Math.ceil(n / cols), cw = w / cols, ch = h / rows, s = Math.min(cw / (metrics.upm * 0.95), ch / (metrics.upm * 1.2));
    ctx.fillStyle = cssVar('--text');
    [...glyphs.values()].forEach((cs, i) => { const b = bounds(cs); ctx.fill(new Path2D(toPathData(cs, { scale: s, dx: (i % cols + 0.5) * cw - (b.x1 - b.x0) * s / 2, dy: Math.floor(i / cols) * ch + ch * 0.74, p: 1 }))); });
  };
  const body = el('div.dlg-stack', view, info, field('Thickness', slider(0.2, 0.6, 0.02, 0.8 - level, v => { level = 0.8 - v; clearTimeout(timer); timer = setTimeout(compute, 100); }, () => '')), doc ? null : field('Font name', name));
  const ok = await dialog({ title: 'Your handwriting', body, width: 620, onOpen: () => requestAnimationFrame(compute), validate: () => glyphs.size > 0, buttons: [{ label: 'Cancel', value: null }, { label: doc ? 'Put into this font' : 'Create font', value: true, primary: true }] });
  if (!ok) return 'cancelled';
  let d = doc;
  if (!d) {
    const pages = Object.values(PAGES).filter(p => [...p[2]].some(c => glyphs.has(c))).map(p => p[0]);
    const model = ops.newFontModel({ family: name.value.trim() || t('My handwriting'), sets: ['basic', 'typo', 'west', 'central', ...pages.filter(p => p === 'greek' || p === 'cyrillic')], extra: [...glyphs.keys()].join('') });
    d = new FontDoc(`${fullName(model.info)}.ttf`, model);
  }
  const fill = x => {
    ops.addCharacters(x, [...glyphs.keys()].map(c => c.codePointAt(0)));
    const ids = [];
    for (const [ch, cs] of glyphs) { const g = x.byUnicode(ch.codePointAt(0)); x.setGlyph(g.id, { contours: cs, comps: [], width: Math.round(bounds(cs).x1), src: null }); ids.push(g.id); }
    ops.buildCompounds(x);
    ops.autoSpace(x, ids, options.sideBearing * x.metrics.upm / 1000 * 0.8, true);
    return ids;
  };
  if (doc) { let ids; doc.change('Handwriting sheet', x => { ids = fill(x); }); app.showGlyphs(ids); return doc; }
  fill(d);
  // Characters nobody wrote and that cannot be put together would only be blanks in the font
  d.glyphs = d.glyphs.filter(g => !g.unicodes.length || !d.isEmpty(g) || g.unicodes.some(u => /[\p{Z}\p{Cf}]/u.test(String.fromCodePoint(u))));
  d.index = null; d.undoStack = []; d.saved = {};
  return d;
}

// ─── Starter templates ──────────────────────────────────────────────────────

/** Gallery with live samples and sliders. Returns a new FontDoc or null. */
export async function fromTemplate(id = 'round') {
  let tpl = TEMPLATES.find(x => x.id === id) || TEMPLATES[0], o = defaultsOf(tpl), seq = 0, timer;
  const name = textIn('', { name: 'family', placeholder: t('My font'), maxlength: 60 }), text = textIn('', { name: 'sample', placeholder: 'Hamburg 123' });
  const big = el('canvas'), view = el('div.tpl-view', big), sliders = el('div.tpl-sliders');
  const line = async (cv, tp, op, str, keep = () => true) => {
    const items = []; let x = 0;
    for (const ch of str) { const g = await sampleGlyph(tp, ch, op); if (!keep()) return; if (g) { items.push([g, x + (g.left || 0)]); x += g.width + (g.left || 0); } }
    const w = cv.parentElement.clientWidth, h = cv.parentElement.clientHeight; if (!w) return;
    const ctx = fitCanvas(cv, w, h), s = Math.min((h - 14) / 1000, (w - 24) / Math.max(1, x));
    ctx.fillStyle = cssVar('--text');
    for (const [g, gx] of items) ctx.fill(new Path2D(toPathData(g.contours, { scale: s, dx: (w - x * s) / 2 + gx * s, dy: h / 2 + 255 * s, p: 2 })));
  };
  const paint = () => { clearTimeout(timer); const n = ++seq; timer = setTimeout(() => line(big, tpl, o, text.value || name.value || 'Hamburg 123', () => n === seq), 30); };
  const controls = () => {
    const sl = (k, label, a, b, unit = '') => field(label, slider(a, b, 1, o[k], v => { o[k] = v; paint(); }, v => `${v}${unit}`));
    sliders.replaceChildren(...[tpl.range ? sl('weight', tpl.pixel ? 'Dot size' : 'Weight', ...tpl.range) : null, sl('width', 'Width', 70, 140, ' %'), sl('slant', 'Slant', 0, 20, '°'), tpl.pixel ? null : sl('curve', 'Squareness', 50, 80)].filter(Boolean));
  };
  const cards = TEMPLATES.map(x => {
    const cv = el('canvas'), input = el('input', { type: 'radio', name: 'tpl', value: x.id, checked: x === tpl });
    input.addEventListener('change', () => { tpl = x; o = defaultsOf(x); controls(); paint(); });
    return { x, cv, node: el('label.tpl', { dataset: { tpl: x.id } }, input, el('div.tpl-pic', cv), el('strong', t(x.name)), el('small', t(x.desc))) };
  });
  for (const c of [name, text]) c.addEventListener('input', paint);
  controls();
  const body = el('div.dlg-stack', el('div.tpl-grid', ...cards.map(c => c.node)), view, sliders, two(field('Font name', name), field('Sample text', text)),
    el('p.dlg-hint', t('You get a complete font with capitals, small letters, digits, punctuation and accented letters. Every glyph can be redrawn, and you may use the result freely, also commercially.')));
  const ok = await dialog({ title: 'Start from a template', body, width: 680, className: 'dlg-tpl', onOpen: () => requestAnimationFrame(() => { paint(); for (const c of cards) line(c.cv, c.x, defaultsOf(c.x), 'Rag'); }), buttons: [{ label: 'Cancel', value: null }, { label: 'Create font', value: true, primary: true }] });
  seq++;
  if (!ok) return null;
  return busy('Drawing the font…', p => templateFont(tpl, name.value.trim() || `${t('My font')} ${t(tpl.name)}`, o, f => p.set(f)));
}

// ─── Font info ──────────────────────────────────────────────────────────────

export async function fontInfo() {
  const doc = state.active;
  if (!doc) return;
  const { info, metrics: m } = doc, f = {};
  const text = (k, label, props) => field(label, f[k] = textIn(info[k] || '', { name: k, ...props }));
  const area = (k, label) => field(label, f[k] = el('textarea.input', { rows: 2, name: k }, info[k] || ''));
  const n = {}, numF = (k, label, props) => field(label, n[k] = numIn(Math.round(m[k] * 100) / 100, { name: k, ...props }));
  const weight = selectEl(Object.entries({ ...(WEIGHTS[m.weight] ? {} : { [m.weight]: String(m.weight) }), ...WEIGHTS }).sort((a, b) => a[0] - b[0]).map(([v, l]) => [v, WEIGHTS[v] ? `${l} (${v})` : l]), m.weight);
  const width = selectEl(['Ultra-condensed', 'Extra-condensed', 'Condensed', 'Semi-condensed', 'Normal', 'Semi-expanded', 'Expanded', 'Extra-expanded', 'Ultra-expanded'].map((l, i) => [i + 1, l]), m.widthClass);
  const italic = checkboxEl('Italic', m.italic), mono = checkboxEl('Monospaced', m.mono);
  const embedding = selectEl([[0, 'Installing and embedding allowed'], [8, 'Editable embedding'], [4, 'Print and preview embedding only'], [2, 'Embedding not allowed']], m.embedding & 0xe);
  const body = el('div.dlg-stack',
    two(text('family', 'Family name'), text('style', 'Style name', { list: 'styleNames' })), el('datalist', { id: 'styleNames' }, ...['Regular', 'Italic', 'Bold', 'Bold Italic', 'Light', 'Medium', 'SemiBold', 'Black'].map(v => el('option', { value: v }))),
    el('p.dlg-hint', t('Programs group fonts by family name. Use the same family name for Regular, Bold and Italic.')),
    two(field('Weight', weight), field('Width', width)), el('div.row', italic, mono),
    el('details.adv', { open: true }, el('summary', t('Author and licence')), el('div.dlg-stack',
      two(text('version', 'Version'), text('designer', 'Designer')), two(text('manufacturer', 'Publisher'), text('designerURL', 'Website', { type: 'url' })),
      area('copyright', 'Copyright'), area('license', 'Licence'), text('licenseURL', 'Licence web address', { type: 'url' }), area('description', 'Description'), field('Embedding in documents', embedding))),
    el('details.adv', el('summary', t('Vertical metrics and lines')), el('div.dlg-stack',
      two(numF('ascender', 'Ascender'), numF('descender', 'Descender')), two(numF('capHeight', 'Cap height'), numF('xHeight', 'x-height')), two(numF('lineGap', 'Line gap'), numF('italicAngle', 'Italic angle', { step: 0.5 })),
      two(numF('underlinePos', 'Underline position'), numF('underlineThick', 'Underline thickness')))));
  const ok = await dialog({ title: 'Font info', body, width: 600, className: 'dlg-info', buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }],
    validate: () => { if (f.family.value.trim()) return true; toast(t('Enter a family name.'), { kind: 'warn' }); f.family.focus(); return false; } });
  if (!ok) return;
  const ni = { ...info }, nm = { ...m };
  for (const [k, c] of Object.entries(f)) ni[k] = c.value.trim();
  ni.style ||= 'Regular'; ni.version = (ni.version.match(/\d+(\.\d+)?/) || ['1.000'])[0];
  for (const [k, c] of Object.entries(n)) { const v = parseFloat(c.value); if (Number.isFinite(v)) nm[k] = k === 'italicAngle' ? v : Math.round(v); }
  nm.weight = +weight.value; nm.widthClass = +width.value; nm.italic = italic.input.checked; nm.mono = mono.input.checked;
  if (nm.weight !== m.weight || /bold/i.test(ni.style) !== /bold/i.test(info.style)) nm.bold = nm.weight === 700 || /\bbold\b/i.test(ni.style);
  if (+embedding.value !== (m.embedding & 0xe)) nm.embedding = +embedding.value;
  const diff = (a, b) => Object.keys(b).some(k => a[k] !== b[k]);
  doc.change('Font info', d => { if (diff(info, ni)) d.info = ni; if (diff(m, nm)) d.metrics = nm; });
}

// ─── Building files ─────────────────────────────────────────────────────────

const FORMATS = [
  ['ttf', 'TrueType (TTF)', 'Installs on every computer and works in every program.'],
  ['otf', 'OpenType (OTF)', 'PostScript curves, common for print and design programs.'],
  ['woff2', 'WOFF2', 'The smallest file for websites. All current browsers read it.'],
  ['woff', 'WOFF', 'For websites that must support very old browsers.'],
];
const codesOf = ({ set, text, ids }, doc) => set === 'all' ? null : set === 'text' ? new Set([0x20, ...parseText(text)]) : set === 'ids' ? new Set(ids.flatMap(id => doc.byId(id)?.unicodes || [])) : new Set(SETS_FOR_SUBSET[set]);
const parseText = s => (/(^|\s)U\+[0-9a-f]/i.test(s) ? parseCodes(s) : [...s].map(c => c.codePointAt(0)).filter(u => u >= 32));

/** Final font bytes. sel: { set: all|basic|latin|latinExt|text|ids, text, ids } */
export async function buildFont(doc, format, { sel = { set: 'all' }, overlaps = false, noHinting = false, cache = null } = {}) {
  const kind = format === 'ttf' ? 'glyf' : format === 'otf' ? 'cff' : outlineKind(doc.source);
  const codes = codesOf(sel, doc), key = kind + (format === 'ttf' ? 'p' : '');
  const make = async () => {
    let sfnt = await buildSfnt(doc, { kind, overlaps, project: format === 'ttf' && !doc.source && !codes && !noHinting });
    if (codes || (noHinting && doc.source)) sfnt = await subset(sfnt, { ...(codes ? { unicodes: codes } : {}), noHinting, web: !!codes && format.startsWith('woff') });
    return sfnt;
  };
  const k = key + (codes && format.startsWith('woff') ? 'w' : '');
  const sfnt = cache ? await (cache[k] ||= make()) : await make();
  return wrap(sfnt, format);
}

/** Radio-like chooser for the characters to keep. */
function characterChoice(doc, ids, onChange) {
  const sel = { set: ids?.length ? 'ids' : 'all', text: '', ids };
  const text = el('textarea.input', { rows: 2, name: 'keep', placeholder: t('Type or paste every character you need'), hidden: true });
  const have = s => { const c = codesOf({ ...sel, set: s }, doc); return c ? doc.glyphs.filter(g => g.unicodes.some(u => c.has(u))).length : doc.glyphs.filter(g => g.unicodes.length).length; };
  const pick = selectEl([], '', v => { sel.set = v; text.hidden = v !== 'text'; onChange(); });
  const label = (s, l) => `${t(l)} (${have(s)})`;
  for (const [v, l] of [...(ids?.length ? [['ids', label('ids', 'Selected characters')]] : []), ['all', label('all', 'All characters')], ['basic', label('basic', 'Basic letters')], ['latin', label('latin', 'Western European')], ['latinExt', label('latinExt', 'All European languages')], ['text', t('Only the characters of a text')]]) pick.append(el('option', { value: v }, l));
  let timer; text.addEventListener('input', () => { sel.text = text.value; clearTimeout(timer); timer = setTimeout(onChange, 350); });
  return { sel, node: el('div.dlg-stack.tight', field('Characters', pick), text) };
}
const restricted = doc => (doc.metrics.embedding & 2 ? el('p.dlg-warn', el('span', { html: icon('warn', 15) }), t('The maker of this font does not allow embedding. Ask for permission before you use it on a website or in documents.')) : null);
const openIssues = doc => ops.checkFont(doc).filter(i => i.level === 'error');

export async function exportFont({ format, only = null } = {}) {
  const doc = state.active;
  if (!doc) return;
  let choice = format || (only ? 'woff2' : doc.format === 'ttf' ? 'woff2' : 'ttf'), seq = 0, cache = {};
  const sizes = {}, big = doc.glyphs.length > 9000;
  const cards = FORMATS.map(([v, title, desc]) => {
    const input = el('input', { type: 'radio', name: 'fmt', value: v, checked: v === choice });
    input.addEventListener('change', () => { choice = v; if (big) measure(); notes(); });
    sizes[v] = el('span.fmt-size', '…');
    return el('label.choice', { dataset: { fmt: v } }, input, el('div', el('strong', t(title)), el('span', t(desc))), sizes[v]);
  });
  const opts = () => ({ sel: chars.sel, overlaps: merge.input.checked, noHinting: hint.input.checked, cache });
  const reset = () => { cache = {}; measure(); };
  const chars = characterChoice(doc, only, reset);
  const merge = checkboxEl('Merge overlapping shapes', !doc.source, reset), hint = checkboxEl('Remove hinting (smaller file, slightly softer on old Windows screens)', false, reset);
  const note = el('p.dlg-hint');
  const notes = () => {
    const v = doc.source?.variable, k = choice === 'ttf' ? 'glyf' : choice === 'otf' ? 'cff' : outlineKind(doc.source), conv = doc.source && outlineKind(doc.source) !== k, ch = doc.changes();
    note.textContent = v && (conv || ch.outlines || ch.widths || ch.added || ch.kern) ? t('This variable font is exported as a static font at its default position.') : v ? t('The variable axes stay in the file.') : conv ? t('The curves are converted. The difference is far below what you can see.') : !doc.source && choice === 'ttf' && chars.sel.set === 'all' ? t('The TTF also keeps your editable drawing, so you can continue later.') : '';
  };
  async function measure() {
    const id = ++seq; notes();
    for (const [v] of FORMATS) sizes[v].textContent = big && v !== choice ? '' : '…';
    for (const [v] of FORMATS) {
      if (big && v !== choice) continue;
      try { const b = await buildFont(doc, v, opts()); if (id !== seq) return; sizes[v].textContent = formatBytes(b.length); }
      catch (err) { console.warn(err); if (id !== seq) return; sizes[v].textContent = '–'; }
    }
  }
  const errs = openIssues(doc);
  const body = el('div.dlg-stack', el('div.choice-list', ...cards), chars.node, el('details.adv', el('summary', t('More options')), el('div.dlg-stack.tight', merge, doc.source ? hint : null)), note,
    ...errs.map(i => el('p.dlg-warn', el('span', { html: icon('warn', 15) }), t(i.text, i.params))), restricted(doc));
  measure();
  const ok = await dialog({ title: 'Export font', body, width: 540, className: 'dlg-export', buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] });
  seq++;
  if (!ok) return;
  const bytes = await busy('Building the font…', () => buildFont(doc, choice, opts()));
  if (bytes) await app.saveFile(bytes, `${fileBase(doc)}.${choice}`, MIME[choice]);
}
export async function quickExport(format) {
  const doc = state.active;
  const bytes = await busy('Building the font…', () => buildFont(doc, format, { overlaps: !doc.source }));
  if (bytes) await app.saveFile(bytes, `${fileBase(doc)}.${format}`, MIME[format]);
}

// ─── Web-font kit ───────────────────────────────────────────────────────────

const cssStr = s => `"${String(s).replace(/[\\"\n\r<>]/g, ' ').trim()}"`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function faceCSS(doc, files) {
  const w = doc.source?.variable?.axes.find(a => a.tag === 'wght'), kept = w && !needsStatic(doc);
  const src = files.map(([name, f]) => `url("fonts/${name}") format("${f}")`).join(',\n       ');
  return `@font-face {\n  font-family: ${cssStr(doc.info.family)};\n  src: ${src};\n  font-weight: ${kept ? `${Math.max(1, w.min)} ${Math.min(1000, w.max)}` : doc.metrics.weight};\n  font-style: ${doc.metrics.italic ? 'italic' : 'normal'};\n  font-display: swap;\n}\n`;
}
const needsStatic = doc => { const c = doc.changes(); return c.outlines || c.widths || c.added || c.kern || c.cmap || c.deleted.length > 0; };

export async function buildKit(docs, { woff = true, sel = { set: 'all' }, noHinting = false } = {}, onStep = () => {}) {
  const Z = await fflate(), files = {}, css = [], demo = [], used = new Set();
  for (let i = 0; i < docs.length; i++) {
    const doc = docs[i], cache = {}; onStep(i / docs.length);
    let base = fileBase(doc); for (let k = 2; used.has(base); k++) base = `${fileBase(doc)}-${k}`; used.add(base);
    const list = [];
    for (const f of woff ? ['woff2', 'woff'] : ['woff2']) { files[`fonts/${base}.${f}`] = [await buildFont(doc, f, { sel, noHinting, overlaps: !doc.source, cache }), { level: 0 }]; list.push([`${base}.${f}`, f]); }
    css.push(faceCSS(doc, list));
    const st = `font-family:${cssStr(doc.info.family).replace(/"/g, "'")},sans-serif;font-weight:${doc.metrics.weight};font-style:${doc.metrics.italic ? 'italic' : 'normal'}`;
    demo.push(`<section><h2>${esc(fullName(doc.info))}</h2><p style="${esc(st)};font-size:56px">${esc(pangram)}</p><p style="${esc(st)};font-size:28px">${esc(pangram)}</p><p style="${esc(st)};font-size:16px">${esc(pangram)}</p>\n<pre>${esc(`font-family: ${cssStr(doc.info.family)}, sans-serif;\nfont-weight: ${doc.metrics.weight};${doc.metrics.italic ? '\nfont-style: italic;' : ''}`)}</pre></section>`);
    if (doc.info.license || doc.info.copyright) files[`${base}-licence.txt`] = Z.strToU8([fullName(doc.info), doc.info.copyright, doc.info.license, doc.info.licenseURL].filter(Boolean).join('\n\n'));
  }
  files['stylesheet.css'] = Z.strToU8(css.join('\n'));
  files['demo.html'] = Z.strToU8(`<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(docs.map(d => d.info.family).filter((x, i, a) => a.indexOf(x) === i).join(', '))}</title>\n<link rel="stylesheet" href="stylesheet.css">\n<style>body{margin:40px auto;max-width:960px;padding:0 20px;font:16px/1.5 system-ui,sans-serif;color:#1c1c21}section{border-top:1px solid #ddd;padding:20px 0}h2{font-size:14px;color:#666}p{margin:.3em 0;line-height:1.25;overflow-wrap:break-word}pre{background:#f4f4f6;padding:12px;border-radius:8px}</style>\n</head>\n<body>\n${demo.join('\n')}\n</body>\n</html>\n`);
  return Z.zipSync(files);
}
export async function webKit() {
  const doc = state.active;
  if (!doc) return;
  const all = checkboxEl(t('Include all {n} open fonts', { n: state.docs.length }), state.docs.length > 1), woff = checkboxEl('Add WOFF for very old browsers', false), hint = checkboxEl('Remove hinting (smaller file, slightly softer on old Windows screens)', false);
  const size = el('strong', '…'), list = () => (all.input.checked ? state.docs : [doc]);
  let seq = 0;
  const opts = () => ({ woff: woff.input.checked, sel: chars.sel, noHinting: hint.input.checked });
  const measure = async () => { const id = ++seq; size.textContent = '…'; try { const z = await buildKit(list(), opts()); if (id === seq) size.textContent = formatBytes(z.length); } catch (err) { console.warn(err); if (id === seq) size.textContent = '–'; } };
  const chars = characterChoice(doc, null, measure);
  chars.node.querySelector('select').value = 'latin'; chars.sel.set = 'latin';
  for (const c of [all, woff, hint]) c.input.addEventListener('change', measure);
  const body = el('div.dlg-stack', el('p.dlg-text', t('A ZIP with the compressed fonts, a ready stylesheet and a demo page. Upload it to your own server; no font service is involved.')), chars.node, state.docs.length > 1 ? all : null, woff, hint,
    el('div.row.spread', el('span', t('Size of the ZIP')), size), el('pre.code', faceCSS(doc, [[`${fileBase(doc)}.woff2`, 'woff2']])), restricted(doc));
  if (doc.glyphs.length < 9000) measure(); else size.textContent = '';
  const ok = await dialog({ title: 'Web-font kit', body, width: 540, buttons: [{ label: 'Cancel', value: null }, { label: 'Create ZIP', value: true, primary: true }] });
  seq++;
  if (!ok) return;
  const z = await busy('Building the font…', p => buildKit(list(), opts(), f => p.set(f)));
  if (z) await app.saveFile(z, `${fileBase(doc)}-webfont.zip`, MIME.zip);
}

// ─── Batch conversion ───────────────────────────────────────────────────────

export async function convertFiles(files, format, onStep = () => {}) {
  const out = [], errors = [];
  for (let i = 0; i < files.length; i++) {
    onStep(i / files.length);
    try {
      const doc = new FontDoc(files[i].name, await parseFont(new Uint8Array(await files[i].arrayBuffer())));
      let name = `${stem(files[i].name)}.${format}`; for (let k = 2; out.some(o => o.name === name); k++) name = `${stem(files[i].name)}-${k}.${format}`;
      out.push({ name, bytes: await buildFont(doc, format), before: files[i].size });
    } catch (err) { console.warn(files[i].name, err); errors.push(files[i].name); }
  }
  return { out, errors };
}
export async function batchConvert(start = []) {
  const files = [...start], list = el('div.file-list');
  let format = 'woff2';
  const add = fs => { for (const f of fs) if (isFontFile(f) && !files.some(x => x.name === f.name && x.size === f.size)) files.push(f); draw(); };
  const draw = () => list.replaceChildren(...(files.length ? files.map(f => el('div.file-row', el('span.file-name', f.name), el('span.muted', formatBytes(f.size)), el('button.icon-btn.xs', { type: 'button', 'aria-label': t('Remove'), html: icon('close', 12), onclick: () => { files.splice(files.indexOf(f), 1); draw(); } })))
    : [el('p.muted', t('No fonts chosen yet. Drop files here or choose them.'))]));
  list.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); list.classList.add('over'); });
  list.addEventListener('dragleave', () => list.classList.remove('over'));
  list.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); list.classList.remove('over'); document.body.classList.remove('dragging-files'); add(e.dataTransfer.files); });
  draw();
  const body = el('div.dlg-stack', list, el('button.btn.sm', { type: 'button', onclick: async () => add(await pickFiles({ accept: FONT_ACCEPT, multiple: true })) }, el('span', { html: icon('plus', 14) }), t('Choose fonts…')),
    el('div', el('div.field-label', t('Convert to')), segmented(FORMATS.map(f => [f[0], f[0].toUpperCase()]), format, v => { format = v; })), el('p.dlg-hint', t('Names, kerning and OpenType features are kept. Check that the licence allows conversion.')));
  const ok = await dialog({ title: 'Convert fonts', body, width: 520, buttons: [{ label: 'Cancel', value: null }, { label: 'Convert', value: true, primary: true }], validate: () => { if (files.length) return true; toast(t('Choose at least one font.'), { kind: 'warn' }); return false; } });
  if (!ok) return;
  const res = await busy('Converting…', async p => {
    const { out, errors } = await convertFiles(files, format, f => p.set(f)), Z = await fflate();
    return { out, errors, zip: out.length > 1 ? Z.zipSync(Object.fromEntries(out.map(o => [o.name, [o.bytes, { level: format === 'ttf' || format === 'otf' ? 6 : 0 }]]))) : null };
  });
  if (!res) return;
  if (res.errors.length) toast(t('Could not convert: {names}', { names: res.errors.join(', ') }), { kind: 'warn', timeout: 8000 });
  if (res.zip) await app.saveFile(res.zip, `fonts-${format}.zip`, MIME.zip);
  else if (res.out.length) await app.saveFile(res.out[0].bytes, res.out[0].name, MIME[format]);
}

// ─── Characters ─────────────────────────────────────────────────────────────

export async function addChars() {
  const doc = state.active;
  if (!doc) return;
  const missing = codes => [...new Set(codes)].filter(u => !doc.byUnicode(u));
  const text = textIn('', { name: 'chars', placeholder: 'ß ♥ U+20BF' });
  const sets = CHARSETS.map(([id, label, codes, desc]) => { const m = missing(codes), input = el('input', { type: 'checkbox', disabled: !m.length, name: `set-${id}` }); input.addEventListener('change', count); return { codes: m, input, node: el(`label.set${m.length ? '' : '.done'}`, input, el('span', el('strong', t(label)), el('small', t(desc))), el('span.set-n', m.length ? `+${m.length}` : '✓')) }; });
  const lig = checkboxEl('Ligatures ff fi fl ffi ffl', false, count), total = el('strong');
  const codes = () => missing([...parseCodes(text.value), ...sets.flatMap(s => (s.input.checked ? s.codes : [])), ...(lig.input.checked ? [0xfb00, 0xfb01, 0xfb02, 0xfb03, 0xfb04] : [])]);
  function count() { total.textContent = t('{n} new characters', { n: codes().length }); }
  text.addEventListener('input', count); count();
  const ok = await dialog({ title: 'Add characters', width: 500, body: el('div.dlg-stack', field('Characters or code points', text), el('div.sets', ...sets.map(s => s.node)), doc.source ? null : lig, total), buttons: [{ label: 'Cancel', value: null }, { label: 'Add', value: true, primary: true }] });
  const list = ok ? codes().filter(u => u >= 32) : [];
  if (!list.length) return;
  const made = doc.change('Add characters', d => ops.addCharacters(d, list));
  app.showGlyphs(made.map(g => g.id));
  toast(t('{n} characters added. They are empty until you draw them.', { n: made.length }), { kind: 'success' });
}

export function buildAccents(ids = null) {
  const doc = state.active;
  if (!doc) return;
  let res;
  doc.change('Build accented letters', d => { res = ops.buildCompounds(d, { overwrite: !!ids, ids: ids && new Set(ids) }); });
  if (res.made.length) { app.showGlyphs(res.made); toast(t('{n} characters built from your letters and accents.', { n: res.made.length }), { kind: 'success' }); }
  else if (res.missing.length) toast(t('Draw the base letters and the accent marks first, for example a, ¨ and ´.'), { kind: 'info', timeout: 6000 });
  else toast(t('There is nothing to build: the accented letters are already there.'), { timeout: 4000 });
}

// ─── Spacing, slant and scale ───────────────────────────────────────────────

export async function spacing(ids = null) {
  const doc = state.active;
  if (!doc) return;
  let mode = 'optical', target = options.sideBearing * doc.metrics.upm / 1000;
  const digits = checkboxEl('Give all digits the same width', false);
  const body = el('div.dlg-stack', segmented([['optical', 'Look at the shape'], ['fixed', 'Same space for all']], mode, v => { mode = v; hint(); }), field('Space beside a straight stem', slider(0, Math.round(doc.metrics.upm * 0.25), 1, Math.round(target), v => { target = v; })), digits, el('p.dlg-hint', { id: 'spHint' }));
  const hintEl = body.querySelector('#spHint'), hint = () => { hintEl.textContent = mode === 'optical' ? t('Round and open shapes such as O, L or T get less space than straight ones, so that the gaps look even.') : t('Every character gets exactly this space on both sides.'); };
  hint();
  const all = !ids, list = ids || doc.glyphs.filter(g => g.unicodes.length && (doc.glyphs.length < 5000 || g.contours) && !doc.isEmpty(g)).map(g => g.id);
  const ok = await dialog({ title: 'Side bearings', body, width: 440, buttons: [{ label: 'Cancel', value: null }, { label: t('Space {n} characters', { n: list.length }), value: true, primary: true }] });
  if (!ok) return;
  await busy('Spacing…', async () => {
    doc.change('Side bearings', d => {
      ops.autoSpace(d, list, target, mode === 'optical');
      if (digits.input.checked) {
        const nums = [...'0123456789'].map(c => d.byUnicode(c.charCodeAt(0))).filter(g => g && !d.isEmpty(g) && (all || list.includes(g.id)));
        const w = Math.max(...nums.map(g => g.width));
        for (const g of nums) d.shift(g.id, Math.round((w - g.width) / 2), w - g.width);
      }
    });
  });
}

/** Sliders for slant and scale. shape: only the current selection in the editor. */
export async function transformTool(ids, { shape = false } = {}) {
  const doc = state.active;
  if (!doc) return;
  const v = { slant: 0, sx: 100, sy: 100, rot: 0 }, cv = el('canvas'), view = el('div.tr-view', cv);
  const sample = (shape ? [state.glyph] : ids).slice(0, 6).map(id => doc.byId(id));
  const mat = () => { const k = Math.tan(v.slant * Math.PI / 180), a = v.rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), [x, y] = [v.sx / 100, v.sy / 100]; return [c * x, s * x, c * k * y - s * y, s * k * y + c * y, 0, 0]; };
  const draw = () => {
    if (!view.clientWidth) return;
    const w = view.clientWidth, h = view.clientHeight, ctx = fitCanvas(cv, w, h), m = doc.metrics, tw = sample.reduce((s, g) => s + g.width, 0) * v.sx / 100, s = Math.min((h - 16) / (m.ascender - m.descender), (w - 20) / Math.max(1, tw));
    let x = (w - tw * s) / 2; const M = mat();
    for (const g of sample) { ctx.save(); ctx.translate(x, 8 + m.ascender * s); ctx.scale(s, -s); ctx.transform(...M); ctx.fillStyle = cssVar('--text'); ctx.fill(doc.path(g).path); ctx.restore(); x += g.width * v.sx / 100 * s; }
  };
  const sl = (k, label, a, b, unit) => field(label, slider(a, b, 1, v[k], n => { v[k] = n; draw(); }, n => `${n}${unit}`));
  const angle = checkboxEl('Set the italic angle of the font too', true);
  const body = el('div.dlg-stack', view, sl('slant', 'Slant', -30, 30, '°'), sl('sx', 'Width', 40, 200, ' %'), sl('sy', 'Height', 40, 200, ' %'), shape ? sl('rot', 'Rotation', -180, 180, '°') : null, shape ? null : angle);
  const ok = await dialog({ title: 'Slant and scale', body, width: 460, onOpen: () => requestAnimationFrame(draw), buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] });
  if (!ok) return;
  if (shape) { app.viewer.editor.transformSel('Slant and scale', mat()); return; }
  await busy('Working…', async () => doc.change('Slant and scale', d => {
    ops.transformGlyphs(d, ids, { sx: v.sx / 100, sy: v.sy / 100, slant: v.slant });
    if (v.slant && angle.input.checked && ids.length > d.glyphs.filter(g => g.unicodes.length).length / 2) d.metrics = { ...d.metrics, italicAngle: Math.round((d.metrics.italicAngle - v.slant) * 10) / 10, italic: d.metrics.italicAngle - v.slant < -1 };
  }));
}

export async function mergeOverlaps(ids) {
  const doc = state.active, version = doc.glyphs, done = new Map();
  await busy('Merging shapes…', async p => {
    let i = 0;
    for (const id of ids) {
      const g = doc.byId(id); doc.outline(g);
      if (g.contours.length > 1 || (g.contours.length && doc.source === null)) done.set(id, await removeOverlaps(g.contours, doc.outerCW));
      if (++i % 20 === 0) { p.set(i / ids.length); await nextFrame(); }
    }
    if (doc.glyphs === version) doc.change('Merge overlaps', d => { for (const [id, contours] of done) d.setGlyph(id, { contours, src: null }); });
  });
}

// ─── Static font from a variable one ────────────────────────────────────────

export async function makeInstance() {
  const doc = state.active, v = doc?.source?.variable;
  if (!v) return null;
  const ch = doc.changes();
  if (ch.outlines || ch.added || ch.deleted.length || ch.widths) { toast(t('The outlines were changed, so the axes no longer fit. Undo the changes or open the file again.'), { kind: 'warn', timeout: 6000 }); return null; }
  const axes = { ...app.viewer.preview.axes };
  const named = v.instances.find(i => Object.entries(i.values).every(([k, x]) => Math.abs((axes[k] ?? x) - x) < 0.01));
  const w = axes.wght, near = w ? WEIGHTS[Math.max(1, Math.min(9, Math.round(w / 100))) * 100] : null;
  const name = textIn(named?.name || (near && Math.round(w) % 100 === 0 ? near : v.axes.filter(a => axes[a.tag] !== a.def).map(a => `${a.name || a.tag} ${Math.round(axes[a.tag] * 10) / 10}`).join(' ')) || doc.info.style, { name: 'style' });
  const ok = await dialog({ title: 'Create a static font', width: 420, body: el('div.dlg-stack', el('p.dlg-text', t('A new font with the shapes at the current position opens in its own tab.')), field('Style name', name)), buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }] });
  if (!ok) return null;
  return busy('Building the font…', async () => {
    const src = await staticModel(doc.source, axes), style = name.value.trim() || doc.info.style;
    const info = { ...doc.info, style }, metrics = { ...doc.metrics, ...(w ? { weight: Math.round(w), bold: Math.round(w) === 700 } : {}) };
    const d = new FontDoc(`${psName(info)}.ttf`, { info, metrics, glyphs: src.glyphs.slice(), kern: new Map(doc.kern), source: src, format: src.kind === 'glyf' ? 'ttf' : 'otf' });
    if (d.format === 'otf') d.name = `${psName(info)}.otf`;
    d.base = { info: doc.base.info, metrics: doc.base.metrics };
    d.saved = {};
    return d;
  });
}

// ─── Importing drawings ─────────────────────────────────────────────────────

const isPicture = f => /^image\//.test(f.type) || /\.(svg|png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name);
const isSVG = f => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name);
/** A.svg, U+0041.png, uni0041.svg or a glyph name such as ampersand.svg */
function glyphForFile(doc, f) {
  const s = f.name.normalize('NFC').replace(/\.[^.]+$/, '');
  if ([...s].length === 1) return doc.byUnicode(s.codePointAt(0));
  const m = /^(?:u\+|uni|u)([0-9a-f]{4,6})$/i.exec(s);
  return m ? doc.byUnicode(parseInt(m[1], 16)) : doc.byName(s);
}
/** Height an imported drawing gets: letters fill their usual zone. */
const zoneFor = (doc, g) => { const u = g.unicodes[0] ?? 65, ch = String.fromCodePoint(u), m = doc.metrics; return /[acemnorsuvwxz]/.test(ch) ? ['x', m.xHeight] : /\p{Ll}/u.test(ch) ? ['asc', Math.round(m.capHeight * 1.04)] : ['cap', m.capHeight]; };

export async function importDrawing(files = null) {
  const doc = state.active;
  if (!doc) return;
  files ||= await pickFiles({ accept: 'image/*,.svg', multiple: true });
  files = [...files].filter(isPicture);
  if (!files.length) return;
  if (files.length > 1) return importMany(files);
  const g = doc.byId(state.glyph ?? [...state.picked][0]);
  if (!g) { toast(t('Select the character this drawing belongs to first.'), { kind: 'warn' }); return; }
  const f = files[0], svg = isSVG(f);
  let raw = [], threshold = 0.5, detail = 0.6, invert = false, seq = 0;
  let [zone, height] = zoneFor(doc, g);
  const cv = el('canvas'), view = el('div.im-view', cv), info = el('p.dlg-hint'), side = Math.round(options.sideBearing * doc.metrics.upm / 1000);
  const hIn = numIn(height, { min: 1, name: 'height' }); hIn.addEventListener('input', () => { height = Math.max(1, +hIn.value || 1); draw(); });
  const load = async () => {
    const id = ++seq;
    try { const cs = svg ? ops.contoursFromSVG(await f.text()) : await ops.contoursFromImage(f, { threshold, invert, detail }); if (id !== seq) return; raw = cs; } catch (err) { console.warn(err); raw = []; }
    info.textContent = raw.length ? t('{n} shapes, {m} points', { n: raw.length, m: raw.reduce((s, c) => s + c.n.length, 0) }) : t('Nothing to draw was found in this file.');
    draw();
  };
  const draw = () => {
    const w = view.clientWidth, h = view.clientHeight; if (!w) return;
    const ctx = fitCanvas(cv, w, h), m = doc.metrics, cs = ops.fitContours(raw, height, side, doc.outerCW), b = bounds(cs), s = Math.min((h - 20) / (m.ascender - m.descender), (w - 20) / Math.max(1, b?.x1 || 1)), base = 10 + m.ascender * s;
    ctx.strokeStyle = cssVar('--border'); for (const y of [0, m.xHeight, m.capHeight]) { ctx.beginPath(); ctx.moveTo(0, base - y * s); ctx.lineTo(w, base - y * s); ctx.stroke(); }
    if (b) { ctx.fillStyle = cssVar('--text'); ctx.fill(new Path2D(toPathData(transform(cs, [s, 0, 0, s, (w - (b.x0 + b.x1) * s) / 2, 0]), { dy: base, p: 2 }))); }
  };
  let timer; const again = () => { clearTimeout(timer); timer = setTimeout(load, 120); };
  const body = el('div.dlg-stack', view, info,
    field('Height', el('div.row.im-height', segmented([['cap', 'Capitals'], ['asc', 'Tall letters'], ['x', 'Small letters']], zone, v => { height = { cap: doc.metrics.capHeight, asc: Math.round(doc.metrics.capHeight * 1.04), x: doc.metrics.xHeight }[v]; hIn.value = height; draw(); }), hIn)),
    svg ? null : field('Dark enough to be ink', slider(0.1, 0.9, 0.05, threshold, v => { threshold = v; again(); }, v => `${Math.round(v * 100)} %`)),
    svg ? null : field('Detail', slider(0, 1, 0.1, detail, v => { detail = v; again(); }, v => `${Math.round(v * 100)} %`)),
    svg ? null : checkboxEl('Light drawing on a dark background', false, v => { invert = v; load(); }));
  load();
  const ok = await dialog({ title: t('Drawing for “{name}”', { name: g.unicodes[0] > 32 ? String.fromCodePoint(g.unicodes[0]) : g.name }), body, width: 460, onOpen: () => requestAnimationFrame(draw), buttons: [{ label: 'Cancel', value: null }, { label: 'Use drawing', value: true, primary: true }] });
  if (!ok || !raw.length) return;
  place(doc, [[g, raw, height]], side);
  app.actions.openGlyph(g.id);
}
function place(doc, list, side) {
  doc.change('Import drawing', d => { for (const [g, raw, height] of list) { const cs = ops.fitContours(raw, height, side, d.outerCW), b = bounds(cs); if (b) d.setGlyph(g.id, { contours: cs, comps: [], width: Math.round(b.x1 + side), src: null }); } });
}
async function importMany(files) {
  const doc = state.active, list = [], skipped = [];
  await busy('Importing drawings…', async p => {
    for (let i = 0; i < files.length; i++) {
      p.set(i / files.length);
      const g = glyphForFile(doc, files[i]);
      if (!g) { skipped.push(files[i].name); continue; }
      try { const raw = isSVG(files[i]) ? ops.contoursFromSVG(await files[i].text()) : await ops.contoursFromImage(files[i]); if (raw.length) list.push([g, raw, zoneFor(doc, g)[1]]); else skipped.push(files[i].name); } catch { skipped.push(files[i].name); }
    }
  });
  if (list.length) { place(doc, list, Math.round(options.sideBearing * doc.metrics.upm / 1000)); app.showGlyphs(list.map(x => x[0].id)); toast(t('{n} drawings imported.', { n: list.length }), { kind: 'success' }); }
  if (skipped.length) toast(t('No matching character for: {names}. Name the files after the character, such as A.svg or U+0041.svg.', { names: skipped.slice(0, 6).join(', ') }), { kind: 'warn', timeout: 9000 });
}

// ─── Other ──────────────────────────────────────────────────────────────────

export async function specimen() {
  const doc = state.active;
  const bytes = await busy('Building the PDF…', () => ops.specimenPDF(doc, { pangram, title: fullName(doc.info) }));
  if (bytes) await app.saveFile(bytes, `${fileBase(doc)}-specimen.pdf`, 'application/pdf');
}
export async function chooseFace(fonts, name) {
  const list = el('div.choice-list', ...fonts.map((f, i) => el('label.choice', el('input', { type: 'radio', name: 'face', value: i, checked: i === 0 }), el('div', el('strong', typeof f === 'string' ? f : f.name || `${i + 1}`)))));
  const ok = await dialog({ title: 'Choose a font', width: 420, body: el('div.dlg-stack', el('p.dlg-text', t('“{name}” contains several fonts.', { name })), list), buttons: [{ label: 'Cancel', value: null }, { label: 'Open', value: true, primary: true }] });
  return ok ? +list.querySelector('input:checked').value : null;
}
/** One glyph as an SVG file. */
export async function glyphSVG(id) {
  const doc = state.active, g = doc.byId(id), m = doc.metrics, h = m.ascender - m.descender;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.max(1, g.width)} ${h}"><path d="${toPathData(doc.flat(g), { dy: m.ascender, p: 1 })}"/></svg>\n`;
  await app.saveFile(new TextEncoder().encode(svg), `${g.name.replace(/[^\w.-]/g, '_')}.svg`, 'image/svg+xml');
}
