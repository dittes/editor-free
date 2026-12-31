// tools.js
// Dialogs for whole-document tasks: new site from a template, new e-mail,
// Clean & Format HTML, Inline CSS, SEO & meta tags, responsive preview,
// export (static-site ZIP, single HTML, e-mail HTML) and new pages.

import { state, prefs } from './store.js';
import { el, dialog, segmented, checkboxEl, colorRow, field, formatBytes, toast, progress, download } from './ui.js';
import { selectRaw, tr, withValue, inertDocument } from './widgets.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as ops from './ops.js';
import { TEMPLATES, EMAIL_TEMPLATES, buildTemplate, buildEmail, FONT_STACKS, faviconSvg, initialsOf } from './blocks.js';
import { VIEWPORTS } from './doc.js';

let app;
export function initTools(a) { app = a; }

export const stem = name => String(name || 'website').replace(/\.(html?|zip)$/i, '');

/** Run fn with a progress overlay. fn gets a callback to report 0–1. */
export async function withProgress(label, fn) {
  const p = progress(label);
  try { return await fn(f => p.set(f)); } finally { p.done(); }
}

function debounce(fn, ms = 200) { let tm = 0; return (...a) => { clearTimeout(tm); tm = setTimeout(() => fn(...a), ms); }; }

const BRAND_COLORS = ['#ea580c', '#e11d48', '#7c3aed', '#2563eb', '#0891b2', '#059669', '#ca8a04', '#1f2328'];

/** A scaled, inert preview of an HTML document. */
function miniFrame(html, width = 1280, cls = '') {
  const f = el('iframe.mini-frame', { sandbox: 'allow-same-origin', tabindex: '-1', title: t('Preview'), 'aria-hidden': 'true', srcdoc: inertDocument(html) });
  const box = el(`div.mini-box${cls ? `.${cls}` : ''}`, f);
  const fit = () => { const w = box.clientWidth || 240; const k = w / width; f.style.width = `${width}px`; f.style.height = `${box.clientHeight / k}px`; f.style.transform = `scale(${k})`; };
  new ResizeObserver(fit).observe(box);
  return box;
}

/** HTML for previewing built data (template output) with temporary blob: URLs. */
function previewHtml(data, page = data.pages[0]) {
  const urls = {};
  for (const a of data.assets || []) urls[a.filename] = (a.url ||= URL.createObjectURL(a.blob));
  return ops.pageDocument({ ...data, css: data.css }, page, { css: 'inline', assetUrls: urls });
}

// ─── New website ──────────────────────────────────────────────────────────────

