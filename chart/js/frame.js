// frame.js
// Between the table and the picture: grouping, adding up, sorting, and writing numbers and dates.
// frame(p, spec, lang) turns a profiled table (data.js) and a chart description into categories and series.

import { norm, maxOf, minOf } from './data.js';

const DAY = 864e5;
export const GRAINS = ['time', 'day', 'week', 'month', 'quarter', 'year'];
export function floorDate(t, g) {
  const d = new Date(t), y = d.getUTCFullYear(), m = d.getUTCMonth();
  if (g === 'year') return Date.UTC(y, 0, 1);
  if (g === 'quarter') return Date.UTC(y, m - m % 3, 1);
  if (g === 'month') return Date.UTC(y, m, 1);
  if (g === 'week') return Math.floor(t / DAY) * DAY - (d.getUTCDay() + 6) % 7 * DAY;
  if (g === 'day') return Math.floor(t / DAY) * DAY;
  return t;
}
export function nextDate(t, g) {
  const d = new Date(t), y = d.getUTCFullYear(), m = d.getUTCMonth();
  return g === 'year' ? Date.UTC(y + 1, 0, 1) : g === 'quarter' ? Date.UTC(y, m + 3, 1) : g === 'month' ? Date.UTC(y, m + 1, 1) : t + (g === 'week' ? 7 : 1) * DAY;
}
const dtf = new Map();
export function dateText(t, o, lang) { const k = lang + JSON.stringify(o); if (!dtf.has(k)) dtf.set(k, new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : lang, { timeZone: 'UTC', ...o })); return dtf.get(k).format(t); }
export function dateLabel(t, g, lang) {
  if (t === null) return '';
  if (g === 'year') return String(new Date(t).getUTCFullYear());
  if (g === 'quarter') return `Q${Math.floor(new Date(t).getUTCMonth() / 3) + 1} ${new Date(t).getUTCFullYear()}`;
  if (g === 'month') return dateText(t, { month: 'short', year: 'numeric' }, lang);
  if (g === 'time') return dateText(t, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }, lang);
  return dateText(t, { day: 'numeric', month: 'short', year: 'numeric' }, lang);
}

// ─── Numbers in the reader's language ─────────────────────────────────────────

const nfs = new Map();
const nf = (lang, o) => { const k = lang + JSON.stringify(o); if (!nfs.has(k)) nfs.set(k, new Intl.NumberFormat(lang === 'en' ? 'en-US' : lang, o)); return nfs.get(k); };
const COMPACT = lang => (lang === 'en' || lang === 'fr' ? 1e4 : 1e6);
/** Writers for one kind of value: full for tooltips, short for axes and labels. col gives unit and currency. */
export function formatter(col, spec, lang, { share = false, count = false } = {}) {
  const pct = share || (!count && (col?.unit === '%' || col?.fraction)), k = !share && col?.fraction ? 100 : 1;
  const cur = !pct && !count && col?.currency, unit = pct || cur || count ? '' : col?.unit || '';
  const max = Math.max(Math.abs(col?.max || 0), Math.abs(col?.min || 0));
  const fixed = Number.isInteger(spec?.dec) ? spec.dec : null;
  const tail = pct ? (lang === 'en' ? '%' : '\u00a0%') : unit ? (/^°$/.test(unit) ? unit : `\u00a0${unit}`) : '';
  const sty = cur && /^[A-Z]{3}$/.test(cur) ? { style: 'currency', currency: cur } : {};
  const digits = v => { const a = Math.abs(v); return fixed ?? (pct ? (a < 10 ? 1 : a >= 100 ? 0 : 1) : a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : 3); };
  const write = (v, o) => nf(lang, { ...sty, ...o }).format(Object.is(v, -0) ? 0 : v) + tail;
  const full = v => {
    if (v === null || v === undefined || Number.isNaN(v)) return '–';
    const min = fixed ?? (cur && !Number.isInteger(v) && max < 1000 ? 2 : 0);   // cents stay cents
    return write(v * k, { minimumFractionDigits: min, maximumFractionDigits: Math.max(min, digits(v * k)) });
  };
  // "k" stays "1.234" in German and Czech below a million, where the short form is not customary.
  const short = v => { if (v === null || v === undefined) return '–'; v *= k; const a = Math.abs(v); return a >= COMPACT(lang) && fixed === null ? write(v, { notation: 'compact', maximumSignificantDigits: 3 }) : write(v, { maximumFractionDigits: fixed ?? (a >= 100 ? 0 : a >= 10 ? 1 : 2), minimumFractionDigits: fixed ?? 0 }); };
  /** All ticks of one axis in the same style. */
  const axis = step => { const s = step * k, d = Math.max(0, Math.min(6, -Math.floor(Math.log10(Math.abs(s) || 1) + 1e-9))); let dd = d; while (dd < 6 && Math.abs(s * 10 ** dd - Math.round(s * 10 ** dd)) > 1e-6) dd++;   // 2.5 needs one place, 0.25 two
    const big = max * k >= COMPACT(lang) || Math.abs(s) >= COMPACT(lang) / 2; return v => (big && Math.abs(s) >= 100 ? (v === 0 ? write(0, { maximumFractionDigits: 0 }) : write(v * k, { notation: 'compact', maximumSignificantDigits: 4 })) : write(v * k, { minimumFractionDigits: s >= 1 && Number.isInteger(s) ? 0 : dd, maximumFractionDigits: s >= 1 && Number.isInteger(s) ? 0 : dd })); };
  return { full, short, axis };
}

