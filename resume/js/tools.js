// tools.js
// Dialogs for whole-document tasks: the template gallery for a new resume and
// the PDF export with its page count and exact file size.

import { el, dialog, segmented, checkboxEl, field, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { TEMPLATES } from './templates.js';
import { sampleData } from './samples.js';
import { prepareLayout, pageSvg } from './viewer.js';
import { buildPdf } from './ops.js';
import { prefs } from './store.js';

/** Template gallery. Resolves with { templateId, sample, pageSize } or null. */
export async function newResumeDialog({ title = 'New resume', kind = 'resume' } = {}) {
  let chosen = prefs('lastTemplate') || 'modern';
  let sample = prefs('sampleContent') ?? true;
  let pageSize = /US|CA/.test(navigator.language || '') ? 'Letter' : 'A4';
  const grid = el('div.gal-grid', { role: 'radiogroup' });
  const cards = TEMPLATES.map(tp => {
    const c = el('button.gal-card', { type: 'button', role: 'radio', 'aria-checked': String(tp.id === chosen), dataset: { id: tp.id } },
      el('div.gal-thumb', el('div.tpl-spin')), el('div.gal-name', t(tp.name)), el('div.gal-desc', t(tp.desc)));
    c.addEventListener('click', () => { chosen = tp.id; cards.forEach(x => x.setAttribute('aria-checked', String(x === c))); });
    c.addEventListener('dblclick', () => c.closest('.dialog')?.querySelector('.dlg-footer .primary')?.click());
    grid.append(c);
    return c;
  });
  const body = el('div.gallery',
    el('div.row.wrap.gal-opts',
      segmented([[true, 'With example content'], [false, 'Empty']], sample, v => { sample = v; }),
      el('div.grow'),
      segmented([['A4', 'A4'], ['Letter', 'US Letter']], pageSize, v => { pageSize = v; })),
    grid,
    el('p.dlg-hint', t('Every template writes real, selectable text, so applicant tracking systems can read it. You can switch templates at any time without losing anything.')));
  const res = dialog({ title, body, width: 900, className: 'gal-dialog', buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }] });
  // Thumbnails with example content
  (async () => {
    const data = sampleData('modern', kind);
    for (const tp of TEMPLATES) {
      const box = grid.querySelector(`[data-id="${tp.id}"] .gal-thumb`);
      if (!box || !box.isConnected) return;
      try {
        const r = await prepareLayout(data, { mode: 'print', templateId: tp.id, maxPages: 1 });
        box.replaceChildren(pageSvg(r.pages[0], { thumb: true }));
      } catch (err) { console.warn(err); }
    }
  })();
  const ok = await res;
  if (!ok) return null;
  prefs('lastTemplate', chosen);
  prefs('sampleContent', sample);
  return { templateId: chosen, sample, pageSize };
}

/** Export dialog: builds the PDF first so it can show the real page count and size. */
export async function exportPdfDialog(doc, { saveBytes }) {
  let attach = prefs('attachSource') ?? true;
  let bytes = null, pages = 0;
  const name = el('input.input', { type: 'text', value: `${doc.name.replace(/\.pdf$/i, '')}.pdf` });
  const summary = el('div.exp-sum', el('div.spinner'));
  const thumb = el('div.exp-thumb');
  const build = async () => {
    summary.replaceChildren(el('div.spinner'));
    const res = await prepareLayout(doc.data, { mode: 'print' });
    pages = res.pages.length;
    thumb.replaceChildren(pageSvg(res.pages[0], { thumb: true }));
    bytes = await buildPdf(doc.data, res, { attach });
    summary.replaceChildren(
      el('div.exp-stat', el('strong', String(pages)), el('span', t(pages === 1 ? 'page' : 'pages'))),
      el('div.exp-stat', el('strong', formatBytes(bytes.length)), el('span', t('file size'))),
      el('div.exp-stat', el('strong', { html: icon('check', 18) }), el('span', t('selectable text'))));
  };
  const body = el('div.exp',
    thumb,
    el('div.stack',
      summary,
      field('File name', name),
      checkboxEl('Include editable data', attach, v => { attach = v; prefs('attachSource', v); build(); }),
      el('p.dlg-hint', t('Lets you open this PDF in Resume Studio later and keep editing. Applicant tracking systems ignore it.')),
      el('ul.exp-points',
        el('li', el('span', { html: icon('check', 14) }), t('No watermark, no account, made on this computer')),
        el('li', el('span', { html: icon('check', 14) }), t('Real text in reading order, fonts embedded')),
        el('li', el('span', { html: icon('check', 14) }), t('Clickable email, website and LinkedIn links')))));
  const p = dialog({ title: 'Export PDF', body, width: 620, className: 'exp-dialog', buttons: [{ label: 'Cancel', value: null }, { label: 'Save PDF', value: true, primary: true }], validate: async () => !!bytes });
  build().catch(err => { console.error(err); summary.replaceChildren(el('p.error-text', t('The PDF could not be created: {msg}', { msg: err.message }))); });
  const ok = await p;
  if (!ok || !bytes) return null;
  let fname = name.value.trim() || 'resume.pdf';
  if (!/\.pdf$/i.test(fname)) fname += '.pdf';
  return saveBytes(bytes, fname, 'pdf');
}
