// pptx-outline.js
// Outlines of PowerPoint shapes this app has no shape of its own for: free forms and a
// good part of the presets. An outline is an SVG path in a box of 1 × 1, so it stretches
// with its object: "M0,0 L1,0 …" with M, L, C and Z only. outlineXml turns it back.

const kid = (node, name) => (node ? [...node.children].find(c => c.localName === name) || null : null);
const all = (node, name) => (node ? [...node.getElementsByTagNameNS('*', name)] : []);
const rad = a => a / 60000 * Math.PI / 180;

/** Collects a path in points of the shape's own size. */
function pen(w, h) {
  let d = '', x = 0, y = 0;
  const f = (px, py) => `${+(px / w).toFixed(4)},${+(py / h).toFixed(4)}`;
  const p = {
    M(a, b) { d += `M${f(a, b)} `; x = a; y = b; return p; },
    L(...pts) { for (let i = 0; i < pts.length; i += 2) { d += `L${f(pts[i], pts[i + 1])} `; x = pts[i]; y = pts[i + 1]; } return p; },
    C(a, b, c, e, g, i) { d += `C${f(a, b)} ${f(c, e)} ${f(g, i)} `; x = g; y = i; return p; },
    Q(a, b, c, e) { return p.C(x + (a - x) * 2 / 3, y + (b - y) * 2 / 3, c + (a - c) * 2 / 3, e + (b - e) * 2 / 3, c, e); },
    /** From here along an ellipse: start and swing angle in radians, as PowerPoint's arcTo. */
    A(rx, ry, st, sw) {
      // PowerPoint's angles point at the place as seen from the centre of the ellipse
      const real = a => (rx && ry ? Math.atan2(rx * Math.sin(a), ry * Math.cos(a)) + Math.round(a / (2 * Math.PI)) * 2 * Math.PI : a);
      const from = real(st), full = real(st + sw) - from, n = Math.max(1, Math.ceil(Math.abs(full) / (Math.PI / 2) - 1e-6)), step = full / n, k = 4 / 3 * Math.tan(step / 4);
      const cx = x - rx * Math.cos(from), cy = y - ry * Math.sin(from);
      for (let i = 0, a = from; i < n; i++, a += step) {
        const b = a + step, P = (t, s) => [cx + rx * (Math.cos(t) - s * Math.sin(t)), cy + ry * (Math.sin(t) + s * Math.cos(t))];
        p.C(...P(a, k), ...P(b, -k), ...P(b, 0));
      }
      return p;
    },
    Z() { d += 'Z '; return p; },
    get d() { return d.trim(); },
  };
  return p;
}

