// tools.js
// Dialogs: new book, import of manuscripts, cover designer, export, print, book check,
// smaller pictures, links, tables and special characters.

import { state, emit, prefs } from './store.js';
import { el, dialog, toast, progress, pickFiles, formatBytes, field, checkboxEl, selectEl, segmented, slider, colorRow, nextFrame } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { BOOK_TEMPLATES, KINDS } from './templates.js';
import { THEMES } from './themes.js';
import { createBook } from './doc.js';
import { writeEpub, headingsOf, enc } from './epub.js';
import { splitManuscript, readDocx, readHtml, readMarkdown, readText, placeImages } from './importers.js';
import { COVER_TEMPLATES, COVER_FONTS, coverTemplate, coverText, drawCover, coverJpeg, coverPhoto } from './cover.js';
import { coverFallback, exportLabels } from './page.js';
import { toHtml, toText, markdownFile, shrinkImage, readPicture, PAGE_SIZES } from './exporters.js';
import { checkBook } from './check.js';
import { BOOK_LANGS, langName } from './inspector.js';
import { editHtml, headingText, isExternal, resolvePath, relativePath } from './xhtml.js';
import { printDoc } from '../../shared/export.js';

let app = null;
export function initTools(a) { app = a; }

export const stem = name => String(name || 'book').replace(/\.(epub|docx|odt|ott|md|markdown|html?|txt)$/i, '') || 'book';
export const safeName = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'book';
const langSelect = value => selectEl([...new Set([value, ...BOOK_LANGS])].map(c => [c, langName(c)]), value);
const options = (name, list, value, onPick) => el('div.choice-list', ...list.map(([v, title, desc, ic]) => {
  const input = el('input', { type: 'radio', name, value: v, checked: v === value });
  input.addEventListener('change', () => onPick?.(v));
  return el('label.choice', { dataset: { v } }, input, ic ? el('span.choice-ic', { html: icon(ic, 20) }) : null, el('div', el('strong', t(title)), el('span', t(desc))));
}));

// ─── New book ────────────────────────────────────────────────────────────────

export async function newBookTool({ template = 'novel' } = {}) {
  let tpl = template;
  const title = el('input.input', { name: 'title', placeholder: t('Untitled book'), autofocus: true });
  const author = el('input.input', { name: 'author', value: prefs('author') || '' });
  const lang = langSelect(LANG);
  const body = el('div.stack', field('Title', title), el('div.row', field('Author', author), field('Language of the book', lang)), options('tpl', BOOK_TEMPLATES.map(x => [x.id, x.name, x.desc, x.icon]), tpl, v => { tpl = v; }));
  const ok = await dialog({ title: 'New e-book', width: 520, body, buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }] });
  if (!ok) return null;
  return createNew({ template: tpl, title: title.value.trim(), author: author.value.trim(), language: lang.value });
}
export function createNew({ template = 'novel', title = '', author = '', language = LANG } = {}) {
  if (author) prefs('author', author);
  const doc = createBook({ template, name: `${safeName(title || t('Untitled book'))}.epub`, meta: { title, language, creators: author ? [{ name: author, role: 'aut', fileAs: '' }] : [] } });
  app.addDoc(doc);
  return doc;
}

// ─── Manuscripts ─────────────────────────────────────────────────────────────

export const MANUSCRIPTS = /\.(docx|odt|ott|md|markdown|html?|xhtml|txt)$/i;

