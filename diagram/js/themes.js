// themes.js
// Colour themes. Nodes store a colour slot (0–7) and a look (soft, solid, outline or plain),
// so switching the theme recolours the whole diagram. A node can still override each colour.

export const THEMES = [
  { id: 'fresh', name: 'Fresh', bg: '#ffffff', ink: '#1f2933', line: '#64748b', colors: ['#4d7c0f', '#0284c7', '#d97706', '#db2777', '#7c3aed', '#0d9488', '#dc2626', '#475569'] },
  { id: 'ocean', name: 'Ocean', bg: '#ffffff', ink: '#0f2942', line: '#5b7690', colors: ['#0369a1', '#0891b2', '#1d4ed8', '#0f766e', '#4338ca', '#0ea5e9', '#155e75', '#64748b'] },
  { id: 'sunset', name: 'Sunset', bg: '#fffaf5', ink: '#3b1d12', line: '#9a7565', colors: ['#c2410c', '#e11d48', '#d97706', '#9333ea', '#be185d', '#b45309', '#7f1d1d', '#78716c'] },
  { id: 'forest', name: 'Forest', bg: '#fbfdf8', ink: '#1c2a1a', line: '#6b7f66', colors: ['#166534', '#4d7c0f', '#0f766e', '#a16207', '#15803d', '#92400e', '#365314', '#57534e'] },
  { id: 'pastel', name: 'Pastel', bg: '#ffffff', ink: '#3f3d56', line: '#9a97b3', colors: ['#8b9df0', '#f29bb4', '#7fcdb0', '#f4bd6b', '#b79bea', '#77c4e6', '#ee9a7c', '#a8adbd'] },
  { id: 'mono', name: 'Black & white', bg: '#ffffff', ink: '#18181b', line: '#3f3f46', colors: ['#18181b', '#3f3f46', '#52525b', '#71717a', '#27272a', '#52525b', '#3f3f46', '#71717a'] },
  { id: 'night', name: 'Night', bg: '#16181d', ink: '#eceff4', line: '#8a94a6', dark: true, colors: ['#a3e635', '#38bdf8', '#fbbf24', '#f472b6', '#a78bfa', '#2dd4bf', '#f87171', '#94a3b8'] },
];
export const themeOf = data => THEMES.find(x => x.id === data.theme) || THEMES[0];

const rgb = h => { const s = h.replace('#', ''); const f = s.length === 3 ? [...s].map(c => c + c).join('') : s; return [0, 2, 4].map(i => parseInt(f.slice(i, i + 2), 16) || 0); };
const hex = a => '#' + a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
/** a moved towards b by k (0–1). */
export const mix = (a, b, k) => { const p = rgb(a), q = rgb(b); return hex(p.map((v, i) => v + (q[i] - v) * k)); };
const lum = h => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** Black or white, whichever reads better on the colour (white is preferred while it is readable). */
export const inkOn = bg => (contrast('#ffffff', bg) >= 3.6 || contrast('#ffffff', bg) > contrast('#18181b', bg) ? '#ffffff' : '#18181b');

export const LOOKS = [['soft', 'Soft'], ['solid', 'Filled'], ['outline', 'Outline'], ['plain', 'Plain']];

/** Fill, outline and text colour for a slot and look. */
export function lookColors(theme, slot, look) {
  const base = theme.colors[(slot || 0) % theme.colors.length];
  if (look === 'solid') return { fill: base, stroke: base, color: inkOn(base) };
  if (look === 'outline') return { fill: theme.bg, stroke: base, color: theme.ink };
  if (look === 'plain') return { fill: null, stroke: null, color: theme.ink };
  return { fill: mix(base, theme.bg, theme.dark ? 0.78 : 0.86), stroke: base, color: theme.ink };
}
