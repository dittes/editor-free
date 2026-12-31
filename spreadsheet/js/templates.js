// templates.js
// Twelve ready-to-use workbooks with working formulas, validation lists,
// conditional formatting and live charts. Each build() returns the data for
// a new WorkbookDoc, in the language of the interface and with its currency.
// The first eight are written in English here; localize() translates them
// with template-text.js. The others call t() themselves.

import { key, parseRange, colIndex, dateSerial, todaySerial } from './formula.js';
import { newSheet, uid } from './doc.js';
import { parseInput } from './formula.js';
import { t, LANG } from './i18n.js';
import { LOC } from './locale.js';
import { word, say, cash } from './template-text.js';

const G = '#16a34a', G_DARK = '#14532d', G_SOFT = '#dcfce7', G_PALE = '#f0fdf4', INK = '#0f172a', MUTED = '#64748b', LINE = '#cbd5e1';
const HEAD = { b: true, fill: G, color: '#ffffff', align: 'center', valign: 'middle' };
const TITLE = { b: true, size: 18, color: G_DARK };
const SUB = { color: MUTED, i: true };
const TOTAL = { b: true, fill: G_SOFT, border: { t: { w: 2, c: G } } };
/** Amounts in the currency of the place. */
const CASH = LOC.currency;
const MONEY = CASH, MONEY0 = CASH.replace('.00', ''), PCT = '0%', PCT1 = '0.0%', DATE = LOC.date;
const NOW = new Date();
const today = todaySerial();
const day = (offset) => today + offset;

/** A template written in English → the same in the language of the interface. */
function localize({ sheets }) {
  const money = new Set([MONEY, MONEY0]);
  for (const s of sheets) {
    s.name = word(s.name);
    for (const cell of s.cells.values()) {
      if (cell.formula != null) { cell.formula = say(`=${cell.formula}`).slice(1); cell.raw = `=${cell.formula}`; }
      else if (typeof cell.value === 'string') cell.value = cell.raw = word(cell.value);
      else if (typeof cell.value === 'number' && money.has(cell.fmt)) { cell.value = cash(cell.value); cell.raw = String(cell.value); }
    }
    for (const r of s.conditionalRules) if (typeof r.a === 'string') r.a = word(r.a);
    for (const v of s.validations) { if (v.list) v.list = v.list.map(word); if (v.source) v.source = say(`=${v.source}`).slice(1); }
    for (const ch of s.charts) ch.title = word(ch.title);
    // Headings need their room, and the filter buttons theirs
    let moved = 0;
    for (const [k, cell] of s.cells) {
      if (cell.style?.fill !== G || typeof cell.value !== 'string' || cell.style.size) continue;
      const [r, c] = k.split(':').map(Number), f = s.filter && r === s.filter.r1 && c >= s.filter.c1 && c <= s.filter.c2;
      if (s.merges.some(m => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2)) continue;
      const need = Math.round(cell.value.length * 7.4 + (f ? 44 : 16)), was = s.colWidths[c] ?? 96;
      if (need > was) { s.colWidths[c] = need; moved += need - was; }
    }
    if (moved && s.charts[0]?.x > 500) for (const ch of s.charts) ch.x += moved;
  }
  return { sheets };
}

/** Builds a sheet from a compact description. */
function sheet(def) {
  const s = newSheet(def.name);
  const put = (r, c, v) => {
    if (v === null || v === undefined || v === '') return;
    let cell;
    if (typeof v === 'number' || typeof v === 'boolean') cell = { raw: String(v), value: v, formula: null };
    else { const p = parseInput(String(v)); cell = { raw: String(v), value: p.formula != null ? null : p.value, formula: p.formula ?? null }; if (p.fmt) cell.fmt = p.fmt; }
    s.cells.set(key(r, c), { fmt: null, style: {}, ...cell });
  };
  (def.rows || []).forEach((row, r) => row && row.forEach((v, c) => put(r + (def.at || 0), c, v)));
  for (const [ref, v] of Object.entries(def.cells || {})) { const rg = parseRange(ref); put(rg.r1, rg.c1, v); }
  const each = (ref, fn) => { const rg = parseRange(ref); for (let r = rg.r1; r <= rg.r2; r++) for (let c = rg.c1; c <= rg.c2; c++) fn(r, c); };
  const ensure = (r, c) => s.cells.get(key(r, c)) || (s.cells.set(key(r, c), { raw: null, value: null, formula: null, fmt: null, style: {} }), s.cells.get(key(r, c)));
  for (const [ref, st] of def.styles || []) each(ref, (r, c) => { const cell = ensure(r, c); cell.style = { ...cell.style, ...st }; });
  for (const [ref, fmt] of def.fmts || []) each(ref, (r, c) => { ensure(r, c).fmt = fmt; });
  for (const ref of def.merges || []) s.merges.push(parseRange(ref));
  for (const [col, w] of Object.entries(def.widths || {})) s.colWidths[colIndex(col)] = w;
  for (const [row, h] of Object.entries(def.heights || {})) s.rowHeights[+row - 1] = h;
  if (def.frozen) s.frozen = def.frozen;
  if (def.grid === false) s.showGrid = false;
  s.conditionalRules = (def.cf || []).map(([ref, rule]) => ({ id: uid('cf'), range: parseRange(ref), ...rule }));
  s.validations = (def.validations || []).map(([ref, v]) => ({ id: uid('v'), range: parseRange(ref), ...v }));
  s.charts = (def.charts || []).map(ch => ({ id: uid('c'), legend: true, palette: 'forest', ...ch }));
  if (def.filter) s.filter = { ...parseRange(def.filter), cols: {} };
  if (def.tab) s.tabColor = def.tab;
  return s;
}

const border = c => ({ b: { w: 1, c: c || LINE } });

// ─── 1. Monthly budget ───────────────────────────────────────────────────────

function budget() {
  const income = [['Salary', 4200, 4200], ['Freelance', 600, 850], ['Other', 100, 40]];
  const expenses = [['Rent', 1450, 1450], ['Utilities', 180, 204], ['Groceries', 520, 563], ['Transport', 160, 132], ['Insurance', 140, 140], ['Phone & internet', 75, 75], ['Eating out', 200, 268], ['Entertainment', 120, 95], ['Savings', 800, 800], ['Other', 150, 88]];
  const rows = [
    ['Monthly Budget'],
    ['Plan your month and compare it with what you actually spent.'],
    [],
    ['Income', 'Budget', 'Actual', 'Difference'],
    ...income.map(([n, b, a], i) => [n, b, a, `=C${5 + i}-B${5 + i}`]),
    ['Total income', '=SUM(B5:B7)', '=SUM(C5:C7)', '=C8-B8'],
    [],
    ['Expenses', 'Budget', 'Actual', 'Difference', '% of income'],
    ...expenses.map(([n, b, a], i) => [n, b, a, `=B${11 + i}-C${11 + i}`, `=IFERROR(C${11 + i}/$C$8,0)`]),
    ['Total expenses', '=SUM(B11:B20)', '=SUM(C11:C20)', '=B21-C21', '=IFERROR(C21/$C$8,0)'],
    [],
    ['Left over', '=B8-B21', '=C8-C21'],
    ['Savings rate', '=IFERROR((B23+B19)/B8,0)', '=IFERROR((C23+C19)/C8,0)'],
  ];
  return {
    sheets: [sheet({
      name: 'Budget', rows,
      widths: { A: 170, B: 104, C: 104, D: 104, E: 96 },
      heights: { 1: 34 },
      styles: [['A1', TITLE], ['A2', SUB], ['A4:D4', HEAD], ['A10:E10', HEAD], ['A4', { align: 'left' }], ['A10', { align: 'left' }],
        ['A8:D8', TOTAL], ['A21:E21', TOTAL], ['A23:C24', { b: true }], ['A23:C23', { fill: G_PALE }], ['A24:C24', { fill: G_PALE }],
        ['A5:D7', border()], ['A11:E20', border()]],
      fmts: [['B5:D8', MONEY], ['B11:D21', MONEY], ['E11:E21', PCT1], ['B23:C23', MONEY], ['B24:C24', PCT1]],
      frozen: { rows: 0, cols: 1 },
      cf: [['D11:D20', { type: 'lt', a: 0, style: { color: '#b91c1c', fill: '#fee2e2' } }], ['D5:D7', { type: 'lt', a: 0, style: { color: '#b91c1c', fill: '#fee2e2' } }], ['E11:E20', { type: 'bars', colors: ['#16a34a'] }]],
      charts: [
        { type: 'column', range: 'A10:C20', title: 'Budget vs. actual', x: 610, y: 72, w: 470, h: 280 },
        { type: 'donut', range: 'A10:A20', values: 'C10:C20', title: 'Where the money goes', x: 610, y: 372, w: 470, h: 300 },
      ],
    })],
  };
}

