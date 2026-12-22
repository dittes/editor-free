// tables.js
// Tables: making them, rows and columns, joining cells, borders, and dragging column edges.

import { key, parse } from './ox.js';
import { grid, newPara, renderTable, toHtml, paraOf, textLen, hydrate } from './model.js';
import { PX } from './pager.js';
import { findStyle } from './styles.js';

const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const setD = (n, name, patch) => { const k = key(clean({ ...parse(n.dataset[name]), ...patch })); if (k) n.dataset[name] = k; else delete n.dataset[name]; };
const cellOf = p => p?.closest('td');
const cols = t => [...t.querySelectorAll(':scope > colgroup > col')];
const widths = t => cols(t).map(c => +c.dataset.w || 40);
const setWidths = (t, w) => { t.querySelector(':scope > colgroup').replaceChildren(...w.map(x => { const c = document.createElement('col'); c.dataset.w = Math.round(x * 10) / 10; return c; })); };

/** Cells between the ends of a selection that spans several cells of one table, or null. */
export function selectedCells(ed, sel = ed.selection()) {
  if (!sel || sel.collapsed || ed.image) return null;
  const a = cellOf(sel.a.p), b = cellOf(sel.b.p);
  if (!a || !b || a === b || a.closest('table') !== b.closest('table')) return null;
  return box(a.closest('table'), [a, b]).cells;
}
function box(table, tds) {
  const g = grid(table), hit = g.cells.filter(c => tds.includes(c.td));
  let r0 = Math.min(...hit.map(c => c.r)), r1 = Math.max(...hit.map(c => c.r + c.rs)), c0 = Math.min(...hit.map(c => c.c)), c1 = Math.max(...hit.map(c => c.c + c.cs)), grow = true;
  while (grow) { grow = false; for (const c of g.cells) if (c.r < r1 && c.r + c.rs > r0 && c.c < c1 && c.c + c.cs > c0) { if (c.r < r0) { r0 = c.r; grow = true; } if (c.r + c.rs > r1) { r1 = c.r + c.rs; grow = true; } if (c.c < c0) { c0 = c.c; grow = true; } if (c.c + c.cs > c1) { c1 = c.c + c.cs; grow = true; } } }
  return { r0, r1, c0, c1, g, cells: g.cells.filter(c => c.r >= r0 && c.r < r1 && c.c >= c0 && c.c < c1).map(c => c.td) };
}
export function markCells(ed) {
  const on = new Set(selectedCells(ed) || []);
  for (const td of ed.flow.querySelectorAll('td.csel')) if (!on.has(td)) td.classList.remove('csel');
  for (const td of on) td.classList.add('csel');
}
/** The table at the cursor and the cells the command is for. */
function here(ed, sel = ed.selection()) {
  const td = cellOf(sel?.a.p), table = td?.closest('table');
  if (!table) return null;
  return { table, ...box(table, selectedCells(ed, sel) || [td]), td };
}
const done = (ed, table, td) => { renderTable(table, ed.doc); const p = td?.isConnected ? td.querySelector('p') : table.querySelector('p'); return p ? [{ p, o: 0 }] : null; };
const act = (ed, label, fn) => ed.edit(label, (d, sel) => { const h = here(ed, sel); return h ? fn(h, d, sel) : null; }, { reveal: false });

export function makeTable(doc, rows, columns, width, { style = 'TableGrid', head = false, cells = null, widths: ws = null, look = 0x4a0 } = {}) {
  const t = document.createElement('table'), sty = doc.useStyle(style);
  t.dataset.t = key({ sty: findStyle(doc.styles, style) ? sty : undefined, look: head ? 0x20 : look & ~0x20 });
  const cg = document.createElement('colgroup'), tb = document.createElement('tbody'); t.append(cg, tb);
  setWidths(t, ws || Array(columns).fill(width / columns));
  for (let r = 0; r < rows; r++) {
    const tr = document.createElement('tr');
    if (head && r === 0) tr.dataset.w = key({ head: 1 });
    for (let c = 0; c < columns; c++) { const td = document.createElement('td'), p = document.createElement('p'); p.dataset.s = doc.styles.normal; if (cells?.[r]?.[c]) p.innerHTML = cells[r][c]; td.append(p); if (head && r === 0) td.dataset.c = key({ shd: '#eef2f7' }); tr.append(td); }
    tb.append(tr);
  }
  return t;
}
export function insertTable(ed, rows, columns, opts = {}) {
  ed.edit('Insert table', (d, sel) => {
    let at = ed.remove(sel);
    if (at.o || textLen(at.p)) { if (at.o === textLen(at.p) && !at.p.nextElementSibling) at = ed.split(at); else if (at.o) at = ed.split(at); }
    const holder = cellOf(at.p) || at.p.closest('section') || at.p.parentElement, sec = d.section(holder.dataset?.sec);
    const width = cellOf(at.p) ? cellOf(at.p).clientWidth / PX - 11 : sec ? (sec.w - sec.ml - sec.mr - (sec.gut || 0) - (sec.cols - 1) * sec.gap) / sec.cols : 451;
    const t = makeTable(d, rows, columns, width, opts);
    at.p.before(t);
    hydrate(t, d);
    return [{ p: t.querySelector('p'), o: 0 }];
  });
}

