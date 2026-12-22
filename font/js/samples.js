// samples.js
// Sample texts for the preview (one pangram and paragraph per interface language).

import { LANG } from './i18n.js';

export const PANGRAMS = {
  en: 'The quick brown fox jumps over the lazy dog.',
  de: 'Zwölf Boxkämpfer jagen Viktor quer über den großen Sylter Deich.',
  fr: 'Portez ce vieux whisky au juge blond qui fume, là-bas près du château.',
  es: 'El veloz murciélago hindú comía feliz cardillo y kiwi. ¡Qué extraño!',
  cs: 'Příliš žluťoučký kůň úpěl ďábelské ódy.',
  pl: 'Zażółć gęślą jaźń. Pchnąć w tę łódź jeża lub ośm skrzyń fig.',
};
const PARAGRAPHS = {
  en: 'Typography is the craft of giving language a visible form. A good text face stays out of the way: its letters sit evenly on the line, the space between them is as carefully drawn as the letters themselves, and the reader notices the words rather than the shapes. Look at the rhythm of the stems, at the size of the counters and at pairs such as AV, To and “Wa”.',
  de: 'Typografie gibt der Sprache eine sichtbare Form. Eine gute Schrift drängt sich nicht auf: Die Buchstaben stehen gleichmäßig auf der Zeile, der Raum zwischen ihnen ist so sorgfältig gestaltet wie die Zeichen selbst, und beim Lesen zählen die Wörter, nicht die Formen. Achte auf den Rhythmus der Stämme, auf die Größe der Innenräume und auf Paare wie AV, To und „Wa“.',
  fr: 'La typographie donne au langage une forme visible. Un bon caractère sait se faire oublier : ses lettres se posent régulièrement sur la ligne, l’espace entre elles est dessiné avec autant de soin que les lettres, et l’on remarque les mots plutôt que les formes. Observez le rythme des fûts, la taille des contreformes et des paires comme AV, To ou « Wa ».',
  es: 'La tipografía da al lenguaje una forma visible. Una buena letra no llama la atención: los caracteres se asientan con regularidad sobre la línea, el espacio entre ellos está tan cuidado como el propio dibujo, y quien lee ve palabras y no formas. Observa el ritmo de las astas, el tamaño de los blancos internos y pares como AV, To y «Wa».',
  cs: 'Typografie dává jazyku viditelnou podobu. Dobré písmo na sebe neupozorňuje: písmena stojí na řádku rovnoměrně, mezery mezi nimi jsou nakreslené stejně pečlivě jako písmena sama a čtenář vnímá slova, ne tvary. Všímejte si rytmu dříků, velikosti vnitřních prostorů a dvojic jako AV, To a „Wa“.',
  pl: 'Typografia nadaje językowi widzialną formę. Dobry krój nie zwraca na siebie uwagi: litery stoją równo w wierszu, odstępy między nimi są narysowane równie starannie jak same znaki, a czytelnik widzi słowa, nie kształty. Zwróć uwagę na rytm trzonów, wielkość wewnętrznych świateł i pary takie jak AV, To oraz „Wa”.',
};
export const pangram = PANGRAMS[LANG] || PANGRAMS.en;
export const paragraph = PARAGRAPHS[LANG] || PARAGRAPHS.en;
export const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ\nabcdefghijklmnopqrstuvwxyz\n0123456789\n.,;:!?¡¿&@#%*()[]{}/\\|«»‹›“”‘’„–—…\nÄÖÜäöüß ÀÉÈÊÇÑ àéèêçñ ČŘŽŠ čřžš ĄĘŁŚŻ ąęłśż';
export const KERN_PAIRS = 'AV AT AY AW Av LT LV LY PA P, Ta Te To Tr Ty T. Va Ve Vo V. Wa We Wo Ya Ye Yo Y. ry r, y. ’s “A F, FA';