const PI = Math.PI, H = PI / 2;
const ring = (p, w, h, x, y, rx, ry, back = false) => p.M(x - rx, y).A(rx, ry, PI, back ? -2 * PI : 2 * PI).Z();
/** name: (pen, width, height, short side, adj(name, default)) */
const PRESETS = {
  rtTriangle: (p, w, h) => p.M(0, 0).L(w, h, 0, h).Z(),
  can: (p, w, h, s, a) => { const r = s * a('adj', 25000) / 2; p.M(0, r).A(w / 2, r, PI, PI).L(w, h - r).A(w / 2, r, 0, PI).Z(); if (r > 0) p.M(0, r).A(w / 2, r, PI, -PI).A(w / 2, r, 0, PI).Z(); },
  cube: (p, w, h, s, a) => { const d = s * a('adj', 25000); p.M(0, d).L(d, 0, w, 0, w, h - d, w - d, h, 0, h).Z().M(0, d).L(w - d, d, w, 0, w - d, d, w - d, h, w - d, d).Z(); },
  leftArrow: (p, w, h, s, a) => { const k = s * a('adj2'), t = h * (1 - a('adj1')) / 2; p.M(0, h / 2).L(k, 0, k, t, w, t, w, h - t, k, h - t, k, h).Z(); },
  rightArrow: (p, w, h, s, a) => { const k = w - s * a('adj2'), t = h * (1 - a('adj1')) / 2; p.M(w, h / 2).L(k, 0, k, t, 0, t, 0, h - t, k, h - t, k, h).Z(); },
  upArrow: (p, w, h, s, a) => { const k = s * a('adj2'), t = w * (1 - a('adj1')) / 2; p.M(w / 2, 0).L(w, k, w - t, k, w - t, h, t, h, t, k, 0, k).Z(); },
  downArrow: (p, w, h, s, a) => { const k = h - s * a('adj2'), t = w * (1 - a('adj1')) / 2; p.M(w / 2, h).L(w, k, w - t, k, w - t, 0, t, 0, t, k, 0, k).Z(); },
  upDownArrow: (p, w, h, s, a) => { const k = s * a('adj2'), t = w * (1 - a('adj1')) / 2; p.M(w / 2, 0).L(w, k, w - t, k, w - t, h - k, w, h - k, w / 2, h, 0, h - k, t, h - k, t, k, 0, k).Z(); },
  octagon: (p, w, h, s, a) => { const k = s * a('adj', 29289); p.M(0, k).L(k, 0, w - k, 0, w, k, w, h - k, w - k, h, k, h, 0, h - k).Z(); },
  snip1Rect: (p, w, h, s, a) => { const k = s * a('adj', 16667); p.M(0, 0).L(w - k, 0, w, k, w, h, 0, h).Z(); },
  snip2SameRect: (p, w, h, s, a) => { const k = s * a('adj1', 16667), b = s * a('adj2', 0); p.M(k, 0).L(w - k, 0, w, k, w, h - b, w - b, h, b, h, 0, h - b, 0, k).Z(); },
  snip2DiagRect: (p, w, h, s, a) => { const b = s * a('adj1', 0), k = s * a('adj2', 16667); p.M(b, 0).L(w - k, 0, w, k, w, h - b, w - b, h, k, h, 0, h - k, 0, b).Z(); },
  round1Rect: (p, w, h, s, a) => { const r = s * a('adj', 16667); p.M(0, 0).L(w - r, 0).A(r, r, -H, H).L(w, h, 0, h).Z(); },
  round2SameRect: (p, w, h, s, a) => { const r = s * a('adj1', 16667), b = s * a('adj2', 0); p.M(r, 0).L(w - r, 0).A(r, r, -H, H).L(w, h - b).A(b, b, 0, H).L(b, h).A(b, b, H, H).L(0, r).A(r, r, PI, H).Z(); },
  round2DiagRect: (p, w, h, s, a) => { const r = s * a('adj1', 16667), b = s * a('adj2', 0); p.M(r, 0).L(w - b, 0).A(b, b, -H, H).L(w, h - r).A(r, r, 0, H).L(b, h).A(b, b, H, H).L(0, r).A(r, r, PI, H).Z(); },
  donut: (p, w, h, s, a) => { const k = s * a('adj', 25000); ring(p, w, h, w / 2, h / 2, w / 2, h / 2); ring(p, w, h, w / 2, h / 2, w / 2 - k, h / 2 - k, true); },
  frame: (p, w, h, s, a) => { const k = s * a('adj1', 12500); p.M(0, 0).L(w, 0, w, h, 0, h).Z().M(k, k).L(k, h - k, w - k, h - k, w - k, k).Z(); },
  halfFrame: (p, w, h, s, a) => { const t = s * a('adj1', 33333), l = s * a('adj2', 33333); p.M(0, 0).L(w, 0, w - t * w / h, t, l, t, l, h - l * h / w, 0, h).Z(); },
  corner: (p, w, h, s, a) => { const b = s * a('adj1'), l = s * a('adj2'); p.M(0, 0).L(l, 0, l, h - b, w, h - b, w, h, 0, h).Z(); },
  foldedCorner: (p, w, h, s, a) => { const k = s * a('adj', 16667); p.M(0, 0).L(w, 0, w, h - k, w - k, h, 0, h).Z().M(w, h - k).L(w - k * 0.8, h - k * 0.8, w - k, h).Z(); },
  pie: (p, w, h, s, a, g) => slice(p, w, h, g('adj1', 0), g('adj2', 16200000), true),
  chord: (p, w, h, s, a, g) => slice(p, w, h, g('adj1', 2700000), g('adj2', 16200000), false),
  blockArc: (p, w, h, s, a, g) => {
    const st = rad(g('adj1', 10800000)), en = rad(g('adj2', 0)), sw = ((en - st) % (2 * PI) + 2 * PI) % (2 * PI) || 2 * PI, k = s * a('adj3', 25000);
    const at = (rx, ry, t) => { const u = Math.atan2(rx * Math.sin(t), ry * Math.cos(t)); return [w / 2 + rx * Math.cos(u), h / 2 + ry * Math.sin(u)]; };
    p.M(...at(w / 2, h / 2, st)).A(w / 2, h / 2, st, sw).L(...at(w / 2 - k, h / 2 - k, st + sw)).A(w / 2 - k, h / 2 - k, st + sw, -sw).Z();
  },
  teardrop: (p, w, h) => p.M(0, h / 2).A(w / 2, h / 2, PI, H).L(w, 0, w, h / 2).A(w / 2, h / 2, 0, PI).Z(),
  star4: (p, w, h, s, a) => star(p, w, h, 4, a('adj', 12500) * 2), star6: (p, w, h, s, a) => star(p, w, h, 6, a('adj', 28868) * 2), star8: (p, w, h, s, a) => star(p, w, h, 8, a('adj', 37500) * 2),
  star10: (p, w, h, s, a) => star(p, w, h, 10, a('adj', 42533) * 2), star12: (p, w, h, s, a) => star(p, w, h, 12, a('adj', 37500) * 2), star16: (p, w, h, s, a) => star(p, w, h, 16, a('adj', 37500) * 2), star24: (p, w, h, s, a) => star(p, w, h, 24, a('adj', 37500) * 2),
  lightningBolt: (p, w, h) => poly(p, w, h, [[8472, 0], [12860, 6080], [11050, 6797], [16577, 12007], [14767, 12877], [21600, 21600], [10012, 14915], [12222, 13987], [5022, 9705], [7602, 8382], [0, 3890]], 21600),
  flowChartDocument: (p, w, h) => p.M(0, 0).L(w, 0, w, h * 0.802).C(w / 2, h * 0.802, w / 2, h * 1.1, 0, h * 0.9).Z(),
  flowChartInputOutput: (p, w, h) => p.M(w / 5, 0).L(w, 0, w * 4 / 5, h, 0, h).Z(),
  flowChartManualInput: (p, w, h) => p.M(0, h / 5).L(w, 0, w, h, 0, h).Z(),
  flowChartManualOperation: (p, w, h) => p.M(0, 0).L(w, 0, w * 4 / 5, h, w / 5, h).Z(),
  flowChartPreparation: (p, w, h) => p.M(0, h / 2).L(w / 5, 0, w * 4 / 5, 0, w, h / 2, w * 4 / 5, h, w / 5, h).Z(),
  flowChartOffpageConnector: (p, w, h) => p.M(0, 0).L(w, 0, w, h * 4 / 5, w / 2, h, 0, h * 4 / 5).Z(),
  flowChartConnector: (p, w, h) => ring(p, w, h, w / 2, h / 2, w / 2, h / 2),
  flowChartDelay: (p, w, h) => p.M(0, 0).L(w / 2, 0).A(w / 2, h / 2, -H, PI).L(0, h).Z(),
  flowChartMerge: (p, w, h) => p.M(0, 0).L(w, 0, w / 2, h).Z(),
  flowChartExtract: (p, w, h) => p.M(w / 2, 0).L(w, h, 0, h).Z(),
  flowChartPredefinedProcess: (p, w, h) => p.M(0, 0).L(w, 0, w, h, 0, h).Z().M(w / 8, 0).L(w / 8, h).Z().M(w * 7 / 8, 0).L(w * 7 / 8, h).Z(),
  flowChartMagneticDisk: (p, w, h) => p.M(0, h / 6).A(w / 2, h / 6, PI, PI).L(w, h * 5 / 6).A(w / 2, h / 6, 0, PI).Z().M(0, h / 6).A(w / 2, h / 6, PI, -PI).A(w / 2, h / 6, 0, PI).Z(),
};
PRESETS.flowChartAlternateProcess = (p, w, h, s) => PRESETS.round2SameRect(p, w, h, s, () => 1 / 6);
const poly = (p, w, h, pts, n) => p.M(pts[0][0] * w / n, pts[0][1] * h / n).L(...pts.slice(1).flatMap(([x, y]) => [x * w / n, y * h / n])).Z();
const star = (p, w, h, n, k) => { for (let i = 0; i < n * 2; i++) { const a = i * PI / n - H, r = i % 2 ? k : 1, x = w / 2 * (1 + r * Math.cos(a)), y = h / 2 * (1 + r * Math.sin(a)); if (i) p.L(x, y); else p.M(x, y); } return p.Z(); };
function slice(p, w, h, from, to, centre) {
  const st = rad(from), sw = ((rad(to) - st) % (2 * PI) + 2 * PI) % (2 * PI) || 2 * PI, u = Math.atan2(w * Math.sin(st), h * Math.cos(st));
  p.M(w / 2 * (1 + Math.cos(u)), h / 2 * (1 + Math.sin(u))).A(w / 2, h / 2, st, sw);
  if (centre) p.L(w / 2, h / 2);
  return p.Z();
}

