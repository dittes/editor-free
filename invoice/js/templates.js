// templates.js
// Designs. Every one keeps the customer's address where the window of a DIN long
// envelope is (DIN 5008), so printed documents can be posted. The layout engine
// reads these settings; it has no code for a particular template.
//   head:   none | bar (thin strip on top) | block (coloured header) | side (strip on the left)
//   logo:   right | left | center
//   table:  lines | filled | zebra | plain | dark
//   totals: plain | filled | rule

export const TEMPLATES = [
  { id: 'classic', name: 'Classic', desc: 'Business letter, logo on the right', font: 'inter', accent: '#1f5fbf', size: 9.5, head: 'none', logo: 'right', table: 'lines', totals: 'rule' },
  { id: 'modern', name: 'Modern', desc: 'Accent strip and filled table header', font: 'inter', accent: '#0f766e', size: 9.5, head: 'bar', logo: 'left', table: 'filled', totals: 'filled' },
  { id: 'bold', name: 'Bold', desc: 'Large title in a coloured header', font: 'inter', accent: '#7c3aed', size: 9.5, head: 'block', logo: 'right', table: 'zebra', totals: 'filled' },
  { id: 'elegant', name: 'Elegant', desc: 'Serif type, centred logo, fine lines', font: 'sourceSerif', accent: '#7a5c2e', size: 10.5, head: 'none', logo: 'center', table: 'lines', totals: 'rule', light: true },
  { id: 'minimal', name: 'Minimal', desc: 'Plenty of white, almost no lines', font: 'plex', accent: '#111827', size: 9.5, head: 'none', logo: 'left', table: 'plain', totals: 'plain', light: true },
  { id: 'stripe', name: 'Stripe', desc: 'Coloured edge and striped rows', font: 'plex', accent: '#c2410c', size: 9.5, head: 'side', logo: 'right', table: 'zebra', totals: 'rule' },
  { id: 'compact', name: 'Compact', desc: 'Small type for many items', font: 'plex', accent: '#334155', size: 8.5, head: 'bar', logo: 'right', table: 'dark', totals: 'plain', tight: true },
];
export const template = id => TEMPLATES.find(x => x.id === id) || TEMPLATES[0];
export const ACCENTS = ['#1f5fbf', '#0f766e', '#2f7d32', '#7a5c2e', '#c2410c', '#b91c1c', '#be185d', '#7c3aed', '#334155', '#111827'];
