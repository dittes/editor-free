// locale.js
// Numbers, dates and function names the way people in each country write them.
// Workbooks always hold the English form ("1.5", SUM(A1,B1)), as Excel files do;
// this module translates what is typed and what is shown.

import { NAMES, ALIASES } from './function-names.js';
import { bracketEnd } from './formula.js';

const LANG = globalThis.document?.documentElement?.lang || 'en';
const PREF = 'sheetstudio.region';

const BY_LANG = {
  en: { dec: '.', grp: ',', list: ',', date: 'yyyy-mm-dd', short: 'm/d/yyyy', dmy: false, currency: '"$"#,##0.00' },
  de: { dec: ',', grp: '.', list: ';', date: 'dd.mm.yyyy', short: 'dd.mm.yyyy', dmy: true, currency: '#,##0.00 [$€-x]' },
  fr: { dec: ',', grp: '\u202f', list: ';', date: 'dd/mm/yyyy', short: 'dd/mm/yyyy', dmy: true, currency: '#,##0.00 [$€-x]' },
  es: { dec: ',', grp: '.', list: ';', date: 'dd/mm/yyyy', short: 'dd/mm/yyyy', dmy: true, currency: '#,##0.00 [$€-x]' },
  cs: { dec: ',', grp: '\u00a0', list: ';', date: 'dd.mm.yyyy', short: 'dd.mm.yyyy', dmy: true, currency: '#,##0.00 [$Kč-x]' },
  pl: { dec: ',', grp: '\u00a0', list: ';', date: 'dd.mm.yyyy', short: 'dd.mm.yyyy', dmy: true, currency: '#,##0.00 [$zł-x]' },
};
const WORDS = {
  en: { T: 'TRUE', F: 'FALSE' }, de: { T: 'WAHR', F: 'FALSCH' }, fr: { T: 'VRAI', F: 'FAUX' },
  es: { T: 'VERDADERO', F: 'FALSO' }, cs: { T: 'PRAVDA', F: 'NEPRAVDA' }, pl: { T: 'PRAWDA', F: 'FAŁSZ' },
};
const ERR = {
  de: { '#N/A': '#NV', '#VALUE!': '#WERT!', '#REF!': '#BEZUG!', '#NUM!': '#ZAHL!', '#SPILL!': '#ÜBERLAUF!' },
  fr: { '#VALUE!': '#VALEUR!', '#NUM!': '#NOMBRE!', '#NAME?': '#NOM?', '#SPILL!': '#PROPAGATION!' },
  es: { '#VALUE!': '#¡VALOR!', '#REF!': '#¡REF!', '#NUM!': '#¡NUM!', '#DIV/0!': '#¡DIV/0!', '#NAME?': '#¿NOMBRE?', '#SPILL!': '#¡DESBORDAMIENTO!' },
  cs: { '#VALUE!': '#HODNOTA!', '#REF!': '#ODKAZ!', '#NUM!': '#ČÍSLO!', '#NAME?': '#NÁZEV?', '#DIV/0!': '#DĚLENÍ_NULOU!', '#SPILL!': '#PŘESAH!' },
  pl: { '#VALUE!': '#ARG!', '#REF!': '#ADR!', '#NUM!': '#LICZBA!', '#NAME?': '#NAZWA?', '#N/A': '#N/D!', '#SPILL!': '#ROZLANIE!' },
};
// Words in the hints next to a function
const ARGS = {
  number: ['Zahl', 'nombre', 'número', 'číslo', 'liczba'], value: ['Wert', 'valeur', 'valor', 'hodnota', 'wartość'], range: ['Bereich', 'plage', 'rango', 'oblast', 'zakres'],
  criteria: ['Kriterium', 'critère', 'criterio', 'kritérium', 'kryterium'], sum_range: ['Summenbereich', 'plage_somme', 'rango_suma', 'oblast_součtu', 'suma_zakres'],
  average_range: ['Mittelwertbereich', 'plage_moyenne', 'rango_promedio', 'oblast_průměru', 'średnia_zakres'], test: ['Prüfung', 'test', 'prueba', 'podmínka', 'warunek'],
  value_if_true: ['Dann_Wert', 'valeur_si_vrai', 'valor_si_verdadero', 'hodnota_ano', 'wartość_jeśli_prawda'], value_if_false: ['Sonst_Wert', 'valeur_si_faux', 'valor_si_falso', 'hodnota_ne', 'wartość_jeśli_fałsz'],
  value_if_error: ['Wert_falls_Fehler', 'valeur_si_erreur', 'valor_si_error', 'hodnota_při_chybě', 'wartość_jeśli_błąd'], logical: ['Wahrheitswert', 'valeur_logique', 'valor_lógico', 'logická', 'logiczna'],
  table: ['Tabelle', 'tableau', 'tabla', 'tabulka', 'tabela'], column: ['Spalte', 'colonne', 'columna', 'sloupec', 'kolumna'], row: ['Zeile', 'ligne', 'fila', 'řádek', 'wiersz'],
  approximate: ['ungefähr', 'valeur_proche', 'aproximado', 'přibližně', 'przybliżone'], lookup_array: ['Suchbereich', 'tableau_recherche', 'matriz_buscada', 'prohledat', 'szukana_tablica'],
  return_array: ['Rückgabebereich', 'tableau_renvoyé', 'matriz_devuelta', 'vrátit', 'zwracana_tablica'], if_not_found: ['wenn_nicht_gefunden', 'si_non_trouvé', 'si_no_se_encuentra', 'když_nenalezeno', 'jeśli_nie_znaleziono'],
  match_mode: ['Vergleichsmodus', 'mode_correspondance', 'modo_coincidencia', 'režim_shody', 'tryb_dopasowania'], search_mode: ['Suchmodus', 'mode_recherche', 'modo_búsqueda', 'režim_hledání', 'tryb_wyszukiwania'],
  match_type: ['Vergleichstyp', 'type', 'tipo_coincidencia', 'typ_shody', 'typ_porównania'], array: ['Bereich', 'tableau', 'matriz', 'pole', 'tablica'], digits: ['Stellen', 'chiffres', 'decimales', 'číslice', 'liczba_cyfr'],
  rate: ['Zinssatz', 'taux', 'tasa', 'sazba', 'stopa'], periods: ['Laufzeit', 'périodes', 'periodos', 'období', 'okresy'], present_value: ['Barwert', 'valeur_actuelle', 'valor_actual', 'současná_hodnota', 'wartość_bieżąca'],
  future_value: ['Endwert', 'valeur_future', 'valor_futuro', 'budoucí_hodnota', 'wartość_przyszła'], type: ['Typ', 'type', 'tipo', 'typ', 'typ'], payment: ['Rate', 'versement', 'pago', 'splátka', 'rata'], pv: ['Barwert', 'va', 'va', 'souč_hod', 'wb'],
  text: ['Text', 'texte', 'texto', 'text', 'tekst'], delimiter: ['Trennzeichen', 'séparateur', 'delimitador', 'oddělovač', 'ogranicznik'], ignore_empty: ['leere_überspringen', 'ignorer_vides', 'ignorar_vacías', 'ignorovat_prázdné', 'ignoruj_puste'],
  count: ['Anzahl', 'nombre', 'cantidad', 'počet', 'liczba_znaków'], start: ['Start', 'début', 'inicio', 'začátek', 'początek'], end: ['Ende', 'fin', 'fin', 'konec', 'koniec'], old: ['alt', 'ancien', 'antiguo', 'starý', 'stary'], new: ['neu', 'nouveau', 'nuevo', 'nový', 'nowy'],
  instance: ['Vorkommen', 'position', 'ocurrencia', 'výskyt', 'wystąpienie'], format: ['Format', 'format', 'formato', 'formát', 'format'], year: ['Jahr', 'année', 'año', 'rok', 'rok'], month: ['Monat', 'mois', 'mes', 'měsíc', 'miesiąc'], day: ['Tag', 'jour', 'día', 'den', 'dzień'],
  unit: ['Einheit', 'unité', 'unidad', 'jednotka', 'jednostka'], months: ['Monate', 'mois', 'meses', 'měsíce', 'miesiące'], holidays: ['Feiertage', 'fériés', 'festivos', 'svátky', 'święta'], order: ['Reihenfolge', 'ordre', 'orden', 'pořadí', 'kolejność'],
  include: ['einschließen', 'inclure', 'incluir', 'zahrnout', 'uwzględnij'], if_empty: ['wenn_leer', 'si_vide', 'si_vacío', 'když_prázdné', 'jeśli_puste'], sort_index: ['Sortierindex', 'index_tri', 'índice_orden', 'index_řazení', 'indeks_sortowania'],
  by_col: ['nach_Spalten', 'par_colonne', 'por_columna', 'podle_sloupců', 'według_kolumn'], exactly_once: ['genau_einmal', 'une_seule_fois', 'una_sola_vez', 'právě_jednou', 'dokładnie_raz'], rows: ['Zeilen', 'lignes', 'filas', 'řádky', 'wiersze'], columns: ['Spalten', 'colonnes', 'columnas', 'sloupce', 'kolumny'],
  step: ['Schritt', 'pas', 'paso', 'krok', 'krok'], function_number: ['Funktion', 'no_fonction', 'núm_función', 'číslo_funkce', 'nr_funkcji'], reference: ['Bezug', 'référence', 'referencia', 'odkaz', 'odwołanie'], height: ['Höhe', 'hauteur', 'alto', 'výška', 'wysokość'], width: ['Breite', 'largeur', 'ancho', 'šířka', 'szerokość'],
  hour: ['Stunde', 'heure', 'hora', 'hodina', 'godzina'], minute: ['Minute', 'minute', 'minuto', 'minuta', 'minuta'], second: ['Sekunde', 'seconde', 'segundo', 'sekunda', 'sekunda'],
  name: ['Name', 'nom', 'nombre', 'název', 'nazwa'], calculation: ['Berechnung', 'calcul', 'cálculo', 'výpočet', 'obliczenie'], url: ['Adresse', 'adresse', 'dirección', 'adresa', 'adres'], by_array: ['nach_Bereich', 'tableau_tri', 'matriz_orden', 'podle_pole', 'według_tablicy'],
};
const ARG_LANG = ['de', 'fr', 'es', 'cs', 'pl'].indexOf(LANG);

