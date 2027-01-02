// ui.js
// Generic desktop-style UI pieces: element helper, menus, dialogs, toasts,
// tooltips, progress, colour pickers.

// Icons differ per app, so they come from the app's own js/icons.js.
const { icon } = await import(new URL('js/icons.js', document.baseURI).href);
import { t } from './i18n.js';
import { relayout } from './names.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** el('div.cls#id', {props}, ...children) */
export function el(spec, props, ...children) {
  const m = spec.match(/^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i);
  const node = document.createElement(m?.[1] || 'div');
  for (const part of (m?.[2] || '').match(/[.#][\w-]+/g) || []) {
    if (part[0] === '.') node.classList.add(part.slice(1)); else node.id = part.slice(1);
  }
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) {
    children.unshift(props); props = null;
  }
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) {
        if (sk.startsWith('--')) node.style.setProperty(sk, sv); else node.style[sk] = sv;
      }
    }
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k in node && typeof v !== 'string') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

/** Safari cannot write WebP pictures: its canvas hands back a PNG without saying so. */
let webp = null;
export const canWebp = () => (webp ??= document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp'));

// iPhones and iPads zoom the whole app when a field with letters under 16 px gets the focus. Two fingers still zoom there.
if (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) {
  const m = document.querySelector('meta[name=viewport]');
  if (m && !/maximum-scale/.test(m.content)) m.content += ', maximum-scale=1';
}

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export function keyLabel(combo) {
  if (!combo) return '';
  return combo.split('+').map(k => {
    if (k === 'Mod') return isMac ? '⌘' : t('Ctrl');
    if (k === 'Shift') return isMac ? '⇧' : t('Shift');
    if (k === 'Alt') return isMac ? '⌥' : 'Alt';
    if (k === 'Delete') return isMac ? '⌫' : t('Del');
    if (k === 'Space') return t('Space');
    if (k === 'Home' || k === 'End') return t(`${k} key`);
    return k.length === 1 ? k.toUpperCase() : k;
  }).join(isMac ? '' : '+');
}

// ─── Tooltips ─────────────────────────────────────────────────────────────────

let tipTimer = 0;
export function initTooltips() {
  const tip = $('#tooltip');
  const show = target => {
    const text = target.dataset.tip;
    if (!text) return;
    tip.innerHTML = '';
    tip.append(t(text));
    if (target.dataset.key) tip.append(el('span.kbd', keyLabel(target.dataset.key)));
    tip.classList.add('show');
    const r = target.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    let x = r.left + r.width / 2 - tr.width / 2;
    x = Math.max(6, Math.min(innerWidth - tr.width - 6, x));
    let y = r.bottom + 6;
    if (y + tr.height > innerHeight - 4) y = r.top - tr.height - 6;
    tip.style.transform = `translate(${x}px, ${y}px)`;
  };
  document.addEventListener('pointerover', e => {
    const target = e.target.closest?.('[data-tip]');
    clearTimeout(tipTimer);
    if (!target) { tip.classList.remove('show'); return; }
    tipTimer = setTimeout(() => show(target), tip.classList.contains('show') ? 50 : 550);
  });
  document.addEventListener('pointerdown', () => { clearTimeout(tipTimer); tip.classList.remove('show'); }, true);
}

// ─── Menus ────────────────────────────────────────────────────────────────────

let openMenu = null;

export function closeMenus() {
  if (!openMenu) return;
  openMenu.el.remove();
  openMenu.onClose?.();
  openMenu = null;
  document.querySelectorAll('.menubar .open').forEach(n => n.classList.remove('open'));
}

/**
 * items: [{label, icon, key, action, disabled, checked, submenu:[...]}, '-' ]
 */
function closeMenusSilently() {
  if (!openMenu) return;
  openMenu.el.remove();
  openMenu = null;
}

export function showMenu(items, x, y, { onClose, minWidth, align = 'left' } = {}) {
  closeMenus();
  const menu = buildMenu(items);
  document.body.append(menu);
  if (minWidth) menu.style.minWidth = `${minWidth}px`;
  placeMenu(menu, x, y, align);
  openMenu = { el: menu, onClose };
  menu.focus({ preventScroll: true });
  return menu;
}

function placeMenu(menu, x, y, align) {
  const r = menu.getBoundingClientRect();
  if (align === 'right') x -= r.width;
  x = Math.max(4, Math.min(x, innerWidth - r.width - 4));
  if (y + r.height > innerHeight - 4) y = Math.max(4, innerHeight - r.height - 4);
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
}

function buildMenu(items) {
  const menu = el('div.menu', { role: 'menu', tabindex: -1 });
  let active = -1;
  const rows = [];
  for (const item of items) {
    if (!item) continue;
    if (item === '-') { menu.append(el('div.menu-sep')); continue; }
    if (item.header) { menu.append(el('div.menu-header', t(item.header))); continue; }
    const disabled = typeof item.disabled === 'function' ? item.disabled() : item.disabled;
    const checked = typeof item.checked === 'function' ? item.checked() : item.checked;
    const row = el('div.menu-item', { role: 'menuitem', 'aria-disabled': disabled ? 'true' : null },
      el('span.mi-check', checked ? { html: icon('check', 14) } : null),
      el('span.mi-icon', item.image ? el('img', { src: item.image, alt: '', width: 16, height: 16 }) : item.svg ? { html: item.svg } : item.icon ? { html: icon(item.icon, 16) } : null),
      el('span.mi-label', item.raw ? item.label : t(item.label)),
      el('span.mi-key', item.submenu ? { html: icon('chevronRight', 14) } : item.hint || keyLabel(item.key)),
    );
    if (disabled) row.classList.add('disabled');
    if (item.back) row.classList.add('menu-back');
    const activate = () => {
      if (disabled) return;
      if (item.submenu) return openSub();
      closeMenus();
      item.action?.();
    };
    let sub = null;
    const openSub = () => {
      if (document.body.classList.contains('mobile')) {
        // Phones: drill down in place instead of opening a menu beside this one
        const r = menu.getBoundingClientRect();
        const parent = openMenu;
        const back = { label: item.label, raw: item.raw, icon: 'chevronLeft', back: true, action: () => setTimeout(() => {
          const m = showMenu(items, r.left, r.top, { onClose: parent?.onClose });
          void m;
        }) };
        closeMenusSilently();
        const m = buildMenu([back, '-', ...item.submenu]);
        document.body.append(m);
        placeMenu(m, r.left, r.top, 'left');
        openMenu = { el: m, onClose: parent?.onClose };
        return;
      }
      if (sub) return;
      menu.querySelectorAll(':scope > .menu').forEach(n => n.remove());
      sub = buildMenu(item.submenu);
      sub.classList.add('submenu');
      menu.append(sub);
      const r = row.getBoundingClientRect();
      sub.style.position = 'fixed';
      const sr = sub.getBoundingClientRect();
      let x = r.right - 2;
      if (x + sr.width > innerWidth) x = r.left - sr.width + 2;
      sub.style.left = `${x}px`;
      sub.style.top = `${Math.min(r.top - 5, innerHeight - sr.height - 4)}px`;
    };
    row.addEventListener('click', e => { e.stopPropagation(); activate(); });
    row.addEventListener('pointerenter', () => {
      rows.forEach(r => r.el.classList.remove('hover'));
      row.classList.add('hover');
      active = rows.findIndex(r => r.el === row);
      menu.querySelectorAll(':scope > .menu').forEach(n => { if (n !== sub) n.remove(); });
      if (!item.submenu) { menu.querySelectorAll(':scope > .menu').forEach(n => n.remove()); }
      if (item.submenu && !disabled && !document.body.classList.contains('mobile')) { sub = null; openSub(); }
    });
    rows.push({ el: row, activate, disabled });
    menu.append(row);
  }
  menu.addEventListener('keydown', e => {
    const enabled = rows.filter(r => !r.disabled);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const cur = enabled.findIndex(r => r.el.classList.contains('hover'));
      const next = enabled[(cur + (e.key === 'ArrowDown' ? 1 : -1) + enabled.length) % enabled.length];
      rows.forEach(r => r.el.classList.remove('hover'));
      next?.el.classList.add('hover');
    } else if (e.key === 'Enter') {
      e.preventDefault();
      enabled.find(r => r.el.classList.contains('hover'))?.activate();
    } else if (e.key === 'Escape') {
      e.preventDefault(); closeMenus();
    }
  });
  void active;
  return menu;
}

