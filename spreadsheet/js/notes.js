// notes.js
// Notes and links on cells: the little card that shows them, and the dialogs.

import { state, on, emit } from './store.js';
import { el, dialog, field, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';

let card = null, shown = null, timer = 0;

/** Turns what was typed into an address that is safe to open; null when it isn't one. */
export function cleanLink(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  if (s.startsWith('#')) return s;
  if (/^(https?|mailto|tel):/i.test(s)) return s;
  if (/^[a-z][a-z\d+.-]*:/i.test(s) && !/^[\w.-]+:\d/.test(s)) return null;
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(s)) return `mailto:${s}`;
  return /^\S+\.\S+$/.test(s) ? `https://${s}` : null;
}

export function openLink(url) {
  const link = cleanLink(url);
  if (!link) { toast(t('This link cannot be opened.'), { kind: 'warn' }); return; }
  if (link.startsWith('#')) emit('goto', link.slice(1));
  else window.open(link, '_blank', 'noopener');
}
on('open-link', openLink);

function hide() { clearTimeout(timer); card?.remove(); card = null; shown = null; }

function show(viewer, r, c) {
  const cell = viewer.doc?.getCell(r, c), link = viewer.linkAt(r, c);
  if (viewer.editing || (!cell?.note && !link)) { hide(); return; }
  const id = `${viewer.doc.activeSheetId}|${r}:${c}|${cell?.note}|${link}`;
  if (shown?.id === id) return;
  hide();
  shown = { id, r, c };
  card = el('div.note-card',
    cell?.note ? el('div.note-text', cell.note) : null,
    link ? el('button.link-btn.note-link', { type: 'button', title: link, onclick: () => openLink(link) }, el('span', { html: icon('open', 14) }), el('span', link.replace(/^(https?:\/\/|mailto:)/, ''))) : null);
  card.addEventListener('pointerdown', e => e.stopPropagation());
  card.addEventListener('pointerleave', () => { const a = viewer.doc?.activeCell; if (!a || a.r !== shown?.r || a.c !== shown?.c) hide(); });
  viewer.body.append(card);
  reposition(viewer);
}

export function reposition(viewer) {
  if (!card || !shown) return;
  const rc = viewer.cellRect(shown.r, shown.c);
  const W = viewer.scroller.clientWidth, H = viewer.scroller.clientHeight;
  if (rc.x + rc.w < viewer.headW || rc.y + rc.h < viewer.headH || rc.x > W || rc.y > H) { card.style.visibility = 'hidden'; return; }
  card.style.visibility = '';
  const w = card.offsetWidth, h = card.offsetHeight;
  const right = rc.x + rc.w + 6 + w < W;
  const x = right ? rc.x + rc.w + 6 : Math.max(4, rc.x - w - 6);
  card.style.left = `${x}px`;
  card.style.top = `${Math.max(4, Math.min(rc.y, H - h - 4))}px`;
}

/** Mouse over a cell. */
export function hover(viewer, h) {
  clearTimeout(timer);
  const cell = h.r >= 0 && h.c >= 0 ? viewer.doc.getCell(h.r, h.c) : null;
  if (cell && (cell.note || viewer.linkAt(h.r, h.c))) timer = setTimeout(() => show(viewer, h.r, h.c), 250);
  else if (shown) timer = setTimeout(() => { const a = viewer.doc?.activeCell; if (a) show(viewer, a.r, a.c); }, 350);
}

/** The card follows the selected cell too, so notes can be read without a mouse. */
export function follow(viewer) { const a = viewer.doc?.activeCell; if (a) show(viewer, a.r, a.c); else hide(); }
on('edit-state', hide);

export async function noteDialog(doc) {
  const { r, c } = doc.activeCell, old = doc.getCell(r, c)?.note || '';
  const text = el('textarea.input', { rows: 5, placeholder: t('Write a note…') }, old);
  const buttons = [{ label: 'Cancel', value: null }, { label: 'Save', value: 'save', primary: true }];
  if (old) buttons.unshift({ label: 'Delete note', value: 'remove' }, { spacer: true });
  const res = await dialog({ title: old ? 'Edit note' : 'New note', width: 420, body: el('div.stack', field('Note', text)), buttons });
  if (!res || state.active !== doc) return;
  const note = res === 'remove' ? '' : text.value.trim();
  if (note === old) return;
  doc.change(note ? (old ? 'Edit note' : 'New note') : 'Delete note', () => doc.setCell(r, c, { note: note || undefined }));
}

export async function linkDialog(doc) {
  const { r, c } = doc.activeCell, cell = doc.getCell(r, c), old = cell?.link || '';
  const url = el('input.input', { value: old, placeholder: 'https://', spellcheck: false, inputmode: 'url' });
  const name = el('input.input', { value: doc.display(r, c).text });
  const fixed = cell?.formula != null || typeof cell?.value === 'number';
  if (fixed) name.disabled = true;
  const buttons = [{ label: 'Cancel', value: null }, { label: 'Save', value: 'save', primary: true }];
  if (old) buttons.unshift({ label: 'Remove link', value: 'remove' }, { spacer: true });
  const res = await dialog({
    title: old ? 'Edit link' : 'Insert link', width: 440, buttons,
    body: el('div.stack', field('Address', url, 'A web address, an e-mail address, or #Sheet1!A1 for a place in this workbook.'), field('Text', name)),
    validate: v => { if (v === 'save' && !cleanLink(url.value)) { url.classList.add('bad'); toast(t('That is not a web or e-mail address.'), { kind: 'warn' }); return false; } return true; },
  });
  if (!res || state.active !== doc) return;
  doc.change(res === 'remove' ? 'Remove link' : old ? 'Edit link' : 'Insert link', () => {
    if (res === 'remove') { doc.setCell(r, c, { link: undefined }); return; }
    const link = cleanLink(url.value);
    doc.setCell(r, c, { link });
    if (!fixed) { const s = name.value.trim() || link.replace(/^(https?:\/\/|mailto:)/, ''); if (s !== doc.display(r, c).text) doc.setCell(r, c, { value: s, raw: s, formula: null, link }); }
  });
}