/** The style in use. Other modules read its fields each time, so a change shows at once. */
export const LOC = {};
let fnOut = {}, fnIn = {}, errOut = {}, errIn = {}, words = WORDS.en;

function regionOf() {
  const base = { ...(BY_LANG[LANG] || BY_LANG.en) };
  const nav = (globalThis.navigator?.languages || []).find(l => l.slice(0, 2).toLowerCase() === LANG) || LANG;
  // Mexico, Peru… and Switzerland write 1.5 with a point
  let dec = base.dec;
  try { dec = new Intl.NumberFormat(nav).formatToParts(1.5).find(p => p.type === 'decimal').value; } catch { /* unknown region */ }
  if (LANG !== 'en' && dec === '.') { base.dec = '.'; base.grp = /-CH/i.test(nav) ? '’' : ','; base.list = LANG === 'de' ? ';' : ','; if (LANG === 'es') base.currency = '"$"#,##0.00'; if (/-CH/i.test(nav)) base.currency = '"CHF" #,##0.00'; }
  if (LANG === 'en' && !/^en(-us)?$/i.test(nav)) {
    if (!/-(ca|ph|bz)$/i.test(nav)) { base.dmy = true; base.short = 'dd/mm/yyyy'; }
    if (/-gb$/i.test(nav)) base.currency = '"£"#,##0.00';
    if (/-ie$/i.test(nav)) base.currency = '#,##0.00 [$€-x]';
  }
  return base;
}

