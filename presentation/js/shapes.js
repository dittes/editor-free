// shapes.js
// The shapes a slide can hold and their outlines. One function draws them for the
// screen, the image exports and the PDF; `preset` is PowerPoint's name for the shape,
// and the proportions follow PowerPoint's defaults so both look the same.

import { scaleOutline } from './pptx-outline.js';

/** [id, label, icon, PowerPoint preset] */
export const SHAPES = [
  ['rect', 'Rectangle', 'rect', 'rect'],
  ['roundRect', 'Rounded rectangle', 'roundRect', 'roundRect'],
  ['ellipse', 'Ellipse', 'ellipse', 'ellipse'],
  ['triangle', 'Triangle', 'triangle', 'triangle'],
  ['diamond', 'Diamond', 'diamond', 'diamond'],
  ['pentagon', 'Pentagon', 'pentagon', 'pentagon'],
  ['hexagon', 'Hexagon', 'hexagon', 'hexagon'],
  ['parallelogram', 'Parallelogram', 'parallelogram', 'parallelogram'],
  ['trapezoid', 'Trapezoid', 'trapezoid', 'trapezoid'],
  ['star', 'Star', 'star5', 'star5'],
  ['heart', 'Heart', 'heart', 'heart'],
  ['cloud', 'Cloud', 'cloud', 'cloud'],
  ['plus', 'Cross', 'crossShape', 'mathPlus'],
  ['callout', 'Speech bubble', 'callout', 'wedgeRoundRectCallout'],
  ['blockArrow', 'Block arrow', 'blockArrow', 'rightArrow'],
  ['doubleArrow', 'Double arrow', 'doubleArrow', 'leftRightArrow'],
  ['tag', 'Arrow box', 'arrowBox', 'homePlate'],
  ['chevron', 'Chevron', 'chevronRight', 'chevron'],
];

export const presetOf = id => SHAPES.find(s => s[0] === id)?.[3] || (id === 'line' || id === 'arrow' ? 'line' : 'rect');

const FROM_PRESET = { ...Object.fromEntries(SHAPES.map(s => [s[3], s[0]])), plus: 'plus', round2SameRect: 'roundRect', flowChartProcess: 'rect', flowChartTerminator: 'roundRect', flowChartDecision: 'diamond', wedgeRectCallout: 'callout', wedgeEllipseCallout: 'callout', rtTriangle: 'triangle' };
/** Our shape for a PowerPoint preset; a rectangle for the ones we do not have. */
export const shapeOfPreset = p => FROM_PRESET[p] || 'rect';

const PENTAGON = [[0.5, 0], [1, 0.382], [0.809, 1], [0.191, 1], [0, 0.382]];

