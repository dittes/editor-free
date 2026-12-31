// tools.js
// Dialogs and multi-step tools: template gallery, theme & brand colours,
// PDF / image / HTML export, converting PowerPoint files to PDF, merging
// presentations, and inserting tables, charts and images.

import { state, saveToolOpts, emit } from './store.js';
import { el, dialog, toast, progress, selectEl, segmented, checkboxEl, field, formatBytes, plainSelect } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { DeckDoc, newSlide, newTable, newChart, newImage, newVideo, uid } from './doc.js';
import { slideFromLayout } from './layouts.js';
import { TEMPLATES, buildTemplate } from './templates.js';
import { THEMES, THEME_KEYS, FONTS, cloneTheme, themeById } from './themes.js';
import { CHART_TYPES } from './charts.js';
import { slideElement } from './render.js';
import { dataGrid } from './inspector.js';
import { addMedia, probeVideo, isVideoFile, VIDEO_ACCEPT, VIDEO_LIMIT } from './media.js';
import * as ops from './ops.js';

let app = null;
export function initTools(a) { app = a; }

const D = () => app.doc;

// ─── New decks ────────────────────────────────────────────────────────────────

let untitled = 0;
export function newBlank(themeId = 'coral') {
  untitled++;
  const doc = new DeckDoc(untitled > 1 ? `${t('Untitled presentation')} ${untitled}.pptx` : `${t('Untitled presentation')}.pptx`, {
    theme: cloneTheme(themeById(themeId)),
    slides: [newSlide({ layout: 'title', objects: slideFromLayout('title') })],
  });
  doc.isNew = true;
  doc.format = 'pptx';
  app.addDoc(doc);
  return doc;
}

/** A new deck whose first slide shows one picture or video, as large as it fits. */
export async function newFromMedia(file) {
  const doc = new DeckDoc(`${ops.stem(file.name)}.pptx`, { theme: cloneTheme(themeById('coral')), slides: [newSlide()] });
  doc.isNew = true;
  doc.format = 'pptx';
  app.addDoc(doc);
  await (isVideoFile(file) ? insertVideos : insertImages)([file]);
  const o = doc.slide.objects[0];
  if (o) {
    const k = Math.min(0.92 / o.w, 0.9 / o.h), w = o.w * k, h = o.h * k;
    Object.assign(o, { x: (1 - w) / 2, y: (1 - h) / 2, w, h });
    app.viewer.render();
  }
  return doc;
}

export function newFromTemplate(id) {
  const tpl = TEMPLATES.find(x => x.id === id);
  const data = buildTemplate(id);
  const doc = new DeckDoc(`${t(tpl.name)}.pptx`, data);
  doc.isNew = true;
  doc.format = 'pptx';
  app.addDoc(doc);
  toast(t('"{name}" is ready. Replace the sample content with your own.', { name: t(tpl.name) }), { kind: 'success' });
  return doc;
}

export async function templateGallery() {
  const previews = new Map();
  const cards = TEMPLATES.map(tpl => {
    const data = buildTemplate(tpl.id);
    const fake = { theme: data.theme, aspect: data.aspect, size: { w: 1280, h: 720 } };
    previews.set(tpl.id, data);
    return el('button.tp-card', { 'data-id': tpl.id },
      el('div.tp-preview', slideElement(data.slides[0], fake, 248)),
      el('div.tp-meta', el('span.tp-icon', { html: icon(tpl.icon, 16) }), el('div', el('strong', t(tpl.name)), el('span', t(tpl.desc)), el('span.tp-count', t('{n} slides', { n: data.slides.length })))));
  });
  const res = await dialog({
    title: 'New from template', width: 880, className: 'tp-dialog',
    body: el('div.tp-gallery', ...cards),
    buttons: [{ label: 'Blank presentation', value: 'blank' }, { spacer: true }, { label: 'Cancel', value: null }],
    onOpen: (box, close) => {
      box.querySelectorAll('.tp-card').forEach(c => c.addEventListener('click', () => close(c.dataset.id)));
      // The previews are as wide as their cards
      const fit = () => box.querySelectorAll('.tp-preview').forEach(p => {
        const k = p.clientWidth / 1280, s = p.firstElementChild;
        s.style.height = `${720 * k}px`; s.firstElementChild.style.transform = `scale(${k})`;
      });
      new ResizeObserver(fit).observe(box.querySelector('.tp-gallery'));
    },
  });
  if (res === 'blank') return newBlank();
  if (res) return newFromTemplate(res);
}