document.addEventListener('pointerdown', e => {
  if (openMenu && !e.target.closest('.menu') && !e.target.closest('[data-menu-trigger]')) closeMenus();
}, true);
addEventListener('blur', closeMenus);
addEventListener('resize', closeMenus);

// ─── Toasts ───────────────────────────────────────────────────────────────────

export function toast(text, { kind = 'info', timeout = 3200, action } = {}) {
  const node = el(`div.toast.${kind}`, el('span', text));
  if (action) node.append(el('button.link-btn', { onclick: () => { action.run(); node.remove(); } }, action.label));
  $('#toasts').append(node);
  requestAnimationFrame(() => node.classList.add('show'));
  setTimeout(() => { node.classList.remove('show'); setTimeout(() => node.remove(), 300); }, timeout);
  return node;
}

// ─── Dialogs ──────────────────────────────────────────────────────────────────

/**
 * Modal dialog. body: Node. buttons: [{label, value, primary, danger}].
 * Resolves with the clicked button's value (or null on cancel/Escape).
 */
export function dialog({ title, body, buttons = [{ label: 'Cancel', value: null }, { label: 'OK', value: true, primary: true }], width = 440, onOpen, validate, className }) {
  return new Promise(resolve => {
    const prevFocus = document.activeElement;
    const close = value => {
      backdrop.classList.remove('show');
      setTimeout(() => backdrop.remove(), 150);
      document.removeEventListener('keydown', onKey, true);
      prevFocus?.focus?.({ preventScroll: true });
      resolve(value);
    };
    const footer = el('div.dlg-footer');
    for (const b of buttons) {
      if (b.spacer) { footer.append(el('div.grow')); continue; }
      const btn = el(`button.btn${b.primary ? '.primary' : ''}${b.danger ? '.danger' : ''}`, t(b.label));
      btn.addEventListener('click', async () => {
        if (b.value !== null && b.value !== undefined && validate) {
          const ok = await validate(b.value);
          if (!ok) return;
        }
        close(b.value ?? null);
      });
      footer.append(btn);
    }
    const box = el('div.dialog', { role: 'dialog', 'aria-modal': 'true', style: { width: `${width}px` } },
      el('div.dlg-head', el('div.dlg-title', t(title)),
        el('button.icon-btn.dlg-x', { html: icon('close', 16), 'aria-label': t('Close'), onclick: () => close(null) })),
      el('div.dlg-body', body),
      footer,
    );
    if (className) box.classList.add(className);
    const backdrop = el('div.backdrop', box);
    backdrop.addEventListener('pointerdown', e => { if (e.target === backdrop) box.classList.add('nudge'), setTimeout(() => box.classList.remove('nudge'), 200); });
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); }
      if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') {
        const primary = buttons.find(b => b.primary);
        if (primary) { e.preventDefault(); footer.querySelector('.primary')?.click(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    document.body.append(backdrop);
    requestAnimationFrame(() => backdrop.classList.add('show'));
    const first = box.querySelector('[autofocus], input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea');
    (first || footer.querySelector('.primary'))?.focus();
    onOpen?.(box, close);
  });
}