/** Value of a guide or number in a free form; formulas as in the schema. */
function guides(geom, w, h) {
  const s = Math.min(w, h), v = { l: 0, t: 0, r: w, b: h, w, h, hc: w / 2, vc: h / 2, ss: s, ls: Math.max(w, h), cd2: 10800000, cd4: 5400000, cd8: 2700000, '3cd4': 16200000, '3cd8': 8100000, '5cd8': 13500000, '7cd8': 18900000 };
  for (const n of [2, 3, 4, 5, 6, 8, 10, 12, 16, 32]) { v[`wd${n}`] = w / n; v[`hd${n}`] = h / n; v[`ssd${n}`] = s / n; }
  const val = x => (x in v ? v[x] : +x || 0);
  const F = { '*/': (a, b, c) => a * b / (c || 1), '+-': (a, b, c) => a + b - c, '+/': (a, b, c) => (a + b) / (c || 1), '?:': (a, b, c) => (a > 0 ? b : c), abs: Math.abs, max: Math.max, min: Math.min, sqrt: Math.sqrt, val: a => a, pin: (a, b, c) => Math.max(a, Math.min(b, c)), mod: (a, b, c) => Math.hypot(a, b, c),
    sin: (a, b) => a * Math.sin(rad(b)), cos: (a, b) => a * Math.cos(rad(b)), tan: (a, b) => a * Math.tan(rad(b)), at2: (a, b) => Math.atan2(b, a) * 180 / PI * 60000, cat2: (a, b, c) => a * Math.cos(Math.atan2(c, b)), sat2: (a, b, c) => a * Math.sin(Math.atan2(c, b)) };
  for (const list of ['avLst', 'gdLst']) for (const g of all(kid(geom, list), 'gd')) { const [op, ...args] = (g.getAttribute('fmla') || '').trim().split(/\s+/); v[g.getAttribute('name')] = F[op] ? F[op](...args.map(val)) : 0; }
  return val;
}

