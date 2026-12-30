// recolor.js
// Changing the colours of a whole logo at once, and ready-made colour ideas.

const LUM = [0.2126, 0.7152, 0.0722];
const lum = hex => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255].reduce((s, v, i) => s + LUM[i] * (v / 255) ** 2.2, 0); };
const isNeutral = hex => { const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255]; return Math.max(...c) - Math.min(...c) < 12 && (c[1] < 45 || c[1] > 235); };

/** Replace colours everywhere. map: lower-case hex → hex. */
export function recolor(target, map) {
  const c = v => (typeof v === 'string' ? map[v.toLowerCase()] || v : v);
  const paint = p => (p && typeof p === 'object' ? { ...p, colors: p.colors.map(c) } : c(p));
  const walk = o => { if (o.children) o.children.forEach(walk); if (o.fill) o.fill = paint(o.fill); if (o.stroke) o.stroke = paint(o.stroke); };
  target.objects.forEach(walk);
  if (target.artboard.bgColors) target.artboard.bgColors = target.artboard.bgColors.map(c);
}

/** Dark to light. */
export const IDEAS = [
  ['#0b132b', '#1c2541', '#3a506b', '#5bc0be', '#dff6f5'],
  ['#264653', '#2a9d8f', '#e76f51', '#f4a261', '#e9c46a'],
  ['#2b2d42', '#d90429', '#ef233c', '#8d99ae', '#edf2f4'],
  ['#1b4332', '#2d6a4f', '#40916c', '#74c69d', '#d8f3dc'],
  ['#3c096c', '#7b2cbf', '#c77dff', '#ff9e00', '#ffe5b4'],
  ['#003049', '#d62828', '#f77f00', '#fcbf49', '#eae2b7'],
  ['#14213d', '#1d4ed8', '#38bdf8', '#fca311', '#e5e5e5'],
  ['#4a1d1f', '#9f1239', '#fb7185', '#fda4af', '#ffe4e6'],
  ['#22223b', '#4a4e69', '#9a8c98', '#c9ada7', '#f2e9e4'],
  ['#3d2b1f', '#7f5539', '#b08968', '#ddb892', '#ede0d4'],
  ['#1a1a2e', '#6d28d9', '#ec4899', '#22d3ee', '#fef08a'],
  ['#111827', '#374151', '#6b7280', '#9ca3af', '#e5e7eb'],
];

/** Map the logo's colours to a palette, dark to dark and light to light. turn shifts the assignment. */
export function ideaMap(colors, palette, { keepNeutral = true, turn = 0 } = {}) {
  const map = {}, list = colors.filter(c => !(keepNeutral && isNeutral(c))).sort((a, b) => lum(a) - lum(b));
  const n = palette.length;
  list.forEach((c, i) => {
    const at = list.length === 1 ? 1 : list.length <= n ? Math.round((i * (n - 1)) / (list.length - 1)) : Math.min(n - 1, Math.floor((i * n) / list.length));
    map[c] = palette[(at + turn) % n];
  });
  return map;
}