// ─── 2. Invoice ───────────────────────────────────────────────────────────────

function invoice() {
  const items = [['Website design (homepage + 4 pages)', 1, 2400], ['Copywriting', 12, 65], ['Stock photo licences', 6, 29], ['Hosting setup and domain', 1, 180], ['Monthly maintenance', 3, 120]];
  const rows = [
    ['INVOICE', null, null, null, 'Your Company Ltd.'],
    [null, null, null, null, '12 Example Street'],
    [null, null, null, null, '10115 Berlin'],
    [null, null, null, null, 'hello@example.com'],
    [],
    ['Bill to', null, null, 'Invoice no.', `${NOW.getFullYear()}-014`],
    ['Client Company GmbH', null, null, 'Invoice date', today],
    ['Attn: Alex Morgan', null, null, 'Due date', '=E7+E9'],
    ['45 Customer Road, Munich', null, null, 'Payment terms (days)', 30],
    [],
    ['Description', null, 'Qty', 'Unit price', 'Amount'],
    ...items.map(([d, q, p], i) => [d, null, q, p, `=C${12 + i}*D${12 + i}`]),
    ['', null, null, null, `=IF(C17="","",C17*D17)`],
    ['', null, null, null, `=IF(C18="","",C18*D18)`],
    [],
    [null, null, null, 'Subtotal', '=SUM(E12:E18)'],
    [null, null, null, 'Tax rate', { en: 0.2, fr: 0.2, es: 0.21, cs: 0.21, pl: 0.23 }[LANG] || 0.19],
    [null, null, null, 'Tax', '=ROUND(E20*E21,2)'],
    [null, null, null, 'Total due', '=E20+E22'],
    [],
    ['Thank you for your business! Please pay by the due date to IBAN DE00 0000 0000 0000 0000 00.'],
  ];
  return {
    sheets: [sheet({
      name: 'Invoice', rows,
      widths: { A: 210, B: 70, C: 70, D: 150, E: 130 },
      heights: { 1: 40, 25: 42 },
      grid: false,
      merges: ['A11:B11', ...[12, 13, 14, 15, 16, 17, 18].map(r => `A${r}:B${r}`), 'A25:E25'],
      styles: [['A1', { b: true, size: 26, color: G }], ['E1', { b: true, align: 'right' }], ['E2:E4', { align: 'right', color: MUTED }],
        ['A6', { b: true, color: G }], ['D6:D9', { b: true, color: MUTED, align: 'right' }], ['E6:E9', { align: 'right' }],
        ['A11:E11', HEAD], ['A11', { align: 'left' }], ['A12:E18', border()], ['C12:C18', { align: 'center' }],
        ['D20:D22', { align: 'right', color: MUTED }], ['D23:E23', { b: true, size: 13, fill: G, color: '#ffffff' }], ['D23', { align: 'right' }],
        ['A25', { i: true, color: MUTED, wrap: true }]],
      fmts: [['E7:E8', DATE], ['D12:E18', MONEY], ['E20', MONEY], ['E21', PCT], ['E22:E23', MONEY]],
    })],
  };
}

// ─── 3. Project tracker ───────────────────────────────────────────────────────

function project() {
  const tasks = [
    ['Kick-off and goals', 'Sam', 'Done', -20, -18, 1],
    ['Requirements', 'Priya', 'Done', -18, -10, 1],
    ['Design mock-ups', 'Leo', 'Done', -10, -3, 1],
    ['Backend API', 'Priya', 'In progress', -5, 10, 0.55],
    ['Frontend build', 'Leo', 'In progress', -2, 14, 0.3],
    ['Content and copy', 'Mia', 'Not started', 4, 12, 0],
    ['Testing', 'Sam', 'Not started', 12, 20, 0],
    ['Payment provider', 'Priya', 'Blocked', 0, 8, 0.1],
    ['Launch', 'Sam', 'Not started', 21, 22, 0],
  ];
  const n = tasks.length, last = 4 + n;
  const rows = [
    ['Project Tracker'],
    ['Website relaunch · status, owners and timeline'],
    [],
    ['Task', 'Owner', 'Status', 'Start', 'End', 'Days', 'Progress', 'Due in'],
    ...tasks.map(([t, o, s, a, b, p], i) => [t, o, s, day(a), day(b), `=E${5 + i}-D${5 + i}+1`, p, `=IF(C${5 + i}="Done","✓",E${5 + i}-TODAY())`]),
    [],
    ['Summary', 'Tasks'],
    ['Not started', `=COUNTIF(C5:C${last},A${last + 3})`],
    ['In progress', `=COUNTIF(C5:C${last},A${last + 4})`],
    ['Blocked', `=COUNTIF(C5:C${last},A${last + 5})`],
    ['Done', `=COUNTIF(C5:C${last},A${last + 6})`],
    ['Overall progress', `=SUMPRODUCT(F5:F${last},G5:G${last})/SUM(F5:F${last})`],
  ];
  return {
    sheets: [sheet({
      name: 'Tasks', rows,
      widths: { A: 180, B: 90, C: 110, D: 100, E: 100, F: 60, G: 96, H: 70 },
      heights: { 1: 34 },
      frozen: { rows: 4, cols: 1 },
      styles: [['A1', TITLE], ['A2', SUB], ['A4:H4', HEAD], ['A4', { align: 'left' }], [`A5:H${last}`, border()], [`F5:F${last}`, { align: 'center' }], [`H5:H${last}`, { align: 'center' }], [`C5:C${last}`, { align: 'center' }],
        [`A${last + 2}:B${last + 2}`, HEAD], [`A${last + 7}:B${last + 7}`, TOTAL], [`A${last + 3}:B${last + 6}`, border()]],
      fmts: [[`D5:E${last}`, DATE], [`G5:G${last}`, PCT], [`B${last + 7}`, PCT]],
      validations: [[`C5:C${last + 10}`, { type: 'list', list: ['Not started', 'In progress', 'Blocked', 'Done'] }]],
      cf: [
        [`C5:C${last}`, { type: 'eq', a: 'Done', style: { fill: '#dcfce7', color: '#166534', b: true } }],
        [`C5:C${last}`, { type: 'eq', a: 'In progress', style: { fill: '#e0f2fe', color: '#075985' } }],
        [`C5:C${last}`, { type: 'eq', a: 'Blocked', style: { fill: '#fee2e2', color: '#991b1b', b: true } }],
        [`G5:G${last}`, { type: 'bars', colors: ['#16a34a'] }],
        [`H5:H${last}`, { type: 'lt', a: 3, style: { color: '#b45309', b: true } }],
      ],
      filter: `A4:H${last}`,
      charts: [{ type: 'pie', range: `A${last + 2}:B${last + 6}`, title: 'Tasks by status', x: 840, y: 20, w: 380, h: 280 }],
    })],
  };
}

// ─── 4. Business P&L ──────────────────────────────────────────────────────────