export async function confirmDialog(title, message, { ok = 'OK', danger = false, cancel = 'Cancel', extra } = {}) {
  const buttons = [];
  if (extra) buttons.push({ label: extra.label, value: extra.value }, { spacer: true });
  buttons.push({ label: cancel, value: null }, { label: ok, value: true, primary: !danger, danger });
  return dialog({ title, body: el('p.dlg-text', t(message)), buttons, width: 420 });
}

export async function promptDialog(title, label, value = '', { type = 'text', placeholder = '' } = {}) {
  const input = el('input.input', { type, value, placeholder });
  const res = await dialog({ title, body: field(label, input), onOpen: () => { input.select(); } });
  return res ? input.value : null;
}

// ─── Form controls ────────────────────────────────────────────────────────────

export function field(label, control, hint) {
  return el('label.field', el('span.field-label', t(label)), control, hint ? el('span.field-hint', t(hint)) : null);
}

export function row(...children) { return el('div.row', children); }

export function selectEl(options, value, onChange) {
  const s = el('select.input', options.map(([v, l]) => el('option', { value: v, selected: String(v) === String(value) }, t(l))));
  if (onChange) s.addEventListener('change', () => onChange(s.value));
  return s;
}

export function segmented(options, value, onChange) {
  const wrap = el('div.segmented', { role: 'radiogroup' });
  for (const [v, label, ic] of options) {
    const b = el('button', { type: 'button', role: 'radio', 'aria-checked': String(v === value), 'data-tip': ic ? label : null, html: ic ? icon(ic, 16) : null }, ic ? null : t(label));
    b.addEventListener('click', () => {
      wrap.querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', 'false'));
      b.setAttribute('aria-checked', 'true');
      onChange(v);
    });
    wrap.append(b);
  }
  return wrap;
}

export function checkboxEl(label, checked, onChange) {
  const input = el('input', { type: 'checkbox', checked });
  input.addEventListener('change', () => onChange?.(input.checked));
  const node = el('label.check', input, el('span', t(label)));
  node.input = input;
  return node;
}

