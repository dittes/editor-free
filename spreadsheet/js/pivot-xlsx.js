// pivot-xlsx.js
// Real Excel pivot tables: writes a workbook's pivots as pivotTable and
// pivotCache parts into the .xlsx zip, and reads such parts back. Pivots Excel
// has no equivalent for are kept in a small custom XML part instead, so they
// are still live when the file is opened here again.

import { key, fromSerial, parseRange, rangeAddr, FErr } from './formula.js';
import { compute, fieldItems, fieldNames, fieldKey, isShown, itemKey, valueName, newPivot, openBelow, KNOWN_AGGS, SHOW_AS } from './pivot.js';

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const OWN = 'https://editor-free.com/ns/pivot';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const DATA_FIELD = 4294967294; // "the values" in Excel's references (-2)
const GROUP_ORDER = ['months', 'quarters', 'years']; // finest first

/** Text for an ST_Xstring attribute: control characters become _xHHHH_. */
const xs = s => String(s).replace(/_x([0-9a-f]{4})_/gi, '_x005F_x$1_')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u001f\ufffe\uffff]/g, c => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unxs = s => (s == null ? s : s.replace(/_x([0-9a-f]{4})_/gi, (m, h) => String.fromCharCode(parseInt(h, 16))));

const iso = n => {
  const d = fromSerial(n), p = x => String(x).padStart(2, '0');
  return `${d.y}-${p(d.m)}-${p(d.d)}T${p(d.h)}:${p(d.mi)}:${p(d.s)}`;
};

function valueXml(v, asDate) {
  if (v === null) return '<m/>';
  if (typeof v === 'number') return asDate ? `<d v="${iso(v)}"/>` : `<n v="${v}"/>`;
  if (typeof v === 'boolean') return `<b v="${v ? 1 : 0}"/>`;
  if (v instanceof FErr) return `<e v="${xs(v.code)}"/>`;
  return `<s v="${xs(v)}"/>`;
}

/** Attributes of <sharedItems>: which kinds of values the column holds. */
function sharedAttrs(values, asDate) {
  let num = 0, str = 0, other = 0, blank = 0, min = Infinity, max = -Infinity, int = true, long = false;
  for (const v of values) {
    if (v === null) blank++;
    else if (typeof v === 'number') { num++; if (v < min) min = v; if (v > max) max = v; if (!Number.isInteger(v)) int = false; }
    else if (typeof v === 'string') { str++; if (v.length > 255) long = true; }
    else other++;
  }
  let a = '';
  if (num) {
    if (!str && !other && !blank) a += ' containsSemiMixedTypes="0"';
    if (asDate && !str && !other) a += ' containsNonDate="0"';
    if (asDate) a += ' containsDate="1"';
    if (!str && !other) a += ' containsString="0"';
  } else if (!str && !other && blank) a += ' containsNonDate="0" containsString="0"';
  if (blank) a += ' containsBlank="1"';
  if (num && (str || other)) a += ' containsMixedTypes="1"';
  if (num && !asDate) a += ` containsNumber="1"${int ? ' containsInteger="1"' : ''} minValue="${min}" maxValue="${max}"`;
  if (num && asDate) a += ` minDate="${iso(min)}" maxDate="${iso(Math.floor(max) + 1)}"`;
  if (long) a += ' longText="1"';
  return a;
}

/** Can Excel show this pivot as it is? */
function fits(lay, p) {
  if (lay.error || lay.empty || p.error || !p.out || !lay.values.length && !lay.rows.length && !lay.cols.length) return false;
  if (!lay.recs.length) return false;
  for (const a of lay.axes) if (a.x.g && [...a.items.keys()].some(k => k[0] !== 'g')) return false;
  const used = new Set();
  for (const a of lay.axes) { const k = fieldKey(a.x); if (used.has(k)) return false; used.add(k); }
  for (const a of lay.axes) if (!a.x.g && lay.axes.some(b => b.x.f === a.x.f && b.x.g)) return false;
  return true;
}