// ─── Theme & brand colours ────────────────────────────────────────────────────

export async function brandDialog() {
  const doc = D();
  if (!doc) { newBlank(); return brandDialog(); }
  const th = cloneTheme(doc.theme);
  const preview = el('div.br-preview');
  const drawPreview = () => {
    const fake = { theme: th, aspect: doc.aspect, size: doc.size };
    preview.replaceChildren(slideElement(doc.slide, fake, 300), doc.slides[1] ? slideElement(doc.slides[1], fake, 300) : null);
  };
  const inputs = {};
  const names = { bg: 'Background', surface: 'Surface', text: 'Text', muted: 'Muted text', accent: 'Accent', accent2: 'Second accent' };
  const colorFields = el('div.br-colors', ...THEME_KEYS.map(k => {
    const i = el('input.br-color', { type: 'color', value: th.colors[k] });
    const hex = el('input.input.sm.mono', { value: th.colors[k], spellcheck: false, maxlength: 7 });
    i.addEventListener('input', () => { th.colors[k] = i.value; hex.value = i.value; th.id = 'custom'; drawPreview(); });
    hex.addEventListener('change', () => { if (/^#[0-9a-f]{6}$/i.test(hex.value)) { th.colors[k] = hex.value.toLowerCase(); i.value = th.colors[k]; th.id = 'custom'; drawPreview(); } else hex.value = th.colors[k]; });
    inputs[k] = [i, hex];
    return el('label.br-field', i, el('span', el('strong', t(names[k])), hex));
  }));
  const fontSel = k => {
    const s = plainSelect(FONTS.map(f => [f, f]), th[k], v => { th[k] = v; drawPreview(); });
    inputs[k] = [s];
    return s;
  };
  const presets = el('div.br-presets', ...THEMES.map(p => el('button.br-preset', { type: 'button', 'data-tip': p.name, 'aria-label': t(p.name), onclick: () => {
    Object.assign(th, cloneTheme(p));
    for (const k of THEME_KEYS) { inputs[k][0].value = th.colors[k]; inputs[k][1].value = th.colors[k]; }
    inputs.headingFont[0].value = th.headingFont; inputs.bodyFont[0].value = th.bodyFont;
    drawPreview();
  } }, ...['bg', 'accent', 'accent2', 'text'].map(k => el('i', { style: { background: p.colors[k] } })))));
  const body = el('div.br-layout',
    el('div.br-side',
      field('Start from a theme', presets),
      el('div.field', el('span.field-label', t('Colours')), colorFields),
      el('div.row2', field('Heading font', fontSel('headingFont')), field('Body font', fontSel('bodyFont')))),
    el('div.br-prev-col', el('div.field-label', t('Preview')), preview,
      el('p.dlg-hint', t('Shapes, text and charts that use theme colours change with the theme. Colours you picked yourself stay as they are.'))));
  drawPreview();
  const ok = await dialog({ title: 'Theme & brand colours', width: 860, body, buttons: [{ label: 'Cancel', value: null }, { label: 'Apply to presentation', value: true, primary: true }] });
  if (!ok) return;
  if (th.id === 'custom') th.name = t('Custom');
  doc.change('Change theme', () => { doc.theme = th; });
  emit('theme-changed');
}

export function applyTheme(id) {
  const doc = D();
  if (!doc) { newBlank(id); return; }
  doc.change('Change theme', () => { doc.theme = cloneTheme(themeById(id)); });
  emit('theme-changed');
  toast(t('Theme: {name}', { name: t(themeById(id).name) }), { timeout: 1500 });
}

// ─── Slide numbers and footer ─────────────────────────────────────────────────

export async function footerDialog() {
  const doc = D();
  if (!doc) return;
  const f = { num: true, text: '', skipTitle: true, ...doc.footer };
  const text = el('input.input', { value: f.text, placeholder: t('Company, date or topic'), maxlength: 120 });
  text.addEventListener('input', () => { f.text = text.value; });
  const ok = await dialog({
    title: 'Slide numbers & footer', width: 440,
    body: el('div.stack',
      checkboxEl('Show slide numbers', f.num, v => { f.num = v; }),
      field('Footer text', text),
      checkboxEl('Not on title slides', f.skipTitle, v => { f.skipTitle = v; })),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }],
  });
  if (!ok) return;
  f.text = f.text.trim();
  doc.change('Slide numbers & footer', () => { doc.footer = f.num || f.text ? f : null; });
  emit('theme-changed');
}

// ─── Find and replace ─────────────────────────────────────────────────────────

/** All places with text: paragraphs, table cells, chart titles and notes. */
function textPlaces(doc) {
  const out = [];
  for (const slide of doc.slides) {
    for (const obj of slide.objects) {
      for (const p of obj.paras || []) out.push({ slide, obj, runs: p.runs });
      (obj.rows || []).forEach(r => r.forEach((_, c) => out.push({ slide, obj, get: () => String(r[c] ?? ''), set: v => { r[c] = v; } })));
      if (obj.type === 'chart') out.push({ slide, obj, get: () => obj.title || '', set: v => { obj.title = v; } });
    }
    out.push({ slide, get: () => slide.notes || '', set: v => { slide.notes = v; } });
  }
  return out;
}

export function findMatches(doc, find, matchCase = false) {
  if (!find) return [];
  const re = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'gu' : 'giu');
  return textPlaces(doc).flatMap(p => {
    const text = p.runs ? p.runs.map(r => r.t).join('') : p.get();
    return [...text.matchAll(re)].map(m => ({ ...p, text, at: m.index, len: m[0].length }));
  });
}

