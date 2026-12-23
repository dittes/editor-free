// templates.js
// Ready-made PDFs: fillable forms, planners, checklists and writing paper. Each one is
// drawn with pdf-lib as vectors and real form fields, in the language of the interface,
// so it can be filled in on screen or printed and filled in by hand.

import { pdfLib, fontkit } from './lib.js';
import { t, LANG } from './i18n.js';

export const GROUPS = [['forms', 'Forms'], ['planners', 'Planners'], ['lists', 'Checklists'], ['paper', 'Writing paper']];

export const TEMPLATES = [
  { id: 'registration', group: 'forms', name: 'Registration form', desc: 'For events, courses and clubs, with a signature' },
  { id: 'feedback', group: 'forms', name: 'Feedback form', desc: 'Ratings to tick and room for comments' },
  { id: 'order', group: 'forms', name: 'Order form', desc: 'Customer details and a table of items' },
  { id: 'week', group: 'planners', name: 'Weekly planner', desc: 'Seven days and notes on one page' },
  { id: 'month', group: 'planners', name: 'Monthly calendar', desc: 'Any month, with room to write in every day', month: true },
  { id: 'day', group: 'planners', name: 'Daily planner', desc: 'Schedule, priorities, tasks and notes' },
  { id: 'meals', group: 'planners', name: 'Meal planner', desc: 'Three meals a day and a shopping list' },
  { id: 'todo', group: 'lists', name: 'To-do list', desc: 'Tasks to tick off, with due dates' },
  { id: 'packing', group: 'lists', name: 'Packing list', desc: 'What to take on a trip, sorted by topic' },
  { id: 'cleaning', group: 'lists', name: 'Cleaning schedule', desc: 'Household jobs for every day of the week' },
  { id: 'lined', group: 'paper', name: 'Lined paper', desc: 'Lines 8 mm apart with a margin', pages: true },
  { id: 'squared', group: 'paper', name: 'Squared paper', desc: '5 mm squares', pages: true },
  { id: 'dotted', group: 'paper', name: 'Dotted paper', desc: 'A dot every 5 mm', pages: true },
  { id: 'music', group: 'paper', name: 'Music paper', desc: 'Empty staves for notes', pages: true },
];

export const COLORS = ['#2563eb', '#0f766e', '#b45309', '#be185d', '#7c3aed', '#475569'];
const SIZES = { a4: [595.28, 841.89], letter: [612, 792] };
const US = LANG === 'en' && /^en-(US|CA)$/.test(navigator.language);
export const defaultSize = () => (US ? 'letter' : 'a4');
/** Weeks start on Sunday in the US and Canada, otherwise on Monday. */
const FIRST = US ? 0 : 1;

const MM = 72 / 25.4, INK = '#1f2937', SOFT = '#64748b', LINE = '#cbd5e1', PALE = '#f1f5f9';
/** pdf-lib gives fields a white box with a black frame unless told otherwise. */
const BARE = { borderWidth: 0, borderColor: undefined, backgroundColor: undefined };
const cap = s => s.charAt(0).toLocaleUpperCase(LANG) + s.slice(1);
/** Names of the days, starting with the first day of the week. */
const dayNames = (style = 'long') => Array.from({ length: 7 }, (_, i) => cap(new Intl.DateTimeFormat(LANG, { weekday: style }).format(new Date(2024, 0, 7 + FIRST + i))));
const weekend = i => (i + FIRST) % 7 === 0 || (i + FIRST) % 7 === 6;

const FONT_DIR = new URL('../vendor/pdfjs/standard_fonts/', import.meta.url).href;
const fontFile = {};
const loadFont = name => (fontFile[name] ||= fetch(FONT_DIR + name).then(r => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.arrayBuffer(); }).catch(err => { delete fontFile[name]; throw err; }));

/** One page to draw on, measured in points from the top left corner. */
class Sheet {
  constructor(ctx, landscape = false) {
    Object.assign(this, ctx);
    [this.W, this.H] = landscape ? [ctx.size[1], ctx.size[0]] : ctx.size;
    this.page = ctx.doc.addPage([this.W, this.H]);
    this.M = 46;
    this.w = this.W - 2 * this.M;
  }

