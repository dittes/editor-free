// ats.js
// Offline checks of how well a resume works with applicant tracking systems (ATS),
// and keyword matching against a pasted job description. Pure functions.

import { template } from './templates.js';
import { docText } from './doc.js';

const WEAK = {
  en: ['responsible for', 'duties included', 'helped', 'worked on', 'assisted', 'tasked with', 'involved in', 'participated in', 'handled', 'in charge of'],
  de: ['verantwortlich für', 'zuständig für', 'mitgewirkt', 'unterstützt', 'mitgearbeitet', 'beteiligt an', 'aufgaben waren', 'tätig als'],
  fr: ['responsable de', 'chargé de', 'participé à', 'aidé', 'travaillé sur', 'assisté'],
  es: ['responsable de', 'encargado de', 'ayudé', 'participé en', 'trabajé en', 'asistí'],
  cs: ['zodpovědný za', 'odpovědný za', 'podílel', 'pomáhal', 'pracoval na', 'účastnil'],
  pl: ['odpowiedzialny za', 'odpowiedzialna za', 'pomagałem', 'pomagałam', 'uczestniczyłem', 'brałem udział', 'pracowałem nad'],
};

const STOP = new Set(`a an the and or of to in on for with by at from as is are be will you your we our us this that these those it its not but if than then so such into about over under per via can may must should would could have has had do does did more most other any all each both few some very own same just also only etc e.g ie
job role team work working position candidate company experience years year strong ability skills skill excellent good great knowledge understanding required requirements preferred plus including include includes within across using use new well looking join who what when where why how
der die das und oder ein eine einer eines einem einen zu im in auf für mit von bei als ist sind sein wird werden du sie wir uns ihr ihre unser unsere dieser diese dieses nicht aber wenn dann so auch nur sehr mehr alle jede jeder jedes kann können muss sollte über unter durch aus nach vor dich dein deine erfahrung kenntnisse jahre aufgaben profil bieten suchen wünschenswert idealerweise gute sehr gute
le la les un une des et ou de du au aux en dans sur pour avec par est sont être vous nous notre votre ce cette ces il elle ne pas mais si plus tous toutes chaque peut doit expérience compétences années poste profil
el la los las un una unos unas y o de del al en con por para es son ser usted nosotros nuestro nuestra este esta estos estas no pero si más todos cada puede debe experiencia conocimientos años puesto
a i v ve na do z ze s se je jsou být vy my náš naše tento tato toto ne ale pokud více všechny každý může musí zkušenosti znalosti let pozice
i w we na do z ze o od dla jest są być wy my nasz nasza ten ta to nie ale jeśli więcej wszystkie każdy może musi doświadczenie umiejętności lat stanowisko`.split(/\s+/));