export async function newSiteTool(preset = null) {
  const o = { tpl: preset || prefs('lastTemplate') || 'saas', name: state.opts.site.name || 'My Website', primary: state.opts.site.primary || '#ea580c', font: FONT_STACKS[0][0] };
  // Until the user types a name, every template shows a sample name that fits it.
  const sample = tp => (tp.sample ? t(tp.sample) : ['portfolio', 'bio'].includes(tp.id) ? 'Alex Morgan' : 'My Website');
  let typed = !!state.opts.site.name && !TEMPLATES.some(tp => sample(tp) === state.opts.site.name);
  const nameFor = id => typed ? o.name : sample(TEMPLATES.find(x => x.id === id) || TEMPLATES[0]);
  // Some templates have a colour and font of their own; picking one in the dialog applies it to all.
  let ownColor = false, ownFont = false;
  const look = tp => ({ primary: ownColor || !tp.primary ? o.primary : tp.primary, heading: ownFont || !tp.heading ? o.font : tp.heading });
  o.name = nameFor(o.tpl);
  const nameIn = el('input.input', { value: o.name, placeholder: t('Website name') });
  const cards = el('div.tpl-grid');
  const drawCards = debounce(() => {
    cards.replaceChildren(...TEMPLATES.map(tp => {
      const data = buildTemplate(tp.id, { name: (typed ? o.name : nameFor(tp.id)) || 'My Website', ...look(tp) });
      const card = el('button.tpl-card', { type: 'button', 'aria-pressed': String(o.tpl === tp.id), dataset: { tpl: tp.id }, onclick: () => { o.tpl = tp.id; if (!typed) nameIn.value = o.name = nameFor(tp.id); showLook(); cards.querySelectorAll('.tpl-card').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.tpl === tp.id))); } },
        tp.id === 'blank' ? el('div.mini-box.blank', el('span', { html: icon('page', 30) })) : miniFrame(previewHtml(data), tp.id === 'bio' || tp.id === 'soon' ? 1000 : 1280),
        el('span.tpl-name', t(tp.name)), el('span.tpl-desc', t(tp.desc)));
      return card;
    }));
  }, 250);
  nameIn.addEventListener('input', () => { o.name = nameIn.value; typed = true; drawCards(); });
  const fontSel = selectRaw(tr(FONT_STACKS), o.font, v => { o.font = v; ownFont = true; drawCards(); });
  const colorField = el('div');
  const showLook = () => {
    const l = look(TEMPLATES.find(x => x.id === o.tpl) || TEMPLATES[0]);
    colorField.replaceChildren(field('Brand colour', colorRow(l.primary, v => { o.primary = v; ownColor = true; drawCards(); }, { palette: BRAND_COLORS })));
    fontSel.value = l.heading;
  };
  showLook();
  const body = el('div.stack',
    el('div.row.wrap.new-opts', field('Website name', nameIn), colorField, field('Heading font', fontSel)),
    cards);
  drawCards();
  const ok = await dialog({ title: 'New landing page', body, width: 880, className: 'dlg-wide', buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }] });
  if (!ok) return null;
  prefs('lastTemplate', o.tpl);
  state.opts.site.name = o.name; state.opts.site.primary = o.primary;
  const data = buildTemplate(o.tpl, { name: o.name.trim() || 'My Website', ...look(TEMPLATES.find(x => x.id === o.tpl) || TEMPLATES[0]) });
  return app.newDoc(data, o.name.trim() || t('Untitled website'));
}

/** Opens a template straight away, with its sample name and its own look. */
export function newSiteFrom(id) {
  const tp = TEMPLATES.find(x => x.id === id);
  if (!tp) return null;
  const name = tp.sample ? t(tp.sample) : ['portfolio', 'bio'].includes(id) ? 'Alex Morgan' : 'My Website';
  return app.newDoc(buildTemplate(id, { name }), name);
}

// ─── New e-mail ───────────────────────────────────────────────────────────────

export async function newEmailTool() {
  const o = { tpl: 'newsletter', name: state.opts.site.name || 'Brand', primary: state.opts.site.primary || '#ea580c' };
  const nameIn = el('input.input', { value: o.name });
  const cards = el('div.tpl-grid.three');
  const draw = debounce(() => {
    cards.replaceChildren(...EMAIL_TEMPLATES.map(tp => el('button.tpl-card', { type: 'button', 'aria-pressed': String(o.tpl === tp.id), dataset: { tpl: tp.id }, onclick: () => { o.tpl = tp.id; cards.querySelectorAll('.tpl-card').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.tpl === tp.id))); } },
      miniFrame(previewHtml(buildEmail(tp.id, { name: o.name, primary: o.primary })), 700, 'tall'), el('span.tpl-name', t(tp.name)), el('span.tpl-desc', t(tp.desc)))));
  }, 250);
  nameIn.addEventListener('input', () => { o.name = nameIn.value; draw(); });
  draw();
  const body = el('div.stack',
    el('p.dlg-hint', t('E-mails use tables so they look right in Outlook, Gmail and Apple Mail. Styles are moved into the HTML when you export.')),
    el('div.row.wrap.new-opts', field('Sender or brand name', nameIn), field('Brand colour', colorRow(o.primary, v => { o.primary = v; draw(); }, { palette: BRAND_COLORS }))),
    cards);
  const ok = await dialog({ title: 'New HTML e-mail', body, width: 760, className: 'dlg-wide', buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }] });
  if (!ok) return null;
  return app.newDoc(buildEmail(o.tpl, { name: o.name.trim() || 'Brand', primary: o.primary }), `${t(EMAIL_TEMPLATES.find(x => x.id === o.tpl).name)} – ${o.name.trim() || 'Brand'}`);
}