function pivotXml(doc, p, lay, id, fmtId) {
  const src = p.src, nf = src.c2 - src.c1 + 1, n = src.r2 - src.r1;
  const names = lay.names, column = f => lay.column(f);
  const asDate = f => column(f).kind === 'date';

  // Where each axis field lives among Excel's cache fields: date groups beyond the finest get their own
  const extra = [];
  const index = new Map();
  for (let f = 0; f < nf; f++) {
    const gs = GROUP_ORDER.filter(g => lay.axes.some(a => a.x.f === f && a.x.g === g));
    gs.forEach((g, i) => { if (!i) index.set(`${f}|${g}`, f); else { index.set(`${f}|${g}`, nf + extra.length); extra.push({ f, g }); } });
    index.set(`${f}|`, f);
  }
  const baseGroup = f => GROUP_ORDER.find(g => index.get(`${f}|${g}`) === f && lay.axes.some(a => a.x.f === f && a.x.g === g)) || null;

  const range = f => { let min = Infinity, max = -Infinity; for (const v of column(f).values) if (typeof v === 'number') { if (v < min) min = v; if (v > max) max = v; } return { min, max }; };
  const groupItems = (f, g) => {
    const { min, max } = range(f), lo = `&lt;${iso(min).slice(0, 10)}`, hi = `&gt;${iso(max).slice(0, 10)}`;
    const y1 = fromSerial(min).y, y2 = fromSerial(max).y;
    const list = g === 'years' ? Array.from({ length: y2 - y1 + 1 }, (_, i) => String(y1 + i))
      : g === 'quarters' ? ['Qtr1', 'Qtr2', 'Qtr3', 'Qtr4'] : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const all = [lo, ...list, hi];
    return { first: g === 'years' ? y1 - 1 : 0, count: all.length, xml: `<rangePr groupBy="${g}" startDate="${iso(min)}" endDate="${iso(Math.floor(max) + 1)}"/><groupItems count="${all.length}">${all.map(s => `<s v="${s}"/>`).join('')}</groupItems>` };
  };

  // Shared items: the distinct values of every label field, in order of appearance
  const axisOf = i => lay.axes.find(a => index.get(fieldKey(a.x)) === i);
  const shared = new Map(); // column → Map(item key → index)
  const cacheFields = [];
  for (let f = 0; f < nf; f++) {
    const col = column(f), g = baseGroup(f), date = asDate(f);
    const attrs = sharedAttrs(col.values, date), nfmt = date ? 14 : 0;
    const listed = !!axisOf(f) || !!g;
    let inner = '';
    if (listed) {
      const map = new Map(), list = [];
      for (const v of col.values) { const k = itemKey(v); if (!map.has(k)) { map.set(k, map.size); list.push(valueXml(v, date)); } }
      shared.set(f, map);
      inner = `<sharedItems${attrs} count="${list.length}">${list.join('')}</sharedItems>`;
    } else inner = `<sharedItems${attrs}/>`;
    if (g) {
      const last = extra.reduce((m, e, i) => (e.f === f ? nf + i : m), -1);
      inner += `<fieldGroup${last >= 0 ? ` par="${last}"` : ''} base="${f}">${groupItems(f, g).xml}</fieldGroup>`;
    }
    cacheFields.push(`<cacheField name="${xs(names[f])}" numFmtId="${nfmt}">${inner}</cacheField>`);
  }
  const taken = new Set(names.map(x => x.toLowerCase()));
  for (const e of extra) {
    const base = e.g === 'years' ? 'Years' : 'Quarters';
    let nm = base, i = 2;
    while (taken.has(nm.toLowerCase())) nm = `${base}${i++}`;
    taken.add(nm.toLowerCase());
    cacheFields.push(`<cacheField name="${xs(nm)}" numFmtId="0" databaseField="0"><fieldGroup base="${e.f}">${groupItems(e.f, e.g).xml}</fieldGroup></cacheField>`);
  }
  const blankHead = (() => { const s = doc.sheetByName(src.sheet); for (let c = src.c1; c <= src.c2; c++) { const v = s.cells.get(key(src.r1, c))?.value; if (v === null || v === undefined || v === '') return true; } return false; })();
  const cache = `${HEAD}<pivotCacheDefinition xmlns="${NS}" xmlns:r="${REL}" r:id="rId1"${blankHead ? '' : ' refreshOnLoad="1"'} refreshedBy="editor-free.com" refreshedDate="45000" createdVersion="6" refreshedVersion="6" minRefreshableVersion="3" recordCount="${n}">`
    + `<cacheSource type="worksheet"><worksheetSource ref="${rangeAddr(src)}" sheet="${xs(doc.sheetByName(src.sheet).name)}"/></cacheSource>`
    + `<cacheFields count="${cacheFields.length}">${cacheFields.join('')}</cacheFields></pivotCacheDefinition>`;
  const recs = [];
  for (let i = 0; i < n; i++) {
    let r = '';
    for (let f = 0; f < nf; f++) { const v = column(f).values[i], m = shared.get(f); r += m ? `<x v="${m.get(itemKey(v))}"/>` : valueXml(v, asDate(f)); }
    recs.push(`<r>${r}</r>`);
  }
  const records = `${HEAD}<pivotCacheRecords xmlns="${NS}" xmlns:r="${REL}" count="${n}">${recs.join('')}</pivotCacheRecords>`;

  // Fields: the items in display order; positions are what rowItems and colItems point at
  const compact = lay.compact, subs = lay.opts.subtotals;
  const pos = new Map(); // axis field key → Map(item key → position)
  const form = compact ? '' : ' compact="0" outline="0"';
  const fields = [];
  for (let i = 0; i < nf + extra.length; i++) {
    const a = axisOf(i), isData = i < nf && lay.values.some(v => v.f === i);
    const numFmt = i < nf && asDate(i) ? ' numFmtId="14"' : '';
    if (!a) { fields.push(`<pivotField${isData ? ' dataField="1"' : ''}${numFmt}${form} showAll="0"/>`); continue; }
    const x = a.x, k = fieldKey(x), zone = lay.rows.includes(x) ? 'axisRow' : lay.cols.includes(x) ? 'axisCol' : 'axisPage';
    const list = lay.rows.includes(x) ? lay.rows : lay.cols.includes(x) ? lay.cols : null;
    const inner = list && list.indexOf(x) === list.length - 1;
    const map = new Map();
    let items;
    const sel = p.sel[k];
    const all = fieldItems(doc, p, x, column(x.f));
    const only = zone === 'axisPage' && sel && all.filter(it => isShown(sel, it.key)).length === 1;
    if (x.g) {
      const g = groupItems(x.f, x.g), order = [...Array(g.count).keys()];
      if (x.sort?.desc && x.sort.by === 'label') order.reverse();
      items = order.map((o, at) => { const ik = `g${o + g.first}`; map.set(ik, at); return `<item${sel && !only && !isShown(sel, ik) && o > 0 && o < g.count - 1 ? ' h="1"' : ''} x="${o}"/>`; });
    } else items = all.map((it, at) => { map.set(it.key, at); return `<item${sel && !only && !isShown(sel, it.key) ? ' h="1"' : ''} x="${shared.get(x.f).get(it.key)}"/>`; });
    const noSub = zone !== 'axisPage' && !inner && !subs;
    if (!noSub) items.push('<item t="default"/>');
    pos.set(k, map);
    const by = x.sort && x.sort.by !== 'label' ? lay.values.findIndex(v => v.id === x.sort.by) : -1;
    const sort = zone === 'axisPage' ? '' : ` sortType="${x.sort?.desc ? 'descending' : 'ascending'}"`;
    const scope = by >= 0 && zone !== 'axisPage' ? `<autoSortScope><pivotArea dataOnly="0" outline="0" fieldPosition="0"><references count="1"><reference field="${DATA_FIELD}" count="1" selected="0"><x v="${by}"/></reference></references></pivotArea></autoSortScope>` : '';
    fields.push(`<pivotField axis="${zone}"${isData ? ' dataField="1"' : ''}${numFmt}${form}${zone === 'axisPage' && sel && !only ? ' multipleItemSelectionAllowed="1"' : ''} showAll="0"${sort}${noSub ? ' defaultSubtotal="0"' : ''}><items count="${items.length}">${items.join('')}</items>${scope}</pivotField>`);
  }

  // Lines and columns as Excel lists them: each entry names only what differs from the one before
  const x = v => (v ? `<x v="${v}"/>` : '<x/>');
  const pathOf = (nd, ax) => { const out = []; for (; nd?.item; nd = nd.parent) out.unshift(pos.get(fieldKey(ax[nd.depth - 1].x)).get(nd.item.key)); return out; };
  const entry = (kind, path, prev, vi) => {
    const di = vi > 0 ? ` i="${vi}"` : '';
    if (kind === 'grand') return `<i t="grand"${di}><x/></i>`;
    if (kind === 'only') return vi >= 0 && lay.values.length > 1 ? `<i${di}>${x(vi)}</i>` : '<i/>';
    if (kind === 'sub') return `<i t="default"${path.length > 1 ? ` r="${path.length - 1}"` : ''}${di}>${x(path.at(-1))}</i>`;
    let same = 0;
    while (prev && same < path.length - 1 && prev[same] === path[same]) same++;
    return `<i${same ? ` r="${same}"` : ''}${di}>${path.slice(same).map(x).join('')}</i>`;
  };
  let prev = null;
  const rowItems = lay.lines.map(ln => { const path = pathOf(ln.node, lay.rowAx), e = entry(ln.t, path, prev, -1); prev = ln.t === 'item' || ln.t === 'head' ? path : ln.t === 'sub' ? null : prev; return e; });
  prev = null;
  const multi = lay.values.length > 1;
  const colItems = (lay.leaves.length ? lay.leaves : [{ t: 'only', vi: -1 }]).map(lf => {
    const path = pathOf(lf.node, lay.colAx);
    if (lf.t !== 'item' || !multi) { const e = entry(lf.t, path, prev, lf.vi); prev = lf.t === 'item' ? path : null; return e; }
    const full = [...path, lf.vi];
    const e = prev && prev.length === full.length ? entry('item', full, prev, lf.vi) : `<i>${full.map(x).join('')}</i>`;
    prev = full;
    return e;
  });

  const at = p.at, t0 = at.r + lay.top;
  const ref = rangeAddr(t0, at.c, at.r + lay.h - 1, at.c + Math.max(1, lay.L + lay.leaves.length) - 1);
  const C = lay.cols.length, F = lay.filters.length;
  const headerRow = !C && multi ? 0 : 1;
  const usedNames = new Set([...taken]);
  const dataFields = lay.values.map((v, k) => {
    let nm = lay.vnames[k];
    while (usedNames.has(nm.toLowerCase())) nm += ' ';
    usedNames.add(nm.toLowerCase());
    const nfm = lay.fmts[k] ? fmtId(lay.fmts[k]) : 0;
    return `<dataField name="${xs(nm)}" fld="${v.f}"${v.agg !== 'sum' ? ` subtotal="${v.agg}"` : ''}${v.show && v.show !== 'normal' ? ` showDataAs="${v.show}"` : ''} baseField="0" baseItem="0"${nfm ? ` numFmtId="${nfm}"` : ''}/>`;
  });
  const fieldList = (tag, list, withData) => { const xsx = list.map(q => `<field x="${index.get(fieldKey(q))}"/>`); if (withData) xsx.push('<field x="-2"/>'); return xsx.length ? `<${tag} count="${xsx.length}">${xsx.join('')}</${tag}>` : ''; };
  const pages = lay.filters.map(q => {
    const sel = p.sel[fieldKey(q)], on = sel ? fieldItems(doc, p, q, column(q.f)).filter(it => isShown(sel, it.key)) : [];
    return `<pageField fld="${index.get(fieldKey(q))}"${on.length === 1 ? ` item="${pos.get(fieldKey(q)).get(on[0].key)}"` : ''} hier="-1"/>`;
  });
  const o = lay.opts;
  const headName = list => (compact && list.length ? list.map(q => names[q.f]).filter((s, i, a) => a.indexOf(s) === i).join(' / ') : '');
  const table = `${HEAD}<pivotTableDefinition xmlns="${NS}" name="${xs(p.name)}" cacheId="${id}" applyNumberFormats="0" applyBorderFormats="0" applyFontFormats="0" applyPatternFormats="0" applyAlignmentFormats="0" applyWidthHeightFormats="1" dataCaption="Values" updatedVersion="6" minRefreshableVersion="3" useAutoFormatting="1"${o.grandCol ? '' : ' rowGrandTotals="0"'}${o.grandRow ? '' : ' colGrandTotals="0"'} itemPrintTitles="1" createdVersion="6" indent="0"${compact ? ' outline="1" outlineData="1"' : ' compact="0" compactData="0"'} multipleFieldFilters="0"${headName(lay.rows) ? ` rowHeaderCaption="${xs(headName(lay.rows))}"` : ''}${headName(lay.cols) ? ` colHeaderCaption="${xs(headName(lay.cols))}"` : ''}>`
    + `<location ref="${ref}" firstHeaderRow="${headerRow}" firstDataRow="${lay.H}" firstDataCol="${lay.L}"${F ? ` rowPageCount="${F}" colPageCount="1"` : ''}/>`
    + `<pivotFields count="${fields.length}">${fields.join('')}</pivotFields>`
    + fieldList('rowFields', lay.rows, false)
    + (rowItems.length ? `<rowItems count="${rowItems.length}">${rowItems.join('')}</rowItems>` : '')
    + fieldList('colFields', lay.cols, multi)
    + `<colItems count="${colItems.length}">${colItems.join('')}</colItems>`
    + (F ? `<pageFields count="${F}">${pages.join('')}</pageFields>` : '')
    + (dataFields.length ? `<dataFields count="${dataFields.length}">${dataFields.join('')}</dataFields>` : '')
    + '<pivotTableStyleInfo name="PivotStyleLight21" showRowHeaders="1" showColHeaders="1" showRowStripes="0" showColStripes="0" showLastColumn="1"/></pivotTableDefinition>';
  return { cache, records, table };
}

