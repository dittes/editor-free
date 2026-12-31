// tools.js
// Dialogs: new document, link, table, special characters, comments, styles, endnotes, cropping,
// page numbers and exporting.

import { state, prefs } from './store.js';
import { el, dialog, promptDialog, field, selectEl, checkboxEl, colorRow, progress, toast, nextFrame } from './ui.js';
import { t } from './i18n.js';
import { DESIGNS, stylesCss, resolve, styleLabel, findStyle } from './styles.js';
import { TEMPLATES, makeDoc, pageLine } from './templates.js';
import { MENU_FONTS } from './fonts.js';
import { cssRun, cssPara, ppOf, rpOf } from './props.js';
import { fromHtml, hydrate, isRun, renderPara, tidy } from './model.js';
import { blocksToText, toText, toHtmlPage, toMarkdown } from './exporters.js';
import { exportPdf } from './pdf.js';
import { updateToc } from './toc.js';
import { insertTable } from './tables.js';
import { fflate } from './lib.js';
import { COLORS, LINES } from './inspector.js';

let app = null, ed = null;
export function initTools(a) { app = a; ed = a.editor; }
export const stem = name => name.replace(/\.[^./\\]{1,8}$/, '') || name;

// ─── New document ─────────────────────────────────────────────────────────────

export function createNew(opts = {}) {
  const doc = makeDoc(opts.template || 'blank', opts), author = prefs('author');
  if (author) doc.meta = { ...doc.meta, author };
  doc.saved = doc.snapshot();
  app.addDoc(doc);
  doc.ready = ed.job.then(() => {
    if (state.active !== doc) return;
    if (ed.flow.querySelector('.toc')) { updateToc(ed); doc.undoStack = []; doc.markSaved(); }
    if (!opts.quiet) ed.select({ p: ed.allParas()[0], o: 0 });
  });
  return doc;
}
let previews = 0;
function preview(id, design) {
  const doc = makeDoc(id, { design }), cls = `tp${++previews}`, box = el(`div.doc.${cls}`, fromHtml(doc.html));
  hydrate(box, doc);
  const { w, h, mt, ml, mr } = doc.sections[0], pic = 104;
  Object.assign(box.style, w > h ? { width: `${w}pt`, padding: `${mt}pt ${mr}pt 0 ${ml}pt`, transform: `scale(${pic / (w * 96 / 72)})` } : {});
  return el('div.tpl-pic', w > h ? { style: { height: `${Math.round(pic * h / w)}px` } } : {}, el('style', stylesCss(doc, `.${cls}`)), box);
}
export function newTool({ template = 'blank' } = {}) {
  let cur = template, design = '';
  const grid = el('div.tpl-grid', { role: 'group', 'aria-label': t('New document') });
  const draw = () => grid.replaceChildren(...TEMPLATES.map(([id, label]) => el('button.tpl', { type: 'button', dataset: { template: id }, 'aria-pressed': String(id === cur), onclick: e => { cur = id; grid.querySelectorAll('.tpl').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); }, ondblclick: e => e.currentTarget.closest('.dialog').querySelector('.dlg-footer .primary').click() }, preview(id, design || undefined), el('span', t(label)))));
  draw();
  const look = selectEl([['', 'As in the template'], ...Object.entries(DESIGNS).map(([id, d]) => [id, d.label])], '', v => { design = v; draw(); });
  return dialog({
    title: 'New document', width: 660, body: el('div.dlg-stack', grid, field('Design', look)),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }],
    onOpen: box => box.querySelector(`[data-template="${cur}"]`)?.focus(),
  }).then(ok => (ok ? createNew({ template: cur, design: design || undefined }) : null));
}

// ─── Text ─────────────────────────────────────────────────────────────────────

