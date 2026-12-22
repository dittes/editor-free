// suite.js (shared): the editor-free.com parts of every app's title bar, plus page-view counting.
//  - The app icon (top left) opens a menu with all editors and the main page.
//  - A language button switches the interface language for the whole suite.
// Loaded by each app's index.html.
import { pageview } from './stats.js';

export const APPS = [
  ['pdf', 'PDF Studio'], ['spreadsheet', 'Spreadsheet Studio'], ['presentation', 'Presentation Studio'],
  ['resume', 'Resume Studio'], ['photo', 'Photo Studio'], ['drawing', 'Drawing Studio'], ['video', 'Video Studio'], ['audio', 'Audio Studio'], ['midi', 'MIDI Studio'],
  ['pdf', 'PDF Studio'], ['document', 'Document Studio'], ['spreadsheet', 'Spreadsheet Studio'], ['presentation', 'Presentation Studio'],
  ['resume', 'Resume Studio'], ['photo', 'Photo Studio'], ['video', 'Video Studio'], ['audio', 'Audio Studio'], ['midi', 'MIDI Studio'],
  ['logo', 'Logo Studio'], ['website', 'Website Studio'], ['text', 'Text Studio'], ['hex', 'Hex Studio'], ['qr-code', 'QR Studio'],
  ['resume', 'Resume Studio'], ['photo', 'Photo Studio'], ['video', 'Video Studio'], ['audio', 'Audio Studio'], ['midi', 'MIDI Studio'],
  ['logo', 'Logo Studio'], ['website', 'Website Studio'], ['text', 'Text Studio'], ['hex', 'Hex Studio'], ['diagram', 'Diagram Studio'], ['qr-code', 'QR Studio'],
  ['ebook', 'E-book Studio'],
  ['resume', 'Resume Studio'], ['photo', 'Photo Studio'], ['video', 'Video Studio'], ['audio', 'Audio Studio'], ['midi', 'MIDI Studio'],
  ['logo', 'Logo Studio'], ['font', 'Font Studio'], ['website', 'Website Studio'], ['text', 'Text Studio'], ['hex', 'Hex Studio'], ['qr-code', 'QR Studio'],
];
const LANGS = [['en', 'English'], ['de', 'Deutsch'], ['fr', 'Français'], ['es', 'Español'], ['cs', 'Čeština'], ['pl', 'Polski']];
const TEXT = {
  en: { all: 'All editors', home: 'All editors on editor-free.com', privacy: 'Privacy', imprint: 'Imprint', tip: 'Switch editor', lang: 'Language' },
  de: { all: 'Alle Editoren', home: 'Alle Editoren auf editor-free.com', privacy: 'Datenschutz', imprint: 'Impressum', tip: 'Editor wechseln', lang: 'Sprache' },
  fr: { all: 'Tous les éditeurs', home: 'Tous les éditeurs sur editor-free.com', privacy: 'Confidentialité', imprint: 'Mentions légales', tip: 'Changer d’éditeur', lang: 'Langue' },
  es: { all: 'Todos los editores', home: 'Todos los editores en editor-free.com', privacy: 'Privacidad', imprint: 'Aviso legal', tip: 'Cambiar de editor', lang: 'Idioma' },
  cs: { all: 'Všechny editory', home: 'Všechny editory na editor-free.com', privacy: 'Ochrana soukromí', imprint: 'Tiráž', tip: 'Přepnout editor', lang: 'Jazyk' },
  pl: { all: 'Wszystkie edytory', home: 'Wszystkie edytory na editor-free.com', privacy: 'Prywatność', imprint: 'Nota prawna', tip: 'Zmień edytor', lang: 'Język' },
};
const LANG_PATH = { en: '', de: 'de/', fr: 'fr/', es: 'es/', cs: 'cs/', pl: 'pl/' };

// The app's folder, e.g. "photo"; links are relative to the suite root so local copies work too.
const here = location.pathname.split('/').filter(Boolean).at(-1) === 'index.html'
  ? location.pathname.split('/').filter(Boolean).at(-2) : location.pathname.split('/').filter(Boolean).at(-1) || '';
const base = new URL('../', document.baseURI);
const APP_ID = document.querySelector('meta[name="app-id"]')?.content || 'editorfree';

const GLOBE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 3 2.5 15 0 18M12 3c-2.5 3-2.5 15 0 18"/></svg>';
const CARET = '<svg class="suite-caret" width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const HOME = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 11 12 4l8.5 7M6 9.5V20h12V9.5"/></svg>';