// ─── Statistics ───────────────────────────────────────────────────────────────

export const AGGS = { sum: 'Total', mean: 'Average', median: 'Median', min: 'Smallest', max: 'Largest', count: 'Number of rows' };
export const quantile = (s, q) => { const i = (s.length - 1) * q, a = Math.floor(i); return s[a] + (s[Math.min(a + 1, s.length - 1)] - s[a]) * (i - a); };
export function fold(list, agg) {
  if (agg === 'count') return list.length;
  if (!list.length) return null;
  if (agg === 'sum') { let s = 0; for (const v of list) s += v; return +s.toPrecision(14); }
  if (agg === 'mean') { let s = 0; for (const v of list) s += v; return s / list.length; }
  if (agg === 'median') return quantile([...list].sort((a, b) => a - b), 0.5);
  let r = list[0]; for (const v of list) if (agg === 'min' ? v < r : v > r) r = v; return r;
}
/** Slope, intercept and correlation of the best straight line. */
export function regression(pts) {
  const n = pts.length; let sx = 0, sy = 0, xx = 0, yy = 0, xy = 0;
  for (const [x, y] of pts) { sx += x; sy += y; }
  const mx = sx / n, my = sy / n;
  for (const [x, y] of pts) { xx += (x - mx) ** 2; yy += (y - my) ** 2; xy += (x - mx) * (y - my); }
  const k = xy / xx; return { k, d: my - k * mx, r: xy / Math.sqrt(xx * yy) };
}

// ─── Categories × series ──────────────────────────────────────────────────────

export const colName = (c, T) => c?.name || T('Column {n}', { n: (c?.i ?? 0) + 1 });
const NOTHING = '\u0000';