// ─── Clean & Format HTML ──────────────────────────────────────────────────────

const pct = (a, b) => (a ? Math.round((1 - b / a) * 100) : 0);

export async function cleanTool() {
  const doc = state.active;
  const o = { ...ops.CLEAN_DEFAULTS, ...(prefs('clean') || {}), format: 'pretty', source: doc ? 'page' : 'paste' };
  const paste = el('textarea.input.mono.paste-box', { rows: 7, placeholder: t('Paste HTML here, for example text copied from Word or Google Docs.') });
  const sizeEls = {};
  const results = {};
  const before = el('div.compress-now', el('span', t('Current size')), el('strong', '…'));
  const removedInfo = el('p.dlg-hint');
  const sourceText = () => (o.source === 'page' && doc ? doc.page.bodyHtml : paste.value);
  const compute = debounce(() => {
    const src = sourceText();
    const b = ops.byteLength(src);
    before.lastChild.textContent = formatBytes(b) + (b >= 1024 ? ` (${b.toLocaleString()} B)` : '');
    const { html, removed } = ops.cleanHtml(src, o);
    results.keep = html;
    results.pretty = `${ops.beautifyHtml(html)}\n`;
    results.min = ops.minifyHtml(html);
    for (const k of ['pretty', 'min', 'keep']) {
      const n = ops.byteLength(results[k]);
      const d = pct(b, n);
      sizeEls[k].replaceChildren(el('b', formatBytes(n)), d > 0 ? el('em', `−${d} %`) : el('span', d < 0 ? `+${-d} %` : '±0 %'));
    }
    removedInfo.textContent = removed ? t('{n} unnecessary tags and attributes will be removed.', { n: removed }) : t('No junk markup found.');
  }, 150);
  const choice = (v, title, desc) => {
    const input = el('input', { type: 'radio', name: 'fmt', value: v, checked: o.format === v });
    input.addEventListener('change', () => { o.format = v; });
    sizeEls[v] = el('span.choice-size', '…');
    return el('label.choice', { dataset: { fmt: v } }, input, el('div.grow', el('strong', t(title)), el('span', t(desc))), sizeEls[v]);
  };
  const opt = (k, label) => checkboxEl(label, o[k], v => { o[k] = v; compute(); });
  const srcPick = doc ? segmented([['page', 'This page'], ['paste', 'Pasted HTML']], o.source, v => { o.source = v; paste.hidden = v !== 'paste'; compute(); if (v === 'paste') paste.focus(); }) : null;
  paste.hidden = o.source !== 'paste';
  paste.addEventListener('input', compute);
  const body = el('div.clean-dlg',
    el('div.stack',
      srcPick ? field('Clean', srcPick) : null,
      paste,
      el('div.stack.tight',
        opt('office', 'Remove Word and Google Docs markup'),
        opt('comments', 'Remove comments'),
        opt('empty', 'Remove empty tags'),
        opt('styles', 'Remove all inline styles'),
        opt('classes', 'Remove classes and IDs'),
        opt('scripts', 'Remove scripts')),
      removedInfo),
    el('div.stack', before,
      el('div.choice-list',
        choice('pretty', 'Beautify', 'Indented and easy to read. Best for editing.'),
        choice('min', 'Minify', 'Smallest file: no indentation or comments.'),
        choice('keep', 'Clean only', 'Removes junk and keeps the layout as it is.'))));
  compute();
  const res = await dialog({ title: 'Clean & Format HTML', body, width: 760, className: 'dlg-wide', buttons: [
    { label: 'Download', value: 'download' }, { spacer: true }, { label: 'Cancel', value: null },
    { label: doc && o.source === 'page' ? 'Apply' : 'Open in editor', value: 'apply', primary: true }] });
  prefs('clean', { office: o.office, comments: o.comments, empty: o.empty, styles: o.styles, classes: o.classes, scripts: o.scripts });
  if (!res) return;
  const out = (results[o.format] ?? '').replace(/\n?$/, '\n');
  if (res === 'download') {
    const page = doc && o.source === 'page' ? { ...doc.page, bodyHtml: out } : { filename: 'clean.html', title: 'Clean HTML', bodyHtml: out };
    const html = ops.pageDocument({ ...(doc?.site || { pages: [page], css: '' }), css: doc && o.source === 'page' ? doc.css : '' }, page, { css: 'inline', pretty: o.format !== 'min' });
    download(new Blob([html], { type: 'text/html' }), doc && o.source === 'page' ? doc.page.filename : 'clean.html');
    return;
  }
  if (doc && o.source === 'page') {
    const b = ops.byteLength(doc.page.bodyHtml);
    doc.change('Clean & format HTML', () => { doc.page.bodyHtml = out; if (o.format === 'pretty') doc.css = ops.formatCss(doc.css); });
    toast(t('Cleaned: {a} → {b}.', { a: formatBytes(b), b: formatBytes(ops.byteLength(out)) }), { kind: 'success', action: { label: t('Undo'), run: () => app.undo() } });
  } else {
    if (!paste.value.trim()) { toast(t('Paste some HTML first.'), { kind: 'warn' }); return; }
    app.newDoc({ pages: [{ filename: 'index.html', title: t('Cleaned HTML'), bodyHtml: out }], css: '' }, t('Cleaned HTML'));
  }
}

