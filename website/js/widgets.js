// widgets.js
// Small form helpers for Website Studio that complement ui.js.

import { el } from './ui.js';
import { t } from './i18n.js';

/** <select> whose labels are shown as given (file names, class names, or text already translated). */
export function selectRaw(options, value, onChange) {
  const s = el('select.input', options.map(([v, l]) => el('option', { value: v, selected: String(v) === String(value ?? '') }, l)));
  if (onChange) s.addEventListener('change', () => onChange(s.value));
  return s;
}

/** Translate the labels of [value, label] pairs. */
export const tr = list => list.map(([v, l, ...rest]) => [v, t(l), ...rest]);

/** Set a form control's live value (el() would only set the attribute, which a textarea ignores). */
export function withValue(node, value) { node.value = value ?? ''; return node; }

/** Shown in place of an image whose file is not part of the site. */
export const MISSING_IMG = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200"><rect width="320" height="200" fill="#f1f5f9"/><g fill="none" stroke="#94a3b8" stroke-width="6" stroke-linejoin="round"><rect x="120" y="62" width="80" height="64" rx="8"/><path d="M128 118l22-24 16 16 10-10 16 18"/></g><text x="160" y="160" font-family="system-ui,sans-serif" font-size="14" fill="#64748b" text-anchor="middle">Image not found</text></svg>')}`;
/** A relative address (not http:, data:, blob:, // or #). */
export const isLocalRef = v => !!v.trim() && !/^\s*(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(v);

/** A full HTML document made safe for a sandboxed preview frame: no scripts, no
 *  event handlers, and no requests for relative files that are not in the site. */
export function inertDocument(html) {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('script, noscript').forEach(n => n.remove());
  d.querySelectorAll('link[href]').forEach(n => { if (isLocalRef(n.getAttribute('href'))) n.remove(); });
  for (const n of d.querySelectorAll('*')) {
    for (const a of [...n.attributes]) {
      if (/^on/i.test(a.name)) n.removeAttribute(a.name);
      else if (['src', 'poster'].includes(a.name) && isLocalRef(a.value)) n.setAttribute(a.name, MISSING_IMG);
      else if (a.name === 'srcset' && isLocalRef(a.value)) n.removeAttribute(a.name);
    }
  }
  d.querySelectorAll('style').forEach(st => { st.textContent = st.textContent.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (m, q, u) => isLocalRef(u) ? 'url("data:,")' : m); });
  return `<!DOCTYPE html>\n${d.documentElement.outerHTML}`;
}