export async function importTool(files) {
  files = files?.length ? files : await pickFiles({ accept: '.docx,.odt,.ott,.md,.markdown,.html,.htm,.txt', multiple: true });
  if (!files.length) return null;
  const p = progress('Reading the manuscript…');
  const parts = [];
  try {
    await nextFrame();
    for (const f of files) {
      if (/\.doc$/i.test(f.name)) { toast(t('Old .doc files cannot be read. Save the document as .docx in Word first.'), { kind: 'warn', timeout: 7000 }); continue; }
      const bytes = new Uint8Array(await f.arrayBuffer());
      const text = () => { try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); } };
      try { parts.push({ file: f, ...(/\.(docx|odt|ott)$/i.test(f.name) ? await readDocx(bytes) : /\.x?html?$/i.test(f.name) ? readHtml(text()) : /\.(md|markdown)$/i.test(f.name) ? await readMarkdown(text()) : readText(text())) }); } catch (err) { console.warn(err); toast(t('"{name}" could not be read.', { name: f.name }), { kind: 'error', timeout: 6000 }); }
    }
  } finally { p.done(); }
  if (!parts.length) return null;

  const m = parts[0].meta;
  const intoOpen = !!state.active;
  const title = el('input.input', { name: 'title', value: m.title || (parts.length === 1 ? stem(parts[0].file.name) : '') });
  const author = el('input.input', { name: 'author', value: m.author || prefs('author') || '' });
  const code = (m.language || LANG).split('-')[0].toLowerCase();
  const lang = langSelect(/^[a-z]{2,3}$/.test(code) ? code : LANG);
  const list = el('ol.im-list'), count = el('strong');
  let chapters = [], where = 'new';
  const mode = selectEl([['auto', 'Automatically'], ['h1', 'At every main heading (level 1)'], ['h2', 'At headings of level 1 and 2'], ['page', 'At page breaks'], ['none', 'Do not split']], 'auto', () => run());
  const theme = selectEl(THEMES.map(x => [x.id, x.name]), 'classic');
  const run = () => {
    chapters = parts.flatMap(x => { const r = splitManuscript(x, mode.value, t('Chapter')).chapters; if (parts.length > 1 && r.length === 1 && !/<h[1-3]/.test(r[0].html)) r[0].title = stem(x.file.name); return r.map(c => ({ ...c, images: x.images })); });
    count.textContent = t('Chapters found: {n}', { n: chapters.length });
    list.replaceChildren(...chapters.slice(0, 200).map(c => el('li', c.title)));
  };
  run();
  const details = el('div.stack', field('Title', title), el('div.row', field('Author', author), field('Language of the book', lang)), field('Design', theme));
  const body = el('div.stack',
    intoOpen ? segmented([['new', 'New book'], ['add', 'Add to the open book']], where, v => { where = v; details.hidden = v === 'add'; }) : null,
    details, field('Start a new chapter', mode), el('div.im-found', count, list));
  const ok = await dialog({ title: 'Import manuscript', width: 520, body, buttons: [{ label: 'Cancel', value: null }, { label: 'Import', value: true, primary: true }] });
  if (!ok || !chapters.length) return null;

  // Pictures move into the book first, because the chapters link to them
  const place = (doc, list_, dir) => {
    const maps = new Map();
    return list_.map(c => {
      if (!maps.has(c.images)) maps.set(c.images, placeImages(doc, list_, c.images));
      let { html } = c;
      const map = maps.get(c.images);
      if (map.size) html = editHtml(html, b => { let hit = false; for (const img of b.querySelectorAll('img')) { const to = map.get(img.getAttribute('src')); if (to) { img.setAttribute('src', relativePath(`${dir}text/x.xhtml`, to)); const pr = img.parentElement; if (pr.localName === 'p' && pr.childNodes.length === 1) pr.classList.add('ef-center'); } else img.remove(); hit = true; } return hit; });
      return { title: c.title, html };
    });
  };
  if (intoOpen && where === 'add') {
    const doc = state.active;
    let first = null;
    doc.change('Import manuscript', d => {
      let at = d.chapters.findIndex(c => c.id === state.chapterId) + 1 || d.chapters.length;
      for (const c of place(d, chapters, d.opfDir)) { const ch = d.newChapter({ title: c.title, html: c.html }); d.chapters.splice(at++, 0, ch); first ||= ch; }
    });
    emit('open', { id: first.id });
    return doc;
  }
  if (author.value.trim()) prefs('author', author.value.trim());
  const holder = createBook({ template: 'blank', name: 'x', meta: {}, chapters: [] });
  const done = place(holder, chapters, 'OEBPS/');
  const doc = createBook({ template: 'classic', resources: holder.resources, chapters: done, name: `${safeName(title.value || stem(parts[0].file.name))}.epub`, meta: { title: title.value.trim(), subtitle: m.subtitle || '', description: m.description || '', publisher: m.publisher || '', language: lang.value, creators: author.value.trim() ? [{ name: author.value.trim(), role: 'aut', fileAs: '' }] : [] } });
  doc.design.theme = theme.value;
  doc.cover.spec = { template: 'classic' };
  doc.savedSnap = doc.snapshot();
  app.addDoc(doc);
  toast(t('Chapters imported: {n}', { n: done.length }), { kind: 'success' });
  return doc;
}

