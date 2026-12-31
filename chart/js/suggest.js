// suggest.js
// Looks at the columns of a table and proposes finished charts, best first, each with the reason for it.
//   suggest(p, lang, T) -> [{ spec, score, why }]
// The scores are plain numbers from 0 to 100: above 90 the data asks for this chart, below 50 it is only possible.

import { norm } from './data.js';
import { dateLabel, colName, regression, floorDate } from './frame.js';
import { matchPlaces, MAPS } from './geo.js';

const START = /\b(start|begin|beginn|von|from|anfang|debut|inicio|desde|zacatek|od|poczatek|rozpoczecie)\b/, END = /\b(end|ende|finish|bis|to|until|due|fin|hasta|konec|do|koniec|deadline|fallig)\b/;
const FROM = /\b(from|source|origin|von|quelle|herkunft|de|origine|origen|desde|odkud|zdroj|skad|zrodlo)\b/, TO = /\b(to|target|destination|nach|ziel|an|vers|cible|destino|hacia|kam|cil|dokad|cel)\b/;
const STAGE = /\b(stages?|steps?|phasen?|phases?|funnel|stufen?|schritte?|etapes?|etapas?|pasos?|fases?|kroky?|kroki|faze|etapy?|etap|trichter)\b/;
const pairsOf = l => l.flatMap((a, i) => l.slice(i + 1).map(b => [a, b]));

/** Finds the place columns once; the drawing code uses the result too. */
export function findPlaces(p) { for (const c of p.cols) c.place = c.type === 'text' && c.role !== 'text' && !c.ordinal ? matchPlaces(p.keep.map(k => c.values[k])) : null; }

