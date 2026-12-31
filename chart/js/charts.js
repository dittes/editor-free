// charts.js
// Draws a chart: render(p, spec, options) -> Scene. p comes from profile() in data.js; spec is the chart's
// description (see DEFAULTS in doc.js). Every chart type is one function that fills the plot area.

import { Scene, textWidth as tw, fit, wrap, poly, curve, ringPath } from './scene.js';
import { maxOf, minOf } from './data.js';
import { theme, inkOn, mix } from './theme.js';
import { frame, formatter, dateLabel, dateText, floorDate, nextDate, regression, quantile, colName, isTotal, AGGS, fold } from './frame.js';
import { shapes, projector, matchPlaces, lookup, regionName, placesReady, areaFor, cityPoint } from './geo.js';

const DAY = 864e5, sum = a => a.reduce((x, y) => x + y, 0);

export function niceStep(span, n) { const raw = span / Math.max(1, n), e = 10 ** Math.floor(Math.log10(raw)), m = raw / e; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * e; }
export function scale(lo, hi, n, { zero = true, min = null, max = null } = {}) {
  if (zero) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
  if (min !== null) lo = min; if (max !== null) hi = max;
  if (!(hi > lo)) { hi = lo + (Math.abs(lo) || 1); }
  const step = niceStep(hi - lo, n), a = min !== null ? min : Math.floor(lo / step + 1e-9) * step, b = max !== null ? max : Math.ceil(hi / step - 1e-9) * step, ticks = [];
  for (let v = Math.ceil(a / step - 1e-9) * step; v <= b + step * 1e-6; v += step) ticks.push(+v.toPrecision(12));
  return { lo: a, hi: b, step, ticks };
}

/** What the chart types share: sizes, colours, writers and the frame around the plot. */
class Draw {
  constructor(p, spec, o) {
    Object.assign(this, { p, spec, lang: o.lang || 'en', T: o.T || (s => s), mini: !!o.mini });
    const w = spec.w || 960, h = spec.h || 540;
    this.w = o.mini ? 340 : w; this.h = o.mini ? Math.round(Math.min(1, Math.max(0.6, h / w)) * 340) : h;
    this.th = theme(spec);
    this.fs = o.mini ? 10 : Math.max(11, Math.min(20, 13 * Math.sqrt(Math.min(w, h * 1.5) / 810))) * (spec.scale || 1);
    this.sc = new Scene(this.w, this.h);
    this.pad = o.mini ? 12 : Math.round(Math.min(this.w, this.h) * 0.045 + 4);
    if (!spec.clear) this.sc.rect(0, 0, this.w, this.h, this.th.bg);
    this.colorOf = {};
  }
  col(i) { return i === null || i === undefined ? null : this.p.cols[i]; }
  name(c) { return colName(c, this.T); }
  /** Colour of a series, and a note of it for the colour list in the properties panel. */
  color(name, i, other) { return this.colorOf[name] = this.spec.colors?.[name] || (other ? this.th.other : this.spec.focus && this.spec.focus !== name ? this.th.mute : this.th.pal[i % this.th.pal.length]); }

  /** Title, subtitle, legend and source. Leaves the plot area in this.x0 … this.y1. */
  frame({ legend = null, right = 0 } = {}) {
    const { sc, th, spec, fs, pad, mini } = this;
    let y = pad, x = pad; const W = this.w - pad * 2;
    if (!mini) {
      if (th.rule) sc.rect(x, y - pad * 0.35, 44, 5, th.rule);
      const size = fs * 1.75, mid = spec.align === 'center', ax = mid ? this.w / 2 : x, a = mid ? 'middle' : 'start';
      if (spec.title) for (const l of wrap(spec.title, size, W, 3, true)) { y += size * 1.02; sc.text(l, ax, y, size, th.ink, { b: 1, a, edit: 'title' }); y += size * 0.2; }
      if (spec.subtitle) for (const l of wrap(spec.subtitle, fs * 1.12, W, 3)) { y += fs * 1.45; sc.text(l, ax, y, fs * 1.12, th.ink2, { a, edit: 'subtitle' }); }
      if (spec.title || spec.subtitle) y += fs * 1.25;
    }
    let bottom = this.h - pad, x1 = this.w - pad - right;
    if (!mini && spec.source) { sc.text(fit(`${this.T('Source')}: ${spec.source}`, fs * 0.84, W), x, bottom, fs * 0.84, th.ink2, { edit: 'source' }); bottom -= fs * 1.9; }
    const pos = spec.legend || 'auto';
    if (legend?.length > 1 && !mini && pos !== 'none') {
      const sw = fs * 0.85, item = l => sw + fs * 0.5 + Math.min(tw(l.name, fs), W * 0.4) + fs * 1.3;
      if (pos === 'right') {
        const lw = Math.min(this.w * 0.3, maxOf(legend.map(l => item(l) - fs * 0.6))), lx = this.w - pad - lw; let ly = y + fs;
        for (const l of legend) { if (ly > bottom) break; this.key(l, lx, ly, sw, lw - sw - fs * 0.5); ly += fs * 1.65; }
        x1 = lx - fs * 1.4;
      } else {
        const rows = [[]]; let used = 0;
        for (const l of legend) { const iw = item(l); if (used + iw - fs > W && rows.at(-1).length) { rows.push([]); used = 0; } rows.at(-1).push([l, used]); used += iw; }
        const h = rows.length * fs * 1.6; let ly = pos === 'bottom' ? bottom - h + fs * 1.4 : y + fs * 0.8;
        for (const r of rows) { for (const [l, dx] of r) this.key(l, x + dx, ly, sw, W * 0.4); ly += fs * 1.6; }
        if (pos === 'bottom') bottom -= h + fs * 0.9; else y += h + fs * 0.9;
      }
    }
    Object.assign(this, { x0: x, x1, y0: y + (mini ? 2 : fs * 0.4), y1: bottom });
  }
  key(l, x, y, sw, max) {
    const { sc, th, fs } = this;
    if (l.line) sc.line(x, y - fs * 0.34, x + sw, y - fs * 0.34, l.color, 3, { cap: 'round', leg: l.name, s: l.name }); else sc.rect(x, y - sw * 0.86, sw, sw, l.color, { r: Math.min(3, th.radius), leg: l.name, s: l.name });
    sc.text(fit(l.name, fs, max), x + sw + fs * 0.5, y, fs, th.ink, { leg: l.name, s: l.name });
  }

  /** Value axis at the left with grid lines; moves x0 to make room for its labels. */
  yAxis(s, write, { title = '', grid = true } = {}) {
    const { sc, th, fs, spec, mini } = this, labels = s.ticks.map(write), size = fs * 0.92;
    if (title && !mini) { sc.text(fit(title, size, this.x1 - this.x0), this.x0, this.y0 + size * 0.4, size, th.ink2, { edit: 'yTitle' }); this.y0 += size * 1.9; }
    const w = maxOf(labels.map(l => tw(l, size))) + fs * 0.7;
    this.x0 += w;
    this.Y = v => this.y1 - (v - s.lo) / (s.hi - s.lo) * (this.y1 - this.y0);
    s.ticks.forEach((v, i) => { const y = this.Y(v); if (grid && spec.grid !== false) sc.line(this.x0, y, this.x1, y, v === 0 ? mix(th.grid, th.ink2, 0.45) : th.grid); sc.text(labels[i], this.x0 - fs * 0.6, y + size * 0.35, size, th.ink2, { a: 'end' }); });
  }
  /** Room under the plot for band labels: decides between straight, two-line, thinned and slanted. */
  bandPlan(labels, slot, time) {
    const { fs, mini } = this, size = fs * 0.92, widest = maxOf(labels.map(l => tw(l, size)));
    if (widest <= slot - 4) return { mode: 'flat', h: size * 1.9, size };
    if (time) return { mode: 'thin', every: Math.ceil((widest + fs) / slot), h: size * 1.9, size };
    const two = labels.map(l => wrap(l, size, slot - 4, 2));
    if (two.every((l, i) => l.join(' ') === labels[i])) return { mode: 'two', lines: two, h: size * 3.1, size };
    if (mini && widest > slot * 1.7) return { mode: 'thin', every: Math.ceil((widest + fs) / slot), h: size * 1.9, size };
    if (mini) return { mode: 'cut', h: size * 1.9, size, w: slot - 3 };
    if (slot < size * 1.05) return { mode: 'thin', every: Math.ceil((Math.min(widest, 90) + fs) / slot), h: size * 1.9, size };
    const max = Math.min(widest, this.h * 0.24);
    return { mode: 'slant', h: max * 0.72 + size * 1.6, size, w: max };
  }
  bandLabels(plan, labels, xs) {
    const { sc, th, y1 } = this;
    labels.forEach((l, i) => {
      const o = { a: 'middle' }, y = y1 + plan.size * 1.5;
      if (plan.mode === 'thin') { if (i % plan.every === 0) { const w = tw(l, plan.size) / 2; sc.text(l, Math.max(this.x0 + w - plan.size * 2, Math.min(this.x1 - w + plan.size, xs[i])), y, plan.size, th.ink2, o); } } else if (plan.mode === 'two') plan.lines[i].forEach((s, k) => sc.text(s, xs[i], y + k * plan.size * 1.2, plan.size, th.ink2, o));
      else if (plan.mode === 'slant') sc.text(fit(l, plan.size, plan.w), xs[i] + plan.size * 0.4, y1 + plan.size * 1.25, plan.size, th.ink2, { a: 'end', rot: -45 });
      else sc.text(plan.mode === 'cut' ? fit(l, plan.size, plan.w) : l, xs[i], y, plan.size, th.ink2, o);
    });
  }
  /** Time axis: months, years, days … with the year written where it changes. */
  timeAxis(lo, hi, grain, X) {
    const { sc, th, fs, lang } = this, size = fs * 0.92, room = Math.max(2, (this.x1 - this.x0) / (fs * 5.2)), span = hi - lo;
    const steps = [[3600e3, 'h', 1], [3600e3 * 3, 'h', 3], [3600e3 * 6, 'h', 6], [3600e3 * 12, 'h', 12], [DAY, 'd', 1], [2 * DAY, 'd', 2], [7 * DAY, 'w', 1], [14 * DAY, 'w', 2], [30.4 * DAY, 'm', 1], [61 * DAY, 'm', 2], [91 * DAY, 'm', 3], [182 * DAY, 'm', 6], [365 * DAY, 'y', 1], [730 * DAY, 'y', 2], [1826 * DAY, 'y', 5], [3652 * DAY, 'y', 10], [7305 * DAY, 'y', 20], [18262 * DAY, 'y', 50], [36525 * DAY, 'y', 100]];
    const floor = { year: 12, quarter: 10, month: 8, week: 4, day: 4 }[grain] ?? 0;
    const [, u, n] = steps.slice(floor).find(s => span / s[0] <= room) || steps.at(-1);
    const ticks = [], d = new Date(lo); let t;
    if (u === 'y') { t = Date.UTC(Math.ceil(d.getUTCFullYear() / n) * n, 0, 1); while (t <= hi) { if (t >= lo - 1) ticks.push(t); t = Date.UTC(new Date(t).getUTCFullYear() + n, 0, 1); } } else if (u === 'm') { t = Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / n) * n, 1); while (t <= hi) { if (t >= lo - 1) ticks.push(t); const q = new Date(t); t = Date.UTC(q.getUTCFullYear(), q.getUTCMonth() + n, 1); } } else { const st = u === 'h' ? 3600e3 * n : DAY * n * (u === 'w' ? 7 : 1); t = u === 'w' ? floorDate(lo, 'week') : Math.floor(lo / st) * st; while (t <= hi) { if (t >= lo - 1) ticks.push(t); t += st; } }
    let year = null, day = null, last = -1e9;
    for (const v of ticks) {
      const x = X(v), q = new Date(v), y = q.getUTCFullYear();
      const main = u === 'y' ? String(y) : u === 'm' ? dateText(v, { month: 'short' }, lang) : u === 'h' ? dateText(v, { hour: '2-digit', minute: '2-digit' }, lang) : dateText(v, { day: 'numeric', month: 'short' }, lang);
      sc.line(x, this.y1, x, this.y1 + 4, th.grid);
      if (x - last < tw(main, size) + 6) continue;
      last = x;
      sc.text(main, x, this.y1 + size * 1.6, size, th.ink2, { a: 'middle' });
      const sub = u === 'h' ? (dateText(v, { day: 'numeric', month: 'short' }, lang)) : String(y);
      if (u !== 'y' && (u === 'h' ? sub !== day : y !== year)) { sc.text(sub, x, this.y1 + size * 2.8, size, th.ink2, { a: 'middle' }); }
      year = y; day = sub;
    }
  }
  note(s) { this.sc.notes.push(s); }
  empty(msg) { this.frame(); this.sc.text(fit(msg, this.fs * 1.1, this.w - this.pad * 2), this.w / 2, (this.y0 + this.y1) / 2, this.fs * 1.1, this.th.ink2, { a: 'middle' }); this.sc.empty = true; return this.sc; }
  fmt(col, o) { return formatter(col, this.spec, this.lang, { count: !col, ...o }); }
  yName(f) { const { spec } = this; if (spec.yTitle) return spec.yTitle; if (!f.col) return this.T('Number of rows'); const n = (spec.y || []).length === 1 ? this.name(this.col(spec.y[0])) : ''; return n && f.agg !== 'sum' && this.grouped(f) ? `${n} (${this.T(AGGS[f.agg]).toLocaleLowerCase(this.lang)})` : n; }
  /** The target line, across the plot or (for bars) from top to bottom. */
  goal(v, F, X = null) {
    if (v === null) return;
    const { sc, th, fs, spec } = this, color = mix(th.ink, th.bg, 0.15), dash = '7 5';
    if (X) sc.line(X(v), this.y0 - fs * 0.2, X(v), this.y1, color, 1.8, { dash }); else sc.line(this.x0, this.Y(v), this.x1, this.Y(v), color, 1.8, { dash });
    if (this.mini) return;
    const text = `${spec.targetName || this.T('Target')}: ${F.short(v)}`, size = fs * 0.92, w = tw(text, size, true) + size * 0.8;
    const x = X ? Math.max(this.x0, Math.min(this.x1 - w, X(v) - w / 2)) : this.x1 - w, y = X ? this.y0 - fs * 0.2 : this.Y(v) - size * 1.75 < this.y0 - size * 1.4 ? this.Y(v) + 3 : this.Y(v) - size * 1.75;
    if (!spec.clear) sc.rect(x, y, w, size * 1.5, this.th.bg, { r: 3, op: 0.86 });
    sc.text(text, x + w / 2, y + size * 1.08, size, th.ink, { a: 'middle', b: 1 });
  }
  grouped(f) { return this.p.n > f.cats.length * f.series.length; }
}