function pnl() {
  const q = ['Q1', 'Q2', 'Q3', 'Q4'];
  const line = (label, vals) => [label, ...vals, `=SUM(B{r}:E{r})`];
  const data = [
    ['Revenue', [182000, 196500, 214300, 241800]],
    ['Cost of goods sold', [71000, 75800, 81200, 90500]],
    ['Gross profit', null],
    ['Gross margin', null],
    ['Salaries', [52000, 52000, 56500, 58000]],
    ['Marketing', [14500, 16800, 19200, 24100]],
    ['Rent and office', [9600, 9600, 9600, 9600]],
    ['Software and tools', [3200, 3350, 3400, 3600]],
    ['Other operating costs', [4100, 3800, 4600, 5200]],
    ['Total operating expenses', null],
    ['Operating income (EBIT)', null],
    ['Interest', [1200, 1150, 1100, 1050]],
    ['Taxes (25%)', null],
    ['Net income', null],
    ['Net margin', null],
  ];
  const rows = [['Profit & Loss Statement'], ['Fiscal year by quarter'], [], [null, ...q, 'Year']];
  const R = 5;
  data.forEach(([label, vals], i) => {
    const r = R + i;
    const cols = ['B', 'C', 'D', 'E', 'F'];
    let row;
    if (vals) row = line(label, vals);
    else {
      const f = {
        'Gross profit': c => `=${c}5-${c}6`,
        'Gross margin': c => `=IFERROR(${c}7/${c}5,0)`,
        'Total operating expenses': c => `=SUM(${c}9:${c}13)`,
        'Operating income (EBIT)': c => `=${c}7-${c}14`,
        'Taxes (25%)': c => `=MAX(0,(${c}15-${c}16)*0.25)`,
        'Net income': c => `=${c}15-${c}16-${c}17`,
        'Net margin': c => `=IFERROR(${c}18/${c}5,0)`,
      }[label];
      row = [label, ...cols.map(f)];
    }
    rows.push(row.map(v => (typeof v === 'string' ? v.replace(/\{r\}/g, r) : v)));
  });
  rows.push([], ['Growth vs. previous quarter', null, '=IFERROR(C5/B5-1,0)', '=IFERROR(D5/C5-1,0)', '=IFERROR(E5/D5-1,0)']);
  return {
    sheets: [sheet({
      name: 'P&L', rows,
      widths: { A: 210, B: 104, C: 104, D: 104, E: 104, F: 116 },
      heights: { 1: 34 },
      frozen: { rows: 4, cols: 1 },
      styles: [['A1', TITLE], ['A2', SUB], ['A4:F4', HEAD], ['A5:F19', border()], ['A7:F7', { b: true }], ['A8:F8', { i: true, color: MUTED }],
        ['A14:F14', { b: true }], ['A15:F15', TOTAL], ['A18:F18', { ...TOTAL, size: 12 }], ['A19:F19', { i: true, color: MUTED }], ['A21:E21', { i: true, color: MUTED }], ['F4', { fill: G_DARK }]],
      fmts: [['B5:F7', MONEY0], ['B8:F8', PCT1], ['B9:F18', MONEY0], ['B19:F19', PCT1], ['C21:E21', PCT1]],
      cf: [['B18:F18', { type: 'lt', a: 0, style: { color: '#b91c1c' } }], ['C21:E21', { type: 'gt', a: 0, style: { color: '#15803d', b: true } }]],
      charts: [
        { type: 'line', range: 'A4:E5', title: 'Revenue by quarter', x: 740, y: 20, w: 440, h: 250, seriesBy: 'rows' },
        { type: 'column', range: 'A4:E4', values: 'A18:E18', title: 'Net income', x: 740, y: 290, w: 440, h: 250, legend: false },
      ],
    })],
  };
}

// ─── 5. Expense log ───────────────────────────────────────────────────────────

function expenses() {
  const cats = ['Travel', 'Meals', 'Office', 'Software', 'Transport', 'Other'];
  const entries = [
    [-28, 'Travel', 'Train to Hamburg', 89.9, 'Card'], [-27, 'Meals', 'Client lunch', 64.5, 'Card'], [-25, 'Software', 'Design tool subscription', 15, 'Card'],
    [-22, 'Office', 'Printer paper and toner', 47.8, 'Cash'], [-20, 'Transport', 'Taxi to airport', 38, 'Card'], [-19, 'Travel', 'Hotel (2 nights)', 236, 'Card'],
    [-18, 'Meals', 'Team breakfast', 42.3, 'Cash'], [-15, 'Software', 'Cloud storage', 9.99, 'Card'], [-12, 'Office', 'Desk lamp', 34.99, 'Card'],
    [-9, 'Transport', 'Parking', 12, 'Cash'], [-6, 'Other', 'Conference ticket', 199, 'Transfer'], [-3, 'Meals', 'Coffee with partner', 11.4, 'Card'],
  ];
  const n = entries.length, last = 4 + n, end = last + 10;
  const rows = [
    ['Expense Log'],
    ['Add a row for every expense; the summary updates itself.'],
    [],
    ['Date', 'Category', 'Description', 'Amount', 'Paid by', 'Receipt'],
    ...entries.map(([d, c, desc, a, p], i) => [day(d), c, desc, a, p, i % 4 !== 3]),
  ];
  const summary = { };
  cats.forEach((c, i) => { summary[`H${5 + i}`] = c; summary[`I${5 + i}`] = `=SUMIF($B$5:$B$${end},H${5 + i},$D$5:$D$${end})`; });
  Object.assign(summary, { H4: 'Category', I4: 'Total', [`H${5 + cats.length}`]: 'Total', [`I${5 + cats.length}`]: `=SUM(I5:I${4 + cats.length})`,
    [`H${7 + cats.length}`]: 'Receipts missing', [`I${7 + cats.length}`]: `=COUNTIF(F5:F${end},FALSE)`, [`H${8 + cats.length}`]: 'Largest expense', [`I${8 + cats.length}`]: `=MAX(D5:D${end})`,
    [`H${9 + cats.length}`]: 'Average', [`I${9 + cats.length}`]: `=IFERROR(AVERAGE(D5:D${end}),0)` });
  const sumEnd = 4 + cats.length;
  return {
    sheets: [sheet({
      name: 'Expenses', rows, cells: summary,
      widths: { A: 100, B: 100, C: 220, D: 96, E: 90, F: 72, G: 28, H: 130, I: 104 },
      heights: { 1: 34 },
      frozen: { rows: 4, cols: 0 },
      styles: [['A1', TITLE], ['A2', SUB], ['A4:F4', HEAD], [`A5:F${last}`, border()], [`F5:F${end}`, { align: 'center' }],
        ['H4:I4', HEAD], [`H5:I${sumEnd}`, border()], [`H${sumEnd + 1}:I${sumEnd + 1}`, TOTAL], [`H${sumEnd + 3}:H${sumEnd + 5}`, { color: MUTED }], [`I${sumEnd + 3}:I${sumEnd + 5}`, { b: true }]],
      fmts: [[`A5:A${end}`, DATE], [`D5:D${end}`, MONEY], [`I5:I${sumEnd + 1}`, MONEY], [`I${sumEnd + 4}:I${sumEnd + 5}`, MONEY]],
      validations: [[`B5:B${end}`, { type: 'list', list: cats }], [`E5:E${end}`, { type: 'list', list: ['Card', 'Cash', 'Transfer'] }], [`F5:F${end}`, { type: 'checkbox' }]],
      cf: [[`D5:D${end}`, { type: 'gt', a: cash(150), style: { fill: '#fef3c7', color: '#92400e', b: true } }]],
      filter: `A4:F${last}`,
      charts: [{ type: 'pie', range: `H4:I${sumEnd}`, title: 'Spending by category', x: 870, y: 230, w: 330, h: 290 }],
    })],
  };
}

