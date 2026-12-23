// table.js
// The editable table. Only the visible rows exist in the page, so 200,000 rows scroll smoothly.

import { el, showMenu } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { isMissing, parseText } from './data.js';
import { describe } from './viewer.js';

const RH = 29, HEAD = 58, NUM = 52;
const DEC = (1.5).toLocaleString(LANG === 'en' ? 'en-US' : LANG)[1];
const show = v => (typeof v === 'number' ? String(v).replace('.', DEC) : v);
/** Typed numbers become numbers where the reading is clear; everything else stays as typed. */
export function typed(s, col) {
  s = s.trim();
  if (col?.type !== 'number' && col?.role !== 'empty') return s;
  const m = /^([-−])?(\d+)(?:([.,])(\d+))?$/.exec(s);
  if (!m || /^0\d/.test(m[2]) || (m[3] && m[3] !== DEC && m[4].length === 3)) return s;
  return parseFloat(`${m[1] ? '-' : ''}${m[2]}${m[4] ? `.${m[4]}` : ''}`);
}

export class TableView {
  constructor(actions) {
    this.actions = actions; this.doc = null; this.at = [0, 0];
    this.head = el('div.dt-head', { role: 'row' }); this.body = el('div.dt-body'); this.sheet = el('div.dt-sheet', this.head, this.body);
    this.node = el('div.dt', { role: 'grid', tabindex: 0, 'aria-label': t('Table') }, this.sheet);
    this.node.addEventListener('scroll', () => { this.paint(); }, { passive: true });
    new ResizeObserver(() => this.paint()).observe(this.node);
    this.node.addEventListener('keydown', e => this.key(e));
    this.body.addEventListener('pointerdown', e => {
      const c = e.target.closest('.dt-c'), n = e.target.closest('.dt-n');
      if (e.target.closest('.dt-edit')) return;
      if (n) { if (e.button === 0) { this.commit(); const r = +n.parentNode.dataset.r; this.doc.change('Leave out row', d => d.toggleRow(r)); } return; }
      if (!c) return;
      this.commit();
      const pos = [+c.parentNode.dataset.r, +c.dataset.c], again = pos.join() === this.at.join() && this.node.contains(document.activeElement);
      e.preventDefault(); this.node.focus({ preventScroll: true });
      this.select(...pos);
      if (again && e.button === 0 && e.detail > 1 || e.pointerType === 'touch' && again) this.edit();
    });
    this.body.addEventListener('contextmenu', e => {
      const row = e.target.closest('.dt-r'); if (!row) return;
      e.preventDefault();
      const r = +row.dataset.r, off = this.doc.table.rows[r].off;
      showMenu([{ label: off ? 'Use this row again' : 'Leave out of the chart', icon: 'eye', action: () => this.doc.change('Leave out row', d => d.toggleRow(r)) }, '-',
        { label: 'Insert row above', icon: 'plus', action: () => this.doc.change('Insert row', d => d.insertRow(r)) }, { label: 'Insert row below', action: () => this.doc.change('Insert row', d => d.insertRow(r + 1)) },
        { label: 'Delete row', icon: 'trash', action: () => this.doc.change('Delete row', d => d.removeRow(r)) }], e.clientX, e.clientY);
    });
  }
  setDoc(doc) { if (doc !== this.doc) { this.doc = doc; this.at = [0, 0]; this.node.scrollTo(0, 0); } this.editor = null; }