// ─── Cover designer ──────────────────────────────────────────────────────────

export async function coverTool() {
  const doc = state.active;
  if (!doc) return;
  let spec = structuredClone(doc.cover.spec || { template: 'classic' }), photo = doc.cover.photo;
  const pathPic = !doc.cover.spec && doc.cover.path ? doc.resources.get(doc.cover.path) : null;
  if (pathPic && !photo) { photo = { mime: pathPic.mime, data: pathPic.data }; }
  let bmp = await coverPhoto(photo);
  const canvas = el('canvas.cd-canvas', { width: 1600, height: 2560 });
  let busy = false, again = false;
  const draw = async () => {
    if (busy) { again = true; return; }
    busy = true;
    try { await drawCover(canvas, spec, doc.meta, bmp, coverFallback()); } finally { busy = false; }
    if (again) { again = false; draw(); }
  };
  const side = el('div.cd-side');
  const thumbs = el('div.cd-templates');
  const renderThumbs = async () => {
    for (const tpl of COVER_TEMPLATES) {
      const c = thumbs.querySelector(`[data-tpl="${tpl.id}"] canvas`);
      const big = document.createElement('canvas');
      await drawCover(big, { template: tpl.id, title: spec.title, author: spec.author, subtitle: spec.subtitle }, doc.meta, tpl.photo ? bmp : null, coverFallback());
      if (!c.isConnected && !thumbs.isConnected) return;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(big, 0, 0, c.width, c.height);
      await nextFrame();
    }
  };
  thumbs.append(...COVER_TEMPLATES.map(tpl => {
    const b = el('button.cd-tpl', { type: 'button', dataset: { tpl: tpl.id }, 'aria-pressed': String(spec.template === tpl.id), title: t(tpl.name) }, el('canvas', { width: 100, height: 160 }), el('span', t(tpl.name)));
    b.addEventListener('click', () => { spec = { ...spec, template: tpl.id, bg: undefined, ink: undefined, accent: undefined, font: undefined }; thumbs.querySelectorAll('.cd-tpl').forEach(x => x.setAttribute('aria-pressed', String(x === b))); controls(); draw(); });
    return b;
  }));
  const controls = () => {
    const tpl = coverTemplate(spec.template), tx = coverText(spec, doc.meta);
    const text = (key, label, tag = 'input') => {
      const n = el(tag === 'textarea' ? 'textarea.input' : 'input.input', { name: `cover-${key}`, rows: tag === 'textarea' ? 2 : null });
      n.value = tx[key];
      n.addEventListener('input', () => { spec[key] = n.value; draw(); });
      return field(label, n);
    };
    const pal = ['#ffffff', '#f5efe2', '#facc15', '#f6d5d8', '#0f4c5c', '#1e293b', '#0b1020', '#7f1d1d', '#14532d', '#18181b'];
    const col = (key, label) => el('div.prop', el('span.prop-label', t(label)), colorRow(spec[key] || tpl[key], c => { spec[key] = c; draw(); }, { palette: pal }));
    side.replaceChildren(
      text('title', 'Title', 'textarea'), text('subtitle', 'Subtitle'), text('author', 'Author'),
      tpl.photo ? el('div.row.wrap', el('button.btn.sm', { type: 'button', id: 'coverPhoto', onclick: choose }, el('span', { html: icon('image', 15) }), t(photo ? 'Change picture…' : 'Choose picture…')), photo ? el('button.btn.sm', { type: 'button', onclick: () => { photo = null; bmp = null; controls(); draw(); } }, t('Remove picture')) : null) : null,
      field('Font', selectEl(COVER_FONTS.map(f => [f[0], f[1]]), spec.font || tpl.font, v => { spec.font = v; draw(); })),
      el('div.prop', el('span.prop-label', t('Size of the title')), slider(50, 130, 5, spec.titleSize || 100, v => { spec.titleSize = v; draw(); }, v => `${v} %`)),
      col('bg', 'Background'), col('ink', 'Text colour'), col('accent', 'Accent colour'));
  };
  const choose = async () => {
    const [f] = await pickFiles({ accept: 'image/*' });
    if (!f) return;
    try { const pic = await readPicture(f); const small = await shrinkImage(pic, { maxSide: 2560, quality: 0.86 }); photo = { mime: pic.mime, data: small || pic.data }; bmp = await coverPhoto(photo); controls(); draw(); renderThumbs(); } catch { toast(t('This picture could not be read.'), { kind: 'error' }); }
  };
  controls(); draw(); renderThumbs();
  const ok = await dialog({ title: 'Design cover', width: 900, className: 'cd-dialog', body: el('div.cd', thumbs, el('div.cd-stage', canvas), side), buttons: [{ label: 'Cancel', value: null }, { label: 'Use this cover', value: true, primary: true }] });
  if (!ok) return;
  for (const k of Object.keys(spec)) if (spec[k] === undefined) delete spec[k];
  // Text that equals the book details keeps following them
  const plain = coverText({}, doc.meta);
  for (const k of ['title', 'subtitle', 'author']) if (spec[k] === plain[k]) delete spec[k];
  doc.change('Cover', d => { d.cover = { path: '', spec, photo: coverTemplate(spec.template).photo ? photo : null }; if (!d.chapters.some(c => c.kind === 'cover')) d.addPage('cover'); });
}