const blankLike = (ed, td) => { const n = document.createElement('td'), src = td?.querySelector('p'); if (td?.dataset.c) n.dataset.c = td.dataset.c; const p = newPara(ed.doc, src?.dataset.s || ''); if (src?.dataset.p) p.dataset.p = src.dataset.p; n.append(p); hydrate(p, ed.doc); return n; };

export function addRow(ed, after = true) {
  act(ed, 'Add row', ({ table, g, r0, r1, td }) => {
    const at = after ? r1 : r0, src = after ? r1 - 1 : r0, tr = document.createElement('tr'), ref = table.rows[src], seen = new Set();
    let first = null;
    if (ref.dataset.w) tr.dataset.w = key(clean({ ...parse(ref.dataset.w), head: undefined }));
    for (let c = 0; c < g.cols; c++) {
      const cur = g.map[src]?.[c], info = g.cells.find(x => x.td === cur);
      if (!cur || seen.has(cur)) continue;
      seen.add(cur);
      if (info.r < at && info.r + info.rs > at) { cur.rowSpan++; continue; }
      const n = blankLike(ed, cur); if (info.cs > 1) n.colSpan = info.cs;
      tr.append(n); if (info.td === td || !first) first = n;
    }
    if (at >= table.rows.length) table.tBodies[0].append(tr); else table.rows[at].before(tr);
    return done(ed, table, first);
  });
}
export function addColumn(ed, after = true) {
  act(ed, 'Add column', ({ table, g, c0, c1, r0 }) => {
    const at = after ? c1 : c0, src = after ? c1 - 1 : c0, w = widths(table), total = w.reduce((a, b) => a + b, 0);
    w.splice(at, 0, w[src]); const k = total / w.reduce((a, b) => a + b, 0);
    const rows = [...table.rows]; let first = null; const seen = new Set();
    rows.forEach((tr, r) => {
      const cur = g.map[r]?.[src], info = g.cells.find(x => x.td === cur);
      if (info && info.c < at && info.c + info.cs > at) { if (!seen.has(cur)) { seen.add(cur); cur.colSpan++; } return; }
      if (info && seen.has(cur)) return;
      if (cur) seen.add(cur);
      const n = blankLike(ed, cur), next = g.cells.filter(x => x.r === r && x.c >= at).sort((a, b) => a.c - b.c)[0];
      if (info?.rs > 1 && info.r === r) n.rowSpan = info.rs;
      if (next) next.td.before(n); else tr.append(n);
      if (r === r0) first = n;
    });
    setWidths(table, w.map(x => x * k));
    return done(ed, table, first);
  });
}
export function deleteRows(ed) {
  act(ed, 'Delete row', h => {
    const { table, g, r0, r1, c0 } = h;
    if (r0 === 0 && r1 >= table.rows.length) return dropTable(ed, table);
    for (const c of g.cells) {
      const end = c.r + c.rs;
      if (c.r >= r1 || end <= r0) continue;
      if (c.r < r0) c.td.rowSpan = c.rs - (Math.min(end, r1) - r0);
      else if (end > r1) { const next = g.cells.filter(x => x.r === r1 && x.c > c.c).sort((a, b) => a.c - b.c)[0]; c.td.rowSpan = end - r1; if (next) next.td.before(c.td); else table.rows[r1].append(c.td); }
    }
    const rows = [...table.rows].slice(r0, r1); rows.forEach(r => r.remove());
    const n = grid(table), row = Math.min(r0, table.rows.length - 1);
    return done(ed, table, n.map[row]?.[c0]);
  });
}
export function deleteColumns(ed) {
  act(ed, 'Delete column', ({ table, g, c0, c1, r0 }) => {
    if (c0 === 0 && c1 >= g.cols) return dropTable(ed, table);
    for (const c of g.cells) { const a = Math.max(c.c, c0), b = Math.min(c.c + c.cs, c1); if (b <= a) continue; if (b - a >= c.cs) c.td.remove(); else c.td.colSpan = c.cs - (b - a); }
    const w = widths(table); w.splice(c0, c1 - c0); setWidths(table, w);
    for (const tr of [...table.rows]) if (!tr.cells.length) tr.remove();
    const n = grid(table);
    return done(ed, table, n.map[Math.min(r0, table.rows.length - 1)]?.[Math.min(c0, w.length - 1)]);
  });
}
function dropTable(ed, table) {
  let p = table.nextElementSibling;
  if (p?.localName !== 'p') { p = newPara(ed.doc); table.after(p); }
  table.remove();
  return [{ p, o: 0 }];
}
export const deleteTable = ed => act(ed, 'Delete table', ({ table }) => dropTable(ed, table));