/** Replaces matches from findMatches, last first so earlier positions stay right. New text takes the format where the match starts. */
export function replaceMatches(list, value) {
  for (const m of [...list].reverse()) {
    if (!m.runs) { const s = m.get(); m.set(s.slice(0, m.at) + value + s.slice(m.at + m.len)); continue; }
    let pos = 0, put = false;
    for (const r of m.runs) {
      const a = Math.max(0, m.at - pos), b = Math.min(r.t.length, m.at + m.len - pos);
      pos += r.t.length;
      if (a >= b) continue;
      r.t = r.t.slice(0, a) + (put ? '' : value) + r.t.slice(b);
      put = true;
    }
  }
}

export async function findDialog() {
  const doc = D();
  if (!doc) return;
  if (app.viewer.editing) app.viewer.endEdit();
  const o = state.find ||= { find: '', put: '', cs: false };
  let list = [], at = -1;
  const find = el('input.input', { value: o.find, spellcheck: false }), put = el('input.input', { value: o.put, spellcheck: false });
  const info = el('p.dlg-hint.fd-info', { role: 'status' }), hits = el('div.fd-hits');
  const go = k => {
    if (!list.length) return;
    at = (k + list.length) % list.length;
    const m = list[at];
    doc.goto(m.slide.id);
    doc.select(m.obj ? [m.obj.id] : []);
    hits.querySelectorAll('.fd-hit').forEach((n, j) => n.classList.toggle('on', j === at));
    hits.children[at]?.scrollIntoView({ block: 'nearest' });
  };
  const search = () => {
    o.find = find.value;
    list = findMatches(doc, o.find, o.cs);
    at = -1;
    info.textContent = !o.find ? '' : list.length ? t('{n} found', { n: list.length }) : t('Nothing found');
    hits.replaceChildren(...list.slice(0, 200).map((m, k) => el('button.fd-hit', { type: 'button', onclick: () => go(k) },
      el('b', `${t('Slide')} ${doc.slides.indexOf(m.slide) + 1}${m.obj ? '' : ` · ${t('Speaker notes')}`}`),
      el('span', `${m.at > 24 ? '…' : ''}${m.text.slice(Math.max(0, m.at - 24), m.at)}`, el('mark', m.text.substr(m.at, m.len)), m.text.substr(m.at + m.len, 40)))));
    one.disabled = all.disabled = !list.length;
  };
  const one = el('button.btn', { type: 'button', onclick: () => {
    const k = at;
    if (k < 0) { go(0); return; }
    doc.change('Replace', () => replaceMatches([list[k]], put.value));
    search();
    go(Math.min(k, list.length - 1));
  } }, t('Replace'));
  const all = el('button.btn', { type: 'button', onclick: () => {
    const n = list.length;
    doc.change('Replace', () => replaceMatches(list, put.value));
    search();
    info.textContent = t('{n} replaced', { n });
  } }, t('Replace all'));
  find.addEventListener('input', search);
  find.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); go(at + (e.shiftKey ? -1 : 1)); } });
  put.addEventListener('input', () => { o.put = put.value; });
  search();
  await dialog({
    title: 'Find and replace', width: 460, className: 'fd-dialog',
    body: el('div.stack', field('Find', find), field('Replace with', put), checkboxEl('Match upper and lower case', o.cs, v => { o.cs = v; search(); }), el('div.row-btns', one, all), info, hits),
    buttons: [{ label: 'Close', value: null }], // not primary: Enter finds the next one
    onOpen: () => { find.focus(); find.select(); },
  });
}