/** The target typed in, as the values are stored (80 % can be 0.8). */
const goalOf = (d, col) => (Number.isFinite(d.spec.target) ? d.spec.target / (col?.fraction ? 100 : 1) : null);

// ─── Columns and bars ─────────────────────────────────────────────────────────

function bars(d) {
  const { spec, sc, th, fs, mini } = d, flat = spec.type === 'bar';
  const f = frame(d.p, spec, d.lang, d.T, { band: true });
  if (!f.cats.length || !f.series.length) return d.empty(d.T('No values to draw. Choose another column.'));
  const single = f.series.length === 1, stack = !single && spec.stack && spec.stack !== 'group', full = stack && spec.stack === 'full';
  const max = flat ? Math.max(4, Math.floor((d.h - 120) / (mini ? 11 : 15))) : Math.floor(d.w / (mini ? 5 : 9));
  if (f.cats.length > max) { f.hidden = (f.hidden || 0) + f.cats.length - max; f.cats = f.cats.slice(0, max); for (const s of f.series) s.v = s.v.slice(0, max); }
  f.series.forEach((s, i) => { s.color = d.color(s.name, i, s.other); });
  d.frame({ legend: single ? null : f.series.map(s => ({ name: s.name, color: s.color })) });
  const totals = f.cats.map((_, i) => sum(f.series.map(s => Math.abs(s.v[i] || 0)))), at = (s, i) => (s.v[i] === null ? null : full ? (totals[i] ? s.v[i] / totals[i] * 100 : 0) : s.v[i]);
  let lo = 0, hi = 0;
  f.cats.forEach((_, i) => { if (stack) { let a = 0, b = 0; for (const s of f.series) { const v = at(s, i) || 0; if (v > 0) a += v; else b += v; } hi = Math.max(hi, a); lo = Math.min(lo, b); } else for (const s of f.series) { const v = at(s, i); if (v !== null) { hi = Math.max(hi, v); lo = Math.min(lo, v); } } });
  const goal = full ? spec.target ?? null : goalOf(d, f.col);
  if (goal !== null) { lo = Math.min(lo, goal); hi = Math.max(hi, goal); }
  const F = full ? formatter(null, spec, d.lang, { share: true }) : d.fmt(f.col), tipF = d.fmt(f.col);
  const show = spec.labels === true || (spec.labels !== false && !mini && (single ? f.cats.length <= (flat ? 40 : 16) : false));
  // One series: an emphasised bar stands out, negative bars take the second colour.
  const paint = (s, i, v) => { if (!single) return s.color; const l = f.cats[i].label; if (spec.colors?.[l]) return spec.colors[l]; if (spec.focus) return spec.focus === l ? th.pal[0] : th.mute; if (f.cats[i].other) return th.other; return v < 0 ? th.down : spec.colors?.[s.name] || th.pal[0]; };
  const n = f.cats.length, m = stack ? 1 : f.series.length, r = mini ? Math.min(2, th.radius) : th.radius, gap = m > 1 ? 1.5 : 0;
  const tip = (s, i) => ({ t: f.cats[i].label, r: [[single && !f.col ? d.T('Number of rows') : s.name, tipF.full(s.v[i]) + (full ? ` (${F.short(at(s, i))})` : ''), s.color]] });
  if (flat) {
    const size = fs * (n > 22 ? 0.85 : 1), want = maxOf(f.cats.map(c => tw(c.label, size))), lw = Math.min(want, (d.x1 - d.x0) * 0.36);
    const x0 = d.x0 + lw + fs * 0.7;
    const vals = show && !stack ? f.series.map(s => s.v.map(v => (v === null ? '' : F.short(v)))) : null;
    const axis = !show || stack || m > 1, s = scale(lo, hi, mini ? 3 : 6, { zero: true });
    const wide = vals ? maxOf(vals.flat().map(v => tw(v, size * 0.95))) + fs * 0.6 : 0;
    if (axis && !mini) d.y1 -= fs * 1.6;
    if (goal !== null && !mini) d.y0 += fs * 1.4;
    const px = (d.x1 - x0 - wide - (lo < 0 && vals ? wide : 0)), a = axis ? s.lo : lo, b = axis ? s.hi : hi || 1, off = lo < 0 && vals ? wide : 0;
    const X = v => x0 + off + (v - a) / (b - a || 1) * px, slot = (d.y1 - d.y0) / n, bh = Math.min(slot * (n > 25 ? 0.82 : 0.72), (mini ? 26 : fs * 3) * m), one = bh / m;
    if (axis) { const wr = F.axis(s.step); for (const v of s.ticks) { if (spec.grid !== false) sc.line(X(v), d.y0, X(v), d.y1, th.grid); if (!mini) sc.text(wr(v), X(v), d.y1 + fs * 1.4, fs * 0.92, th.ink2, { a: 'middle' }); } }
    f.cats.forEach((c, i) => {
      const y = d.y0 + slot * (i + 0.5) - bh / 2; let up = 0, down = 0;
      sc.text(fit(c.label, size, lw), x0 - fs * 0.6, d.y0 + slot * (i + 0.5) + size * 0.35, size, th.ink, { a: 'end', b: spec.focus === c.label ? 1 : 0 });
      f.series.forEach((sr, k) => {
        const v = at(sr, i); if (v === null) return;
        const from = stack ? (v >= 0 ? up : down) : 0, to = from + v; if (stack) { if (v >= 0) up = to; else down = to; }
        const xa = X(Math.min(from, to)), xb = X(Math.max(from, to)), yy = stack ? y : y + one * k, last = !stack || f.series.slice(k + 1).every(q => !(at(q, i) > 0));
        const color = paint(sr, i, v);
        sc.rect(xa + (stack && from ? 1 : 0), yy, Math.max(v ? 1 : 0, xb - xa - (stack && from ? 1 : 0)), (stack ? bh : one) - gap, color, { r: v >= 0 ? (last ? [0, r, r, 0] : 0) : [r, 0, 0, r], tip: tip(sr, i), s: sr.name });
        if (vals) { const txt = vals[k][i]; sc.text(txt, v >= 0 ? xb + fs * 0.4 : xa - fs * 0.4, yy + (one - gap) / 2 + size * 0.33, size * 0.95, th.ink, { a: v >= 0 ? 'start' : 'end' }); } else if (show && stack) { const txt = full ? F.short(v) : tipF.short(v); if (tw(txt, size * 0.9) < xb - xa - 8) sc.text(txt, (xa + xb) / 2, yy + bh / 2 + size * 0.32, size * 0.9, inkOn(color), { a: 'middle' }); }
      });
    });
    if (lo < 0) sc.line(X(0), d.y0, X(0), d.y1, mix(th.grid, th.ink2, 0.6));
    d.goal(goal, F, X);
  } else {
    const s = scale(lo, hi, mini ? 3 : 5, { zero: true, min: spec.min ?? null, max: spec.max ?? null }), title = d.yName(f);
    const plan0 = d.bandPlan(f.cats.map(c => c.label), (d.x1 - d.x0 - fs * 3) / n, f.time);
    if (show && !stack) d.y0 += fs * 0.9;
    d.y1 -= plan0.h;
    if (plan0.mode === 'slant') d.x0 += Math.max(0, Math.min(fs * 3, plan0.w * 0.7 - (d.x1 - d.x0) / n));
    d.yAxis(s, F.axis(s.step), { title });
    const slot = (d.x1 - d.x0) / n, bw = Math.min(slot * (n > 25 ? 0.84 : 0.72), (mini ? 34 : fs * 5.4) * Math.sqrt(m) ** 1.3), one = bw / m, clamp = v => Math.max(s.lo, Math.min(s.hi, v));
    const xs = f.cats.map((_, i) => d.x0 + slot * (i + 0.5));
    f.cats.forEach((c, i) => {
      let up = 0, down = 0;
      f.series.forEach((sr, k) => {
        const v = at(sr, i); if (v === null) return;
        const from = stack ? (v >= 0 ? up : down) : 0, to = from + v; if (stack) { if (v >= 0) up = to; else down = to; }
        const ya = d.Y(clamp(Math.max(from, to))), yb = d.Y(clamp(Math.min(from, to))), x = xs[i] - bw / 2 + (stack ? 0 : one * k), last = !stack || f.series.slice(k + 1).every(q => !(at(q, i) > 0)), color = paint(sr, i, v);
        sc.rect(x, ya, (stack ? bw : one) - gap, Math.max(v ? 1 : 0, yb - ya - (stack && from ? 1 : 0)), color, { r: v >= 0 ? (last ? [r, r, 0, 0] : 0) : [0, 0, r, r], tip: tip(sr, i), s: sr.name });
        if (show) {
          const txt = full ? F.short(v) : tipF.short(v), size = fs * 0.92, w = tw(txt, size), room = stack ? bw : m > 1 ? one + 4 : slot;
          if (w > room - 2) return;
          if (stack) { if (yb - ya > size * 1.5) sc.text(txt, x + bw / 2, (ya + yb) / 2 + size * 0.35, size, inkOn(color), { a: 'middle' }); } else sc.text(txt, x + (one - gap) / 2, v >= 0 ? ya - size * 0.45 : yb + size * 1.15, size, th.ink, { a: 'middle' });
        }
      });
      // The whole column reacts, not only its painted part.
      if (!mini) sc.rect(d.x0 + slot * i, d.y0, slot, d.y1 - d.y0, 'none', { hit: true, under: true, tip: { t: c.label, r: f.series.map(sr => [single && !f.col ? d.T('Number of rows') : sr.name, tipF.full(sr.v[i]), single ? paint(sr, i, sr.v[i]) : sr.color]) } });
    });
    if (s.lo < 0) sc.line(d.x0, d.Y(0), d.x1, d.Y(0), mix(th.grid, th.ink2, 0.6));
    d.goal(goal, F);
    d.bandLabels(plan0, f.cats.map(c => c.label), xs);
  }
  if (f.hidden) d.note(d.T('{n} smaller entries are not shown.', { n: f.hidden }));
  d.f = f;
  return sc;
}

// ─── Lines and areas ──────────────────────────────────────────────────────────