/** Outline as an SVG path (y down, origin top left) for a w × h box with an outline sw wide drawn inside it. */
export function shapePath(shape, w, h, sw = 0, radius = 0) {
  if (shape[0] === 'M') return scaleOutline(shape, w, h, sw);   // an outline from a PowerPoint file
  const i = sw / 2, W = Math.max(0.1, w - sw), H = Math.max(0.1, h - sw), ss = Math.min(W, H);
  const n = v => +(v + i).toFixed(2);
  const poly = pts => `${pts.map(([x, y], k) => `${k ? 'L' : 'M'}${n(x)},${n(y)}`).join(' ')} Z`;
  const C = (...p) => `C${[0, 2, 4].map(k => `${n(p[k])},${n(p[k + 1])}`).join(' ')}`;
  switch (shape) {
    case 'ellipse': {
      const rx = W / 2, ry = H / 2, k = 0.5523;
      return `M${n(0)},${n(ry)} ${C(0, ry - ry * k, rx - rx * k, 0, rx, 0)} ${C(rx + rx * k, 0, W, ry - ry * k, W, ry)} ${C(W, ry + ry * k, rx + rx * k, H, rx, H)} ${C(rx - rx * k, H, 0, ry + ry * k, 0, ry)} Z`;
    }
    case 'triangle': return poly([[W / 2, 0], [W, H], [0, H]]);
    case 'diamond': return poly([[W / 2, 0], [W, H / 2], [W / 2, H], [0, H / 2]]);
    case 'pentagon': return poly(PENTAGON.map(([x, y]) => [x * W, y * H]));
    case 'hexagon': return poly([[0, H / 2], [ss / 4, 0], [W - ss / 4, 0], [W, H / 2], [W - ss / 4, H], [ss / 4, H]]);
    case 'parallelogram': return poly([[ss / 4, 0], [W, 0], [W - ss / 4, H], [0, H]]);
    case 'trapezoid': return poly([[ss / 4, 0], [W - ss / 4, 0], [W, H], [0, H]]);
    case 'star': {
      const rx = W * 0.5257, ry = H * 0.5528;
      return poly([...Array(10).keys()].map(k => { const a = k * Math.PI / 5, r = k % 2 ? 0.382 : 1; return [W / 2 + Math.sin(a) * rx * r, ry - Math.cos(a) * ry * r]; }));
    }
    case 'heart': return `M${n(W / 2)},${n(H / 4)} ${C(W * 34 / 48, -H / 3, W * 73 / 48, H / 4, W / 2, H)} ${C(-W * 25 / 48, H / 4, W * 14 / 48, -H / 3, W / 2, H / 4)} Z`;
    case 'cloud': {
      const p = (...a) => C(...a.map((v, k) => v * (k % 2 ? H : W)));
      return `M${n(W * 0.19)},${n(H * 0.86)} ${p(0.07, 0.86, 0, 0.76, 0.01, 0.63)} ${p(0.02, 0.53, 0.05, 0.47, 0.1, 0.44)} ${p(0.07, 0.25, 0.2, 0.08, 0.35, 0.13)} ${p(0.42, 0, 0.6, -0.03, 0.68, 0.13)} ${p(0.82, 0.08, 0.93, 0.21, 0.91, 0.37)} ${p(1.02, 0.45, 1.02, 0.65, 0.93, 0.73)} ${p(0.9, 0.86, 0.78, 0.92, 0.69, 0.86)} ${p(0.6, 1.02, 0.42, 1.03, 0.35, 0.89)} ${p(0.3, 0.93, 0.23, 0.92, 0.19, 0.86)} Z`;
    }
    case 'plus': {
      const t = ss * 0.1176, x = W * 0.3675, y = H * 0.3675, X = W / 2, Y = H / 2;
      return poly([[X - x, Y - t], [X - t, Y - t], [X - t, Y - y], [X + t, Y - y], [X + t, Y - t], [X + x, Y - t], [X + x, Y + t], [X + t, Y + t], [X + t, Y + y], [X - t, Y + y], [X - t, Y + t], [X - x, Y + t]]);
    }
    case 'blockArrow': { const x = W - ss / 2; return poly([[0, H / 4], [x, H / 4], [x, 0], [W, H / 2], [x, H], [x, H * 3 / 4], [0, H * 3 / 4]]); }
    case 'doubleArrow': { const k = Math.min(ss / 2, W / 2); return poly([[0, H / 2], [k, 0], [k, H / 4], [W - k, H / 4], [W - k, 0], [W, H / 2], [W - k, H], [W - k, H * 3 / 4], [k, H * 3 / 4], [k, H]]); }
    case 'tag': return poly([[0, 0], [W - ss / 2, 0], [W, H / 2], [W - ss / 2, H], [0, H]]);
    case 'chevron': { const k = Math.min(W * 0.35, H / 2); return poly([[0, 0], [W - k, 0], [W, H / 2], [W - k, H], [0, H], [k, H / 2]]); }
    default: {
      const bubble = shape === 'callout';
      const r = bubble ? ss / 6 : shape === 'roundRect' || radius ? ss / 2 * (radius || 0) : 0;
      if (!r) return poly([[0, 0], [W, 0], [W, H], [0, H]]);
      const k = r * 0.4477;
      const tip = bubble ? ` L${n(W * 5 / 12)},${n(H)} L${n(W * 0.2917)},${n(H * 1.125)} L${n(W / 6)},${n(H)}` : '';
      return `M${n(r)},${n(0)} L${n(W - r)},${n(0)} ${C(W - k, 0, W, k, W, r)} L${n(W)},${n(H - r)} ${C(W, H - k, W - k, H, W - r, H)}${tip} L${n(r)},${n(H)} ${C(k, H, 0, H - k, 0, H - r)} L${n(0)},${n(r)} ${C(0, k, k, 0, r, 0)} Z`;
    }
  }
}

/** What shapePath draws for an object. */
export const formOf = o => (o.shape === 'outline' ? o.outline || 'rect' : o.shape);
/** The object's gradient, as long as nobody gave it another fill. */
export const gradientOf = o => (o.grad && o.grad.of === o.fill ? o.grad : null);

/** Dash pattern of an outline, in multiples of its width. */
export const DASHES = { dash: [4, 3], dot: [1, 2] };
