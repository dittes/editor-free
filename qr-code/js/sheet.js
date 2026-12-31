// sheet.js
// Label sheets: the open code on every label, or a list with one code per label, as a vector PDF.

import { state } from './store.js';
import { el, dialog, toast, progress, field, checkboxEl } from './ui.js';
import { t } from './i18n.js';
import * as ops from './ops.js';
import { startingLook } from './doc.js';

const PAPER = { a4: [210, 297], letter: [215.9, 279.4] };
// Label sheets sold by Avery Zweckform; sizes in mm, measured from the top left corner of the paper
const SOLD = {
  L7160: { cols: 3, rows: 7, w: 63.5, h: 38.1, left: 7.2, top: 15.15, dx: 66, dy: 38.1 },
  L7159: { cols: 3, rows: 8, w: 63.5, h: 33.9, left: 7.2, top: 12.9, dx: 66, dy: 33.9 },
  L7161: { cols: 3, rows: 6, w: 63.5, h: 46.6, left: 7.2, top: 8.7, dx: 66, dy: 46.6 },
  L7163: { cols: 2, rows: 7, w: 99.1, h: 38.1, left: 4.65, top: 15.15, dx: 101.6, dy: 38.1 },
};
const GRIDS = [[2, 3], [3, 4], [4, 5], [5, 7], [6, 9]];

/** Position and size of every label on a page, in mm. */
export function sheetLayout({ kind = '3x4', paper = 'a4', cols = 3, rows = 4 }) {
  const sold = SOLD[kind], [pw, ph] = PAPER[sold ? 'a4' : paper];
  const own = kind.match(/^(\d+)x(\d+)$/);
  if (own) { cols = +own[1]; rows = +own[2]; }
  const m = 10, q = sold || { cols, rows, w: (pw - 2 * m) / cols, h: (ph - 2 * m) / rows, left: m, top: m, dx: (pw - 2 * m) / cols, dy: (ph - 2 * m) / rows };
  return { pw, ph, ...q, cells: Array.from({ length: q.cols * q.rows }, (_, i) => ({ x: q.left + (i % q.cols) * q.dx, y: q.top + Math.floor(i / q.cols) * q.dy, w: q.w, h: q.h })) };
}

/** Where the code and its caption sit inside a label. Wide labels put the caption beside the code. */
export function placeInCell(c, sc, caption) {
  const pad = Math.min(3, c.w * 0.06, c.h * 0.06), wide = !!caption && c.w > c.h * 1.4;
  const capH = caption && !wide ? Math.min(7.5, c.h * 0.16) : 0;
  const k = Math.min((wide ? c.w * 0.55 : c.w) / sc.W, (c.h - capH) / sc.H, Infinity), inner = Math.min(((wide ? c.w * 0.55 : c.w) - 2 * pad) / sc.W, (c.h - capH - 2 * pad) / sc.H, k);
  const w = sc.W * inner, h = sc.H * inner;
  if (wide) return { x: c.x + pad, y: c.y + (c.h - h) / 2, w, h, text: { x: c.x + pad + w + 2.5, y: c.y + c.h / 2, max: c.w - w - 2 * pad - 2.5, size: Math.min(4, c.h * 0.12), left: true } };
  const y = c.y + (c.h - capH - h) / 2;
  return { x: c.x + (c.w - w) / 2, y, w, h, text: caption ? { x: c.x + c.w / 2, y: y + h + capH / 2, max: c.w - 2 * pad, size: Math.min(4.8, capH * 0.66), left: false } : null };
}