// ─── Export ───────────────────────────────────────────────────────────────────

async function withProgress(label, fn) {
  const p = progress(label);
  try { return await fn(f => p.set?.(f)); } catch (err) { console.error(err); toast(t('Export failed: {msg}', { msg: err.message }), { kind: 'error', timeout: 6000 }); return null; } finally { p.done(); }
}

export async function pdfDialog(doc = D()) {
  if (!doc) return;
  const o = state.opts.pdf;
  const body = el('div.stack',
    checkboxEl('Add speaker notes pages', o.notes, v => { o.notes = v; }),
    checkboxEl('Include hidden slides', o.hidden, v => { o.hidden = v; }),
    el('p.dlg-hint', t('Fonts are embedded, so the PDF looks the same on every computer. Text stays selectable and searchable.')));
  const ok = await dialog({ title: 'Export PDF', width: 440, body, buttons: [{ label: 'Cancel', value: null }, { label: 'Export PDF', value: true, primary: true }] });
  if (!ok) return;
  saveToolOpts();
  const blob = await withProgress('Creating PDF…', set => ops.writePdf(doc, { notes: o.notes, hidden: o.hidden, onProgress: set }));
  if (blob) await app.saveBytesAs(blob, `${ops.stem(doc.name)}.pdf`);
}

export async function imagesDialog(doc = D()) {
  if (!doc) return;
  const o = state.opts.images;
  const scaleSel = plainSelect([[1, `1× (${doc.size.w} × ${doc.size.h})`], [2, `2× (${doc.size.w * 2} × ${doc.size.h * 2})`], [3, `3× (${doc.size.w * 3} × ${doc.size.h * 3})`]], o.scale, v => { o.scale = +v; });
  let which = 'all';
  const body = el('div.stack',
    field('Format', segmented([['png', 'PNG'], ['jpg', 'JPEG'], ['svg', 'SVG']], o.format, v => { o.format = v; scaleRow.style.display = v === 'svg' ? 'none' : ''; })),
    el('div', { style: { display: o.format === 'svg' ? 'none' : '' } }),
    field('Slides', segmented([['all', 'All slides'], ['current', 'Current slide']], which, v => { which = v; })),
    checkboxEl('Include hidden slides', o.hidden, v => { o.hidden = v; }));
  const scaleRow = field('Size', scaleSel);
  body.children[1].replaceWith(scaleRow);
  if (o.format === 'svg') scaleRow.style.display = 'none';
  const ok = await dialog({ title: 'Export slides as images', width: 460, body, buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] });
  if (!ok) return;
  saveToolOpts();
  const out = await withProgress('Exporting…', set => ops.writeImages(doc, { format: o.format, scale: o.scale, hidden: o.hidden, only: which === 'current' ? [doc.slide] : null, onProgress: set }));
  if (out) await app.saveBytesAs(out.blob, out.name);
}

export async function exportHtml(doc = D()) {
  if (!doc) return;
  const blob = await withProgress('Exporting…', () => ops.writeHtml(doc));
  if (blob) await app.saveBytesAs(blob, `${ops.stem(doc.name)}.html`);
}

export async function exportJson(doc = D()) {
  if (!doc) return;
  await app.saveBytesAs(await ops.writeJson(doc), `${ops.stem(doc.name)}.json`);
}

export async function exportPptx(doc = D()) {
  if (!doc) return;
  const blob = await withProgress('Exporting…', set => ops.writePptx(doc, { onProgress: set }));
  if (blob) await app.saveBytesAs(blob, `${ops.stem(doc.name)}.pptx`);
}

// ─── Convert PowerPoint / OpenDocument to PDF ─────────────────────────────────