function lines(d) {
  const { spec, sc, th, fs, mini } = d, area = spec.type === 'area';
  const f = frame(d.p, spec, d.lang, d.T, {});
  if (!f.cats.length || !f.series.length) return d.empty(d.T('No values to draw. Choose another column.'));
  const stack = area && f.series.length > 1 && spec.stack !== 'group', full = stack && spec.stack === 'full', num = !f.time && d.col(spec.x)?.type === 'number';
  f.series.forEach((s, i) => { s.color = d.color(s.name, i, s.other); });
  const n = f.cats.length, val = f.cats.map((c, i) => (f.time ? c.t : num ? c.k : i)), tot = f.cats.map((_, i) => f.total(i));
  const lay = f.series.map(() => []);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { let a = 0; f.series.forEach((s, k) => { let v = s.v[i]; if (stack) { v = full ? (tot[i] ? (v || 0) / tot[i] * 100 : 0) : v || 0; lay[k][i] = [a, a + v]; a += v; v = a; } else lay[k][i] = v === null ? null : [0, v]; if (v !== null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }); }
  const F = full ? formatter(null, spec, d.lang, { share: true }) : d.fmt(f.col), tipF = d.fmt(f.col);
  const goal = full ? spec.target ?? null : goalOf(d, f.col);
  if (goal !== null) { lo = Math.min(lo, goal); hi = Math.max(hi, goal); }
  // Lines may leave out zero when that hides the movement; areas never do.
  const zero = area || spec.zero === true || (spec.zero !== false && (lo <= 0 || lo < hi * 0.45));
  sc.zero = zero;
  const s = scale(lo, hi, mini ? 3 : 5, { zero, min: spec.min ?? null, max: spec.max ?? (full ? 100 : null) });
  // Names at the line ends when they do not collide; otherwise a legend.
  const size = fs * 0.98, ends = f.series.map((sr, k) => { let i = n - 1; while (i >= 0 && !lay[k][i]) i--; return i < 0 ? null : { k, i, v: stack ? (lay[k][i][0] + lay[k][i][1]) / 2 : lay[k][i][1] }; }).filter(Boolean);
  const px = (d.h - 190) / (s.hi - s.lo), sorted = [...ends].sort((a, b) => a.v - b.v), gapOk = sorted.every((e, i) => !i || (e.v - sorted[i - 1].v) * px > size * 1.15);
  const direct = !mini && f.series.length > 1 && f.series.length <= 8 && (spec.legend || 'auto') === 'auto' && gapOk && ends.length === f.series.length && ends.every(e => e.i === n - 1);
  const rw = direct ? Math.min(d.w * 0.22, maxOf(f.series.map(x => tw(x.name, size, x.name === spec.focus)))) + fs * 0.8 : mini ? 4 : fs * 0.8;
  d.frame({ legend: direct ? null : f.series.map(x => ({ name: x.name, color: x.color, line: !area })), right: rw });
  const w0 = d.x1 - d.x0 - fs * 3.4;
  let plan = null;
  if (f.time || num) d.y1 -= fs * (f.time && f.grain !== 'year' && !mini ? 2.7 : 1.7); else { plan = d.bandPlan(f.cats.map(c => c.label), w0 / n, false); d.y1 -= plan.h; }
  d.yAxis(s, F.axis(s.step), { title: d.yName(f) });
  const a = val[0], b = val[n - 1], inset = f.time || num ? 0 : (d.x1 - d.x0) / n / 2, X = v => (n === 1 || b === a ? (d.x0 + d.x1) / 2 : d.x0 + inset + (v - a) / (b - a) * (d.x1 - d.x0 - inset * 2));
  const xs = val.map(X), clamp = v => Math.max(s.lo, Math.min(s.hi, v)), draw = spec.smooth ? curve : poly;
  if (f.time) { if (mini) { sc.text(dateLabel(a, f.grain, d.lang), d.x0, d.y1 + fs * 1.4, fs * 0.92, th.ink2); if (n > 1) sc.text(dateLabel(b, f.grain, d.lang), d.x1, d.y1 + fs * 1.4, fs * 0.92, th.ink2, { a: 'end' }); } else d.timeAxis(a, b, f.grain, X); } else if (num) { const q = scale(a, b, mini ? 3 : 7, { zero: false }), wr = formatter(d.col(spec.x), spec, d.lang).axis(q.step); for (const v of q.ticks) if (v >= a && v <= b) sc.text(wr(v), X(v), d.y1 + fs * 1.4, fs * 0.92, th.ink2, { a: 'middle' }); } else d.bandLabels(plan, f.cats.map(c => c.label), xs);
  // Focused line on top.
  const order = f.series.map((_, k) => k).sort((p, q) => (f.series[p].name === spec.focus) - (f.series[q].name === spec.focus));
  for (const k of order) {
    const sr = f.series[k], runs = []; let run = null;
    lay[k].forEach((v, i) => { if (!v) { run = null; return; } if (!run) runs.push((run = [])); run.push(i); });
    for (const r of runs) {
      const top = r.map(i => [xs[i], d.Y(clamp(lay[k][i][1]))]);
      if (area) {
        const base = r.map(i => [xs[i], d.Y(clamp(stack ? lay[k][i][0] : Math.max(s.lo, 0)))]).reverse();
        sc.path(`${draw(top)}L${draw(base).slice(1)}Z`, { fill: sr.color, op: stack ? 0.88 : f.series.length > 1 ? 0.16 : 0.18, s: sr.name });
      }
      if (area && stack) sc.path(draw(top), { stroke: th.bg, sw: 1.5, join: 'round' });
      else if (r.length > 1) sc.path(draw(top), { stroke: sr.color, sw: (mini ? 1.6 : 2.4) * (sr.name === spec.focus ? 1.35 : 1), cap: 'round', join: 'round', s: sr.name });
      if (!stack && (r.length === 1 || (!mini && (spec.dots === true || (spec.dots !== false && n <= 14 && f.series.length <= 4))))) for (const q of top) sc.circle(q[0], q[1], mini ? 2 : 4, sr.color, { stroke: th.bg, sw: 2, s: sr.name });
    }
    const e = ends.find(x => x.k === k);
    if (e && !mini && !stack && n > 14) sc.circle(xs[e.i], d.Y(clamp(e.v)), 4.2, sr.color, { stroke: th.bg, sw: 2, s: sr.name });
    if (e && direct) sc.text(fit(sr.name, size, rw - fs * 0.6, sr.name === spec.focus), d.x1 - (inset || 0) + fs * 0.7, d.Y(clamp(e.v)) + size * 0.35, size, sr.name === spec.focus || !spec.focus ? th.ink : th.ink2, { b: sr.name === spec.focus ? 1 : 0, leg: sr.name, s: sr.name });
    if (!mini && !stack && (spec.labels === true && n <= 40 && f.series.length <= 4)) lay[k].forEach((v, i) => { if (v) sc.text(F.short(v[1]), xs[i], d.Y(clamp(v[1])) - fs * 0.7, fs * 0.88, th.ink, { a: 'middle' }); });
    else if (!mini && spec.labels !== false && f.series.length === 1 && e) {
      // One line: name its last value and its peak.
      const peak = sr.v.reduce((m, v, i) => (v !== null && (m < 0 || v > sr.v[m]) ? i : m), -1), put = i => { const txt = F.short(sr.v[i]), w = tw(txt, size, true) / 2; sc.text(txt, Math.max(d.x0 + w, Math.min(d.w - d.pad - w, xs[i])), d.Y(clamp(sr.v[i])) - fs * 0.75, size, th.ink, { a: 'middle', b: 1 }); };
      if (n <= 60) put(e.i); if (peak >= 0 && (n > 60 || Math.abs(xs[peak] - xs[e.i]) > fs * 6)) { sc.circle(xs[peak], d.Y(clamp(sr.v[peak])), 4.2, sr.color, { stroke: th.bg, sw: 2 }); put(peak); }
    }
  }
  d.goal(goal, F);
  if (!mini) for (let i = 0; i < n; i++) {
    const l = i ? (xs[i - 1] + xs[i]) / 2 : d.x0, r = i < n - 1 ? (xs[i] + xs[i + 1]) / 2 : d.x1;
    const list = f.series.map(sr => [sr.name, tipF.full(sr.v[i]) + (full && tot[i] ? ` (${F.short(sr.v[i] / tot[i] * 100)})` : ''), sr.color, sr.v[i]]).filter(q => q[3] !== null);
    if (list.length > 1) list.sort((p, q) => q[3] - p[3]);
    sc.rect(l, d.y0, Math.max(0.5, r - l), d.y1 - d.y0, 'none', { hit: true, cross: [xs[i], d.y0, d.y1], tip: { t: f.cats[i].label, r: list.map(q => q.slice(0, 3)) } });
  }
  d.f = f;
  return sc;
}

// ─── Columns and lines together ───────────────────────────────────────────────

/** Which of the value columns are drawn as lines: the chosen ones, otherwise the last. */
export const lineCols = spec => { const l = (spec.line || []).filter(i => spec.y.includes(i)); return l.length || spec.line ? l : spec.y.slice(-1); };

function combo(d) {
  const { spec, sc, th, fs, mini } = d, asLine = lineCols(spec), base = { ...spec, s: null, swap: false }, yb = spec.y.filter(i => !asLine.includes(i));
  if (spec.y.length < 2) return d.empty(d.T('This chart needs two columns with numbers.'));
  // Two frames, because an amount is added up while a rate or a temperature is averaged.
  const f = frame(d.p, { ...base, y: yb.length ? yb : asLine }, d.lang, d.T, { band: true });
  const g = frame(d.p, { ...base, y: asLine, sort: 'data', limit: 0 }, d.lang, d.T, { band: true });
  const max = Math.floor(d.w / (mini ? 5 : 9));
  if (f.cats.length > max) { f.hidden = (f.hidden || 0) + f.cats.length - max; f.cats = f.cats.slice(0, max); for (const s of f.series) s.v = s.v.slice(0, max); }
  if (!f.cats.length) return d.empty(d.T('No values to draw. Choose another column.'));
  const at = new Map(g.cats.map((c, i) => [c.k, i])), B = yb.length ? f.series : [], L = asLine.length ? g.series.map(s => ({ ...s, v: f.cats.map(c => (at.has(c.k) ? s.v[at.get(c.k)] : null)) })) : [];
  const order = [...B, ...L].sort((a, b) => spec.y.indexOf(a.k) - spec.y.indexOf(b.k));
  order.forEach((s, i) => { s.color = d.color(s.name, i); });
  const span = l => { const v = l.flatMap(s => s.v).filter(x => x !== null); return v.length ? [Math.min(0, minOf(v)), Math.max(0, maxOf(v))] : [0, 1]; };
  const [lo1, hi1] = span(B.length ? B : L), [lo2, hi2] = span(L), big = Math.max(hi1, -lo1), small = Math.max(hi2, -lo2), c1 = f.col || {}, c2 = g.col || {};
  const right = B.length && L.length && (spec.right ?? (c1.unit !== c2.unit || c1.currency !== c2.currency || !!c1.fraction !== !!c2.fraction || big > small * 4 || small > big * 4));
  const goal = goalOf(d, f.col), lo = Math.min(right || !L.length ? lo1 : Math.min(lo1, lo2), goal ?? 0), hi = Math.max(right || !L.length ? hi1 : Math.max(hi1, hi2), goal ?? 0);
  const F = d.fmt(f.col), G = d.fmt(right ? g.col : L.length && !B.length ? g.col : f.col), G2 = d.fmt(g.col);
  d.frame({ legend: order.map(s => ({ name: s.name, color: s.color, line: L.includes(s) })) });
  const s = scale(lo, hi, mini ? 3 : 5, { zero: true, min: spec.min ?? null, max: spec.max ?? null }), names = l => (l.length === 1 ? l[0].name : ''), size = fs * 0.92;
  const plan = d.bandPlan(f.cats.map(c => c.label), (d.x1 - d.x0 - fs * (right ? 6 : 3)) / f.cats.length, f.time);
  let s2 = s;
  if (right) {
    // The same number of steps on both sides, so one set of grid lines serves both.
    const n = Math.max(1, s.ticks.length - 1), under = s.ticks.filter(v => v < 0).length, need = Math.max(hi2 / Math.max(1, n - under), under ? -lo2 / under : lo2 < 0 ? Infinity : 0);
    if (Number.isFinite(need) && need > 0 && spec.min === undefined && spec.max === undefined) { const st = niceStep(need, 1); s2 = { lo: -under * st, hi: (n - under) * st, step: st, ticks: s.ticks.map((_, i) => +((i - under) * st).toPrecision(12)) }; } else s2 = scale(lo2, hi2, mini ? 3 : 5);
  }
  if (spec.labels === true) d.y0 += fs * 0.9;
  d.y1 -= plan.h;
  if (plan.mode === 'slant') d.x0 += Math.max(0, Math.min(fs * 3, plan.w * 0.7 - (d.x1 - d.x0) / f.cats.length));
  const top = d.y0, wr2 = G2.axis(s2.step);
  if (right) {
    const title = names(L);
    if (title && !mini) sc.text(fit(title, size, (d.x1 - d.x0) * 0.45), d.x1, top + size * 0.4, size, L.length === 1 ? L[0].color : th.ink2, { a: 'end' });
    d.x1 -= maxOf(s2.ticks.map(v => tw(wr2(v), size))) + fs * 0.7;
  }
  d.yAxis(s, F.axis(s.step), { title: spec.yTitle || names(B) || (right ? ' ' : '') });
  const Y2 = v => d.y1 - (Math.max(s2.lo, Math.min(s2.hi, v)) - s2.lo) / (s2.hi - s2.lo) * (d.y1 - d.y0);
  if (right) for (const v of s2.ticks) sc.text(wr2(v), d.x1 + fs * 0.6, Y2(v) + size * 0.35, size, th.ink2);
  const n = f.cats.length, slot = (d.x1 - d.x0) / n, m = B.length || 1, bw = Math.min(slot * 0.66, (mini ? 34 : fs * 5.4) * Math.sqrt(m) ** 1.3), one = bw / m, xs = f.cats.map((_, i) => d.x0 + slot * (i + 0.5)), clamp = v => Math.max(s.lo, Math.min(s.hi, v)), r = mini ? Math.min(2, th.radius) : th.radius;
  B.forEach((sr, k) => sr.v.forEach((v, i) => {
    if (v === null) return;
    const ya = d.Y(clamp(Math.max(0, v))), yb2 = d.Y(clamp(Math.min(0, v)));
    sc.rect(xs[i] - bw / 2 + one * k, ya, one - (m > 1 ? 1.5 : 0), Math.max(v ? 1 : 0, yb2 - ya), sr.color, { r: v >= 0 ? [r, r, 0, 0] : [0, 0, r, r], s: sr.name });
    if (spec.labels === true && !mini && tw(F.short(v), size) < one + 6) sc.text(F.short(v), xs[i] - bw / 2 + one * (k + 0.5), v >= 0 ? ya - size * 0.45 : yb2 + size * 1.15, size, th.ink, { a: 'middle' });
  }));
  if (s.lo < 0) sc.line(d.x0, d.Y(0), d.x1, d.Y(0), mix(th.grid, th.ink2, 0.6));
  for (const sr of L) {
    const runs = []; let run = null;
    sr.v.forEach((v, i) => { if (v === null) { run = null; return; } if (!run) runs.push((run = [])); run.push([xs[i], Y2(v)]); });
    const draw = spec.smooth ? curve : poly;
    // A thin edge in the background colour keeps the line apart from the columns.
    for (const q of runs) if (q.length > 1) { if (!spec.clear) sc.path(draw(q), { stroke: th.bg, sw: mini ? 3.4 : 5.6, cap: 'round', join: 'round' }); sc.path(draw(q), { stroke: sr.color, sw: mini ? 1.8 : 2.8, cap: 'round', join: 'round', s: sr.name }); }
    if (spec.dots === true || (spec.dots !== false && n <= 24) || runs.some(q => q.length === 1)) for (const q of runs.flat()) sc.circle(q[0], q[1], mini ? 2 : 4.4, sr.color, { stroke: th.bg, sw: mini ? 1 : 2, s: sr.name });
    if (spec.labels === true && !mini && n <= 24) sr.v.forEach((v, i) => { if (v !== null) sc.text(G.short(v), xs[i], Y2(v) - fs * 0.75, fs * 0.88, sr.color, { a: 'middle', b: 1 }); });
  }
  d.goal(goal, F);
  if (!mini) f.cats.forEach((c, i) => sc.rect(d.x0 + slot * i, d.y0, slot, d.y1 - d.y0, 'none', { hit: true, tip: { t: c.label, r: order.map(q => [q.name, (L.includes(q) ? G2 : F).full(q.v[i]), q.color]) } }));
  d.bandLabels(plan, f.cats.map(c => c.label), xs);
  if (f.hidden) d.note(d.T('{n} smaller entries are not shown.', { n: f.hidden }));
  sc.right = !!right;
  d.f = { ...f, series: order };
  return sc;
}

// ─── Radar ────────────────────────────────────────────────────────────────────

function radar(d) {
  const { spec, sc, th, fs, mini } = d, f = frame(d.p, { ...spec, sort: spec.sort || 'data' }, d.lang, d.T, { maxSeries: 6 });
  if (f.cats.length < 3 || f.cats.length > 24) return d.empty(d.T('A radar needs between 3 and 24 corners.'));
  f.series.forEach((s, i) => { s.color = d.color(s.name, i, s.other); });
  const single = f.series.length === 1, all = f.series.flatMap(s => s.v).filter(v => v !== null), F = d.fmt(f.col);
  if (!all.length) return d.empty(d.T('No values to draw. Choose another column.'));
  d.frame({ legend: single ? null : f.series.map(s => ({ name: s.name, color: s.color })) });
  const s = scale(minOf(all), maxOf(all), 4, { zero: true, min: spec.min ?? null, max: spec.max ?? null }), n = f.cats.length, size = mini ? 9 : fs;
  const lab = f.cats.map(c => wrap(c.label, size, (d.x1 - d.x0) * 0.24, 2)), side = maxOf(lab.flat().map(l => tw(l, size))) + size;
  const R = Math.max(20, Math.min((d.y1 - d.y0) / 2 - size * 1.8, (d.x1 - d.x0) / 2 - side)), cx = (d.x0 + d.x1) / 2, cy = (d.y0 + d.y1) / 2;
  const at = (i, v) => { const a = i / n * Math.PI * 2, q = (Math.max(s.lo, Math.min(s.hi, v)) - s.lo) / (s.hi - s.lo) * R; return [cx + q * Math.sin(a), cy - q * Math.cos(a)]; };
  if (spec.grid !== false) for (const v of s.ticks) if (v > s.lo) sc.path(`${poly(f.cats.map((_, i) => at(i, v)))}Z`, { stroke: th.grid, sw: 1 });
  f.cats.forEach((_, i) => { const [x, y] = at(i, s.hi); sc.line(cx, cy, x, y, th.grid); });
  f.cats.forEach((c, i) => {
    const a = i / n * Math.PI * 2, x = cx + (R + size * 0.7) * Math.sin(a), y = cy - (R + size * 0.7) * Math.cos(a), h = lab[i].length * size * 1.15, mid = Math.abs(Math.sin(a)) < 0.08;
    lab[i].forEach((l, k) => sc.text(l, x, (mid ? (Math.cos(a) > 0 ? y - h + size : y + size * 0.8) : y - h / 2 + size * 0.85) + k * size * 1.15, size, th.ink, { a: mid ? 'middle' : Math.sin(a) > 0 ? 'start' : 'end' }));
  });
  const line = [...f.series].sort((a, b) => (a.name === spec.focus) - (b.name === spec.focus));
  for (const sr of line) {
    const pts = sr.v.map((v, i) => (v === null ? null : at(i, v))), path = poly(pts.filter(Boolean));
    sc.path(`${path}Z`, { fill: sr.color, op: f.series.length > 3 ? 0.08 : 0.16, s: sr.name });
    sc.path(`${path}Z`, { stroke: sr.color, sw: mini ? 1.6 : 2.6, join: 'round', s: sr.name });
    pts.forEach((q, i) => { if (q) sc.circle(q[0], q[1], mini ? 1.8 : 4.4, sr.color, { stroke: th.bg, sw: mini ? 0.6 : 2, s: sr.name, tip: { t: f.cats[i].label, r: f.series.map(o => [o.name, F.full(o.v[i]), o.color]) } }); });
    if (spec.labels === true && !mini) sr.v.forEach((v, i) => { if (v !== null) { const a = i / n * Math.PI * 2, q = at(i, v); sc.text(F.short(v), q[0] + fs * 0.9 * Math.sin(a), q[1] - fs * 0.9 * Math.cos(a) + fs * 0.3, fs * 0.85, th.ink, { a: 'middle' }); } });
  }
  if (spec.grid !== false && !mini) { const wr = F.axis(s.step); for (const v of s.ticks) if (v > s.lo) sc.text(wr(v), cx - fs * 0.35, at(0, v)[1] + fs * 0.95, fs * 0.8, th.ink2, { a: 'end' }); }
  d.f = f;
  return sc;
}

// ─── Parts of a whole ─────────────────────────────────────────────────────────

function parts(d, max = 7) {
  const { spec } = d, f = frame(d.p, { ...spec, s: null, y: (spec.y || []).slice(0, spec.swap ? 99 : 1), limit: spec.limit || max }, d.lang, d.T, { maxSeries: 99 });
  const v = f.cats.map((_, i) => f.total(i)), list = f.cats.map((c, i) => ({ ...c, v: v[i] })).filter(c => c.v > 0);
  if (v.some(x => x < 0)) d.note(d.T('Negative values cannot be shown as parts of a whole.'));
  list.total = sum(list.map(c => c.v)); d.f = f;
  return list;
}
function pie(d) {
  const { spec, sc, th, fs, mini } = d, l = parts(d);
  if (!l.length) return d.empty(d.T('No values to draw. Choose another column.'));
  l.forEach((c, i) => { c.color = d.color(c.label, i, c.other); });
  const F = d.fmt(d.f.col), P = formatter(null, spec, d.lang, { share: true }), pct = c => P.short(c.v / l.total * 100), isPct = d.f.col?.unit === '%' || d.f.col?.fraction;
  d.frame({ legend: (spec.legend || 'auto') === 'auto' ? null : l.map(c => ({ name: c.label, color: c.color })) });
  const out = (spec.legend || 'auto') === 'auto' && !mini, W = d.x1 - d.x0, H = d.y1 - d.y0;
  const side = out ? Math.min(W * 0.3, maxOf(l.map(c => tw(c.label, fs))) + fs * 1.8) : 0, R = Math.min(H / 2 - (out ? fs * 0.8 : 0), W / 2 - side), cx = (d.x0 + d.x1) / 2, cy = (d.y0 + d.y1) / 2, r0 = spec.hole === 0 ? 0 : R * (spec.hole ?? 0.6);
  let a = 0; const tags = [];
  for (const c of l) {
    const b = a + c.v / l.total * Math.PI * 2;
    sc.path(ringPath(cx, cy, r0, R, a, b), { fill: c.color, stroke: l.length > 1 ? th.bg : undefined, sw: mini ? 1 : 2, join: 'round', s: c.label, tip: { t: c.label, r: [[d.f.col ? colName(d.f.col, d.T) : d.T('Number of rows'), isPct ? pct(c) : `${F.full(c.v)} (${pct(c)})`, c.color]] } });
    const m = (a + b) / 2, share = c.v / l.total, size = fs * 0.98, rr = r0 ? (r0 + R) / 2 : R * 0.68;
    if (!mini && spec.labels !== false && tw(pct(c), size, true) < (R - (r0 || R * 0.3)) * 0.95 && share * Math.PI * 2 * rr > size * 1.7) sc.text(pct(c), cx + rr * Math.sin(m), cy - rr * Math.cos(m) + size * 0.35, size, inkOn(c.color), { a: 'middle', b: 1 }); else c.tail = true;
    tags.push({ c, m }); a = b;
  }
  if (out) {
    // Names beside the ring, pushed apart where they would touch.
    for (const right of [true, false]) {
      const lh = fs * 1.35, side = tags.filter(q => (q.m < Math.PI) === right), room4 = Math.max(1, Math.floor((d.y1 - d.y0) / lh)), least = side.map(q => q.c.v).sort((p, q) => q - p)[room4 - 1] ?? 0;
      const set = side.filter(q => q.c.v >= least).slice(0, room4).map(q => ({ ...q, y: cy - (R + fs * 0.9) * Math.cos(q.m) })).sort((p, q) => p.y - q.y);
      set.forEach((q, i) => { if (i) q.y = Math.max(q.y, set[i - 1].y + lh); });
      const over = set.length ? set.at(-1).y - (d.y1 - fs * 0.3) : 0;
      if (over > 0) for (let i = set.length - 1; i >= 0; i--) set[i].y = Math.min(set[i].y, i === set.length - 1 ? d.y1 - fs * 0.3 : set[i + 1].y - lh);
      for (const q of set) {
        const sx = right ? 1 : -1, ex = cx + R * Math.sin(q.m), ey = cy - R * Math.cos(q.m), kx = cx + (R + fs * 0.9) * Math.sin(q.m), x = right ? Math.max(kx, cx + Math.sqrt(Math.max(0, (R + fs * 0.7) ** 2 - (q.y - cy) ** 2))) : Math.min(kx, cx - Math.sqrt(Math.max(0, (R + fs * 0.7) ** 2 - (q.y - cy) ** 2)));
        sc.path(poly([[ex, ey], [x, q.y]]), { stroke: th.other, sw: 1 });
        const tail = q.c.tail && spec.labels !== false ? ` ${pct(q.c)}` : '', room = (right ? d.x1 - x : x - d.x0) - fs * 0.6;
        sc.text(fit(q.c.label, fs, Math.max(fs * 3, room - tw(tail, fs))) + tail, x + sx * fs * 0.45, q.y + fs * 0.35, fs, th.ink, { a: right ? 'start' : 'end', s: q.c.label, leg: q.c.label });
      }
    }
    if (r0 > fs * 3.6 && !isPct) { const big = F.short(l.total), size = Math.min(fs * 2.3, r0 * 1.4 / tw(big, 1, true)); sc.text(big, cx, cy + size * 0.2, size, th.ink, { a: 'middle', b: 1 }); sc.text(d.T(d.f.agg === 'sum' || d.f.agg === 'count' ? 'Total' : 'Sum'), cx, cy + size * 0.2 + fs * 1.5, fs, th.ink2, { a: 'middle' }); }
  }
  return sc;
}

function squarify(items, x, y, w, h, put) {
  const total = sum(items.map(i => i.v)); if (!total || w <= 0 || h <= 0) return;
  const k = w * h / total; let i = 0;
  while (i < items.length) {
    const side = Math.min(w, h); let row = [items[i]], s = items[i].v * k, j = i + 1;
    const worst = (r, t) => { let mx = 0, mn = Infinity; for (const q of r) { mx = Math.max(mx, q.v * k); mn = Math.min(mn, q.v * k); } return Math.max(side * side * mx / (t * t), t * t / (side * side * mn)); };
    while (j < items.length && worst([...row, items[j]], s + items[j].v * k) <= worst(row, s)) { row.push(items[j]); s += items[j].v * k; j++; }
    const t = s / side; let o = 0;
    for (const q of row) { const l = q.v * k / t; if (w >= h) put(q, x, y + o, t, l); else put(q, x + o, y, l, t); o += l; }
    if (w >= h) { x += t; w -= t; } else { y += t; h -= t; }
    i = j;
  }
}
function treemap(d) {
  const { spec, sc, th, fs, mini } = d, G = d.col(spec.s), f = frame(d.p, { ...spec, s: G ? spec.s : null, y: (spec.y || []).slice(0, 1), sort: 'down' }, d.lang, d.T, { maxSeries: G ? 8 : 99 });
  d.f = f;
  const F = d.fmt(f.col), P = formatter(null, spec, d.lang, { share: true });
  let groups = f.series.map((s, i) => ({ name: s.name, color: d.color(s.name, i, s.other), kids: f.cats.map((c, j) => ({ name: c.label, v: s.v[j] || 0 })).filter(c => c.v > 0).sort((a, b) => b.v - a.v) })).filter(g => g.kids.length);
  for (const g of groups) g.v = sum(g.kids.map(c => c.v));
  const total = sum(groups.map(g => g.v));
  if (!total) return d.empty(d.T('No values to draw. Choose another column.'));
  groups.sort((a, b) => b.v - a.v);
  d.frame();
  const single = !G, r = Math.min(th.radius, 6), top = single ? th.ramp : null;
  const leaf = (c, x, y, w, h, color, group) => {
    const g = 1; x += g; y += g; w -= g * 2; h -= g * 2; if (w <= 0.5 || h <= 0.5) return;
    sc.rect(x, y, w, h, color, { r, s: group, tip: { t: group && !single ? `${group}: ${c.name}` : c.name, r: [[f.col ? colName(f.col, d.T) : d.T('Number of rows'), `${F.full(c.v)} (${P.short(c.v / total * 100)})`, color]] } });
    const size = mini ? 9 : Math.max(fs * 0.85, Math.min(fs * 1.5, Math.sqrt(w * h) / 8)), ink = inkOn(color), p = size * 0.55;
    if (h > size * 1.5 && w > size * 2.6) { const ls = wrap(c.name, size, w - p * 2, h > size * 3.8 ? 2 : 1, true); if (ls[0]?.length > 2 || ls[0] === c.name) { ls.forEach((t, i) => sc.text(t, x + p, y + size * 1.25 + i * size * 1.15, size, ink, { b: 1 })); const vy = y + size * (1.3 + ls.length * 1.17); if (!mini && spec.labels !== false && vy < y + h - 3) { const tx = F.short(c.v); if (tw(tx, size * 0.92) < w - p * 2) sc.text(tx, x + p, vy, size * 0.92, ink); } } }
  };
  if (single) { const k = groups[0].kids, m = k[0].v; squarify(k, d.x0, d.y0, d.x1 - d.x0, d.y1 - d.y0, (c, x, y, w, h) => leaf(c, x, y, w, h, spec.colors?.[c.name] || (spec.focus ? (spec.focus === c.name ? th.pal[0] : th.mute) : top(0.25 + 0.6 * c.v / m)), '')); } else squarify(groups, d.x0, d.y0, d.x1 - d.x0, d.y1 - d.y0, (q, x, y, w, h) => {
    const head = mini ? 0 : fs * 1.6, cap = !mini && h > head * 2 && w > fs * 4;
    if (cap) sc.text(fit(`${q.name}  ${F.short(q.v)}`, fs, w - 6, true), x + 2, y + fs * 1.1, fs, th.ink, { b: 1, s: q.name, leg: q.name });
    const inner = q.kids, m = inner[0].v;
    squarify(inner, x, y + (cap ? head : 0), w - 3, h - (cap ? head : 0) - 3, (c, a, b, e, g) => leaf(c, a, b, e, g, mix(q.color, th.bg, 0.32 * (1 - c.v / m)), q.name));
  });
  return sc;
}

// ─── Grids ────────────────────────────────────────────────────────────────────

function rampKey(d, lo, hi, paint, write, y) {
  const { sc, th, fs } = d, w = Math.min(190, (d.x1 - d.x0) * 0.35), n = 24, x = d.x1 - w, a = write(lo), b = write(hi);
  for (let i = 0; i < n; i++) sc.rect(x + w / n * i, y, w / n + 0.6, fs * 0.7, paint(lo + (hi - lo) * (i + 0.5) / n));
  sc.text(a, x - fs * 0.5, y + fs * 0.72, fs * 0.9, th.ink2, { a: 'end' });
  sc.text(b, x + w, y + fs * 1.8, fs * 0.9, th.ink2, { a: 'end' });
}
function heatmap(d) {
  const { spec, sc, th, fs, mini } = d;
  const f = frame(d.p, { ...spec, sort: spec.sort || 'data' }, d.lang, d.T, { band: true, maxSeries: 60 });
  if (!f.cats.length || !f.series.length) return d.empty(d.T('No values to draw. Choose another column.'));
  d.f = f;
  const all = f.series.flatMap(s => s.v).filter(v => v !== null), lo = all.reduce((a, b) => Math.min(a, b), Infinity), hi = all.reduce((a, b) => Math.max(a, b), -Infinity), F = d.fmt(f.col);
  d.frame();
  const div = lo < 0 && hi > 0, m = Math.max(-lo, hi), paint = v => (div ? th.diverge(v / m) : th.ramp(hi === lo ? 0.5 : (v - lo) / (hi - lo)));
  if (!mini) { rampKey(d, div ? -m : lo, div ? m : hi, paint, F.short, d.y0 - fs * 0.2); d.y0 += fs * 2.5; }
  const size = fs * (f.series.length > 26 ? 0.8 : 0.95), lw = Math.min(maxOf(f.series.map(s => tw(s.name, size))), (d.x1 - d.x0) * 0.3) + fs * 0.7;
  d.x0 += lw;
  const n = f.cats.length, slot = (d.x1 - d.x0) / n, plan = d.bandPlan(f.cats.map(c => c.label), slot, f.time);
  d.y1 -= plan.h;
  const rh = Math.min((d.y1 - d.y0) / f.series.length, Math.max(slot * 1.4, fs * 3.2)); d.y1 = d.y0 + rh * f.series.length;
  const gap = Math.min(2, slot * 0.08), show = !mini && spec.labels !== false && maxOf(all.map(v => tw(F.short(v), fs * 0.88))) < slot - 6 && rh > fs * 1.3;
  f.series.forEach((s, k) => {
    const y = d.y0 + rh * k, every = Math.ceil(size * 1.05 / rh);
    if (k % every === 0) sc.text(fit(s.name, size, lw - fs * 0.6), d.x0 - fs * 0.5, y + rh / 2 + size * 0.35, size, th.ink, { a: 'end' });
    s.v.forEach((v, i) => {
      const c = v === null ? th.soft : paint(v);
      sc.rect(d.x0 + slot * i, y, slot - gap, rh - gap, c, { r: Math.min(th.radius, 3), tip: { t: `${s.name}, ${f.cats[i].label}`, r: [[f.col ? colName(f.col, d.T) : d.T('Number of rows'), F.full(v), c]] } });
      if (show && v !== null) sc.text(F.short(v), d.x0 + slot * (i + 0.5) - gap / 2, y + rh / 2 + fs * 0.3, fs * 0.88, inkOn(c), { a: 'middle' });
    });
  });
  d.bandLabels(plan, f.cats.map(c => c.label), f.cats.map((_, i) => d.x0 + slot * (i + 0.5)));
  return sc;
}
function calendar(d) {
  const { spec, sc, th, fs, mini, lang } = d, f = frame(d.p, { ...spec, s: null, y: (spec.y || []).slice(0, 1), bucket: 'day' }, lang, d.T, {});
  if (!f.cats.length || !f.time) return d.empty(d.T('This chart needs a column with days.'));
  d.f = f;
  const v = new Map(f.cats.map((c, i) => [c.t, f.series[0].v[i]])), all = [...v.values()].filter(x => x !== null), lo = Math.min(0, minOf(all)) < 0 ? minOf(all) : minOf(all), hi = maxOf(all), F = d.fmt(f.col), paint = x => th.ramp(hi === lo ? 0.6 : (x - lo) / (hi - lo));
  let y0 = new Date(f.cats[0].t).getUTCFullYear(); const y1 = new Date(f.cats.at(-1).t).getUTCFullYear();
  if (y1 - y0 > 5) { d.note(d.T('Only the last six years are shown.')); y0 = y1 - 5; }
  d.frame();
  if (!mini) { rampKey(d, lo, hi, paint, F.short, d.y0 - fs * 0.2); d.y0 += fs * 2.4; }
  const years = y1 - y0 + 1, lw = mini ? 0 : fs * 2.6, one = (d.y1 - d.y0) / years, cell = Math.min((d.x1 - d.x0 - lw) / 53.2, (one - fs * 2) / 7), g = Math.max(0.6, cell * 0.12);
  const H = cell * 7 + fs * 2; let y = d.y0 + Math.max(0, (d.y1 - d.y0 - H * years) / 2 * 0.5);
  for (let yr = y0; yr <= y1; yr++) {
    const first = Date.UTC(yr, 0, 1), base = floorDate(first, 'week'), x0 = d.x0 + lw, top = y + fs * 1.5;
    if (!mini) { sc.text(yr, d.x0, top - fs * 0.45, fs, th.ink, { b: 1 }); for (const k of [0, 2, 4]) sc.text(dateText(Date.UTC(2023, 0, 2 + k), { weekday: 'short' }, lang), x0 - fs * 0.5, top + cell * (k + 0.5) + fs * 0.28, Math.min(fs * 0.8, cell * 1.1), th.ink2, { a: 'end' }); }
    for (let t = first; t < Date.UTC(yr + 1, 0, 1); t += DAY) {
      const w = Math.floor((t - base) / (7 * DAY)), k = (new Date(t).getUTCDay() + 6) % 7, x = v.get(t);
      sc.rect(x0 + w * cell, top + k * cell, cell - g, cell - g, x === undefined || x === null ? th.soft : paint(x), { r: Math.min(cell * 0.2, th.radius), ...(x === undefined ? {} : { tip: { t: dateText(t, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }, lang), r: [[f.col ? colName(f.col, d.T) : d.T('Number of rows'), F.full(x), paint(x)]] } }) });
      if (!mini && new Date(t).getUTCDate() === 1) sc.text(dateText(t, { month: 'short' }, lang), x0 + (w + (k ? 1 : 0)) * cell, top - fs * 0.45, fs * 0.85, th.ink2);
    }
    y += H;
  }
  return sc;
}

