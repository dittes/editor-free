// store.js
// Shared application state and a tiny event bus.

import { LANG } from './i18n.js';

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

export const state = { docs: [], active: null };

export function prefs(key, value) {
  const k = `3dstudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}

// ─── Lengths: always millimetres inside, shown in mm or inch ───
export const inch = () => prefs('unit') === 'in';
export const unitName = () => (inch() ? 'in' : 'mm');
export const toShown = mm => (inch() ? +(mm / 25.4).toFixed(3) : +mm.toFixed(2));
export const fromShown = v => (inch() ? v * 25.4 : v);
/** A number as it is written in the chosen language, with at most d decimals. */
export const num = (v, d) => v.toLocaleString(LANG, { maximumFractionDigits: d, useGrouping: false });
export const len = mm => `${num(toShown(mm), 3)} ${unitName()}`;
/** 120 × 80 × 35 mm */
export const dims = s => `${s.map(v => (inch() ? num(v / 25.4, 2) : num(v, 1))).join(' × ')} ${unitName()}`;