function fileList(files) {
  return el('div.file-list', ...files.map(f => el('div.fl-item', el('span', { html: icon('slides', 16) }), el('span.fl-name', f.name), el('span.fl-ext', formatBytes(f.size)))));
}

export async function convertDialog(files = null) {
  files = files || await app.pickFiles({ accept: '.pptx,.ppsx,.potx,.odp', multiple: true });
  if (!files?.length) return;
  const o = state.opts.pdf;
  const body = el('div.stack',
    el('p.dlg-text', t('Each presentation becomes a PDF with embedded fonts. Nothing is uploaded.')),
    fileList(files),
    checkboxEl('Add speaker notes pages', o.notes, v => { o.notes = v; }),
    checkboxEl('Include hidden slides', o.hidden, v => { o.hidden = v; }));
  const ok = await dialog({ title: 'Convert to PDF', width: 480, body, buttons: [{ label: 'Cancel', value: null }, { label: files.length > 1 ? 'Convert all' : 'Convert', value: true, primary: true }] });
  if (!ok) return;
  saveToolOpts();
  const p = progress('Converting…');
  const outs = [];
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      try {
        const data = await ops.readDeck(f);
        const doc = new DeckDoc(f.name, data);
        const blob = await ops.writePdf(doc, { notes: o.notes, hidden: o.hidden, onProgress: x => p.set?.((i + x) / files.length) });
        let name = `${ops.stem(f.name)}.pdf`;
        for (let k = 2; outs.some(x => x.name === name); k++) name = `${ops.stem(f.name)} (${k === 2 ? ops.extOf(f.name) || k : k}).pdf`;
        outs.push({ name, blob });
      } catch (err) { console.error(err); toast(t('"{name}" could not be opened: {msg}', { name: f.name, msg: err.message }), { kind: 'error', timeout: 6000 }); }
    }
  } finally { p.done(); }
  if (!outs.length) return;
  if (outs.length === 1) { await app.saveBytesAs(outs[0].blob, outs[0].name); return; }
  const { zipSync } = await (await import('./lib.js')).fflate();
  const zf = {};
  for (const x of outs) zf[x.name] = [new Uint8Array(await x.blob.arrayBuffer()), { level: 0 }];
  await app.saveBytesAs(new Blob([zipSync(zf)], { type: 'application/zip' }), 'Presentations - PDF.zip');
  toast(t('{n} files converted', { n: outs.length }), { kind: 'success' });
}

// ─── Merge presentations ──────────────────────────────────────────────────────

export async function mergeDialog(files = null) {
  let list = files ? [...files] : [];
  const listEl = el('div');
  const draw = () => listEl.replaceChildren(list.length ? el('div.file-list', ...list.map((f, i) => el('div.fl-item',
    el('span', { html: icon('slides', 16) }), el('span.fl-name', f.name), el('span.fl-ext', formatBytes(f.size)),
    el('button.icon-btn.sm', { type: 'button', 'aria-label': t('Move up'), html: icon('chevronUp', 14), disabled: i === 0, onclick: () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; draw(); } }),
    el('button.icon-btn.sm', { type: 'button', 'aria-label': t('Remove'), html: icon('close', 14), onclick: () => { list.splice(i, 1); draw(); } })))) : el('p.dlg-hint', t('No files yet.')));
  const doc = D();
  let target = doc ? 'current' : 'new';
  let keepThemes = true;
  draw();
  const body = el('div.stack',
    el('p.dlg-text', t('Combine slides from several PowerPoint or OpenDocument files, in this order.')),
    listEl,
    el('button.btn', { type: 'button', onclick: async () => { const more = await app.pickFiles({ accept: '.pptx,.ppsx,.potx,.odp,.json', multiple: true }); list.push(...more); draw(); } }, el('span', { html: icon('plus', 14) }), t('Add files…')),
    doc ? field('Add the slides to', segmented([['current', 'This presentation'], ['new', 'A new presentation']], target, v => { target = v; })) : null,
    checkboxEl('Keep each file’s own colours', keepThemes, v => { keepThemes = v; }));
  const ok = await dialog({ title: 'Merge presentations', width: 520, body, buttons: [{ label: 'Cancel', value: null }, { label: 'Merge', value: true, primary: true }], validate: () => (list.length ? true : (toast(t('Add at least one file.'), { kind: 'warn' }), false)) });
  if (!ok || !list.length) return;
  const p = progress('Merging…');
  const parts = [];
  try {
    for (const f of list) {
      try { parts.push({ name: f.name, data: await ops.readDeck(f) }); } catch (err) { toast(t('"{name}" could not be opened: {msg}', { name: f.name, msg: err.message }), { kind: 'error', timeout: 6000 }); }
    }
  } finally { p.done(); }
  if (!parts.length) return;
  let dest = target === 'current' && doc ? doc : null;
  const baseTheme = dest ? dest.theme : parts[0].data.theme;
  const incoming = parts.flatMap(({ data }) => data.slides.map(s => {
    const copy = JSON.parse(JSON.stringify(s));
    copy.id = uid('s');
    copy.objects.forEach(o => { o.id = uid(); });
    if (keepThemes && data.theme) bakeTheme(copy, data.theme, baseTheme);
    return copy;
  }));
  if (!dest) {
    dest = new DeckDoc(`${t('Merged presentation')}.pptx`, { aspect: parts[0].data.aspect, theme: baseTheme, slides: incoming });
    dest.isNew = true; dest.format = 'pptx';
    app.addDoc(dest);
  } else {
    dest.change('Merge presentations', () => { dest.slides.push(...incoming); });
    dest.goto(incoming[0].id);
  }
  toast(t('{n} slides added', { n: incoming.length }), { kind: 'success' });
}