// ─── Distributions ────────────────────────────────────────────────────────────

function numbers(d, i) { const c = d.col(i); return c?.type === 'number' ? d.p.keep.map(k => c.values[k]).filter(v => v !== null) : []; }
function histogram(d) {
  const { spec, sc, th, fs, mini } = d, c = d.col(spec.y?.[0]), v = numbers(d, spec.y?.[0]).sort((a, b) => a - b);
  if (v.length < 2) return d.empty(d.T('This chart needs a column with numbers.'));
  const iqr = quantile(v, 0.75) - quantile(v, 0.25), span = v.at(-1) - v[0] || 1;
  const want = spec.bins || Math.max(5, Math.min(40, Math.round(iqr ? span / (2 * iqr / Math.cbrt(v.length)) : Math.sqrt(v.length)))), step = c.int && span / want < 1 ? 1 : niceStep(span, want);
  const lo = Math.floor(v[0] / step + 1e-9) * step, n = Math.max(1, Math.floor((v.at(-1) - lo) / step + 1e-9) + 1), bins = new Array(n).fill(0);
  for (const x of v) bins[Math.min(n - 1, Math.floor((x - lo) / step + 1e-9))]++;
  const F = d.fmt(c), N = formatter(null, spec, d.lang, { count: true });
  d.frame({ right: mini ? 8 : fs });
  d.y1 -= fs * (mini ? 1.7 : 3.4);
  const s = scale(0, maxOf(bins), mini ? 3 : 5); if (s.step < 1) { s.step = 1; s.ticks = s.ticks.filter(Number.isInteger); }
  d.yAxis(s, N.axis(s.step), { title: spec.yTitle || d.T('Number of values') });
  const bw = (d.x1 - d.x0) / n, X = x => d.x0 + (x - lo) / (step * n) * (d.x1 - d.x0), wr = F.axis(step), r = th.radius, whole = c.int && step === 1;
  bins.forEach((b, i) => { const a = lo + step * i, e = a + step; const label = whole ? F.full(a) : `${F.full(+a.toPrecision(12))} – ${F.full(+e.toPrecision(12))}`; sc.rect(d.x0 + bw * i + 0.75, d.Y(b), bw - 1.5, d.y1 - d.Y(b), th.pal[0], { r: [r, r, 0, 0].map(q => Math.min(q, bw / 4)), tip: { t: label, r: [[d.T('Number of values'), N.full(b), th.pal[0]]] } }); if (spec.labels === true && b && bw > fs * 2) sc.text(b, d.x0 + bw * (i + 0.5), d.Y(b) - fs * 0.4, fs * 0.9, th.ink, { a: 'middle' }); });
  const every = Math.max(1, Math.ceil((Math.max(tw(wr(lo), fs * 0.92), tw(wr(lo + step * n), fs * 0.92)) + fs) / bw));
  for (let i = 0; i < n + (whole ? 0 : 1); i += every) sc.text(wr(+(lo + step * i).toPrecision(12)), whole ? d.x0 + bw * (i + 0.5) : X(lo + step * i), d.y1 + fs * 1.4, fs * 0.92, th.ink2, { a: 'middle' });
  if (!mini) {
    sc.text(fit(spec.xTitle || d.name(c), fs, d.x1 - d.x0), (d.x0 + d.x1) / 2, d.y1 + fs * 3, fs, th.ink2, { a: 'middle', edit: 'xTitle' });
    if (spec.mean !== false) { const q = quantile(v, 0.5), x = whole ? X(q + 0.5) : X(q), txt = `${d.T('Median')} ${F.short(q)}`, right = x + tw(txt, fs) + 10 < d.x1; sc.line(x, d.y0, x, d.y1, th.ink2, 1.5, { dash: '6 4' }); sc.text(txt, x + (right ? 6 : -6), d.y0 + fs * 0.8, fs, th.ink, { a: right ? 'start' : 'end' }); }
  }
  return sc;
}
function box(d) {
  const { spec, sc, th, fs, mini } = d, G = d.col(spec.x), ys = (spec.y || []).map(i => d.col(i)).filter(c => c?.type === 'number');
  if (!ys.length) return d.empty(d.T('This chart needs a column with numbers.'));
  let groups = [];
  if (G && ys.length === 1) { const m = new Map(); for (const k of d.p.keep) { const v = ys[0].values[k], g = G.type === 'date' ? dateLabel(G.values[k], G.grain === 'day' ? 'month' : G.grain, d.lang) : G.values[k]; if (v === null || g === null) continue; if (!m.has(g)) m.set(g, []); m.get(g).push(v); } groups = [...m].map(([k, v]) => ({ k, name: String(k), v })); if (G.ordinal) groups.sort((a, b) => G.ordinal.order.get(a.k) - G.ordinal.order.get(b.k)); } else groups = ys.map(c => ({ name: d.name(c), v: d.p.keep.map(k => c.values[k]).filter(v => v !== null) }));
  for (const g of groups) { g.v.sort((a, b) => a - b); const q = [0.25, 0.5, 0.75].map(x => quantile(g.v, x)), w = (q[2] - q[0]) * 1.5; g.q = q; g.lo = g.v.find(x => x >= q[0] - w); g.hi = [...g.v].reverse().find(x => x <= q[2] + w); g.out = g.v.filter(x => x < g.lo || x > g.hi); }
  if (!groups.length) return d.empty(d.T('No values to draw. Choose another column.'));
  if (!G?.ordinal && G?.type !== 'date' && spec.sort !== 'data') groups.sort((a, b) => b.q[1] - a.q[1]);
  if (groups.length > 24) { d.note(d.T('{n} smaller entries are not shown.', { n: groups.length - 24 })); groups = groups.slice(0, 24); }
  const lo = minOf(groups.map(g => g.v[0])), hi = maxOf(groups.map(g => g.v.at(-1))), c0 = { ...ys[0], min: lo, max: hi }, F = d.fmt(c0), N = formatter(null, spec, d.lang, { count: true });
  d.frame();
  const n = groups.length, plan = d.bandPlan(groups.map(g => g.name), (d.x1 - d.x0 - fs * 3) / n, false); d.y1 -= plan.h;
  const s = scale(lo, hi, mini ? 3 : 6, { zero: spec.zero === true || (spec.zero !== false && lo >= 0 && lo < hi * 0.3), min: spec.min ?? null, max: spec.max ?? null });
  sc.zero = s.lo <= 0;
  d.yAxis(s, F.axis(s.step), { title: spec.yTitle || (ys.length === 1 ? d.name(ys[0]) : '') });
  const slot = (d.x1 - d.x0) / n, bw = Math.min(slot * 0.56, fs * 6), xs = groups.map((_, i) => d.x0 + slot * (i + 0.5));
  groups.forEach((g, i) => {
    const x = xs[i], color = spec.colors?.[g.name] || (spec.focus && spec.focus !== g.name ? th.mute : th.pal[0]), Y = d.Y, tip = { t: `${g.name} (${N.full(g.v.length)})`, r: [[d.T('Largest'), F.full(g.v.at(-1))], [d.T('Upper quarter from'), F.full(g.q[2])], [d.T('Median'), F.full(g.q[1]), color], [d.T('Lower quarter to'), F.full(g.q[0])], [d.T('Smallest'), F.full(g.v[0])]] };
    sc.line(x, Y(g.hi), x, Y(g.q[2]), color, 1.6); sc.line(x, Y(g.q[0]), x, Y(g.lo), color, 1.6);
    for (const e of [g.hi, g.lo]) sc.line(x - bw * 0.22, Y(e), x + bw * 0.22, Y(e), color, 1.6, { cap: 'round' });
    sc.rect(x - bw / 2, Y(g.q[2]), bw, Math.max(1.5, Y(g.q[0]) - Y(g.q[2])), mix(color, th.bg, 0.68), { r: Math.min(th.radius, 5), stroke: color, sw: 1.5 });
    sc.line(x - bw / 2, Y(g.q[1]), x + bw / 2, Y(g.q[1]), th.dark ? th.ink : mix(color, th.ink, 0.35), 3);
    for (const o of g.out.slice(0, 200)) sc.circle(x, Y(o), mini ? 1.4 : 2.8, color, { op: 0.65, tip: { t: g.name, r: [[d.T('Outlier'), F.full(o), color]] } });
    if (!mini && spec.labels !== false && slot > fs * 5) { const t = F.short(g.q[1]); if (bw / 2 + tw(t, fs * 0.95, true) + 8 < slot / 2 + 6) sc.text(t, x + bw / 2 + 6, Y(g.q[1]) + fs * 0.33, fs * 0.95, th.ink, { b: 1 }); }
    if (!mini) sc.rect(x - slot / 2, d.y0, slot, d.y1 - d.y0, 'none', { hit: true, under: true, tip });
  });
  d.bandLabels(plan, groups.map(g => g.name), xs);
  return sc;
}
function scatter(d) {
  const { spec, sc, th, fs, mini } = d, A = d.col(spec.x), B = d.col(spec.y?.[0]), S = d.col(spec.s), Z = d.col(spec.size), L = d.col(spec.label);
  if (A?.type !== 'number' || B?.type !== 'number') return d.empty(d.T('This chart needs two columns with numbers.'));
  const pts = [], groups = new Map();
  for (const k of d.p.keep) { const x = A.values[k], y = B.values[k]; if (x === null || y === null) continue; const g = S ? (S.type === 'date' ? dateLabel(S.values[k], S.grain, d.lang) : String(S.values[k] ?? d.T('(empty)'))) : ''; groups.set(g, (groups.get(g) || 0) + 1); pts.push({ x, y, g, z: Z ? Z.values[k] : null, l: L ? L.values[k] : null }); }
  if (!pts.length) return d.empty(d.T('No values to draw. Choose another column.'));
  const names = [...groups.keys()], big = [...groups].sort((a, b) => b[1] - a[1]).slice(0, 7).map(g => g[0]), color = {};
  let ci = 0; for (const g of names) color[g] = names.length > 8 && !big.includes(g) ? th.other : d.color(g, ci++);
  if (pts.length > 6000) { d.note(d.T('{n} of {m} points are shown.', { n: 6000, m: pts.length })); const st = pts.length / 6000; for (let i = 0; i < 6000; i++) pts[i] = pts[Math.floor(i * st)]; pts.length = 6000; }
  const legend = S ? [...(names.length > 8 ? big : names).map(g => ({ name: g, color: color[g] })), ...(names.length > 8 ? [{ name: d.T('Other'), color: th.other }] : [])] : null;
  d.frame({ legend, right: mini ? 4 : fs * 0.8 });
  const ext = k => pts.reduce((m, p) => [Math.min(m[0], p[k]), Math.max(m[1], p[k])], [Infinity, -Infinity]), ex = ext('x'), ey = ext('y'), nz = (lo, hi) => spec.zero === true || (spec.zero !== false && (lo <= 0 || lo < hi * 0.25));
  const sx = scale(ex[0], ex[1], mini ? 4 : 7, { zero: nz(...ex) }), sy = scale(ey[0], ey[1], mini ? 3 : 6, { zero: nz(...ey), min: spec.min ?? null, max: spec.max ?? null }), FX = formatter(A, spec, d.lang), FY = d.fmt(B), FZ = Z && formatter(Z, spec, d.lang);
  sc.zero = nz(...ey);
  d.y1 -= fs * (mini ? 1.7 : 3.3);
  d.yAxis(sy, FY.axis(sy.step), { title: spec.yTitle || d.name(B) });
  const X = v => d.x0 + (v - sx.lo) / (sx.hi - sx.lo) * (d.x1 - d.x0), wx = FX.axis(sx.step);
  for (const v of sx.ticks) { if (spec.grid !== false) sc.line(X(v), d.y0, X(v), d.y1, th.grid); sc.text(wx(v), X(v), d.y1 + fs * 1.4, fs * 0.92, th.ink2, { a: 'middle' }); }
  if (!mini) sc.text(fit(spec.xTitle || d.name(A), fs, d.x1 - d.x0), d.x1, d.y1 + fs * 2.9, fs * 0.95, th.ink2, { a: 'end', edit: 'xTitle' });
  const zm = Z ? maxOf(pts.map(p => p.z || 0)) : 0, R0 = Math.min(d.w, d.h) * (mini ? 0.07 : 0.06), rad = p => (Z ? Math.max(2, R0 * Math.sqrt(Math.max(0, p.z || 0) / (zm || 1))) : mini ? 2 : pts.length > 800 ? 2.4 : pts.length > 200 ? 3.4 : 4.8);
  if (Z) pts.sort((a, b) => (b.z || 0) - (a.z || 0));
  if (spec.trend && pts.length > 2) { const g = regression(pts.map(p => [p.x, p.y])); if (Number.isFinite(g.k)) { let a = ex[0], b = ex[1]; const y = v => g.k * v + g.d, cl = v => Math.max(sy.lo, Math.min(sy.hi, v)); if (y(a) !== cl(y(a))) a = (cl(y(a)) - g.d) / g.k; if (y(b) !== cl(y(b))) b = (cl(y(b)) - g.d) / g.k; sc.line(X(a), d.Y(y(a)), X(b), d.Y(y(b)), th.ink2, mini ? 1.2 : 2, { dash: '6 4', tip: { t: d.T('Trend line'), r: [['r', formatter({ max: 1, min: -1 }, {}, d.lang).full(+g.r.toFixed(2))]] } }); } }
  for (const p of pts) sc.circle(X(p.x), d.Y(p.y), rad(p), color[p.g], { op: Z ? 0.72 : pts.length > 300 ? 0.55 : 0.82, stroke: th.bg, sw: mini ? 0.5 : 1, s: p.g || undefined, tip: { t: p.l ?? (p.g || d.name(B)), r: [...(p.l && p.g ? [[d.name(S), p.g, color[p.g]]] : []), [d.name(A), FX.full(p.x)], [d.name(B), FY.full(p.y)], ...(Z ? [[d.name(Z), FZ.full(p.z)]] : [])] } });
  // Names where there is room for them.
  if (L && !mini && spec.labels !== false && (pts.length <= 60 || spec.labels === true)) {
    const boxes = pts.map(p => { const r = rad(p); return [X(p.x) - r, d.Y(p.y) - r, X(p.x) + r, d.Y(p.y) + r]; }), size = fs * 0.92;
    pts.forEach((p, i) => { const w = tw(p.l || '', size), x = X(p.x), y = d.Y(p.y), r = rad(p); if (Z && w < r * 1.8 && r > size) { sc.text(p.l, x, y + size * 0.35, size, inkOn(color[p.g]), { a: 'middle' }); return; }
      for (const [bx, by, a] of [[x + r + 4, y + size * 0.35, 'start'], [x, y - r - 4, 'middle'], [x - r - 4, y + size * 0.35, 'end'], [x, y + r + size, 'middle']]) { const l = a === 'start' ? bx : a === 'end' ? bx - w : bx - w / 2, b = [l, by - size, l + w, by + 2]; if (b[0] < d.x0 || b[2] > d.w - 4 || b[1] < d.y0 - size || b[3] > d.y1) continue; if (boxes.some((q, j) => j !== i && b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])) continue; boxes.push(b); sc.text(p.l, bx, by, size, th.ink, { a }); break; } });
  }
  return sc;
}