export const cleanUrl = u => { u = u.trim(); if (!u || /^(#|[a-z][a-z\d+.-]*:)/i.test(u)) return /^(javascript|data|vbscript|file):/i.test(u) ? '' : u; return /^[^\s@/]+@[^\s@/]+\.[a-z]{2,}$/i.test(u) ? `mailto:${u}` : `https://${u}`; };
export async function linkTool() {
  const sel = ed.selection(), cur = ed.linkAt(sel.a), one = cur || sel.a.p === sel.b.p;
  const text = cur ? cur.text : one ? sel.a.p === sel.b.p ? blocksText(sel) : '' : '';
  const url = el('input.input', { type: 'text', value: cur?.url || '', placeholder: 'https://', autofocus: true, spellcheck: 'false' }), words = el('input.input', { type: 'text', value: text });
  const res = await dialog({
    title: cur ? 'Edit link' : 'Insert link', width: 460, body: el('div.dlg-stack', field('Address', url, 'Web address or e-mail'), one ? field('Text', words) : null),
    buttons: [...(cur ? [{ label: 'Remove link', value: 'remove' }, { spacer: true }] : []), { label: 'Cancel', value: null }, { label: 'OK', value: true, primary: true }],
    validate: v => { if (v === 'remove' || cleanUrl(url.value)) return true; url.focus(); toast(t('Enter a web address.'), { kind: 'warn' }); return false; },
  });
  if (res === 'remove') ed.setLink('');
  else if (res) { const u = cleanUrl(url.value); ed.setLink(u, one ? words.value || u.replace(/^mailto:/, '') : undefined); }
}
const blocksText = sel => (sel.collapsed ? '' : blocksToText(ed.doc, ed.fragment(sel)).trim());

export function tableTool() {
  const grid = el('div.size-grid'), label = el('div.size-label', '3 × 3'), head = checkboxEl('First row is a header', true, () => {});
  const rows = el('input.input', { type: 'number', min: 1, max: 200, value: 3 }), cols = el('input.input', { type: 'number', min: 1, max: 40, value: 3 });
  const paint = (r, c) => { [...grid.children].forEach((n, i) => n.classList.toggle('on', Math.floor(i / 10) < r && i % 10 < c)); label.textContent = `${r} × ${c}`; };
  for (let i = 0; i < 80; i++) { const r = Math.floor(i / 10) + 1, c = i % 10 + 1; grid.append(el('i', { onpointerenter: () => paint(r, c), onclick: () => { rows.value = r; cols.value = c; grid.closest('.dialog').querySelector('.dlg-footer .primary').click(); } })); }
  const typed = () => paint(+rows.value || 1, +cols.value || 1);
  grid.addEventListener('pointerleave', typed); rows.addEventListener('input', typed); cols.addEventListener('input', typed); paint(3, 3);
  return dialog({ title: 'Insert table', width: 340, body: el('div.dlg-stack', el('div', grid, label), el('div.dlg-cols', field('Rows', rows), field('Columns', cols)), head) })
    .then(ok => { if (ok) insertTable(ed, Math.max(1, Math.min(200, +rows.value || 3)), Math.max(1, Math.min(40, +cols.value || 3)), { head: head.input.checked }); });
}

const CHARS = [
  ['Punctuation', '– — … · • „ “ ” ‚ ‘ ’ « » ‹ › ¡ ¿ § ¶ † ‡ ° ′ ″ © ® ™ №'],
  ['Currency and numbers', '€ £ ¥ ¢ $ ¤ % ‰ ½ ¼ ¾ ⅓ ⅔ ¹ ² ³ ⁴ ª º'],
  ['Mathematics', '+ − × ÷ ± = ≠ ≈ < > ≤ ≥ ∞ √ ∑ ∏ ∫ ∂ ∆ π µ Ω ∅ ∈ ∩ ∪ ⊂ ⊃ ¬ ∧ ∨ ∀ ∃'],
  ['Arrows and shapes', '← → ↑ ↓ ↔ ↕ ⇐ ⇒ ⇔ ■ □ ▪ ▲ ▼ ◆ ● ○ ★ ☆ ✓ ✗ ☐ ☑ ♥ ♦ ♣ ♠ ♪'],
  ['Letters', 'Ä Ö Ü ä ö ü ß ẞ À Á Â Ã Å Æ Ç È É Ê Ë Ì Í Î Ï Ñ Ò Ó Ô Õ Ø Œ Š Ž Ł Ś Ź Ż Č Ř Ě Ů Ý à á â ã å æ ç è é ê ë ì í î ï ñ ò ó ô õ ø œ š ž ł ś ź ż č ř ě ů ý'],
  ['Greek', 'Α Β Γ Δ Ε Ζ Η Θ Λ Ξ Π Σ Φ Ψ Ω α β γ δ ε ζ η θ ι κ λ μ ν ξ ο π ρ σ τ υ φ χ ψ ω'],
];
export function charTool() {
  const add = c => ed.insertText(c), spaces = [['Non-breaking space', '\u00a0'], ['Non-breaking hyphen', '\u2011'], ['Soft hyphen', '\u00ad']];
  return dialog({
    title: 'Special characters', width: 520, buttons: [{ label: 'Close', value: true, primary: true }],
    body: el('div.dlg-stack', { style: { maxHeight: '56vh', overflow: 'auto' } }, ...CHARS.map(([name, list]) => el('div', el('div.field-label', t(name)), el('div.char-grid', ...list.split(' ').map(c => el('button', { type: 'button', onclick: () => add(c) }, c))))),
      el('div.row', ...spaces.map(([l, c]) => el('button.btn.sm', { type: 'button', onclick: () => add(c) }, t(l))))),
  });
}

async function textDialog(title, label, value = '', { ok = 'OK', rows = 4 } = {}) {
  const area = el('textarea.input', { rows, autofocus: true }); area.value = value;
  const res = await dialog({ title, width: 460, body: field(label, area), buttons: [{ label: 'Cancel', value: null }, { label: ok, value: true, primary: true }], onOpen: box => area.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) box.querySelector('.dlg-footer .primary').click(); }) });
  return res ? area.value : null;
}
export async function commentTool() {
  if (ed.selection().root !== ed.flow) { toast(t('Comments can only be added to the main text.'), { kind: 'warn' }); return; }
  const text = (await textDialog('Add comment', 'Comment', '', { ok: 'Add' }))?.trim();
  if (text) app.actions.withName(() => { const id = ed.addComment(text); app.actions.side('review'); app.sidebar.current = id; });
}
export async function endnoteTool(id) {
  const n = ed.doc.notes[id];
  if (!n) return;
  const old = [...fromHtml(n.html).querySelectorAll('p')].map(p => p.textContent).join('\n'), text = await textDialog('Endnote', 'Text of the note', old);
  if (text !== null && text !== old) ed.setNote(id, text);
}
export const askName = () => promptDialog('Your name', 'Name shown on comments and changes', prefs('author') || '');

