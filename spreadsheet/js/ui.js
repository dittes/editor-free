// The application shell is shared by all editor-free.com apps.
export * from '../../shared/ui.js';

import { el as _el } from '../../shared/ui.js';
/** A <select> whose labels are data (column names, sizes), so they are not translated. */
export function plainSelect(options, value, onChange) {
  const s = _el('select.input', options.map(([v, l]) => _el('option', { value: v, selected: String(v) === String(value) }, l)));
  if (onChange) s.addEventListener('change', () => onChange(s.value));
  return s;
}
