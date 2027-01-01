// templates.js
// Builds the designs listed in templates-*.js. A template is written in the measures of its format: mm and pt for print,
// pixels for screens. Words are looked up in the language of the editor and shrink until they fit their box.

import { text, shape, line, image, makeId } from './doc.js';
import { format, toUnits } from './formats.js';
import { shrink, fitBox } from './text.js';
import { loadFor } from './fonts.js';
import { LANG } from './i18n.js';
import { artOf } from './art.js';
import PRINT from './templates-print.js';
import SOCIAL from './templates-social.js';
import CARDS from './templates-cards.js';

let WORDS = {};
if (LANG !== 'en') try { WORDS = (await import(`./words-${LANG}.js`)).default; } catch (err) { console.info('words', err); }
const missing = new Set();
window.__missingWords = () => [...missing];
let collect = null;
const tr = s => { if (collect && /\p{L}{2}/u.test(s)) collect.add(s); if (LANG === 'en' || !/\p{L}{2}/u.test(s)) return s; if (WORDS[s] === undefined) { missing.add(s); return s; } return WORDS[s]; };

export const CATEGORIES = [['flyer', 'Flyers'], ['poster', 'Posters'], ['post', 'Social posts'], ['story', 'Stories'], ['banner', 'Banners and thumbnails'], ['card', 'Business cards'], ['certificate', 'Certificates'], ['invitation', 'Invitations and cards'], ['menu', 'Menus and price lists'], ['voucher', 'Vouchers and tickets'], ['calendar', 'Calendars'], ['small', 'Labels, badges, bookmarks']];

/** The words the template lists are written with. k = units per measure, pt = units per text size. */
function pen(f, c, pair) {
  const k = toUnits(1, f.unit), pt = f.unit === 'px' ? 1 : 96 / 72, out = [];
  const put = o => { out.push(o); return o; }, opt = o => { const q = { ...o }; for (const n of ['sw', 'r']) if (q[n]) q[n] *= k; if (q.shadow) q.shadow = { x: 0, c: '#000000', o: 0.3, ...q.shadow, y: (q.shadow.y ?? 1) * k, b: (q.shadow.b ?? 4) * k }; return q; };
  const words = (font, wt) => (s, x, y, w, h, size, fill, o = {}) => {
    const { lines = 0, raw, ...rest } = o;
    return put(Object.assign(text({ text: raw ? s : tr(s), x: x * k, y: y * k, w: w * k, size: size * pt, font, wt, fill, lh: 1.2, ...opt(rest) }), { h: 0, _h: h * k, _lines: lines }));
  };
  const P = {
    W: f.w, H: f.h, out, c,
    /** heading, body and any other font */
    h: words(pair[0], 700), t: words(pair[1], 400), f: (font, ...a) => words(font, 400)(...a),
    b: (x, y, w, h, fill, o) => put(shape('rect', { x: x * k, y: y * k, w: w * k, h: h * k, fill, ...opt(o) })),
    s: (id, x, y, w, h, fill, o) => put(shape(id, { x: x * k, y: y * k, w: w * k, h: h * k, fill, ...opt(o) })),
    /** picture in a frame: a scene the user replaces with a photo */
    i: (id, x, y, w, h, o = {}) => put(image({ art: `sc-${id}`, x: x * k, y: y * k, w: w * k, h: h * k, ...opt(o) })),
    /** drawing, w wide, in its own proportions */
    a: (id, x, y, w, cols, o) => { const A = artOf(id); return put({ id: makeId(), type: 'art', art: id, x: x * k, y: y * k, w: w * k, h: w * k * A.h / A.w, rot: 0, op: 1, cols: (cols || A.cols).slice(0, A.cols.length), ...opt(o) }); },
    l: (x1, y1, x2, y2, stroke, sw, o) => { const len = Math.hypot(x2 - x1, y2 - y1) * k, hh = Math.max(4, sw * k * 2); return put(line({ x: (x1 + x2) / 2 * k - len / 2, y: (y1 + y2) / 2 * k - hh / 2, w: len, h: hh, rot: Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI, stroke, sw: sw * k, ...o })); },
    q: (data, x, y, s, fill, bg = null, o) => put({ id: makeId(), type: 'qr', data, x: x * k, y: y * k, w: s * k, h: s * k, rot: 0, op: 1, fill, bg, ...o }),
    cal: (year, month, x, y, w, h, font, cols, o) => put({ id: makeId(), type: 'calendar', year, month, x: x * k, y: y * k, w: w * k, h: h * k, rot: 0, op: 1, font, wt: 400, sunday: false, head: true, grid: false, cols, ...o }),
    /** objects made inside belong together */
    g: fn => { const n = out.length; fn(); const grp = makeId('g'); for (const o of out.slice(n)) o.grp = grp; },
    lock: () => { out.at(-1).lock = true; },
  };
  return P;
}

export const TEMPLATES = [...PRINT, ...SOCIAL, ...CARDS].map(([id, cat, fmt, name, words, pal, pair, pages]) => ({ id, cat, fmt, name, words, pal, pair, pages: [].concat(pages) }));
export const byId = id => TEMPLATES.find(x => x.id === id);

/** The data of a new design from a template. */
export async function buildTemplate(id, { first = false } = {}) {
  const T = byId(id), f = format(T.fmt), data = { w: toUnits(f.w, f.unit), h: toUnits(f.h, f.unit), unit: f.unit, palette: T.pal, pair: T.pair, pages: [] };
  for (const page of first ? T.pages.slice(0, 1) : T.pages) {
    const P = pen(f, T.pal, T.pair), bg = page(P, T.pal) ?? '#ffffff', list = P.out;
    await loadFor(list);
    for (const o of list) if (o.type === 'text') {
      const room = o._h, lines = o._lines; delete o._h; delete o._lines;
      shrink(o, room, lines);
      const y = o.y; o.h = 0; const va = o.va; delete o.va; fitBox(o); o.y = y + ({ middle: 0.5, bottom: 1 }[va] || 0) * (room - o.h); if (va) o.va = va;
    }
    data.pages.push({ id: makeId('p'), bg, objects: list });
  }
  return data;
}
/** Every English word of every template, for the translation check. */
export function allWords() {
  collect = new Set();
  for (const T of TEMPLATES) for (const page of T.pages) page(pen(format(T.fmt), T.pal, T.pair), T.pal);
  const out = [...collect]; collect = null;
  return out;
}
