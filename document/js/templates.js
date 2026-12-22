// templates.js
// Ready-made documents. Their texts are in the language of the interface.

import { WordDoc, newSection } from './doc.js';
import { applyDesign, defaultStyles } from './styles.js';
import { makeTable } from './tables.js';
import { toHtml } from './model.js';
import { key, esc } from './ox.js';
import { LANG, t } from './i18n.js';

export const TEMPLATES = [
  ['blank', 'Blank document', 'office'], ['letter', 'Business letter', 'office'], ['report', 'Report', 'office'], ['invoice', 'Invoice', 'modern'],
  ['minutes', 'Meeting minutes', 'modern'], ['essay', 'Essay', 'academic'], ['cancel', 'Cancellation letter', 'plain'], ['notice', 'Notice', 'bold'],
];

/** *bold* and _italic_ inside template texts. */
const runs = (s, rp = {}) => s.split(/(\*[^*]+\*|_[^_]+_|\t|\n)/).filter(Boolean).map(x => (x === '\t' ? '<span data-a="tab"></span>' : x === '\n' ? '<br>' : /^\*.+\*$/.test(x) ? span(x.slice(1, -1), { ...rp, b: 1 }) : /^_.+_$/.test(x) ? span(x.slice(1, -1), { ...rp, i: 1 }) : span(x, rp))).join('');
const span = (s, rp) => `<span data-r="${esc(key(rp))}">${esc(s)}</span>`;
const P = (s = '', st = 'Normal', pp = {}, rp = {}) => `<p data-s="${st}"${key(pp) ? ` data-p="${esc(key(pp))}"` : ''}>${runs(s, rp)}</p>`;
const field = (i, x = '1') => `<span data-a="fld" data-f="${esc(key({ i }))}">${x}</span>`;
export const today = () => new Date().toLocaleDateString(LANG, { day: 'numeric', month: 'long', year: 'numeric' });
const money = n => new Intl.NumberFormat(LANG, { style: 'currency', currency: { cs: 'CZK', pl: 'PLN', en: 'EUR' }[LANG] || 'EUR' }).format(n);
const dot = (id, lv = 0) => ({ num: { id, lv } });

/** Page number line for a footer: "3" or "Page 3 of 9". */
export const pageLine = (kind, al = 'center') => `<p data-s="Footer" data-p="${esc(key({ al }))}">${kind === 'of' ? t('Page {n} of {m}', { n: '\u0001', m: '\u0002' }).split(/([\u0001\u0002])/).map(x => (x === '\u0001' ? field('PAGE') : x === '\u0002' ? field('NUMPAGES') : x ? span(x, {}) : '')).join('') : field('PAGE')}</p>`;