// ─── Inline CSS (e-mail) ──────────────────────────────────────────────────────

export async function inlineTool() {
  const doc = state.active;
  if (!doc) return;
  const o = { keepMedia: true, removeClasses: false };
  const info = el('div.inline-info');
  const preview = el('div.inline-preview');
  let result = null;
  const compute = () => {
    result = ops.emailDocument(doc.site, doc.page, { keepMedia: o.keepMedia, assetUrls: doc.assetUrlMap() });
    if (o.removeClasses) result = ops.inlineDocument(result.html, { keepMedia: o.keepMedia, removeClasses: true });
    const plain = ops.emailDocument(doc.site, doc.page, { keepMedia: o.keepMedia });
    info.replaceChildren(
      el('div.stat', el('strong', String(result.inlined)), el('span', t('styles moved into elements'))),
      el('div.stat', el('strong', String(result.kept)), el('span', t('rules kept in <style> (hover, media queries)'))),
      el('div.stat', el('strong', formatBytes(ops.byteLength(plain.html))), el('span', t('e-mail HTML size'))));
    preview.replaceChildren(miniFrame(result.html, 700, 'tall'));
  };
  const body = el('div.split-dlg',
    el('div.stack',
      el('p.dlg-text', t('E-mail programs such as Gmail and Outlook ignore most <style> rules. Inlining copies every rule into the style attribute of the elements it applies to, and replaces CSS variables with their values.')),
      checkboxEl('Keep media queries for phones', o.keepMedia, v => { o.keepMedia = v; compute(); }),
      checkboxEl('Remove class attributes afterwards', o.removeClasses, v => { o.removeClasses = v; compute(); }),
      info),
    preview);
  compute();
  const res = await dialog({ title: 'Inline CSS for e-mail', body, width: 820, className: 'dlg-wide', buttons: [
    { label: 'Copy HTML', value: 'copy' }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Download', value: 'download' }, { label: 'Apply to page', value: 'apply', primary: true }] });
  if (!res) return;
  const final = (() => { let r = ops.emailDocument(doc.site, doc.page, { keepMedia: o.keepMedia }); if (o.removeClasses) r = ops.inlineDocument(r.html, { keepMedia: o.keepMedia, removeClasses: true }); return r; })();
  if (res === 'copy') { await copyText(final.html); return; }
  if (res === 'download') { download(new Blob([final.html], { type: 'text/html' }), `${stem(doc.page.filename)}-inlined.html`); return; }
  const parsed = ops.parseDocument(final.html);
  const kept = [...parsed.querySelectorAll('style')].map(s => s.textContent).join('\n');
  const vars = ops.rootVars(doc.css);
  doc.change('Inline CSS', () => {
    doc.page.bodyHtml = `${ops.serializeChildren(parsed.body)}\n`;
    const attrs = {};
    for (const a of parsed.body.attributes) attrs[a.name] = a.value;
    doc.page.bodyAttrs = attrs;
    // keep the theme variables so the theme panel still works for new blocks
    doc.css = `${vars.length ? `:root {\n${vars.map(v => `  ${v.name}: ${v.value};`).join('\n')}\n}\n\n` : ''}${kept.trim() ? `${kept.trim()}\n` : ''}`;
  });
  toast(t('{n} styles were moved into the HTML.', { n: final.inlined }), { kind: 'success', action: { label: t('Undo'), run: () => app.undo() } });
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast(t('Copied to the clipboard.'), { kind: 'success' }); } catch { toast(t('The clipboard is not available here. Use Download instead.'), { kind: 'warn' }); }
}
export { copyText };

// ─── SEO & meta tags ──────────────────────────────────────────────────────────

export async function seoTool() {
  const doc = state.active;
  if (!doc) return;
  const p = doc.page;
  const m = { ...p.meta };
  const o = { title: p.title, filename: p.filename, lang: doc.lang, ...m };
  const imgs = doc.assets.filter(a => a.mime.startsWith('image/'));
  const urlOf = v => { const a = v?.startsWith('assets/') && doc.assetByName(v.slice(7)); return a ? doc.assetUrl(a) : v; };
  const counter = (input, lo, hi) => {
    const c = el('span.counter');
    const upd = () => { const n = input.value.trim().length; c.textContent = t('{n} characters', { n }); c.className = `counter ${!n ? '' : n < lo || n > hi ? 'warn' : 'ok'}`; };
    input.addEventListener('input', upd); upd();
    return c;
  };
  const titleIn = el('input.input', { value: o.title });
  const descIn = withValue(el('textarea.input', { rows: 3 }), o.description || '');
  const ogTitleIn = el('input.input', { value: o.ogTitle || '', placeholder: t('Same as the page title') });
  const ogDescIn = withValue(el('textarea.input', { rows: 2, placeholder: t('Same as the description') }), o.ogDescription || '');
  const fileIn = el('input.input.mono', { value: o.filename });
  const langIn = el('input.input.mono', { value: o.lang, placeholder: 'en' });
  const assetSel = (value, onChange) => selectRaw([['', t('None')], ...imgs.map(a => [`assets/${a.filename}`, a.filename])], value, onChange);
  const ogSel = assetSel(o.ogImage, v => { o.ogImage = v; update(); });
  const favSel = assetSel(o.favicon, v => { o.favicon = v; update(); });
  favSel.setAttribute('aria-label', t('Favicon'));
  const favMake = el('button.btn.sm', { type: 'button', onclick: async () => {
    const letter = (o.title || doc.name || 'W').trim()[0]?.toUpperCase() || 'W';
    const color = ops.rootVars(doc.css).find(v => v.name === '--color-primary')?.value || '#ea580c';
    const a = await app.addAssetFile(new File([faviconSvg(letter, color)], 'favicon.svg', { type: 'image/svg+xml' }), { quiet: true });
    if (!a) return;
    imgs.push(a);
    favSel.append(el('option', { value: `assets/${a.filename}` }, a.filename));
    favSel.value = `assets/${a.filename}`; o.favicon = favSel.value;
    ogSel.append(el('option', { value: `assets/${a.filename}` }, a.filename));
    update();
  } }, t('Make one from the first letter'));
  const gTitle = el('div.g-title'), gUrl = el('div.g-url'), gDesc = el('div.g-desc'), gFav = el('img.g-fav', { alt: '' });
  const sImg = el('div.s-img'), sTitle = el('div.s-title'), sDesc = el('div.s-desc'), sHost = el('div.s-host');
  const checks = el('ul.seo-checks');
  const update = () => {
    Object.assign(o, { title: titleIn.value, description: descIn.value, ogTitle: ogTitleIn.value, ogDescription: ogDescIn.value, filename: fileIn.value, lang: langIn.value });
    const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
    gTitle.textContent = cut(o.title || t('Page title'), 60);
    gUrl.textContent = `www.example.com › ${o.filename === 'index.html' ? '' : o.filename}`;
    gDesc.textContent = cut(o.description || t('Add a description: search engines show it under the title.'), 160);
    gFav.src = o.favicon ? urlOf(o.favicon) : 'icons/icon.svg';
    gFav.style.visibility = o.favicon ? 'visible' : 'hidden';
    sImg.style.backgroundImage = o.ogImage ? `url("${urlOf(o.ogImage)}")` : '';
    sImg.classList.toggle('empty', !o.ogImage);
    sTitle.textContent = cut(o.ogTitle || o.title || t('Page title'), 70);
    sDesc.textContent = cut(o.ogDescription || o.description || '', 120);
    sHost.textContent = 'EXAMPLE.COM';
    const r = ops.seoChecks({ ...doc.site, lang: o.lang }, { ...p, title: o.title, meta: { ...m, description: o.description, ogImage: o.ogImage, favicon: o.favicon } });
    checks.replaceChildren(...r.list.map(([kind, text, params]) => el(`li.${kind}`, el('span', { html: icon(kind === 'ok' ? 'check' : 'info', 14) }), t(text, params))));
  };
  for (const i of [titleIn, descIn, ogTitleIn, ogDescIn, fileIn, langIn]) i.addEventListener('input', update);
  const body = el('div.seo-dlg',
    el('div.stack',
      el('label.field', el('span.field-label.row.spread', el('span', t('Title')), counter(titleIn, 30, 60)), titleIn),
      el('label.field', el('span.field-label.row.spread', el('span', t('Description')), counter(descIn, 120, 160)), descIn),
      el('div.row', field('File name', fileIn), field('Language', langIn)),
      el('h4.dlg-sub', t('Social sharing (Open Graph)')),
      field('Share title', ogTitleIn),
      field('Share description', ogDescIn),
      field('Share image', ogSel, 'Best size: 1200 × 630 pixels.'),
      el('h4.dlg-sub', t('Favicon')),
      el('div.row', favSel, favMake)),
    el('div.stack',
      el('h4.dlg-sub', t('Google preview')),
      el('div.g-card', el('div.g-site', gFav, gUrl), gTitle, gDesc),
      el('h4.dlg-sub', t('Social media preview')),
      el('div.s-card', sImg, el('div.s-body', sHost, sTitle, sDesc)),
      el('h4.dlg-sub', t('Checks')),
      checks));
  update();
  const ok = await dialog({ title: 'SEO & meta tags', body, width: 900, className: 'dlg-wide', buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }] });
  if (!ok) return;
  update();
  doc.change('Edit SEO settings', () => {
    const pg = doc.pageById(p.id);
    pg.title = o.title.trim();
    pg.meta = { ...pg.meta, description: o.description.trim(), ogTitle: o.ogTitle.trim(), ogDescription: o.ogDescription.trim(), ogImage: o.ogImage || '', favicon: o.favicon || '' };
    doc.lang = o.lang.trim() || 'en';
  });
  if (o.filename.trim() !== p.filename) app.actions.renamePageTo(p.id, o.filename);
  toast(t('SEO settings saved.'), { kind: 'success', timeout: 1800 });
}