/** Replace theme colour keys with the source deck's actual colours, so slides look the same in another theme. */
function bakeTheme(slide, src, dest) {
  if (JSON.stringify(src.colors) === JSON.stringify(dest.colors)) return;
  const fix = v => (THEME_KEYS.includes(v) ? src.colors[v] : v);
  if (!slide.background) slide.background = { type: 'color', color: src.colors.bg };
  else if (slide.background.type === 'color') slide.background.color = fix(slide.background.color);
  else if (slide.background.type === 'gradient') { slide.background.from = fix(slide.background.from); slide.background.to = fix(slide.background.to); }
  for (const o of slide.objects) {
    for (const k of ['fill', 'stroke', 'headerFill']) if (o[k]) o[k] = fix(o[k]);
    if (o.type === 'text' || o.type === 'table') o.color = fix(o.color || 'text');
    if (o.type === 'shape' && o.color) o.color = fix(o.color);
    for (const p of o.paras || []) for (const r of p.runs) if (r.color) r.color = fix(r.color);
    if (o.type === 'chart' && (o.palette || 'theme') === 'theme') { o.palette = null; o.colors = [src.colors.accent, src.colors.accent2]; }
  }
}

// ─── Insert ───────────────────────────────────────────────────────────────────

export async function tableDialog() {
  const doc = D();
  if (!doc) return;
  let rows = 4, cols = 3;
  const pick = el('div.tbl-pick');
  const label = el('div.tbl-pick-label');
  const draw = () => {
    pick.replaceChildren(...Array.from({ length: 8 * 8 }, (_, i) => {
      const r = Math.floor(i / 8) + 1, c = (i % 8) + 1;
      const cell = el(`button.tbl-cell${r <= rows && c <= cols ? '.on' : ''}`, { type: 'button', 'aria-label': `${r} × ${c}` });
      cell.addEventListener('pointerenter', () => { rows = r; cols = c; mark(); });
      cell.addEventListener('click', () => { rows = r; cols = c; mark(); });
      return cell;
    }));
    mark();
  };
  const mark = () => {
    [...pick.children].forEach((n, i) => n.classList.toggle('on', Math.floor(i / 8) < rows && (i % 8) < cols));
    label.textContent = t('{r} rows × {c} columns', { r: rows, c: cols });
  };
  draw();
  const ok = await dialog({ title: 'Insert table', width: 360, body: el('div.stack', pick, label), buttons: [{ label: 'Cancel', value: null }, { label: 'Insert', value: true, primary: true }],
    onOpen: (box, close) => pick.addEventListener('dblclick', () => close(true)) });
  if (!ok) return;
  const h = Math.min(0.7, 0.075 * rows);
  const tbl = newTable(rows, cols, { x: 0.08, y: Math.max(0.22, 0.55 - h / 2), w: 0.84, h });
  tbl.rows[0] = tbl.rows[0].map((_, c) => `${t('Column')} ${c + 1}`);
  doc.change('Insert table', () => doc.addObject(tbl));
  doc.select([tbl.id]);
}