export function makeDoc(id = 'blank', { design } = {}) {
  const tpl = TEMPLATES.find(x => x[0] === id) || TEMPLATES[0], name = t(tpl[0] === 'blank' ? 'Untitled' : tpl[1]);
  const doc = new WordDoc(`${name}.docx`, { styles: applyDesign(defaultStyles(), design || tpl[2]), sections: [newSection()] });
  if (tpl[0] !== 'blank' || design) for (const s of Object.values(doc.styles.map)) delete s.mod;
  doc.meta = { ...doc.meta, language: { en: 'en-US', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', cs: 'cs-CZ', pl: 'pl-PL' }[LANG] || LANG };
  const s = doc.sections[0], width = () => doc.sections[0].w - doc.sections[0].ml - doc.sections[0].mr;
  const set = patch => { doc.sections = [{ ...s, ...doc.sections[0], ...patch }]; };
  const foot = html => { doc.parts = { ...doc.parts, 'word/footer1.xml': { html } }; set({ ftr: { default: 'word/footer1.xml' } }); };
  const list = kind => { const a = String(Object.keys(doc.lists.abs).length + 1); doc.lists = { abs: { ...doc.lists.abs, [a]: { lv: LISTS[kind](), kind } }, nums: { ...doc.lists.nums, [a]: { abs: a, ov: {} } } }; doc.derive(); return a; };
  const table = (rows, ws, opts = {}) => { const sum = ws.reduce((a, b) => a + b, 0), w = width(); return makeTable(doc, rows.length, ws.length, w, { widths: ws.map(x => Math.round(x / sum * w * 10) / 10), cells: rows.map(r => r.map(c => (typeof c === 'string' ? runs(c) : c))), ...opts }); };
  const blocks = BODY[tpl[0]]?.({ doc, set, foot, list, table, width }) || [P()];
  doc.body = [{ sec: s.id, blocks }];
  doc.saved = doc.snapshot();
  return doc;
}
const LISTS = {
  bullet: () => Array.from({ length: 9 }, (_, i) => ({ f: 'bullet', t: ['•', '○', '▪'][i % 3], s: 1, j: 'left', u: 'tab', pp: { il: 18 * (i + 1) + 6, fi: -18 }, rp: {} })),
  decimal: () => Array.from({ length: 9 }, (_, i) => ({ f: ['decimal', 'lowerLetter', 'lowerRoman'][i % 3], t: `%${i + 1}.`, s: 1, j: 'left', u: 'tab', pp: { il: 18 * (i + 1) + 6, fi: -18 }, rp: {} })),
};
/** Table with own borders per cell; right: columns set flush right. */
function dress(tb, { right = [], head = '#0f766e', lines = '#d1d5db', bold = [] } = {}) {
  const L = { s: 'solid', w: 0.5, c: lines, p: 0 }, N = { s: 'none' };
  tb.dataset.t = key({ mar: [4, 6, 4, 6], look: 0 });
  [...tb.rows].forEach((tr, r) => [...tr.cells].forEach((td, c) => {
    td.dataset.c = key({ bd: { t: N, l: N, r: N, b: L }, ...(r === 0 && head ? { shd: head } : {}) });
    const p = td.querySelector('p'); p.dataset.p = key({ sa: 0, ...(right.includes(c) ? { al: 'right' } : {}) });
    for (const n of p.children) if (n.hasAttribute('data-r')) { const rp = JSON.parse(n.getAttribute('data-r') || '{}'); if (r === 0 && head) Object.assign(rp, { b: 1, color: '#ffffff' }); if (bold.includes(r)) rp.b = 1; n.setAttribute('data-r', key(rp)); }
  }));
  if (head) tb.rows[0].dataset.w = key({ head: 1 });
  return toHtml(tb);
}

const BODY = {
  letter: ({ set, width }) => {
    set({ mt: 62 });
    return [
      P(t('Your Name'), 'Normal', { sa: 0 }, { b: 1, size: 14, color: '#2f5496' }),
      P(`${t('Street 1')} · ${t('12345 City')} · name@example.com`, 'Normal', { sa: 34, bd: { b: { s: 'solid', w: 0.75, c: '#2f5496', p: 5 } } }, { size: 9, color: '#595959' }),
      P(t('Company'), 'Normal', { sa: 0 }), P(t('Contact person'), 'Normal', { sa: 0 }), P(t('Street 1'), 'Normal', { sa: 0 }), P(t('12345 City'), 'Normal', { sa: 26 }),
      P(today(), 'Normal', { al: 'right', sa: 20 }),
      P(t('Subject of the letter'), 'Normal', { sa: 14 }, { b: 1, size: 12 }),
      P(t('Dear Sir or Madam,')),
      P(t('In the first paragraph, say briefly why you are writing. Refer to an earlier conversation, an advert or an order number if there is one.')),
      P(t('Use the second paragraph for the details. Keep sentences short and put the most important point first.')),
      P(t('Close with what should happen next and by when.')),
      P(t('Kind regards'), 'Normal', { sb: 10, sa: 42 }), P(t('Your Name')),
    ].map(x => (void width, x));
  },
  report: ({ foot, list, table, set, doc }) => {
    foot(pageLine('of'));
    set({ title: true });
    doc.parts = { ...doc.parts, 'word/header1.xml': { html: P(t('Project report'), 'Header', { bd: { b: { s: 'solid', w: 0.5, c: '#bfbfbf', p: 3 } } }, { size: 9, color: '#595959' }) } };
    set({ hdr: { default: 'word/header1.xml' } });
    const b = list('bullet');
    return [
      P(t('Project report'), 'Title', { sb: 170 }), P(t('A subtitle that says what it is about'), 'Subtitle', { sa: 24 }), P(`${t('Your Name')}\n${today()}`, 'Normal', {}, { color: '#595959' }),
      `<div data-toc="${esc(key({ i: 'TOC \\o "1-3" \\h \\z \\u', s: 1, t: 1 }))}">${P(t('Contents'), 'TOCHeading', { pb: 1 })}</div>`,
      P(t('Summary'), 'Heading1', { pb: 1 }), P(t('Sum up the most important results in a few sentences. Many readers only read this page.')),
      P(t('Starting point'), 'Heading1'), P(t('Describe why the project was started and what it was meant to achieve.')),
      P(t('Goals'), 'Heading2'), ...[t('First goal'), t('Second goal'), t('Third goal')].map((x, i) => P(x, 'ListParagraph', { ...dot(b), sa: i === 2 ? 8 : 2 })),
      P(t('Results'), 'Heading1'), P(t('Present the results and support them with numbers.')),
      dress(table([[t('Item'), t('Planned'), t('Actual')], [t('Costs'), money(12000), money(11450)], [t('Duration'), t('{n} weeks', { n: 12 }), t('{n} weeks', { n: 13 })]], [3, 2, 2]), { right: [1, 2], head: '#2f5496' }),
      P(t('Outlook'), 'Heading1'), P(t('What are the next steps, and who takes care of them?')),
    ];
  },
  invoice: ({ foot, table }) => {
    foot(P(`${t('Your Name')} · IBAN DE00 0000 0000 0000 0000 00 · ${t('Tax number')} 00/000/00000`, 'Footer', { al: 'center' }, { size: 8.5, color: '#595959' }));
    return [
      P(t('Your Name'), 'Normal', { sa: 0 }, { b: 1, size: 15, color: '#0f766e' }), P(`${t('Street 1')} · ${t('12345 City')}`, 'Normal', { sa: 30 }, { size: 9, color: '#595959' }),
      P(t('Company'), 'Normal', { sa: 0 }), P(t('Street 1'), 'Normal', { sa: 0 }), P(t('12345 City'), 'Normal', { sa: 26 }),
      P(t('Invoice'), 'Title', { sa: 8 }, { size: 22 }),
      P(`${t('Invoice number')}:\t2026-001\n${t('Date')}:\t${today()}\n${t('Service period')}:\t${today()}`, 'Normal', { sa: 16, tabs: [{ p: 130, a: 'l' }] }),
      dress(table([[t('Description'), t('Quantity'), t('Price'), t('Amount')], [t('Consulting'), '8', money(90), money(720)], [t('Design'), '5', money(80), money(400)], [t('Total'), '', '', money(1120)]], [5, 1.6, 2, 2]), { right: [1, 2, 3], bold: [3] }),
      P(t('Please transfer the amount within 14 days to the account below.'), 'Normal', { sb: 18 }), P(t('Thank you for your order!')),
    ];
  },
  minutes: ({ table, list, foot }) => {
    foot(pageLine('of')); const b = list('decimal');
    return [
      P(t('Meeting minutes'), 'Title', { sa: 10 }),
      P(`*${t('Date')}:*\t${today()}\n*${t('Place')}:*\t${t('Meeting room 1')}\n*${t('Present')}:*\t${t('Names of the participants')}\n*${t('Minutes by')}:*\t${t('Your Name')}`, 'Normal', { sa: 14, tabs: [{ p: 110, a: 'l' }] }),
      P(t('Agenda'), 'Heading1'), ...[t('Review of the last meeting'), t('Current status'), t('Next steps')].map((x, i) => P(x, 'ListParagraph', { ...dot(b), sa: i === 2 ? 8 : 2 })),
      P(t('Decisions'), 'Heading1'), P(t('Write down what was decided, in one sentence per decision.')),
      P(t('Tasks'), 'Heading1'),
      dress(table([[t('Task'), t('Who'), t('By when')], [t('Prepare the offer'), t('Name'), t('Date')], [t('Book the room'), t('Name'), t('Date')], [' ', ' ', ' ']], [4, 2, 2])),
      P(t('Next meeting'), 'Heading1'), P(t('Date and time')),
    ];
  },
  essay: ({ foot }) => {
    foot(pageLine('n', 'right'));
    return [
      P(t('Title of the essay'), 'Title', { al: 'center', sb: 40, sa: 8 }, { size: 20 }), P(`${t('Your Name')}\n${t('Course, semester')}\n${today()}`, 'Normal', { al: 'center', sa: 30 }),
      P(t('Introduction'), 'Heading1'), P(t('Introduce the topic, ask your question and say how you are going to answer it.')),
      P(t('Main part'), 'Heading1'), P(t('Develop one thought per paragraph. Back up claims with sources; add them as footnotes with Insert > Footnote.')),
      P(t('A longer quotation is set apart like this.'), 'Quote'),
      P(t('Conclusion'), 'Heading1'), P(t('Answer the question from the introduction and name what remains open.')),
      P(t('References'), 'Heading1', { pb: 1 }), P(t('Last name, first name: Title. Place, year.'), 'Normal', { il: 24, fi: -24 }),
    ];
  },
  cancel: () => [
    P(`${t('Your Name')}\n${t('Street 1')}\n${t('12345 City')}`, 'Normal', { sa: 30 }), P(`${t('Company')}\n${t('Street 1')}\n${t('12345 City')}`, 'Normal', { sa: 26 }), P(today(), 'Normal', { al: 'right', sa: 20 }),
    P(t('Cancellation of my contract, customer number 000000'), 'Normal', { sa: 14 }, { b: 1 }), P(t('Dear Sir or Madam,')),
    P(t('I hereby cancel the contract named above as of the next possible date.')), P(t('Please confirm the cancellation and the date on which the contract ends in writing.')),
    P(t('I also withdraw any permission to collect payments from my account as of that date.')), P(t('Kind regards'), 'Normal', { sb: 10, sa: 42 }), P(t('Your Name')),
  ],
  notice: ({ set }) => {
    set({ mt: 90 });
    const C = { al: 'center' };
    return [P(t('Summer party'), 'Title', { ...C, sa: 10 }, { size: 46 }), P(t('Everyone is welcome!'), 'Subtitle', { ...C, sa: 34 }, { size: 20 }),
      P(t('Saturday, 3 pm'), 'Normal', { ...C, sa: 6 }, { b: 1, size: 24 }), P(t('In the courtyard'), 'Normal', { ...C, sa: 34 }, { size: 20 }),
      P(t('There will be barbecue, cake and music. Please bring your own plates and good spirits.'), 'Normal', { ...C, sa: 34 }, { size: 16 }),
      P(t('Questions? Call 0123 456789.'), 'Normal', { ...C, sb: 12, sa: 12, shd: '#fce7f3', bd: { t: { s: 'solid', w: 6, c: '#fce7f3', p: 0 }, b: { s: 'solid', w: 6, c: '#fce7f3', p: 0 } } }, { size: 14 })];
  },
};