export function frame(p, spec, lang, T, { band = false, maxSeries = 8 } = {}) {
  const X = p.cols[spec.x], S = spec.s !== null && spec.s !== undefined ? p.cols[spec.s] : null;
  let ys = (spec.y || []).map(i => p.cols[i]).filter(c => c?.type === 'number');
  const agg = ys.length ? spec.agg || (ys.every(c => c.additive) ? 'sum' : 'mean') : 'count';
  if (S && ys.length > 1) ys = [ys[0]];
  const time = X?.type === 'date', catKey = new Map(), serKey = new Map(), cells = new Map();
  let grain = null;
  if (time) {
    grain = X.grain;
    const span = g => { const set = new Set(); for (const k of p.keep) if (X.values[k] !== null) set.add(floorDate(X.values[k], g)); return set.size; };
    if (spec.bucket && spec.bucket !== 'auto' && GRAINS.indexOf(spec.bucket) >= GRAINS.indexOf(grain)) grain = spec.bucket;
    else for (const g of GRAINS.slice(GRAINS.indexOf(grain))) { grain = g; if (span(g) <= (band ? 40 : 400)) break; }
  }
  // One column of numbers and nothing else: every row is its own entry, unless a way to sum up was chosen.
  const byRow = !X && !S && ys.length === 1 && !spec.agg && p.keep.length <= 60;
  const catOf = k => { const v = X ? X.values[k] : null; if (!X) return byRow ? k + 1 : ''; if (v === null) return time ? undefined : NOTHING; return time ? floorDate(v, grain) : X.type === 'number' ? v : v; };
  const add = (c, s, v) => { const id = `${catKey.get(c)}|${serKey.get(s)}`; let l = cells.get(id); if (!l) cells.set(id, (l = [])); l.push(v); };
  const reg = (m, k) => { if (!m.has(k)) m.set(k, m.size); };
  for (const k of p.keep) {
    const c = catOf(k);
    if (c === undefined) continue;
    if (!ys.length) { const s = S ? S.values[k] ?? NOTHING : ''; reg(catKey, c); reg(serKey, s); add(c, s, 1); continue; }
    if (S) { const v = ys[0].values[k], s = S.type === 'date' ? dateLabel(S.values[k], S.grain, lang) : S.values[k] ?? NOTHING; if (v === null) continue; reg(catKey, c); reg(serKey, s); add(c, s, v); } else {
      if (ys.every(y => y.values[k] === null)) continue;
      reg(catKey, c);
      for (const y of ys) { reg(serKey, y.i); if (y.values[k] !== null) add(c, y.i, y.values[k]); }
    }
  }
  const label = c => (c === NOTHING ? T('(empty)') : time ? dateLabel(c, grain, lang) : X?.type === 'number' ? nf(lang, { maximumFractionDigits: 6, useGrouping: false }).format(c) : String(c));
  let cats = [...catKey].map(([k, i]) => ({ k, i, label: label(k), t: time ? k : null }));
  let series = [...serKey].map(([k, i]) => ({ k, i, name: k === NOTHING ? T('(empty)') : S || !ys.length ? String(k) : colName(p.cols[k], T) }));
  const val = (c, s) => { const l = cells.get(`${c.i}|${s.i}`); return l ? fold(l, agg) : null; };
  if (S?.ordinal) series.sort((a, b) => S.ordinal.order.get(a.k) - S.ordinal.order.get(b.k)); else if (S?.type === 'number') series.sort((a, b) => a.k - b.k);
  // Columns as categories: a table with one column per year reads across.
  if (spec.swap && !time) {
    const m = series.map(s => cats.map(c => val(c, s)));
    const allDates = !S && series.map(s => /^(18|19|20|21)\d{2}$/.test(s.name.trim()) ? Date.UTC(+s.name, 0, 1) : null);
    const isT = allDates && allDates.length > 1 && allDates.every(v => v !== null);
    const c2 = series.map((s, i) => ({ k: s.k, label: s.name, t: isT ? allDates[i] : null, src: i })), s2 = cats.map((c, i) => ({ k: c.k, name: c.label, src: i }));
    return finish({ cats: c2, series: s2.map(s => ({ ...s, v: c2.map(c => m[c.src][s.src]) })), time: isT, grain: isT ? 'year' : null, natural: true });
  }
  if (time) cats.sort((a, b) => a.k - b.k);
  else if (X?.ordinal) cats.sort((a, b) => (X.ordinal.order.get(a.k) ?? 1e9) - (X.ordinal.order.get(b.k) ?? 1e9));
  else if (X?.type === 'number') cats.sort((a, b) => a.k - b.k);
  if (time && band && grain !== 'time' && cats.length > 1) {
    const have = new Map(cats.map(c => [c.k, c])), all = [];
    for (let t = cats[0].k, n = 0; t <= cats.at(-1).k && n < 500; t = nextDate(t, grain), n++) all.push(have.get(t) || { k: t, i: -1, label: label(t), t });
    if (all.length <= 60) cats = all;
  }
  return finish({ cats, series: series.map(s => ({ ...s, v: cats.map(c => val(c, s)) })), time, grain, natural: time || byRow || !!X?.ordinal || X?.type === 'number' });

  function finish(f) {
    f.agg = agg; f.col = ys[0] && agg !== 'count' ?   // a number of rows has no currency or unit
      { ...ys[0], ...(ys.length > 1 ? { min: minOf(ys.map(y => y.min)), max: maxOf(ys.map(y => y.max)) } : {}) } : null;
    if (f.col && ys.length > 1 && new Set(ys.map(y => `${y.unit}|${y.currency}`)).size > 1) { f.col.unit = ''; f.col.currency = ''; }
    // More series than colours: the smallest ones become one.
    if (f.series.length > maxSeries) {
      const size = s => s.v.reduce((a, v) => a + Math.abs(v || 0), 0), rank = [...f.series].sort((a, b) => size(b) - size(a)), keep = new Set(rank.slice(0, maxSeries - 1));
      const rest = f.series.filter(s => !keep.has(s));
      const more = agg === 'sum' || agg === 'count' ? [{ k: '\u0001', name: T('Other'), other: true, v: f.cats.map((_, i) => { const l = rest.map(s => s.v[i]).filter(v => v !== null); return l.length ? l.reduce((a, b) => a + b, 0) : null; }) }] : [];
      f.hiddenSeries = more.length ? 0 : rest.length;
      f.series = [...f.series.filter(s => keep.has(s)), ...more];
    }
    const total = i => f.series.reduce((a, s) => a + (s.v[i] || 0), 0);
    const by = spec.sort && spec.sort !== 'auto' ? spec.sort : f.natural || spec.sort === 'data' ? 'data' : 'down';
    let order = f.cats.map((_, i) => i);
    if (by === 'down') order.sort((a, b) => total(b) - total(a)); else if (by === 'up') order.sort((a, b) => total(a) - total(b));
    else if (by === 'name') order.sort((a, b) => f.cats[a].label.localeCompare(f.cats[b].label, lang, { numeric: true }));
    const lim = spec.limit > 0 ? spec.limit : null;
    let tail = [];
    if (lim && !f.natural && order.length > lim + 1) { const keep = new Set([...order].sort((a, b) => total(b) - total(a)).slice(0, lim)); tail = order.filter(i => !keep.has(i)); order = order.filter(i => keep.has(i)); }
    const cats0 = f.cats;
    f.cats = order.map(i => cats0[i]);
    f.series = f.series.map(s => ({ ...s, v0: s.v, v: order.map(i => s.v[i]) }));
    if (tail.length && (agg === 'sum' || agg === 'count') && spec.rest !== false) {
      f.cats.push({ k: '\u0001', label: T('Other ({n})', { n: tail.length }), other: true });
      for (const s of f.series) s.v.push(tail.reduce((a, i) => a + (s.v0[i] || 0), 0));
    } else f.hidden = tail.length;
    f.total = i => f.series.reduce((a, s) => a + (s.v[i] || 0), 0);
    return f;
  }
}
export const isTotal = s => /^(total|gesamt|summe|sum|celkem|razem|suma)$/.test(norm(s));