export async function chartDialog({ id = null } = {}) {
  const doc = D();
  if (!doc) return;
  const existing = id ? doc.objById(id, doc.slide) : null;
  const ch = existing ? JSON.parse(JSON.stringify(existing)) : newChart({ title: '' });
  const prev = el('div.ch-prev');
  const drawPrev = () => {
    const fake = { theme: doc.theme, aspect: doc.aspect, size: doc.size };
    const s = { ...newSlide(), background: doc.slide.background, objects: [{ ...ch, x: 0.04, y: 0.05, w: 0.92, h: 0.9, rot: 0 }] };
    prev.replaceChildren(slideElement(s, fake, 420));
  };
  const types = el('div.tog-row.ch-types', ...CHART_TYPES.map(([v, l, ic]) => {
    const b = el('button.tog', { type: 'button', 'data-tip': l, 'aria-label': t(l), 'aria-pressed': String(ch.chart === v), html: icon(ic, 18) });
    b.addEventListener('click', () => { ch.chart = v; types.querySelectorAll('.tog').forEach(x => x.setAttribute('aria-pressed', String(x === b))); drawPrev(); });
    return b;
  }));
  const titleIn = el('input.input', { value: ch.title || '', placeholder: t('Chart title') });
  titleIn.addEventListener('input', () => { ch.title = titleIn.value; drawPrev(); });
  const body = el('div.ch-layout',
    el('div.ch-side',
      field('Chart type', types),
      field('Title', titleIn),
      el('div.check-col',
        checkboxEl('Legend', ch.legend, v => { ch.legend = v; drawPrev(); }),
        checkboxEl('Data labels', ch.labels, v => { ch.labels = v; drawPrev(); }),
        checkboxEl('Stacked', ch.stacked, v => { ch.stacked = v; drawPrev(); })),
      el('div.field', el('span.field-label', t('Data')), dataGrid(ch.data, d => { ch.data = d; drawPrev(); })),
      el('p.dlg-hint', t('Tip: paste rows from a spreadsheet into the first cell.'))),
    el('div.ch-main', prev));
  drawPrev();
  // Paste a block of cells from a spreadsheet
  body.addEventListener('paste', e => {
    const text = e.clipboardData?.getData('text/plain') || '';
    if (!text.includes('\t') && !text.includes('\n')) return;
    e.preventDefault();
    const rows = text.replace(/\r/g, '').split('\n').filter(Boolean).map(r => r.split('\t'));
    if (rows.length < 2) return;
    const head = rows[0];
    ch.data = { categories: rows.slice(1).map(r => r[0]), series: head.slice(1).map((n, j) => ({ name: n || `${t('Series')} ${j + 1}`, values: rows.slice(1).map(r => parseFloat(String(r[j + 1] || '0').replace(/[^\d.,-]/g, '').replace(',', '.')) || 0) })), fmt: '' };
    body.querySelector('.dg').replaceWith(dataGrid(ch.data, d => { ch.data = d; drawPrev(); }));
    drawPrev();
  });
  const ok = await dialog({ title: existing ? 'Edit chart' : 'Insert chart', width: 900, body, buttons: [{ label: 'Cancel', value: null }, { label: existing ? 'Apply' : 'Insert', value: true, primary: true }] });
  if (!ok) return;
  if (existing) doc.change('Edit chart', () => Object.assign(doc.objById(id, doc.slide), ch));
  else { doc.change('Insert chart', () => doc.addObject(ch)); doc.select([ch.id]); }
}

