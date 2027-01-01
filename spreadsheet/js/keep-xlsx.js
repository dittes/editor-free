// keep-xlsx.js
// Reads what an .xlsx holds besides cells (charts, pictures, shapes, tables, sparklines, print settings, names,
// theme, macros) and writes it back, together with the charts made in this app. See keep.js for where it stays.

import { parseRange, rangeAddr, quoteSheet } from './formula.js';
import { chartData, PALETTES } from './charts.js';
import { chartXml } from '../../shared/chart-xml.js';
import { KEPT, remember, lookOf, untouched } from './keep.js';
import { t } from './i18n.js';

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
const CH = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const DR = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const EMU = 9525;
const TYPES = 'application/vnd.openxmlformats-officedocument.';

const xesc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const serial = n => new XMLSerializer().serializeToString(n);
/** A piece of a sheet as text; the sheet declares the main namespace itself. */
const piece = n => {
  const c = n.cloneNode(true);
  for (const x of [c, ...c.getElementsByTagName('*')]) for (const a of [...x.attributes]) if (/microsoft\.com\/office\/spreadsheetml\/(2009\/9\/ac|2014\/revision)/.test(a.namespaceURI || '')) x.removeAttributeNode(a);
  return serial(c).replaceAll(` xmlns="${NS}"`, '');
};
const kid = (n, tag) => (n ? [...n.children].find(x => x.localName === tag) || null : null);
const all = (n, tag) => (n ? [...n.getElementsByTagName('*')].filter(x => x.localName === tag) : []);
const val = (n, tag) => kid(n, tag)?.getAttribute('val') ?? null;
const resolve = (from, target) => {
  if (target.startsWith('/')) return target.slice(1);
  const out = from.split('/').slice(0, -1);
  for (const p of target.split('/')) if (p === '..') out.pop(); else if (p !== '.') out.push(p);
  return out.join('/');
};
const relsPath = p => p.replace(/([^/]+)$/, '_rels/$1.rels');

// ─── Where things lie ─────────────────────────────────────────────────────────

const DEF_W = 96, DEF_H = 24;
const colPx = (s, c) => (s.hiddenCols[c] ? 0 : s.colWidths[c] ?? DEF_W);
const rowPx = (s, r) => (s.hiddenRows[r] ? 0 : s.rowHeights[r] ?? DEF_H);
const posOf = (s, size, i, off) => { let p = 0; for (let k = 0; k < i; k++) p += size(s, k); return p + Math.min(off / EMU, Math.max(size(s, i), 1)); };
function cellAt(s, size, px) {
  let i = 0;
  while (i < 20000 && px >= size(s, i)) { px -= size(s, i); i++; }
  return [i, Math.round(Math.max(0, px) * EMU)];
}

// ─── Reading ──────────────────────────────────────────────────────────────────

/** A reader for one zip: parts with everything they point at. */
export function openParts(files, strFromU8) {
  const text = p => (files[p] ? strFromU8(files[p]) : '');
  const xml = p => (files[p] ? new DOMParser().parseFromString(text(p), 'application/xml') : null);
  const types = xml('[Content_Types].xml'), byName = new Map(), byExt = new Map();
  for (const n of types?.documentElement.children || []) {
    if (n.localName === 'Override') byName.set(n.getAttribute('PartName').slice(1).toLowerCase(), n.getAttribute('ContentType'));
    else byExt.set((n.getAttribute('Extension') || '').toLowerCase(), n.getAttribute('ContentType'));
  }
  const relsOf = p => [...(xml(relsPath(p))?.documentElement.children || [])].map(r => {
    const external = r.getAttribute('TargetMode') === 'External', target = r.getAttribute('Target') || '';
    return { id: r.getAttribute('Id'), type: r.getAttribute('Type') || '', external, target: external ? target : resolve(p, target) };
  });
  const memo = new Map();
  const part = p => {
    if (memo.has(p)) return memo.get(p);
    if (!files[p]) return null;
    const type = byName.get(p.toLowerCase()) || byExt.get(p.split('.').pop().toLowerCase()) || 'application/octet-stream';
    const out = { path: p, type, bytes: files[p], rels: [] };
    memo.set(p, out);
    out.rels = linked(relsOf(p));
    return out;
  };
  const linked = rels => rels.map(r => (r.external ? r : { ...r, part: part(r.target) })).filter(r => r.external || r.part);
  return { text, xml, relsOf, part, linked };
}

/** Theme colours of the file, in the order cells count them: light 1, dark 1, light 2, dark 2, accents. */
export function themeColors(doc) {
  const box = all(doc, 'clrScheme')[0];
  if (!box) return null;
  const of = n => { const c = kid(box, n)?.firstElementChild; return c ? `#${(c.getAttribute('lastClr') || c.getAttribute('val') || '000000').toUpperCase()}` : '#000000'; };
  return ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map(of);
}