const relsXml = list => `${HEAD}<Relationships xmlns="${PKG}">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${type.includes(':') ? type : `${REL}/${type}`}" Target="${target}"/>`).join('')}</Relationships>`;

/** Adds the workbook's pivots to an unzipped .xlsx ({path: bytes}). fmtId turns a number format into its id. */
export function writePivots(doc, files, fmtId, { strFromU8, strToU8 }) {
  const all = doc.sheets.flatMap((sheet, si) => sheet.pivots.map(p => ({ sheet, si, p })));
  if (!all.length) return;
  const addRel = (path, type, target) => {
    const xml = files[path] ? strFromU8(files[path]) : relsXml([]);
    let n = 1;
    while (xml.includes(`"rId${n}"`)) n++;
    const id = `rId${n}`;
    files[path] = strToU8(xml.replace(/<\/Relationships>|(<Relationships[^>]*)\/>/, (m, open) => `${open ? `${open}>` : ''}<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/></Relationships>`));
    return id;
  };
  let types = '', caches = '', n = 0;
  const own = [];
  for (const { si, p } of all) {
    const lay = compute(doc, p);
    if (!fits(lay, p)) { own.push({ sheet: si, p: { ...p, over: {}, error: null } }); continue; }
    n++;
    const x = pivotXml(doc, p, lay, n, fmtId);
    files[`xl/pivotCache/pivotCacheDefinition${n}.xml`] = strToU8(x.cache);
    files[`xl/pivotCache/pivotCacheRecords${n}.xml`] = strToU8(x.records);
    files[`xl/pivotCache/_rels/pivotCacheDefinition${n}.xml.rels`] = strToU8(relsXml([['rId1', 'pivotCacheRecords', `pivotCacheRecords${n}.xml`]]));
    files[`xl/pivotTables/pivotTable${n}.xml`] = strToU8(x.table);
    files[`xl/pivotTables/_rels/pivotTable${n}.xml.rels`] = strToU8(relsXml([['rId1', 'pivotCacheDefinition', `../pivotCache/pivotCacheDefinition${n}.xml`]]));
    addRel(`xl/worksheets/_rels/sheet${si + 1}.xml.rels`, 'pivotTable', `../pivotTables/pivotTable${n}.xml`);
    caches += `<pivotCache cacheId="${n}" r:id="${addRel('xl/_rels/workbook.xml.rels', 'pivotCacheDefinition', `pivotCache/pivotCacheDefinition${n}.xml`)}"/>`;
    const ct = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
    types += `<Override PartName="/xl/pivotCache/pivotCacheDefinition${n}.xml" ContentType="${ct}.pivotCacheDefinition+xml"/><Override PartName="/xl/pivotCache/pivotCacheRecords${n}.xml" ContentType="${ct}.pivotCacheRecords+xml"/><Override PartName="/xl/pivotTables/pivotTable${n}.xml" ContentType="${ct}.pivotTable+xml"/>`;
  }
  if (caches) {
    let w = strFromU8(files['xl/workbook.xml']);
    if (!/xmlns:r=/.test(w)) w = w.replace('<workbook ', `<workbook xmlns:r="${REL}" `);
    files['xl/workbook.xml'] = strToU8(w.replace('</workbook>', `<pivotCaches>${caches}</pivotCaches></workbook>`));
    files['[Content_Types].xml'] = strToU8(strFromU8(files['[Content_Types].xml']).replace('</Types>', `${types}</Types>`));
  }
  if (own.length) {
    files['customXml/item1.xml'] = strToU8(`${HEAD}<pivots xmlns="${OWN}">${xs(JSON.stringify(own))}</pivots>`);
    addRel('xl/_rels/workbook.xml.rels', 'customXml', '../customXml/item1.xml');
  }
}

// ─── Reading ──────────────────────────────────────────────────────────────────

export const PIVOT_PARTS = /^(xl\/(pivotTables|pivotCache|worksheets|tables)\/(_rels\/)?[^/]+|customXml\/item\d+\.xml)$/;

const kids = (node, tag) => (node ? [...node.getElementsByTagNameNS(NS, tag)] : []);
const attr = (node, name, def = null) => node?.getAttribute(name) ?? def;
const on = (node, name, def) => { const v = attr(node, name); return v === null ? def : v === '1' || v === 'true'; };

function relTargets(parse, part) {
  const i = part.lastIndexOf('/');
  const dir = part.slice(0, i), x = parse(`${dir}/_rels/${part.slice(i + 1)}.rels`);
  return [...(x?.getElementsByTagName('Relationship') || [])].map(r => {
    const target = r.getAttribute('Target') || '';
    const path = target.startsWith('/') ? target.slice(1) : new URL(target, `x://h/${dir}/`).pathname.slice(1);
    return { type: (r.getAttribute('Type') || '').split('/').pop(), path };
  });
}

