// suite.js (shared): the editor-free.com parts of every app's title bar, plus page-view counting.
//  - The app icon (top left) opens a menu with all editors and the main page.
//  - A language button switches the interface language for the whole suite.
// Imprint and privacy are in each app's Help menu and on the main page, not here.
// Loaded by each app's index.html.
import { pageview } from './stats.js';

export const APPS = [
  ['pdf', 'PDF Studio'], ['document', 'Document Studio'], ['spreadsheet', 'Spreadsheet Studio'], ['chart', 'Chart Studio'], ['presentation', 'Presentation Studio'],
  ['resume', 'Resume Studio'], ['invoice', 'Invoice Studio'], ['photo', 'Photo Studio'], ['design', 'Design Studio'], ['drawing', 'Drawing Studio'], ['meme', 'Meme Studio'], ['video', 'Video Studio'], ['subtitle', 'Subtitle Studio'], ['screen-recorder', 'Screen Recorder'], ['animation', 'Animation Studio'], ['audio', 'Audio Studio'], ['midi', 'MIDI Studio'], ['music', 'Music Studio'],
  ['logo', 'Logo Studio'], ['color', 'Color Studio'], ['font', 'Font Studio'], ['3d', '3D Studio'], ['website', 'Website Studio'], ['text', 'Text Studio'], ['hex', 'Hex Studio'], ['diagram', 'Diagram Studio'], ['qr-code', 'QR Studio'],
  ['ebook', 'E-book Studio'], ['archive', 'Archive Studio'],
];
const LANGS = [['en', 'English'], ['de', 'Deutsch'], ['fr', 'Français'], ['es', 'Español'], ['cs', 'Čeština'], ['pl', 'Polski']];
const TEXT = {
  en: { all: 'All editors', home: 'All editors on editor-free.com', tip: 'Switch editor', lang: 'Language' },
  de: { all: 'Alle Editoren', home: 'Alle Editoren auf editor-free.com', tip: 'Editor wechseln', lang: 'Sprache' },
  fr: { all: 'Tous les éditeurs', home: 'Tous les éditeurs sur editor-free.com', tip: 'Changer d’éditeur', lang: 'Langue' },
  es: { all: 'Todos los editores', home: 'Todos los editores en editor-free.com', tip: 'Cambiar de editor', lang: 'Idioma' },
  cs: { all: 'Všechny editory', home: 'Všechny editory na editor-free.com', tip: 'Přepnout editor', lang: 'Jazyk' },
  pl: { all: 'Wszystkie edytory', home: 'Wszystkie edytory na editor-free.com', tip: 'Zmień edytor', lang: 'Język' },
};
// The page that shows how to check that files stay on the device (_src/private_page.py): address and words of the link
const CHECK = {
  en: ['private-files/', 'How to check this'], de: ['de/dateien-bleiben-privat/', 'So prüfst du das'], fr: ['fr/fichiers-prives/', 'Comment le vérifier'],
  es: ['es/archivos-privados/', 'Cómo comprobarlo'], cs: ['cs/soukrome-soubory/', 'Jak si to ověřit'], pl: ['pl/prywatne-pliki/', 'Jak to sprawdzić'],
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

/** Attributes of a link to that page, for el('a…', { ...checkLink() }). */
export const checkLink = () => ({ href: new URL((CHECK[document.documentElement.lang.slice(0, 2)] || CHECK.en)[0], base).href, target: '_blank', rel: 'noopener' });
/** The link itself, for the line about privacy on an editor's start page. */
export function checkNote() {
  const a = Object.assign(document.createElement('a'), checkLink(), { className: 'check-note' });
  a.textContent = (CHECK[document.documentElement.lang.slice(0, 2)] || CHECK.en)[1];
  return a;
}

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
    + `<div class="suite-h">${T.all}</div><div class="suite-grid">${tiles}</div>`,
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

// ── Without a connection ──
// The service worker keeps the editor itself, but library files only once they were used. So that a file can also be
// saved when the connection is gone right after the first visit, the ones needed for that are fetched when all is quiet.
// Once they are there, the page that shows how to check this (/private-files/) can tell the visitor to go offline.
const PDF = ['../shared/vendor/pdf-lib/pdf-lib.esm.min.js'];
const PDF_TEXT = [...PDF, '../shared/vendor/pdf-lib/fontkit.umd.min.js?v=2', '../shared/vendor/fonts/DejaVuSansMono.ttf'];
const own = (...files) => files.map(f => `vendor/${f}`);
const styles = (...families) => own(...families.flatMap(f => ['Regular', 'Bold', 'Italic', 'BoldItalic'].map(s => `fonts/${f}-${s}.ttf`)));
// Design Studio draws every letter itself, so all its fonts are needed (3.5 MB)
const DESIGN_FONTS = 'AbrilFatface-400 AlfaSlabOne-400 Allura-400 AmaticSC-700 Anton-400 ArchivoBlack-400 Baloo2-500,800 BebasNeue-400 Bungee-400 Caveat-400,700 Cinzel-400,700 CormorantGaramond-400,400i,600 DMSerifDisplay-400,400i DancingScript-700 Fraunces-400,400i,700,900 Grandstander-800 GreatVibes-400 Inter-400,400i,600,800 JosefinSans-300,600 KaushanScript-400 Limelight-400 Lora-400,400i,700 Monoton-400 Montserrat-400,600,900 Nunito-400,700,900 Oswald-400,700 Outfit-300,500,800 Pacifico-400 Parisienne-400 PatrickHand-400 PlayfairDisplay-400,400i,700,900 Poppins-400,400i,600,800 Righteous-400 Shrikhand-400 SpaceGrotesk-400,700 SpaceMono-400,700 Syne-500,800 Unbounded-400,800 WorkSans-400,400i,700 YesevaOne-400';
const LATER = {
  photo: [...PDF, ...own('utif/UTIF.js')], drawing: PDF, meme: PDF, video: PDF, animation: PDF, audio: PDF, midi: PDF, music: PDF, logo: PDF, font: PDF,
  design: [...PDF, ...own('symbols/phosphor.js', 'qrcodegen/qrcodegen.js', ...DESIGN_FONTS.split(' ').flatMap(x => { const [name, cuts] = x.split('-'); return cuts.split(',').map(c => `fonts/${name}-${c}.ttf`); }))],
  archive: PDF_TEXT, color: PDF_TEXT, text: PDF_TEXT, hex: PDF_TEXT, subtitle: PDF_TEXT,
  chart: [...PDF, PDF_TEXT[1], ...own('fonts/Inter-Regular.ttf', 'fonts/Inter-Bold.ttf')],
  spreadsheet: own('pdf-lib/pdf-lib.esm.min.js', 'pdf-lib/fontkit.umd.min.js?v=2', 'fonts/Inter-Regular.ttf', 'fonts/Inter-Bold.ttf'),
  presentation: own('pdf-lib/pdf-lib.esm.min.js', 'pdf-lib/fontkit.umd.min.js?v=2', 'fonts/Inter-Regular.ttf', 'fonts/Inter-Bold.ttf', 'fonts/PlusJakartaSans-Regular.ttf', 'fonts/PlusJakartaSans-Bold.ttf', 'pptxgenjs/pptxgen.bundle.js', 'fflate/fflate.js'),
  invoice: styles('Inter', 'SourceSerif4', 'IBMPlexSans'), resume: styles('Inter', 'SourceSerif4', 'IBMPlexSans'),
  'qr-code': [...PDF, PDF_TEXT[1], ...own('fonts/Inter-Bold.ttf')], 'screen-recorder': PDF,
  '3d': [...PDF, ...own('three/three.min.js', 'manifold/manifold.js', 'manifold/manifold.wasm', 'opentype/opentype.module.js', 'qrcodegen/qrcodegen.js', 'fflate/fflate.js',
    ...['Poppins-Bold', 'ArchivoBlack-Regular', 'Righteous-Regular', 'BebasNeue-Regular', 'AlfaSlabOne-Regular', 'DMSerifDisplay-Regular', 'Pacifico-Regular', 'Lobster-Regular', 'BlackOpsOne-Regular', 'SpaceMono-Bold'].map(f => `fonts/${f}.ttf`))],
  ebook: own('fonts/SourceSerif4-Regular.ttf', 'fonts/SourceSerif4-Bold.ttf', 'fonts/SourceSerif4-Italic.ttf'),
};
const idle = () => new Promise(r => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 10000 }) : setTimeout(r, 1500)));
// Each editor's service worker only looks into its own cache, so a copy in another editor's doesn't count.
async function ownCache() {
  for (const name of await caches.keys()) {
    const c = await caches.open(name);
    if (await c.match(new URL('js/app.js', document.baseURI).href)) return c;
  }
  return null;
}
async function keepForLater() {
  const sw = navigator.serviceWorker, asked = new URLSearchParams(location.search).has('keep');   // opened from that page
  if (!sw || (navigator.connection?.saveData && !asked)) return;
  await sw.ready;
  if (!sw.controller) await new Promise(r => sw.addEventListener('controllerchange', r, { once: true }));
  const cache = await ownCache();
  for (const f of LATER[here] || []) {
    await idle();
    const url = new URL(f, document.baseURI).href;
    if (await cache?.match(url)) continue;
    const res = await fetch(url, { priority: 'low' });   // goes through the service worker, which keeps it
    if (!res.ok) return;
    await res.arrayBuffer();
  }
  localStorage.setItem(`editorfree.offline.${here}`, '1');
}
addEventListener('load', () => setTimeout(() => keepForLater().catch(() => {}), 3000));