/** The leftovers of one sheet. */
export function readSheetKeep(sx) {
  const root = sx.documentElement, out = { ext: [] };
  for (const tag of ['sheetProtection', 'protectedRanges', 'printOptions', 'pageMargins', 'pageSetup', 'headerFooter', 'rowBreaks', 'colBreaks', 'ignoredErrors', 'phoneticPr']) {
    const n = kid(root, tag);
    if (!n) continue;
    if (tag === 'pageSetup') n.removeAttributeNS(REL, 'id');
    out[tag] = piece(n);
  }
  // Columns without a width of their own have the sheet's usual one, in the file as before
  if (kid(root, 'sheetFormatPr')) out.format = piece(kid(root, 'sheetFormatPr'));
  const pr = kid(root, 'sheetPr');
  if (pr) {
    out.code = pr.getAttribute('codeName');
    out.pr = [...pr.children].filter(n => n.localName === 'outlinePr' || n.localName === 'pageSetUpPr').map(piece).join('');
  }
  const list = kid(root, 'extLst');
  for (const ext of list ? [...list.children] : []) {
    if (all(ext, 'sparklineGroups').length) out.ext.push(piece(ext));
    const rules = all(ext, 'conditionalFormattings')[0];
    if (rules) {
      // Data bars and icons keep their finer points here; other rules are written by the app itself
      for (const cf of [...rules.children]) { for (const r of all(cf, 'cfRule')) if (!/^(dataBar|iconSet)$/.test(r.getAttribute('type'))) r.remove(); if (!all(cf, 'cfRule').length) cf.remove(); }
      if (rules.children.length) out.ext.push(piece(ext));
    }
  }
  return out;
}

const PLOTS = { barChart: 'column', bar3DChart: 'column', lineChart: 'line', line3DChart: 'line', areaChart: 'area', area3DChart: 'area', pieChart: 'pie', pie3DChart: 'pie', ofPieChart: 'pie', doughnutChart: 'donut', scatterChart: 'scatter', bubbleChart: 'scatter', radarChart: 'line', stockChart: 'line', surfaceChart: 'area', surface3DChart: 'area' };
const LIVE = new Set(['barChart', 'bar3DChart', 'lineChart', 'areaChart', 'pieChart', 'pie3DChart', 'doughnutChart', 'scatterChart']);

/** A chart part → what the app can draw, with the cells its numbers come from. */
function readChart(doc, theme) {
  const chart = all(doc, 'chart')[0], area = kid(chart, 'plotArea'), plots = [...(area?.children || [])].filter(n => PLOTS[n.localName]);
  if (!plots.length) return null;
  const first = plots[0], kind = first.localName, type = /^bar/.test(kind) && val(first, 'barDir') === 'bar' ? 'bar' : PLOTS[kind];
  const source = n => {
    const ref = n && (all(n, 'strRef')[0] || all(n, 'numRef')[0] || all(n, 'multiLvlStrRef')[0]), pts = [];
    const cache = n && (all(n, 'strCache')[0] || all(n, 'numCache')[0] || all(n, 'strLit')[0] || all(n, 'numLit')[0] || all(n, 'lvl')[0]);
    for (const p of cache ? [...cache.children].filter(x => x.localName === 'pt') : []) pts[+p.getAttribute('idx')] = kid(p, 'v')?.textContent ?? '';
    const count = +(cache && val(cache, 'ptCount')) || pts.length;
    return { f: ref ? kid(ref, 'f')?.textContent : null, v: Array.from({ length: Math.min(count, 2000) }, (_, i) => pts[i] ?? null) };
  };
  const color = n => {
    const c = kid(kid(n, 'spPr'), 'solidFill') || kid(kid(kid(n, 'spPr'), 'ln'), 'solidFill'), x = c?.firstElementChild;
    if (x?.localName === 'srgbClr') return `#${x.getAttribute('val')}`;
    const i = { accent1: 4, accent2: 5, accent3: 6, accent4: 7, accent5: 8, accent6: 9, tx1: 1, bg1: 0, tx2: 3, bg2: 2, dk1: 1, lt1: 0, dk2: 3, lt2: 2 }[x?.getAttribute('val')];
    return x?.localName === 'schemeClr' && i !== undefined ? theme[i] : null;
  };
  const series = plots.flatMap(p => [...p.children].filter(x => x.localName === 'ser')).map(s => {
    const tx = kid(s, 'tx'), name = source(tx);
    return { name: name.v[0] ?? kid(tx, 'v')?.textContent ?? '', nameRef: name.f, cat: source(kid(s, 'cat') || kid(s, 'xVal')), val: source(kid(s, 'val') || kid(s, 'yVal')), color: color(s), points: [...s.children].filter(x => x.localName === 'dPt').map(x => [+val(x, 'idx'), color(x)]) };
  });
  if (!series.length) return null;
  const pie = type === 'pie' || type === 'donut', accents = i => theme[4 + (i % 6)];
  const given = new Map(series[0].points), colors = pie ? Array.from({ length: Math.min(60, series[0].val.v.length) }, (_, i) => given.get(i) || accents(i)) : series.map((s, i) => s.color || accents(i));
  const title = kid(chart, 'title'), words = all(title, 't').map(x => x.textContent).join('');
  const out = {
    type, series, colors, live: plots.length === 1 && LIVE.has(kind), palette: 'forest',
    title: words || (title && val(chart, 'autoTitleDeleted') !== '1' && series.length === 1 ? series[0].name : ''),
    legend: !!kid(chart, 'legend'), stacked: /tacked$/.test(val(first, 'grouping') || ''),
    labels: pie ? all(first, 'showPercent').some(x => x.getAttribute('val') !== '0') || all(first, 'showVal').some(x => x.getAttribute('val') !== '0') : false,
  };
  const n = Math.max(...series.map(s => s.val.v.length)), cats = series.find(s => s.cat.v.length)?.cat.v || [];
  out.data = { categories: Array.from({ length: n }, (_, i) => cats[i] ?? String(i + 1)), xs: type === 'scatter' ? cats.map(x => (x === null || x === '' || isNaN(+x) ? null : +x)) : null, series: series.map((s, i) => ({ name: s.name || t('Series {n}', { n: i + 1 }), values: Array.from({ length: n }, (_, k) => (s.val.v[k] == null || s.val.v[k] === '' || isNaN(+s.val.v[k]) ? null : +s.val.v[k])) })) };
  return out;
}