class Unsupported extends Error {}
const need = (c, why) => { if (!c) throw new Unsupported(why); };

/**
 * Reads the pivots of an .xlsx. sheets: the sheets already read, parts: their
 * paths in the zip. Returns how many could not be kept live.
 */
export function readPivots(sheets, parts, parse, numFmt, names = {}) {
  let skipped = 0;
  const wb = { sheets, sheetByName: n => sheets.find(s => s.name.toLowerCase() === String(n).toLowerCase()) };
  const tables = new Map();
  parts.forEach((part, si) => {
    for (const r of relTargets(parse, part)) if (r.type === 'table') { const tb = parse(r.path)?.documentElement, rg = tb && parseRange(attr(tb, 'ref', '')); if (rg) tables.set((attr(tb, 'displayName') || attr(tb, 'name') || '').toLowerCase(), { sheet: sheets[si].name, ...rg, r2: rg.r2 - +attr(tb, 'totalsRowCount', 0) }); }
  });
  parts.forEach((part, si) => {
    for (const r of relTargets(parse, part)) {
      if (r.type !== 'pivotTable') continue;
      try { sheets[si].pivots.push(readPivot(wb, parse, r.path, numFmt, tables, names)); }
      catch (err) { if (!(err instanceof Unsupported)) console.warn('pivot', err); skipped++; }
    }
  });
  for (let i = 1; i < 20; i++) {
    const x = parse(`customXml/item${i}.xml`)?.documentElement;
    if (x?.namespaceURI !== OWN) continue;
    try { for (const { sheet, p } of JSON.parse(unxs(x.textContent))) sheets[sheet]?.pivots.push(newPivot(p)); } catch (err) { console.warn('pivot', err); }
  }
  return skipped;
}