export const hasLocal = LANG !== 'en';
export const isEnglishStyle = () => LOC.english;

/** english = true shows numbers and formulas in the English form in every language. */
export function setEnglishStyle(english, save = true) {
  const own = regionOf();
  Object.assign(LOC, english && hasLocal ? { ...own, dec: '.', grp: ',', list: ',' } : own, { english: !!english && hasLocal });
  const local = hasLocal && !english;
  fnOut = local ? NAMES[LANG] : {};
  fnIn = {};
  if (hasLocal) {
    for (const [k, v] of Object.entries(ALIASES[LANG])) fnIn[k] = v;
    for (const [en, v] of Object.entries(NAMES[LANG])) fnIn[v] = en;
    if (english) for (const en of Object.keys(NAMES[LANG])) delete fnIn[en]; // the English meaning of LOG, VAR.P… wins
  }
  errOut = local ? ERR[LANG] : {};
  errIn = Object.fromEntries(Object.entries(ERR[LANG] || {}).map(([a, b]) => [b, a]));
  words = local ? WORDS[LANG] : WORDS.en;
  if (save) try { localStorage.setItem(PREF, english ? '"en"' : '"auto"'); } catch { /* private mode */ }
}
setEnglishStyle((() => { try { return localStorage.getItem(PREF) === '"en"'; } catch { return false; } })(), false);