/** Insert images from files, or replace an image / image placeholder. */
export async function insertImages(files = null, { replace = null, at = null } = {}) {
  const doc = D();
  if (!doc) return;
  files = files || await app.pickFiles({ accept: 'image/*', multiple: !replace });
  files = [...(files || [])].filter(f => f.type.startsWith('image/'));
  if (!files.length) return;
  const added = [];
  for (const f of files) {
    if (f.size > 25 * 1024 * 1024) { toast(t('"{name}" is too large (over 25 MB).', { name: f.name }), { kind: 'warn' }); continue; }
    const src = await shrinkImage(f);
    const { w, h } = await new Promise(res => { const i = new Image(); i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => res({ w: 4, h: 3 }); i.src = src; });
    const S = doc.size;
    if (replace) {
      const old = doc.objById(replace, doc.slide);
      if (!old) continue;
      if (old.type === 'image') doc.change('Replace image', () => { doc.objById(replace, doc.slide).src = src; });
      else {
        const img = newImage(src, { x: old.x, y: old.y, w: old.w, h: old.h, fit: 'cover' });
        doc.change('Insert image', () => { const s = doc.slide; const i = s.objects.findIndex(o => o.id === replace); s.objects.splice(i, 1, img); });
        added.push(img.id);
      }
      continue;
    }
    const img = newImage(src, { ...placeBox(S, w, h, at, added.length), fit: 'cover' });
    doc.change('Insert image', () => doc.addObject(img));
    added.push(img.id);
  }
  if (added.length) doc.select(added);
}

/** A box for something of w × h: within 60 % of the slide, keeping the aspect ratio. */
function placeBox(S, w, h, at, n) {
  const k = Math.min(0.6 * S.w / w, 0.6 * S.h / h, 1.5);
  const ww = w * k / S.w, hh = h * k / S.h;
  const c = at || app.viewer.visibleCenter();
  const off = n * 0.03;
  return { x: Math.max(0, Math.min(1 - ww, c.x - ww / 2 + off)), y: Math.max(0, Math.min(1 - hh, c.y - hh / 2 + off)), w: ww, h: hh };
}

/** Insert videos from files, or replace a video. A selected picture placeholder is filled. */
export async function insertVideos(files = null, { replace = null, at = null } = {}) {
  const doc = D();
  if (!doc) return;
  const slide = doc.slide;
  if (!replace && !at && doc.selected.length === 1 && doc.selected[0].role === 'image' && doc.selected[0].type === 'shape') replace = doc.selected[0].id;
  files = [...(files || await app.pickFiles({ accept: VIDEO_ACCEPT, multiple: !replace }) || [])].filter(isVideoFile);
  if (!files.length) return;
  const added = [];
  const p = progress('Adding video…');
  try {
    for (const f of files) {
      if (f.size > VIDEO_LIMIT) { toast(t('"{name}" is too large (over 500 MB).', { name: f.name }), { kind: 'warn', timeout: 6000 }); continue; }
      let v;
      try {
        // A copy, so the deck does not depend on the file staying where it is
        const media = addMedia(new Blob([await f.arrayBuffer()], { type: f.type }), f.name);
        v = { media, name: f.name, playable: true, ...await probeVideo(media) };
      } catch (err) {
        console.warn(err);
        toast(t('This browser cannot play "{name}". MP4 videos (H.264) work everywhere.', { name: f.name }), { kind: 'error', timeout: 8000 });
        continue;
      }
      const old = replace && slide.objects.find(o => o.id === replace);
      if (old?.type === 'video') doc.change('Replace video', () => { Object.assign(slide.objects.find(o => o.id === replace), v, { start: 0, end: null, crop: null, tail: undefined }); });
      else if (old) {
        const o = newVideo({ ...v, x: old.x, y: old.y, w: old.w, h: old.h });
        doc.change('Insert video', () => slide.objects.splice(slide.objects.findIndex(x => x.id === replace), 1, o));
        added.push(o.id);
      } else {
        const o = newVideo({ ...v, ...placeBox(doc.size, v.vw, v.vh, at, added.length) });
        doc.change('Insert video', () => doc.addObject(o, slide));
        added.push(o.id);
      }
      replace = null;
    }
  } finally { p.done(); }
  if (added.length && doc.slide === slide) doc.select(added);
}

/** Large photos are scaled down to 2400 px so decks stay light. */
async function shrinkImage(file) {
  const url = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(file); });
  if (file.type === 'image/svg+xml' || file.type === 'image/gif') return url;
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const max = 2400;
    if (img.naturalWidth <= max && img.naturalHeight <= max && file.size < 3 * 1024 * 1024) return url;
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.88);
  } catch { return url; }
}

export async function backgroundImage() {
  const doc = D();
  const [f] = await app.pickFiles({ accept: 'image/*' });
  if (!f) return;
  const src = await shrinkImage(f);
  doc.change('Slide background', () => { doc.slide.background = { type: 'image', src }; });
}

void selectEl;