// ─── Steps and flows ──────────────────────────────────────────────────────────

function waterfall(d) {
  const { spec, sc, th, fs, mini } = d, f = frame(d.p, { ...spec, s: null, sort: spec.sort || 'data', limit: 0, y: (spec.y || []).slice(0, 1) }, d.lang, d.T, { band: true });
  if (!f.cats.length || !f.col) return d.empty(d.T('This chart needs a column with numbers.'));
  d.f = f;
  const steps = []; let run = 0;
  f.cats.forEach((c, i) => { const v = f.series[0].v[i] || 0; steps.push({ label: c.label, a: run, b: run + v, v, first: i === 0 && v > 0 && f.cats.length > 2 }); run += v; });
  if (spec.total !== false) steps.push({ label: d.T('Total'), a: 0, b: run, v: run, sum: true });
  const F = d.fmt({ ...f.col, max: maxOf(steps.map(q => Math.abs(q.b))) }), lo = Math.min(0, minOf(steps.map(q => q.b))), hi = maxOf(steps.map(q => Math.max(q.a, q.b)));
  d.frame({ legend: mini ? null : [{ name: d.T('Increase'), color: th.up }, { name: d.T('Decrease'), color: th.down }] });
  const n = steps.length, plan = d.bandPlan(steps.map(q => q.label), (d.x1 - d.x0 - fs * 3) / n, f.time); d.y1 -= plan.h; d.y0 += mini ? 0 : fs * 0.8;
  const s = scale(lo, hi, mini ? 3 : 5); d.yAxis(s, F.axis(s.step), { title: d.yName(f) });
  const slot = (d.x1 - d.x0) / n, bw = Math.min(slot * 0.72, fs * 6), xs = steps.map((_, i) => d.x0 + slot * (i + 0.5)), r = Math.min(th.radius, 3), sum0 = mix(th.pal[0], th.ink, 0.12);
  steps.forEach((q, i) => {
    const up = q.v >= 0, color = q.sum || q.first ? sum0 : up ? th.up : th.down, y = d.Y(Math.max(q.a, q.b)), h = Math.max(1.5, Math.abs(d.Y(q.a) - d.Y(q.b)));
    if (i < n - 1) sc.line(xs[i] + bw / 2, d.Y(q.b), xs[i + 1] - bw / 2, d.Y(q.b), th.other, 1);
    sc.rect(xs[i] - bw / 2, y, bw, h, color, { r, s: q.sum || q.first ? undefined : d.T(up ? 'Increase' : 'Decrease'), tip: { t: q.label, r: [[q.sum || q.first ? d.name(f.col) : d.T(up ? 'Increase' : 'Decrease'), F.full(q.v), color], ...(q.sum || q.first ? [] : [[d.T('Running total'), F.full(q.b)]])] } });
    if (!mini && spec.labels !== false) { const t = (up && !q.sum && !q.first ? '+' : '') + F.short(q.v); if (tw(t, fs * 0.92) < slot) sc.text(t, xs[i], up ? y - fs * 0.4 : y + h + fs * 1.05, fs * 0.92, th.ink, { a: 'middle', b: q.sum ? 1 : 0 }); }
  });
  if (lo < 0) sc.line(d.x0, d.Y(0), d.x1, d.Y(0), mix(th.grid, th.ink2, 0.6));
  d.bandLabels(plan, steps.map(q => q.label), xs);
  return sc;
}
function funnel(d) {
  const { spec, sc, th, fs, mini } = d, f = frame(d.p, { ...spec, s: null, sort: spec.sort || 'data', limit: 0, y: (spec.y || []).slice(0, 1) }, d.lang, d.T, { band: true });
  const l = f.cats.map((c, i) => ({ label: c.label, v: f.series[0]?.v[i] || 0 })).filter(c => c.v > 0).slice(0, 14);
  if (!l.length) return d.empty(d.T('No values to draw. Choose another column.'));
  d.f = f; d.frame();
  const F = d.fmt(f.col), P = formatter(null, spec, d.lang, { share: true }), m = maxOf(l.map(c => c.v)), lw = Math.min(maxOf(l.map(c => tw(c.label, fs))), (d.x1 - d.x0) * 0.32) + fs, rw = mini ? 0 : tw(P.short(100), fs) + fs * 6;
  const x0 = d.x0 + lw, W = d.x1 - x0 - rw, cx = x0 + W / 2, slot = Math.min((d.y1 - d.y0) / l.length, fs * 7), bh = slot * 0.74, top = d.y0 + (d.y1 - d.y0 - slot * l.length) / 2;
  l.forEach((c, i) => {
    const w = Math.max(2, W * c.v / m), y = top + slot * i, color = spec.colors?.[c.label] || (spec.focus && spec.focus !== c.label ? th.mute : th.ramp(0.86 - 0.5 * i / Math.max(1, l.length - 1))), t = F.short(c.v), keep = i ? c.v / l[i - 1].v * 100 : 100;
    if (i) { const pw = W * l[i - 1].v / m; sc.path(`M${cx - pw / 2} ${y - slot + bh}H${cx + pw / 2}L${cx + w / 2} ${y}H${cx - w / 2}Z`, { fill: mix(color, th.bg, 0.78) }); }
    sc.rect(cx - w / 2, y, w, bh, color, { r: Math.min(4, th.radius), tip: { t: c.label, r: [[f.col ? d.name(f.col) : d.T('Number of rows'), F.full(c.v), color], [d.T('Of the first step'), P.short(c.v / l[0].v * 100)], ...(i ? [[d.T('Of the step before'), P.short(keep)]] : [])] } });
    sc.text(fit(c.label, fs, lw - fs * 0.8), x0 - fs * 0.8, y + bh / 2 + fs * 0.35, fs, th.ink, { a: 'end' });
    if (mini) return;
    const inside = tw(t, fs, true) < w - 10; sc.text(t, inside ? cx : cx + w / 2 + 8, y + bh / 2 + fs * 0.35, fs, inside ? inkOn(color) : th.ink, { a: inside ? 'middle' : 'start', b: 1 });
    if (spec.labels !== false) sc.text(P.short(c.v / l[0].v * 100), d.x1, y + bh / 2 + fs * 0.35, fs, th.ink2, { a: 'end' });
  });
  return sc;
}
function sankey(d) {
  const { spec, sc, th, fs, mini } = d, A = d.col(spec.x), B = d.col(spec.s), V = d.col(spec.y?.[0]);
  if (!A || !B || A.i === B.i) return d.empty(d.T('This chart needs two text columns: from and to.'));
  const links = new Map(), nodes = new Map(), node = k => { if (!nodes.has(k)) nodes.set(k, { k, in: [], out: [], level: 0 }); return nodes.get(k); };
  // Two plain columns can use the same word on both sides without meaning the same place.
  const side = new Set(A.values.filter(v => v !== null)), chain = B.values.some(v => side.has(v)) && spec.chain !== false;
  const tx = (c, k) => (c.type === 'date' ? dateLabel(c.values[k], c.grain, d.lang) : c.values[k] === null ? null : String(c.values[k]));
  for (const k of d.p.keep) { const a = tx(A, k), b = tx(B, k), v = V ? V.values[k] : 1; if (a === null || b === null || !(v > 0)) continue; const id = `${a}\u0000${b}`; links.set(id, (links.get(id) || 0) + v); }
  let list = [...links].map(([id, v]) => { const [a, b] = id.split('\u0000'); return { a: `a${a}`, b: chain ? `a${b}` : `b${b}`, v }; }).sort((x, y) => y.v - x.v);
  if (list.length > 120) { d.note(d.T('{n} smaller entries are not shown.', { n: list.length - 120 })); list = list.slice(0, 120); }
  const reach = (from, to, seen = new Set()) => { if (from === to) return true; if (seen.has(from)) return false; seen.add(from); return (nodes.get(from)?.out || []).some(l => reach(l.b, to, seen)); };
  let loops = 0; const used = [];
  for (const l of list) { if (reach(l.b, l.a)) { loops++; continue; } node(l.a).out.push(l); node(l.b).in.push(l); used.push(l); }
  if (loops) d.note(d.T('{n} flows that lead back in a circle are not shown.', { n: loops }));
  if (!used.length) return d.empty(d.T('No values to draw. Choose another column.'));
  for (let i = 0, ch = true; ch && i < 60; i++) { ch = false; for (const l of used) { const a = nodes.get(l.a), b = nodes.get(l.b); if (b.level < a.level + 1) { b.level = a.level + 1; ch = true; } } }
  const N = [...nodes.values()], depth = maxOf(N.map(q => q.level)); for (const q of N) { q.v = Math.max(sum(q.in.map(l => l.v)), sum(q.out.map(l => l.v))); q.name = q.k.slice(1); if (!q.out.length && q.level < depth && q.in.length) q.end = true; }
  d.frame();
  const cols = Array.from({ length: depth + 1 }, (_, i) => N.filter(q => q.level === i)), most = maxOf(cols.map(c => c.length)), gap = Math.min(mini ? 5 : fs * 1.3, (d.y1 - d.y0) * 0.5 / Math.max(1, most - 1)), k = minOf(cols.map(c => (d.y1 - d.y0 - gap * (c.length - 1)) / sum(c.map(q => q.v)))), nw = mini ? 6 : fs * 1.1;
  const F = d.fmt(V), left = 0, lastW = Math.min((d.x1 - d.x0) * 0.24, maxOf(cols.at(-1).map(q => tw(q.name, fs)))) + (mini ? 0 : fs * 4.6), xw = mini ? d.x1 - d.x0 - nw - 46 : d.x1 - d.x0 - nw - lastW;
  for (const c of cols) { c.sort((a, b) => b.v - a.v); let y = d.y0 + (d.y1 - d.y0 - sum(c.map(q => q.v)) * k - gap * (c.length - 1)) / 2; for (const q of c) { q.y = y; q.h = q.v * k; y += q.h + gap; } }
  // Let every node drift towards its neighbours, then push overlaps apart.
  const settle = c => { c.sort((a, b) => a.y - b.y); let y = d.y0; for (const q of c) { q.y = Math.max(q.y, y); y = q.y + q.h + gap; } y = d.y1; for (let i = c.length - 1; i >= 0; i--) { c[i].y = Math.min(c[i].y, y - c[i].h); y = c[i].y - gap; } };
  for (let it = 0; it < 40; it++) for (const c of it % 2 ? cols : [...cols].reverse()) { for (const q of c) { const set = it % 2 ? q.in.map(l => [nodes.get(l.a), l.v]) : q.out.map(l => [nodes.get(l.b), l.v]); if (set.length) { const w = sum(set.map(x => x[1])), m = sum(set.map(([o, v]) => (o.y + o.h / 2) * v)) / w; q.y += (m - q.h / 2 - q.y) * 0.7; } } settle(c); }
  const X = q => d.x0 + left + (depth ? q.level / depth : 0) * xw;
  let ci = 0; for (const q of [...N].sort((a, b) => a.level - b.level || a.y - b.y)) q.color = d.color(q.name, ci++);
  for (const q of N) { let y = q.y; for (const l of [...q.out].sort((a, b) => nodes.get(a.b).y - nodes.get(b.b).y)) { l.ya = y; y += l.v * k; } y = q.y; for (const l of [...q.in].sort((a, b) => nodes.get(a.a).y - nodes.get(b.a).y)) { l.yb = y; y += l.v * k; } }
  for (const l of used) { const a = nodes.get(l.a), b = nodes.get(l.b), x0 = X(a) + nw, x1 = X(b), m = (x0 + x1) / 2, h = Math.max(1, l.v * k); sc.path(`M${x0} ${l.ya}C${m} ${l.ya} ${m} ${l.yb} ${x1} ${l.yb}V${l.yb + h}C${m} ${l.yb + h} ${m} ${l.ya + h} ${x0} ${l.ya + h}Z`, { fill: a.color, op: 0.38, s: a.name, tip: { t: `${a.name} → ${b.name}`, r: [[V ? d.name(V) : d.T('Number of rows'), F.full(l.v), a.color]] } }); }
  for (const q of N) {
    const x = X(q); sc.rect(x, q.y, nw, Math.max(1.5, q.h), q.color, { r: Math.min(2, th.radius), s: q.name, tip: { t: q.name, r: [[V ? d.name(V) : d.T('Number of rows'), F.full(q.v), q.color]] } });
    if (mini && q.h < 8) continue;
    const size = mini ? 9 : fs, val = mini || spec.labels === false ? '' : `  ${F.short(q.v)}`, room = q.level === depth ? d.x1 - x - nw - 6 : xw / Math.max(1, depth) - nw - 14;
    if (q.h < size * 0.6 && gap < size) continue;
    sc.text(fit(q.name, size, room - tw(val, size)) + val, x + nw + size * 0.5, q.y + q.h / 2 + size * 0.35, size, th.ink);
  }
  return sc;
}
function gantt(d) {
  const { spec, sc, th, fs, mini } = d, A = d.col(spec.start), B = d.col(spec.end), L = d.col(spec.x), S = d.col(spec.s);
  if (A?.type !== 'date' || B?.type !== 'date') return d.empty(d.T('This chart needs a start date and an end date.'));
  let rows = []; const names = [];
  for (const k of d.p.keep) { let a = A.values[k], b = B.values[k]; if (a === null && b === null) continue; a ??= b; b ??= a; if (b < a) [a, b] = [b, a]; const g = S ? String(S.values[k] ?? d.T('(empty)')) : ''; if (!names.includes(g)) names.push(g); rows.push({ a, b: B.grain === 'time' ? b : nextDate(b, B.grain), e: b, l: L ? String(L.values[k] ?? '') : d.T('Row {n}', { n: k + 1 }), g }); }
  if (!rows.length) return d.empty(d.T('No values to draw. Choose another column.'));
  if (spec.sort === 'start') rows.sort((p, q) => p.a - q.a);
  const max = Math.floor((d.h - 110) / (mini ? 7 : 13)); if (rows.length > max) { d.note(d.T('{n} smaller entries are not shown.', { n: rows.length - max })); rows = rows.slice(0, max); }
  const color = Object.fromEntries(names.map((g, i) => [g, d.color(g, i, i > 7)]));
  d.frame({ legend: S ? names.map(g => ({ name: g, color: color[g] })) : null, right: mini ? 0 : fs });
  const size = fs * (rows.length > 24 ? 0.85 : 1), lw = Math.min(maxOf(rows.map(r => tw(r.l, size))), (d.x1 - d.x0) * 0.32); d.x0 += lw + fs * 0.8; d.y1 -= fs * (mini ? 1.6 : 2.8);
  const lo = minOf(rows.map(r => r.a)), hi = maxOf(rows.map(r => r.b)), X = t => d.x0 + (t - lo) / (hi - lo || 1) * (d.x1 - d.x0), slot = Math.min((d.y1 - d.y0) / rows.length, fs * 4.2), bh = Math.min(slot * 0.62, fs * 2.2);
  d.y1 = d.y0 + slot * rows.length;
  rows.forEach((r, i) => { const y = d.y0 + slot * i; if (i % 2 === 0) sc.rect(d.x0, y, d.x1 - d.x0, slot, mix(th.bg, th.soft, 0.55)); });
  if (mini) { sc.text(dateLabel(lo, 'month', d.lang), d.x0, d.y1 + fs * 1.3, 9, th.ink2); sc.text(dateLabel(hi, 'month', d.lang), d.x1, d.y1 + fs * 1.3, 9, th.ink2, { a: 'end' }); } else { d.timeAxis(lo, hi, A.grain, X); }
  rows.forEach((r, i) => {
    const y = d.y0 + slot * i + (slot - bh) / 2, xa = X(r.a), w = Math.max(3, X(r.b) - xa), days = Math.round((r.b - r.a) / DAY), c = color[r.g];
    sc.text(fit(r.l, size, lw), d.x0 - fs * 0.6, y + bh / 2 + size * 0.35, size, th.ink, { a: 'end' });
    const dur = days === 1 ? d.T('1 day') : d.T('{n} days', { n: days });
    sc.rect(xa, y, w, bh, c, { r: Math.min(th.radius, bh / 3), s: r.g || undefined, tip: { t: r.l, r: [...(r.g ? [[d.name(S), r.g, c]] : []), [d.name(A), dateLabel(r.a, A.grain, d.lang)], [d.name(B), dateLabel(r.e, B.grain, d.lang)], [d.T('Duration'), dur]] } });
    if (!mini && spec.labels !== false) { if (tw(dur, size * 0.88) < w - 8) sc.text(dur, xa + w / 2, y + bh / 2 + size * 0.31, size * 0.88, inkOn(c), { a: 'middle' }); }
  });
  return sc;
}
function slope(d) {
  const { spec, sc, th, fs, mini } = d, f = frame(d.p, { ...spec, sort: 'data' }, d.lang, d.T, { maxSeries: 40 });
  if (f.cats.length < 2 || !f.series.length) return d.empty(d.T('This chart needs two points in time or two columns to compare.'));
  d.f = f;
  const a = 0, b = f.cats.length - 1, l = f.series.map((s, i) => ({ name: s.name, a: s.v[a], b: s.v[b], i, other: s.other })).filter(s => s.a !== null && s.b !== null), F = d.fmt(f.col);
  if (!l.length) return d.empty(d.T('No values to draw. Choose another column.'));
  d.frame();
  const lo = minOf(l.flatMap(s => [s.a, s.b])), hi = maxOf(l.flatMap(s => [s.a, s.b])), size = mini ? 9 : fs, lw = Math.min((d.x1 - d.x0) * 0.32, maxOf(l.map(s => tw(s.name, size) + tw(F.short(s.a), size)))) + size * 1.5;
  d.y0 += size * 2; const Y = v => d.y1 - size - (v - lo) / (hi - lo || 1) * (d.y1 - d.y0 - size * 2), xa = d.x0 + lw, xb = d.x1 - lw;
  for (const [x, c] of [[xa, f.cats[a]], [xb, f.cats[b]]]) { sc.line(x, d.y0, x, d.y1, th.grid, 1.5); sc.text(c.label, x, d.y0 - size * 0.8, size, th.ink, { a: 'middle', b: 1 }); }
  const place = key => { const o = l.map(s => ({ s, y: Y(s[key]) })).sort((p, q) => p.y - q.y); o.forEach((p, i) => { if (i) p.y = Math.max(p.y, o[i - 1].y + size * 1.2); }); let m = d.y1 + size * 0.3; for (let i = o.length - 1; i >= 0; i--) { o[i].y = Math.min(o[i].y, m); m = o[i].y - size * 1.2; } for (const p of o) p.s[`${key}y`] = p.y; };
  place('a'); place('b');
  for (const s of l) {
    const color = spec.colors?.[s.name] || (spec.focus ? (spec.focus === s.name ? th.pal[0] : th.mute) : l.length <= 6 ? th.pal[s.i % 8] : s.b >= s.a ? th.pal[0] : th.pal[1]);
    sc.line(xa, Y(s.a), xb, Y(s.b), color, mini ? 1.5 : 2.4, { s: s.name, tip: { t: s.name, r: [[f.cats[a].label, F.full(s.a), color], [f.cats[b].label, F.full(s.b), color], [d.T('Change'), (s.b >= s.a ? '+' : '') + F.full(+(s.b - s.a).toPrecision(12)) + (s.a > 0 && f.col?.unit !== '%' ? ` (${s.b >= s.a ? '+' : ''}${formatter(null, spec, d.lang, { share: true }).short((s.b / s.a - 1) * 100)})` : '')]] } });
    for (const [x, v] of [[xa, s.a], [xb, s.b]]) sc.circle(x, Y(v), mini ? 2.4 : 4.6, color, { stroke: th.bg, sw: 2, s: s.name });
    const va = F.short(s.a), vb = F.short(s.b), bold = spec.focus === s.name ? 1 : 0;
    if (s.ay <= d.y0 - size && mini) continue;
    sc.text(`${fit(s.name, size, lw - size * 1.6 - tw(va, size), bold)}  ${va}`, xa - size * 0.8, s.ay + size * 0.35, size, th.ink, { a: 'end', b: bold, s: s.name }); sc.text(`${vb}  ${fit(s.name, size, lw - size * 1.6 - tw(vb, size), bold)}`, xb + size * 0.8, s.by + size * 0.35, size, th.ink, { b: bold, s: s.name });
  }
  return sc;
}

