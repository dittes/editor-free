// phone.js (Invoice, Resume, Document and PDF Studio)
// Comfortable editing on small screens (body.mobile):
//   - the app stays above the on-screen keyboard (--vvt, --vvh, body.kb, body.short)
//   - phoneViews(): the switch in the status bar between large fields or flowing text and the page
//   - dock: one field of the page at a readable size, right above the keyboard
// Nothing here does anything on larger screens. Styles: phone.css.

import { el } from './ui.js';
import { APP_ID, LANG } from './i18n.js';

const WORDS = {
  de: { 'More tools': 'Weitere Werkzeuge', 'Fill in': 'Ausfüllen', Page: 'Seite', Pages: 'Seiten', Text: 'Text', View: 'Ansicht', Done: 'Fertig', Back: 'Zurück', 'Previous field': 'Vorheriges Feld', 'Next field': 'Nächstes Feld', 'All fields': 'Alle Felder', 'Edit text': 'Text bearbeiten', 'Form field': 'Formularfeld', Hidden: 'Ausgeblendet', 'Add another item': 'Weitere Position', Title: 'Titel' },
  fr: { 'More tools': 'Autres outils', 'Fill in': 'Remplir', Page: 'Page', Pages: 'Pages', Text: 'Texte', View: 'Affichage', Done: 'Terminé', Back: 'Retour', 'Previous field': 'Champ précédent', 'Next field': 'Champ suivant', 'All fields': 'Tous les champs', 'Edit text': 'Modifier le texte', 'Form field': 'Champ de formulaire', Hidden: 'Masquée', 'Add another item': 'Ajouter une autre ligne', Title: 'Titre' },
  es: { 'More tools': 'Más herramientas', 'Fill in': 'Rellenar', Page: 'Página', Pages: 'Páginas', Text: 'Texto', View: 'Vista', Done: 'Listo', Back: 'Atrás', 'Previous field': 'Campo anterior', 'Next field': 'Campo siguiente', 'All fields': 'Todos los campos', 'Edit text': 'Editar texto', 'Form field': 'Campo de formulario', Hidden: 'Oculta', 'Add another item': 'Añadir otra línea', Title: 'Título' },
  cs: { 'More tools': 'Další nástroje', 'Fill in': 'Vyplnit', Page: 'Stránka', Pages: 'Stránky', Text: 'Text', View: 'Zobrazení', Done: 'Hotovo', Back: 'Zpět', 'Previous field': 'Předchozí pole', 'Next field': 'Další pole', 'All fields': 'Všechna pole', 'Edit text': 'Upravit text', 'Form field': 'Pole formuláře', Hidden: 'Skryto', 'Add another item': 'Přidat další položku', Title: 'Název' },
  pl: { 'More tools': 'Więcej narzędzi', 'Fill in': 'Wypełnij', Page: 'Strona', Pages: 'Strony', Text: 'Tekst', View: 'Widok', Done: 'Gotowe', Back: 'Wstecz', 'Previous field': 'Poprzednie pole', 'Next field': 'Następne pole', 'All fields': 'Wszystkie pola', 'Edit text': 'Edytuj tekst', 'Form field': 'Pole formularza', Hidden: 'Ukryta', 'Add another item': 'Dodaj kolejną pozycję', Title: 'Tytuł' },
};
/** The phone layout's own words; they are the same in every app. */
export const pt = s => WORDS[LANG]?.[s] ?? s;

const body = document.body, root = document.documentElement;
export const isPhone = () => body.classList.contains('mobile');

// ─── The on-screen keyboard ───────────────────────────────────────────────────
// Phones lay the keyboard over the page instead of making it smaller, so the app is given the part that stays visible.

const vv = window.visualViewport;
let full = 0, width = 0;   // the height without a keyboard, for the current width
function fitKeyboard() {
  if (!vv || vv.scale > 1.05) return;   // zoomed in with two fingers: leave everything where it is
  if (width !== innerWidth) { width = innerWidth; full = 0; }
  full = Math.max(full, innerHeight, vv.height);
  const on = isPhone() && full - vv.height > 120;
  root.style.setProperty('--vvt', `${on ? vv.offsetTop : 0}px`);
  root.style.setProperty('--vvh', `${vv.height}px`);
  const was = body.classList.contains('kb');
  body.classList.toggle('kb', on);
  body.classList.toggle('short', on && vv.height < 340);
  if (on && !was) requestAnimationFrame(() => { const n = document.activeElement; if (n?.closest?.('.inspector, .dialog, .sidebar')) n.scrollIntoView({ block: 'center' }); });
}
vv?.addEventListener('resize', fitKeyboard);
vv?.addEventListener('scroll', fitKeyboard);

