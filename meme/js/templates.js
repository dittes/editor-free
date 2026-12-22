// templates.js
// Ready-made memes: the drawn scenes with their caption boxes, and blank formats for your own
// pictures. Caption boxes start empty with a hint (ph) that is never exported.

import { makeText, makePanel, uid } from './doc.js';
import { artAsset } from './media.js';
import { t } from './i18n.js';

const T = (style, x, y, w, h, ph, more = {}) => ({ style, x, y, w, h, ph, ...more });
const top = (ph = 'When it finally happens', h = 150) => T('classic', 40, 24, 920, h, ph);
const low = (H, ph, h = 150) => T('classic', 40, H - h - 24, 920, h, ph);
const cell = (x, y, w, h, ph) => T('modern', x + 28, y + 28, w - 56, h - 56, ph, { align: 'center', max: 74 });

export const CATEGORIES = [['all', 'All'], ['blank', 'Your pictures'], ['react', 'Reactions'], ['choose', 'Decisions'], ['compare', 'Comparisons'], ['signs', 'Signs and charts']];

/** scene: a drawing from art.js with height ph. panels: blank format. */
export const TEMPLATES = [
  // Blank formats
  { id: 'classic', cat: 'blank', name: 'Top and bottom text', ph: 750, text: [top('Top text'), low(750, 'Bottom text')] },
  { id: 'above', cat: 'blank', name: 'Caption above', top: 190, ph: 700, text: [T('modern', 36, 24, 928, 142, 'Nobody:\nMe at 3 am:', { max: 62 })] },
  { id: 'beforeafter', cat: 'blank', name: 'Before and after', ph: 620, gap: 10, panels: [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]], text: [T('classic', 30, 490, 430, 110, 'Before', { max: 84 }), T('classic', 540, 490, 430, 110, 'After', { max: 84 })] },
  { id: 'fourcomic', cat: 'blank', name: 'Four-panel comic', ph: 1000, gap: 12, panels: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]], text: [[20, 385], [526, 385], [20, 891], [526, 891]].map(([x, y], i) => T('label', x, y, 454, 96, ['First', 'Then', 'Suddenly', 'The end'][i], { max: 48 })) },
  { id: 'starter', cat: 'blank', name: 'Starter pack', top: 150, ph: 860, gap: 14, panels: [0, 1, 2, 3, 4, 5].map(i => [(i % 3) / 3, Math.floor(i / 3) / 2, 1 / 3, 0.5]), text: [T('modern', 30, 20, 940, 110, 'The “works from home” starter pack', { align: 'center', max: 64 })] },
  { id: 'poster', cat: 'blank', name: 'Motivational poster', top: 70, ph: 640, bottom: 250, bar: '#0b0b0d', bg: '#0b0b0d', panels: [[0.07, 0, 0.86, 1]], line: '#0b0b0d', text: [T('poster', 70, 730, 860, 110, 'Procrastination', { max: 88 }), T('poster', 100, 846, 800, 86, 'Why do it today when tomorrow is still completely free?', { upper: false, max: 34 })] },
  { id: 'alignment', cat: 'blank', name: 'Alignment chart', ph: 1000, gap: 10, panels: [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => [(i % 3) / 3, Math.floor(i / 3) / 3, 1 / 3, 1 / 3]), text: ['Lawful good', 'Neutral good', 'Chaotic good', 'Lawful neutral', 'True neutral', 'Chaotic neutral', 'Lawful evil', 'Neutral evil', 'Chaotic evil'].map((s, i) => T('label', (i % 3) * 336.6 + 12, Math.floor(i / 3) * 336.6 + 254, 303, 64, s, { max: 36, text: true })) },

  // Reactions
  { id: 'sideeye', cat: 'react', name: 'Side-eye cat', ph: 760, text: [top('When they say “quick question”')] },
  { id: 'capyzen', cat: 'react', name: 'Unbothered capybara', ph: 1000, text: [top('Three deadlines tomorrow'), low(1000, 'Me', 110)] },
  { id: 'goose', cat: 'react', name: 'Loud goose', ph: 820, text: [T('bubble', 460, 76, 460, 248, 'Has anyone seen my keys?', { max: 76 })] },
  { id: 'toast', cat: 'react', name: 'Sad toast', ph: 820, text: [top('Fell butter side down')] },
  { id: 'waiting', cat: 'react', name: 'Still waiting', ph: 900, text: [T('classic', 40, 24, 760, 150, 'Me waiting for a reply', { max: 92 }), low(900, 'Since 2019', 110)] },
  { id: 'boat', cat: 'react', name: 'Everything is under control', ph: 860, text: [top('How is the project going?'), low(860, 'Great!', 110)] },
  { id: 'champion', cat: 'react', name: 'Small victory', ph: 860, text: [low(860, 'Put on matching socks', 130)] },
  { id: 'monday', cat: 'react', name: 'Monday cat', ph: 780, text: [low(780, 'It is only 9:04', 130)] },
  { id: 'conspiracy', cat: 'react', name: 'It is all connected', ph: 900, text: [low(900, 'Me explaining the plot', 120)] },
  { id: 'shocked', cat: 'react', name: 'Shocked penguin', ph: 820, text: [top('Checks bank account', 130)] },
  { id: 'coolpotato', cat: 'react', name: 'Cool potato', ph: 860, text: [top('Said “you too” to the waiter', 140), low(860, 'No regrets', 120)] },

  // Decisions
  { id: 'noyes', cat: 'choose', name: 'No, thanks. Yes, please!', ph: 1000, text: [cell(500, 0, 500, 500, 'Going to bed early'), cell(500, 500, 500, 500, 'One more episode')] },
  { id: 'doors', cat: 'choose', name: 'Two doors', ph: 1000, text: [T('modern', 145, 230, 230, 150, 'Save money', { align: 'center', max: 46 }), T('modern', 625, 230, 230, 150, 'Order food', { align: 'center', max: 46 }), top('My brain at 6 pm', 120)] },
  { id: 'fork', cat: 'choose', name: 'Fork in the road', ph: 1000, text: [T('modern', 130, 130, 325, 170, 'Do the work', { align: 'center', max: 52 }), T('modern', 542, 240, 325, 170, 'Clean the whole kitchen', { align: 'center', max: 52 }), T('label', 330, 920, 340, 66, 'Me', { max: 52 })] },
  { id: 'scale', cat: 'choose', name: 'What weighs more', ph: 900, text: [T('label', 20, 660, 310, 110, 'One tiny mistake', { max: 44 }), T('label', 675, 396, 310, 110, 'Everything I did right', { max: 44 }), top('My brain at night', 100)] },
  { id: 'tug', cat: 'choose', name: 'Tug of war', ph: 720, text: [T('label', 20, 90, 380, 110, 'Weekend plans', { max: 50 }), T('label', 600, 90, 380, 110, 'The couch', { max: 50 }), T('label', 380, 400, 240, 70, 'Me', { max: 50 })] },
  { id: 'angels', cat: 'choose', name: 'Two voices', ph: 820, text: [T('label', 20, 180, 300, 150, 'Drink some water', { max: 44 }), T('label', 680, 180, 300, 150, 'Third coffee!', { max: 44 }), T('label', 300, 700, 400, 80, 'Me', { max: 60 })] },

  // Comparisons
  { id: 'expect', cat: 'compare', name: 'Expectation and reality', ph: 560, top: 110, text: [T('modern', 20, 16, 460, 80, 'Expectation', { align: 'center', max: 58, text: true }), T('modern', 520, 16, 460, 80, 'Reality', { align: 'center', max: 58, text: true })] },
  { id: 'levels', cat: 'compare', name: 'Four levels of potato', ph: 1400, text: ['Writing a list', 'Losing the list', 'Making a list of lost lists', 'Doing it without a list'].map((s, i) => cell(0, i * 350, 500, 350, s)) },
  { id: 'panic', cat: 'compare', name: 'Calm and panic', ph: 1000, text: [cell(500, 0, 500, 500, 'The exam is in a month'), cell(500, 500, 500, 500, 'The month is over')] },
  { id: 'plan', cat: 'compare', name: 'The plan has a catch', ph: 860, text: [[0, 0, 'Buy vegetables'], [500, 0, 'Cook every day'], [0, 430, 'Vegetables go bad'], [500, 430, 'Vegetables go bad']].map(([x, y, s]) => T('modern', x + 224, y + 68, 232, 190, s, { align: 'center', max: 42 })) },
  { id: 'fish', cat: 'compare', name: 'Always a bigger fish', ph: 640, text: [T('label', 20, 390, 230, 80, 'My salary', { max: 40 }), T('label', 270, 410, 240, 80, 'Rent', { max: 44 }), T('label', 590, 480, 390, 90, 'Everything else', { max: 54 })] },
  { id: 'versus', cat: 'compare', name: 'Me and the problem', ph: 860, text: [T('label', 20, 500, 300, 80, 'Me', { max: 54 }), T('label', 540, 760, 440, 90, 'One unread e-mail', { max: 54 })] },

  // Signs and charts
  { id: 'sign', cat: 'signs', name: 'Cat with a sign', ph: 1000, text: [T('marker', 165, 580, 670, 270, 'Naps are productive', { max: 110 })] },
  { id: 'board', cat: 'signs', name: 'Capybara explains', ph: 760, text: [T('marker', 425, 105, 480, 350, 'Step 1: stay calm\nStep 2: snacks', { max: 72 })] },
  { id: 'news', cat: 'signs', name: 'Goose news', ph: 640, text: [T('social', 30, 486, 940, 78, 'Breaking: toast lands on its feet', { bg: '#c81e2b', max: 50, align: 'left' }), T('modern', 36, 572, 930, 56, 'Experts are speechless. The goose is not.', { max: 34 })] },
  { id: 'roadsign', cat: 'signs', name: 'Road sign', ph: 1000, text: [T('modern', 290, 280, 420, 280, 'Slow! Adults trying their best', { align: 'center', max: 76 })] },
  { id: 'iceberg', cat: 'signs', name: 'Iceberg', ph: 1300, text: [T('label', 390, 200, 280, 90, 'What people see', { max: 38 }), ...['Tabs open', 'Doubts', 'Coffee', 'Snacks at 2 am'].map((s, i) => T('label', 260 + i * 20, 390 + i * 190, 520 - i * 40, 100, s, { max: 54 }))] },
  { id: 'pie', cat: 'signs', name: 'Pie chart', ph: 900, text: [T('modern', 40, 40, 920, 170, 'What I do on my computer', { align: 'center', max: 72 }), T('modern', 716, 350, 264, 120, 'Work', { max: 42 }), T('modern', 716, 550, 264, 120, 'Look for the right song to work to', { max: 42 })] },
  { id: 'definition', cat: 'signs', name: 'Dictionary entry', ph: 640, panels: [], bg: '#fffdf7', text: [T('poster', 70, 60, 860, 130, 'Weekend', { upper: false, align: 'left', max: 110, color: '#1b1b1f' }), T('poster', 70, 200, 860, 60, '[ˈwiːkˌɛnd] · noun', { upper: false, align: 'left', max: 38, color: '#6b6b75' }), T('poster', 70, 290, 860, 290, '1. Two days in which you plan to do everything and then do nothing.', { upper: false, align: 'left', valign: 'top', max: 52, color: '#1b1b1f' })] },
];
export const byId = id => TEMPLATES.find(x => x.id === id);
const isScene = tpl => !['blank'].includes(tpl.cat) && tpl.id !== 'definition';

