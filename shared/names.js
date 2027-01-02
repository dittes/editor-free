// names.js (shared): every button and field gets a name that screen readers can say.
//  - A button that shows only an icon is named after its tooltip (data-tip), in the language of the interface,
//    and renamed when the tooltip changes ("Dark mode" / "Light mode").
//  - On small screens many buttons hide their words and keep the icon: the hidden words stay their name.
//  - A field without a label of its own is named after the caption next to it, else after its section's heading.
//  - A colour field is called "Dark red, #7f1d1d" instead of only its code.
//  - The areas of the window (aria-label in index.html) are translated here, for all editors in one place.
// Loaded by ui.js. A name set by the editor itself (aria-label, <label>, visible text) always wins.
// shared/tests/names.mjs opens every editor and fails when something has no name.
import { t, LANG } from './i18n.js';

/** Areas of the window: [German, French, Spanish, Czech, Polish]. */
const AREAS = {
  'Menu': ['Menü', 'Menu', 'Menú', 'Nabídka', 'Menu'],
  'Main menu': ['Hauptmenü', 'Menu principal', 'Menú principal', 'Hlavní nabídka', 'Menu główne'],
  'Toggle dark mode': ['Hell/Dunkel umschalten', 'Basculer le mode sombre', 'Cambiar modo oscuro', 'Přepnout tmavý režim', 'Przełącz tryb ciemny'],
  'Tools': ['Werkzeuge', 'Outils', 'Herramientas', 'Nástroje', 'Narzędzia'],
  'Sidebar': ['Seitenleiste', 'Barre latérale', 'Barra lateral', 'Postranní panel', 'Panel boczny'],
  'Subtitles': ['Untertitel', 'Sous-titres', 'Subtítulos', 'Titulky', 'Napisy'],
  'Properties': ['Eigenschaften', 'Propriétés', 'Propiedades', 'Vlastnosti', 'Właściwości'],
  'Format panel': ['Formatleiste', 'Panneau Format', 'Panel de formato', 'Panel formátu', 'Panel formatowania'],
  'Track settings': ['Spureinstellungen', 'Réglages de la piste', 'Ajustes de la pista', 'Nastavení stopy', 'Ustawienia ścieżki'],
  'Data inspector': ['Dateninspektor', 'Inspecteur de données', 'Inspector de datos', 'Inspektor dat', 'Inspektor danych'],
  'Editor': ['Editor', 'Éditeur', 'Editor', 'Editor', 'Edytor'],
  'Canvas': ['Zeichenfläche', 'Zone de dessin', 'Lienzo', 'Plátno', 'Obszar roboczy'],
  'Drawing canvas': ['Zeichenfläche', 'Zone de dessin', 'Lienzo de dibujo', 'Kreslicí plátno', 'Obszar rysowania'],
  'Animation canvas': ['Animationsfläche', 'Zone d’animation', 'Lienzo de animación', 'Plátno animace', 'Obszar animacji'],
  'Artboard': ['Zeichenfläche', 'Plan de travail', 'Mesa de trabajo', 'Kreslicí plocha', 'Obszar roboczy'],
  'Timeline': ['Zeitleiste', 'Chronologie', 'Línea de tiempo', 'Časová osa', 'Oś czasu'],
  'Files': ['Dateien', 'Fichiers', 'Archivos', 'Soubory', 'Pliki'],
  'Chart': ['Diagramm', 'Graphique', 'Gráfico', 'Graf', 'Wykres'],
  'Palette': ['Palette', 'Palette', 'Paleta', 'Paleta', 'Paleta'],
  'Document': ['Dokument', 'Document', 'Documento', 'Dokument', 'Dokument'],
  'Page': ['Seite', 'Page', 'Página', 'Stránka', 'Strona'],
  'Book page': ['Buchseite', 'Page du livre', 'Página del libro', 'Stránka knihy', 'Strona książki'],
  'Font': ['Schrift', 'Police', 'Fuente', 'Písmo', 'Czcionka'],
  'Bytes': ['Bytes', 'Octets', 'Bytes', 'Bajty', 'Bajty'],
  'Meme': ['Meme', 'Mème', 'Meme', 'Meme', 'Mem'],
  'Piano roll': ['Pianorolle', 'Piano roll', 'Piano roll', 'Piano roll', 'Piano roll'],
  'Photo': ['Foto', 'Photo', 'Foto', 'Fotka', 'Zdjęcie'],
  'Slide editor': ['Folieneditor', 'Éditeur de diapositives', 'Editor de diapositivas', 'Editor snímků', 'Edytor slajdów'],
  'QR code preview': ['QR-Code-Vorschau', 'Aperçu du QR code', 'Vista previa del código QR', 'Náhled QR kódu', 'Podgląd kodu QR'],
  'Recording': ['Aufnahme', 'Enregistrement', 'Grabación', 'Nahrávka', 'Nagranie'],
  'Spreadsheet': ['Tabelle', 'Feuille de calcul', 'Hoja de cálculo', 'Tabulka', 'Arkusz'],
};
const column = ['de', 'fr', 'es', 'cs', 'pl'].indexOf(LANG);