// ─── 6. Inventory ─────────────────────────────────────────────────────────────

function inventory() {
  const items = [
    ['A-1001', 'Wireless mouse', 'Accessories', 48, 20, 12.5, 24.9], ['A-1002', 'USB-C hub', 'Accessories', 12, 15, 18, 39],
    ['A-1003', 'Laptop stand', 'Accessories', 31, 10, 21, 49], ['B-2001', 'Noise-cancelling headset', 'Audio', 9, 10, 62, 129],
    ['B-2002', 'Bluetooth speaker', 'Audio', 22, 8, 35, 79], ['C-3001', '27" monitor', 'Displays', 7, 5, 168, 299],
    ['C-3002', 'Portable monitor', 'Displays', 3, 4, 110, 219], ['D-4001', 'Mechanical keyboard', 'Input', 26, 12, 44, 99],
    ['D-4002', 'Graphics tablet', 'Input', 14, 6, 52, 119], ['E-5001', 'Webcam 4K', 'Video', 5, 8, 58, 139],
  ];
  const n = items.length, last = 4 + n;
  const rows = [
    ['Inventory Manager'],
    ['Stock levels, reorder alerts and stock value'],
    [],
    ['SKU', 'Item', 'Category', 'In stock', 'Reorder at', 'Unit cost', 'Price', 'Stock value', 'Margin', 'Status'],
    ...items.map(([s, it, c, q, ro, cost, price], i) => { const r = 5 + i; return [s, it, c, q, ro, cost, price, `=D${r}*F${r}`, `=IFERROR((G${r}-F${r})/G${r},0)`, `=IF(D${r}=0,"Out of stock",IF(D${r}<=E${r},"Reorder","OK"))`]; }),
    [],
    ['Totals', null, null, `=SUM(D5:D${last})`, null, null, null, `=SUM(H5:H${last})`, `=IFERROR(SUMPRODUCT(G5:G${last}-F5:F${last},D5:D${last})/SUMPRODUCT(G5:G${last},D5:D${last}),0)`, `=COUNTIF(J5:J${last},"Reorder")&" to reorder"`],
  ];
  return {
    sheets: [sheet({
      name: 'Inventory', rows,
      widths: { A: 80, B: 190, C: 104, D: 76, E: 84, F: 86, G: 86, H: 104, I: 74, J: 112 },
      heights: { 1: 34 },
      frozen: { rows: 4, cols: 2 },
      styles: [['A1', TITLE], ['A2', SUB], ['A4:J4', HEAD], [`A5:J${last}`, border()], [`J5:J${last}`, { align: 'center', b: true }], [`A${last + 2}:J${last + 2}`, TOTAL], [`A5:A${last}`, { color: MUTED }]],
      fmts: [[`F5:H${last + 2}`, MONEY], [`I5:I${last + 2}`, PCT], [`D5:E${last + 2}`, '#,##0']],
      cf: [
        [`J5:J${last}`, { type: 'eq', a: 'Reorder', style: { fill: '#fef3c7', color: '#92400e' } }],
        [`J5:J${last}`, { type: 'eq', a: 'Out of stock', style: { fill: '#fee2e2', color: '#991b1b' } }],
        [`J5:J${last}`, { type: 'eq', a: 'OK', style: { color: '#15803d' } }],
        [`H5:H${last}`, { type: 'bars', colors: ['#16a34a'] }],
      ],
      filter: `A4:J${last}`,
      charts: [{ type: 'bar', range: `B4:B${last}`, title: 'Stock value by item', x: 1040, y: 20, w: 420, h: 340, values: `H4:H${last}` }],
    })],
  };
}

// ─── 7. Sales pipeline ────────────────────────────────────────────────────────

function pipeline() {
  const stages = [['Lead', 0.1], ['Qualified', 0.25], ['Proposal', 0.5], ['Negotiation', 0.75], ['Won', 1], ['Lost', 0]];
  const deals = [
    ['Website rebuild', 'Nordwind AG', 'Proposal', 24000, 'Jana', 14], ['CRM integration', 'Bluepeak Ltd', 'Negotiation', 18500, 'Tom', 6],
    ['Annual support', 'Kowalski & Syn', 'Won', 9600, 'Jana', -4], ['Data migration', 'Vltava s.r.o.', 'Qualified', 31000, 'Marc', 30],
    ['Mobile app', 'Soleil SARL', 'Lead', 56000, 'Tom', 60], ['Analytics dashboard', 'Iberia Foods', 'Proposal', 14200, 'Marc', 21],
    ['Security audit', 'Helix GmbH', 'Lost', 12000, 'Jana', -10], ['Training workshop', 'Brightline Inc', 'Qualified', 4800, 'Tom', 18],
    ['E-commerce shop', 'Gdańsk Design', 'Negotiation', 27500, 'Marc', 9], ['Chatbot pilot', 'Atlas Mobility', 'Lead', 8800, 'Jana', 45],
  ];
  const n = deals.length, last = 4 + n;
  const rows = [
    ['Sales Pipeline'],
    ['Deals by stage with weighted forecast (probabilities on the Stages sheet)'],
    [],
    ['Deal', 'Company', 'Stage', 'Value', 'Owner', 'Close date', 'Probability', 'Weighted'],
    ...deals.map(([d, c, s, v, o, cd], i) => { const r = 5 + i; return [d, c, s, v, o, day(cd), `=IFERROR(VLOOKUP(C${r},Stages!$A$2:$B$7,2,FALSE),0)`, `=D${r}*G${r}`]; }),
    [],
    ['Pipeline (open deals)', null, null, `=SUMIFS(D5:D${last},C5:C${last},"<>Won",C5:C${last},"<>Lost")`, null, null, null, `=SUMIFS(H5:H${last},C5:C${last},"<>Won",C5:C${last},"<>Lost")`],
    ['Won', null, null, `=SUMIF(C5:C${last},"Won",D5:D${last})`],
    ['Win rate', null, null, `=IFERROR(COUNTIF(C5:C${last},"Won")/(COUNTIF(C5:C${last},"Won")+COUNTIF(C5:C${last},"Lost")),0)`],
  ];
  const summary = { J4: 'Stage', K4: 'Value', L4: 'Deals' };
  stages.forEach(([s], i) => { summary[`J${5 + i}`] = s; summary[`K${5 + i}`] = `=SUMIF($C$5:$C$${last},J${5 + i},$D$5:$D$${last})`; summary[`L${5 + i}`] = `=COUNTIF($C$5:$C$${last},J${5 + i})`; });
  const stageSheet = sheet({
    name: 'Stages', rows: [['Stage', 'Probability'], ...stages],
    widths: { A: 130, B: 100 },
    styles: [['A1:B1', HEAD], ['A2:B7', border()]],
    fmts: [['B2:B7', PCT]],
    tab: '#0ea5e9',
  });
  return {
    sheets: [sheet({
      name: 'Pipeline', rows, cells: summary,
      widths: { A: 160, B: 130, C: 108, D: 96, E: 70, F: 96, G: 88, H: 96, I: 24, J: 110, K: 96, L: 60 },
      heights: { 1: 34 },
      frozen: { rows: 4, cols: 1 },
      styles: [['A1', TITLE], ['A2', SUB], ['A4:H4', HEAD], [`A5:H${last}`, border()], [`C5:C${last}`, { align: 'center' }],
        [`A${last + 2}:H${last + 2}`, TOTAL], [`A${last + 3}:H${last + 4}`, { b: true }], ['J4:L4', HEAD], ['J5:L10', border()]],
      fmts: [[`D5:D${last + 3}`, MONEY0], [`H5:H${last + 2}`, MONEY0], [`F5:F${last}`, DATE], [`G5:G${last}`, PCT], [`D${last + 4}`, PCT], ['K5:K10', MONEY0]],
      validations: [[`C5:C${last + 20}`, { type: 'list', source: 'Stages!A2:A7' }]],
      cf: [
        [`C5:C${last}`, { type: 'eq', a: 'Won', style: { fill: '#dcfce7', color: '#166534', b: true } }],
        [`C5:C${last}`, { type: 'eq', a: 'Lost', style: { fill: '#f1f5f9', color: '#64748b' } }],
        [`H5:H${last}`, { type: 'scale', colors: ['#ffffff', '#86efac'] }],
      ],
      filter: `A4:H${last}`,
      charts: [{ type: 'bar', range: 'J4:K10', title: 'Pipeline by stage', x: 940, y: 300, w: 380, h: 280 }],
    }), stageSheet],
  };
}

