// tools.js
// Dialogs: export, text to diagram and the template picker.

import { state, prefs } from './store.js';
import { el, dialog, field, segmented, checkboxEl, selectEl, slider, toast, progress, formatBytes, canWebp } from './ui.js';
import { t } from './i18n.js';
import { buildScene, boundsOf, sceneSVG, sceneCanvas, scenePDF } from './scene.js';
import { subtree } from './tree.js';
import { csvToData, mermaidToData, outlineToData, dataToMermaid, dataToOutline, writeDrawio } from './formats.js';
import { templateCards } from './sidebar.js';

let app = null;
export const initTools = a => { app = a; };
export const stem = name => String(name || t('Diagram')).replace(/\.(svg|drawio|xml|mmd|md|csv|txt)$/i, '') || 'diagram';

/** The scene to export: everything, or the selection with its connectors. */
export function exportScene(doc, onlySelection) {
  const full = buildScene(doc.data, { growthOf: null });
  if (!onlySelection) return full;
  const ids = new Set(state.selection);
  for (const id of [...ids]) if (full.ctx.byId.has(id)) subtree(id, full.ctx).forEach(k => ids.add(k));
  for (const e of doc.edges) if (ids.has(e.a.id) && ids.has(e.b.id)) ids.add(e.id);
  const scene = buildScene(doc.data, { ids });
  scene.bounds = boundsOf(scene.items);
  return scene;
}

const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf' };

/** One export as { bytes, width, height }. */
export async function render(doc, o) {
  const scene = exportScene(doc, o.selection);
  const pad = o.padding ?? 20, bg = o.format === 'jpg' ? true : o.background;
  const width = Math.ceil(scene.bounds.w + 2 * pad), height = Math.ceil(scene.bounds.h + 2 * pad);
  if (o.format === 'svg') return { bytes: new TextEncoder().encode(await sceneSVG(scene, { padding: pad, background: bg, text: o.text || 'embed', title: stem(doc.name) })), width, height };
  if (o.format === 'pdf') return { bytes: await scenePDF(scene, { padding: pad, background: bg, page: o.page || 'fit', title: stem(doc.name) }), width, height };
  // Browsers refuse very large canvases: stay below 16 000 px per side and 120 megapixels
  const scale = Math.min(o.scale || 2, 16000 / width, 16000 / height, Math.sqrt(120e6 / (width * height)));
  const canvas = await sceneCanvas(scene, { padding: pad, background: bg, scale });
  const blob = await new Promise(ok => canvas.toBlob(ok, MIME[o.format], 0.92));
  if (!blob) throw new Error(t('The picture is too large.'));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
}

const empty = doc => { if (doc.nodes.length || doc.edges.length) return false; toast(t('The canvas is empty. Add a shape first.'), { kind: 'warn' }); return true; };

