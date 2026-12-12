// themes.js
// Deck themes (colours and fonts) and the three self-hosted font families.

export const FONTS = ['Inter', 'Plus Jakarta Sans', 'Source Serif 4'];
const STACKS = {
  'Inter': '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif',
  'Plus Jakarta Sans': '"Plus Jakarta Sans", "Inter", system-ui, -apple-system, "Segoe UI", Arial, sans-serif',
  'Source Serif 4': '"Source Serif 4", Georgia, "Times New Roman", serif',
};
export const fontStack = name => STACKS[name] || `"${name}", ${STACKS.Inter}`;

/** colors: bg, surface, text, muted, accent, accent2 */
export const THEMES = [
  { id: 'coral', name: 'Coral', colors: { bg: '#ffffff', surface: '#fef2f2', text: '#1f2937', muted: '#6b7280', accent: '#dc2626', accent2: '#f59e0b' }, headingFont: 'Plus Jakarta Sans', bodyFont: 'Inter' },
  { id: 'midnight', name: 'Midnight', colors: { bg: '#0b1020', surface: '#161d33', text: '#f8fafc', muted: '#94a3b8', accent: '#38bdf8', accent2: '#a78bfa' }, headingFont: 'Plus Jakarta Sans', bodyFont: 'Inter' },
  { id: 'paper', name: 'Paper', colors: { bg: '#fbf8f3', surface: '#f1ebe0', text: '#2b2620', muted: '#7a6f61', accent: '#b45309', accent2: '#0f766e' }, headingFont: 'Source Serif 4', bodyFont: 'Inter' },
  { id: 'forest', name: 'Forest', colors: { bg: '#f6faf7', surface: '#e3f1e7', text: '#14281d', muted: '#557063', accent: '#15803d', accent2: '#ca8a04' }, headingFont: 'Plus Jakarta Sans', bodyFont: 'Inter' },
  { id: 'ocean', name: 'Ocean', colors: { bg: '#ffffff', surface: '#eff6ff', text: '#0f172a', muted: '#64748b', accent: '#2563eb', accent2: '#06b6d4' }, headingFont: 'Inter', bodyFont: 'Inter' },
  { id: 'graphite', name: 'Graphite', colors: { bg: '#18181b', surface: '#27272a', text: '#fafafa', muted: '#a1a1aa', accent: '#f97316', accent2: '#facc15' }, headingFont: 'Inter', bodyFont: 'Inter' },
  { id: 'lavender', name: 'Lavender', colors: { bg: '#faf8ff', surface: '#efe9fe', text: '#1e1b4b', muted: '#6b6894', accent: '#7c3aed', accent2: '#db2777' }, headingFont: 'Plus Jakarta Sans', bodyFont: 'Plus Jakarta Sans' },
  { id: 'editorial', name: 'Editorial', colors: { bg: '#ffffff', surface: '#f4f4f5', text: '#111111', muted: '#71717a', accent: '#111111', accent2: '#dc2626' }, headingFont: 'Source Serif 4', bodyFont: 'Source Serif 4' },
];

export const themeById = id => THEMES.find(t => t.id === id) || THEMES[0];
export const cloneTheme = th => JSON.parse(JSON.stringify(th));

export const THEME_KEYS = ['bg', 'surface', 'text', 'muted', 'accent', 'accent2'];

/** A colour value is '#rrggbb', a theme key ('accent', 'text', …) or null. */
export function resolveColor(c, theme, fallback = null) {
  if (!c) return fallback;
  if (THEME_KEYS.includes(c)) return theme.colors[c];
  return c;
}

/** Readable text colour (black or white) on a background. */
export function contrastOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#111111' : '#ffffff';
}

/** Mix a colour with white (amount > 0) or black (amount < 0). */
export function tint(hex, amount) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(amount >= 0 ? v + (255 - v) * amount : v * (1 + amount)));
  return `#${ch.map(v => v.toString(16).padStart(2, '0')).join('')}`;
}