export const PALETTE = ['#1f2328', '#868e96', '#ffffff', '#e03131', '#f76707', '#ffd43b', '#2f9e44', '#1c7ed6', '#7048e8', '#d6336c'];

/** Colour swatches plus a custom colour well. allowNone adds a "no colour" swatch. */
export function colorRow(value, onChange, { allowNone = false, palette = PALETTE } = {}) {
  const wrap = el('div.swatches');
  const mark = v => wrap.querySelectorAll('.sw').forEach(s => s.classList.toggle('on', s.dataset.v === String(v)));
  if (allowNone) {
    const none = el('button.sw.none', { type: 'button', 'data-v': 'null', 'data-tip': 'No colour' });
    none.addEventListener('click', () => { mark(null); onChange(null); });
    wrap.append(none);
  }
  for (const c of palette) {
    const s = el('button.sw', { type: 'button', 'data-v': c, style: { '--c': c }, 'aria-label': c });
    s.addEventListener('click', () => { mark(c); onChange(c); });
    wrap.append(s);
  }
  const custom = el('input.sw-custom', { type: 'color', value: value && value !== 'null' ? value : '#000000', 'data-tip': 'Custom colour' });
  custom.addEventListener('input', () => { mark(custom.value); onChange(custom.value); });
  wrap.append(custom);
  mark(value);
  return wrap;
}

export function slider(min, max, step, value, onChange, fmt = v => v) {
  const out = el('span.slider-val', fmt(value));
  const input = el('input.slider', { type: 'range', min, max, step, value });
  input.addEventListener('input', () => { out.textContent = fmt(+input.value); onChange(+input.value, false); });
  input.addEventListener('change', () => onChange(+input.value, true));
  return el('div.slider-row', input, out);
}

// ─── Progress ─────────────────────────────────────────────────────────────────

export function progress(label) {
  const bar = el('div.progress-bar', el('div.progress-fill'));
  const text = el('div.progress-label', t(label));
  const node = el('div.backdrop.show.progress-backdrop', el('div.progress-box', el('div.spinner'), text, bar));
  document.body.append(node);
  return {
    set(fraction, newLabel) {
      if (newLabel) text.textContent = t(newLabel);
      bar.firstChild.style.width = `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
      bar.classList.toggle('determinate', fraction > 0);
    },
    done() { node.remove(); },
  };
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

export const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r)));

export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// Held here while the dialog is open: a file input that nothing refers to can be cleared away before the choice arrives.
let picking = null;
export function pickFiles({ accept = '', multiple = false } = {}) {
  return new Promise(resolve => {
    const input = picking = el('input', { type: 'file', accept, multiple });
    input.addEventListener('change', () => resolve([...input.files]));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}

// ─── Toolbars that are too long for the window ───────────────────────────────
// Words differ in length from language to language. When a toolbar does not fit, the words of its buttons
// go from right to left (the icons stay), then the gaps, and only then it scrolls, with a fading edge as a hint.
function fitToolbar(bar) {
  const over = () => bar.scrollWidth > bar.clientWidth + 1;
  let had = false, frame = 0;
  const edges = () => {
    const x = bar.scrollLeft, rest = bar.scrollWidth - bar.clientWidth - x;
    bar.classList.toggle('more-left', x > 2);
    bar.classList.toggle('more-right', rest > 2);
  };
  const fit = () => {
    frame = 0;
    const x = bar.scrollLeft;
    bar.classList.remove('tight');
    for (const b of bar.querySelectorAll('.no-words')) b.classList.remove('no-words');
    let hides = false;
    if (!document.body.classList.contains('mobile') && bar.clientWidth && over()) {
      const words = [...bar.querySelectorAll('.tb-btn:not(.make, .tb-primary, .keep-words)')].filter(b => b.querySelector('svg') && b.querySelector('.tb-label')?.offsetWidth);
      while (words.length && over()) { words.pop().classList.add('no-words'); hides = true; }
      if (over()) bar.classList.add('tight');
    }
    bar.scrollLeft = x;
    edges();
    if (hides || had) relayout();
    had = hides;
  };
  const later = () => { frame ||= requestAnimationFrame(fit); };
  new ResizeObserver(later).observe(bar);
  new MutationObserver(later).observe(bar, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'style'] });
  document.fonts?.ready.then(later);
  bar.addEventListener('scroll', edges, { passive: true });
  bar.addEventListener('wheel', e => {                 // a mouse wheel turns up and down only
    if (e.deltaX || e.ctrlKey || !over()) return;
    e.preventDefault();
    bar.scrollLeft += e.deltaY;
  }, { passive: false });
}
for (const bar of document.querySelectorAll('#toolbar')) fitToolbar(bar);