export async function exportTool({ format } = {}) {
  const doc = app.doc;
  if (!doc || empty(doc)) return;
  const o = { format: 'png', scale: 2, background: true, padding: 20, text: 'embed', page: 'fit', ...(prefs('export') || {}), selection: false };
  if (o.format === 'webp' && !canWebp()) o.format = 'png';
  if (format) o.format = format;
  const preview = el('div.exp-preview'), info = el('div.exp-info'), opts = el('div.stack');
  let token = 0, url = null;
  const update = async () => {
    const mine = ++token;
    preview.classList.toggle('clear', !o.background && o.format !== 'jpg');
    const scene = exportScene(doc, o.selection);
    const src = URL.createObjectURL(new Blob([await sceneSVG(scene, { padding: o.padding, background: o.background || o.format === 'jpg', text: 'embed' })], { type: 'image/svg+xml' }));
    if (mine !== token) return URL.revokeObjectURL(src);
    if (url) URL.revokeObjectURL(url);
    url = src;
    preview.replaceChildren(el('img.exp-img', { src, alt: '' }));
    const w = scene.bounds.w + 2 * o.padding, h = scene.bounds.h + 2 * o.padding, k = ['svg', 'pdf'].includes(o.format) ? 1 : o.scale;
    info.replaceChildren(el('strong', o.format === 'pdf' && o.page !== 'fit' ? { a4: 'A4', a3: 'A3', letter: t('Letter') }[o.page] : `${Math.round(w * k)} × ${Math.round(h * k)} px`), el('span', t({ png: 'Best for documents and chats', jpg: 'Small file, no transparency', webp: 'Small file for websites', svg: 'Sharp at every size, for the web and print', pdf: 'Vector page with text you can select' }[o.format])));
  };
  const draw = () => {
    opts.replaceChildren(
      field('Format', segmented([['png', 'PNG'], ['jpg', 'JPG'], ...(canWebp() ? [['webp', 'WebP']] : []), ['svg', 'SVG'], ['pdf', 'PDF']], o.format, v => { o.format = v; draw(); })),
      ...(['png', 'jpg', 'webp'].includes(o.format) ? [field('Size', segmented([[1, '1×'], [2, '2×'], [3, '3×'], [4, '4×']], o.scale, v => { o.scale = v; update(); }))] : []),
      ...(o.format === 'svg' ? [field('Text', selectEl([['embed', 'Embed the font (looks the same everywhere)'], ['outline', 'Convert to outlines (for print and design apps)'], ['plain', 'Plain text (smallest file)']], o.text, v => { o.text = v; }))] : []),
      ...(o.format === 'pdf' ? [field('Page', selectEl([['fit', 'As large as the diagram'], ['a4', 'A4'], ['a3', 'A3'], ['letter', 'Letter']], o.page, v => { o.page = v; update(); }))] : []),
      field('Margin', slider(0, 100, 5, o.padding, v => { o.padding = v; update(); }, v => `${v} px`)),
      o.format === 'jpg' ? '' : checkboxEl('Background', o.background, v => { o.background = v; update(); }),
      state.selection.length ? checkboxEl('Selection only', o.selection, v => { o.selection = v; update(); }) : '');
    update();
  };
  draw();
  const res = await dialog({ title: 'Export', width: 700, className: 'export-dlg', body: el('div.exp-dlg', el('div.stack', preview, info), opts), buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }] });
  if (url) URL.revokeObjectURL(url);
  if (!res) return;
  prefs('export', { ...o, selection: undefined });
  const p = progress('Exporting…');
  try {
    const { bytes, width, height } = await render(doc, o);
    p.done();
    const name = `${stem(doc.name)}.${o.format}`, h = await app.saveFile(bytes, name, MIME[o.format], { quiet: true });
    if (h !== false) toast(t('{name} exported ({size})', { name: h?.name || name, size: `${['svg', 'pdf'].includes(o.format) ? '' : `${width} × ${height}, `}${formatBytes(bytes.length)}` }), { kind: 'success' });
  } finally { p.done(); }
}

export async function copyImage() {
  const doc = app.doc;
  if (!doc || empty(doc)) return;
  try {
    const make = render(doc, { format: 'png', scale: 2, background: true, selection: state.selection.length > 0 }).then(q => new Blob([q.bytes], { type: 'image/png' }));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': make })]);
    toast(t('Copied as a picture.'), { kind: 'success' });
  } catch (err) { console.warn(err); toast(t('The browser did not allow copying a picture.'), { kind: 'warn' }); }
}

export async function exportText(kind) {
  const doc = app.doc;
  if (!doc || empty(doc)) return;
  const [ext, mime, make] = { drawio: ['drawio', 'application/xml', () => writeDrawio(doc)], mermaid: ['mmd', 'text/plain', () => dataToMermaid(doc.data)], outline: ['md', 'text/markdown', () => dataToOutline(doc.data)] }[kind];
  await app.saveFile(new TextEncoder().encode(make()), `${stem(doc.name)}.${ext}`, mime);
}

// ─── Text to diagram ──────────────────────────────────────────────────────────

