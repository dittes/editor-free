// suite.js (shared): the editor-free.com app switcher in every app's title bar,
// plus page-view counting. Loaded by each app's index.html.
import { pageview } from './stats.js';

const APPS = [
  ['pdf', 'PDF Studio'], ['photo', 'Photo Studio'], ['video', 'Video Studio'], ['resume', 'Resume Studio'],
  ['audio', 'Audio Studio'], ['logo', 'Logo Studio'], ['website', 'Website Studio'], ['text', 'Text Studio'], ['hex', 'Hex Studio'],
];
const TEXT = {
  en: { all: 'All editors', home: 'editor-free.com', privacy: 'Privacy', imprint: 'Imprint', tip: 'Switch editor' },
  de: { all: 'Alle Editoren', home: 'editor-free.com', privacy: 'Datenschutz', imprint: 'Impressum', tip: 'Editor wechseln' },
  fr: { all: 'Tous les éditeurs', home: 'editor-free.com', privacy: 'Confidentialité', imprint: 'Mentions légales', tip: 'Changer d’éditeur' },
  es: { all: 'Todos los editores', home: 'editor-free.com', privacy: 'Privacidad', imprint: 'Aviso legal', tip: 'Cambiar de editor' },
  cs: { all: 'Všechny editory', home: 'editor-free.com', privacy: 'Ochrana soukromí', imprint: 'Tiráž', tip: 'Přepnout editor' },
  pl: { all: 'Wszystkie edytory', home: 'editor-free.com', privacy: 'Prywatność', imprint: 'Nota prawna', tip: 'Zmień edytor' },
};
const LANG_PATH = { en: '/', de: '/de/', fr: '/fr/', es: '/es/', cs: '/cs/', pl: '/pl/' };

// The app's folder, e.g. "photo"; when an app is served on its own (tests), links still work relatively.
const here = location.pathname.split('/').filter(Boolean)[0] || '';
const base = new URL('../', document.baseURI);

function build() {
  const right = document.querySelector('.titlebar-right');
  if (!right || document.getElementById('suiteBtn')) return;
  const lang = (document.documentElement.lang || 'en').slice(0, 2);
  const T = TEXT[lang] || TEXT.en;

  const btn = document.createElement('button');
  btn.className = 'icon-btn';
  btn.id = 'suiteBtn';
  btn.type = 'button';
  btn.title = T.tip;
  btn.setAttribute('aria-haspopup', 'true');
  btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = `<span class="suite-sr">${T.tip}</span>` + '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'
    + [5, 12, 19].flatMap(y => [5, 12, 19].map(x => `<circle cx="${x}" cy="${y}" r="1.9"/>`)).join('') + '</svg>';
  right.prepend(btn);

  const pop = document.createElement('div');
  pop.className = 'suite-pop';
  pop.id = 'suitePop';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-labelledby', 'suiteH');
  const tiles = APPS.map(([id, name]) => {
    const cur = id === here;
    return `<a class="suite-app${cur ? ' cur' : ''}" href="${new URL(id + '/', base)}" ${cur ? 'aria-current="page"' : 'target="_blank" rel="noopener"'}>`
      + `<img src="${new URL(id + '/icons/icon.svg', base)}" alt="" width="40" height="40"><span>${name.replace(' Studio', '')}</span></a>`;
  }).join('');
  pop.innerHTML = `<div class="suite-h" id="suiteH">${T.all}</div><div class="suite-grid">${tiles}</div>`
    + `<div class="suite-foot"><a href="${new URL(LANG_PATH[lang] ? LANG_PATH[lang].slice(1) : '', base)}" target="_blank" rel="noopener">${T.home}</a>`
    + `<span><a href="${new URL('privacy/', base)}" target="_blank" rel="noopener">${T.privacy}</a> · `
    + `<a href="${new URL('imprint/', base)}" target="_blank" rel="noopener">${T.imprint}</a></span></div>`;
  document.body.append(pop);

  const close = () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); btn.classList.remove('on'); };
  const open = () => {
    const r = btn.getBoundingClientRect();
    pop.hidden = false;
    pop.style.top = `${r.bottom + 6}px`;
    pop.style.right = `${Math.max(8, innerWidth - r.right)}px`;
    btn.setAttribute('aria-expanded', 'true');
    btn.classList.add('on');
    pop.querySelector('a')?.focus({ preventScroll: true });
  };
  btn.addEventListener('click', e => { e.stopPropagation(); pop.hidden ? open() : close(); });
  document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && e.target !== btn && !btn.contains(e.target)) close(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { e.stopPropagation(); close(); btn.focus(); } }, true);
  pop.addEventListener('click', e => { if (e.target.closest('a')) close(); });
  addEventListener('resize', close);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
// (No aria-label attributes: some apps translate every aria-label on start-up.)
// The app sets <html lang> once its language table is loaded; rebuild the labels then.
new MutationObserver(() => { document.getElementById('suiteBtn')?.remove(); document.getElementById('suitePop')?.remove(); build(); })
  .observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
pageview();