/** The document data and assets of a template. */
export async function buildTemplate(id) {
  const tpl = byId(id), assets = [];
  const data = { top: tpl.top || 0, bottom: tpl.bottom || 0, ph: tpl.ph, gap: tpl.gap || 0, barColor: tpl.bar || '#ffffff', bg: tpl.bg || '#ffffff', lineColor: tpl.line || '#ffffff' };
  if (isScene(tpl)) {
    const a = await artAsset(id);
    assets.push(a);
    data.panels = [makePanel(0, 0, 1, 1, { asset: a.id, color: '#ffffff' })];
    data.out = 1200;
  } else data.panels = (tpl.panels || [[0, 0, 1, 1]]).map(p => makePanel(...p));
  data.objects = tpl.text.map(({ style, ph, text, ...box }) => makeText(style, { ...box, id: uid(), ph: t(ph), text: text ? t(ph) : '' }));
  return { data, assets };
}

// ─── Panel layouts for "Layout" ───────────────────────────────────────────────

const grid = (c, r) => Array.from({ length: c * r }, (_, i) => [(i % c) / c, Math.floor(i / c) / r, 1 / c, 1 / r]);
export const LAYOUTS = [
  ['1', 'One picture', grid(1, 1)], ['2h', 'Two side by side', grid(2, 1)], ['2v', 'Two stacked', grid(1, 2)],
  ['3h', 'Three side by side', grid(3, 1)], ['3v', 'Three stacked', grid(1, 3)], ['4', 'Four', grid(2, 2)],
  ['1+2', 'One large, two small', [[0, 0, 1, 0.6], [0, 0.6, 0.5, 0.4], [0.5, 0.6, 0.5, 0.4]]], ['1|2', 'One tall, two small', [[0, 0, 0.6, 1], [0.6, 0, 0.4, 0.5], [0.6, 0.5, 0.4, 0.5]]],
  ['4v', 'Four rows', grid(1, 4)], ['2x4', 'Eight', grid(2, 4)], ['6', 'Six', grid(3, 2)], ['9', 'Nine', grid(3, 3)],
];
