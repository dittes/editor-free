// templates.js
// Resume templates. A template is only a set of layout parameters for the layout
// engine (layout.js); switching templates never touches the content. Every
// template writes real text in reading order, so all of them are ATS-safe.

export const TEMPLATES = [
  {
    id: 'classic', name: 'Classic', desc: 'Centred header, thin rules, serif type',
    layout: 'single', header: 'center', heading: 'rule', dates: 'right', skills: 'inline',
    font: 'sourceSerif', accent: '#1f2937', nameScale: 2.3,
  },
  {
    id: 'modern', name: 'Modern', desc: 'Tinted sidebar for contact details and skills',
    layout: 'left', side: 0.32, sideBg: 'tint', header: 'left', heading: 'caps', dates: 'right', skills: 'bars',
    font: 'inter', accent: '#4f46e5', nameScale: 2.4,
  },
  {
    id: 'minimal', name: 'Minimal', desc: 'Lots of white space, quiet headings',
    layout: 'single', header: 'left', heading: 'quiet', dates: 'right', skills: 'inline',
    font: 'inter', accent: '#0f766e', nameScale: 2.2,
  },
  {
    id: 'executive', name: 'Executive', desc: 'Strong colour band with your name',
    layout: 'single', header: 'banner', heading: 'bar', dates: 'right', skills: 'inline',
    font: 'plex', accent: '#1e3a8a', nameScale: 2.3,
  },
  {
    id: 'timeline', name: 'Timeline', desc: 'Dates in their own column on the left',
    layout: 'single', header: 'left', heading: 'underline', dates: 'left', skills: 'tags',
    font: 'plex', accent: '#b45309', nameScale: 2.3,
  },
  {
    id: 'compact', name: 'Compact', desc: 'Two columns that fit a lot on one page',
    layout: 'right', side: 0.3, sideBg: 'rule', header: 'split', heading: 'caps', dates: 'right', skills: 'list',
    font: 'inter', accent: '#be123c', nameScale: 2.1, fontSize: 9.5,
  },
  {
    id: 'elegant', name: 'Elegant', desc: 'Serif type with centred headings',
    layout: 'single', header: 'center', heading: 'center', dates: 'below', skills: 'inline',
    font: 'sourceSerif', accent: '#6d28d9', nameScale: 2.4, nameTracking: 0.12, nameCaps: true,
  },
  {
    id: 'tech', name: 'Tech', desc: 'Contacts on the right, skill tags',
    layout: 'single', header: 'split', heading: 'fill', dates: 'right', skills: 'tags',
    font: 'plex', accent: '#0369a1', nameScale: 2.2,
  },
  {
    id: 'contrast', name: 'Contrast', desc: 'Dark sidebar with light text',
    layout: 'left', side: 0.33, sideBg: 'accent', header: 'left', heading: 'caps', dates: 'right', skills: 'bars',
    font: 'inter', accent: '#334155', nameScale: 2.4,
  },
  {
    id: 'plain', name: 'Plain ATS', desc: 'The safest layout for strict applicant tracking systems',
    layout: 'single', header: 'left', heading: 'plain', dates: 'below', skills: 'inline',
    font: 'dejavu', accent: '#111827', nameScale: 2.0,
  },
];

export const ACCENTS = ['#4f46e5', '#2563eb', '#0369a1', '#0f766e', '#15803d', '#b45309', '#be123c', '#6d28d9', '#334155', '#111827'];
export const ACCENT_NAMES = ['Indigo', 'Blue', 'Ocean', 'Teal', 'Green', 'Amber', 'Rose', 'Violet', 'Slate', 'Black'];

export function template(id) {
  return TEMPLATES.find(t => t.id === id) || TEMPLATES[0];
}