const SAMPLE = {
  outline: () => ['Product launch', '  Research', '    Target group', '    Survey', '  Marketing', '    Website', '    Press', '  Sales', '    Pricing'].map(s => s.match(/^ */)[0] + t(s.trim())).join('\n'),
  org: () => `${t('Name')},${t('Job title')},${t('Manager')}\nAnna Berger,${t('Managing Director')},\nDavid Cole,${t('Head of Sales')},Anna Berger\nSofia Rossi,${t('Head of Product')},Anna Berger\nJan Kowalski,${t('Developer')},Sofia Rossi\nEmma Dubois,${t('Designer')},Sofia Rossi`,
  mermaid: () => `flowchart TD\n  A([${t('Order received')}]) --> B{${t('In stock?')}}\n  B -->|${t('Yes')}| C[${t('Pack the order')}]\n  B -->|${t('No')}| D[${t('Reorder item')}]\n  C --> E([${t('Done')}])\n  D --> E`,
};
const KINDS = [['outline', 'Mind map'], ['org', 'Org chart'], ['mermaid', 'Mermaid code']];
const HINT = {
  outline: 'One topic per line. Indent with spaces or tabs to go one level deeper. Markdown lists and headings work too.',
  org: 'Paste rows from a spreadsheet: name, job title, manager. An indented list works as well.',
  mermaid: 'Paste Mermaid code: flowchart, mind map, sequence, class, state or entity relationship diagram.',
};

export function parseText(kind, src) {
  if (!src.trim()) return null;
  if (kind === 'mermaid') return mermaidToData(src);
  if (kind === 'org') {
    if (/[,;\t].*/.test(src.trim().split('\n')[0]) && !/^\s*[-*]/.test(src)) return csvToData(src);
    return outlineToData(src, { layout: 'down', look: 'org', line: 'elbow' });
  }
  return outlineToData(src);
}

export async function textTool({ kind = 'outline', text = '' } = {}) {
  let cur = kind, data = null, token = 0, timer = 0, auto = !text;
  const area = el('textarea.input.code', { rows: 16, spellcheck: 'false', 'aria-label': t('Text') });
  const preview = el('div.exp-preview.tall'), hint = el('p.field-hint');
  const update = async () => {
    const mine = ++token;
    try { data = parseText(cur, area.value); } catch (err) { console.warn(err); data = null; }
    hint.textContent = t(HINT[cur]);
    if (!data) { preview.replaceChildren(el('p.muted', t(area.value.trim() ? 'This text cannot be read as a diagram yet.' : 'The preview appears here.'))); return; }
    const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await sceneSVG(buildScene(data), { padding: 16 }))}`;
    if (mine === token) preview.replaceChildren(el('img.exp-img', { src, alt: '' }));
  };
  area.value = text || SAMPLE[cur]();
  area.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    e.preventDefault();
    area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end');
    area.dispatchEvent(new Event('input'));
  });
  area.addEventListener('input', () => { auto = false; clearTimeout(timer); timer = setTimeout(update, 150); });
  const body = el('div.stack', segmented(KINDS, cur, v => { cur = v; if (auto || !area.value.trim()) { area.value = SAMPLE[v](); auto = true; } update(); }), el('div.txt-dlg', area, preview), hint);
  update();
  const res = await dialog({ title: 'Text to diagram', width: 900, className: 'text-dlg', body, buttons: [{ label: 'Cancel', value: null }, { label: 'Create diagram', value: true, primary: true }],
    validate: () => { data = parseText(cur, area.value); if (!data) toast(t('This text cannot be read as a diagram yet.'), { kind: 'warn' }); return !!data; } });
  if (res && data) app.insertOrOpen(data, data.nodes[0]?.text.split('\n')[0]);
}

export function templateTool() {
  return dialog({ title: 'New from template', width: 820, className: 'tpl-dlg', buttons: [{ label: 'Cancel', value: null }],
    body: el('div.tpl-grid.big'),
    onOpen: (box, close) => box.querySelector('.tpl-grid').replaceChildren(...templateCards(tpl => { close(true); app.actions.useTemplate(tpl, { newTab: true }); })) });
}
