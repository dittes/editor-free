// parse.js
// Sorts the lines of a resume (from a PDF or Word file) into sections and entries. Works in six languages.
// A line is { text, size, bold, page } plus, from a PDF, its pieces (segs), position and bullet flag.
//
// The idea: dates mark the entries. How the first entry of a section is built (where its date stands, how
// many lines come before it, what its first line looks like) shows where the other ones begin.

import { normalize, newSection, newItem, blankData, HAS_BULLETS } from './doc.js';
import { t } from './i18n.js';

// ─── Words ────────────────────────────────────────────────────────────────────

const HEADINGS = {
  summary: 'summary|profile|professional summary|professional profile|personal profile|personal statement|executive summary|career summary|career objective|about|about me|objective|kurzprofil|profil|persönliches profil|zusammenfassung|über mich|résumé|à propos|à propos de moi|profil professionnel|objectif|perfil|perfil profesional|resumen|resumen profesional|extracto|sobre mí|objetivo|o mně|shrnutí|profesní profil|profil zawodowy|podsumowanie|podsumowanie zawodowe|o mnie|cel zawodowy',
  experience: 'experience|experiences|work experience|professional experience|professional background|relevant experience|career history|employment|employment history|work history|work|career|internships|appointments|academic appointments|positions|positions held|academic positions|research experience|teaching experience|clinical experience|military experience|berufserfahrung|berufserfahrungen|berufspraxis|praxiserfahrung|praktische erfahrung|berufliche erfahrung|berufliche erfahrungen|erfahrung|werdegang|beruflicher werdegang|berufliche tätigkeiten|berufliche stationen|berufliche laufbahn|praktika|expérience|expériences|expérience professionnelle|expériences professionnelles|parcours professionnel|parcours|stages|experiencia|experiencia laboral|experiencia profesional|trayectoria profesional|pracovní zkušenosti|pracovní zkušenost|praxe|pracovní praxe|zkušenosti|zaměstnání|profesní zkušenosti|doświadczenie|doświadczenie zawodowe|przebieg kariery|historia zatrudnienia',
  education: 'education|academic background|academic history|education and training|qualifications|academic qualifications|studies|ausbildung|bildung|schulbildung|hochschulbildung|akademische ausbildung|schulische ausbildung|studium|bildungsweg|akademischer werdegang|schule|aus- und weiterbildung|aus und weiterbildung|formation|formations|études|diplômes|parcours scolaire|parcours académique|educación|formación|formación académica|estudios|vzdělání|dosažené vzdělání|studium|wykształcenie|edukacja',
  skills: 'skills|technical skills|core skills|key skills|top skills|professional skills|hard skills|soft skills|core competencies|competencies|expertise|areas of expertise|technologies|technical expertise|software|tech stack|tools|digital skills|computer skills|it skills|kenntnisse|fähigkeiten|kompetenzen|kernkompetenzen|fachkenntnisse|it-kenntnisse|edv-kenntnisse|edv kenntnisse|edv|technische kenntnisse|besondere kenntnisse|weitere kenntnisse|kenntnisse und fähigkeiten|compétences|compétences clés|compétences techniques|savoir-faire|informatique|habilidades|aptitudes|competencias|conocimientos|informática|principales aptitudes|dovednosti|schopnosti|znalosti|klíčové dovednosti|odborné znalosti|počítačové dovednosti|umiejętności|kompetencje|kluczowe kompetencje|umiejętności techniczne',
  languages: 'languages|language skills|sprachen|sprachkenntnisse|fremdsprachen|langues|langues étrangères|idiomas|lenguas|jazyky|jazykové znalosti|jazykové dovednosti|języki|języki obce|znajomość języków|znajomość języków obcych',
  projects: 'projects|personal projects|side projects|key projects|selected projects|open source|projekte|ausgewählte projekte|projets|projets personnels|proyectos|projekty|vlastní projekty|projekty własne',
  certifications: 'certifications|certification|certificates|licenses|licenses & certifications|courses|training|trainings|professional development|zertifikate|zertifizierungen|weiterbildung|weiterbildungen|fortbildungen|fortbildung|schulungen|certificats|certifications et licences|formations complémentaires|certificaciones|certificados|cursos|certifikáty|kurzy|školení|certyfikaty|kursy|szkolenia|szkolenia i certyfikaty',
  custom: 'awards|honors|honours|honors-awards|achievements|publications|volunteer|volunteering|volunteer work|volunteer experience|interests|hobbies|activities|extracurricular activities|leadership|references|patents|research|additional information|auszeichnungen|preise|ehrenamt|ehrenamtliches engagement|engagement|interessen|hobbys|hobbies|veröffentlichungen|publikationen|referenzen|sonstiges|weitere angaben|prix|distinctions|bénévolat|centres d’intérêt|loisirs|références|divers|premios|voluntariado|intereses|aficiones|publicaciones|referencias|otros datos|ocenění|zájmy|koníčky|dobrovolnictví|publikace|reference|další informace|nagrody|wolontariat|zainteresowania|publikacje|referencje|osiągnięcia|dodatkowe informacje',
  contact: 'contact|contact me|contact details|contact information|personal details|personal information|personal data|details|info|links|kontakt|kontaktdaten|persönliche daten|persönliches|zur person|coordonnées|contactez-moi|état civil|contacto|datos de contacto|datos personales|contactar|kontaktní údaje|osobní údaje|dane kontaktowe|dane osobowe',
};
const squeeze = s => s.toLowerCase().replace(/['’`]/g, '’').replace(/[^\p{L}’]/gu, '');
const KNOWN = new Map();
const SPELLED = new Map();
for (const [type, words] of Object.entries(HEADINGS)) for (const w of words.split('|')) if (!KNOWN.has(squeeze(w))) { KNOWN.set(squeeze(w), type); SPELLED.set(squeeze(w), w); }

const MODIFIER = /^(?:relevant|selected|other|additional|recent|previous|key|main|my|weitere|sonstige|ausgewählte|relevante|bisherige|autres|otros|otras|další|inne)\s+/i;
/** The section type that a heading stands for, or null. "E D U C A T I O N" and "Skills & Languages" count too. */
export function headingType(text) {
  const s = text.replace(/\s*[:：]\s*$/, '').trim();
  if (s.length > 60 || /[,;]\s*$|\d/.test(s)) return null;
  const whole = KNOWN.get(squeeze(s));
  if (whole) return whole;
  const plain = s.replace(MODIFIER, '');
  if (plain !== s) return KNOWN.get(squeeze(plain)) || null;
  for (const by of [/\s*[&/+|,]\s*|\s+(?:and|und|sowie|et|y|e|a|i|oraz)\s+/i, /\s+/]) {
    const parts = s.split(by).filter(Boolean).map(x => KNOWN.get(squeeze(x)));
    if (parts.length > 1 && parts.every(Boolean)) return parts[0];
  }
  return null;
}
/** Small labels inside an entry that only say "here come the bullets". */
const FILLER = /^(?:(?:key )?(?:highlights|responsibilities|achievements|duties|accomplishments)|aufgaben|tätigkeiten|schwerpunkte|missions|funciones|tareas|náplň práce|obowiązki|zakres obowiązków)\s*:?$/iu;
export const isHeading = text => !!headingType(text);

const B = '(?<![\\p{L}\\d])', E = '(?![\\p{L}\\d])';
const MONTH = '(?:january|february|march|april|june|july|august|september|october|november|december|jan|feb|mar|apr|may|jun|jul|aug|sept|sep|oct|nov|dec|januar|jänner|februar|märz|mai|juni|juli|oktober|dezember|jän|mär|mrz|okt|dez|janvier|février|mars|avril|juin|juillet|août|septembre|octobre|novembre|décembre|janv|févr|fév|avr|juil|déc|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|ene|abr|ago|dic|leden|ledna|únor|února|březen|března|duben|dubna|květen|května|červenec|července|červen|června|srpen|srpna|září|říjen|října|listopadu|listopad|prosinec|prosince|styczeń|stycznia|luty|lutego|marzec|marca|kwiecień|kwietnia|maja|maj|czerwiec|czerwca|lipiec|lipca|sierpień|sierpnia|wrzesień|września|październik|października|listopada|grudzień|grudnia|sty|lut|kwi|cze|lip|sie|wrz|paź|lis|gru|spring|summer|autumn|fall|winter|frühjahr|sommer|herbst|wise|sose|ws|ss)';
const YEAR = '(?:19|20)\\d{2}';
const POINT = `(?:(?:\\d{1,2}\\.?\\s+)?${MONTH}\\.?(?:\\s+\\d{1,2},)?[\\s,/-]*(?:de\\s+|del\\s+)?${YEAR}(?:/\\d{2})?|${MONTH}\\.?\\s*['’]\\d{2}|\\d{1,2}[./]\\s?\\d{1,2}[./]\\s?${YEAR}|\\d{1,2}\\s?[./-]\\s?${YEAR}|${YEAR}[-./](?:0[1-9]|1[0-2])(?:[-./]\\d{2})?|${YEAR}-${MONTH}${E}|${YEAR}(?:/\\d{2})?)(?!\\d)`;
const NOW = '(?:presently|present|currently|current|now|today|ongoing|(?:bis\\s+)?heute|aktuell|laufend|jetzt|(?:à\\s+)?présent|aujourd[\'’]hui|(?:à\\s+)?ce\\s+jour|en\\s+cours|actuel|(?:la\\s+)?actualidad|actualmente|actual|(?:el\\s+)?presente|hoy|současnost[i]?|dosud|nyní|dnes|obecnie|teraz|nadal|dziś)';
const SEP = '\\s*(?:[-–—−~‒→]+|(?<=[\\s\\d])(?:to|until|till|through|bis|à|au|a|al|hasta|až|do)(?=\\s))\\s*(?:\\|\\s*)?';
const FROM = '(?:(?:from|seit|since|von|ab|depuis|desde|du|de|od)\\s+)?';
const RANGE = new RegExp(`\\(?${B}${FROM}(${POINT}|${MONTH}\\.?|\\d{2}/\\d{2})${SEP}(${POINT}|\\d{2}/\\d{2}|${NOW})${E}\\)?`, 'iu');
// Two full dates side by side: the dash between them was drawn or lost
const PAIR = new RegExp(`(?:^|\\|\\s*)(${POINT})\\s*(?:\\|\\s*)*(${POINT}|${NOW})$`, 'iu');
const SINCE = new RegExp(`\\(?${B}(?:seit|since|depuis|desde|od|from|ab)\\s+(${POINT})${E}\\)?`, 'iu');
const OPEN = new RegExp(`(?:^|\\|\\s*)(${POINT})\\s*[–—-]+\\s*$`, 'iu');
const SINGLE = new RegExp(`^(?:${POINT})$`, 'iu');
const LAST = new RegExp(`(?:^|[\\s,|(·•–—-])\\s*\\(?(${POINT})\\)?$`, 'iu'), FIRST = new RegExp(`^(${POINT})\\s*[:|–—-]?\\s+`, 'iu');
const MIDDLE = new RegExp(`,\\s+(${POINT}),\\s+(?=\\p{Lu})`, 'iu');
const DURATION = /\s*[(·•|,]?\s*(?<![\p{L}\d])\d{1,2}\+?\s*(?:years?|yrs?|jahre?n?|ans?|años?|let|rok[yu]?|lata?|months?|mos?|monate?n?|mois|mes(?:es)?|měsíc[eů]?|miesi[ąę]c[ey]?|miesięcy)\.?(?:\s*(?:,|and|und|et|y|a|i)?\s*\d{1,2}\s*(?:months?|mos?|monate?n?|mois|mes(?:es)?|měsíc[eů]?|miesi[ąę]c[ey]?|miesięcy)\.?)?\s*\)?\s*$/iu;

/** Find the dates in a text: { start, end, rest, range } or null. */
function dateIn(text, loose = true) {
  const clean = s => s.replace(DURATION, '').replace(/\(\s*\)/g, '').replace(/\s*\|\s*(?=\||$)/g, '').replace(/^[\s|,·•–—:-]+|[\s|,·•–—:(-]+$/g, '').trim();
  const pair = text.match(PAIR);
  if (pair && (!pair.index || /\p{L}|\d[./]\d/u.test(pair[1]))) return { start: pair[1], end: pair[2], rest: clean(text.slice(0, pair.index)), range: true };
  const m = text.match(RANGE);
  if (m) {
    let [all, start, end] = m;
    if (/^\p{L}+\.?$/u.test(start)) { const y = end.match(/(?:19|20)\d{2}/); if (!y) return null; start = `${start} ${y[0]}`; }
    const before = text.slice(0, m.index), after = text.slice(m.index + all.length);
    return { start: start.trim(), end: end.replace(/^bis\s+/i, '').trim(), rest: clean(`${before.trim()} | ${after.replace(DURATION, '').trim()}`), range: true };
  }
  const short = text.match(/(?<![\d./-])((?:19|20)(\d{2}))\s?[-–]\s?(\d{2})(?![\d./-])/);
  if (short && short[3] > short[2] && (+short[3] > 12 || /–/.test(short[0]))) return { start: short[1], end: short[1].slice(0, 2) + short[3], rest: clean(text.replace(short[0], ' | ')), range: true };
  const open = text.match(OPEN);
  if (open) return { start: open[1], end: t('Present'), rest: clean(text.slice(0, open.index)), range: true };
  const since = text.match(SINCE);
  if (since) return { start: since[1], end: t('Present'), rest: clean(text.replace(since[0], ' | ')), range: true };
  if (!loose) return null;
  for (const re of [LAST, FIRST]) { const x = text.match(re); if (x && !/\([^)]*\p{L}[^)]*$/u.test(text.slice(0, x.index)) && !/(?<!\p{L})(?:in|im|en|v|w|of|by|for|until|since|du|de|aus|von|class of)$/iu.test(text.slice(0, x.index))) return { start: '', end: x[1].trim(), rest: clean(text.replace(x[0], ' | ')), range: false }; }
  const mid = text.match(MIDDLE);
  if (mid) return { start: '', end: mid[1], rest: clean(text.replace(mid[0], ' | ')), range: false };
  // A date in its own cell
  const cells = text.split(' | '), i = cells.findIndex(c => SINGLE.test(c.trim()));
  return i >= 0 ? { start: '', end: cells[i].trim(), rest: clean(cells.filter((_, k) => k !== i).join(' | ')), range: false } : null;
}

/** Nothing but dates or a duration. */
export function isLabel(text) {
  const s = text.trim();
  if (SINGLE.test(s)) return true;
  const d = dateIn(s, false);
  return d ? !d.rest : s.replace(DURATION, '') === '' || new RegExp(`^${POINT}${SEP}$`, 'iu').test(`${s} `) || new RegExp(`^(?:${SEP})?${NOW}$`, 'iu').test(s);
}
/** The text goes on in the next line: "2019 –", "Mar 2018 to". */
export const endsOpen = text => /(?:\d|\p{L})\s*(?:[-–—]|\s(?:to|bis|à|a|až|do))\s*$/iu.test(text) && /\d{4}/.test(text);

const TITLE = /(?<!\p{L})(?:engineer|developer|manager|director|designer|analyst|consultant|assistant|associate|intern(?:ship)?|trainee|head|lead|leader|officer|president|ceo|cto|cfo|coo|founder|co-founder|owner|partner|administrator|architect|scientist|researcher|specialist|coordinator|supervisor|teacher|lecturer|tutor|nurse|accountant|editor|writer|programmer|technician|representative|freelancer?|volunteer|professor|executive|strategist|producer|clerk|cashier|waiter|waitress|driver|chef|cook|barista|agent|advisor|planner|recruiter|buyer|student|apprentice|fellow|\p{L}*(?:leiter|entwickler|ingenieur|berater|assistent|kaufmann|referent|sachbearbeiter|techniker|mechaniker|verkäufer|lehrer|pfleger|gestalter|student|praktikant|mitarbeiter|hilfskraft|fachkraft|administrator|koordinator|analyst|architekt|forscher|redakteur|geschäftsführer|buchhalter|meister|controller|arzt|betreuer|trainer|tester)(?:in|\*in|:in|\/in|\(in\)|\/-in)?|\p{L}*(?:leitung|kauffrau)|praktikum|werkstudium|auszubildende[r]?|azubi|volontariat|ingénieure?|développeu(?:r|se)|responsable|chef|cheffe|directeur|directrice|consultante?|stagiaire|assistante?|chargée?|technicien(?:ne)?|enseignante?|professeure?|gérante?|vendeu(?:r|se)|infirmi(?:er|ère)|comptable|ingenier[oa]|desarrollador[a]?|gerente|director[a]?|consultor[a]?|diseñador[a]?|analista|becari[oa]|asistente|técnic[oa]|profesor[a]?|jef[ea]|encargad[oa]|enfermer[oa]|contable|inženýr(?:ka)?|vývojář(?:ka)?|manažer(?:ka)?|vedoucí|ředitel(?:ka)?|konzultant(?:ka)?|asistent(?:ka)?|analyti(?:k|čka)|učitel(?:ka)?|účetní|stážist(?:a|ka)|specialista|technik|programátor(?:ka)?|inżynier|programist(?:a|ka)|kierownik|kierowniczka|dyrektor(?:ka)?|menedżer(?:ka)?|konsultant(?:ka)?|asystent(?:ka)?|analityk|nauczyciel(?:ka)?|księgow[ya]|stażyst(?:a|ka)|specjalist(?:a|ka)|projektant(?:ka)?)(?!\p{L})/iu;
const DEGREE = /(?<!\p{L})(?:bachelor|master|magister|diplom\p{L}*|doctor(?:ate)?|ph\.?\s?d|mba|b\.?\s?sc|m\.?\s?sc|b\.?\s?a|m\.?\s?a|b\.?\s?eng|m\.?\s?eng|b\.?\s?s|m\.?\s?s|ll\.?\s?[bm]|degree|associate|minor|major|certificate|diploma|a-levels?|gcse|abitur|fachabitur|mittlere reife|realschulabschluss|staatsexamen|promotion|ausbildung|lehre|licence|licenciatura|licenciad[oa]|grado|máster|maestría|doctorado|doctorat|baccalauréat|bac|bts|dut|bachillerato|inženýr|ing|mgr|bc|magisterské|bakalářské|maturita|inżynier|licencjat|magisterskie|matura|studia|studium)(?!\p{L})/iu;
/** A degree without its subject. */
const BARE = /^(?:(?:(?:bachelor|master)['’]s(?= degree)|bachelor|master|magister|doctor|diplom|diploma|certificate|licence|licenciatura|grado|máster|ph\.?\s?d\.?|mba|[bm]\.?\s?(?:sc|a|eng|s|ed)\.?|dr\.?|ing\.?|mgr\.?|bc\.?)(?:\s+(?:of|of (?:science|arts|engineering|laws|education)|degree))?(?:\s+in)?)$/iu;
const ORG = /(?<!\p{L})(?:gmbh|ag|kg|kgaa|ohg|gbr|ug|se|e\.\s?v|inc|corp|corporation|llc|ltd|limited|llp|plc|co|company|group|gruppe|holding|labs?|laborator(?:y|ies)|bank|studios?|agency|agentur|solutions|systems|technologies|software|consulting|partners|foundation|stiftung|institute?|institut|hospital|klinik(?:um)?|krankenhaus|ministry|ministerium|museum|council|sarl|sas|sa|s\.a|s\.l|sl|s\.r\.o|a\.s|sp\. z o\.o|spółka|société|groupe|empresa|grupo|université|universidad|università|university|universität|universiteit|univerzita|uniwersytet|politechnika|politécnica|polytechnique|technische|college|school|schule|\p{L}+schule|\p{L}*gymnasium|hochschule|fachhochschule|académie|academy|akademie|akademia|école|lycée|escuela|instituto|colegio|facult(?:y|ad|é)|fakulta|škola|gymnázium|szkoła|liceum|technikum|vysoké učení)(?!\p{L})/iu;
const SCHOOL = /universit|univerzit|uniwersytet|politec|polytech|college|school|schule|hochschul|acad[eé]m|akadem|institut|gymnasium|gymn[aá]zium|[eé]cole|lyc[eé]e|escuela|colegio|facult|fakult|škola|szkoła|liceum|technikum|učení/i;
const COMPANY_TAIL = /^(?:inc|llc|ltd|limited|gmbh|ag|kg|se|plc|co|corp|s\.?a|s\.?l|s\.?r\.?o|a\.?s|llp|lp|ph\.?d|mba)\.?$/i;
const COUNTRY = /(?<!\p{L})(?:usa|u\.s\.a?|us|uk|united (?:kingdom|states)|england|scotland|ireland|germany|deutschland|de|austria|österreich|at|switzerland|schweiz|ch|france|spain|españa|es|italy|italia|poland|polska|pl|czech republic|czechia|česko|cz|netherlands|nl|belgium|belgique|portugal|sweden|norway|denmark|finland|canada|australia|india|china|japan|singapore|brazil|mexico|türkiye|turkey|[A-Z]{2})$/iu;
const REMOTE = /^(?:\(?(?:remote|home ?office|hybrid|télétravail|remoto|zdalnie|na dálku)\)?)$/i;
const URL = /^(?:https?:\/\/)?(?:www\.)?[\w-]+(?:\.[\w-]+)+(?:\/\S*)?$/i;
const PLACE = /^\p{Lu}[\p{L}.'’ -]{1,30}(?:,\s*\p{Lu}[\p{L}.'’ -]{1,25}){0,2}$/u;
const placeSure = s => s.length < 45 && !TITLE.test(s) && !ORG.test(s) && (REMOTE.test(s) || (PLACE.test(s) && s.includes(',') && COUNTRY.test(s)));
const placeLike = s => s.length < 45 && !TITLE.test(s) && !ORG.test(s) && !DEGREE.test(s) && (REMOTE.test(s) || PLACE.test(s));

const BULLET = /^(?:[•·▪●◦‣⁃∙○◆◇■□➢➤►▸▶✓✔❖]\s*|[*–—-]\s+)/u;
const isCaps = s => s === s.toUpperCase() && /\p{L}{2}/u.test(s);

// ─── Lines ────────────────────────────────────────────────────────────────────

const half = v => Math.round(v * 2) / 2;
/** How the first words of a line look. */
const headLook = l => `${half(l.size)}${l.segs[0].runs?.[0]?.bold ? 'b' : ''}${l.segs[0].runs?.[0]?.italic ? 'i' : ''}${isCaps(l.text) ? 'c' : ''}`;
const look = l => `${half(l.size)}${l.bold ? 'b' : ''}${isCaps(l.text) ? 'c' : ''}`;
function median(v) { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1] || 10; }

const ALONE = new RegExp(`^${DURATION.source}`, 'iu'); // "6 years 2 months" below a company
/** Lines from a Word file have no positions: bring both kinds into one shape. */
function prepare(lines) {
  const list = [];
  for (const l of lines) {
    const last = list[list.length - 1];
    if (FILLER.test(l.text) || ALONE.test(l.text)) continue;
    // Start and end year below each other
    if (last && /^(?:19|20)\d{2}$/.test(last.text) && /^(?:19|20)\d{2}$/.test(l.text) && l.text >= last.text && l.x === last.x) { list.pop(); const text = `${last.text} – ${l.text}`; list.push({ ...last, text, segs: last.segs && [{ ...last.segs[0], text, runs: [{ ...last.segs[0].runs[0], text }] }] }); } else list.push(l);
  }
  return list.map(l => {
    const o = { ...l };
    o.flat = !l.segs;
    if (BULLET.test(o.text) && !/^[●•○◦\s]+$/.test(o.text)) { o.text = o.text.replace(BULLET, ''); o.bullet = true; }
    o.segs = l.segs || o.text.split(' | ').map(text => ({ text, runs: [{ text, bold: l.bold, size: l.size }], bold: l.bold, size: l.size }));
    return o;
  });
}

/** Find the headings. Known words count unless they look like normal text; unknown ones must look like the known ones. */
function markHeadings(lines) {
  const weight = new Map();
  for (const l of lines) weight.set(look(l), (weight.get(look(l)) || 0) + l.text.length);
  const body = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0], bodySize = parseFloat(body) || 10;
  const known = lines.filter(l => !l.bullet && l.segs.length === 1 && isHeading(l.text));
  const marked = known.filter(l => l.heading || look(l) !== body), sizes = marked.map(l => l.size), usual = median(sizes);
  const out = [];
  let over = null; // the last heading
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (known.includes(l)) {
      const plain = look(l) === body && !l.heading, small = l.size < usual - 1 && l.size < bodySize + 0.6 && !isCaps(l.text) && !l.heading && sizes.filter(s => s > l.size + 1).length > 1;
      // "Languages" in the skills of a programmer
      const inside = over?.type === 'skills' && headingType(l.text) === 'languages' && (over.size > l.size + 0.8 || (l.x > over.x + 8 && l.x < over.x + 90) || (look(over) !== look(l) && known.filter(k => headingType(k.text) === 'languages').length > 1));
      if (!inside && !((plain || small) && marked.length > 1)) { l.type = headingType(l.text); over = l; }
      else {
        // A label in front of its text, such as "Languages  Go, Python"
        const next = lines[i + 1];
        if (next && !l.flat && next.page === l.page && Math.abs(next.y - l.y) < 1) { next.text = `${l.text}: ${next.text}`; next.segs = [{ ...l.segs[0], text: `${l.text}:` }, ...next.segs]; next.x = l.x; continue; }
      }
    }
    out.push(l);
  }
  const heads = out.filter(l => l.type), styles = new Map();
  for (const h of heads) styles.set(look(h), [...(styles.get(look(h)) || []), h]);
  const alike = out.filter((l, i) => !l.type && (i > out.indexOf(heads[0]) || i > 2) && !l.bullet && l.segs.length === 1 && styles.has(look(l)) && look(l) !== body && l.text.length < 46 && !dateIn(l.text) && !/[@.;,]/.test(l.text) && /\p{L}{3}/u.test(l.text)
    && (l.size > bodySize + 0.8 || isCaps(l.text)) && (l.flat || styles.get(look(l)).some(h => Math.abs(h.x - l.x) < 3 || Math.abs(h.x + h.right - l.x - l.right) < 4)));
  // The same look right below a heading: that is how entries look here
  const entryLook = new Set(alike.filter(l => out[out.indexOf(l) - 1]?.type).map(look));
  over = null;
  for (const l of out) {
    // Names of groups within the skills
    if (!l.type && !l.heading && over?.type === 'skills' && look(l) !== look(over)) continue;
    if (!l.type && (l.heading && !dateIn(l.text) || (alike.includes(l) && !entryLook.has(look(l)) && alike.filter(a => look(a) === look(l)).length <= styles.get(look(l)).length))) l.type = 'custom';
    if (l.type) over = l;
  }
  return { lines: out, bodySize };
}

// ─── Entries ──────────────────────────────────────────────────────────────────

const firstWord = l => (l.text.match(/^\S+/) || [''])[0].length * l.size * 0.5;
/** The line reaches the right edge, so the next one goes on with the same sentence. */
const full = (l, next) => !l.flat && l.right + firstWord(next) + l.size * 0.25 > l.edge;
const strong = (l, size) => l.bold || l.size > size + 0.7 || isCaps(l.text) || !!l.segs[0].italic || !!l.segs[0].runs?.[0]?.bold;

/** Tell the running text and bullets of a section from the lines that head its entries. */
function markBody(lines, size) {
  let bullet = null, prev = null;
  for (const l of lines) {
    if (l.bullet && l.bold && headDate(l)?.range) l.bullet = false; // a bullet in front of the whole entry
    if (l.icon && !strong(l, size) && !dateIn(l.text)) l.bullet = true;
    l.date = l.bullet ? null : headDate(l);
    l.body = ''; // '' heads an entry, 'new' starts a bullet or paragraph, 'more' goes on with the one before
    const near = prev && !l.flat && (prev.page !== l.page || (prev.y - l.y < l.size * 1.95 && prev.y > l.y)), same = prev && Math.abs(prev.size - l.size) < 0.8 && !(l.bold && !prev.bold);
    if (l.bullet) { l.body = 'new'; bullet = l; } else if (!l.date && prev?.body && near && same && bullet && Math.abs(l.x - bullet.x) < 3) l.body = 'more';
    else if (!l.date && prev?.body && near && same && full(prev, l) && (/^[\p{Ll}\d(]/u.test(l.text) || (!bullet && !strong(l, size)))) l.body = 'more';
    else if (!l.date && l.segs.length === 1 && !l.bold && (l.text.length > 85 || (l.text.length > 40 && /[^.]\.$/.test(l.text)))) { l.body = 'new'; bullet = null; }
    // A line that runs to the edge and goes on below is text, not the head of an entry
    if (!l.body && !l.date && prev && !prev.body && !prev.date && near && same && prev.segs.length === 1 && l.segs.length === 1 && prev.text.length > 45 && !strong(prev, size) && full(prev, l)) { prev.body = 'new'; l.body = 'more'; }
    if (!l.body) bullet = null;
    // Nothing but short text after a paragraph: keep looking like the paragraph
    prev = l;
  }
}

/** Dates in a column of their own can stand beside the first bullet: they belong to the line above the bullets. */
function liftDates(lines) {
  let head = null;
  for (const l of lines) {
    const last = l.segs[l.segs.length - 1];
    if (l.segs.length > 1 && !l.flat && isLabel(last.text) && (l.bullet || (head && head !== l && lines[lines.indexOf(l) - 1].lifted))) {
      const d = dateIn(last.text);
      if (d && !head) continue;
      l.segs = l.segs.slice(0, -1); l.text = l.segs.map(s => s.text).join(' | '); l.right = l.segs[l.segs.length - 1].right; l.lifted = true;
      if (d && !dateIn(head.text)) { head.segs = [...head.segs, last]; head.text += ` | ${last.text}`; }
    }
    if (!l.bullet && !l.lifted) head = l;
  }
}

/** A long first line, "Engineer at Northern Light / Systems Ltd", can need two lines. */
function joinHeads(lines, size) {
  const out = [];
  for (const l of lines) {
    const p = out[out.length - 1];
    if (p && !p.flat && !p.bullet && !l.bullet && p.page === l.page && p.segs.length === 1 && l.segs.length === 1 && p.text.length > 30 && strong(l, size) && headLook(p) === headLook(l) && !dateIn(p.text) && !dateIn(l.text) && p.y - l.y < l.size * 1.5 && full(p, l)) {
      out[out.length - 1] = { ...p, y: l.y, right: l.right, text: `${p.text} ${l.text}`, segs: [{ ...p.segs[0], text: `${p.text} ${l.text}`, runs: [...p.segs[0].runs, { ...l.segs[0].runs[0], text: ' ' }, ...l.segs[0].runs] }] };
    } else out.push(l);
  }
  return out;
}

/** The dates of a line, if the line heads an entry and is not a sentence that mentions a year. */
function headDate(l) {
  const d = dateIn(l.text);
  if (!d) return null;
  if (l.segs.some(s => isLabel(s.text))) return d;
  if (l.text.length > 130 || (/[a-z\d]\.$/.test(l.text) && l.text.length > 50)) return null;
  return d.range || l.text.length < 90 ? d : null;
}

/** Cut the lines of a section into entries. */
function cutEntries(lines, type, size) {
  const starts = new Set([0]), anchors = lines.map((l, i) => i).filter(i => lines[i].date && !lines[i].body);
  const first = lines[0], sig = headLook(first), marked = strong(first, size);
  const isStart = l => marked && !l.body && headLook(l) === sig && !isLabel(l.text) && (l.flat || Math.abs(l.x - first.x) < 3) && !(first.date && isLabel(first.segs[0].text));
  if (anchors.length) {
    let lead = 0; // lines of an entry before the one with the date
    while (lead < anchors[0] && !lines[anchors[0] - 1 - lead].body) lead++;
    if (lead > 3) lead = 3;
    anchors.forEach((a, n) => {
      if (!n) { if (a - lead > 0 && lines.slice(0, a - lead).every(l => !l.body) === false) starts.add(a - lead); return; }
      const floor = anchors[n - 1];
      let from = a, seen = a;
      while (from > floor + 1 && !lines[from - 1].body && a - from < Math.max(lead, 2)) { from--; if (isStart(lines[from])) seen = from; }
      if (seen === a && !isStart(lines[a])) seen = Math.max(from, a - lead);
      starts.add(seen);
    });
    lines.forEach((l, i) => { if (i && isStart(l) && !l.date && (lines[i - 1].body || (!lines[i - 1].date && lines[i - 1].y - l.y > l.size * 1.9))) starts.add(i); });
  } else {
    const gaps = lines.slice(1).map((l, i) => (l.flat || l.page !== lines[i].page ? 0 : lines[i].y - l.y)).filter(g => g > 0), usual = gaps.length ? Math.min(...gaps) : 0;
    lines.forEach((l, i) => {
      if (!i || l.body) return;
      if (marked ? isStart(l) : type === 'certifications' || type === 'custom' || lines[i - 1].body || (!l.flat && lines[i - 1].y - l.y > usual * 1.3)) starts.add(i);
    });
  }
  const at = [...starts].sort((a, b) => a - b);
  return at.map((s, i) => lines.slice(s, at[i + 1]));
}

/** The pieces of an entry's first lines, split where the look changes or a separator stands. */
function pieces(line) {
  const out = [], drop = line.date;
  line.segs.forEach((seg, n) => {
    let run = null;
    const runs = [];
    for (const r of seg.runs || []) {
      if (!r.text) continue;
      if (run && (/(?<!\p{L})(?:in|of|im|für|de|en|and|und|&)\s*$/iu.test(run.text) || (run.bold === r.bold && !!run.italic === !!r.italic) || !/[\p{L}\d]/u.test(r.text) || !/[\p{L}\d]/u.test(run.text))) run.text += r.text; else runs.push(run = { ...r });
    }
    let text = runs.map(r => r.text).join(' | ').replace(/\s+/g, ' ');
    // The dates can be spread over several looks; compare without separators
    if (drop) { const d = dateIn(text) || dateIn(seg.text); if (d && (d.end === drop.end || d.start === drop.start)) text = dateIn(text) ? d.rest : ''; else if (isLabel(seg.text)) text = ''; }
    text = text.replace(DURATION, '');
    for (const x of text.split(/\s*\|\s*|\s+[·•]\s+|\s+[–—-]\s+/)) {
      const s = x.replace(/^[\s,;:(·•–—-]+|[\s,;:·•–—-]+$/g, '').replace(/^(?:@|at|bei|chez)\s+(?=\p{Lu})/u, '').replace(/^([^(]*)\)$/, '$1').trim();
      if (s && /[\p{L}\d]/u.test(s)) if (!/^(?:@|at|bei|chez|in|en)$/i.test(s)) out.push({ text: s, n, line, place: !!seg.place });
    }
  });
  return out;
}

function toItem(type, lines, size) {
  const item = newItem(type, {}), names = [];
  const has = 'location' in item;
  let place = '', i = 0;
  const anchor = lines.findIndex(l => l.date && !l.body);
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (l.body) break;
    const found = pieces(l);
    if (i > anchor && i > 0 && !l.date) {
      // After the dates only what is still missing belongs to the head of the entry
      const open = names.length < 2 || (type === 'experience' && l.segs.length === 1 && TITLE.test(l.text) && !names.some(n => TITLE.test(n.text)) && (strong(l, size) || l.text.split(' ').length < 6)) || (has && !place && found.length === 1 && (placeSure(found[0].text) || (i === anchor + 1 && lines[i + 1]?.bullet && found[0].text.split(' ').length < 4 && !strong(l, size) && placeLike(found[0].text))));
      if (!open) break;
    }
    if (l.date && !item.start && !item.end) { item.start = l.date.start; item.end = l.date.end; } else if (l.date && item.end) break;
    for (const p of found) {
      if ('url' in item && URL.test(p.text)) { item.url = p.text; continue; }
      if (!place && has && (p.place || placeSure(p.text) || (type !== 'education' && names.length > 1 && i === anchor + 1 && !l.date && placeLike(p.text)))) place = p.text; else names.push(p);
    }
  }
  return { item, names, place, rest: lines.slice(i), lines };
}

const year = s => +(s.match(/(?:19|20)\d{2}/) || [0])[0];
/** More than 0: reads like a job title or degree; less: like a company or school. */
const score = (type, s) => (type === 'education' ? (DEGREE.test(s) ? 1 : 0) - (SCHOOL.test(s) ? 1 : 0) : (TITLE.test(s) ? 1 : 0) - (ORG.test(s) ? 1 : 0));
const AT = /^(.{3,}?)\s+(?:@|at|bei|chez|en|ve|w|for|für)\s+(\p{Lu}.*)$/u;

function parseEntries(type, lines, size) {
  if (!lines.length) return [];
  liftDates(lines);
  lines = joinHeads(lines, size);
  markBody(lines, size);
  const all = cutEntries(lines, type, size).map(x => toItem(type, x, size)), wide = type === 'experience' || type === 'education';
  // "Company, 2018 – 2024" above several jobs with their own dates
  if (type === 'experience') {
    for (let i = 0; i < all.length - 1; i++) {
      const a = all[i], b = all[i + 1];
      if (a.names.length === 1 && !a.rest.length && a.item.start && b.item.start && b.names.length === 1 && year(b.item.start) >= year(a.item.start) && score(type, a.names[0].text) < 1) { for (let k = i + 1; k < all.length && all[k].names.length === 1 && score(type, all[k].names[0].text) >= 0; k++) all[k].group = a; a.gone = true; }
    }
  }
  const list = all.filter(a => !a.gone);
  // "Company / Place / Job title": the job title is the one that reads like one
  for (const a of list) if (type === 'experience' && a.names.length > 2 && !TITLE.test(a.names[0].text) && !TITLE.test(a.names[1].text)) { const k = a.names.findIndex(n => TITLE.test(n.text)); if (k > 0) a.names.splice(1, 0, ...a.names.splice(k, 1)); }
  // "Company, City" above the job title: the place shows which one is the company
  for (const a of list) {
    const [x, y, z] = a.names;
    if (type === 'experience' && a.names.length === 3 && !a.place && x.line === y.line && x.n === y.n && z.line !== x.line && placeLike(y.text) && !TITLE.test(x.text)) { a.place = y.text; a.names = [z, x]; }
  }
  // "PhD / Princeton University / Computer Science": the subject belongs to the degree
  for (const a of list) {
    if (type !== 'education' || a.names.length < 2) continue;
    const d = a.names.findIndex(n => BARE.test(n.text)), s = a.names.findIndex((n, k) => k !== d && !SCHOOL.test(n.text) && !/\d/.test(n.text) && !placeSure(n.text) && !DEGREE.test(n.text));
    if (d >= 0 && s >= 0 && (a.names.length > 2 || a.names.some(n => SCHOOL.test(n.text)))) { a.names[d] = { ...a.names[d], text: `${a.names[d].text}${/\s(?:in|of|of science in)$/i.test(a.names[d].text) ? '' : ','} ${a.names[s].text}` }; a.names.splice(s, 1); }
  }
  for (const a of list) {
    // Everything in one piece: "Engineer at Acme", "Engineer, Acme, Berlin"
    if (a.names.length !== 1 || a.group) continue;
    const s = a.names[0].text, at = wide && s.match(AT);
    if (at && (type === 'experience')) a.names = [{ text: at[1] }, { text: at[2] }];
    else {
      const parts = s.split(/,\s+(?=[\p{Lu}\d])/u);
      if (parts.length > 1 && (wide || type === 'certifications' || (parts.length === 2 && TITLE.test(parts[1]) && !TITLE.test(parts[0]))) && !COMPANY_TAIL.test(parts[1])) a.names = parts.map(text => ({ text }));
    }
  }
  // Does the company come first? Ask all entries together
  const order = list.filter(a => a.names.length > 1).reduce((s, a) => s + score(type, a.names[0].text) - score(type, a.names[1].text), 0);
  // A place named in other entries is a place here too
  const places = new Set(list.map(a => a.place).filter(Boolean));
  for (const a of list) { const k = a.names.findIndex((n, i) => i && places.has(n.text)); if (k > 0 && !a.place) a.place = a.names.splice(k, 1)[0].text; }
  const comma = list.filter(a => a.names.length > 1), titleAt = order < 0 ? 1 : 0;
  const citiesInTitle = type === 'experience' && comma.length > 1 && comma.every(a => /,\s*\p{Lu}/u.test(a.names[titleAt].text));
  // "Engineer, Jan 2024" among jobs with start and end: the current one
  if (type === 'experience' && list.length > 1 && list.slice(1).every(a => a.item.start) && !list[0].item.start && list[0].item.end) Object.assign(list[0].item, { start: list[0].item.end, end: t('Present') });
  let prev = null;
  return list.map(a => {
    const { item, names } = a;
    let [x, y, ...more] = names.map(n => n.text), place = a.place;
    if (a.group) { item.title = x; item.org = a.group.names[0].text; place ||= a.group.place; more = []; } else if (names.length > 1) {
      const own = score(type, x) - score(type, y), swap = (wide && (own <= -2 || (order < 0 && own < 2))) || (type !== 'education' && order < 3 && own < 0 && TITLE.test(y) && !TITLE.test(x));
      [item.title, item.org] = swap ? [y, x] : [x, y];
    } else if (x) {
      if (type === 'experience' && prev?.org && ((order < 0 && score(type, x) >= 0) || (TITLE.test(x) && a.lines[0].date !== list[0].lines[0].date && headLook(a.lines[0]) !== headLook(list[0].lines[0])))) { item.title = x; item.org = prev.org; place ||= prev.location; } else if (wide && score(type, x) < 0) item.org = x; else item.title = x;
    }
    if ('location' in item) {
      if (!place && more.length && placeLike(more[0])) { place = more.shift(); if (more.length && placeLike(more[0]) && a.names.length > 3) place += `, ${more.shift()}`; }
      const take = (key, sure) => {
        const m = item[key].match(/^(.+?),\s+(\p{Lu}[^,]*(?:,\s*\p{Lu}[^,]*)?)$/u);
        if (!place && m && !COMPANY_TAIL.test(m[2].split(/,\s*/)[0]) && (sure || placeSure(m[2])) && placeLike(m[2])) { item[key] = m[1]; place = m[2]; }
      };
      take('org', wide); if (wide) take('title', citiesInTitle);
      item.location = place;
    } else if (place) more.unshift(place);
    const extra = more.join(' · ');
    if (HAS_BULLETS.has(type)) item.bullets = [...(extra ? [extra] : []), ...paragraphs(a.rest)];
    else { const rest = [extra, ...paragraphs(a.rest)].filter(Boolean).join(' '); if (rest) item.org = [item.org, rest].filter(Boolean).join(' · '); }
    prev = item;
    return item;
  }).filter(it => it.title || it.org || it.start || it.end || it.bullets?.length);
}

// ─── Running text ─────────────────────────────────────────────────────────────

const KEEP_BEFORE = /(?<!\p{L})(?:self|non|co|re|pre|on|off|in|end|multi|cross|long|short|high|low|full|part|real|well|open|user|data|cloud|e|b2b|first|second|third|post|so|all|top|large|small|event|test|customer|client|one|two|three|\d+)-$/iu;
const KEEP_AFTER = /^(?:driven|based|native|facing|level|end|stack|time|scale|wide|specific|oriented|friendly|functional|quality|learning|term|to|ready|critical|performance|line|site|house|side|party|und|oder|et|year|month|day|week)(?!\p{L})/iu;
/** Join a line with the next one; a word divided at the end of the line becomes whole again. */
function joinText(a, b) {
  if (/\u00ad$/.test(a)) return a.slice(0, -1) + b;
  if (/\p{L}-$/u.test(a) && /^\p{Ll}/u.test(b)) return KEEP_BEFORE.test(a) || KEEP_AFTER.test(b) ? a + b : a.slice(0, -1) + b;
  return /\p{L}-$/u.test(a) && /^\p{Lu}/u.test(b) ? a + b : `${a} ${b}`;
}

/** Bullets and paragraphs of an entry. */
function paragraphs(lines) {
  const out = [];
  let prev = null;
  const listed = lines.some(l => l.bullet);
  for (const l of lines) {
    const text = l.segs.map(s => s.text).join(' ').trim();
    const goesOn = prev && !l.bullet && (l.body === 'more' || (!listed && !l.flat && !prev.flat && full(prev, l) && !(l.bold && !prev.bold) && prev.y - l.y < l.size * 1.75));
    if (goesOn) out[out.length - 1] = joinText(out[out.length - 1], text); else if (text) out.push(text);
    prev = l;
  }
  return out;
}

// ─── Skills and languages ─────────────────────────────────────────────────────

export function levelOf(v) {
  if (typeof v === 'number') return Math.max(0, Math.min(5, v));
  const s = String(v || '').toLowerCase();
  if (/^\d$/.test(s)) return Math.min(5, +s);
  if (/native|mother|fluent|expert|master|bilingual|c2|muttersprach|fließend|natif|maternelle|nativo|nativa|materna|rodil|mateř|plynn|ojczy|biegł/.test(s)) return 5;
  if (/advanced|c1|proficien|full professional|verhandlungssicher|sehr gut|courant|avanzado|pokročil|zaawansowan/.test(s)) return 4;
  if (/intermediate|b2|b1|good|gut|conversational|professional|working|intermédiaire|intermedio|středně|średnio|komunikatywn/.test(s)) return 3;
  if (/basic|a2|a1|beginner|elementary|grund|notions|débutant|básico|základ|podstaw/.test(s)) return 2;
  return 0;
}

const RATING = /\s*\|?\s*([●•■★]{0,5}[○◦□☆]{0,5})$/u;
function rating(text) {
  const m = text.match(RATING);
  return m && m[1].length === 5 ? { text: text.slice(0, m.index), level: m[1].replace(/[○◦□☆]/g, '').length } : { text, level: 0 };
}
/** Split at commas and the like, but not inside brackets. */
const pick = (text, re) => text.replace(/\([^)]*\)/g, m => m.replace(/,/g, '\u0001')).split(re).map(s => s.replace(/\u0001/g, ',').replace(/^[\s:]+|[\s.:]+$/g, '').trim()).filter(Boolean);

function parseSkills(lines) {
  const rows = [], items = [];
  let prev = null;
  for (const l of lines) {
    if (l.segs.some(s => isHeading(s.text)) && !/,/.test(l.text)) continue;
    // "Databases: SQL, Redis" or "Databases | SQL, Redis": the label only names the group
    const first = l.segs[0].runs?.[0], lead = first?.bold && l.segs.some(s => s.runs?.some(r => r.bold === false && /\p{L}/u.test(r.text))) ? first.text.trim() : '';
    let text = l.segs.map(s => s.text).join(' | ');
    const label = text.match(/^([^:,|]{2,40}):\s*\|?\s*(?=\S)/u);
    if (label) text = text.slice(label[0].length);
    else if (lead && text.startsWith(lead) && /,/.test(text.slice(lead.length))) text = text.slice(lead.length);
    else if (l.segs.length === 2 && !/,/.test(l.segs[0].text) && /,/.test(l.segs[1].text)) text = l.segs[1].text;
    const goesOn = prev && !l.bullet && !label && !lead && !l.flat && (/,$/.test(prev.text) || (/,/.test(prev.text) && full(prev, l)));
    if (goesOn) rows[rows.length - 1] = joinText(rows[rows.length - 1], text); else rows.push(text);
    prev = l;
  }
  for (const row of rows) {
    const r = rating(row);
    for (const s of pick(r.text, /\s*[,;|]\s*|\s+[·•]\s+|•/)) items.push(newItem('skills', { title: s, level: r.level }));
  }
  return items;
}

function parseLanguages(lines) {
  const items = [];
  // Names in one row, levels in the next
  lines = lines.flatMap((l, i) => {
    const grid = (a, b) => a && b && a.segs.length > 1 && a.segs.length === b.segs.length && a.segs.every(s => !levelOf(s.text)) && b.segs.every(s => levelOf(s.text));
    if (grid(l, lines[i + 1])) return l.segs.map((s, k) => ({ ...l, text: `${s.text} | ${lines[i + 1].segs[k].text}` }));
    return grid(lines[i - 1], l) ? [] : [l];
  });
  for (const l of lines) {
    const r = rating(l.text);
    for (const part of pick(r.text, /\s*[,;]\s*|\s+[·•]\s+|•/)) {
      const m = part.replace(/\(s\)(?=\s*:)/, '').match(/^([\p{L}]+(?: [\p{L}]+)?)\s*(?:[|:]\s*|[-–—(]\s*|\s)(.+?)\)?$/u);
      let name = (m ? m[1] : part).replace(/[|]/g, '').trim(), level = (m ? m[2] + (m[2].includes('(') && /\)$/.test(part) ? ')' : '') : '').replace(/^\(|\s*\|\s*/g, ' ').trim();
      const last = items[items.length - 1];
      // The level stands on the line below the language
      if (last && !last.org && levelOf(part) && (!m || levelOf(m[1]))) { last.org = part; last.level = levelOf(part); continue; }
      if (/^(?:mother tongue\b|muttersprache|langue maternelle|lengua materna|mateřský jazyk|język ojczysty)/i.test(part) && m) { level = name; name = m[2]; }
      if (name) items.push(newItem('languages', { title: name, org: level, level: r.level || levelOf(level) }));
    }
  }
  return items;
}

// ─── Name and contact ─────────────────────────────────────────────────────────

const DETAIL = /^(?:date of birth|born|nationality|citizenship|marital status|driving licen[cs]e|driver['’]s licen[cs]e|work permit|visa|geburtsdatum|geburtsort|geboren|geb\.|staatsangehörigkeit|nationalität|familienstand|führerschein|date de naissance|né(?:e)? le|nationalité|situation familiale|permis|fecha de nacimiento|nacionalidad|estado civil|permiso de conducir|carn[eé] de conducir|datum narození|národnost|státní příslušnost|rodinný stav|řidičský průkaz|data urodzenia|narodowość|obywatelstwo|stan cywilny|prawo jazdy)(?!\p{L})/iu;
const properCase = s => (isCaps(s) ? s.toLowerCase().replace(/(?<![\p{L}’'])\p{L}/gu, c => c.toUpperCase()) : s);
const CONTACT = /@|linkedin|github|xing\.|www\.|https?:|(?:\+|\(0|\b0)\d[\d ()/.-]{6,}/i;
const WEB = /(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|dev|design|de|at|ch|fr|es|cz|pl|uk|me|info|eu|app|ai|co|tech|online|page|site)\b(?:\/[\w/.~-]*)?/gi;

function readProfile(P, zone, lines) {
  const all = lines.map(l => l.text).join('\n'), near = zone.map(l => l.text).join('\n');
  const find = re => (near.match(re) || all.match(re) || [''])[0];
  P.email = find(/[\w.+-]+@[\w-]+\.[\w.-]*\w/);
  const phones = s => (s.match(/(?:\+|\(?\+?\d)[\d ()/.-]{6,}\d/g) || []).filter(x => x.replace(/\D/g, '').length >= 7 && x.replace(/\D/g, '').length < 16 && !/(?:19|20)\d{2}\s*[-–/.]\s*(?:\d{2}|(?:19|20)\d{2})\b|^\d{1,2}[./]\d{1,2}[./]\d{4}/.test(x));
  P.phone = (phones(near)[0] || phones(all).find(x => /^\+|^\(|^0|^\d{3}[-. ]\d{3}[-. ]\d{4}$/.test(x)) || '').trim();
  P.linkedin = find(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[\p{L}\d%_-]+\/?/iu).replace(/^https?:\/\/(www\.)?/, '');
  const web = s => (s.replace(/\S+@\S+/g, ' ').match(WEB) || []).find(w => !/linkedin/i.test(w));
  P.website = (web(near) || (all.match(/(?:https?:\/\/|www\.)\S+/gi) || []).find(w => !/linkedin/i.test(w)) || '').replace(/^https?:\/\//, '').replace(/[,;)]$/, '');

  // Name: the largest text near the top of page 1
  const segs = lines.filter(l => l.page === 1 && !l.type).flatMap((l, i) => l.segs.map(s => ({ ...s, l, i })));
  const top = segs.filter(s => zone.includes(s.l) && !/^(?:curriculum vitae|curriculum|lebenslauf|tabellarischer lebenslauf|résumé|resume|cv|životopis|strukturovaný životopis|życiorys|hoja de vida)$/i.test(s.text) && /\p{L}{2}/u.test(s.text) && !CONTACT.test(s.text) && s.text.length < 60);
  const own = lines.map(l => l.type ? null : l.text.match(/^(?:name|vor- und (?:nach|zu)name|nom|nom et prénom|nombre|nombre y apellidos|jméno|jméno a příjmení|imię i nazwisko)\s*[:|]+\s*(\p{Lu}[\p{L}.'’ -]{3,40})$/iu)).find(Boolean);
  const given = lines.find(l => l.name), pool = top.length ? top : segs.slice(0, 8);
  const name = given ? given.segs[0] : [...pool].sort((a, b) => b.size - a.size)[0];
  const taken = new Set();
  if (name) {
    const line = given || name.l;
    taken.add(name.text);
    let text = given ? given.segs.map(s => s.text).join(' ') : name.text;
    // First and last name on two lines or in two looks
    if (!given) for (const s of pool) if (s !== pool.find(p => p.text === name.text) && Math.abs(s.size - name.size) < 0.6 && s.size > median(lines.map(l => l.size)) + 3 && Math.abs(s.y - name.y) < name.size * 1.6 && text.split(' ').length < 4 && !TITLE.test(s.text)) { text = s.y > name.y + 1 ? `${s.text} ${text}` : `${text} ${s.text}`; taken.add(s.text); }
    const tail = text.match(/^([^,|–—]+?)\s*(?:[,|]|\s[–—-])\s*(.{4,})$/);
    if (tail && !COMPANY_TAIL.test(tail[2]) && (TITLE.test(tail[2]) || !DEGREE.test(tail[2]))) { text = tail[1]; P.title = tail[2].replace(/\s*\|\s*/g, ' '); }
    P.fullName = properCase(text.replace(/\s*\|\s*/g, ' ').replace(/^(?:curriculum vitae|lebenslauf|résumé|cv)\s*(?:of|von|de)?\s+/i, ''));
    const zoneSegs = zone.flatMap(l => l.segs.map(s => ({ text: s.text, l }))), at = zoneSegs.findIndex(s => s.l === line);
    if (!P.title) {
      const next = zoneSegs.slice(at).find(s => !taken.has(s.text));
      const fits = s => s && s.text.length < 90 && !CONTACT.test(s.text) && !placeSure(s.text) && !/\d{4}/.test(s.text);
      const hit = (fits(next) && !(placeLike(next.text) && /,/.test(next.text)) ? next : null) || zoneSegs.find(s => !taken.has(s.text) && fits(s) && s.text.length < 60 && TITLE.test(s.text));
      if (hit) { P.title = hit.text; taken.add(hit.text); }
    }
  }
  if (own) { P.fullName = properCase(own[1]); if (P.title === own[1]) P.title = ''; }
  const bits = zone.filter(l => l.text !== name?.text).flatMap(l => (DETAIL.test(l.segs[0].text) ? [] : l.segs).flatMap(s => s.text.split(/\s*[|•·]\s*|\s+[–—]\s+/))).filter(s => !DETAIL.test(s)).map(s => s.replace(/^\p{L}+:\s*/u, '').trim()).filter(s => s && !taken.has(s) && !CONTACT.test(s) && s !== P.title && !/^(?:e-?mail|phone|mobile|telefon|tel\.?|mobil|handy|téléphone|teléfono|website|web|address|adresse|anschrift|location|profiles?)$/i.test(s));
  P.location = bits.find(placeSure) || bits.find(s => /^(?:\p{Lu}[\p{L}. -]+ \d+\p{L}?,\s*)?\d{4,5}\s+\p{Lu}[\p{L} .-]+$|^\p{Lu}[\p{L}. -]+ \d+\p{L}?,\s*\d{4,5} \p{Lu}/u.test(s) && s.length < 60) || bits.find(s => s.includes(',') && placeLike(s)) || (bits.length < 8 ? bits.find(s => placeLike(s) && s.split(' ').length < 4 && !isCaps(s)) : '') || '';
  return { taken };
}

// ─── Everything together ──────────────────────────────────────────────────────

export function parseLines(raw) {
  const data = blankData('resume');
  data.sections = [];
  const { lines, bodySize } = markHeadings(prepare(raw));
  const zone = [], groups = [], contact = lines.find(l => l.type === 'contact' && !/^(?:contact|kontakt|coordonn|info|links|details|dane kont|kontaktn)/i.test(l.text))?.text || '';
  let group = null;
  for (const l of lines) {
    if ((l.column && !l.type) || l.name) group = null;
    if (l.type) { group = l.type === 'contact' ? { type: 'contact', lines: [] } : { type: l.type, title: l.text.replace(/\s*[:：]\s*$/, ''), lines: [] }; if (l.type !== 'contact') groups.push(group); continue; }
    if (!group || group.type === 'contact') zone.push(l); else group.lines.push(l);
  }
  // Jobs without a heading above them
  const jobs = zone.findIndex(l => !DETAIL.test(l.text) && headDate(l)?.range);
  if (jobs >= 0 && groups.length && !groups.some(g => g.type === 'experience')) groups.unshift({ type: 'experience', title: t('Experience'), lines: zone.splice(jobs) });
  const { taken } = readProfile(data.profile, zone, lines);

  for (const g of groups) {
    let items;
    if (g.type === 'summary') { const text = paragraphs(g.lines.filter(l => !(CONTACT.test(l.text) && l.text.length < 60)).map(l => ({ ...l, body: '' }))).join(g.lines.some(l => l.bullet) ? '\n' : ' '); items = text ? [newItem('summary', { text })] : []; } else if (g.type === 'skills') items = parseSkills(g.lines);
    else if (g.type === 'languages') items = parseLanguages(g.lines);
    else items = parseEntries(g.type, g.lines, bodySize);
    data.sections.push(newSection(g.type, { title: isCaps(unspace(g.title)) ? g.title.charAt(0) + g.title.slice(1).toLowerCase() : unspace(g.title), items }));
  }
  // An introduction without a heading
  const intro = groups.length && !groups.some(g => g.type === 'summary') ? zone.filter(l => !taken.has(l.text) && !CONTACT.test(l.text) && (l.text.length > 60 || l.introduced)) : [];
  if (intro.length) {
    const from = zone.indexOf(intro[0]), to = zone.indexOf(intro[intro.length - 1]), last = zone[to + 1], part = zone.slice(from, to + 1);
    if (last && !CONTACT.test(last.text) && full(zone[to], last)) part.push(last);
    data.sections.unshift(newSection('summary', { items: [newItem('summary', { text: part.map(l => l.text).reduce(joinText) })] }));
  }
  // Birth date, nationality, driving licence and other links have no field of their own
  const used = Object.values(data.profile).join(' ').toLowerCase(), details = zone.flatMap(l => l.segs.length === 2 && DETAIL.test(l.text) ? [l.text.replace(' | ', ': ')] : l.segs.flatMap(s => s.text.split(/\s*[|•]\s*/)))
    .filter(s => (DETAIL.test(s) && /[:\d]/.test(s)) || /^(?:https?:\/\/)?(?:www\.)?(?:github|gitlab|xing|behance|dribbble|orcid|twitter|x|instagram|researchgate|kaggle|medium|stackoverflow)\.(?:com|org|net)\/\S+$/i.test(s)).filter(s => !used.includes(s.toLowerCase().replace(/^https?:\/\/(?:www\.)?/, '')));
  if (groups.length && details.length) data.sections.push(newSection('custom', { title: contact || t('Contact'), items: details.map(title => newItem('custom', { title })) }));
  if (!groups.length) {
    // Nothing recognisable: keep all text in one section so nothing is lost
    data.sections = [newSection('custom', { title: t('Imported text'), items: [newItem('custom', { title: t('Imported text'), bullets: lines.filter(l => !taken.has(l.text)).map(l => l.text) })] })];
  }
  return normalize(data);
}

/** A heading with its letters set apart, "S K I L L S", written normally. */
function unspace(s) {
  const word = SPELLED.get(squeeze(s));
  return word && word.length < s.length && /(?:^|\s)\p{L}(?:\s|$)/u.test(s) ? word.charAt(0).toUpperCase() + word.slice(1) : s;
}