export async function sheetTool() {
  const doc = state.active, own = doc && ops.formatPayload(doc.payloadType, doc.fields);
  const lookOf = () => (doc ? { ecc: doc.ecc, style: doc.style, logo: doc.logo, frame: doc.frame } : startingLook());
  let source = own ? 'same' : 'list';
  const radio = (v, title, desc) => { const input = el('input', { type: 'radio', name: 'src', value: v, checked: source === v, disabled: v === 'same' && !own }); input.addEventListener('change', () => { source = v; update(); }); return el('label.choice', input, el('div', el('strong', t(title)), el('span', t(desc)))); };
  const area = el('textarea.input.mono', { rows: 6, name: 'sheet', spellcheck: 'false', placeholder: `https://example.com/a, ${t('Table')} 1\nhttps://example.com/b, ${t('Table')} 2`, 'aria-label': t('A list, one code per line') });
  const kind = el('select.input', { name: 'labels' },
    ...GRIDS.map(([c, r]) => el('option', { value: `${c}x${r}`, selected: c === 3 && r === 4 }, t('{n} labels ({c} × {r})', { n: c * r, c, r }))),
    ...Object.entries(SOLD).map(([k, q]) => el('option', { value: k }, `Avery ${k} · ${q.cols * q.rows} × ${q.w} × ${q.h} mm`)), el('option', { value: 'own' }, t('Own division')));
  const paper = el('select.input', { name: 'paper' }, el('option', { value: 'a4' }, 'A4'), el('option', { value: 'letter', selected: /^en-(US|CA)/.test(navigator.language) }, 'Letter'));
  const num = (name, value, max, min = 1) => el('input.input.num', { type: 'number', name, min, max, step: 1, value });
  const cols = num('cols', 3, 12), rows = num('rows', 5, 20), skip = num('skip', 0, 200, 0);
  const update = () => { clearTimeout(timer); timer = setTimeout(draw, 120); };
  const caption = checkboxEl('Text on every label', false, () => update()), cut = checkboxEl('Cutting lines', true, () => update());
  const label = el('input.input', { name: 'caption', placeholder: t('Text on the label'), 'aria-label': t('Text on the label') });
  const ownRow = el('div.row', field('Columns', cols), field('Rows', rows)), view = el('div.sheet-view'), count = el('p.muted');
  let timer = 0, plan = null;
  const int = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(+n.value) || lo));
  const build = () => {
    const lay = sheetLayout({ kind: kind.value, paper: paper.value, cols: int(cols, 1, 12), rows: int(rows, 1, 20) }), look = lookOf(), items = [];
    if (source === 'same') { const sc = ops.buildScene({ text: own, ...look }); for (let i = 0; i < lay.cells.length; i++) items.push({ sc, text: caption.input.checked ? label.value.trim() : '' }); } else {
      for (const r of ops.parseBatch(area.value)) { try { items.push({ sc: ops.buildScene({ text: ops.batchText(r.content), ...look }), text: caption.input.checked ? r.name || r.content.replace(/^https?:\/\/(www\.)?/, '') : '' }); } catch { /* too long for a code */ } }
    }
    const used = int(skip, 0, lay.cells.length - 1);
    if (source === 'same') items.length = Math.max(0, items.length - used);
    return { lay, items, skip: used, cut: cut.input.checked && !SOLD[kind.value] };
  };
  const draw = () => {
    area.hidden = source !== 'list'; label.hidden = !(caption.input.checked && source === 'same'); ownRow.hidden = kind.value !== 'own'; paper.disabled = !!SOLD[kind.value]; cut.hidden = !!SOLD[kind.value];
    plan = build();
    const { lay, items } = plan, pictures = new Map();
    const pic = sc => { if (!pictures.has(sc)) pictures.set(sc, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ops.sceneToSVG(sc, { id: 's' }))}`); return pictures.get(sc); };
    const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    view.innerHTML = `<svg viewBox="0 0 ${lay.pw} ${lay.ph}" role="img" aria-label="${esc(t('Preview'))}"><rect width="${lay.pw}" height="${lay.ph}" fill="#fff"/>${lay.cells.map((c, i) => {
      const it = items[i - plan.skip], frame = `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="${SOLD[kind.value] ? 2 : 0}" fill="${i < plan.skip ? '#eef0f3' : 'none'}" stroke="${plan.cut ? '#94a3b8' : '#dbe0e6'}" stroke-width=".3" stroke-dasharray="${plan.cut ? '2 1.5' : 'none'}"/>`;
      if (!it) return frame;
      const p = placeInCell(c, it.sc, it.text);
      return `${frame}<image href="${pic(it.sc)}" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}"/>${p.text ? `<svg x="${p.text.left ? p.text.x : p.text.x - p.text.max / 2}" y="${p.text.y - 5}" width="${p.text.max}" height="10"><text x="${p.text.left ? 0 : p.text.max / 2}" y="6.2" text-anchor="${p.text.left ? 'start' : 'middle'}" font-family="Inter, sans-serif" font-weight="700" font-size="${p.text.size}" fill="#111">${esc(it.text)}</text></svg>` : ''}`;
    }).join('')}</svg>`;
    const pages = Math.ceil((items.length + plan.skip) / lay.cells.length);
    count.textContent = items.length ? `${t('{n} codes', { n: items.length })} · ${t(pages === 1 ? '1 page' : '{n} pages', { n: pages })}` : t('Add at least one line.');
  };
  for (const n of [area, label, cols, rows, skip]) n.addEventListener('input', update);
  for (const n of [kind, paper]) n.addEventListener('change', update);
  const body = el('div.sheet-dlg',
    el('div.sheet-form', el('div.choice-list', radio('same', 'This code on every label', 'For stickers, table cards or product labels.'), radio('list', 'A list, one code per line', 'A comma after the content adds the text for the label.')), area,
      el('div.row', field('Labels per page', kind), field('Paper', paper)), ownRow, caption, label, cut, field('Labels already used on the first page', skip)),
    el('div.sheet-side', view, count));
  draw();
  const res = await dialog({ title: 'Label sheet', body, width: 760, className: 'sheet-box', buttons: [{ label: 'Cancel', value: null }, { label: 'Download PDF', value: true, primary: true }],
    validate: () => { clearTimeout(timer); draw(); if (!plan.items.length) toast(t('Add at least one line.'), { kind: 'warn' }); return !!plan.items.length; } });
  if (!res) return null;
  const p = progress('Exporting…');
  try { return { bytes: await ops.sheetPDF(plan, placeInCell), n: plan.items.length }; } catch (err) { console.error(err); toast(t('The export failed: {msg}', { msg: err.message }), { kind: 'error', timeout: 8000 }); return null; } finally { p.done(); }
}
