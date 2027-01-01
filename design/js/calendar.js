// calendar.js
// A month as one object: names of the month and the days in the language of the editor.

import { outline } from './text.js';
import { LANG } from './i18n.js';
import { shapePath } from './shapes.js';

export const monthName = (y, m, lang = LANG) => { const s = new Intl.DateTimeFormat(lang, { month: 'long' }).format(new Date(y, m, 1)); return s[0].toLocaleUpperCase(lang) + s.slice(1); };
const dayName = (i, lang) => new Intl.DateTimeFormat(lang, { weekday: 'short' }).format(new Date(2024, 0, 7 + i)).replace('.', '').slice(0, 2);

/** o: { year, month (0–11), sunday (week starts on Sunday), head (show the month), grid, font, wt, cols: [text, accent, lines] } */
export function calendarKids(o) {
  const kids = [], [ink, accent, line] = o.cols, lang = o.lang || LANG, first = new Date(o.year, o.month, 1).getDay(), lead = o.sunday ? first : (first + 6) % 7, days = new Date(o.year, o.month + 1, 0).getDate();
  const top = o.head ? o.h * 0.17 : 0, dh = o.h * 0.1, rows = 6, cw = o.w / 7, ch = (o.h - top - dh) / rows, size = Math.min(cw * 0.42, ch * (o.grid ? 0.3 : 0.56));
  let waiting = false;
  const put = (text, x, y, w, sz, fill, align = 'center', wt = o.wt) => {
    const out = outline({ text, w, h: sz, size: sz, font: o.font, wt, align, lh: 1, ls: 0 });
    if (!out) { waiting = true; return; }
    if (out.d) kids.push({ k: 'g', m: [1, 0, 0, 1, x, y], kids: [{ k: 'p', d: out.d, fill }] });
  };
  if (o.head) put(monthName(o.year, o.month, lang), 0, top * 0.1, o.w, Math.min(top * 0.62, o.w * 0.12), accent, o.grid ? 'left' : 'center', 700);
  for (let i = 0; i < 7; i++) put(dayName((i + (o.sunday ? 0 : 1)) % 7, lang), i * cw, top + dh * 0.15, cw, Math.min(dh * 0.5, cw * 0.34), accent, 'center', 700);
  if (o.grid) for (let r = 0; r < Math.ceil((lead + days) / 7); r++) for (let c = 0; c < 7; c++) kids.push({ k: 'g', m: [1, 0, 0, 1, c * cw, top + dh + r * ch], kids: [{ k: 'p', d: shapePath('rect', cw, ch), stroke: line, sw: Math.max(0.5, o.w * 0.0015) }] });
  for (let d = 1; d <= days; d++) {
    const i = lead + d - 1, c = i % 7, r = Math.floor(i / 7), off = o.sunday ? c === 0 : c === 6, x = c * cw, y = top + dh + r * ch;
    put(String(d), x + (o.grid ? cw * 0.1 : 0), y + (o.grid ? ch * 0.1 : (ch - size) / 2), o.grid ? cw * 0.8 : cw, size, off ? accent : ink, o.grid ? 'left' : 'center');
  }
  return { kids, waiting };
}