// ─── 8. Grade & habit tracker ─────────────────────────────────────────────────

function tracker() {
  const students = [['Ava Thompson', 92, 88, 95, 90], ['Ben Novak', 78, 82, 74, 80], ['Chloé Martin', 85, 91, 89, 94], ['Daniel Kowalski', 64, 70, 58, 72], ['Elif Yilmaz', 97, 94, 99, 96], ['Felix Wagner', 71, 65, 80, 77], ['Grace Lee', 88, 84, 90, 86], ['Hugo García', 55, 62, 60, 68]];
  const n = students.length, last = 4 + n;
  const grades = sheet({
    name: 'Grades',
    rows: [
      ['Grade Tracker'],
      ['Weights: Homework 20%, Quiz 20%, Project 30%, Final exam 30%'],
      [],
      ['Student', 'Homework', 'Quiz', 'Project', 'Final exam', 'Weighted', 'Grade', 'Rank'],
      ...students.map(([s, a, b, c, d], i) => { const r = 5 + i; return [s, a, b, c, d, `=ROUND(B${r}*$B$${last + 7}+C${r}*$C$${last + 7}+D${r}*$D$${last + 7}+E${r}*$E$${last + 7},1)`, `=IFS(F${r}>=90,"A",F${r}>=80,"B",F${r}>=70,"C",F${r}>=60,"D",TRUE,"F")`, `=RANK(F${r},$F$5:$F$${last})`]; }),
      [],
      ['Class average', `=AVERAGE(B5:B${last})`, `=AVERAGE(C5:C${last})`, `=AVERAGE(D5:D${last})`, `=AVERAGE(E5:E${last})`, `=AVERAGE(F5:F${last})`],
      ['Highest', `=MAX(B5:B${last})`, `=MAX(C5:C${last})`, `=MAX(D5:D${last})`, `=MAX(E5:E${last})`, `=MAX(F5:F${last})`],
      ['Lowest', `=MIN(B5:B${last})`, `=MIN(C5:C${last})`, `=MIN(D5:D${last})`, `=MIN(E5:E${last})`, `=MIN(F5:F${last})`],
      ['Passing (≥ 60)', null, null, null, null, `=COUNTIF(F5:F${last},">=60")&" of "&COUNT(F5:F${last})`],
      [],
      ['Weight', 0.2, 0.2, 0.3, 0.3, `=SUM(B${last + 7}:E${last + 7})`],
    ],
    widths: { A: 160, B: 92, C: 80, D: 80, E: 92, F: 92, G: 66, H: 60 },
    heights: { 1: 34 },
    frozen: { rows: 4, cols: 1 },
    styles: [['A1', TITLE], ['A2', SUB], ['A4:H4', HEAD], ['A4', { align: 'left' }], [`A5:H${last}`, border()], [`B5:H${last}`, { align: 'center' }], [`G5:G${last}`, { b: true }],
      [`A${last + 2}:F${last + 2}`, TOTAL], [`A${last + 3}:F${last + 5}`, { color: MUTED }], [`B${last + 2}:F${last + 4}`, { align: 'center' }], [`A${last + 7}:F${last + 7}`, { i: true, fill: G_PALE }], [`B${last + 7}:F${last + 7}`, { align: 'center' }]],
    fmts: [[`B${last + 2}:F${last + 4}`, '0.0'], [`B${last + 7}:F${last + 7}`, PCT], [`F5:F${last}`, '0.0']],
    validations: [[`B5:E${last}`, { type: 'number', min: 0, max: 100 }]],
    cf: [[`F5:F${last}`, { type: 'scale', colors: ['#fecaca', '#bbf7d0'] }], [`G5:G${last}`, { type: 'eq', a: 'F', style: { color: '#b91c1c' } }], [`G5:G${last}`, { type: 'eq', a: 'A', style: { color: '#15803d' } }]],
    charts: [{ type: 'column', range: `A4:A${last}`, values: `F4:F${last}`, title: 'Weighted score by student', x: 790, y: 20, w: 460, h: 300, legend: false }],
  });
  const habits = ['Exercise 30 min', 'Read 20 pages', 'Drink 2 l water', 'No phone after 10 pm', 'Meditate'];
  const days = 14;
  const dayCols = Array.from({ length: days }, (_, i) => i + 1);
  const hRows = [
    ['Habit Tracker'],
    ['Tick a box for every day you kept the habit.'],
    [],
    ['Habit', ...dayCols.map(d => today - days + d), 'Done', 'Streak goal', 'Progress'],
    ...habits.map((h, i) => { const r = 5 + i; const last2 = colLetter(days); return [h, ...dayCols.map((d, k) => ((i * 7 + k * 3) % 5) !== 0), `=COUNTIF(B${r}:${last2}${r},TRUE)`, 10, `=MIN(1,${colLetter(days + 1)}${r}/${colLetter(days + 2)}${r})`]; }),
  ];
  const hl = 4 + habits.length;
  const habitSheet = sheet({
    name: 'Habits', rows: hRows,
    widths: { A: 170, ...Object.fromEntries(dayCols.map(d => [colLetter(d), 44])), [colLetter(days + 1)]: 56, [colLetter(days + 2)]: 84, [colLetter(days + 3)]: 92 },
    heights: { 1: 34 },
    frozen: { rows: 4, cols: 1 },
    styles: [['A1', TITLE], ['A2', SUB], [`A4:${colLetter(days + 3)}4`, HEAD], ['A4', { align: 'left' }], [`A5:${colLetter(days + 3)}${hl}`, border()], [`B5:${colLetter(days + 3)}${hl}`, { align: 'center' }]],
    fmts: [[`B4:${colLetter(days)}4`, 'd'], [`${colLetter(days + 3)}5:${colLetter(days + 3)}${hl}`, PCT]],
    validations: [[`B5:${colLetter(days)}${hl}`, { type: 'checkbox' }]],
    cf: [[`${colLetter(days + 3)}5:${colLetter(days + 3)}${hl}`, { type: 'bars', colors: ['#16a34a'] }]],
    charts: [{ type: 'bar', range: `A4:A${hl}`, values: `${colLetter(days + 1)}4:${colLetter(days + 1)}${hl}`, title: 'Days kept (last 2 weeks)', x: 20, y: 250, w: 520, h: 240, legend: false }],
    tab: '#f59e0b',
  });
  return { sheets: [grades, habitSheet] };
}
function colLetter(c) { let s = ''; c += 1; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; }


// ─── 9. Timesheet ─────────────────────────────────────────────────────────────

const LONG_DATE = { en: 'd mmm yyyy', fr: 'd mmm yyyy', es: 'd mmm yyyy', pl: 'd mmm yyyy' }[LANG] || 'd. mmm yyyy';
const INPUT = { fill: '#fefce8', border: { b: { w: 1, c: '#eab308' } } };
const REST = { fill: '#f1f5f9', color: MUTED };