// ─── Styles ───────────────────────────────────────────────────────────────────

const LOOK = ['font', 'size', 'b', 'i', 'u', 'strike', 'color', 'hl', 'sc', 'caps', 'sp'], PARA = ['al', 'ls', 'lx', 'lm', 'sb', 'sa', 'il', 'ir', 'fi', 'shd', 'bd', 'kn', 'kl', 'pb'];
const pickKeys = (o, keys) => Object.fromEntries(keys.filter(k => o?.[k] !== undefined && o[k] !== '').map(k => [k, o[k]]));
const put = (d, id, s) => { d.styles = { ...d.styles, map: { ...d.styles.map, [id]: s } }; };
/** What the text at the cursor looks like beyond its style. */
function direct() {
  const sel = ed.selection(), p = sel.a.p, run = [...p.children].find(isRun);
  return { p, rp: pickKeys({ ...ppOf(p).rp, ...(run ? rpOf(run) : {}) }, LOOK), pp: pickKeys(ppOf(p), PARA) };
}
function applyClean(d, id) {
  for (const p of ed.paras()) { const pp = ppOf(p); p.dataset.s = id; const keep = pickKeys(pp, ['num', 'x']); if (Object.keys(keep).length) p.dataset.p = JSON.stringify(keep); else delete p.dataset.p; for (const r of [...p.children].filter(isRun)) { const rp = rpOf(r); for (const k of LOOK) delete rp[k]; r.dataset.r = JSON.stringify(rp); } renderPara(p, d); tidy(p, d); }
}
export async function newStyleTool() {
  const name = (await promptDialog('New style', 'Name of the style', ''))?.trim();
  if (!name) return;
  const map = ed.doc.styles.map;
  if (Object.values(map).some(s => s.name.toLowerCase() === name.toLowerCase())) { toast(t('There is already a style with this name.'), { kind: 'warn' }); return; }
  let id = name.normalize('NFD').replace(/[^A-Za-z0-9]/g, '') || 'Style'; const base = id; for (let i = 2; map[id]; i++) id = base + i;
  const { p, rp, pp } = direct();
  ed.edit('New style', d => { put(d, id, { id, type: 'paragraph', name, base: p.dataset.s || d.styles.normal, next: '', q: true, custom: true, pp, rp, mod: true }); applyClean(d, id); });
}
export function styleFromSelection(id) {
  const { rp, pp } = direct(), now = ed.info();
  ed.edit('Change style', d => { const s = d.styles.map[id], same = ed.selection().a.p.dataset.s === id; put(d, id, { ...s, rp: { ...s.rp, ...(same ? rp : pickKeys(now.rp, LOOK)) }, pp: { ...s.pp, ...pp }, mod: true }); applyClean(d, id); });
}
export function deleteStyle(id) {
  ed.edit('Delete style', d => {
    const s = d.styles.map[id], to = s.base && d.styles.map[s.base] ? s.base : d.styles.normal, map = { ...d.styles.map }; delete map[id];
    for (const k of Object.keys(map)) if (map[k].base === id || map[k].next === id) map[k] = { ...map[k], base: map[k].base === id ? to : map[k].base, next: map[k].next === id ? '' : map[k].next, mod: true };
    d.styles = { ...d.styles, map };
    for (const p of ed.stage.querySelectorAll('p')) if (p.dataset.s === id) p.dataset.s = to;
  });
}
export async function editStyleTool(id) {
  const { doc } = ed, s = doc.styles.map[id], r = resolve(doc.styles, id, { defaults: true }), rp = {}, pp = {}, now = { ...r.rp }, par = { ...r.pp };
  const prev = el('div.style-prev'), show = () => { prev.style.cssText = `${cssRun(now)};${cssPara({ ...par, il: 0, ir: 0, fi: 0, sb: 0, sa: 0 })};color:${now.color && now.color !== 'auto' ? now.color : '#000'}`; };
  prev.textContent = t('This is how the text looks with this style.');
  const R = (k, v) => { rp[k] = v; now[k] = v; show(); }, G = (k, v) => { pp[k] = v; par[k] = v; show(); };
  const num = (v, fn, o = {}) => { const n = el('input.input', { type: 'number', value: Math.round((v || 0) * 100) / 100, min: 0, max: 400, step: 1, ...o }); n.addEventListener('input', () => { const x = parseFloat(n.value); if (Number.isFinite(x)) fn(x); }); return n; };
  const ls = LINES.find(x => Math.abs(x[0] - (r.pp.ls || 1)) < 0.005)?.[0] || '';
  show();
  const body = el('div.dlg-stack', prev, el('div.dlg-cols',
    field('Font', selectEl([...new Set([r.rp.font, ...MENU_FONTS])].filter(Boolean).map(f => [f, f]), r.rp.font, v => R('font', v))), field('Size', num(r.rp.size, v => v > 0 && R('size', v), { min: 1, step: 0.5 })),
    field('Alignment', selectEl([['left', 'Left'], ['center', 'Centred'], ['right', 'Right'], ['justify', 'Justified']], r.pp.al || 'left', v => G('al', v))), field('Line spacing', selectEl([...LINES, ...(ls ? [] : [['', 'As before']])], ls, v => { if (v) { par.lx = par.lm = undefined; pp.lx = pp.lm = undefined; G('ls', +v); } })),
    field('Space before', num(r.pp.sb, v => G('sb', v))), field('Space after', num(r.pp.sa, v => G('sa', v)))),
  el('div.row', checkboxEl('Bold', !!r.rp.b, v => R('b', v ? 1 : 0)), checkboxEl('Italic', !!r.rp.i, v => R('i', v ? 1 : 0)), checkboxEl('Underline', !!r.rp.u && r.rp.u !== 'none', v => R('u', v ? 'single' : 'none')), checkboxEl('Keep with next paragraph', !!r.pp.kn, v => G('kn', v ? 1 : 0))),
  el('div', el('div.field-label', t('Text colour')), colorRow(r.rp.color, v => R('color', v || 'auto'), { palette: COLORS, allowNone: true })));
  const ok = await dialog({ title: t('Edit style "{name}"', { name: styleLabel(s) }), width: 520, body });
  if (ok && (Object.keys(rp).length || Object.keys(pp).length)) ed.edit('Change style', d => { const o = d.styles.map[id]; const clean = x => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)); put(d, id, { ...o, rp: clean({ ...o.rp, ...rp }), pp: clean({ ...o.pp, ...pp }), mod: true }); });
}

