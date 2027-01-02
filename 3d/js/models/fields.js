// fields.js
// Short ways to describe the settings of a model. key = name in build(k, p), label = English text shown to the user.
export const num = (key, label, value, min, max, step = 1, unit = 'mm') => ({ key, label, type: 'num', value, min, max, step, unit });
export const count = (key, label, value, min, max) => num(key, label, value, min, max, 1, '');
export const angle = (key, label, value, min, max, step = 1) => num(key, label, value, min, max, step, '°');
export const pick = (key, label, value, options) => ({ key, label, type: 'pick', value, options });
export const yes = (key, label, value = true) => ({ key, label, type: 'yes', value });
export const words = (key, label, value, lines = 1) => ({ key, label, type: 'words', value, lines });
export const font = (value = 'poppins') => ({ key: 'font', label: 'Font', type: 'font', value });
/** A model: id, group, name, settings, and build(k, p) → a list of bodies { m, name?, color?, g? }. Same g = moves together. */
export const model = (id, cat, name, fields, build, extra = {}) => ({ id, cat, name, fields, build, ...extra });