const norm = s => s.toLowerCase().normalize('NFKC');
const tokens = s => norm(s).match(/[\p{L}\p{N}][\p{L}\p{N}+#.\-/]*[\p{L}\p{N}+#]|[\p{L}\p{N}]/gu) || [];
const stem = w => w.replace(/(ings?|ed|es|s|en|er|e)$/u, '');

/** Important terms of a job description: frequent words and two-word phrases, minus filler words. */
export function keywords(jd, max = 30) {
  const toks = tokens(jd).map(w => w.replace(/[.\-/]+$/, ''));
  const counts = new Map();
  const bump = (k, v = 1) => counts.set(k, (counts.get(k) || 0) + v);
  const original = new Map();
  const rawWords = jd.match(/[\p{L}\p{N}][\p{L}\p{N}+#.\-/]*[\p{L}\p{N}+#]/gu) || [];
  for (const w of rawWords) { const k = norm(w); if (!original.has(k)) original.set(k, w); }
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i];
    if (w.length < 2 || STOP.has(w) || /^\d+$/.test(w)) continue;
    const techy = /[+#.]|\d/.test(w) || (original.get(w) || '').match(/^[A-Z]{2,}/);
    bump(w, techy ? 2 : 1);
    const n = toks[i + 1];
    if (n && !STOP.has(n) && n.length > 2 && !/^\d+$/.test(n)) bump(`${w} ${n}`, 0.8);
  }
  const list = [...counts.entries()]
    .filter(([k, v]) => (k.includes(' ') ? v >= 1.6 : v >= 1 && k.length > 2) && !STOP.has(k))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const out = [];
  for (const [k] of list) {
    if (out.some(o => o.includes(k) || (k.includes(' ') && k.split(' ').every(p => out.includes(p))))) continue;
    out.push(k);
    if (out.length >= max) break;
  }
  return out.map(k => k.split(' ').map(p => original.get(p) || p).join(' '));
}

/** Which of the keywords appear in the resume (loosely: ignoring case and simple endings). */
export function matchKeywords(data, list) {
  const text = norm(docText(data));
  const words = new Set(tokens(text).map(stem));
  return list.map(k => {
    const kk = norm(k);
    const found = text.includes(kk) || kk.split(' ').every(p => words.has(stem(p)));
    return { keyword: k, found };
  });
}

/**
 * Run the ATS audit. Returns { score, checks: [{id, status: 'pass'|'warn'|'fail', title, detail, params}] }.
 * Titles are English keys for t().
 */
export function audit(data, { pages = 1, lang = 'en' } = {}) {
  const checks = [];
  const add = (id, status, title, detail, params) => checks.push({ id, status, title, detail, params });
  const p = data.profile;
  const tpl = template(data.style.templateId);
  const secs = data.sections.filter(s => s.visible);
  const byType = type => secs.filter(s => s.type === type && s.items.length);

  // Contact
  const missing = [['fullName', 'name'], ['email', 'email'], ['phone', 'phone']].filter(([k]) => !p[k]?.trim()).map(x => x[1]);
  if (missing.length) add('contact', 'fail', 'Contact details', 'Add your {fields} so recruiters can reach you.', { fields: missing.join(', ') });
  else if (!p.location?.trim()) add('contact', 'warn', 'Contact details', 'Add your city. Many ATS filter candidates by location.');
  else add('contact', 'pass', 'Contact details', 'Name, email, phone and location are present.');
  if (p.email && !/^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(p.email.trim())) add('email', 'fail', 'Email address', 'The email address does not look valid.');
  if (!p.linkedin?.trim()) add('linkedin', 'warn', 'LinkedIn profile', 'Recruiters often look for a LinkedIn link.');

  // Layout and reading order
  if (tpl.layout === 'single') add('layout', 'pass', 'Reading order', 'Single-column layout: every ATS reads it top to bottom.');
  else add('layout', 'warn', 'Reading order', 'Two-column layout. The PDF keeps a logical order (header, sidebar, main), but a single-column template is the safest choice for strict ATS.');
  add('text', 'pass', 'Real text', 'All text is saved as selectable text with embedded fonts, never as an image.');
  if (data.style.showPhoto && p.photoDataUrl) add('photo', 'warn', 'Photo', 'Leave out the photo when applying in the US, UK or Canada; ATS ignore it and some employers reject photos.');

  // Sections
  const essential = [['experience', 'Experience'], ['education', 'Education'], ['skills', 'Skills']].filter(([type]) => !byType(type).length);
  if (essential.length) add('sections', 'fail', 'Standard sections', 'Add these sections: {list}.', { list: essential.map(x => x[1]) });
  else add('sections', 'pass', 'Standard sections', 'Experience, education and skills are present.');
  if (!byType('summary').length || !byType('summary')[0].items[0]?.text?.trim()) add('summary', 'warn', 'Summary', 'A 2–3 sentence summary helps recruiters and ATS match you quickly.');

  // Length
  const words = (docText(data).match(/[\p{L}\p{N}]+/gu) || []).length;
  if (pages > 2) add('length', 'warn', 'Length', '{pages} pages. Two pages is the usual maximum.', { pages });
  else if (words < 150) add('length', 'warn', 'Length', 'Only {words} words. Describe your experience in more detail.', { words });
  else add('length', 'pass', 'Length', '{pages} page(s), {words} words.', { pages, words });

  // Experience entries
  const jobs = byType('experience').flatMap(s => s.items);
  const noDates = jobs.filter(j => !j.start?.trim() && !j.end?.trim());
  if (jobs.length && noDates.length) add('dates', 'fail', 'Dates', '{n} job(s) have no dates. ATS calculate your experience from them.', { n: noDates.length });
  else if (jobs.length) add('dates', 'pass', 'Dates', 'Every job has dates.');
  const fewBullets = jobs.filter(j => (j.bullets || []).filter(b => b.trim()).length < 2);
  if (jobs.length && fewBullets.length) add('bullets', 'warn', 'Achievements', '{n} job(s) have fewer than 2 bullet points.', { n: fewBullets.length });
  const bullets = secs.flatMap(s => s.items.flatMap(i => i.bullets || [])).filter(b => b.trim());
  if (bullets.length) {
    const withNum = bullets.filter(b => /\d/.test(b)).length;
    const share = Math.round((withNum / bullets.length) * 100);
    add('numbers', share >= 30 ? 'pass' : 'warn', 'Measurable results', '{share} % of your bullet points contain numbers. Aim for at least a third.', { share });
    const weakList = [...new Set([...(WEAK[lang] || []), ...WEAK.en])];
    const weak = bullets.filter(b => weakList.some(w => norm(b).includes(w)));
    if (weak.length) add('verbs', 'warn', 'Weak verbs', '{n} bullet point(s) start with phrases like "responsible for". Use strong action verbs such as led, built, reduced.', { n: weak.length, examples: weak.slice(0, 3) });
    else add('verbs', 'pass', 'Action verbs', 'No weak phrases like "responsible for" found.');
    const long = bullets.filter(b => b.length > 260).length;
    if (long) add('longBullets', 'warn', 'Bullet length', '{n} bullet point(s) are very long. Keep each to one or two lines.', { n: long });
  }

  // Headings
  const nonStandard = secs.filter(s => s.type === 'custom').map(s => s.title).filter(Boolean);
  if (nonStandard.length) add('headings', 'warn', 'Section headings', 'Custom headings ({list}) may not be recognised. Prefer standard names where possible.', { list: nonStandard.join(', ') });

  const weight = { pass: 1, warn: 0.5, fail: 0 };
  const score = Math.round((checks.reduce((a, c) => a + weight[c.status], 0) / Math.max(1, checks.length)) * 100);
  return { score, checks };
}
