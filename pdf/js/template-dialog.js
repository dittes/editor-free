// template-dialog.js
// The gallery of ready-made PDFs (File > New from template…).

import { el, dialog, field, selectEl, colorRow, toast } from './ui.js';
import { t, LANG } from './i18n.js';
import { state } from './store.js';
import { openPdfjs } from './lib.js';
import { TEMPLATES, GROUPS, COLORS, defaultSize, makeTemplate } from './templates.js';

/** First page of a PDF as a small picture. */
async function picture(bytes, width) {
  const pdf = await openPdfjs(bytes);
  try {
    const page = await pdf.getPage(1), base = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: width / base.width });
    const canvas = el('canvas', { width: Math.round(viewport.width), height: Math.round(viewport.height) });
    // Without the form fields: empty ones would only add grey boxes
    await page.render({ canvasContext: canvas.getContext('2d'), viewport, annotationMode: 0 }).promise;
    return canvas;
  } finally { pdf.destroy(); }
}

/** Ask for a template; resolves to {id, name, bytes} or null. */
export async function templateDialog(preset = 'registration') {
  const now = new Date(), byId = id => TEMPLATES.find(x => x.id === id);
  const o = { id: byId(preset) ? preset : 'registration', size: state.templateSize || defaultSize(), color: COLORS[0], year: now.getFullYear(), month: now.getMonth(), pages: 1 };
  const cards = new Map();
  let run = 0, open = true;
  /** Redraws the pictures one after the other, the chosen one first. */
  const draw = async (only = null) => {
    const mine = ++run;
    for (const tpl of [byId(o.id), ...TEMPLATES.filter(x => x.id !== o.id)]) {
      if (only && !only(tpl)) continue;
      try {
        const pic = await picture(await makeTemplate(tpl.id, { ...o, pages: 1 }), 240);
        if (mine !== run || !open) return;
        cards.get(tpl.id).firstChild.replaceChildren(pic);
      } catch (err) { console.error('template', tpl.id, err); }
    }
  };
  const month = el('input.input', { type: 'month', value: `${o.year}-${String(o.month + 1).padStart(2, '0')}`, min: '1900-01', max: '2999-12' });
  // Firefox and Safari have no month picker, so there it is a list and a number.
  const picker = month.type === 'month' ? month : el('div.row',
    selectEl(Array.from({ length: 12 }, (_, i) => [i, new Intl.DateTimeFormat(LANG, { month: 'long' }).format(new Date(2024, i, 1))]), o.month, v => { o.month = +v; draw(x => x.month); }),
    el('input.input.num', { type: 'number', value: o.year, min: 1900, max: 2999, 'aria-label': t('Year'), onchange: e => { const y = Math.round(+e.target.value); if (y >= 1900 && y <= 2999) { o.year = y; draw(x => x.month); } } }));
  month.addEventListener('change', () => { const m = /^(\d{4})-(\d\d)$/.exec(month.value); if (m) { o.year = +m[1]; o.month = +m[2] - 1; draw(x => x.month); } });
  const monthField = field('Month', picker);
  const pagesField = field('Pages', el('input.input.num', { type: 'number', value: 1, min: 1, max: 100, oninput: e => { o.pages = Math.max(1, Math.min(100, Math.round(+e.target.value) || 1)); } }));
  const pick = id => {
    o.id = id;
    for (const [k, c] of cards) c.setAttribute('aria-pressed', String(k === id));
    monthField.hidden = !byId(id).month; pagesField.hidden = !byId(id).pages;
  };
  const gallery = el('div.pt-gallery', GROUPS.flatMap(([g, label]) => [
    el('h3.pt-group', t(label)),
    el('div.pt-grid', TEMPLATES.filter(x => x.group === g).map(tpl => {
      const card = el('button.pt-card', { type: 'button', dataset: { template: tpl.id }, title: t(tpl.desc), onclick: () => pick(tpl.id), ondblclick: e => e.currentTarget.closest('.dialog').querySelector('.dlg-footer .primary').click() },
        el('span.pt-pic'), el('strong', t(tpl.name)), el('span', t(tpl.desc)));
      cards.set(tpl.id, card);
      return card;
    })),
  ]));
  pick(o.id);
  const body = el('div.stack', el('div.row.wrap.pt-options',
    field('Paper size', selectEl([['a4', 'A4'], ['letter', 'US Letter']], o.size, v => { o.size = state.templateSize = v; draw(); })),
    field('Colour', colorRow(o.color, v => { o.color = v; draw(); }, { palette: COLORS })), monthField, pagesField), gallery);
  const ok = await dialog({
    title: 'New from template', body, width: 860, className: 'pt-dialog',
    buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }],
    onOpen: () => { draw(); cards.get(o.id).scrollIntoView({ block: 'nearest' }); },
  });
  open = false;
  if (!ok) return null;
  try { return { id: o.id, name: `${t(byId(o.id).name)}.pdf`, bytes: await makeTemplate(o.id, o) }; }
  catch (err) { console.error(err); toast(t('Something went wrong: {msg}', { msg: err.message }), { kind: 'error' }); return null; }
}