export function suggest(p, lang, T) {
  const out = [], name = c => colName(c, T).replace(/\s*[([][^)\]]{1,12}[)\]]\s*$/, ''), live = p.cols.filter(c => c.count > 0);
  const D = live.filter(c => c.type === 'date' && c.distinct > 1), A = live.filter(c => c.type === 'number' && (c.role === 'amount' || c.role === 'share')), lat = live.find(c => c.role === 'lat'), lon = live.find(c => c.role === 'lon');
  const C = live.filter(c => c.type === 'text' && c.role !== 'text' && c.distinct > 1), scales = live.filter(c => c.scale), n = p.n;
  const add = (score, spec, why, w = {}) => { spec.why = undefined; out.push({ score, spec: clean(spec), why: T(why, w) }); };
  const by = (y, x) => (y ? T('{y} by {x}', { y, x }) : T('Number of entries by {x}', { x }));
  const and = l => (l.length <= 3 ? l.map(name).join(', ') : '');
  const rowsPer = c => n / c.distinct, short = c => { let s = 0; for (const k of p.keep.slice(0, 200)) s = Math.max(s, String(c.values[k] ?? '').length); return s; };
  const positive = c => c.min >= 0;
  // Columns that can share an axis: same unit and similar size.
  const alike = (() => { const g = []; for (const a of A) { const m = Math.max(Math.abs(a.max), Math.abs(a.min)); const h = g.find(q => q[0].unit === a.unit && q[0].currency === a.currency && q[0].role === a.role && Math.max(m, q.m) < Math.min(m, q.m) * 25); if (h) { h.push(a); h.m = Math.max(h.m, m); } else { const q = [a]; q.m = m; g.push(q); } } return g; })();
  const wide = alike.filter(g => g.length > 1).sort((a, b) => b.length - a.length)[0] || null, first = A[0], single = l => l.slice(0, 3);
  const idx = l => l.map(c => c.i);

  // ── Start and end dates ──
  const span = pairsOf(D).find(([a, b]) => { let ok = 0, all = 0; for (const k of p.keep) if (a.values[k] !== null && b.values[k] !== null) { all++; ok += b.values[k] >= a.values[k]; } return all && ok >= all * 0.95 && (START.test(norm(a.name)) || END.test(norm(b.name)) || n <= 60 && a.i + 1 === b.i); });
  if (span) {
    const label = C.find(c => c.distinct > n * 0.6) || C[0], s = C.find(c => c !== label && c.distinct <= 8);
    add(n <= 60 ? 97 : 60, { type: 'gantt', x: label?.i, start: span[0].i, end: span[1].i, s: s?.i, title: T('Timeline') }, 'Every row has a start and an end, so bars along a timeline show what happens when.');
  }

  // ── From and to ──
  for (const [a, b] of pairsOf(C)) {
    const va = new Set(a.values.filter(Boolean)), shared = [...new Set(b.values.filter(Boolean))].filter(v => va.has(v)).length, named = FROM.test(norm(a.name)) && TO.test(norm(b.name));
    const y = A.find(c => c.additive && positive(c));
    if (named || (shared >= 1 && y && a.distinct > 1 && !a.ordinal && n <= 200)) add(named || shared > 1 ? 96 : 72, { type: 'sankey', x: a.i, s: b.i, y: y ? [y.i] : [], title: y ? name(y) : T('Connections') }, 'The rows lead from one place to the next, so bands show how much flows where.');
    else if (y && a.distinct <= 8 && b.distinct <= 8 && n >= 4) add(46, { type: 'sankey', x: a.i, s: b.i, y: [y.i], title: T('{y} by {x}', { y: name(y), x: `${name(a)}, ${name(b)}` }) }, 'Two groups with an amount: bands show how they connect.');
  }

  // ── Places ──
  if (lat && lon) { const y = A.find(c => c.additive && positive(c)), l = C.find(c => c.distinct > n * 0.5) || C[0]; add(95, { type: 'points', lat: lat.i, lon: lon.i, x: l?.i, y: y ? [y.i] : [], s: C.find(c => c !== l && c.distinct <= 8)?.i, title: y ? T('Where: {y}', { y: name(y) }) : T('Locations') }, 'Latitude and longitude put every row on the map.'); }
  for (const c of C) if (c.place) {
    const y = A[0], cities = c.place.map === 'points';
    if (cities) add(A.length ? 91 : 70, { type: 'points', x: c.i, y: y && positive(y) ? [y.i] : [], title: by(y && name(y), name(c)) }, '"{x}" holds cities, so circles on a map show where the large values are.', { x: name(c) });
    else for (const [i, a] of (A.length ? single(A) : [null]).entries()) add((c.place.hits >= 5 ? 95 : 74) - i * 14, { type: 'map', x: c.i, y: a ? [a.i] : [], title: by(a && name(a), name(c)) }, '"{x}" holds places on this map: {map}. Colour shows the pattern at a glance.', { x: name(c), map: T(MAPS[c.place.map]) });
  }

  // ── Time ──
  const d = D.find(c => !span || !span.includes(c)) || null;
  if (d && A.length) {
    const from = dateLabel(d.min, d.grain, lang), to = dateLabel(d.max, d.grain, lang), w = { a: from, b: to };
    const periods = new Set(d.values.filter(v => v !== null).map(v => floorDate(v, d.grain))).size, few = periods < 4;
    const s = C.find(c => c.distinct <= 8 && rowsPer(c) >= 2 && !c.ordinal) || C.find(c => c.distinct <= 8 && rowsPer(c) >= 2), many = C.find(c => c.distinct > 8 && c.distinct <= 40 && rowsPer(c) >= 3);
    const over = y => T('{y} over time', { y });
    if (wide && !s) {
      const g = wide.slice(0, 8);
      add(few ? 70 : 95, { type: 'line', x: d.i, y: idx(g), title: over(and(g) || T('Development')) }, 'Time runs from {a} to {b}, so lines show the trend and let you compare the columns.', w);
      if (g.every(c => c.additive && positive(c))) { add(periods <= 24 ? 78 : 60, { type: 'column', stack: 'stack', x: d.i, y: idx(g), title: over(and(g) || T('Development')) }, 'The columns add up, so stacked bars show the total and what it is made of.'); add(few ? 30 : 72, { type: 'area', x: d.i, y: idx(g), title: over(T('Make-up')), stack: 'full' }, 'Shares of the whole show how the mix shifts over time.'); }
      if (periods <= 8 && g.length <= 4) add(few ? 90 : 62, { type: 'column', x: d.i, y: idx(g), title: over(and(g) || T('Development')) }, 'Only a few points in time, so bars side by side compare them directly.');
    }
    for (const [i, y] of single(A).entries()) {
      const down = i * 9 + (wide && !s && wide.includes(y) ? 34 : 0);
      if (s) {
        add((few ? 72 : 96) - down, { type: 'line', x: d.i, y: [y.i], s: s.i, title: over(name(y)) }, 'Time runs from {a} to {b}: one line for each entry in "{s}" compares their trends.', { ...w, s: name(s) });
        if (y.additive && positive(y)) add((periods <= 24 ? 80 : 66) - down, { type: periods <= 40 ? 'column' : 'area', stack: 'stack', x: d.i, y: [y.i], s: s.i, title: over(name(y)) }, 'The parts in "{s}" add up, so a stack shows the total and what it is made of.', { s: name(s) });
      } else {
        add((few ? 60 : 94) - down, { type: 'line', x: d.i, y: [y.i], title: over(name(y)) }, 'Time runs from {a} to {b}, so a line shows the trend.', w);
        if (periods <= 40) add((few ? 91 : periods <= 14 ? 80 : 58) - down, { type: 'column', x: d.i, y: [y.i], title: over(name(y)) }, 'With few points in time, bars make single periods easy to compare.');
      }
      if (d.grain === 'day' && periods >= 45 && d.max - d.min > 60 * 864e5) add(77 - down, { type: 'calendar', x: d.i, y: [y.i], title: T('{y}, day by day', { y: name(y) }) }, 'There is a value for most days, so a calendar shows weekdays, seasons and gaps.');
      if (many) add(76 - down, { type: 'heatmap', x: d.i, y: [y.i], s: many.i, title: over(name(y)) }, '"{s}" has too many entries for lines, so colour shows them all in one grid.', { s: name(many) });
    }
  } else if (d && !span) add(82, { type: d.distinct > 40 ? 'line' : 'column', x: d.i, y: [], title: T('Number of entries over time') }, 'There are dates but no amounts, so this counts the rows for each period.');

  // ── Wide tables: one text column and a column per year, month or answer ──
  const key = C.find(c => c.distinct === c.count) || (C.length === 1 && C[0].distinct > n * 0.8 ? C[0] : null);
  if (!d && wide && key) {
    const heads = wide.map(c => c.name.trim()), years = heads.every(h => /^(18|19|20|21)\d{2}$/.test(h)), ordered = years || heads.every(h => /^(\d{1,2}(:\d{2})?( ?(h|uhr))?|q[1-4]|(kw|w) ?\d+)$/i.test(h)) || heads.filter(h => /^(jan|feb|m[aä]r|apr|ma[iy]|jun|jul|aug|sep|o[ck]t|nov|de[cz]|mo|di|tu|we|mi|th|do|fr|sa|su|so)/i.test(h)).length >= heads.length * 0.8 && heads.length > 4;
    const g = wide.slice(0, 60), sums = g.every(c => c.additive && positive(c)), x = name(key), what = !years && g.length <= 3 ? and(g) : T('Values'), cells = g.length * key.distinct;
    if (years && g.length > 2) add(95, { type: 'line', x: key.i, y: idx(g), swap: true, title: T('{x} from {a} to {b}', { x, a: heads[0], b: heads.at(-1) }), limit: key.distinct > 8 ? 8 : 0, legend: 'auto' }, 'The columns are years, so lines show how each row develops.');
    if (g.length === 2) add(years ? 90 : 74, { type: 'slope', x: key.i, y: idx(g), swap: true, title: T('{a} and {b} compared', { a: heads[0], b: heads[1] }) }, 'Two values for each row: the slope shows who gained and who lost.');
    else if (years) add(76, { type: 'slope', x: key.i, y: [g[0].i, g.at(-1).i], swap: true, title: T('{a} and {b} compared', { a: heads[0], b: heads.at(-1) }) }, 'First and last year side by side show who gained and who lost.');
    if (!years && g.length <= 5) add(key.distinct <= 12 ? 89 : 60, { type: key.distinct > 6 && short(key) > 12 ? 'bar' : 'column', x: key.i, y: idx(g), title: by(what, x) }, 'Several values for each entry stand side by side, so you can compare them.');
    if (sums && !years) { add(g.length <= 8 ? 80 : 40, { type: key.distinct > 7 || short(key) > 12 ? 'bar' : 'column', stack: 'stack', x: key.i, y: idx(g.slice(0, 8)), title: by(what, x) }, 'The columns add up, so stacked bars show the total and what it is made of.'); add(g.length <= 8 ? 70 : 35, { type: 'bar', stack: 'full', x: key.i, y: idx(g.slice(0, 8)), title: T('Make-up by {x}', { x }) }, 'Bars of equal length compare the mix, whatever the size.'); }
    if (cells >= 18 && g.length > 2) add(ordered && !years ? 94 : cells >= 40 ? 82 : 62, { type: 'heatmap', x: key.i, y: idx(g), swap: true, title: by(what, x) }, 'A grid of numbers is hard to read; colour shows the high and low spots at once.');
    if (n >= 8 && !sums && g.length <= 12) add(50, { type: 'box', x: null, y: idx(g), title: T('Spread of the values') }, 'Boxes show the typical value and the spread of each column.');
  }

  // ── Categories ──
  const cats = C.filter(c => !(span && c.distinct > n * 0.6));
  if (A.length) for (const [ci, c] of cats.slice(0, 4).entries()) for (const [i, y] of single(A.filter(a => !(wide && !d && wide.length > 2 && wide.includes(a)) || !key)).entries()) {
    if (c.distinct > 200) continue;
    const down = ci * 6 + i * 9 + (d ? 10 : 0), x = name(c), title = by(name(y), x), uniq = c.distinct === c.count, grouped = !uniq, mean = grouped && !y.additive;
    const vals = uniq ? p.keep.map(k => y.values[k]).filter(v => v !== null) : [], signs = vals.some(v => v < 0) && vals.some(v => v > 0);
    const falling = vals.length >= 3 && vals.length <= 10 && vals[0] > 0 && vals.every((v, k) => !k || v <= vals[k - 1]) && vals.at(-1) > 0 && vals.at(-1) < vals[0] * 0.6;
    const base = { x: c.i, y: [y.i], title };
    if (signs && !c.ordinal && vals.length <= 20 && y.additive) add(93 - down, { ...base, type: 'waterfall', title: T('{y} step by step', { y: name(y) }) }, 'Gains and losses follow each other, so steps show how the total comes about.');
    if (falling && STAGE.test(norm(c.name))) add(94 - down, { ...base, type: 'funnel' }, 'Each step is smaller than the one before, so a funnel shows where people drop out.'); else if (falling && !c.ordinal && !c.place && y.int) add(48 - down, { ...base, type: 'funnel' }, 'Each step is smaller than the one before, so a funnel shows where people drop out.');
    const why = mean ? 'The average for each entry in "{x}", in order of size.' : c.ordinal ? '"{x}" has a natural order, which the bars keep.' : c.distinct > 15 ? 'The largest entries first; the rest is added up as "Other".' : 'One value for each entry in "{x}", in order of size.';
    const tall = c.distinct > 8 || (short(c) > 14 && c.distinct > 4);
    add((c.place ? 82 : 90) - down, { ...base, type: tall && !c.ordinal ? 'bar' : 'column', limit: c.distinct > 15 && !c.ordinal ? 12 : 0 }, why, { x });
    if (positive(y) && !c.ordinal && !signs) {
      if (y.whole && uniq && c.distinct <= 8) add(92 - down, { ...base, type: 'pie', hole: 0.6 }, 'The shares add up to 100 %, so a ring shows the parts of the whole.');
      else if (y.additive && c.distinct >= 2 && c.distinct <= 7) add(68 - down, { ...base, type: 'pie', hole: 0.6 }, 'A few parts of one whole fit into a ring.');
      if (y.additive && c.distinct >= 8) add(66 - down, { ...base, type: 'treemap' }, 'Many parts of one whole: the area shows the share of each.');
    }
    if (grouped && n / c.distinct >= 5 && c.distinct <= 24 && y.distinct > 6) add((y.additive ? 74 : 91) - down, { ...base, type: 'box', title: T('{y}: spread by {x}', { y: name(y), x }) }, 'Several values for each entry: boxes show the typical value, the spread and outliers.');
  }
  // Two categories at once
  if (!d) for (const [a, b] of pairsOf(cats.slice(0, 4))) {
    const [big, small] = a.distinct >= b.distinct ? [a, b] : [b, a], y = A[0], base = { y: y ? [y.i] : [], title: by(y && name(y), `${name(big)}, ${name(small)}`) };
    if (small.distinct < 2 || big.distinct > 150) continue;
    const parent = new Map(); let nested = big.distinct > small.distinct * 1.5; for (const k of p.keep) { const q = big.values[k]; if (parent.has(q) && parent.get(q) !== small.values[k]) nested = false; parent.set(q, small.values[k]); }
    if (nested && (!y || y.additive && positive(y)) && small.distinct <= 12 && small.distinct < big.distinct) add(y ? 93 : 60, { ...base, type: 'treemap', x: big.i, s: small.i }, 'Every entry in "{a}" belongs to one group in "{b}", so nested areas show both levels.', { a: name(big), b: name(small) });
    else if (small.distinct <= 6 && big.distinct <= 14 && !nested) add(86, { ...base, type: 'column', x: big.i, s: small.i, stack: y && !y.additive ? 'group' : 'stack' }, y && !y.additive ? 'Two groups at once: bars side by side compare "{b}" within "{a}".' : 'Two groups at once: stacks show "{b}" within "{a}".', { a: name(big), b: name(small) });
    if (!nested && big.distinct >= 4 && small.distinct >= 3 && big.distinct <= 60 && small.distinct <= 40) add(big.distinct * small.distinct >= 30 ? 80 : 60, { ...base, type: 'heatmap', x: small.ordinal || !big.ordinal ? small.i : big.i, s: small.ordinal || !big.ordinal ? big.i : small.i }, 'Two groups make a grid; colour shows where the high values meet.');
  }
  if (!A.length || scales.length) for (const [i, c] of [...cats, ...(cats.length ? [] : [])].slice(0, 4).entries()) if (c.distinct < c.count) add((A.length ? 55 : 88) - i * 6, { type: c.distinct > 7 ? 'bar' : 'column', x: c.i, y: [], limit: c.distinct > 15 && !c.ordinal ? 12 : 0, title: by('', name(c)) }, 'How often each entry in "{x}" occurs.', { x: name(c) });

  // ── Numbers against numbers ──
  if (n >= 8) {
    const label = C.find(c => c.distinct > n * 0.8), group = C.find(c => c !== label && c.distinct <= 8);
    const best = pairsOf(A.slice(0, 8)).filter(([a, b]) => a.distinct > 4 && b.distinct > 4).map(([a, b]) => { const pts = p.keep.filter(k => a.values[k] !== null && b.values[k] !== null).map(k => [a.values[k], b.values[k]]); return { a, b, r: pts.length > 5 ? regression(pts).r || 0 : 0 }; }).sort((x, y) => Math.abs(y.r) - Math.abs(x.r));
    for (const [i, q] of best.slice(0, 2).entries()) {
      const r = Math.abs(q.r), z = A.find(c => c !== q.a && c !== q.b && positive(c) && c.max > (c.min || 1) * 3 && c.additive);
      add((d ? 40 : 62) + r * 34 - i * 12 - (wide && key && wide.includes(q.a) && wide.includes(q.b) ? 22 : 0), { type: 'scatter', x: q.a.i, y: [q.b.i], s: group?.i, label: label?.i, size: label && z && n <= 80 ? z.i : null, trend: r > 0.4, title: T('{a} and {b}', { a: name(q.a), b: name(q.b) }) }, r > 0.6 ? (q.r > 0 ? '"{a}" and "{b}" rise together; every point is one row.' : 'When "{a}" rises, "{b}" falls; every point is one row.') : 'Every point is one row, so you see whether "{a}" and "{b}" are related.', { a: name(q.a), b: name(q.b) });
    }
  }
  // ── Distribution ──
  if (n >= 20) for (const [i, y] of A.filter(c => c.distinct > 8).slice(0, 3).entries()) add((C.some(c => c.distinct === c.count) || d ? 52 : 84) - i * 8 + (y.additive ? 0 : 4), { type: 'histogram', y: [y.i], title: T('Distribution of {y}', { y: name(y) }) }, 'Many single values: this shows which ones are common and which are rare.');
  if (!C.length && !d && A.length === 1 && n < 20 && n > 1) add(80, { type: 'column', x: null, y: [A[0].i], title: name(A[0]) }, 'One column of numbers, shown row by row.');

  // ── Two measures of different kinds, one beside the other ──
  if (alike.length > 1 && !span) {
    const [a, b] = [alike[0][0], alike[1][0]].sort((q, r) => (r.additive ? 1 : 0) - (q.additive ? 1 : 0) || q.i - r.i), one = c => c.distinct >= 3 && c.distinct <= 36 && c.distinct >= c.count * 0.95, x = d && one(d) ? d : C.find(one);
    if (x) add(wide ? 82 : x === d || x.ordinal ? 97 : 84, { type: 'combo', x: x.i, y: [a.i, b.i], line: [b.i], title: T('{a} and {b}', { a: name(a), b: name(b) }) }, '"{a}" and "{b}" are measured differently, so columns and a line each get their own axis.', { a: name(a), b: name(b) });
  }
  // ── Profiles ──
  if (wide && wide.length >= 4 && wide.length <= 12 && !d) {
    const x = C.find(c => c.distinct === c.count && c.distinct <= 5), years = wide.every(c => /^(18|19|20|21)\d{2}$/.test(String(c.name).trim()));
    if (x && !years) add(64, { type: 'radar', x: x.i, y: idx(wide), swap: true, title: T('Profiles: {x}', { x: name(x) }) }, 'A few entries with several values each: every shape is one profile.');
  } else if (wide && wide.length >= 2 && wide.length <= 5 && !d && alike.length === 1) {
    const x = C.find(c => c.distinct === c.count && c.distinct >= 5 && c.distinct <= 10);
    if (x && wide.every(c => c.min >= 0 && c.max <= 10)) add(93, { type: 'radar', x: x.i, y: idx(wide), title: T('{x} compared', { x: name(x) }) }, 'Every column is rated on the same points, so the shapes show strengths and weaknesses.');
  }

  // Best first, but not five charts of the same kind.
  out.sort((a, b) => b.score - a.score);
  const seen = new Set(), kinds = new Map(), pick = [];
  for (const s of out) {
    const { title, ...q } = s.spec, k = JSON.stringify(q); void title;
    const c = kinds.get(s.spec.type) || 0;
    if (seen.has(k) || c >= 3 || s.score < 25) continue;
    seen.add(k); kinds.set(s.spec.type, c + 1); s.score -= c * 7; pick.push(s);
  }
  return pick.sort((a, b) => b.score - a.score).slice(0, 14);
}
const clean = s => Object.fromEntries(Object.entries(s).filter(([k, v]) => v !== undefined && v !== null && !(k === 'limit' && !v) || k === 'x'));