function popup(id, trigger, html, place) {
  const pop = document.createElement('div');
  pop.className = 'suite-pop';
  pop.id = id;
  pop.hidden = true;
  pop.innerHTML = html;
  document.body.append(pop);
  const close = () => { pop.hidden = true; trigger.setAttribute('aria-expanded', 'false'); trigger.classList.remove('on'); };
  const open = () => {
    document.querySelectorAll('.suite-pop').forEach(p => { if (p !== pop) p.hidden = true; });
    pop.hidden = false;
    place(pop, trigger.getBoundingClientRect());
    trigger.setAttribute('aria-expanded', 'true');
    trigger.classList.add('on');
    (pop.querySelector('[aria-current]') || pop.querySelector('a,button'))?.focus({ preventScroll: true });
  };
  trigger.addEventListener('click', e => { e.stopPropagation(); pop.hidden ? open() : close(); });
  document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && !trigger.contains(e.target)) close(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { e.stopPropagation(); close(); trigger.focus(); } }, true);
  pop.addEventListener('click', e => { if (e.target.closest('a,button')) close(); });
  addEventListener('resize', close);
  return pop;
}

function build() {
  const bar = document.querySelector('.titlebar');
  const right = document.querySelector('.titlebar-right');
  if (!bar || !right || document.getElementById('suiteBtn')) return;
  const lang = (document.documentElement.lang || 'en').slice(0, 2);
  const T = TEXT[lang] || TEXT.en;

  // ── App icon → all editors ──
  let mark = bar.querySelector('.app-mark');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'suiteBtn';
  btn.className = 'app-mark suite-mark';
  btn.title = T.tip;
  btn.setAttribute('aria-haspopup', 'true');
  btn.setAttribute('aria-expanded', 'false');
  const iconSrc = mark?.querySelector('img')?.getAttribute('src') || 'icons/icon.svg';
  btn.innerHTML = `<img src="${iconSrc}" alt="" width="18" height="18">${CARET}<span class="suite-sr">${T.tip}</span>`;
  if (mark) mark.replaceWith(btn); else bar.querySelector('.menubar')?.before(btn);

  const tiles = APPS.map(([id, name]) => {
    const cur = id === here;
    return `<a class="suite-app${cur ? ' cur' : ''}" href="${new URL(id + '/', base)}" ${cur ? 'aria-current="page"' : ''}>`
      + `<img src="${new URL(id + '/icons/icon.svg', base)}" alt="" width="34" height="34" loading="lazy"><span>${name.replace(' Studio', '')}</span></a>`;
  }).join('');
  popup('suitePop', btn,
    `<a class="suite-home" href="${new URL(LANG_PATH[lang] ?? '', base)}">${HOME}<span>${T.home}</span></a>`
    + `<div class="suite-h">${T.all}</div><div class="suite-grid">${tiles}</div>`
    + `<div class="suite-foot"><a href="${new URL('privacy/', base)}" target="_blank" rel="noopener">${T.privacy}</a>`
    + `<a href="${new URL('imprint/', base)}" target="_blank" rel="noopener">${T.imprint}</a></div>`,
    (pop, r) => { pop.style.top = `${r.bottom + 6}px`; pop.style.left = `${Math.max(8, r.left)}px`; pop.style.right = 'auto'; });

  // ── Language ──
  const lb = document.createElement('button');
  lb.type = 'button';
  lb.id = 'suiteLang';
  lb.className = 'suite-lang';
  lb.title = T.lang;
  lb.setAttribute('aria-haspopup', 'true');
  lb.setAttribute('aria-expanded', 'false');
  lb.innerHTML = `${GLOBE}<span>${lang.toUpperCase()}</span><span class="suite-sr">${T.lang}</span>`;
  const themeBtn = right.querySelector('#themeBtn');
  if (themeBtn) themeBtn.before(lb); else right.append(lb);
  const lpop = popup('suiteLangPop', lb,
    `<div class="suite-h">${T.lang}</div>` + LANGS.map(([code, name]) =>
      `<button type="button" class="suite-lang-item${code === lang ? ' cur' : ''}" data-lang="${code}" ${code === lang ? 'aria-current="true"' : ''}>`
      + `<b>${code.toUpperCase()}</b><span>${name}</span></button>`).join(''),
    (pop, r) => { pop.style.top = `${r.bottom + 6}px`; pop.style.right = `${Math.max(8, innerWidth - r.right)}px`; pop.style.left = 'auto'; });
  lpop.classList.add('suite-lang-pop');
  lpop.addEventListener('click', e => {
    const code = e.target.closest('[data-lang]')?.dataset.lang;
    if (!code || code === lang) return;
    try {
      localStorage.setItem('editorfree.lang', code);
      localStorage.removeItem(`${APP_ID}.lang`);
    } catch {}
    location.reload();
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
// (No aria-label attributes: some apps translate every aria-label on start-up.)
// The app sets <html lang> once its language table is loaded; rebuild the labels then.
new MutationObserver(() => {
  const mark = document.getElementById('suiteBtn');
  if (mark) { const d = document.createElement('div'); d.className = 'app-mark'; d.innerHTML = mark.querySelector('img').outerHTML; mark.replaceWith(d); }
  ['suitePop', 'suiteLang', 'suiteLangPop'].forEach(id => document.getElementById(id)?.remove());
  build();
}).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
pageview();