// ─── Building files ──────────────────────────────────────────────────────────

export async function buildEpub(doc) {
  return writeEpub(doc, { coverJpeg: await coverJpeg(doc, coverFallback()), labels: exportLabels() });
}
export const fileBase = doc => safeName(stem(doc.name));

const FORMATS = [
  ['epub', 'EPUB', 'For all e-readers, phones and book shops, including Kindle (KDP and Send to Kindle)', 'bookOpen'],
  ['pdf', 'PDF or print', 'Pages in book format, made with the print dialog of your browser', 'print'],
  ['docx', 'Word document (DOCX)', 'To print, to share or for editors and proofreaders', 'fileText'],
  ['html', 'One web page (HTML)', 'The whole book in a single file that opens in every browser', 'globe'],
  ['md', 'Markdown', 'Plain text with simple markup; with pictures as a ZIP', 'code'],
  ['txt', 'Plain text', 'Only the words', 'fileText'],
  ['cover', 'Cover picture (JPG)', '1600 × 2560 pixels, as book shops ask for', 'image'],
];

/** The book as one web page or as text, to hand it to another editor. */
export async function buildExport(format) {
  const doc = state.active;
  app.viewer.flush();
  if (format === 'docx') { const f = await (await import('./docx.js')).docxFile(doc, fileBase(doc), prefs('print') || {}); return { bytes: f.data, name: f.name }; }
  return { bytes: enc(format === 'html' ? await toHtml(doc) : toText(doc)), name: `${fileBase(doc)}.${format}` };
}