function timesheet() {
  const first = dateSerial(NOW.getFullYear(), NOW.getMonth() + 1, 1), top = 10, last = top + 30;
  const weekday = i => (new Date(NOW.getFullYear(), NOW.getMonth(), 1 + i).getDay() + 6) % 7;
  const work = [[8, 16.5, 30], [8.25, 17, 45], [8, 16, 30], [9, 17.75, 45], [8, 15.5, 30], [8, 16.75, 30], [8.5, 17, 30], [7.75, 16.5, 45], [8, 16.5, 30], [8, 14.5, 0]];
  let k = 0;
  const rows = Array.from({ length: 31 }, (_, i) => {
    const r = top + i, w = weekday(i) < 5 ? work[k++] : null;
    return [`=IF(MONTH($B$4+${i})=MONTH($B$4),$B$4+${i},"")`, `=A${r}`, w ? w[0] / 24 : null, w ? w[1] / 24 : null, w ? w[2] : null,
      `=IF(OR(A${r}="",C${r}="",D${r}=""),0,ROUND(MOD(D${r}-C${r},1)*24-E${r}/60,2))`, `=IF(A${r}="",0,IF(WEEKDAY(A${r},2)<6,$B$5/5,0))`, `=IF(F${r}=0,"",F${r}-G${r})`];
  });
  return {
    sheets: [sheet({
      name: t('Timesheet'),
      rows: [
        [t('Timesheet')],
        [t('Change the yellow cells. Hours, overtime and pay are worked out for you.')],
        [t('Employee'), 'Alex Morgan', null, null, t('Hours worked'), null, `=SUM(F${top}:F${last})`],
        [t('First day of the month'), first, null, null, t('Planned hours'), null, `=SUM(G${top}:G${last})`],
        [t('Hours per week'), 38.5, null, null, t('Overtime on days worked'), null, `=SUM(H${top}:H${last})`],
        [t('Hourly rate'), LANG === 'cs' ? 320 : LANG === 'pl' ? 55 : 24, null, null, t('Days worked'), null, `=COUNTIF(F${top}:F${last},">0")`],
        [null, null, null, null, t('Pay'), null, '=G3*B6'],
        [],
        [t('Date'), t('Day'), t('Start'), t('End'), t('Break (min)'), t('Hours'), t('Planned'), t('Difference'), t('Note')],
        ...rows,
        [t('Total'), null, null, null, `=SUM(E${top}:E${last})`, `=SUM(F${top}:F${last})`, `=SUM(G${top}:G${last})`, `=SUM(H${top}:H${last})`],
        [],
        [t('Employee signature'), null, null, null, t('Manager signature')],
      ],
      widths: { A: 170, B: 110, C: 76, D: 76, E: 116, F: 96, G: 92, H: 92, I: 200 },
      heights: { 1: 34, [last + 3]: 44 },
      frozen: { rows: 9, cols: 0 },
      merges: ['E3:F3', 'E4:F4', 'E5:F5', 'E6:F6', 'E7:F7'],
      styles: [['A1', TITLE], ['A2', SUB], ['A3:A6', { b: true }], ['B3:B6', { ...INPUT, align: 'right' }], ['E3:F6', { ...border(), color: MUTED }], ['G3:G6', { ...border(), b: true }], ['E7:G7', TOTAL],
        ['A9:I9', HEAD], ['A9', { align: 'left' }], ['I9', { align: 'left' }], [`A${top}:I${last}`, border()], [`A${top}:A${last}`, { align: 'left' }], [`B${top}:E${last}`, { align: 'center' }], [`A${last + 1}:I${last + 1}`, TOTAL], [`E${last + 1}`, { align: 'center' }],
        [`A${last + 3}:H${last + 3}`, { color: MUTED, valign: 'bottom' }], [`A${last + 3}:C${last + 3}`, border(INK)], [`E${last + 3}:H${last + 3}`, border(INK)]],
      fmts: [['B4', LONG_DATE], [`A${top}:A${last}`, LONG_DATE], [`B${top}:B${last}`, 'dddd'], [`C${top}:D${last}`, 'hh:mm'], [`F${top}:H${last}`, '0.00;-0.00;'], [`F${last + 1}:H${last + 1}`, '0.00'], ['B5', '0.0'], ['B6', CASH], ['G3:G5', '0.00'], ['G7', CASH]],
      cf: [[`A${top}:I${last}`, { type: 'formula', a: `=AND($A${top}<>"",WEEKDAY($A${top},2)>5)`, style: REST }], [`H${top}:H${last}`, { type: 'lt', a: 0, style: { color: '#b91c1c' } }], [`H${top}:H${last}`, { type: 'gt', a: 0, style: { color: '#15803d' } }]],
    })],
  };
}

// ─── 10. Loan calculator ──────────────────────────────────────────────────────

function loan() {
  const top = 13, months = 480, last = top + months, years = months / 12;
  const plan = Array.from({ length: months }, (_, i) => {
    const r = top + 1 + i, p = r - 1;
    return [i ? `=IF(A${p}="","",IF(G${p}<0.005,"",A${p}+1))` : `=IF(B4>0,1,"")`, `=IF(A${r}="","",EDATE($B$7,A${r}-1))`, `=IF(A${r}="","",MIN($B$10,H${r}+D${r}))`, `=IF(A${r}="","",ROUND(H${r}*$B$5/12,2))`,
      `=IF(A${r}="","",C${r}-D${r})`, `=IF(A${r}="","",MIN($B$8,H${r}-E${r}))`, `=IF(A${r}="","",ROUND(H${r}-E${r}-F${r},2))`, i ? `=G${p}` : '=B4'];
  });
  const A = `$A$${top + 1}:$A$${last}`, col = c => `$${c}$${top + 1}:$${c}$${last}`;
  const s = sheet({
    name: t('Loan'),
    rows: [
      [t('Loan calculator')],
      [t('Change the yellow cells. The plan and the chart follow.')],
      [],
      [t('Loan amount'), LANG === 'cs' ? 5000000 : LANG === 'pl' ? 600000 : 250000, null, t('Last payment'), null, `=MAX(B${top + 1}:B${last})`],
      [t('Interest per year'), 0.036, null, t('Number of payments'), null, `=MAX(A${top + 1}:A${last})`],
      [t('Term in years (up to 40)'), 25, null, t('Interest in total'), null, `=SUM(D${top + 1}:D${last})`],
      [t('First payment'), dateSerial(NOW.getFullYear(), NOW.getMonth() + 2, 1), null, t('Paid in total'), null, '=B4+F6'],
      [t('Extra payment per month'), LANG === 'cs' ? 2000 : LANG === 'pl' ? 300 : 100, null, t('Interest without extra payments'), null, '=ROUND(-PMT(B5/12,B6*12,B4)*B6*12-B4,2)'],
      [null, null, null, t('Saved by extra payments'), null, '=MAX(0,F8-F6)'],
      [t('Monthly payment'), '=ROUNDUP(-PMT(B5/12,B6*12,B4),2)'],
      [],
      [t('Payment plan')],
      [t('No.'), t('Date'), t('Payment'), t('Interest'), t('Repayment'), t('Extra'), t('Balance'), t('Balance before')],
      ...plan,
    ],
    cells: Object.fromEntries([['J13', t('Year')], ['K13', t('Interest')], ['L13', t('Balance')],
      ...Array.from({ length: years }, (_, y) => [[`J${top + 1 + y}`, y + 1], [`K${top + 1 + y}`, `=SUMIFS(${col('D')},${A},">"&(J${top + 1 + y}-1)*12,${A},"<="&J${top + 1 + y}*12)`], [`L${top + 1 + y}`, `=IFERROR(N(INDEX(${col('G')},J${top + 1 + y}*12)),0)`]]).flat()]),
    widths: { A: 190, B: 118, C: 100, D: 110, E: 130, F: 120, G: 120, H: 120, I: 26, J: 60, K: 110, L: 120 },
    heights: { 1: 34 },
    frozen: { rows: 13, cols: 0 },
    merges: [4, 5, 6, 7, 8, 9].map(r => `D${r}:E${r}`),
    styles: [['A1', TITLE], ['A2', SUB], ['A4:A8', { b: true }], ['B4:B8', { ...INPUT, align: 'right' }], ['D4:E9', { ...border(), color: MUTED }], ['F4:F9', { ...border(), b: true }], ['D9:F9', { fill: G_PALE, color: G_DARK }], ['A10:B10', { ...TOTAL, size: 13 }],
      ['A12', { b: true, size: 13, color: G_DARK }], ['A13:H13', HEAD], ['J13:L13', HEAD], [`A${top + 1}:H${last}`, border('#e2e8f0')], [`A${top + 1}:B${last}`, { align: 'center' }], [`H${top + 1}:H${last}`, { color: MUTED }], [`J${top + 1}:L${top + years}`, border('#e2e8f0')], [`J${top + 1}:J${top + years}`, { align: 'center' }]],
    fmts: [['B4', CASH], ['B5', '0.00%'], ['B7', LONG_DATE], ['B8', CASH], ['B10', CASH], ['F4', LONG_DATE], ['F5', '0'], ['F6:F9', CASH], [`B${top + 1}:B${last}`, LONG_DATE], [`C${top + 1}:H${last}`, CASH], [`K${top + 1}:L${top + years}`, CASH]],
    charts: [{ type: 'area', range: `J13:J${top + years}`, values: `L13:L${top + years}`, title: t('Balance by year'), x: 1350, y: 14, w: 460, h: 270, legend: false },
      { type: 'column', range: `J13:J${top + years}`, values: `K13:K${top + years}`, title: t('Interest by year'), x: 1350, y: 300, w: 460, h: 270, legend: false, palette: 'sunset' }],
  });
  return { sheets: [s] };
}