// ─── Showing ──────────────────────────────────────────────────────────────────

/** "1,234.5" (as the formatter writes it) → "1.234,5". */
export function localDigits(s) {
  return LOC.dec === '.' && LOC.grp === ',' ? s : s.replace(/[.,]/g, ch => (ch === '.' ? LOC.dec : LOC.grp));
}
export const localBool = v => (v ? words.T : words.F);
export const localError = code => errOut[code] || code;
/** A number or word typed into a dialog → the form the workbook holds ("1,5" → "1.5"). */
export function plainNumber(text) {
  const m = /^\s*([-+]?)\s*([\d.,][\d.,\s\u00a0\u202f'’]*?)\s*(%?)\s*$/.exec(text || ''), x = m && parseDigits(m[2]);
  return x ? String(+((m[1] === '-' ? -x.n : x.n) / (m[3] ? 100 : 1)).toPrecision(15)) : text;
}
/** …and back, for showing it again. */
export const shownNumber = text => (LOC.dec === ',' && /^-?\d*\.\d+$/.test(text ?? '') ? String(text).replace('.', ',') : text ?? '');
export const localFn = name => fnOut[name] || name;
export const englishFn = name => fnIn[name.toUpperCase()] || name.toUpperCase();

/** A value as text for the formula bar: 1.5 → "1,5". */
export function localText(v, text) {
  if (typeof v === 'number') return LOC.dec === '.' ? text : text.replace('.', LOC.dec);
  if (typeof v === 'boolean') return localBool(v);
  if (v && typeof v === 'object' && v.code) return localError(v.code);
  return text;
}

/** How to read what is typed here, for parseInput(). */
export const typing = () => ({ dec: LOC.dec, words: hasLocal ? [WORDS[LANG].T, WORDS[LANG].F] : null });

/** SIGNATURES entry → the hint people see. */
export function localSignature(sig) {
  if (!sig || (LOC.list === ',' && !Object.keys(fnOut).length)) return sig;
  return sig.replace(/^[A-Z0-9.]+/, localFn).replace(/,/g, LOC.list).replace(/[a-z][a-z_]*/g, w => (ARG_LANG >= 0 && !LOC.english && ARGS[w]?.[ARG_LANG]) || w);
}

// ─── Formulas ─────────────────────────────────────────────────────────────────

const NAME = /^[\p{L}_][\p{L}\p{N}_.]*/u;

/** Splits a formula into pieces that can be translated; everything else is copied as it is. */
function pieces(src, dec) {
  const out = [];
  const num = dec === ',' ? /^(\d+(,\d*)?|,\d+)([eE][+-]?\d+)?/ : /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/;
  const put = (t, v) => out.push({ t, v });
  let i = 0, value = false, braces = 0;
  while (i < src.length) {
    const ch = src[i], rest = src.slice(i);
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < src.length && (src[j] !== ch || src[j + 1] === ch)) j += src[j] === ch ? 2 : 1;
      put('raw', src.slice(i, j + 1)); i = j + 1; value = true; continue;
    }
    if (ch === '[') {                                    // column names of a table
      const e = bracketEnd(src, i);
      if (e > 0) { put('raw', src.slice(i, e)); i = e; value = true; continue; }
    }
    if (ch === '#') {
      const m = /^#[^\s"(),;+*<>=&]*?[!?]|^#[\p{L}/]+[!?]?/u.exec(rest);
      if (m) { put('err', m[0]); i += m[0].length; value = true; continue; }
    }
    const ref = /^\$?[A-Za-z]{1,3}\$?\d+(?![\p{L}\p{N}_.(])|^\$?\d+:\$?\d+/u.exec(rest);
    if (ref) { put('raw', ref[0]); i += ref[0].length; value = true; continue; }
    const nm = NAME.exec(rest);
    if (nm) {
      const after = /^\s*\(/.test(rest.slice(nm[0].length));
      put(after ? 'fn' : rest[nm[0].length] === '!' || out.at(-1)?.v === '!' ? 'raw' : 'word', nm[0]);
      i += nm[0].length; value = true; continue;
    }
    const nu = (/\d/.test(ch) || (!value && ch === dec)) && num.exec(rest);
    if (nu) { put('num', nu[0]); i += nu[0].length; value = true; continue; }
    if (ch === '{') braces++; if (ch === '}') braces--;
    if (ch === ',' || ch === ';' || (ch === '\\' && braces)) { put(braces ? 'arr' : 'sep', ch); i++; value = false; continue; }
    if (!/\s/.test(ch)) value = ch === ')' || ch === '}' || ch === '%';
    put('raw', ch); i++;
  }
  return out;
}

/** Formula from the workbook → the form people type and read. */
export function toLocal(formula) {
  if (LOC.dec === '.' && LOC.list === ',' && !Object.keys(fnOut).length) return formula;
  return pieces(formula, '.').map(({ t, v }) => {
    if (t === 'fn') return localFn(v.toUpperCase());
    if (t === 'word') return /^true$/i.test(v) ? words.T : /^false$/i.test(v) ? words.F : v;
    if (t === 'num') return LOC.dec === '.' ? v : v.replace('.', ',');
    if (t === 'sep') return LOC.list;
    if (t === 'arr') return v === ',' && LOC.dec === ',' ? '\\' : v;
    if (t === 'err') return localError(v.toUpperCase());
    return v;
  }).join('');
}

/** What was typed → the form the workbook holds. English formulas work too. */
export function fromLocal(formula) {
  if (!hasLocal) return formula;
  const own = pieces(formula, LOC.dec);
  const fns = own.filter(p => p.t === 'fn').map(p => p.v.toUpperCase());
  const known = Object.keys(NAMES[LANG]);
  // =SUM(A1,B1): only English names and no semicolon, so read it as an English formula
  const english = LOC.dec === '.' || (!own.some(p => p.v === ';') && own.some(p => p.t === 'sep' || p.t === 'num') && fns.length && fns.every(f => !fnIn[f]) && fns.some(f => known.includes(f)));
  return pieces(formula, english ? '.' : LOC.dec).map(({ t, v }) => {
    if (t === 'fn') return englishFn(v);
    if (t === 'word') { const u = v.toUpperCase(); return u === WORDS[LANG].T ? 'TRUE' : u === WORDS[LANG].F ? 'FALSE' : v; }
    if (t === 'num') return v.replace(',', '.');
    if (t === 'sep') return ',';
    if (t === 'arr') return v === '\\' ? ',' : v;
    if (t === 'err') return errIn[v.toUpperCase()] || v;
    return v;
  }).join('');
}

// ─── Numbers and dates as typed ───────────────────────────────────────────────

/**
 * "1.234,56" or "1,234.56" → {n, grouped, decimals}; null when it isn't a number.
 * dec is the decimal sign expected; the other one is understood where it can only mean one thing.
 */
export function parseDigits(text, dec = LOC.dec) {
  let s = text.replace(/(\d)[\u0020\u00a0\u202f'’](?=\d{3}(?!\d))/g, '$1\u0001');
  let grouped = s.includes('\u0001');
  if (grouped && !/^\d{1,3}(\u0001\d{3})+([.,]\d*)?$/.test(s)) return null;
  s = s.replace(/\u0001/g, '');
  if (!/^(\d[\d.,]*|[.,]\d+)$/.test(s)) return null;
  const points = s.split('.').length - 1, commas = s.split(',').length - 1;
  let d = null;
  if (points && commas) { d = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ','; if (s.split(d).length > 2) return null; }
  else if (points + commas > 1) d = null;
  else if (points + commas === 1) {
    const ch = points ? '.' : ',';
    if (ch === dec) d = ch;
    else if (/^\d{1,3}[.,]\d{3}$/.test(s) && !/^0/.test(s) && !grouped) d = null;
    else if (dec === ',') d = ch;
    else return null; // "1,5" where a point is expected stays text
  }
  const [int, frac = ''] = d ? s.split(d) : [s];
  if (/[.,]/.test(int)) { if (!/^\d{1,3}([.,])\d{3}(\1\d{3})*$/.test(int)) return null; grouped = true; }
  const n = parseFloat(`${int.replace(/[.,]/g, '') || '0'}.${frac || '0'}`);
  return { n, grouped, decimals: frac.length };
}

/** Which decimal sign does a table use? Looks for numbers that can only be read one way. */
export function guessDecimal(rows, fallback = LOC.dec) {
  let comma = 0, point = 0;
  for (const row of rows.length > 3000 ? rows.slice(0, 3000) : rows) for (const v of row) {
    if (typeof v !== 'string' || v.length > 30 || !/\d[.,]\d/.test(v)) continue;
    const s = v.replace(/[\s\u00a0\u202f'’%$€£¥+-]|Kč|zł|CHF|EUR|USD/g, '');
    if (/^\d+,(\d{1,2}|\d{4,})$/.test(s) || /^0,\d+$/.test(s) || /^\d{1,3}(\.\d{3})+,\d+$/.test(s) || /^\d{1,3}(\.\d{3}){2,}$/.test(s)) comma++;
    else if (/^\d+\.(\d{1,2}|\d{4,})$/.test(s) || /^0\.\d+$/.test(s) || /^\d{1,3}(,\d{3})+\.\d+$/.test(s) || /^\d{1,3}(,\d{3}){2,}$/.test(s)) point++;
  }
  return comma === point ? fallback : comma > point ? ',' : '.';
}

/** Format codes inside TEXT(): "TT.MM.JJJJ" and "#.##0,00" as a German workbook has them. */
export function englishFormat(f) {
  if (!hasLocal || typeof f !== 'string') return f;
  let s = f;
  const year = { de: /J/gi, fr: /A(?!M\/PM)/gi, es: /A(?!M\/PM)/gi, pl: /R/gi, cs: /R/gi }[LANG];
  if (/^[^"]*$/.test(s) && !/0|#/.test(s)) {
    if (LANG === 'de' && /T|J/i.test(s)) s = s.replace(/T/gi, 'd').replace(year, 'y');
    else if (LANG === 'fr' && /J|AA/i.test(s)) s = s.replace(/J/gi, 'd').replace(year, 'y');
    else if (/(AA|RR)/i.test(s)) s = s.replace(year, 'y');
  } else if (LOC.dec === ',' && /0,0+(?!\d)|#\.##0/.test(s) && !/#,##0|0\.0/.test(s)) s = s.replace(/[.,]/g, ch => (ch === '.' ? ',' : '.'));
  else if (LOC.dec === ',' && /#\.##0/.test(s)) s = s.replace(/[.,]/g, ch => (ch === '.' ? ',' : '.'));
  return s;
}