export async function exportAs(format) {
  const doc = state.active;
  if (!doc) return;
  app.viewer.flush();
  if (format === 'pdf') return printTool();
  const p = progress('Exporting…');
  try {
    await nextFrame();
    const base = fileBase(doc);
    let out;
    if (format === 'epub') out = { data: await buildEpub(doc), name: `${base}.epub`, mime: 'application/epub+zip' };
    if (format === 'docx') out = await (await import('./docx.js')).docxFile(doc, base, prefs('print') || {});
    if (format === 'html') out = { data: enc(await toHtml(doc)), name: `${base}.html`, mime: 'text/html' };
    if (format === 'md') out = await markdownFile(doc, base);
    if (format === 'txt') out = { data: enc(toText(doc)), name: `${base}.txt`, mime: 'text/plain' };
    if (format === 'cover') {
      const jpeg = await coverJpeg(doc, coverFallback()), r = doc.resources.get(doc.cover.path);
      if (!jpeg && !r) { toast(t('This book has no cover yet.'), { kind: 'warn' }); return; }
      out = jpeg ? { data: jpeg, name: `${base} cover.jpg`, mime: 'image/jpeg' } : { data: r.data, name: `${base} cover.${r.path.split('.').pop()}`, mime: r.mime };
    }
    p.done();
    await app.saveFile(out.data, out.name, out.mime);
  } catch (err) { console.error(err); toast(t('Export failed: {msg}', { msg: err.message }), { kind: 'error', timeout: 7000 }); } finally { p.done(); }
}

export async function exportTool() {
  const doc = state.active;
  if (!doc) return;
  app.viewer.flush();
  let fmt = 'epub';
  const { issues } = checkBook(doc);
  const bad = issues.filter(i => i.level === 'error').length;
  const body = el('div.stack', options('fmt', FORMATS, fmt, v => { fmt = v; }),
    bad ? el('p.chk-hint', el('span', { html: icon('warn', 16) }), t('Errors found by the book check: {n}. Shops may reject the file.', { n: bad }), ' ', el('button.link-btn', { type: 'button', onclick: e => { e.target.closest('.dialog').querySelector('.dlg-x').click(); setTimeout(() => checkTool(), 200); } }, t('View details'))) : null);
  const ok = await dialog({ title: 'Export e-book', width: 500, body, buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] });
  if (ok) await exportAs(fmt);
}

let printOptions = null;
export const printHtml = async doc => toHtml(doc, { embed: false, print: printOptions || prefs('print') || { size: 'a5', numbers: true, cover: true } });
export async function printTool() {
  const doc = state.active;
  if (!doc) return;
  app.viewer.flush();
  const saved = prefs('print') || { size: 'a5', numbers: true, cover: true };
  const size = selectEl(PAGE_SIZES.map(s => [s[0], s[1]]), saved.size);
  const numbers = checkboxEl('Page numbers', saved.numbers), cover = checkboxEl('With cover', saved.cover);
  const body = el('div.stack', field('Page size', size), numbers, cover, el('p.dlg-hint', t('Your browser’s print window opens next. Choose “Save as PDF” there to get a file, and switch off its own headers and footers.')));
  const ok = await dialog({ title: 'PDF or print', width: 420, body, buttons: [{ label: 'Cancel', value: null }, { label: 'Continue', value: true, primary: true }] });
  if (!ok) return;
  printOptions = prefs('print', { size: size.value, numbers: numbers.input.checked, cover: cover.input.checked });
  await printDoc();
}

// ─── Book check ──────────────────────────────────────────────────────────────

export async function checkTool() {
  const doc = state.active;
  if (!doc) return;
  app.viewer.flush();
  const { issues, a11y } = checkBook(doc);
  let closeDlg = null;
  const go = i => {
    closeDlg?.(null);
    if (i.chapterId) emit('open', { id: i.chapterId });
    if (i.search) app.sidebar.focusSearch(i.search);
    if (i.fix === 'meta') app.actions.inspector('book');
    if (i.fix === 'toc') app.actions.side('toc');
    if (i.fix === 'media') app.actions.side('media');
    if (i.fix === 'cover') coverTool();
    if (i.fix === 'shrink') shrinkTool();
    if (i.fix === 'alt') altTool();
  };
  const n = l => issues.filter(i => i.level === l).length;
  const ic = { error: 'close', warn: 'warn', info: 'info' };
  const body = el('div.chk',
    el(`div.chk-sum.${n('error') ? 'error' : n('warn') ? 'warn' : 'ok'}`, el('span', { html: icon(n('error') || n('warn') ? 'warn' : 'verified', 22) }),
      el('strong', n('error') ? t('Errors to fix before you publish: {n}', { n: n('error') }) : n('warn') ? t('Ready to publish. Suggestions: {n}', { n: n('warn') }) : t('Everything looks good'))),
    issues.length ? el('div.chk-list', ...issues.map(i => el(`button.chk-item.${i.level}`, { type: 'button', onclick: () => go(i) }, el('span', { html: icon(ic[i.level], 15) }), el('span', t(i.text, i.params)), (i.chapterId || i.fix) ? el('span.chk-go', { html: icon('chevronRight', 14) }) : null))) : null,
    el('p.dlg-hint', a11y.images ? t('Accessibility: {a} of {b} pictures have a description. The result is written into the file, as the European Accessibility Act asks of shops.', { a: a11y.images - a11y.missing, b: a11y.images }) : t('Accessibility details are written into the file automatically.')));
  await dialog({ title: 'Book check', width: 560, body, onOpen: (b, close) => { closeDlg = close; }, buttons: [{ label: 'Close', value: true, primary: true }] });
}

