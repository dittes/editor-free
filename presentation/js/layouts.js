// layouts.js
// The eight slide layouts. A layout places role-tagged objects (title, subtitle,
// body, body2, image, …); switching layouts moves existing text into the new places.

import { newText, newShape, paras, uid } from './doc.js';

export const LAYOUTS = [
  { id: 'title', name: 'Title slide', icon: 'layoutTitle' },
  { id: 'titleContent', name: 'Title and content', icon: 'layoutContent' },
  { id: 'twoColumn', name: 'Two columns', icon: 'layoutTwo' },
  { id: 'section', name: 'Section header', icon: 'layoutSection' },
  { id: 'comparison', name: 'Comparison', icon: 'layoutCompare' },
  { id: 'imageText', name: 'Image and text', icon: 'layoutImage' },
  { id: 'statement', name: 'Big statement', icon: 'layoutQuote' },
  { id: 'blank', name: 'Blank', icon: 'layoutBlank' },
];

export const PLACEHOLDER_TEXT = {
  title: 'Click to add title',
  subtitle: 'Click to add subtitle',
  body: 'Click to add text',
  body2: 'Click to add text',
  head1: 'Click to add heading',
  head2: 'Click to add heading',
  image: 'Double-click to add an image',
  statement: 'Click to add a statement',
  caption: 'Click to add a caption',
};

const T = (role, o) => newText({ role, ...o });

/** Fresh placeholder objects for a layout. `text` holds text by role to keep. */
export function layoutObjects(id, text = {}) {
  const p = (role, opts = {}) => (text[role] ? JSON.parse(JSON.stringify(text[role])) : paras('', opts));
  switch (id) {
    case 'title': return [
      T('title', { x: 0.08, y: 0.3, w: 0.84, h: 0.22, font: 'heading', size: 44, valign: 'bottom', paras: p('title', { align: 'center' }) }),
      T('subtitle', { x: 0.12, y: 0.55, w: 0.76, h: 0.12, size: 22, color: 'muted', paras: p('subtitle', { align: 'center' }) }),
    ];
    case 'titleContent': return [
      T('title', { x: 0.06, y: 0.07, w: 0.88, h: 0.14, font: 'heading', size: 34, valign: 'middle', paras: p('title') }),
      T('body', { x: 0.06, y: 0.26, w: 0.88, h: 0.64, size: 22, paras: p('body', { bullets: true }) }),
    ];
    case 'twoColumn': return [
      T('title', { x: 0.06, y: 0.07, w: 0.88, h: 0.14, font: 'heading', size: 34, valign: 'middle', paras: p('title') }),
      T('body', { x: 0.06, y: 0.26, w: 0.42, h: 0.64, size: 20, paras: p('body', { bullets: true }) }),
      T('body2', { x: 0.52, y: 0.26, w: 0.42, h: 0.64, size: 20, paras: p('body2', { bullets: true }) }),
    ];
    case 'section': return [
      { ...newShape('rect', { x: 0.06, y: 0.42, w: 0.08, h: 0.012, fill: 'accent' }), role: 'decor' },
      T('title', { x: 0.06, y: 0.46, w: 0.8, h: 0.2, font: 'heading', size: 44, paras: p('title') }),
      T('subtitle', { x: 0.06, y: 0.66, w: 0.8, h: 0.1, size: 20, color: 'muted', paras: p('subtitle') }),
    ];
    case 'comparison': return [
      T('title', { x: 0.06, y: 0.07, w: 0.88, h: 0.14, font: 'heading', size: 34, valign: 'middle', paras: p('title') }),
      T('head1', { x: 0.06, y: 0.25, w: 0.42, h: 0.08, font: 'heading', size: 22, color: 'accent', paras: p('head1') }),
      T('body', { x: 0.06, y: 0.34, w: 0.42, h: 0.56, size: 20, paras: p('body', { bullets: true }) }),
      T('head2', { x: 0.52, y: 0.25, w: 0.42, h: 0.08, font: 'heading', size: 22, color: 'accent', paras: p('head2') }),
      T('body2', { x: 0.52, y: 0.34, w: 0.42, h: 0.56, size: 20, paras: p('body2', { bullets: true }) }),
    ];
    case 'imageText': return [
      { ...newShape('rect', { x: 0, y: 0, w: 0.46, h: 1, fill: 'surface' }), role: 'image' },
      T('title', { x: 0.52, y: 0.14, w: 0.42, h: 0.2, font: 'heading', size: 34, valign: 'bottom', paras: p('title') }),
      T('body', { x: 0.52, y: 0.38, w: 0.42, h: 0.5, size: 20, paras: p('body') }),
    ];
    case 'statement': return [
      T('statement', { x: 0.1, y: 0.25, w: 0.8, h: 0.36, font: 'heading', size: 48, valign: 'middle', paras: p('statement', { align: 'center' }) }),
      T('caption', { x: 0.2, y: 0.66, w: 0.6, h: 0.08, size: 20, color: 'muted', paras: p('caption', { align: 'center' }) }),
    ];
    default: return [];
  }
}

/** Switch a slide to another layout, keeping its text and any free objects. */
export function applyLayout(slide, id) {
  const text = {};
  const keep = [];
  for (const o of slide.objects) {
    if (o.role && o.role !== 'decor' && o.role !== 'image' && o.paras) text[o.role] = o.paras;
    else if (!o.role) keep.push(o);
  }
  // Map roles that the new layout lacks onto ones it has
  if (!text.statement && text.title && id === 'statement') { text.statement = text.title; delete text.title; }
  if (text.statement && id !== 'statement' && !text.title) text.title = text.statement;
  if (text.body && !['titleContent', 'twoColumn', 'comparison', 'imageText'].includes(id) && !text.subtitle) text.subtitle = text.body;
  if (text.subtitle && ['titleContent', 'twoColumn', 'comparison', 'imageText'].includes(id) && !text.body) text.body = text.subtitle;
  const placed = layoutObjects(id, text).map(o => ({ ...o, id: o.id || uid() }));
  slide.objects = [...placed, ...keep];
  slide.layout = id;
}

/** A new slide's objects for a layout, with optional text by role. */
export function slideFromLayout(id, text = {}) {
  const t = {};
  for (const [k, v] of Object.entries(text)) t[k] = typeof v === 'string' ? paras(v, { bullets: k.startsWith('body') && v.includes('\n'), align: ['title', 'subtitle', 'statement', 'caption'].includes(k) && (id === 'title' || id === 'statement') ? 'center' : 'left' }) : v;
  return layoutObjects(id, t);
}