// ─── 11. Shift plan ───────────────────────────────────────────────────────────

/** Short codes for the early, late and night shift, holiday and sick leave. */
const SHIFT = { en: 'E L N H S', de: 'F S N U K', fr: 'M S N C A', es: 'M T N V B', cs: 'R O N D X', pl: 'R P N U L' }[LANG]?.split(' ') || ['E', 'L', 'N', 'H', 'S'];

function shifts() {
  const [E, L, N, H, S] = SHIFT;
  const team = [['Alex Morgan', [E, E, E, E, E, '', '']], ['Mara Lind', [E, E, L, L, '', '', E]], ['Tomas Berg', [L, L, L, '', E, E, '']], ['Ines Costa', [N, N, N, N, '', '', '']], ['Peter Novak', ['', L, E, L, L, L, '']], ['Lena Roth', [L, '', '', E, L, E, L]], ['Ben Fischer', [H, H, H, H, H, '', '']], ['Clara Voss', ['', '', '', '', N, N, N]]];
  const top = 8, last = top + 11, d = 'BCDEFGH'.split('');
  const monday = today - ((NOW.getDay() + 6) % 7) + 7;
  const legend = last + 7;
  const rows = Array.from({ length: 12 }, (_, i) => {
    const r = top + i, [name, days] = team[i] || [null, Array(7).fill(null)];
    return [name, ...days, `=${SHIFT.map((_, k) => `COUNTIF(B${r}:H${r},$A$${legend + 1 + k})*$E$${legend + 1 + k}`).join('+')}`, `=COUNTIF(B${r}:H${r},$A$${legend + 1})+COUNTIF(B${r}:H${r},$A$${legend + 2})+COUNTIF(B${r}:H${r},$A$${legend + 3})`];
  });
  const cover = (label, k, need) => [label, ...d.map(c => `=COUNTIF(${c}${top}:${c}${last},$A$${legend + 1 + k})`), null, need];
  const names = [t('Early shift'), t('Late shift'), t('Night shift'), t('Holiday'), t('Sick leave')];
  const times = [[6, 14, 8], [14, 22, 8], [22, 6, 8], [null, null, 0], [null, null, 0]];
  const paint = [['#fef9c3', '#854d0e'], ['#dbeafe', '#1e40af'], ['#312e81', '#ffffff'], ['#dcfce7', '#166534'], ['#fee2e2', '#991b1b']];
  const area = `B${top}:H${last}`;
  return {
    sheets: [sheet({
      name: t('Shift plan'),
      rows: [
        [t('Shift plan')],
        [t('Pick a letter for every day. Copy the sheet for the next week and change the date.')],
        [t('Week from'), monday, null, null, t('Team'), 'Team A'],
        [],
        [],
        [t('Employee'), ...d.map((_, i) => `=$B$3+${i}`), t('Hours'), t('Shifts')],
        [null, ...d.map((_, i) => `=$B$3+${i}`)],
        ...rows,
        [],
        [t('People per shift'), ...Array(8).fill(null), t('Needed')],
        cover(names[0], 0, 2), cover(names[1], 1, 2), cover(names[2], 2, 1),
        [],
        [t('Letter'), t('Shift type'), null, null, t('Hours'), t('Start'), t('End')],
        ...SHIFT.map((c, i) => [c, names[i], null, null, times[i][2], times[i][0] === null ? null : times[i][0] / 24, times[i][1] === null ? null : times[i][1] / 24]),
      ],
      widths: { A: 170, ...Object.fromEntries(d.map(c => [c, 84])), I: 70, J: 74 },
      heights: { 1: 34, ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [top + i, 28])) },
      frozen: { rows: 7, cols: 1 },
      merges: ['B3:C3', 'A6:A7', 'I6:I7', 'J6:J7', ...[0, 1, 2, 3, 4, 5].map(i => `B${legend + i}:D${legend + i}`)],
      styles: [['A1', TITLE], ['A2', SUB], ['A3', { b: true }], ['E3', { b: true, align: 'right' }], ['B3:C3', { ...INPUT, align: 'center' }], ['F3', INPUT],
        ['A6:J7', HEAD], ['A6', { align: 'left' }], [`A${top}:J${last}`, { ...border(), valign: 'middle' }], [area, { align: 'center', b: true, border: { b: { w: 1, c: LINE }, l: { w: 1, c: LINE }, r: { w: 1, c: LINE } } }], [`I${top}:J${last}`, { align: 'center' }],
        [`A${last + 2}:J${last + 2}`, { b: true, color: G_DARK, border: { b: { w: 2, c: G } } }], [`B${last + 2}:J${last + 5}`, { align: 'center' }], [`A${last + 3}:J${last + 5}`, border()], [`J${last + 3}:J${last + 5}`, INPUT],
        [`A${legend}:G${legend}`, HEAD], [`B${legend}`, { align: 'left' }], [`A${legend + 1}:G${legend + 5}`, border()], [`A${legend + 1}:A${legend + 5}`, { align: 'center', b: true }], [`E${legend + 1}:G${legend + 5}`, { align: 'center' }],
        ...paint.map(([fill, color], i) => [`A${legend + 1 + i}`, { fill, color }])],
      fmts: [['B3', LONG_DATE], ['B6:H6', 'ddd'], ['B7:H7', 'd mmm'], [`F${legend + 1}:G${legend + 5}`, 'hh:mm']],
      validations: [[area, { type: 'list', list: SHIFT }]],
      cf: [...paint.map(([fill, color], i) => [area, { type: 'eq', a: SHIFT[i], style: { fill, color, b: true } }]),
        ...[0, 1, 2].map(i => [`B${last + 3 + i}:H${last + 3 + i}`, { type: 'formula', a: `=B${last + 3 + i}<$J${last + 3 + i}`, style: { fill: '#fee2e2', color: '#991b1b', b: true } }])],
    })],
  };
}

// ─── 12. Calendar ─────────────────────────────────────────────────────────────