/** Describe all pictures in one go. */
export async function altTool() {
  const doc = state.active;
  if (!doc) return;
  app.viewer.flush();
  const rows = [];
  for (const ch of doc.chapters) {
    if (['cover', 'toc'].includes(ch.kind)) continue;
    let i = 0;
    editHtml(ch.html, b => { for (const img of b.querySelectorAll('img')) rows.push({ ch, i: i++, path: resolvePath(ch.path, img.getAttribute('src') || '').path, alt: img.getAttribute('alt') || '', dec: img.getAttribute('role') === 'presentation' }); return false; });
  }
  if (!rows.length) { toast(t('This book has no pictures in the text.')); return; }
  const body = el('div.alt-list', ...rows.map(r => {
    r.input = el('textarea.input', { rows: 2, placeholder: t('What does the picture show?') });
    r.input.value = r.alt; r.input.disabled = r.dec;
    r.check = checkboxEl('Decoration', r.dec, v => { r.input.disabled = v; });
    return el('div.alt-row', el('img', { src: doc.urlFor(r.path), alt: '' }), el('div', el('span.muted', r.ch.title), r.input, r.check));
  }));
  const ok = await dialog({ title: 'Picture descriptions', width: 560, body, buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] });
  if (!ok) return;
  doc.change('Picture descriptions', d => {
    for (const ch of new Set(rows.map(r => r.ch))) {
      const mine = rows.filter(r => r.ch === ch);
      d.setHtml(ch.id, editHtml(d.chapter(ch.id).html, b => { b.querySelectorAll('img').forEach((img, i) => { const r = mine[i], dec = r.check.input.checked; img.setAttribute('alt', dec ? '' : r.input.value.trim()); if (dec) img.setAttribute('role', 'presentation'); else img.removeAttribute('role'); }); }));
    }
  });
}

// ─── Smaller pictures ────────────────────────────────────────────────────────