// ─── Page numbers ─────────────────────────────────────────────────────────────

export function pageNumbers(kind, al, where = 'ftr') {
  ed.leaveHf(); ed.flush();
  const { doc } = ed, name = where === 'ftr' ? 'footer' : 'header';
  doc.change('Page numbers', d => {
    const st = d.useStyle(where === 'ftr' ? 'Footer' : 'Header'), line = pageLine(kind, al).replace('data-s="Footer"', `data-s="${st}"`), parts = { ...d.parts }, done = new Set();
    if (!d.sections[0][where].default) { let n = 1; while (parts[`word/${name}${n}.xml`] || d.origin?.files[`word/${name}${n}.xml`]) n++; const k = `word/${name}${n}.xml`; parts[k] = { html: '' }; d.setSection(d.sections[0].id, { [where]: { ...d.sections[0][where], default: k } }); }
    for (const s of d.sections) for (const type of ['default', ...(d.evenOdd ? ['even'] : [])]) {
      const k = s[where][type];
      if (!k || done.has(k)) continue;
      done.add(k);
      const ps = [...fromHtml(parts[k]?.html || '').children].filter(n => n.localName !== 'p' || n.textContent.trim() || n.querySelector('img, [data-k]')).filter(n => !isNumberLine(n));
      parts[k] = { ...parts[k], html: ps.map(n => n.outerHTML).join('') + line, mod: true };
    }
    d.parts = parts;
  });
}
const isNumberLine = n => n.localName === 'p' && [...n.querySelectorAll('[data-a="fld"]')].some(f => /"i":"\s*PAGE/.test(f.dataset.f)) && n.textContent.trim().length < 30;
export function removePageNumbers() {
  ed.leaveHf();
  ed.doc.change('Page numbers', d => { d.parts = Object.fromEntries(Object.entries(d.parts).map(([k, p]) => { const f = [...fromHtml(p.html).children], left = f.filter(n => !isNumberLine(n)); return [k, left.length === f.length ? p : { ...p, html: left.map(n => n.outerHTML).join('') || '<p></p>', mod: true }]; })); });
}

// ─── Pictures ─────────────────────────────────────────────────────────────────

export async function cropTool(img) {
  const { doc } = ed, m = doc.media.get(img.m);
  if (!m) return;
  const url = URL.createObjectURL(new Blob([m.data], { type: m.mime })), [l, tp, r, b] = img.cr || [0, 0, 0, 0], box = { l, t: tp, r: 1 - r, b: 1 - b };
  const frame = el('i', ...['nw', 'ne', 'sw', 'se'].map(h => el('b', { dataset: { h } }))), pic = el('img', { src: url, alt: '' }), wrap = el('div.crop-box', pic, frame);
  const show = () => { Object.assign(frame.style, { left: `${box.l * 100}%`, top: `${box.t * 100}%`, width: `${(box.r - box.l) * 100}%`, height: `${(box.b - box.t) * 100}%`, boxSizing: 'border-box' }); };
  show();
  frame.addEventListener('pointerdown', e => {
    e.preventDefault(); frame.setPointerCapture(e.pointerId);
    const h = e.target.dataset.h || '', w = wrap.getBoundingClientRect(), s = { ...box }, at = v => Math.max(0, Math.min(1, v));
    const mv = ev => {
      const dx = (ev.clientX - e.clientX) / w.width, dy = (ev.clientY - e.clientY) / w.height;
      if (!h) { const x = Math.max(-s.l, Math.min(1 - s.r, dx)), y = Math.max(-s.t, Math.min(1 - s.b, dy)); Object.assign(box, { l: s.l + x, r: s.r + x, t: s.t + y, b: s.b + y }); } else {
        if (h.includes('w')) box.l = Math.min(at(s.l + dx), s.r - 0.03); if (h.includes('e')) box.r = Math.max(at(s.r + dx), s.l + 0.03);
        if (h.includes('n')) box.t = Math.min(at(s.t + dy), s.b - 0.03); if (h.includes('s')) box.b = Math.max(at(s.b + dy), s.t + 0.03);
      }
      show();
    };
    const up = () => { frame.removeEventListener('pointermove', mv); frame.removeEventListener('pointerup', up); };
    frame.addEventListener('pointermove', mv); frame.addEventListener('pointerup', up);
  });
  const res = await dialog({ title: 'Crop picture', width: 620, body: el('div.crop-wrap', wrap), buttons: [{ label: 'Whole picture', value: 'all' }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Crop', value: true, primary: true }] });
  URL.revokeObjectURL(url);
  if (!res) return;
  const all = res === 'all', cr = all ? undefined : [box.l, box.t, 1 - box.r, 1 - box.b].map(x => Math.round(x * 1e4) / 1e4), full = { w: img.w / (1 - l - r), h: img.h / (1 - tp - b) }, none = all || cr.every(x => x < 0.001);
  if (!none) await doc.prepareCrop(img.m, cr);
  ed.updateImage({ cr: none ? undefined : cr, w: Math.round(full.w * (none ? 1 : box.r - box.l) * 10) / 10, h: Math.round(full.h * (none ? 1 : box.b - box.t) * 10) / 10 }, 'Crop picture');
}

// ─── Exporting ────────────────────────────────────────────────────────────────

/** Page numbers in the table of contents are brought up to date before a changed document leaves the app. */
export function freshToc() { if (ed.doc?.dirty && ed.flow.querySelector('.toc')) updateToc(ed); }
export async function pdfBytes() { await ed.job; ed.flush(); freshToc(); return exportPdf(ed); }

export const FORMATS = { pdf: ['PDF', 'application/pdf'], html: ['Web page (HTML)', 'text/html'], md: ['Markdown', 'text/markdown'], txt: ['Plain text', 'text/plain'] };
export async function buildExport(fmt) {
  const { doc } = ed, name = stem(doc.name);
  ed.flush();
  if (fmt === 'pdf') return { data: await pdfBytes(), name: `${name}.pdf`, mime: FORMATS.pdf[1] };
  if (fmt === 'html') return { data: new TextEncoder().encode(toHtmlPage(doc)), name: `${name}.html`, mime: FORMATS.html[1] };
  if (fmt === 'txt') return { data: new TextEncoder().encode(toText(doc)), name: `${name}.txt`, mime: FORMATS.txt[1] };
  const { text, images } = toMarkdown(doc);
  if (!images.length) return { data: new TextEncoder().encode(text), name: `${name}.md`, mime: FORMATS.md[1] };
  const { zipSync, strToU8 } = await fflate();
  return { data: zipSync({ [`${name}.md`]: strToU8(text), ...Object.fromEntries(images.map(i => [i.name, [i.data, { level: 0 }]])) }), name: `${name}.zip`, mime: 'application/zip', zipped: true };
}
export async function exportAs(fmt) {
  if (!state.active) return;
  const p = fmt === 'pdf' ? progress('Creating PDF…') : null;
  let out = null;
  try { if (p) await nextFrame(); out = await buildExport(fmt); } catch (err) { console.error(err); toast(t('The export failed: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); } finally { p?.done(); }
  if (out && (await app.saveFile(out.data, out.name, out.mime)) !== false && out.zipped) toast(t('The document has pictures, so it was saved as a ZIP with the text and the pictures.'), { timeout: 6000 });
}
export function exportTool() {
  let fmt = prefs('exportFormat') || 'pdf';
  const about = { pdf: 'Looks the same everywhere; for sending and printing', html: 'One file with all pictures for the web', md: 'For notes, wikis and GitHub', txt: 'Only the text' };
  const list = el('div.dlg-stack', ...Object.entries(FORMATS).map(([k, [label]]) => { const r = el('input', { type: 'radio', name: 'fmt', value: k, checked: k === fmt, onchange: () => { fmt = k; } }); return el('label.check', r, el('span', el('strong', t(label)), ' · ', t(about[k]))); }));
  return dialog({ title: 'Export', width: 480, body: list, buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] }).then(ok => { if (ok) { prefs('exportFormat', fmt); return exportAs(fmt); } return null; });
}
void findStyle;