/** The interface's word for a text: the editor's own table first, then the list above. */
const say = text => { const own = AREAS[text] ? null : t(text); return own ?? (column >= 0 ? AREAS[text][column] : text); };

const COLOURS = {
  en: ['White', 'Black', 'Grey', 'Red', 'Orange', 'Yellow', 'Green', 'Turquoise', 'Blue', 'Purple', 'Pink', 'Brown'],
  de: ['Weiß', 'Schwarz', 'Grau', 'Rot', 'Orange', 'Gelb', 'Grün', 'Türkis', 'Blau', 'Violett', 'Pink', 'Braun'],
  fr: ['Blanc', 'Noir', 'Gris', 'Rouge', 'Orange', 'Jaune', 'Vert', 'Turquoise', 'Bleu', 'Violet', 'Rose', 'Marron'],
  es: ['Blanco', 'Negro', 'Gris', 'Rojo', 'Naranja', 'Amarillo', 'Verde', 'Turquesa', 'Azul', 'Morado', 'Rosa', 'Marrón'],
  cs: ['Bílá', 'Černá', 'Šedá', 'Červená', 'Oranžová', 'Žlutá', 'Zelená', 'Tyrkysová', 'Modrá', 'Fialová', 'Růžová', 'Hnědá'],
  pl: ['Biały', 'Czarny', 'Szary', 'Czerwony', 'Pomarańczowy', 'Żółty', 'Zielony', 'Turkusowy', 'Niebieski', 'Fioletowy', 'Różowy', 'Brązowy'],
};
const low = w => w.toLowerCase();
const SHADES = {
  en: [w => `Light ${low(w)}`, w => `Dark ${low(w)}`], de: [w => `Hell${low(w)}`, w => `Dunkel${low(w)}`], fr: [w => `${w} clair`, w => `${w} foncé`],
  es: [w => `${w} claro`, w => `${w} oscuro`], cs: [w => `Světle ${low(w)}`, w => `Tmavě ${low(w)}`], pl: [w => `Jasno${low(w)}`, w => `Ciemno${low(w)}`],
};
/** '#7f1d1d' → 'Dark red' in the language of the interface. */
export function colourName(hex) {
  const v = hex.replace('#', ''), [r, g, b] = (v.length === 3 ? [...v].map(c => c + c) : v.match(/../g)).map(x => parseInt(x, 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const [W, [light, dark]] = [COLOURS[LANG], SHADES[LANG]];
  if (l > 0.97) return W[0];
  if (l < 0.06) return W[1];
  if (d < 0.1) return l > 0.75 ? light(W[2]) : l < 0.3 ? dark(W[2]) : W[2];
  const h = ((max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360;
  if (h >= 15 && h < 45 && l < 0.4) return W[11];
  const w = W[h < 15 || h >= 345 ? 3 : h < 42 ? 4 : h < 68 ? 5 : h < 160 ? 6 : h < 195 ? 7 : h < 255 ? 8 : h < 295 ? 9 : 10];
  return l > 0.75 ? light(w) : l < 0.3 ? dark(w) : w;
}

const CONTROL = 'button, a[href], input, select, textarea, [role=button], [role=tab], [role=radio], [role=option], [role=checkbox], [role=switch], [role=slider], [role=menuitem]';
const BUTTON = 'button, a[href], [role=button], [role=tab]';
const FIELD = 'input:not([type=hidden], [type=file], [type=button], [type=submit]), select, textarea, [role=radiogroup], [role=listbox], [role=slider]';
const given = new WeakMap();   // element → the name it got here
const words = n => /[\p{L}\p{N}]/u.test(n?.textContent || '');

/** Has a name already, from anywhere but here. */
function named(n) {
  const own = n.getAttribute('aria-label');
  if (own && own !== given.get(n)) return true;
  if (n.hasAttribute('aria-labelledby') || n.title) return true;
  return [...(n.labels || [])].some(words);
}
function give(n, name) {
  if (!name || n.getAttribute('aria-label') === name) return;
  given.set(n, name);
  n.setAttribute('aria-label', name);
}

function fromTip(n) {
  if (!n.dataset.tip || !n.matches(CONTROL) || named(n)) return;
  // Visible words are the name; a picture's description also counts
  if (!n.matches('input, select, textarea') && (words(n) || n.querySelector('img[alt]:not([alt=""])'))) return;
  give(n, say(n.dataset.tip));
}

const small = matchMedia('(max-width: 900px)'), hidden = new Set();
const shows = n => [...n.childNodes].some(c => (c.nodeType === 3 ? words(c) : c.nodeType === 1 && words(c) && c.checkVisibility() && shows(c)));
/** Buttons whose words the layout hides. */
function fromHidden(n) {
  if (n.hasAttribute('aria-label') || !words(n) || named(n) || !n.checkVisibility() || shows(n)) return;
  give(n, n.textContent.replace(/\s+/g, ' ').trim());
  hidden.add(n);
}
/** The layout changed: words may be back, or gone. ui.js also calls this when a toolbar hides words. */
export function relayout() {
  for (const n of hidden) if (n.getAttribute('aria-label') === given.get(n)) n.removeAttribute('aria-label');
  hidden.clear();
  for (const n of document.querySelectorAll(small.matches ? BUTTON : '.toolbar button')) if (!inText(n)) fromHidden(n);
}

const HEX = /^#([\da-f]{3}|[\da-f]{6})$/i;
function fromColour(n) {
  const hex = n.getAttribute('aria-label') || '';
  if (HEX.test(hex)) n.setAttribute('aria-label', `${colourName(hex)}, ${hex}`);
}

const CAPTION = '.prop-label, .field-label, h4';
function fromCaption(n) {
  if (n.dataset.tip || n.hasAttribute('aria-label') || named(n)) return;
  let box = n.parentElement, label = null;
  for (let i = 0; i < 4 && box && !label; i++, box = box.parentElement) {
    label = [...box.children].find(c => c !== n && c.matches(CAPTION) && !c.contains(n) && words(c));
    if (box.matches('.prop, .field, .insp-sec')) { label ||= [...box.children].find(c => c.matches('h3, h4, .insp-h') && words(c)); break; }
  }
  if (label) give(n, label.textContent.trim());
}

/** Text that people write in Document, E-book or Website Studio stays as it is. */
const inText = n => n.parentElement?.closest('[contenteditable]:not([contenteditable=false])');

function name(root) {
  if (root.nodeType !== 1 || root instanceof SVGElement || inText(root)) return;
  const each = (sel, fn) => { if (root.matches(sel)) fn(root); for (const n of root.querySelectorAll(sel)) if (!inText(n)) fn(n); };
  each('[data-tip]', fromTip);
  each('button[aria-label^="#"]', fromColour);
  each(FIELD, fromCaption);
  if (small.matches) each(BUTTON, fromHidden);
}

for (const n of document.querySelectorAll('body [aria-label]')) {
  const en = n.getAttribute('aria-label');
  if (AREAS[en]) n.setAttribute('aria-label', say(en));
}
name(document.body);
new MutationObserver(list => {
  for (const m of list) {
    if (m.type === 'childList') { for (const n of m.addedNodes) if (n.isConnected) name(n); continue; }
    // A changed tooltip also renames a button whose name was its old tooltip
    const n = m.target;
    if (m.oldValue && n.getAttribute('aria-label') === say(m.oldValue)) given.set(n, n.getAttribute('aria-label'));
    if (!inText(n)) fromTip(n);
  }
}).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-tip'], attributeOldValue: true });
let waiting = 0;
const later = () => { cancelAnimationFrame(waiting); waiting = requestAnimationFrame(relayout); };
addEventListener('resize', later);
new MutationObserver(later).observe(document.body, { attributes: true, attributeFilter: ['class'] });   // body.mobile