export async function shrinkTool() {
  const doc = state.active;
  if (!doc) return;
  const pics = doc.images, before = pics.reduce((s, r) => s + r.data.length, 0);
  if (!pics.length) { toast(t('This book has no pictures.')); return; }
  const LEVELS = [['light', 'Gentle', 'Up to 2400 pixels, best quality', { maxSide: 2400, quality: 0.88 }], ['medium', 'Balanced', 'Up to 1600 pixels, right for e-readers and tablets', { maxSide: 1600, quality: 0.8 }], ['strong', 'Strong', 'Up to 1000 pixels, for sending by e-mail', { maxSide: 1000, quality: 0.68 }]];
  let level = 'medium', closed = false;
  const results = {}, sizes = {};
  const list = el('div.choice-list', ...LEVELS.map(([v, title, desc]) => {
    const input = el('input', { type: 'radio', name: 'lv', value: v, checked: v === level });
    input.addEventListener('change', () => { level = v; });
    sizes[v] = el('span.choice-size', '…');
    return el('label.choice', { dataset: { v } }, input, el('div', el('strong', t(title)), el('span', t(desc))), sizes[v]);
  }));
  const work = (async () => {
    for (const [v, , , o] of LEVELS) {
      const map = new Map();
      for (const r of pics) { if (closed) return; const s = await shrinkImage(r, o); if (s) map.set(r.path, s); }
      results[v] = map;
      const after = pics.reduce((s, r) => s + (map.get(r.path)?.length || r.data.length), 0);
      sizes[v].replaceChildren(el('b', formatBytes(after)), el('em', after < before ? `−${Math.round((1 - after / before) * 100)} %` : t('no change')));
    }
  })();
  const ok = await dialog({ title: 'Make pictures smaller', width: 480, body: el('div.stack', el('div.compress-now', el('span', t('Pictures now: {n}', { n: pics.length })), el('strong', formatBytes(before))), list), buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] });
  if (!ok) { closed = true; return; }
  if (!results[level]) { const p = progress('Making pictures smaller…'); try { await work; } finally { p.done(); } }
  const map = results[level];
  if (!map.size) { toast(t('The pictures are already small enough.')); return; }
  doc.change('Make pictures smaller', d => { for (const [path, data] of map) d.resources.set(path, { ...d.resources.get(path), data }); });
  const after = doc.images.reduce((s, r) => s + r.data.length, 0);
  toast(t('Pictures: {a} → {b}', { a: formatBytes(before), b: formatBytes(after) }), { kind: 'success' });
}

// ─── Links, tables, characters ───────────────────────────────────────────────