export function mergeCells(ed) {
  act(ed, 'Merge cells', ({ table, cells, r0, r1, c0, c1 }) => {
    if (cells.length < 2) return null;
    const [first, ...rest] = cells;
    for (const td of rest) { for (const p of [...td.children]) if (p.localName !== 'p' || textLen(p)) first.append(p); td.remove(); }
    const ps = [...first.children]; if (ps.length > 1 && ps[0].localName === 'p' && !textLen(ps[0])) ps[0].remove();
    first.colSpan = c1 - c0; first.rowSpan = r1 - r0;
    // Rows left without a cell of their own disappear
    for (let r = r1 - 1; r > r0; r--) if (!table.rows[r].cells.length) { const g = grid(table); for (const c of g.cells) if (c.r < r && c.r + c.rs > r) c.td.rowSpan = c.rs - 1; table.rows[r].remove(); }
    return done(ed, table, first);
  });
}
export function splitCell(ed) {
  act(ed, 'Split cell', ({ table, g, td }) => {
    const c = g.cells.find(x => x.td === td);
    if (c.cs === 1 && c.rs === 1) { // cut one cell into two side by side
      const w = widths(table), half = w[c.c] / 2; w.splice(c.c, 1, half, half);
      for (const x of g.cells) if (x.td !== td && x.c <= c.c && x.c + x.cs > c.c) x.td.colSpan = x.cs + 1;
      td.after(blankLike(ed, td)); setWidths(table, w);
    } else {
      td.colSpan = 1; td.rowSpan = 1;
      for (let r = c.r; r < c.r + c.rs; r++) {
        const next = g.cells.filter(x => x.r === r && x.c >= c.c + c.cs).sort((a, b) => a.c - b.c)[0];
        for (let k = r === c.r ? 1 : 0; k < c.cs; k++) { const n = blankLike(ed, td); if (next) next.td.before(n); else table.rows[r].append(n); }
      }
    }
    return done(ed, table, td);
  });
}

export const cellFormat = (ed, patch, label = 'Cell') => act(ed, label, ({ table, cells }, d, sel) => { for (const td of cells) setD(td, 'c', typeof patch === 'function' ? patch(parse(td.dataset.c)) : patch); renderTable(table, d); return [sel.a, sel.b]; });
export const tableFormat = (ed, patch, label = 'Table') => act(ed, label, ({ table }, d, sel) => { setD(table, 't', patch); renderTable(table, d); return [sel.a, sel.b]; });
export const rowFormat = (ed, patch, label = 'Row') => act(ed, label, ({ table, r0, r1 }, d, sel) => { for (const tr of [...table.rows].slice(r0, r1)) setD(tr, 'w', patch); renderTable(table, d); return [sel.a, sel.b]; });
/** Repeat the first row at the top of every page. */
export const headRow = (ed, on) => act(ed, 'Header row', ({ table }, d, sel) => { setD(table.rows[0], 'w', { head: on ? 1 : undefined }); renderTable(table, d); return [sel.a, sel.b]; });
/** Borders of the chosen cells: all, outside, inside or none. */
export function borders(ed, kind, w = 0.5, c = '#000000') {
  act(ed, 'Borders', ({ table, g, cells, r0, r1, c0, c1 }, d, sel) => {
    const on = { s: 'solid', w, c, p: 0 }, off = { s: 'none' };
    for (const x of g.cells) {
      if (!cells.includes(x.td)) continue;
      const bd = { ...parse(x.td.dataset.c).bd };
      const edge = { t: x.r === r0, b: x.r + x.rs === r1, l: x.c === c0, r: x.c + x.cs === c1 };
      for (const k of ['t', 'r', 'b', 'l']) { if (kind === 'all') bd[k] = on; else if (kind === 'none') bd[k] = off; else if (kind === 'outside') { if (edge[k]) bd[k] = on; } else if (kind === 'inside' && !edge[k]) bd[k] = on; }
      setD(x.td, 'c', { bd });
    }
    // The neighbours share these edges
    for (const x of g.cells) {
      if (cells.includes(x.td)) continue;
      const row = x.r < r1 && x.r + x.rs > r0, col = x.c < c1 && x.c + x.cs > c0, bd = { ...parse(x.td.dataset.c).bd }, v = kind === 'none' ? off : kind === 'inside' ? null : on;
      if (!v) continue;
      if (row && x.c + x.cs === c0) bd.r = v; else if (row && x.c === c1) bd.l = v; else if (col && x.r + x.rs === r0) bd.b = v; else if (col && x.r === r1) bd.t = v; else continue;
      setD(x.td, 'c', { bd });
    }
    renderTable(table, d);
    return [sel.a, sel.b];
  });
}
export const evenColumns = ed => act(ed, 'Even columns', ({ table }, d, sel) => { const w = widths(table), s = w.reduce((a, b) => a + b, 0); setWidths(table, w.map(() => s / w.length)); renderTable(table, d); return [sel.a, sel.b]; });
export const cellInfo = td => ({ ...parse(td.dataset.c), table: parse(td.closest('table').dataset.t), row: parse(td.parentElement.dataset.w), head: !!parse(td.closest('table').rows[0].dataset.w).head });
export const selectTable = ed => { const h = here(ed); if (!h) return; const ps = [...h.table.querySelectorAll('p')]; ed.select({ p: ps[0], o: 0 }, { p: ps.at(-1), o: textLen(ps.at(-1)) }); };