// ─── Responsive preview: every size side by side ──────────────────────────────

export function responsiveTool() {
  const doc = state.active;
  if (!doc) return;
  app.viewer.finishEditing();
  let pageId = doc.activePageId;
  const frames = el('div.rp-frames');
  const pageSel = selectRaw(doc.pages.map(p => [p.id, p.filename]), pageId, v => { pageId = v; draw(); });
  const close = () => { panel.remove(); removeEventListener('keydown', onKey, true); removeEventListener('resize', fit); };
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  const sizes = [['desktop', 'Desktop', 'desktop'], ['tablet', 'Tablet', 'tablet'], ['mobile', 'Mobile', 'phone']];
  const fit = () => {
    const H = frames.clientHeight - 40;
    const W = frames.clientWidth - 48;
    const mobile = document.body.classList.contains('mobile');
    const total = sizes.reduce((n, [k]) => n + VIEWPORTS[k], 0);
    const k = mobile ? Math.min(1, (W) / VIEWPORTS.desktop) : Math.min(1, (W - 40) / total);
    for (const box of frames.children) {
      const vw = VIEWPORTS[box.dataset.vp];
      const kk = mobile ? Math.min(1, W / vw) : k;
      const f = box.querySelector('iframe');
      const h = mobile ? 560 : H - 30;
      f.style.width = `${vw}px`; f.style.height = `${h / kk}px`; f.style.transform = `scale(${kk})`;
      box.querySelector('.rp-device').style.width = `${vw * kk}px`;
      box.querySelector('.rp-device').style.height = `${h}px`;
    }
  };
  const draw = () => {
    const page = doc.pageById(pageId);
    const html = ops.pageDocument(doc.site, page, { css: 'inline', assetUrls: doc.assetUrlMap() });
    frames.replaceChildren(...sizes.map(([k, label, ic]) => el('div.rp-col', { dataset: { vp: k } },
      el('div.rp-label', el('span', { html: icon(ic, 14) }), `${t(label)} · ${VIEWPORTS[k]} px`),
      el('div.rp-device', el('iframe', { sandbox: 'allow-same-origin', title: t(label), srcdoc: inertDocument(html) })))));
    requestAnimationFrame(fit);
  };
  const panel = el('div.rp', { role: 'dialog', 'aria-label': t('Responsive preview') },
    el('div.rp-head', el('span', { html: icon('responsive', 18) }), el('strong', t('Responsive preview')), doc.pages.length > 1 ? pageSel : null, el('div.grow'),
      el('button.btn', { onclick: close }, t('Close'))),
    frames);
  document.body.append(panel);
  addEventListener('keydown', onKey, true);
  addEventListener('resize', fit);
  draw();
}