  refresh() {
    if (!this.doc) return;
    this.editor = null;
    const { columns, rows } = this.doc.table, p = this.doc.p;
    this.w = columns.map((c, i) => {
      let m = Math.max(9, String(c.name).length + 3, describe(p.cols[i])[1].length * 0.86 + 4);
      for (let r = 0; r < rows.length && r < 120; r++) m = Math.max(m, String(rows[r].c[i]).length);
      return Math.round(Math.min(280, Math.max(118, m * 7.6 + 22)));
    });
    this.x = [NUM]; for (const w of this.w) this.x.push(this.x.at(-1) + w);
    this.sheet.style.width = `${this.x.at(-1)}px`; this.body.style.height = `${rows.length * RH}px`;
    this.head.replaceChildren(el('div.dt-corner', { style: { width: `${NUM}px` } }), ...p.cols.map((c, i) => {
      const [ic, what] = describe(c);
      const name = el('input.dt-name', { type: 'text', value: c.name, placeholder: t('Column {n}', { n: i + 1 }), maxlength: 300, spellcheck: 'false', 'aria-label': t('Name of the column') });
      name.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });
      name.addEventListener('change', () => this.doc.change('Rename column', d => d.setColumn(i, { name: name.value.trim() })));
      const kind = el('button.dt-kind', { type: 'button', dataset: { col: i }, 'aria-haspopup': 'menu' }, el('span', { html: icon(ic, 13) }), el('span', what), el('span', { html: icon('chevronDown', 11) }));
      kind.addEventListener('click', () => { const r = kind.getBoundingClientRect(); this.columnMenu(i, r.left, r.bottom + 3); });
      const h = el('div.dt-h', { role: 'columnheader', style: { width: `${this.w[i]}px` } }, name, kind);
      h.addEventListener('contextmenu', e => { if (e.target === name && document.activeElement === name) return; e.preventDefault(); this.columnMenu(i, e.clientX, e.clientY); });
      return h;
    }));
    this.at = [Math.min(this.at[0], Math.max(0, rows.length - 1)), Math.min(this.at[1], Math.max(0, columns.length - 1))];
    this.from = null; this.paint();
  }
  columnMenu(i, x, y) {
    const { doc } = this, now = doc.table.columns[i].type || null, kind = (label, type, ic) => ({ label, icon: ic, checked: () => now === type, action: () => doc.change('Change column type', d => d.setColumn(i, { type })) });
    showMenu([kind('Recognise by itself', null, 'wand'), kind('Numbers', 'number', 'number'), kind('Dates', 'date', 'date'), kind('Text', 'text', 'text'), '-',
      { label: 'Insert column on the left', icon: 'plus', action: () => doc.change('Insert column', d => d.insertColumn(i)) }, { label: 'Insert column on the right', action: () => doc.change('Insert column', d => d.insertColumn(i + 1)) },
      { label: 'Delete column', icon: 'trash', disabled: doc.table.columns.length < 2, action: () => doc.change('Delete column', d => d.removeColumn(i)) }], x, y);
  }

  paint() {
    if (!this.doc || !this.node.isConnected || !this.w) return;
    const { rows } = this.doc.table, p = this.doc.p, top = Math.max(0, this.node.scrollTop - 8 * RH), from = Math.floor(top / RH), to = Math.min(rows.length, from + Math.ceil(this.node.clientHeight / RH) + 17);
    if (this.from === from && this.to === to) return;
    if (this.editor) this.commit();
    this.from = from; this.to = to;
    const out = [];
    for (let r = from; r < to; r++) {
      const row = rows[r];
      out.push(el(`div.dt-r${row.off ? '.off' : ''}`, { role: 'row', dataset: { r }, style: { top: `${r * RH}px` } },
        el('div.dt-n', { style: { width: `${NUM}px` }, title: t(row.off ? 'Use this row again' : 'Leave out of the chart') }, r + 1),
        ...row.c.map((v, c) => {
          const col = p.cols[c], odd = !row.off && (col.type === 'number' || col.type === 'date') && col.values[r] === null && !isMissing(v);
          return el(`div.dt-c${col.type === 'number' ? '.num' : ''}${odd ? '.odd' : ''}`, { role: 'gridcell', dataset: { c }, title: odd ? t('Not a value of this column, so it is left out') : null, style: { width: `${this.w[c]}px` } }, show(v));
        })));
    }
    this.body.replaceChildren(...out);
    this.mark();
  }
  cell(r, c) { return this.body.querySelector(`.dt-r[data-r="${r}"] > .dt-c[data-c="${c}"]`); }
  mark() { this.body.querySelector('.dt-c.on')?.classList.remove('on'); this.cell(...this.at)?.classList.add('on'); }
  select(r, c) {
    const { rows, columns } = this.doc.table;
    this.at = [Math.max(0, Math.min(rows.length - 1, r)), Math.max(0, Math.min(columns.length - 1, c))];
    const n = this.node, y = this.at[0] * RH, x0 = this.x[this.at[1]], x1 = this.x[this.at[1] + 1];
    if (y < n.scrollTop) n.scrollTop = y; else if (y + RH + HEAD > n.scrollTop + n.clientHeight) n.scrollTop = y + RH + HEAD - n.clientHeight;
    if (x0 - NUM < n.scrollLeft) n.scrollLeft = x0 - NUM; else if (x1 > n.scrollLeft + n.clientWidth) n.scrollLeft = x1 - n.clientWidth;
    this.paint(); this.mark();
  }
  reveal(c) { this.select(this.at[0], c); }

  edit(text = null) {
    const node = this.cell(...this.at); if (!node) return;
    const [r, c] = this.at, input = el('input.dt-edit', { type: 'text', value: text ?? show(this.doc.table.rows[r].c[c]), spellcheck: 'false', 'aria-label': t('Value') });
    this.editor = { input, r, c };
    node.replaceChildren(input); input.focus({ preventScroll: true });
    if (text === null) input.select(); else input.setSelectionRange(text.length, text.length);
    input.addEventListener('keydown', e => {
      e.stopPropagation();
      const go = { Enter: [e.shiftKey ? -1 : 1, 0], Tab: [0, e.shiftKey ? -1 : 1] }[e.key];
      if (go) { e.preventDefault(); this.commit(); this.node.focus({ preventScroll: true }); this.step(...go); }
      if (e.key === 'Escape') { this.editor = null; this.from = null; this.paint(); this.node.focus({ preventScroll: true }); }
    });
    input.addEventListener('blur', () => this.commit());
  }
  commit() {
    const e = this.editor; if (!e) return;
    this.editor = null;
    const old = this.doc.table.rows[e.r]?.c[e.c];
    if (e.input.value === show(old)) { this.from = null; this.paint(); return; }
    const v = typed(e.input.value, this.doc.p.cols[e.c]);
    this.doc.change('Edit cell', d => d.setCell(e.r, e.c, v));
  }
  /** Down from the last row adds a row, so a table can be typed in one go. */
  step(dr, dc) {
    let [r, c] = this.at; const { rows, columns } = this.doc.table;
    r += dr; c += dc;
    if (c >= columns.length) { c = 0; r++; } else if (c < 0) { c = columns.length - 1; r--; }
    if (r >= rows.length && rows.at(-1)?.c.some(v => v !== '')) this.doc.change('Insert row', d => d.insertRow(rows.length));
    this.select(r, c);
  }
  key(e) {
    if (e.target !== this.node || !this.doc) return;
    const mod = e.metaKey || e.ctrlKey, [r, c] = this.at, page = Math.floor(this.node.clientHeight / RH) - 3;
    const go = { ArrowUp: [r - 1, c], ArrowDown: [r + 1, c], ArrowLeft: [r, c - 1], ArrowRight: [r, c + 1], PageUp: [r - page, c], PageDown: [r + page, c], Home: [mod ? 0 : r, 0], End: [mod ? 1e9 : r, 1e9] }[e.key];
    if (go && !e.altKey) { e.preventDefault(); e.stopPropagation(); this.select(...go); return; }
    if (e.key === 'Tab') { const next = c + (e.shiftKey ? -1 : 1); if (next >= 0 && next < this.doc.table.columns.length) { e.preventDefault(); this.select(r, next); } return; }
    if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); this.edit(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); this.doc.change('Edit cell', d => d.setCell(r, c, '')); return; }
    if (mod && e.key.toLowerCase() === 'c') { e.preventDefault(); e.stopPropagation(); this.actions.copy(String(show(this.doc.table.rows[r].c[c])), { quiet: true }); return; }
    if (e.key.length === 1 && !mod && !e.altKey) { e.preventDefault(); e.stopPropagation(); this.edit(e.key); }
  }
  /** Pasted cells fill the table from the marked cell on and add rows and columns where needed. */
  paste(text) {
    const grid = parseText(text); if (!grid.length) return false;
    const [r0, c0] = this.at;
    this.doc.change('Paste', d => {
      const need = c0 + Math.max(...grid.map(r => r.length)), cols = [...d.table.columns];
      while (cols.length < need) cols.push({ name: '' });
      const rows = d.table.rows.map(r => ({ ...r, c: [...r.c, ...Array(cols.length - r.c.length).fill('')] }));
      while (rows.length < r0 + grid.length) rows.push({ c: cols.map(() => '') });
      grid.forEach((g, i) => { const row = { ...rows[r0 + i], c: [...rows[r0 + i].c] }; g.forEach((v, j) => { row.c[c0 + j] = typeof v === 'number' ? v : String(v).trim(); }); rows[r0 + i] = row; });
      d.table = { columns: cols, rows };
    });
    return true;
  }
}