export function nextCell(ed, dir) {
  const td = cellOf(ed.selection().a.p), all = [...td.closest('table').querySelectorAll('td')].filter(x => x.closest('table') === td.closest('table')), to = all[all.indexOf(td) + dir];
  if (!to) { if (dir > 0) addRow(ed, true), ed.select({ p: [...td.closest('table').rows].at(-1).cells[0].querySelector('p'), o: 0 }); return; }
  const ps = [...to.querySelectorAll('p')];
  ed.select({ p: ps[0], o: 0 }, { p: ps.at(-1), o: textLen(ps.at(-1)) });
  ed.reveal(to.getBoundingClientRect());
}

/** Chosen cells as a table of their own, for the clipboard. */
export function copyCells(ed, cells) {
  const table = cells[0].closest('table'), b = box(table, cells), t = document.createElement('table'), w = widths(table).slice(b.c0, b.c1);
  if (table.dataset.t) t.dataset.t = table.dataset.t;
  const cg = document.createElement('colgroup'), tb = document.createElement('tbody'); t.append(cg, tb); setWidths(t, w);
  for (let r = b.r0; r < b.r1; r++) { const tr = document.createElement('tr'); for (const c of b.g.cells) if (c.r === r && b.cells.includes(c.td)) tr.append(c.td.cloneNode(true)); tb.append(tr); }
  return toHtml(t);
}

// ─── Column edges ────────────────────────────────────────────────────────────

export function columnHandles(ed, e) {
  const old = ed.colbar;
  if (old?.classList.contains('on') || e.target === old) return;
  const td = e.target.closest?.('td'), table = td?.closest('table');
  if (!table || !ed.flow.contains(table)) { old?.remove(); ed.colbar = null; return; }
  const r = td.getBoundingClientRect(), right = r.right - e.clientX < 6, left = e.clientX - r.left < 6;
  if (!right && !left) { old?.remove(); ed.colbar = null; return; }
  const g = grid(table), c = g.cells.find(x => x.td === td), edge = right ? c.c + c.cs : c.c;
  if (!edge) { old?.remove(); ed.colbar = null; return; }
  const bar = old || document.createElement('div'), o = ed.stage.getBoundingClientRect(), z = ed.zoom;
  bar.className = 'colbar';
  bar.style.cssText = `left:${((right ? r.right : r.left) - o.left) / z}px;top:${(r.top - o.top) / z}px;height:${r.height / z}px`;
  bar.onpointerdown = ev => {
    ev.preventDefault(); ev.stopPropagation();
    ed.flush();
    bar.classList.add('on'); bar.setPointerCapture(ev.pointerId);
    const x0 = ev.clientX, w0 = widths(table), els = cols(table), pos = parseFloat(bar.style.left), last = edge === w0.length;
    let w = w0;
    bar.onpointermove = m => {
      let d = (m.clientX - x0) / z / PX;
      d = Math.max(14 - w0[edge - 1], last ? d : Math.min(w0[edge] - 14, d));
      w = w0.map((v, i) => (i === edge - 1 ? v + d : i === edge && !last ? v - d : v));
      bar.style.left = `${pos + d * PX}px`;
      if (parse(table.dataset.t).w?.t !== 'pct') { els.forEach((n, i) => { n.style.width = `${w[i]}pt`; }); table.style.width = `${w.reduce((a, b) => a + b, 0)}pt`; }
    };
    bar.onpointerup = () => { bar.onpointermove = null; bar.remove(); ed.colbar = null; if (w !== w0) ed.edit('Column width', d => { setWidths(table, w); renderTable(table, d); }, { reveal: false }); };
  };
  if (!old) { ed.stage.append(bar); ed.colbar = bar; }
}
void paraOf;
