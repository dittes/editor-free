// gallery.js
// The templates with groups and search, for the start screen and the sidebar.

import { el } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { TEMPLATES, CATEGORIES } from './templates.js';
import { format, sizeText, toUnits } from './formats.js';
import { templateThumb, lazy, mine } from './library.js';
import { on } from './store.js';

const plain = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const CAT = Object.fromEntries(CATEGORIES);

/** root: what scrolls. Returns { node, show(category), search(text) }. */
export function gallery({ root, actions, size = 300, columns = '' }) {
  let cat = 'all', q = '', own = [];
  const box = el('input.input', { type: 'search', placeholder: t('Search {n} templates', { n: TEMPLATES.length }), 'aria-label': t('Search templates') }), chips = el('div.ds-chips', { role: 'group', 'aria-label': t('Templates') }), grid = el(`div.ds-tpls${columns}`);
  const node = el('div.ds-gallery', el('div.ds-gal-top', box, chips), grid), see = lazy(root, img => templateThumb(img.dataset.tpl, size));
  const words = new Map(TEMPLATES.map(T => [T, plain(`${T.name} ${t(T.name)} ${T.words} ${CAT[T.cat]} ${t(CAT[T.cat])} ${t(format(T.fmt).name)}`)]));
  const card = T => { const f = format(T.fmt); return el('button.ds-tpl', { type: 'button', dataset: { tpl: T.id }, onclick: () => actions.useTemplate(T.id) }, el('span.ds-tpl-pic', { style: { aspectRatio: `${f.w} / ${f.h}` } }, see(el('img', { alt: '', dataset: { tpl: T.id } }))), el('span.ds-tpl-name', t(T.name)), el('span.ds-tpl-size', T.pages.length > 1 ? t('{n} pages', { n: T.pages.length }) : sizeText(toUnits(f.w, f.unit), toUnits(f.h, f.unit), f.unit))); };
  const ownCard = m => el('div.ds-tpl', { role: 'button', tabindex: 0, onclick: () => actions.useOwn(m), onkeydown: e => { if (e.key === 'Enter') actions.useOwn(m); } }, el('span.ds-tpl-pic', el('img', { alt: '', src: m.thumb })), el('span.ds-tpl-name', m.name), el('button.ds-tpl-x', { type: 'button', 'data-tip': 'Delete template', 'aria-label': t('Delete template'), html: icon('close', 11), onclick: e => { e.stopPropagation(); actions.removeOwn(m); } }));
  function draw() {
    const cats = [['all', 'All'], ...(own.length ? [['mine', 'Your templates']] : []), ...CATEGORIES];
    chips.replaceChildren(...cats.map(([id, name]) => el('button.chip', { type: 'button', 'aria-pressed': String(cat === id), dataset: { cat: id }, onclick: () => { cat = id; draw(); } }, t(name))));
    const s = plain(q).split(/\s+/).filter(Boolean), list = cat === 'mine' ? [] : mixed(TEMPLATES.filter(T => (cat === 'all' || T.cat === cat) && s.every(w => words.get(T).includes(w))), cat === 'all' && !s.length), L = ['all', 'mine'].includes(cat) ? own.filter(m => s.every(w => plain(m.name).includes(w))) : [];
    grid.replaceChildren(...L.map(ownCard), ...list.map(card), ...(L.length + list.length ? [] : [el('p.insp-note', t('No template fits. Try another word, or start with an empty page.'))]));
  }
  box.addEventListener('input', () => { q = box.value; draw(); });
  const load = async () => { own = await mine.list(); if (cat === 'mine' && !own.length) cat = 'all'; draw(); };
  on('mine', load);
  draw(); load();
  return { node, box, show(c) { cat = c; q = box.value = ''; draw(); } };
}
/** Without a group, the kinds take turns, so the first rows show what is possible. */
function mixed(list, yes) {
  if (!yes) return list;
  const by = CATEGORIES.map(([id]) => list.filter(x => x.cat === id)), out = [];
  for (let i = 0; by.some(l => l[i]); i++) for (const l of by) if (l[i]) out.push(l[i]);
  return out;
}