  col(hex) { const n = parseInt(hex.slice(1), 16); return this.lib.rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); }

  tint(k = 0.9) { const n = parseInt(this.color.slice(1), 16), f = v => Math.round(v + (255 - v) * k).toString(16).padStart(2, '0'); return `#${f(n >> 16)}${f((n >> 8) & 255)}${f(n & 255)}`; }

  /** Text with its baseline at y. It shrinks when it is wider than w. */
  text(s, x, y, { size = 10, bold = false, color = INK, w = Infinity, align = 'left' } = {}) {
    const font = bold ? this.bold : this.font;
    let tw = font.widthOfTextAtSize(s, size);
    if (tw > w) { size *= w / tw; tw = w; }
    if (align === 'right') x += (w === Infinity ? 0 : w) - tw;
    if (align === 'center') x += ((w === Infinity ? 0 : w) - tw) / 2;
    this.page.drawText(s, { x, y: this.H - y, size, font, color: this.col(color) });
    return tw;
  }

  line(x1, y1, x2, y2, { color = LINE, width = 0.75, ...o } = {}) { this.page.drawLine({ start: { x: x1, y: this.H - y1 }, end: { x: x2, y: this.H - y2 }, thickness: width, color: this.col(color), ...o }); }

  rect(x, y, w, h, { fill, stroke, width = 0.75 } = {}) { this.page.drawRectangle({ x, y: this.H - y - h, width: w, height: h, ...(fill ? { color: this.col(fill) } : {}), ...(stroke ? { borderColor: this.col(stroke), borderWidth: width } : {}) }); }

  title(s, sub) {
    this.rect(this.M, 40, 26, 4, { fill: this.color });
    this.text(s, this.M, 72, { size: 23, bold: true, w: this.w });
    if (sub) this.text(sub, this.M, 90, { size: 10, color: SOFT, w: this.w });
    return sub ? 112 : 96;
  }

  section(s, y) { this.text(s, this.M, y, { size: 11.5, bold: true, color: this.color }); this.line(this.M, y + 6, this.W - this.M, y + 6, { color: this.color, width: 1 }); return y + 20; }

  // ─── Form fields ───

  name(label) {
    const base = label.replace(/[.\s]+/g, ' ').trim() || 'Field', n = (this.names.get(base) || 0) + 1;
    this.names.set(base, n);
    return n > 1 ? `${base} ${n}` : base;
  }

  tip(f, label) { f.acroField.dict.set(this.lib.PDFName.of('TU'), this.lib.PDFHexString.fromText(label)); }

  field(label, x, y, w, h, { size = 10, multiline = false, value = '' } = {}) {
    const f = this.form.createTextField(this.name(label));
    if (multiline) f.enableMultiline();
    f.addToPage(this.page, { x, y: this.H - y - h, width: w, height: h, ...BARE, font: this.font, textColor: this.col(INK) });
    f.setFontSize(size);
    if (value) f.setText(value);
    this.tip(f, label);
  }

  check(label, x, y, s = 10) {
    // The box itself is part of the page, so it looks the same in every viewer
    this.rect(x, y, s, s, { fill: '#ffffff', stroke: SOFT, width: 0.9 });
    const f = this.form.createCheckBox(this.name(label));
    f.addToPage(this.page, { x, y: this.H - y - s, width: s, height: s, ...BARE, textColor: this.col(this.color) });
    this.tip(f, label);
  }

  /** One choice out of several: round buttons at the given places. */
  radio(label, spots, s = 11) {
    const f = this.form.createRadioGroup(this.name(label));
    for (const [value, x, y] of spots) {
      this.page.drawEllipse({ x: x + s / 2, y: this.H - y - s / 2, xScale: s / 2, yScale: s / 2, color: this.col('#ffffff'), borderColor: this.col(SOFT), borderWidth: 0.9 });
      f.addOptionToPage(value, this.page, { x, y: this.H - y - s, width: s, height: s, ...BARE, textColor: this.col(this.color) });
    }
    this.tip(f, label);
  }

  /** Small label with a box to write in below it; several in one row share the width by weight. */
  boxes(y, items, h = 22) {
    const gap = 12, sum = items.reduce((a, i) => a + (i[1] || 1), 0);
    let x = this.M;
    for (const [label, weight = 1, opt] of items) {
      const w = (this.w - gap * (items.length - 1)) * weight / sum;
      this.text(label, x, y + 8, { size: 8.5, color: SOFT, w });
      this.rect(x, y + 12, w, h, { fill: '#ffffff', stroke: LINE });
      this.field(label, x + 3, y + 13, w - 6, h - 2, opt);
      x += w + gap;
    }
    return y + 12 + h + 10;
  }

  /** "Label ______" on one line. */
  blank(label, x, y, w) {
    const tw = this.text(label, x, y, { size: 10, color: SOFT, w: w * 0.6 }) + 8;
    this.line(x + tw, y + 3, x + w, y + 3, { color: SOFT });
    this.field(label, x + tw, y - 11, w - tw, 14);
  }

  tick(label, x, y, w) { this.check(label, x, y - 9); this.text(label, x + 17, y, { size: 10, w: w - 17 }); }

  /** Two lines to sign on, near the bottom of the page. */
  sign(y) {
    const w = (this.w - 30) / 2;
    [t('Place, date'), t('Signature')].forEach((s, i) => {
      const x = this.M + i * (w + 30);
      this.line(x, y, x + w, y, { color: SOFT });
      this.text(s, x, y + 12, { size: 8.5, color: SOFT, w });
      if (!i) this.field(s, x, y - 18, w, 17);
    });
  }

  /** Table frame with a coloured head. cols: [label, weight, align]; returns the x positions. */
  grid(x, y, w, head, rowH, rows, cols, { zebra = true } = {}) {
    const sum = cols.reduce((a, c) => a + c[1], 0), xs = [x];
    for (const c of cols) xs.push(xs.at(-1) + w * c[1] / sum);
    for (let r = 1; zebra && r < rows; r += 2) this.rect(x, y + head + r * rowH, w, rowH, { fill: PALE });
    this.rect(x, y, w, head, { fill: this.color });
    cols.forEach(([s, , al = 'left'], i) => s && this.text(s, xs[i] + 5, y + head / 2 + 3.5, { size: 9.5, bold: true, color: '#ffffff', w: xs[i + 1] - xs[i] - 10, align: al }));
    for (let r = 1; r <= rows; r++) this.line(x, y + head + r * rowH, x + w, y + head + r * rowH, { width: 0.6 });
    for (const v of xs) this.line(v, y + head, v, y + head + rows * rowH, { width: 0.6 });
    return xs;
  }
}