// ─── Export ───────────────────────────────────────────────────────────────────

export async function exportTool(preset = null) {
  const doc = state.active;
  if (!doc) return;
  app.viewer.finishEditing();
  app.viewer.flushCode();
  const saved = prefs('export') || {};
  const email = doc.kind === 'email';
  const o = { format: preset || (email ? 'email' : saved.format || 'zip'), pretty: saved.pretty ?? true, pageId: doc.activePageId };
  const sizeEls = {};
  const results = {};
  let token = 0;
  const compute = debounce(async () => {
    const my = ++token;
    for (const k of Object.keys(sizeEls)) sizeEls[k].textContent = t('Calculating…');
    const page = doc.pageById(o.pageId);
    const zip = await ops.exportZip(doc.site, { pretty: o.pretty });
    if (my !== token) return;
    results.zip = zip;
    results.single = await ops.exportSingle(doc.site, page, { pretty: o.pretty });
    if (my !== token) return;
    results.email = ops.emailDocument(doc.site, page, { pretty: o.pretty }).html;
    const show = (k, bytes) => { if (sizeEls[k]) sizeEls[k].replaceChildren(el('b', formatBytes(bytes)), el('span', bytes >= 1024 ? `${bytes.toLocaleString()} B` : '')); };
    show('zip', zip.length);
    show('single', ops.byteLength(results.single));
    show('email', ops.byteLength(results.email));
  }, 120);
  const fileCount = doc.pages.length + (doc.css.trim() ? 1 : 0) + doc.assets.length;
  const choice = (v, ic, title, desc) => {
    const input = el('input', { type: 'radio', name: 'exp', value: v, checked: o.format === v });
    input.addEventListener('change', () => { o.format = v; pageRow.hidden = v === 'zip' || doc.pages.length < 2; });
    sizeEls[v] = el('span.choice-size', '…');
    return el('label.choice', { dataset: { exp: v } }, input, el('span.choice-ic', { html: icon(ic, 22) }), el('div.grow', el('strong', t(title)), el('span', desc)), sizeEls[v]);
  };
  const pageRow = field('Page', selectRaw(doc.pages.map(p => [p.id, p.filename]), o.pageId, v => { o.pageId = v; compute(); }));
  pageRow.hidden = o.format === 'zip' || doc.pages.length < 2;
  const body = el('div.stack',
    el('div.choice-list',
      email ? null : choice('zip', 'zip', 'Static site ZIP', t('{n} files: {pages}, styles.css and the assets folder. Upload it to any web host, such as Netlify, GitHub Pages or your own server.', { n: fileCount, pages: doc.pages.map(p => p.filename).join(', ') })),
      choice('single', 'html', 'Single HTML file', t('One self-contained file: styles inside, images embedded. Easy to e-mail or archive.')),
      choice('email', 'email', 'E-mail HTML', t('CSS inlined into every element, for newsletters and e-mail programs.'))),
    pageRow,
    field('Code style', segmented([['pretty', 'Readable (beautified)'], ['min', 'Smallest (minified)']], o.pretty ? 'pretty' : 'min', v => { o.pretty = v === 'pretty'; compute(); })),
    el('p.dlg-hint', t('The export contains only your page: no editor code, no tracking and no outside requests.')));
  compute();
  const res = await dialog({ title: 'Export', body, width: 600, buttons: [{ label: 'Copy HTML', value: 'copy' }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Download', value: 'download', primary: true }] });
  if (!res) return;
  prefs('export', { format: o.format === 'email' && !email ? saved.format || 'zip' : o.format, pretty: o.pretty });
  const page = doc.pageById(o.pageId);
  const out = await withProgress('Preparing download…', async () => {
    if (o.format === 'zip') return { data: await ops.exportZip(doc.site, { pretty: o.pretty }), name: `${ops.slugify(stem(doc.name))}.zip`, mime: 'application/zip' };
    if (o.format === 'single') return { data: await ops.exportSingle(doc.site, page, { pretty: o.pretty }), name: page.filename, mime: 'text/html' };
    return { data: ops.emailDocument(doc.site, page, { pretty: o.pretty }).html, name: email ? page.filename : `${stem(page.filename)}-email.html`, mime: 'text/html' };
  });
  if (res === 'copy') {
    if (o.format === 'zip') await copyText(ops.pageDocument(doc.site, page, { css: 'inline', pretty: o.pretty }));
    else await copyText(out.data);
    return;
  }
  await app.saveFile(typeof out.data === 'string' ? new TextEncoder().encode(out.data) : out.data, out.name, out.mime);
}

// ─── New page ─────────────────────────────────────────────────────────────────

export async function newPageTool() {
  const doc = state.active;
  if (!doc) return null;
  const nameIn = el('input.input', { value: '', placeholder: t('About us') });
  const o = { copy: true };
  const body = el('div.stack',
    field('Page name', nameIn, 'The file name is made from it, for example about-us.html.'),
    checkboxEl('Copy the header and footer of the current page', o.copy, v => { o.copy = v; }));
  const ok = await dialog({ title: 'New page', body, buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }], validate: () => nameIn.value.trim() || (nameIn.focus(), false) });
  if (!ok) return null;
  return app.actions.addPageNamed(nameIn.value.trim(), o.copy);
}

void initialsOf;