function calendar() {
  const year = NOW.getMonth() > 8 ? NOW.getFullYear() + 1 : NOW.getFullYear();
  const sunday = /^en-(US|CA)|^es-(MX|US)/.test(navigator.language) && ['en', 'es'].includes(LANG); // weeks begin on Sunday there
  const name = t('Calendar'), Y = `'${name}'!$B$3`;
  const cells = { A1: t('Calendar'), A2: t('Change the year. Days from the list on the right are marked.'), A3: t('Year'), B3: year };
  const styles = [['A1', TITLE], ['A2', SUB], ['A3', { b: true }], ['B3:C3', { ...INPUT, b: true, align: 'center' }]], fmts = [['B3', '0']], merges = ['B3:C3'], cf = [], blocks = [];
  const ev = colLetter(24), evN = colLetter(25), evFrom = 6, evTo = 45, marks = [];
  for (let m = 1; m <= 12; m++) {
    const c0 = ((m - 1) % 3) * 8, r0 = 5 + Math.floor((m - 1) / 3) * 9, C = i => colLetter(c0 + i);
    cells[`${C(0)}${r0}`] = `=DATE($B$3,${m},1)`;
    merges.push(`${C(0)}${r0}:${C(6)}${r0}`);
    styles.push([`${C(0)}${r0}:${C(6)}${r0}`, { ...HEAD, size: 12 }]);
    fmts.push([`${C(0)}${r0}`, 'mmmm']);
    for (let i = 0; i < 7; i++) cells[`${C(i)}${r0 + 1}`] = 2 + i - (sunday ? 1 : 0); // 2 January 1900 is a Monday
    styles.push([`${C(0)}${r0 + 1}:${C(6)}${r0 + 1}`, { color: MUTED, align: 'center', size: 9, ...border() }]);
    fmts.push([`${C(0)}${r0 + 1}:${C(6)}${r0 + 1}`, 'ddd']);
    const box = `${C(0)}${r0 + 2}:${C(6)}${r0 + 7}`, first = `$${C(0)}$${r0}`;
    for (let k = 0; k < 42; k++) {
      const day = `${first}-WEEKDAY(${first},${sunday ? 1 : 2})+${k + 1}`;
      cells[`${C(k % 7)}${r0 + 2 + Math.floor(k / 7)}`] = `=IF(MONTH(${day})=${m},${day},"")`;
    }
    styles.push([box, { align: 'center' }]);
    for (const i of sunday ? [0, 6] : [5, 6]) styles.push([`${C(i)}${r0 + 2}:${C(i)}${r0 + 7}`, { fill: '#f1f5f9', color: '#475569' }]);
    fmts.push([box, 'd']);
    cf.push([box, { type: 'formula', a: `=AND(${C(0)}${r0 + 2}<>"",COUNTIF($${ev}$${evFrom}:$${ev}$${evTo},${C(0)}${r0 + 2})>0)`, style: { fill: G, color: '#ffffff', b: true } }]);
    blocks.push(box); marks.push(m);
  }
  const events = [[1, 1, t('New Year')], [2, 14, t('Valentine’s Day')], [5, 1, t('May Day')], [12, 24, t('Christmas Eve')], [12, 25, t('Christmas Day')], [12, 31, t('New Year’s Eve')]];
  cells[`${ev}5`] = t('Date'); cells[`${evN}5`] = t('Event');
  events.forEach(([m, d, what], i) => { cells[`${ev}${evFrom + i}`] = `=DATE($B$3,${m},${d})`; cells[`${evN}${evFrom + i}`] = what; });
  styles.push([`${ev}5:${evN}5`, HEAD], [`${evN}5`, { align: 'left' }], [`${ev}${evFrom}:${evN}${evTo}`, border()], [`${ev}${evFrom}:${ev}${evTo}`, { align: 'center' }]);
  fmts.push([`${ev}${evFrom}:${ev}${evTo}`, LONG_DATE]);
  const main = sheet({
    name, cells, styles, fmts, merges, cf, grid: false,
    widths: { ...Object.fromEntries(Array.from({ length: 23 }, (_, i) => [colLetter(i), i % 8 === 7 ? 22 : 46])), [colLetter(23)]: 22, [ev]: 110, [evN]: 190 },
    heights: { 1: 34 },
  });
  // One line per day with room to write
  const pc = {}, pw = {}, ps = [['A1', TITLE], ['A2', SUB]], pf = [], pcf = [], pm = [];
  pc.A1 = `=${Y}`; pc.A2 = t('Write next to the days. The year comes from the first sheet.');
  pf.push(['A1', '0']); ps.push(['A1', { align: 'left' }]);
  for (let m = 1; m <= 12; m++) {
    const a = colLetter((m - 1) * 2), b = colLetter((m - 1) * 2 + 1);
    pw[a] = 58; pw[b] = 112;
    pc[`${a}4`] = `=DATE(${Y},${m},1)`; pf.push([`${a}4`, 'mmmm']); pm.push(`${a}4:${b}4`);
    for (let d = 1; d <= 31; d++) pc[`${a}${4 + d}`] = d < 29 ? `=DATE(${Y},${m},${d})` : `=IF(MONTH(DATE(${Y},${m},${d}))=${m},DATE(${Y},${m},${d}),"")`;
    pf.push([`${a}5:${a}35`, 'ddd d']);
    ps.push([`${a}4:${b}4`, HEAD], [`${a}5:${b}35`, border()], [`${a}5:${a}35`, { size: 9, align: 'left', color: MUTED }], [`${b}5:${b}35`, { border: { b: { w: 1, c: LINE }, r: { w: 1, c: LINE } } }]);
    pcf.push([`${a}5:${b}35`, { type: 'formula', a: `=AND($${a}5<>"",WEEKDAY($${a}5,2)>5)`, style: REST }]);
  }
  const planner = sheet({ name: t('Year planner'), cells: pc, widths: pw, heights: { 1: 34 }, styles: ps, fmts: pf, merges: pm, cf: pcf, frozen: { rows: 4, cols: 0 }, tab: G });
  return { sheets: [main, planner] };
}

export const TEMPLATES = [
  { id: 'budget', name: 'Monthly Budget', desc: 'Income, expenses, budget vs. actual and savings rate', icon: 'wallet', build: () => localize(budget()) },
  { id: 'invoice', name: 'Invoice Generator', desc: 'Line items, tax and total, ready to print as PDF', icon: 'receipt', build: () => localize(invoice()) },
  { id: 'project', name: 'Project Tracker', desc: 'Tasks, owners, status lists, progress bars and timeline', icon: 'task', build: () => localize(project()) },
  { id: 'pnl', name: 'Business P&L', desc: 'Quarterly profit and loss with margins and growth', icon: 'chartLine', build: () => localize(pnl()) },
  { id: 'expenses', name: 'Expense Log', desc: 'Dated expenses, categories, receipts and a summary', icon: 'receipt', build: () => localize(expenses()) },
  { id: 'inventory', name: 'Inventory Manager', desc: 'Stock levels, reorder alerts, value and margins', icon: 'box', build: () => localize(inventory()) },
  { id: 'pipeline', name: 'Sales Pipeline', desc: 'Deals by stage, weighted forecast and win rate', icon: 'funnel', build: () => localize(pipeline()) },
  { id: 'tracker', name: 'Grade & Habit Tracker', desc: 'Weighted grades with ranks, plus a daily habit grid', icon: 'target', build: () => localize(tracker()) },
  { id: 'timesheet', name: 'Timesheet', desc: 'Start, end and break for a month, with overtime and pay', icon: 'calendar', build: timesheet },
  { id: 'loan', name: 'Loan Calculator', desc: 'Monthly payment, interest, extra payments and the full plan', icon: 'percent', build: loan },
  { id: 'shifts', name: 'Shift Plan', desc: 'Early, late and night shifts for a team, with hours and cover', icon: 'task', build: shifts },
  { id: 'calendar', name: 'Year Calendar', desc: 'Calendar for any year with your dates, plus a day planner', icon: 'calendar', build: calendar, preview: [10, 7] },
];

export function buildTemplate(id) {
  return TEMPLATES.find(x => x.id === id).build();
}

export { dateSerial };