const fill = (from, to, step) => Math.max(1, Math.floor((to - from) / step + 0.001));

const DRAW = {
  registration(p) {
    let y = p.title(t('Registration form'), t('Please fill in the form and return it to the organiser.'));
    y = p.section(t('Personal details'), y + 6);
    y = p.boxes(y, [[t('First name')], [t('Last name')]]);
    y = p.boxes(y, [[t('Date of birth')], [t('Phone')]]);
    y = p.boxes(y, [[t('Street and number')]]);
    y = p.boxes(y, [[t('Postcode')], [t('Town'), 3]]);
    y = p.boxes(y, [[t('E-mail')]]);
    y = p.section(t('I would like to register for'), y + 12);
    y = p.boxes(y, [[t('Event or course'), 3], [t('Date')], [t('Number of people')]]);
    y = p.boxes(y, [[t('Wishes, allergies or questions'), 1, { multiline: true }]], p.H - y - 204);
    p.tick(t('I accept the terms of participation.'), p.M, y + 12, p.w);
    p.tick(t('You may use my details to organise this event.'), p.M, y + 30, p.w);
    p.tick(t('Please keep me informed about future events by e-mail.'), p.M, y + 48, p.w);
    p.sign(p.H - 62);
  },
  feedback(p) {
    let y = p.title(t('Feedback form'), t('Your opinion helps us get better. Thank you for your time!'));
    y = p.boxes(y, [[t('Name (optional)'), 2], [t('Date')]]) + 6;
    const marks = [t('Very good'), t('Good'), t('Fair'), t('Poor')], rows = [t('Overall impression'), t('Quality'), t('Friendliness'), t('Speed'), t('Value for money'), t('Information beforehand')], h = 25;
    const xs = p.grid(p.M, y, p.w, 24, h, rows.length, [[t('How do you rate us?'), 2.6], ...marks.map(m => [m, 1, 'center'])]);
    rows.forEach((s, r) => {
      const yy = y + 24 + r * h;
      p.text(s, p.M + 5, yy + 16, { w: xs[1] - xs[0] - 10 });
      p.radio(s, marks.map((m, i) => [m, (xs[i + 1] + xs[i + 2]) / 2 - 5.5, yy + 7]));
    });
    y += 24 + rows.length * h + 18;
    p.text(t('Would you recommend us?'), p.M, y + 10, { bold: true });
    const yn = [t('Yes'), t('Maybe'), t('No')], x0 = p.M + p.w * 0.45, step = p.w * 0.55 / 3;
    p.radio(t('Would you recommend us?'), yn.map((s, i) => [s, x0 + i * step, y]));
    yn.forEach((s, i) => p.text(s, x0 + i * step + 17, y + 10, { w: step - 22 }));
    y += 28;
    const h2 = (p.H - 50 - y - 3 * 22) / 3;
    for (const s of [t('What did you like most?'), t('What can we do better?'), t('Anything else you would like to say?')]) y = p.boxes(y, [[s, 1, { multiline: true }]], h2);
  },
  order(p) {
    let y = p.title(t('Order form'));
    y = p.boxes(y, [[t('Name or company'), 2], [t('Customer number')]]);
    y = p.boxes(y, [[t('Street and number'), 3], [t('Postcode')], [t('Town'), 2]]);
    y = p.boxes(y, [[t('E-mail'), 2], [t('Phone')], [t('Order date')]]) + 6;
    const h = 23, n = fill(y + 24, p.H - 218, h), cols = [[t('Item no.'), 1.1], [t('Description'), 3.6], [t('Quantity'), 0.95, 'right'], [t('Unit price'), 1.2, 'right'], [t('Amount'), 1.2, 'right']];
    const xs = p.grid(p.M, y, p.w, 24, h, n, cols);
    for (let r = 0; r < n; r++) cols.forEach(([s], c) => p.field(s, xs[c] + 2, y + 25 + r * h, xs[c + 1] - xs[c] - 4, h - 2));
    y += 24 + n * h;
    p.rect(xs[3], y, xs[5] - xs[3], 26, { fill: p.tint(0.86) });
    p.text(t('Total'), xs[3] + 6, y + 17, { bold: true, w: xs[4] - xs[3] - 10 });
    p.field(t('Total'), xs[4] + 2, y + 2, xs[5] - xs[4] - 4, 22, { size: 11 });
    y += 38;
    y = p.boxes(y, [[t('Delivery address, if different'), 1, { multiline: true }], [t('Remarks'), 1, { multiline: true }]], 56);
    p.sign(p.H - 56);
  },
  week(p) {
    const y0 = p.title(t('Weekly planner'));
    p.blank(t('Week of'), p.W - p.M - 210, 70, 210);
    const gap = 14, w = (p.w - gap) / 2, top = y0 + 2, h = (p.H - 40 - top - 3 * gap) / 4, step = 17.5;
    [...dayNames(), t('Notes')].forEach((s, i) => {
      const x = p.M + (i % 2) * (w + gap), y = top + (i >> 1) * (h + gap), last = i === 7, soft = last || weekend(i);
      p.rect(x, y, w, h, { stroke: LINE });
      p.rect(x, y, w, 21, { fill: soft ? p.tint(0.82) : p.color });
      p.text(s, x + 8, y + 14.5, { size: 10.5, bold: true, color: soft ? p.color : '#ffffff', w: w - 16 });
      for (let k = 0, n = fill(y + 24, y + h - 3, step); k < n; k++) {
        const ly = y + 24 + (k + 1) * step;
        if (k < n - 1) p.line(x + 8, ly, x + w - 8, ly, { width: 0.5 });
        p.field(s, x + 8, ly - step + 2, w - 16, step - 3, { size: 9.5 });
      }
    });
  },
  month(p, { year, month }) {
    const first = new Date(year, month, 1), days = new Date(year, month + 1, 0).getDate(), lead = (first.getDay() - FIRST + 7) % 7, rows = Math.ceil((lead + days) / 7);
    const name = cap(new Intl.DateTimeFormat(LANG, { month: 'long' }).format(first));
    p.rect(p.M, 34, 26, 4, { fill: p.color });
    const tw = p.text(name, p.M, 68, { size: 26, bold: true });
    p.text(String(year), p.M + tw + 10, 68, { size: 26, color: p.color });
    const y = 84, head = 22, w = p.w / 7, h = (p.H - 34 - y - head) / rows;
    p.rect(p.M, y, p.w, head, { fill: p.color });
    dayNames().forEach((s, i) => p.text(s, p.M + i * w + 6, y + 15, { size: 10, bold: true, color: '#ffffff', w: w - 12 }));
    for (let i = 0; i < rows * 7; i++) {
      const d = i - lead + 1, x = p.M + (i % 7) * w, yy = y + head + Math.floor(i / 7) * h, on = d >= 1 && d <= days;
      p.rect(x, yy, w, h, { fill: !on ? PALE : weekend(i % 7) ? p.tint(0.92) : '#ffffff', stroke: LINE });
      if (!on) continue;
      p.text(String(d), x + 6, yy + 15, { size: 12, bold: true, color: weekend(i % 7) ? p.color : INK });
      p.field(`${d} ${name}`, x + 3, yy + 20, w - 6, h - 23, { size: 9, multiline: true });
    }
  },
  day(p) {
    const y0 = p.title(t('Daily planner'));
    p.blank(t('Date'), p.W - p.M - 200, 70, 200);
    const gap = 20, lw = p.w * 0.5, rx = p.M + lw + gap, rw = p.w - lw - gap, bottom = p.H - 44;
    const head = (s, x, y, w) => { p.text(s, x, y + 11, { size: 11.5, bold: true, color: p.color, w }); p.line(x, y + 17, x + w, y + 17, { color: p.color, width: 1 }); return y + 17; };
    let y = head(t('Schedule'), p.M, y0, lw);
    const hours = Array.from({ length: 16 }, (_, i) => 6 + i), h = (bottom - y) / hours.length;
    const hour = v => new Intl.DateTimeFormat(US ? 'en-US' : LANG === 'en' ? 'en-GB' : LANG, US ? { hour: 'numeric' } : { hour: '2-digit', minute: '2-digit' }).format(new Date(2024, 0, 1, v));
    hours.forEach((v, i) => {
      const yy = y + i * h, s = hour(v);
      p.text(s, p.M, yy + h / 2 + 3.5, { size: 9, color: SOFT, w: 34 });
      p.line(p.M + 40, yy + h, p.M + lw, yy + h, { width: 0.6 });
      p.field(`${t('Schedule')} ${s}`, p.M + 42, yy + 3, lw - 42, h - 4);
    });
    const list = (s, y1, n, step) => {
      y1 = head(s, rx, y1, rw);
      for (let i = 0; i < n; i++, y1 += step) {
        p.check(`${s}: ${t('Done')}`, rx, y1 + step / 2 - 4);
        p.line(rx + 18, y1 + step, rx + rw, y1 + step, { width: 0.6 });
        p.field(s, rx + 18, y1 + 3, rw - 18, step - 4);
      }
      return y1 + 18;
    };
    y = list(t('Top priorities'), y0, 3, 25);
    y = list(t('To do'), y, 10, 22);
    y = head(t('Notes'), rx, y, rw);
    p.rect(rx, y + 8, rw, bottom - y - 8, { fill: PALE });
    p.field(t('Notes'), rx + 4, y + 11, rw - 8, bottom - y - 14, { multiline: true });
  },
  meals(p) {
    let y = p.title(t('Meal planner'));
    p.blank(t('Week of'), p.W - p.M - 210, 70, 210);
    const meals = [t('Breakfast'), t('Lunch'), t('Dinner')], list = 8, step = 19, h = (p.H - 44 - (list * step + 34) - y - 24) / 7;
    const xs = p.grid(p.M, y, p.w, 24, h, 7, [['', 1.15], ...meals.map(m => [m, 2])]);
    dayNames().forEach((d, r) => {
      const yy = y + 24 + r * h;
      p.text(d, p.M + 6, yy + h / 2 + 4, { size: 10.5, bold: true, color: p.color, w: xs[1] - xs[0] - 12 });
      meals.forEach((m, c) => p.field(`${d}: ${m}`, xs[c + 1] + 3, yy + 2, xs[c + 2] - xs[c + 1] - 6, h - 4, { multiline: true, size: 9.5 }));
    });
    y = p.section(t('Shopping list'), y + 24 + 7 * h + 26) - 14;
    const gap = 18, w = (p.w - 2 * gap) / 3;
    for (let i = 0; i < list * 3; i++) {
      const x = p.M + (i % 3) * (w + gap), yy = y + Math.floor(i / 3) * step;
      if (yy + step > p.H - 34) break;
      p.check(`${t('Shopping list')}: ${t('Done')}`, x, yy + 6, 9);
      p.line(x + 16, yy + step, x + w, yy + step, { width: 0.6 });
      p.field(t('Shopping list'), x + 16, yy + 3, w - 16, step - 4, { size: 9.5 });
    }
  },
  todo(p) {
    const y = p.title(t('To-do list'));
    p.blank(t('Date'), p.W - p.M - 200, 70, 200);
    const h = 24, n = fill(y + 24, p.H - 44, h), xs = p.grid(p.M, y, p.w, 24, h, n, [['', 0.4], [t('Task'), 5.4], [t('Due by'), 1.4]]);
    for (let r = 0; r < n; r++) {
      const yy = y + 24 + r * h;
      p.check(t('Done'), (xs[0] + xs[1]) / 2 - 5.5, yy + h / 2 - 5.5, 11);
      p.field(t('Task'), xs[1] + 2, yy + 1, xs[2] - xs[1] - 4, h - 2);
      p.field(t('Due by'), xs[2] + 2, yy + 1, xs[3] - xs[2] - 4, h - 2);
    }
  },
  packing(p) {
    const y0 = p.title(t('Packing list'));
    p.blank(t('Trip'), p.W - p.M - 240, 70, 240);
    const groups = [
      [0, t('Clothes'), [t('T-shirts'), t('Trousers'), t('Jumper'), t('Jacket'), t('Underwear'), t('Socks'), t('Pyjamas'), t('Shoes'), t('Swimwear')]],
      [0, t('Documents'), [t('Passport or ID card'), t('Tickets'), t('Booking confirmations'), t('Insurance card'), t('Cash and cards')]],
      [1, t('Bathroom'), [t('Toothbrush and toothpaste'), t('Shampoo and shower gel'), t('Deodorant'), t('Hairbrush'), t('Sun cream'), t('Medicine and plasters')]],
      [1, t('Electronics'), [t('Phone and charger'), t('Headphones'), t('Power bank'), t('Travel adapter')]],
    ];
    const gap = 24, w = (p.w - gap) / 2, ys = [y0 + 12, y0 + 12], bottom = p.H - 44, step = Math.min(27, (bottom - y0 - 88) / 21);
    groups.forEach(([c, s, items], i) => {
      const x = p.M + c * (w + gap);
      let y = ys[c];
      p.text(s, x, y, { size: 12, bold: true, color: p.color, w });
      p.line(x, y + 6, x + w, y + 6, { color: p.color, width: 1 });
      y += 8;
      // Empty lines for own things: three, and below the last group as many as fit
      const extra = i % 2 ? Math.max(0, Math.floor((bottom - y) / step) - items.length) : 3;
      for (let k = 0; k < items.length + extra; k++, y += step) {
        const name = items[k] || t('Other');
        p.check(name, x, y + step / 2 - 4.5);
        if (items[k]) p.text(name, x + 18, y + step / 2 + 4, { w: w - 20 });
        else p.field(name, x + 18, y + 2, w - 18, step - 4);
        p.line(x + 18, y + step, x + w, y + step, { width: 0.5 });
      }
      ys[c] = y + 26;
    });
  },
  cleaning(p) {
    const y = p.title(t('Cleaning schedule'));
    p.blank(t('Week of'), p.W - p.M - 210, 70, 210);
    const jobs = [t('Make the beds'), t('Wash the dishes'), t('Wipe the kitchen surfaces'), t('Take out the rubbish'), t('Vacuum'), t('Mop the floors'), t('Clean the bathroom'), t('Dust'), t('Do the laundry'), t('Change the bed linen'), t('Water the plants'), t('Clean the fridge'), t('Clean the windows')];
    const h = 27, n = fill(y + 24, p.H - 44, h), days = dayNames('short');
    const xs = p.grid(p.M, y, p.w, 24, h, n, [[t('Job'), 3.5], [t('Who'), 1.5], ...days.map(d => [d, 0.72, 'center'])]);
    for (let r = 0; r < n; r++) {
      const yy = y + 24 + r * h, job = jobs[r] || t('Job');
      if (jobs[r]) p.text(job, p.M + 5, yy + h / 2 + 3.5, { w: xs[1] - xs[0] - 10 });
      else p.field(job, xs[0] + 2, yy + 1, xs[1] - xs[0] - 4, h - 2);
      p.field(`${t('Who')}: ${job}`, xs[1] + 2, yy + 1, xs[2] - xs[1] - 4, h - 2, { size: 9 });
      days.forEach((d, i) => p.check(`${job}: ${d}`, (xs[i + 2] + xs[i + 3]) / 2 - 5.5, yy + h / 2 - 5.5, 11));
    }
  },
  lined(p) {
    const top = 26 * MM, step = 8 * MM, n = fill(top, p.H - 12 * MM, step);
    for (let i = 0; i <= n; i++) p.line(0, top + i * step, p.W, top + i * step, { color: p.tint(0.55), width: 0.5 });
    p.line(25 * MM, 0, 25 * MM, p.H, { color: '#f08a8a', width: 0.6 });
  },
  squared(p) {
    const s = 5 * MM, nx = Math.floor((p.W - 8 * MM) / s), ny = Math.floor((p.H - 8 * MM) / s), x = (p.W - nx * s) / 2, y = (p.H - ny * s) / 2, o = { color: p.tint(0.6), width: 0.4 };
    for (let i = 0; i <= nx; i++) p.line(x + i * s, y, x + i * s, y + ny * s, o);
    for (let i = 0; i <= ny; i++) p.line(x, y + i * s, x + nx * s, y + i * s, o);
  },
  dotted(p) {
    const s = 5 * MM, nx = Math.floor((p.W - 10 * MM) / s), ny = Math.floor((p.H - 10 * MM) / s), x = (p.W - nx * s) / 2, y = (p.H - ny * s) / 2;
    // A dashed line whose dashes are 0 long and have round ends: one dot every 5 mm
    for (let i = 0; i <= ny; i++) p.line(x, y + i * s, x + nx * s + 0.1, y + i * s, { color: p.tint(0.35), width: 1.1, dashArray: [0, s], lineCap: p.lib.LineCapStyle.Round });
  },
  music(p) {
    const gap = 2 * MM, x = 15 * MM, n = 12, top = 20 * MM, pitch = (p.H - 2 * top - 4 * gap) / (n - 1);
    for (let i = 0; i < n; i++) {
      const y = top + i * pitch;
      for (let k = 0; k < 5; k++) p.line(x, y + k * gap, p.W - x, y + k * gap, { color: INK, width: 0.5 });
      for (const v of [x, p.W - x]) p.line(v, y - 0.25, v, y + 4 * gap + 0.25, { color: INK, width: 0.5 });
    }
  },
};
const LANDSCAPE = new Set(['month']);