/** "Data!$B$2:$B$9" → { sheet, r1, c1, r2, c2 } */
function area(f) {
  if (!f || /[,(]/.test(f)) return null;
  const bang = f.lastIndexOf('!'), rg = parseRange(f.slice(bang + 1).replace(/\$/g, ''));
  return rg && { sheet: bang > 0 ? f.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'") : '', r1: rg.r1, c1: rg.c1, r2: rg.r2, c2: rg.c2 };
}

/** The range (and range of values) this app would use for the same chart, or null when its cells don't lie side by side. */
function rangesFor(c, own) {
  const vals = c.series.map(s => area(s.val.f)), cat = area(c.series[0].cat.f), names = c.series.map(s => area(s.nameRef));
  if (!c.live || vals.some(v => !v) || (c.type === 'scatter' && !cat)) return null;
  const sheet = vals[0].sheet, same = x => x.sheet === sheet;
  const cols = vals.every((v, i) => same(v) && v.c1 === v.c2 && v.c1 === vals[0].c1 + i && v.r1 === vals[0].r1 && v.r2 === vals[0].r2);
  const rows = !cols && vals.every((v, i) => same(v) && v.r1 === v.r2 && v.r1 === vals[0].r1 + i && v.c1 === vals[0].c1 && v.c2 === vals[0].c2);
  if (!cols && !rows) return null;
  const a = cols ? 'r' : 'c', b = cols ? 'c' : 'r', v0 = vals[0], end = vals.at(-1);
  if (cat && !(same(cat) && cat[`${b}1`] === cat[`${b}2`] && cat[`${a}1`] === v0[`${a}1`] && cat[`${a}2`] === v0[`${a}2`])) return null;
  if (c.series.some(s => (s.cat.f || c.series[0].cat.f) !== c.series[0].cat.f)) return null;
  const head = names.every((n, i) => n && same(n) && n[`${a}1`] === v0[`${a}1`] - 1 && n[`${b}1`] === vals[i][`${b}1`] && n[`${a}2`] === n[`${a}1`]);
  const from = head ? 1 : 0, prefix = sheet && sheet !== own ? `${quoteSheet(sheet)}!` : '';
  const block = { ...v0, r2: end.r2, c2: end.c2, [`${a}1`]: v0[`${a}1`] - from };
  const out = { seriesBy: cols ? 'cols' : 'rows', ...(head ? {} : { names: c.series.map(s => s.name) }) };
  if (cat) return { ...out, range: prefix + rangeAddr({ ...cat, [`${a}1`]: cat[`${a}1`] - from }), values: rangeAddr(block) };
  return { ...out, range: prefix + rangeAddr(block) };
}

const SHOWN = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;
const mime = p => `image/${{ jpg: 'jpeg', svg: 'svg+xml' }[p.split('.').pop().toLowerCase()] || p.split('.').pop().toLowerCase()}`;
const base64 = b => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };

/** Charts, pictures and shapes of a sheet. Fills sheet.charts; returns false when something had to stay behind. */
function readDrawing(z, path, sheet, theme, uid) {
  const dx = z.xml(path), rels = z.linked(z.relsOf(path));
  let complete = true;
  for (const box of [...(dx?.documentElement.children || [])]) {
    const xml = serial(box);
    // Buttons, slicers and embedded files need parts this app doesn't write
    if (/compatExt|drawing\/20\d\d\/slicer|timeslicer|oleObj/.test(xml)) { complete = false; continue; }
    const real = box.localName === 'AlternateContent' ? all(box, 'Choice')[0]?.firstElementChild : box;
    if (!real || !/Anchor$/.test(real.localName)) continue;
    const mark = n => { const m = kid(real, n); return m && { c: +kid(m, 'col').textContent, x: +kid(m, 'colOff').textContent, r: +kid(m, 'row').textContent, y: +kid(m, 'rowOff').textContent }; };
    const a = mark('from'), b = mark('to'), ext = kid(real, 'ext'), pos = kid(real, 'pos');
    const x = a ? posOf(sheet, colPx, a.c, a.x) : +pos?.getAttribute('x') / EMU || 0, y = a ? posOf(sheet, rowPx, a.r, a.y) : +pos?.getAttribute('y') / EMU || 0;
    const w = b ? posOf(sheet, colPx, b.c, b.x) - x : +ext?.getAttribute('cx') / EMU || 200, h = b ? posOf(sheet, rowPx, b.r, b.y) - y : +ext?.getAttribute('cy') / EMU || 120;
    const used = rels.filter(r => xml.includes(`"${r.id}"`));
    const at = { x: Math.round(x), y: Math.round(y), w: Math.max(8, Math.round(w)), h: Math.max(8, Math.round(h)) };
    const info = all(real, 'cNvPr')[0], name = info?.getAttribute('descr') || info?.getAttribute('name') || '';
    const entry = { anchor: xml, rels: used, at, src: null, look: null, chart: null, label: name };
    const graph = used.find(r => /\/chart$/.test(r.type) && r.part), c = graph && readChart(z.xml(graph.part.path), theme);
    const obj = { id: uid('c'), ...at };
    if (c) {
      entry.chart = { ...graph.part, xml: z.text(graph.part.path) };
      entry.rels = used.map(r => (r === graph ? { ...r, part: entry.chart } : r));
      const rg = rangesFor(c, sheet.name);
      if (rg) Object.assign(obj, { type: c.type, title: c.title, legend: c.legend, palette: c.palette, colors: c.colors, stacked: c.stacked, labels: c.labels, ...rg });
      else { Object.assign(obj, { type: 'object', title: c.title || name }); entry.look = { data: c.data, type: c.type, title: c.title, legend: c.legend, colors: c.colors, stacked: c.stacked, labels: c.labels }; }
    } else {
      Object.assign(obj, { type: 'object', title: name });
      const pic = kid(real, 'pic'), blip = pic && all(pic, 'blip')[0], svg = blip && all(blip, 'svgBlip')[0];
      for (const n of [blip, svg]) {
        const p = n && used.find(r => r.id === n.getAttributeNS(REL, 'embed'))?.part;
        if (p && SHOWN.test(p.path)) entry.src = `data:${mime(p.path)};base64,${base64(p.bytes)}`;
      }
    }
    Object.assign(entry, { sig: lookOf(obj), range: obj.range, values: obj.values });
    obj.xl = remember(entry);
    sheet.charts.push(obj);
  }
  return complete;
}

/** Tables of a sheet. */
function readTables(z, rels, sheet) {
  for (const r of rels.filter(x => /\/table$/.test(x.type) && !x.external)) {
    const doc = z.xml(r.target), n = doc?.documentElement, rg = n && parseRange(n.getAttribute('ref') || '');
    if (!rg) continue;
    const cols = all(n, 'tableColumn').map(c => c.getAttribute('name').replace(/_x([0-9a-f]{4})_/gi, (m, h) => String.fromCharCode(parseInt(h, 16))));
    sheet.tables.push({ name: n.getAttribute('displayName') || n.getAttribute('name'), r1: rg.r1, c1: rg.c1, r2: rg.r2, c2: rg.c2, header: n.getAttribute('headerRowCount') !== '0', totals: +n.getAttribute('totalsRowCount') > 0, cols, xml: serial(n) });
  }
}

/**
 * Everything beyond the cells. sheets: the app's sheets in order, paths: their parts.
 * Returns { book, lost: [names of things that can't be kept] }.
 */
export function readKept(z, sheets, paths, { names, uid, toFormula, allNames }) {
  const lost = new Set(), wb = z.xml('xl/workbook.xml'), root = wb?.documentElement;
  const wbRels = z.relsOf('xl/workbook.xml'), themePath = wbRels.find(r => /\/theme$/.test(r.type))?.target;
  const theme = themeColors(z.xml(themePath)) || ['#FFFFFF', '#000000', '#E7E6E6', '#44546A', '#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47'];
  sheets.forEach((s, i) => {
    const rels = z.relsOf(paths[i] || '');
    readTables(z, rels, s);
    for (const r of rels.filter(x => /\/drawing$/.test(x.type))) if (!readDrawing(z, r.target, s, theme, uid) && !rels.some(x => /slicer|timeline/i.test(x.type))) lost.add(t('form controls'));
    for (const r of rels) {
      if (/slicer|timeline/i.test(r.type)) lost.add(t('slicers'));
      else if (/ctrlProp|\/control$|activeX/.test(r.type)) lost.add(t('form controls'));
      else if (/oleObject|\/package$/.test(r.type)) lost.add(t('embedded files'));
      else if (/threadedComment/.test(r.type)) lost.add(t('replies to comments (they become notes)'));
    }
  });
  if (allNames.some(n => /^xl\/(connections\.xml|queryTables\/)/.test(n))) lost.add(t('data connections'));
  const styles = z.xml('xl/styles.xml')?.documentElement;
  const book = {
    names: [], formulas: {}, theme: themePath ? z.part(themePath)?.bytes : null, core: z.part('docProps/core.xml')?.bytes || null, custom: z.part('docProps/custom.xml')?.bytes || null,
    dxfs: [...(kid(styles, 'dxfs')?.children || [])].map(piece), tableStyles: kid(styles, 'tableStyles') ? piece(kid(styles, 'tableStyles')) : null, colors: kid(styles, 'colors') ? piece(kid(styles, 'colors')) : null,
    links: [], code: kid(root, 'workbookPr')?.getAttribute('codeName') || null, date1904: false, vba: null,
  };
  const vba = wbRels.find(r => /vbaProject$/.test(r.type));
  if (vba) book.vba = z.part(vba.target);
  for (const n of kid(root, 'externalReferences')?.children || []) { const p = z.part(wbRels.find(r => r.id === n.getAttributeNS(REL, 'id'))?.target); if (p) book.links.push(p); }
  for (const n of kid(root, 'definedNames')?.children || []) {
    const name = n.getAttribute('name'), local = n.getAttribute('localSheetId'), text = n.textContent;
    if (name === '_xlnm._FilterDatabase' || /^_xlnm\.(Criteria|Extract|Database)/.test(name) || /slicer/i.test(name) || /^#REF!/.test(text)) continue;
    const known = names[name.toUpperCase()];
    if (known && !/^_xlnm/.test(name) && (known.local || null) === (local === null ? null : sheets[+local]?.id)) continue;
    const attrs = [...n.attributes].filter(a => !/^(name|localSheetId)$/.test(a.name) && !a.prefix).map(a => ` ${a.name}="${xesc(a.value)}"`).join('');
    book.names.push({ name, sheet: local === null ? null : sheets[+local]?.id, text, attrs });
    if (!/^_xlnm/.test(name) && !/LAMBDA\(/.test(text)) book.formulas[name.toUpperCase()] = toFormula(text);
  }
  return { book, lost: [...lost], theme };
}

// ─── Writing ──────────────────────────────────────────────────────────────────

// The order Excel insists on for what follows the cells
const ORDER = ['sheetCalcPr', 'sheetProtection', 'protectedRanges', 'scenarios', 'autoFilter', 'sortState', 'dataConsolidate', 'customSheetViews', 'mergeCells', 'phoneticPr', 'conditionalFormatting', 'dataValidations', 'hyperlinks', 'printOptions', 'pageMargins', 'pageSetup', 'headerFooter', 'rowBreaks', 'colBreaks', 'customProperties', 'cellWatches', 'ignoredErrors', 'smartTags', 'drawing', 'legacyDrawing', 'legacyDrawingHF', 'picture', 'oleObjects', 'controls', 'webPublishItems', 'tableParts', 'extLst'];
/** Puts a piece where it belongs behind the cells of a sheet, in place of one that is there already. */
export function insertPiece(xml, tag, text) {
  const end = xml.search(/<\/sheetData>|<sheetData\/>/), cut = xml.indexOf('>', end) + 1;
  let head = xml.slice(0, cut), rest = xml.slice(cut);
  if (tag !== 'conditionalFormatting') rest = rest.replace(new RegExp(`<${tag}(?: [^>]*)?(?:/>|>[\\s\\S]*?</${tag}>)`), '');
  const next = new RegExp(`<(?:${ORDER.slice(ORDER.indexOf(tag) + 1).join('|') || '\\b\\B'})[ />]|</worksheet>`);
  const at = rest.search(next);
  head += rest.slice(0, at);
  return head + text + rest.slice(at);
}

/** <xdr:from> or <xdr:to>: the cell under a point and how far into it. */
function spot(s, x, y, tag, ns = 'xdr:') {
  const [c, cx] = cellAt(s, colPx, x), [r, ry] = cellAt(s, rowPx, y), n = (k, v) => `<${ns}${k}>${v}</${ns}${k}>`;
  return n(tag, n('col', c) + n('colOff', cx) + n('row', r) + n('rowOff', ry));
}

/** A kept object at the place and size it has now. */
function moveAnchor(e, ch, s) {
  return e.anchor
    .replace(/<((?:\w+:)?)from>[\s\S]*?<\/\1from>/g, (m, ns) => spot(s, ch.x, ch.y, 'from', ns))
    .replace(/<((?:\w+:)?)to>[\s\S]*?<\/\1to>/g, (m, ns) => spot(s, ch.x + ch.w, ch.y + ch.h, 'to', ns))
    .replace(/(<(?:\w+:)?pos\b[^>]*?) x="[^"]*" y="[^"]*"/g, (m, a) => `${a} x="${Math.round(ch.x * EMU)}" y="${Math.round(ch.y * EMU)}"`)
    .replace(/(<\/(?:\w+:)?from>|<(?:\w+:)?pos\b[^>]*\/>)(\s*<(?:\w+:)?ext) cx="(\d+)" cy="(\d+)"/g, (m, a, tag, cx, cy) => `${a}${tag} cx="${Math.round(cx * ch.w / e.at.w)}" cy="${Math.round(cy * ch.h / e.at.h)}"`);
}

/** The chart part of a chart made or changed here. */
function ownChart(doc, s, ch) {
  const data = chartData(doc, { ...ch, sheetId: s.id, full: true });
  if (!data.series.length) return null;
  const refs = data.refs, abs = rg => `${quoteSheet(refs.sheet.name)}!${rangeAddr(rg).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}`;
  const at = rg => (rg ? abs(rg) : null);
  return chartXml({ chart: ch.type, data, title: ch.title, legend: ch.legend, labels: ch.labels, stacked: ch.stacked }, {
    colors: ch.colors?.length ? ch.colors : PALETTES[ch.palette] || PALETTES.forest, text: '#334155', muted: '#64748b', grid: '#e2e8f0', bg: '#ffffff', bodyFont: 'Calibri', headingFont: 'Calibri', sizes: [1400, 900], code: data.fmt || 'General',
    refs: refs && { cat: at(refs.cat), name: k => at(refs.names[k]), val: k => at(refs.vals[k]) },
  });
}

/** Writes everything back. files: the zip so far; sheet parts are xl/worksheets/sheet1.xml … in order. */
export function writeKept(doc, files, { strFromU8, strToU8, macros = false }) {
  const read = p => (files[p] ? strFromU8(files[p]) : ''), put = (p, x) => { files[p] = typeof x === 'string' ? strToU8(x) : x; };
  const types = new Map(), exts = new Map(), placed = new Map();
  const free = path => { let p = path, n = 1; while (files[p]) p = path.replace(/\d*(\.[^./]+)$/, `${++n}$1`); return p; };
  const from = (a, b) => { const x = a.split('/').slice(0, -1), y = b.split('/'); while (x.length && x[0] === y[0]) { x.shift(); y.shift(); } return '../'.repeat(x.length) + y.join('/'); };
  const relXml = (path, rels) => `${HEAD}<Relationships xmlns="${PKG}/relationships">${rels.map(r => `<Relationship Id="${r.id}" Type="${xesc(r.type)}" Target="${xesc(r.external ? r.target : from(path, r.path))}"${r.external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
  const place = part => {
    if (placed.has(part)) return placed.get(part);
    const path = free(part.path);
    placed.set(part, path);
    put(path, part.xml ?? part.bytes);
    if (/^image\//.test(part.type)) exts.set(path.split('.').pop().toLowerCase(), part.type); else types.set(path, part.type);
    const rels = part.rels.map(r => (r.external ? r : { ...r, path: place(r.part) }));
    if (rels.length) put(relsPath(path), relXml(path, rels));
    return path;
  };
  const addRel = (path, type, target) => {
    const rp = relsPath(path), xml = read(rp) || relXml(path, []);
    let n = 1; while (xml.includes(`"rId${n}"`)) n++;
    put(rp, xml.replace(/<\/Relationships>|(<Relationships[^>]*)\/>/, (m, open) => `${open ? `${open}>` : ''}<Relationship Id="rId${n}" Type="${type}" Target="${from(path, target)}"/></Relationships>`));
    return `rId${n}`;
  };

  let tableNo = 0;
  doc.sheets.forEach((s, i) => {
    const path = `xl/worksheets/sheet${i + 1}.xml`;
    if (!files[path]) return;
    let xml = read(path);
    const k = s.keep;
    for (const tag of ['sheetProtection', 'protectedRanges', 'printOptions', 'pageMargins', 'pageSetup', 'headerFooter', 'rowBreaks', 'colBreaks', 'phoneticPr', 'ignoredErrors']) if (k?.[tag]) xml = insertPiece(xml, tag, k[tag]);
    if (k?.pr || k?.code) {
      const code = k.code ? ` codeName="${xesc(k.code)}"` : '';
      if (/<sheetPr[ />]/.test(xml)) xml = xml.replace(/<sheetPr([^>]*?)(\/>|>([\s\S]*?)<\/sheetPr>)/, (m, a, b, inner) => `<sheetPr${a.replace(/ codeName="[^"]*"/, '')}${code}>${inner || ''}${k.pr}</sheetPr>`);
      else xml = xml.replace(/<worksheet([^>]*)>/, `<worksheet$1><sheetPr${code}>${k.pr}</sheetPr>`);
    }
    // Charts, pictures and shapes
    const boxes = [], rels = [];
    let own = 0;
    const link = (type, p) => { const id = `rId${rels.length + 1}`; rels.push({ id, type, path: p }); return id; };
    const drawing = free(`xl/drawings/drawing${i + 1}.xml`);
    for (const ch of s.charts) {
      const e = KEPT.get(ch.xl);
      if (e && untouched(ch)) {
        const ids = new Map(e.rels.map(r => { if (r.external) { const id = `rId${rels.length + 1}`; rels.push({ ...r, id }); return [r.id, id]; } return [r.id, link(r.type, place(r.part === e.chart ? { ...r.part } : r.part))]; }));
        boxes.push(moveAnchor(e, ch, s).replace(/(\br:\w+=")([^"]+)"/g, (m, a, id) => (ids.has(id) ? `${a}${ids.get(id)}"` : m)));
        continue;
      }
      const cx = ch.type !== 'object' && ownChart(doc, s, ch);
      if (!cx) continue;
      const p = free(`xl/charts/chart${rels.length + 1}.xml`);
      put(p, cx); types.set(p, `${TYPES}drawingml.chart+xml`);
      const id = link(`${REL}/chart`, p), n = `@${++own}@`;
      boxes.push(`<xdr:oneCellAnchor>${spot(s, ch.x, ch.y, 'from')}<xdr:ext cx="${Math.round(ch.w * EMU)}" cy="${Math.round(ch.h * EMU)}"/><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${n}" name="Chart ${own}"${ch.title ? ` descr="${xesc(ch.title)}"` : ''}/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${CH}"><c:chart xmlns:c="${CH}" r:id="${id}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>`);
    }
    if (boxes.length) {
      const taken = boxes.join('').match(/cNvPr\b[^>]*? id="\d+"/g)?.map(x => +/\d+(?="$)/.exec(x)[0]) || [];
      const body = boxes.join('').replace(/@(\d+)@/g, (m, n) => Math.max(1, ...taken) + +n);
      put(drawing, `${HEAD}<xdr:wsDr xmlns:xdr="${XDR}" xmlns:a="${DR}" xmlns:r="${REL}">${body}</xdr:wsDr>`);
      types.set(drawing, `${TYPES}drawing+xml`);
      if (rels.length) put(relsPath(drawing), relXml(drawing, rels));
      xml = insertPiece(xml, 'drawing', `<drawing r:id="${addRel(path, `${REL}/drawing`, drawing)}"/>`);
    }
    // Tables
    const parts = (s.tables || []).map(tb => {
      const p = free(`xl/tables/table${++tableNo}.xml`);
      put(p, tableXml(tb, tableNo)); types.set(p, `${TYPES}spreadsheetml.table+xml`);
      return `<tablePart r:id="${addRel(path, `${REL}/table`, p)}"/>`;
    });
    if (parts.length) xml = insertPiece(xml, 'tableParts', `<tableParts count="${parts.length}">${parts.join('')}</tableParts>`);
    if (k?.ext.length) {
      const had = /<extLst>([\s\S]*)<\/extLst>\s*<\/worksheet>/.exec(xml)?.[1] || '';
      xml = insertPiece(xml, 'extLst', `<extLst>${had}${k.ext.join('')}</extLst>`);
    }
    if (/\br:id=/.test(xml) && !/<worksheet[^>]*xmlns:r=/.test(xml)) xml = xml.replace('<worksheet', `<worksheet xmlns:r="${REL}"`);
    put(path, xml);
  });

  const book = doc.book;
  let w = read('xl/workbook.xml').replace(/(<definedName name="_xlnm\._FilterDatabase" localSheetId="\d+")>/g, '$1 hidden="1">');
  if (book) {
    const theme = Object.keys(files).find(p => /^xl\/theme\/theme\d*\.xml$/.test(p));
    if (book.theme && theme) put(theme, book.theme);
    if (book.core && files['docProps/core.xml']) put('docProps/core.xml', book.core);
    const names = book.names.map(n => {
      const at = n.sheet == null ? -1 : doc.sheets.findIndex(s => s.id === n.sheet);
      if (n.sheet != null && at < 0) return '';
      return `<definedName name="${xesc(n.name)}"${at >= 0 ? ` localSheetId="${at}"` : ''}${n.attrs}>${xesc(n.text)}</definedName>`;
    }).join('');
    if (names) w = /<definedNames>/.test(w) ? w.replace('</definedNames>', `${names}</definedNames>`) : w.replace('</sheets>', `</sheets><definedNames>${names}</definedNames>`);
    if (book.links.length) {
      const refs = book.links.map(p => `<externalReference r:id="${addRel('xl/workbook.xml', `${REL}/externalLink`, place(p))}"/>`).join('');
      w = w.replace('</sheets>', `</sheets><externalReferences>${refs}</externalReferences>`);
    }
    if (book.code) w = w.replace(/<workbookPr([^>]*?)(\/?)>/, (m, a, b) => `<workbookPr${a.replace(/ codeName="[^"]*"/, '')} codeName="${xesc(book.code)}"${b}>`);
  }
  let ct = read('[Content_Types].xml').replace(/<Default Extension="bin"[^>]*>/, '');   // ours says that every .bin is a workbook
  if (macros) {
    ct = ct.replace('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml', 'application/vnd.ms-excel.sheet.macroEnabled.main+xml');
    if (book?.vba) addRel('xl/workbook.xml', 'http://schemas.microsoft.com/office/2006/relationships/vbaProject', place(book.vba));
  }
  put('xl/workbook.xml', w);
  const known = p => ct.toLowerCase().includes(`partname="/${p.toLowerCase()}"`);
  const add = [...exts].filter(([e]) => !new RegExp(`Extension="${e}"`, 'i').test(ct)).map(([e, x]) => `<Default Extension="${e}" ContentType="${x}"/>`).join('');
  ct = ct.replace(/(<Types[^>]*>)/, `$1${add}`).replace('</Types>', `${[...types].filter(([p]) => !known(p)).map(([p, x]) => `<Override PartName="/${xesc(p)}" ContentType="${x}"/>`).join('')}</Types>`);
  put('[Content_Types].xml', ct);
}

/** A table part: the original with its present place and columns, or a new one. */
function tableXml(tb, id) {
  const esc = s => xesc(s).replace(/_x([0-9a-f]{4})_/gi, '_x005F_x$1_').replace(/\n/g, '_x000a_').replace(/\r/g, '_x000d_');
  const ref = rangeAddr(tb), filter = rangeAddr({ ...tb, r2: tb.r2 - (tb.totals ? 1 : 0) });
  const n = tb.xml ? new DOMParser().parseFromString(tb.xml, 'application/xml').documentElement : null, old = new Map(all(n, 'tableColumn').map((c, i) => [c.getAttribute('name'), [c, i]]));
  const used = new Set(), left = [...old.values()].map(x => x[0]);
  const cols = tb.cols.map((name, i) => {
    // By name first; a renamed column keeps what it had at its place
    const c = old.get(name)?.[0] || (left.length === tb.cols.length ? left[i] : null), keep = c && !used.has(c) ? c : null;
    if (keep) used.add(keep);
    const attrs = keep ? [...keep.attributes].filter(a => /^(totalsRow(Function|Label)|headerRowDxfId|dataDxfId|totalsRowDxfId|dataCellStyle|headerRowCellStyle|totalsRowCellStyle)$/.test(a.name) && !/CellStyle/.test(a.name)).map(a => ` ${a.name}="${xesc(a.value)}"`).join('') : '';
    const inner = keep ? [...keep.children].filter(x => /^(calculatedColumnFormula|totalsRowFormula)$/.test(x.localName)).map(piece).join('') : '';
    return `<tableColumn id="${i + 1}" name="${esc(name)}"${attrs}${inner ? `>${inner}</tableColumn>` : '/>'}`;
  }).join('');
  const style = kid(n, 'tableStyleInfo'), auto = kid(n, 'autoFilter');
  const filters = auto && old.size === tb.cols.length ? [...auto.children].filter(x => x.localName === 'filterColumn').map(piece).join('') : '';
  const extra = n ? [...n.attributes].filter(a => /^(headerRowDxfId|dataDxfId|totalsRowDxfId|headerRowBorderDxfId|tableBorderDxfId|totalsRowBorderDxfId|totalsRowShown|comment)$/.test(a.name)).map(a => ` ${a.name}="${xesc(a.value)}"`).join('') : ' totalsRowShown="0"';
  return `${HEAD}<table xmlns="${NS}" id="${id}" name="${xesc(tb.name)}" displayName="${xesc(tb.name)}" ref="${ref}"${tb.header ? '' : ' headerRowCount="0"'}${tb.totals ? ' totalsRowCount="1"' : ''}${extra}>`
    + (tb.header && (!n || auto) ? `<autoFilter ref="${filter}"${filters ? `>${filters}</autoFilter>` : '/>'}` : '')
    + `<tableColumns count="${tb.cols.length}">${cols}</tableColumns>${style ? piece(style) : n ? '' : '<tableStyleInfo name="TableStyleMedium2" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/>'}</table>`;
}