// ─── Maps ─────────────────────────────────────────────────────────────────────

const outline = (rings, X, Y) => rings.map(r => `${poly(r.map(p => [X(p[0]), Y(p[1])]))}Z`).join('');
function land(d, map, right = 0) {
  const s = shapes(map), [a, b, c, e] = s.box, W = d.x1 - d.x0 - right, H = d.y1 - d.y0, k = Math.min(W / (c - a), H / (e - b)), ox = d.x0 + right + (W - k * (c - a)) / 2 - a * k, oy = d.y0 + (H - k * (e - b)) / 2 - b * k;
  return { s, k, X: x => ox + x * k, Y: y => oy + y * k };
}
export function mapFor(d, X) { const v = d.p.keep.map(k => X.values[k]); if (d.spec.map && d.spec.map !== 'auto') { const ids = lookup(v, d.spec.map); return { map: d.spec.map, ids, hits: ids.size, of: new Set(v.filter(q => q !== null)).size }; } return X.place || matchPlaces(v); }
function map(d) {
  const { spec, sc, th, fs, mini } = d, X = d.col(spec.x);
  if (!placesReady()) return d.empty(d.T('Loading the maps…'));
  if (!X) return d.empty(d.T('This chart needs a column with countries, states or cities.'));
  let hit = mapFor(d, X.type === 'text' ? X : { values: X.values.map(v => (v === null ? null : String(v))) });
  if (!hit || hit.map === 'points') return hit ? points(d) : d.empty(d.T('No known countries, states or cities found in "{name}".', { name: d.name(X) }));
  const f = frame(d.p, { ...spec, s: null, limit: 0, sort: 'data', y: (spec.y || []).slice(0, 1) }, d.lang, d.T, {}); d.f = f;
  const val = new Map(), named = new Map(); f.cats.forEach((c, i) => { const id = hit.ids.get(c.k); const v = f.series[0]?.v[i]; if (id && v !== null && v !== undefined) { val.set(id, (val.get(id) && f.agg === 'sum' ? val.get(id) : 0) + v); named.set(id, c.label); } });
  const nums = [...val.values()].sort((a, b) => a - b);
  if (!nums.length) return d.empty(d.T('No values to draw. Choose another column.'));
  const F = d.fmt(f.col), lo = nums[0], hi = nums.at(-1), div = lo < 0 && hi > 0;
  // Even steps while the values are spread evenly; equal groups when a few large ones would swallow the rest.
  const n = nums.length < 5 ? Math.max(1, nums.length - 1) : 5; let cuts;
  const even = scale(lo, hi, n, { zero: false }), counts = even.ticks.slice(1).map((t, i) => nums.filter(v => v >= even.ticks[i] && (v < t || i === even.ticks.length - 2)).length);
  if (spec.steps === 'even' || (spec.steps !== 'groups' && (div || nums.length < 8 || maxOf(counts) < nums.length * 0.6))) cuts = even.ticks.slice(1, -1);
  else { cuts = [...new Set([0.2, 0.4, 0.6, 0.8].map(q => { const v = quantile(nums, q), e = 10 ** (Math.floor(Math.log10(Math.abs(v) || 1)) - 1); return +(Math.round(v / e) * e).toPrecision(6); }))].filter(c => c > lo && c < hi); }
  const lim = [lo, ...cuts, hi], cls = v => cuts.filter(c => v >= c).length, m = Math.max(-lo, hi), paint = i => (div ? th.diverge((lim[i] + lim[i + 1]) / 2 / m) : th.ramp(cuts.length ? 0.08 + 0.88 * i / cuts.length : 0.5));
  d.frame();
  const wr = cuts.length && cuts.every(c => even.ticks.includes(c)) ? F.axis(even.step) : F.short;
  const labels = lim.slice(1).map((_, i) => (cuts.length ? (i === 0 ? `< ${wr(cuts[0])}` : i === cuts.length ? `≥ ${wr(cuts.at(-1))}` : `${wr(lim[i])} – ${wr(lim[i + 1])}`) : F.short(lo)));
  const lw = mini ? 0 : maxOf(labels.map(l => tw(l, fs))) + fs * 2.4, wide = d.w > d.h * 1.15 && !mini;
  if (!wide && !mini) { let lx = d.x0, ly = d.y0 + fs * 0.4; labels.forEach((l, i) => { const w = fs * 1.9 + tw(l, fs) + fs; if (lx + w > d.x1) { lx = d.x0; ly += fs * 1.6; } sc.rect(lx, ly - fs * 0.8, fs, fs, paint(i), { r: 2 }); sc.text(l, lx + fs * 1.5, ly, fs, th.ink); lx += w; }); d.y0 = ly + fs * 1.2; }
  const g = land(d, hit.map, wide && !['world'].includes(hit.map) ? lw : 0), blank = th.dark ? mix(th.bg, '#ffffff', 0.13) : mix(th.bg, th.ink, 0.1), what = f.col ? colName(f.col, d.T) : d.T('Number of rows');
  for (const r of g.s.regions) {
    const v = val.get(r.id), has = v !== undefined, c = has ? paint(cls(v)) : blank, nm = has ? named.get(r.id) : regionName(hit.map, r.id, d.lang);
    sc.path(outline(r.rings, g.X, g.Y), { fill: c, stroke: th.bg, sw: mini ? 0.4 : hit.map === 'world' ? 0.6 : 1, join: 'round', even: true, tip: { t: nm, r: [[what, has ? F.full(v) : d.T('No value'), c]] } });
    if (has && Math.max(r.w, r.h) * g.k < (mini ? 2.4 : 6)) sc.circle(g.X(r.cx), g.Y(r.cy), mini ? 1.4 : 3.6, c, { stroke: th.ink2, sw: 0.8, tip: { t: nm, r: [[what, F.full(v), c]] } });
  }
  if (wide) { const top = d.y1 - labels.length * fs * 1.6 + fs; labels.forEach((l, i) => { const y = top + (labels.length - 1 - i) * fs * 1.6; sc.rect(d.x0, y - fs * 0.85, fs * 1.1, fs * 1.1, paint(i), { r: 2 }); sc.text(l, d.x0 + fs * 1.7, y, fs, th.ink); }); }
  if (!mini && hit.map !== 'world' && spec.labels !== false) for (const r of g.s.regions) { const v = val.get(r.id); if (v === undefined) continue; const t = F.short(v), size = fs * 0.88, c = paint(cls(v)); if (tw(t, size, true) < r.room * g.k * 0.92 && r.h * g.k > size * 1.8) sc.text(t, g.X(r.cx), g.Y(r.cy) + size * 0.35, size, inkOn(c), { a: 'middle', b: 1 }); }
  const miss = hit.of - hit.hits; if (miss) { const names = [...new Set(f.cats.filter(c => !hit.ids.has(c.k)).map(c => c.label))]; if (names.length) d.note(d.T('Not found on the map: {names}', { names: names.slice(0, 6).join(', ') + (names.length > 6 ? ' …' : '') })); }
  sc.mapId = hit.map;
  return sc;
}
function points(d) {
  const { spec, sc, th, fs, mini } = d, V = d.col(spec.y?.[0]), S = d.col(spec.s), A = d.col(spec.lat), B = d.col(spec.lon), X = d.col(spec.x);
  if (!placesReady()) return d.empty(d.T('Loading the maps…'));
  const at = new Map(), agg = V ? spec.agg || (V.additive ? 'sum' : 'mean') : 'count'; let miss = new Set();
  const hit = !A || !B ? X && matchPlaces(d.p.keep.map(k => X.values[k] === null ? null : String(X.values[k]))) : null;
  for (const k of d.p.keep) {
    const name = X ? X.values[k] : null; let q = null;
    if (A && B) { if (A.values[k] !== null && B.values[k] !== null) q = { lat: A.values[k], lon: B.values[k] }; } else if (name !== null) { q = hit?.points?.get(String(name)) || cityPoint(String(name)); if (!q) miss.add(name); }
    if (!q) continue;
    const id = A ? `${q.lat}|${q.lon}` : String(name); if (!at.has(id)) at.set(id, { ...q, name: name === null ? '' : String(name), l: [], g: S ? String(S.values[k] ?? '') : '' });
    const v = V ? V.values[k] : 1; if (v !== null) at.get(id).l.push(v);
  }
  const pts = [...at.values()].filter(q => q.l.length).map(q => ({ ...q, v: fold(q.l, agg) }));
  if (!pts.length) return d.empty(d.T('This chart needs cities, or columns with latitude and longitude.'));
  const area = spec.map && spec.map !== 'auto' ? spec.map : areaFor(pts), names = [...new Set(pts.map(q => q.g))], color = Object.fromEntries(names.map((g, i) => [g, d.color(g, i, i > 7)])), F = d.fmt(agg === 'count' ? null : V);
  d.frame({ legend: S ? names.map(g => ({ name: g, color: color[g] })) : null });
  const g = land(d, area), pr = projector(area), blank = th.dark ? mix(th.bg, '#ffffff', 0.13) : mix(th.bg, th.ink, 0.1);
  for (const r of g.s.regions) sc.path(outline(r.rings, g.X, g.Y), { fill: blank, stroke: th.bg, sw: mini ? 0.4 : 1, join: 'round', even: true });
  const m = maxOf(pts.map(q => Math.abs(q.v))), R = Math.min(d.w, d.h) * (V ? 0.05 : 0.012) * (mini ? 1.2 : 1); pts.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  const boxes = [];
  for (const q of pts) { const [x, y] = pr.point(q.lon, q.lat); q.x = g.X(x); q.y = g.Y(y); q.r = V ? Math.max(mini ? 1.6 : 2.6, R * Math.sqrt(Math.abs(q.v) / (m || 1))) : Math.max(2, R); boxes.push([q.x - q.r, q.y - q.r, q.x + q.r, q.y + q.r]);
    sc.circle(q.x, q.y, q.r, q.v < 0 ? th.down : color[q.g], { op: 0.76, stroke: th.bg, sw: mini ? 0.5 : 1.2, s: q.g || undefined, tip: { t: q.name || `${q.lat}, ${q.lon}`, r: [...(q.g ? [[d.name(S), q.g, color[q.g]]] : []), [agg !== 'count' ? d.name(V) : d.T('Number of rows'), F.full(q.v), color[q.g]]] } }); }
  if (!mini && spec.labels !== false) for (const q of pts.slice(0, 40)) { if (!q.name) continue; const size = fs * 0.92, w = tw(q.name, size); for (const [x, y, a] of [[q.x + q.r + 4, q.y + size * 0.35, 'start'], [q.x - q.r - 4, q.y + size * 0.35, 'end'], [q.x, q.y - q.r - 4, 'middle'], [q.x, q.y + q.r + size, 'middle']]) { const l = a === 'start' ? x : a === 'end' ? x - w : x - w / 2, b = [l, y - size, l + w, y + 2]; if (b[0] < 2 || b[2] > d.w - 2 || boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue; boxes.push(b); sc.text(q.name, x, y, size, th.ink, { a }); break; } }
  if (miss.size) { miss = [...miss]; d.note(d.T('Not found on the map: {names}', { names: miss.slice(0, 6).join(', ') + (miss.length > 6 ? ' …' : '') })); }
  sc.mapId = area;
  return sc;
}

const DRAW = { combo, radar, column: bars, bar: bars, line: lines, area: lines, pie, treemap, heatmap, calendar, histogram, box, scatter, waterfall, funnel, sankey, gantt, slope, map, points };
export function render(p, spec, o = {}) {
  const d = new Draw(p, spec, o);
  const sc = (DRAW[spec.type] || bars)(d);
  // Helpers that catch the pointer lie under the marks that have their own hint.
  const under = sc.items.filter(i => i.under);
  if (under.length) { const at = spec.clear ? 0 : 1; sc.items = [...sc.items.slice(0, at), ...under, ...sc.items.slice(at).filter(i => !i.under)]; }
  sc.f = d.f; sc.spec = spec; sc.colors = d.colorOf;
  return sc;
}