/**
 * Draw a template.
 * @param {string} id
 * @param {{size?:'a4'|'letter', color?:string, year?:number, month?:number, pages?:number}} opt  month: 0–11
 * @returns {Promise<Uint8Array>}
 */
export async function makeTemplate(id, { size = defaultSize(), color = COLORS[0], year, month, pages = 1 } = {}) {
  const tpl = TEMPLATES.find(x => x.id === id), lib = await pdfLib(), now = new Date();
  if (!tpl) throw new Error(`Unknown template ${id}`);
  const doc = await lib.PDFDocument.create();
  const ctx = { doc, lib, color, size: SIZES[size] || SIZES.a4, names: new Map() };
  if (tpl.group !== 'paper') {
    // Czech and Polish letters are not in the standard fonts, so there the font is embedded.
    const embed = LANG === 'cs' || LANG === 'pl';
    if (embed) doc.registerFontkit(await fontkit());
    const font = async (std, file) => doc.embedFont(embed ? await loadFont(file) : std);
    ctx.font = await font(lib.StandardFonts.Helvetica, 'LiberationSans-Regular.ttf');
    ctx.bold = await font(lib.StandardFonts.HelveticaBold, 'LiberationSans-Bold.ttf');
    ctx.form = doc.getForm();
  }
  for (let i = 0; i < (tpl.pages ? Math.max(1, Math.min(100, pages)) : 1); i++) DRAW[id](new Sheet(ctx, LANDSCAPE.has(id)), { year: year ?? now.getFullYear(), month: month ?? now.getMonth() });
  doc.setTitle(t(tpl.name));
  doc.setLanguage?.(LANG);
  doc.setCreator('PDF Studio');
  return doc.save();
}