export async function linkTool() {
  const doc = state.active, w = app.viewer.writer;
  if (!doc || !w.editable || state.mode !== 'write') return;
  w.flush();
  const info = w.info(), keep = w.saveSel();
  const cur = info.link || '';
  const inside = cur && !isExternal(cur) ? resolvePath(w.ch.path, cur) : null;
  let kind = inside ? 'book' : 'web';
  const url = el('input.input', { type: 'text', name: 'url', placeholder: 'https://', value: kind === 'web' ? cur : '', spellcheck: 'false', autocapitalize: 'off' });
  const text = el('input.input', { name: 'linktext', value: info.text || '' });
  const targets = [];
  for (const ch of doc.chapters) {
    if (ch.kind === 'cover') continue;
    const name = ch.kind === 'toc' ? t(KINDS.toc.label) : ch.title;
    targets.push([ch.path, name, null]);
    if (ch.kind !== 'toc') headingsOf(ch.html).list.slice(1).forEach(h => targets.push([`${ch.path}#${h.id}`, `\u2003${'\u2003'.repeat(Math.max(0, h.level - 2))}${h.label}`, ch.id]));
  }
  const place = el('select.input', { name: 'target', size: 9 }, ...targets.map(([v, l]) => el('option', { value: v }, l)));
  place.value = inside ? `${inside.path}${inside.frag ? `#${inside.frag}` : ''}` : targets[0]?.[0] || '';
  const web = field('Web address', url), book = field('Place in the book', place);
  const toggle = () => { web.hidden = kind !== 'web'; book.hidden = kind !== 'book'; };
  toggle();
  const body = el('div.stack', segmented([['web', 'Web address'], ['book', 'Place in the book']], kind, v => { kind = v; toggle(); }), web, book, info.collapsed && !cur ? field('Text', text) : null);
  const res = await dialog({ title: 'Link', width: 440, body, buttons: [...(cur ? [{ label: 'Remove link', value: 'remove' }, { spacer: true }] : []), { label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }] });
  if (!res) { w.focus(); return; }
  w.win.focus();
  w.restoreSel(keep);
  if (res === 'remove') { w.setLink(''); return; }
  if (kind === 'web') {
    let h = url.value.trim();
    if (!h) return;
    if (!isExternal(h)) h = /^[^\s@/]+@[^\s@]+\.\w+$/.test(h) ? `mailto:${h}` : `https://${h}`;
    if (/^(javascript|data|vbscript):/i.test(h)) return;
    w.setLink(h, text.value.trim());
    return;
  }
  if (!place.value) return;
  const [path, frag = ''] = place.value.split('#');
  const target = targets.find(x => x[0] === place.value);
  // The heading needs its id in the file before anything can point to it
  if (target?.[2]) {
    if (target[2] === w.ch.id) { const list = headingsOf(w.ch.html).list, i = list.findIndex(h => h.id === frag); const live = [...w.body.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(headingText); if (live[i] && !live[i].id) live[i].id = frag; } else doc.change('Link', d => { const c = d.chapter(target[2]); c.html = headingsOf(c.html).html; }, { source: 'writer' });
  }
  w.setLink(relativePath(w.ch.path, path, frag), text.value.trim() || (info.collapsed ? target?.[1].trim() : ''));
}

export async function tableTool() {
  const w = app.viewer.writer;
  if (!w.editable || state.mode !== 'write') return;
  const keep = w.saveSel();
  const rows = el('input.input.num', { type: 'number', min: 1, max: 100, value: 3, name: 'rows' }), cols = el('input.input.num', { type: 'number', min: 1, max: 12, value: 3, name: 'cols' });
  const head = checkboxEl('First row is a heading', true);
  const ok = await dialog({ title: 'Insert table', width: 340, body: el('div.stack', el('div.row', field('Rows', rows), field('Columns', cols)), head), buttons: [{ label: 'Cancel', value: null }, { label: 'Insert', value: true, primary: true }] });
  if (!ok) return;
  w.win.focus(); w.restoreSel(keep);
  w.insertTable(Math.max(1, Math.min(100, +rows.value || 1)), Math.max(1, Math.min(12, +cols.value || 1)), head.input.checked);
}

const CHARS = '– — … „ “ ” ‚ ‘ ’ « » ‹ › · • † ‡ § ¶ © ® ™ ° ′ ″ × ÷ ± ≈ ≠ ≤ ≥ ∞ √ ½ ¼ ¾ ¹ ² ³ € £ $ ¢ ¥ ← → ↑ ↓ ↔ ⇒ ✓ ✗ ★ ☆ ♥ ♪ ♂ ♀ ☞ ❦ ❧ ⁂ ¿ ¡ À Á Â Ã Ä Å Æ Ç È É Ê Ë Ì Í Î Ï Ñ Ò Ó Ô Õ Ö Ø Ù Ú Û Ü Ý ß à á â ã ä å æ ç è é ê ë ì í î ï ñ ò ó ô õ ö ø ù ú û ü ý ÿ Œ œ Š š Ž ž Č č Ř ř Ě ě Ů ů Ł ł Ą ą Ę ę Ś ś Ź ź Ż ż α β γ δ ε λ μ π σ φ ω Δ Σ Ω'.split(' ');
export async function charTool() {
  const w = app.viewer.writer;
  if (!w.editable || state.mode !== 'write') return;
  const keep = w.saveSel();
  let closeDlg;
  let picked = '';
  const put = c => { picked = c; closeDlg(true); };
  const special = [['\u00a0', 'Non-breaking space'], ['\u00ad', 'Soft hyphen'], ['\u202f', 'Narrow space']];
  await dialog({ title: 'Special characters', width: 520, onOpen: (b, c) => { closeDlg = c; }, buttons: [{ label: 'Close', value: null, primary: true }],
    body: el('div.stack', el('div.row.wrap', ...special.map(([c, l]) => el('button.btn.sm', { type: 'button', onclick: () => put(c) }, t(l)))), el('div.char-grid', ...CHARS.map(c => el('button', { type: 'button', onclick: () => put(c) }, c)))) });
  w.win.focus(); w.restoreSel(keep);
  if (picked) w.insertText(picked);
}

// ─── Files of the book ───────────────────────────────────────────────────────

export async function pickPictures(multiple = true) {
  const files = await pickFiles({ accept: 'image/*', multiple });
  return readPictures(files);
}
export async function readPictures(files) {
  const out = [];
  for (const f of files) { try { out.push(await readPicture(f)); } catch (err) { console.warn(err); toast(t('"{name}" is not a picture that can be read.', { name: f.name }), { kind: 'error' }); } }
  return out;
}
