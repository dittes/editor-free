// footer.js
// Slide numbers and the footer line. They belong to the deck, not to a slide:
// deck.footer = { num, text, skipTitle }. Every view and export asks footerObjects
// for the text boxes to draw on a slide.

import { newText } from './doc.js';

export const NUM_ID = 'footer-num', TEXT_ID = 'footer-text';

export function footerObjects(slide, deck) {
  const f = deck.footer;
  if (!f || (!f.num && !f.text)) return [];
  const i = deck.slides?.indexOf(slide) ?? -1;
  if (i < 0 || (f.skipTitle && (i === 0 || slide.layout === 'title'))) return [];
  const box = { y: 0.93, h: 0.05, size: 11, valign: 'middle', font: 'body', color: 'muted' };
  const out = [];
  if (f.text) out.push(newText({ ...box, id: TEXT_ID, x: 0.06, w: 0.7, paras: [{ runs: [{ t: f.text }], align: 'left', bullet: null, level: 0 }] }));
  if (f.num) out.push(newText({ ...box, id: NUM_ID, x: 0.84, w: 0.1, paras: [{ runs: [{ t: String(i + 1) }], align: 'right', bullet: null, level: 0 }] }));
  return out;
}