// ─── Two ways to look at a document ───────────────────────────────────────────

/** `views` is [[id, label], …], the first one is shown at first. Returns { current, set, control }. */
export function phoneViews(views, onChange) {
  const key = `${APP_ID}.phoneView`, ids = views.map(v => v[0]);
  let now = localStorage.getItem(key);
  if (!ids.includes(now)) now = ids[0];
  const box = el('div.m-views.m-only', { role: 'radiogroup', 'aria-label': pt('View') }, ...views.map(([id, label]) => el('button', { type: 'button', role: 'radio', dataset: { view: id }, onclick: () => set(id) }, pt(label))));
  const show = () => {
    for (const id of ids) body.classList.toggle(`v-${id}`, id === now);
    for (const b of box.children) b.setAttribute('aria-checked', String(b.dataset.view === now));
  };
  function set(id) {
    if (id === now) return;
    now = id;
    try { localStorage.setItem(key, id); } catch { /* only remembered for now */ }
    show();
    onChange(id);
  }
  show();
  return { control: box, set, /** The view in use, or null on larger screens. */ get current() { return isPhone() ? now : null; } };
}

// ─── One field above the keyboard ─────────────────────────────────────────────

const ICON = { up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', list: 'M4 6h16M4 12h16M4 18h10' };
const svg = d => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
/** A button that leaves the focus, and with it the keyboard, where it is. */
function key(name, d, run) {
  const b = el('button.icon-btn', { type: 'button', 'aria-label': pt(name), html: svg(d), onclick: run });
  b.addEventListener('pointerdown', e => e.preventDefault());
  b.addEventListener('mousedown', e => e.preventDefault());
  return b;
}

export const dock = {
  box: null,
  /** Shows `node` (an input, a textarea or editable text). `prev`, `next` and `all` are optional. */
  open({ label, node, prev, next, all, done }) {
    this.box?.remove();
    const ok = el('button.btn.primary', { type: 'button', onclick: done }, pt('Done'));
    ok.addEventListener('pointerdown', e => e.preventDefault());
    const was = body.classList.contains('docked');
    this.box = el('div.dock', { role: 'group', 'aria-label': label },
      el('div.dock-head', prev ? key('Previous field', ICON.up, prev) : null, next ? key('Next field', ICON.down, next) : null, el('span.dock-label', label), all ? key('All fields', ICON.list, all) : null, ok),
      el('div.dock-body', node));
    if (was) this.box.classList.add('still');
    node.classList.add('dock-field');
    if (node.localName === 'textarea') { const grow = () => { node.style.height = 'auto'; node.style.height = `${node.scrollHeight + 2}px`; }; node.addEventListener('input', grow); requestAnimationFrame(grow); }
    document.querySelector('#workspace').append(this.box);
    body.classList.add('docked');
    this.size ??= new ResizeObserver(() => root.style.setProperty('--dock', `${this.box?.offsetHeight || 0}px`));
    this.size.disconnect(); this.size.observe(this.box);
    root.style.setProperty('--dock', `${this.box.offsetHeight}px`);
  },
  close() { this.box?.remove(); this.box = null; body.classList.remove('docked'); },
  get isOpen() { return !!this.box; },
};

/** Scrolls `view` so that `node` can be seen in it, with some room around it. */
export function bringIntoView(view, node) {
  if (!node) return;
  const r = node.getBoundingClientRect(), v = view.getBoundingClientRect(), pad = Math.min(40, v.height / 5);
  if (r.top < v.top + pad) view.scrollTop -= v.top + pad - r.top;
  else if (r.bottom > v.bottom - pad) view.scrollTop += Math.min(r.bottom - v.bottom + pad, r.top - v.top - pad);
  if (r.left < v.left + 8) view.scrollLeft -= v.left + 8 - r.left;
  else if (r.right > v.right - 8) view.scrollLeft += Math.min(r.right - v.right + 8, r.left - v.left - 8);
}

/** In a form on a phone, the keyboard's Enter key goes to the next field. */
export function enterGoesOn(form) {
  form.addEventListener('focusin', e => { if (isPhone() && e.target.matches('input.input')) e.target.enterKeyHint = 'next'; });
  form.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing || !isPhone() || !e.target.matches('input.input')) return;
    const list = [...form.querySelectorAll('input.input, textarea.input')].filter(n => n.offsetParent && !n.disabled), n = list[list.indexOf(e.target) + 1];
    e.preventDefault();
    if (n) { n.focus({ preventScroll: true }); n.scrollIntoView({ block: 'center' }); } else e.target.blur();
  });
}