/** The outline of a shape (its spPr), or null when there is none to draw. w, h: its size, in any unit. */
export function outlineOf(spPr, w, h) {
  const own = kid(spPr, 'custGeom'), preset = kid(spPr, 'prstGeom');
  if (!(w > 0) || !(h > 0)) return null;
  const p = pen(w, h);
  if (own) {
    const val = guides(own, w, h);
    for (const path of all(kid(own, 'pathLst'), 'path')) {
      const kx = w / (+path.getAttribute('w') || w), ky = h / (+path.getAttribute('h') || h);
      const pts = n => all(n, 'pt').flatMap(q => [val(q.getAttribute('x')) * kx, val(q.getAttribute('y')) * ky]);
      for (const n of path.children) {
        if (n.localName === 'moveTo') p.M(...pts(n));
        else if (n.localName === 'lnTo') p.L(...pts(n));
        else if (n.localName === 'cubicBezTo') p.C(...pts(n));
        else if (n.localName === 'quadBezTo') p.Q(...pts(n));
        else if (n.localName === 'arcTo') p.A(val(n.getAttribute('wR')) * kx, val(n.getAttribute('hR')) * ky, rad(val(n.getAttribute('stAng'))), rad(val(n.getAttribute('swAng'))));
        else if (n.localName === 'close') p.Z();
      }
    }
  } else {
    const draw = PRESETS[preset?.getAttribute('prst')];
    if (!draw) return null;
    const set = Object.fromEntries(all(preset, 'gd').map(g => [g.getAttribute('name'), +/-?\d+/.exec(g.getAttribute('fmla') || '')?.[0]]));
    const raw = (n, d = 50000) => (Number.isFinite(set[n]) ? set[n] : d);
    draw(p, w, h, Math.min(w, h), (n, d) => raw(n, d) / 100000, raw);
  }
  // Very long outlines (maps, drawings) would slow every edit down; they show as a box
  return p.d && !/NaN|Infinity/.test(p.d) && p.d.length < 60000 ? p.d : null;
}

/** An outline as the geometry of a PowerPoint shape. */
export function outlineXml(d) {
  const N = 100000, pt = s => { const [x, y] = s.split(','); return `<a:pt x="${Math.round(x * N)}" y="${Math.round(y * N)}"/>`; };
  const path = d.replace(/([MLCZ])([^MLCZ]*)/g, (m, c, rest) => { const pts = rest.trim().split(/\s+/).filter(Boolean).map(pt).join(''); return c === 'Z' ? '<a:close/>' : `<a:${{ M: 'moveTo', L: 'lnTo', C: 'cubicBezTo' }[c]}>${pts}</a:${{ M: 'moveTo', L: 'lnTo', C: 'cubicBezTo' }[c]}>`; });
  return `<a:custGeom xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${N}" h="${N}">${path}</a:path></a:pathLst></a:custGeom>`;
}

/** The outline in a w × h box with an outline sw wide drawn inside it. */
export function scaleOutline(d, w, h, sw = 0) {
  const W = Math.max(0.1, w - sw), H2 = Math.max(0.1, h - sw);
  return d.replace(/(-?[\d.]+(?:e-?\d+)?),(-?[\d.]+(?:e-?\d+)?)/g, (m, x, y) => `${+(x * W + sw / 2).toFixed(2)},${+(y * H2 + sw / 2).toFixed(2)}`);
}