function readPivot(wb, parse, path, numFmt, tables, defined) {
  const pt = parse(path)?.documentElement;
  const cachePath = relTargets(parse, path).find(r => r.type === 'pivotCacheDefinition')?.path;
  const cache = cachePath && parse(cachePath)?.documentElement;
  need(pt && cache, 'parts');
  // Source
  const ws = kids(cache, 'worksheetSource')[0];
  need(ws && !ws.getAttributeNS(REL, 'id'), 'source');
  let src;
  if (attr(ws, 'ref')) { const rg = parseRange(attr(ws, 'ref').replace(/\$/g, '')); src = rg && { sheet: unxs(attr(ws, 'sheet', '')), ...rg }; }
  else { const nm = attr(ws, 'name', ''), d = defined[nm.toUpperCase()]; src = tables.get(nm.toLowerCase()) || (d && { sheet: d.sheet, r1: d.r1, c1: d.c1, r2: d.r2, c2: d.c2 }); }
  const from = src && wb.sheetByName(src.sheet);
  need(from, 'source');
  src = { sheet: from.name, r1: src.r1, c1: src.c1, r2: src.r2, c2: src.c2 };
  let last = src.r1;
  for (const [k, cell] of from.cells) if (cell.raw != null || cell.formula != null) { const i = k.indexOf(':'), r = +k.slice(0, i), c = +k.slice(i + 1); if (r > last && r <= src.r2 && c >= src.c1 && c <= src.c2) last = r; }
  src.r2 = last;
  // Cache fields → source column and date group
  const cfs = kids(kids(cache, 'cacheFields')[0], 'cacheField');
  const heads = fieldNames(wb, src), nf = src.c2 - src.c1 + 1;
  const info = cfs.map((cf, i) => {
    const own = on(cf, 'databaseField', true), fg = kids(cf, 'fieldGroup')[0], rp = kids(fg, 'rangePr')[0];
    const g = rp ? attr(rp, 'groupBy', 'range') : null;
    const f = own ? i : fg ? +attr(fg, 'base', -1) : -1;
    const good = f >= 0 && f < nf && !attr(cf, 'formula') && (g ? GROUP_ORDER.includes(g) : !fg);
    return { f, g, good, name: unxs(attr(cf, 'name', '')), own, fg, cf };
  });
  need(info.filter(x => x.own).length === nf, 'columns');
  info.forEach(x => { if (x.own && from.cells.has(key(src.r1, src.c1 + x.f)) && x.name.trim().toLowerCase() !== heads[x.f].toLowerCase()) x.renamed = true; });
  const itemKeys = i => {
    const x = info[i];
    if (x.g) {
      const list = kids(kids(x.fg, 'groupItems')[0], 's').map(s => attr(s, 'v', ''));
      return list.map((s, k) => (x.g === 'years' ? `g${parseInt(s, 10)}` : `g${k}`));
    }
    return [...(kids(x.cf, 'sharedItems')[0]?.children || [])].map(e => {
      const v = attr(e, 'v');
      switch (e.localName) {
        case 'n': return itemKey(+v);
        case 'd': return itemKey(Math.round(((Date.parse(`${v}Z`) - Date.UTC(1899, 11, 30)) / 86400000) * 86400) / 86400);
        case 'b': return `b${v === '1' || v === 'true' ? 1 : 0}`;
        case 'e': return `e${v}`;
        case 'm': return 'z';
        default: return itemKey(unxs(v));
      }
    });
  };
  need(!kids(pt, 'filter').length && !kids(pt, 'calculatedItem').length, 'filters');
  need(!/pivotShowAs=/.test(new XMLSerializer().serializeToString(pt)), 'show as');
  const pfs = kids(kids(pt, 'pivotFields')[0], 'pivotField');
  const p = newPivot({ name: unxs(attr(pt, 'name', 'PivotTable1')), src, auto: openBelow(from, src) });
  // Values
  p.values = kids(kids(pt, 'dataFields')[0], 'dataField').map((df, i) => {
    const fi = +attr(df, 'fld'), x = info[fi];
    need(x && x.own && !attr(x.cf, 'formula'), 'calculated field');
    const agg = attr(df, 'subtotal', 'sum'), show = attr(df, 'showDataAs', 'normal');
    need(KNOWN_AGGS.has(agg) && SHOW_AS.some(s => s[0] === show), 'show as');
    const nm = +attr(df, 'numFmtId', 0), v = { id: `v${i}`, f: x.f, agg, show };
    const name = (unxs(attr(df, 'name', '')) || '').trim();
    if (name && name !== valueName(v, heads)) v.name = name;
    if (nm) v.fmt = numFmt(nm) || undefined;
    return v;
  });
  // Labels
  const axis = tag => kids(kids(pt, tag)[0], 'field').map(q => +attr(q, 'x'));
  const rowX = axis('rowFields'), colX = axis('colFields');
  need(!rowX.includes(-2) && (colX.indexOf(-2) < 0 || colX.indexOf(-2) === colX.length - 1), 'values on rows');
  const label = i => {
    const x = info[i], pf = pfs[i];
    need(x?.good && !x.renamed && pf, 'field');
    const out = { f: x.f, g: x.g };
    const st = attr(pf, 'sortType', 'manual');
    if (st !== 'manual') {
      out.sort = { by: 'label', desc: st === 'descending' };
      const rf = kids(kids(pf, 'autoSortScope')[0], 'reference');
      if (rf.length) {
        const data = rf.find(q => +attr(q, 'field') === DATA_FIELD);
        need(data && rf.length === 1, 'sort');
        const v = p.values[+attr(kids(data, 'x')[0], 'v', 0)];
        if (v) out.sort.by = v.id;
      } else if (st === 'ascending') delete out.sort;
    }
    const items = kids(kids(pf, 'items')[0], 'item').filter(q => attr(q, 'x') !== null);
    const keys = itemKeys(i);
    const hide = items.filter(q => on(q, 'h', false)).map(q => keys[+attr(q, 'x')]).filter(Boolean);
    if (hide.length) p.sel[fieldKey(out)] = { hide };
    return { out, items, keys };
  };
  p.rows = rowX.map(i => label(i).out);
  p.cols = colX.filter(i => i !== -2).map(i => label(i).out);
  p.filters = kids(kids(pt, 'pageFields')[0], 'pageField').map(pg => {
    const { out, items, keys } = label(+attr(pg, 'fld')), it = attr(pg, 'item');
    if (it !== null && items[+it]) p.sel[fieldKey(out)] = { only: [keys[+attr(items[+it], 'x')]] };
    return out;
  });
  // Options and place
  const outer = [...rowX.slice(0, -1), ...colX.filter(i => i !== -2).slice(0, -1)].map(i => pfs[i]);
  p.opts = {
    layout: rowX.some(i => !on(pfs[i], 'compact', true)) ? 'tabular' : 'compact',
    subtotals: !outer.length || outer.some(pf => on(pf, 'defaultSubtotal', true)),
    grandRow: on(pt, 'colGrandTotals', true), grandCol: on(pt, 'rowGrandTotals', true),
  };
  const loc = kids(pt, 'location')[0], rg = parseRange(attr(loc, 'ref', ''));
  need(rg && +attr(loc, 'colPageCount', 1) <= 1, 'location');
  const top = p.filters.length ? p.filters.length + 1 : 0;
  need(rg.r1 >= top, 'location');
  p.out = { r1: rg.r1 - top, c1: rg.c1, r2: rg.r2, c2: p.filters.length ? Math.max(rg.c2, rg.c1 + 1) : rg.c2 };
  p.at = { r: p.out.r1, c: p.out.c1 };
  return p;
}

