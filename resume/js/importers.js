// importers.js
// Turn files into resume data: Resume Studio PDFs and JSON (exact), JSON Resume
// files (jsonresume.org) and any other PDF resume (text is read with pdf.js and
// sorted into sections by recognising headings, dates and bullets).

import { openPdfjs } from './lib.js';
import { normalize, newSection, newItem, blankData, uid } from './doc.js';
import { ATTACHMENT } from './ops.js';
import { t } from './i18n.js';

// ─── JSON ─────────────────────────────────────────────────────────────────────

export function isJsonResume(obj) { return obj && typeof obj === 'object' && (obj.basics || obj.work || obj.education) && !obj.sections; }
export function isStudioData(obj) { return obj && typeof obj === 'object' && Array.isArray(obj.sections) && obj.profile && obj.style; }

export function fromJsonResume(j) {
  const b = j.basics || {};
  const loc = b.location || {};
  const data = blankData('resume');
  data.sections = [];
  const li = (b.profiles || []).find(p => /linkedin/i.test(p.network || p.url || ''));
  data.profile = {
    fullName: b.name || '', title: b.label || '', email: b.email || '', phone: b.phone || '',
    location: loc.address && !loc.city ? loc.address : [loc.city, loc.region, loc.countryCode].filter(Boolean).join(', '),
    website: (b.url || b.website || '').replace(/^https?:\/\//, ''), linkedin: li ? (li.url || li.username || '').replace(/^https?:\/\/(www\.)?/, '') : '',
    photoDataUrl: /^data:image\//.test(b.image || '') ? b.image : '',
  };
  const rs = j.meta?.resumeStudio;
  const dates = x => ({ start: x.startDate || '', end: x.endDate || '' });
  const add = (type, items, extra = {}) => { if (items.length) data.sections.push(newSection(type, { items, ...extra })); };
  if (b.summary) add('summary', [newItem('summary', { text: b.summary })]);
  add('experience', [...(j.work || []), ...(j.volunteer || []).map(v => ({ ...v, name: v.organization }))].map(w => newItem('experience', {
    title: w.position || '', org: w.name || w.company || '', location: w.location || '', ...dates(w),
    bullets: [...(w.summary ? [w.summary] : []), ...(w.highlights || [])],
  })));
  add('education', (j.education || []).map(e => newItem('education', {
    title: [e.studyType, e.area].filter(Boolean).join(' ') || '', org: e.institution || '', location: e.location || '', ...dates(e),
    bullets: [...(e.score ? [`${t('Grade')}: ${e.score}`] : []), ...(e.courses || [])],
  })));
  add('projects', (j.projects || []).map(p => newItem('projects', { title: p.name || '', org: p.description || (p.roles || []).join(', '), url: p.url || '', ...dates(p), bullets: p.highlights || [] })));
  const skills = [];
  for (const s of j.skills || []) {
    if (s.keywords?.length && !s.level) skills.push(...s.keywords.map(k => newItem('skills', { title: k })));
    else skills.push(newItem('skills', { title: s.name || '', level: levelOf(s.level) }));
  }
  add('skills', skills);
  add('languages', (j.languages || []).map(l => newItem('languages', { title: l.language || '', org: l.fluency || '', level: levelOf(l.fluency) })));
  add('certifications', (j.certificates || []).map(c => newItem('certifications', { title: c.name || '', org: c.issuer || '', end: c.date || '', url: c.url || '' })));
  if ((j.awards || []).length) add('custom', j.awards.map(a => newItem('custom', { title: a.title || '', org: a.awarder || '', end: a.date || '', bullets: a.summary ? [a.summary] : [] })), { title: t('Awards') });
  if ((j.publications || []).length) add('custom', j.publications.map(a => newItem('custom', { title: a.name || '', org: a.publisher || '', end: a.releaseDate || '', bullets: a.summary ? [a.summary] : [] })), { title: t('Publications') });
  if ((j.interests || []).length) add('skills', j.interests.map(i => newItem('skills', { title: i.name || '' })), { title: t('Interests') });
  for (const c of rs?.custom || []) {
    let sec = data.sections.find(s => s.type === 'custom' && s.title === c.section);
    if (!sec) { sec = newSection('custom', { title: c.section || t('Custom section') }); data.sections.push(sec); }
    sec.items.push(newItem('custom', { title: c.title || '', org: c.subtitle || '', location: c.location || '', start: c.startDate || '', end: c.endDate || '', bullets: c.highlights || [] }));
  }
  if (rs?.style) data.style = { ...data.style, ...rs.style };
  if (rs?.sections) {
    // Restore titles, order and visibility saved by Resume Studio
    const order = [];
    for (const meta of rs.sections) {
      const s = data.sections.find(x => x.type === meta.type && !order.includes(x));
      if (s) { Object.assign(s, { title: meta.title, visible: meta.visible, column: meta.column, display: meta.display || 'auto' }); order.push(s); }
    }
    data.sections = [...order, ...data.sections.filter(s => !order.includes(s))];
  }
  return normalize(data);
}

function levelOf(v) {
  if (typeof v === 'number') return Math.max(0, Math.min(5, v));
  const s = String(v || '').toLowerCase();
  if (/^\d$/.test(s)) return Math.min(5, +s);
  if (/native|mother|fluent|expert|master|c2|muttersprach|natif|nativo|rodil|ojczy/.test(s)) return 5;
  if (/advanced|c1|proficien|verhandlungssicher|courant/.test(s)) return 4;
  if (/intermediate|b2|b1|good|gut|conversational/.test(s)) return 3;
  if (/basic|a2|a1|beginner|grund/.test(s)) return 2;
  return 0;
}

/** Parse a JSON file of either format. */
export function fromJsonText(text) {
  const obj = JSON.parse(text);
  if (isStudioData(obj)) return normalize(obj);
  if (isJsonResume(obj)) return fromJsonResume(obj);
  throw new Error(t('This JSON file is not a resume.'));
}

// ─── PDF ──────────────────────────────────────────────────────────────────────

const HEADINGS = {
  summary: /^(summary|profile|professional summary|about( me)?|objective|kurzprofil|profil|zusammenfassung|über mich|résumé|à propos|perfil|resumen|sobre mí|o mně|shrnutí|profil zawodowy|podsumowanie|o mnie)$/,
  experience: /^(experience|work experience|professional experience|employment( history)?|work history|career|berufserfahrung|berufliche erfahrung|erfahrung|werdegang|expérience( professionnelle)?|expériences|experiencia( laboral| profesional)?|pracovní zkušenosti|zkušenosti|praxe|doświadczenie( zawodowe)?)$/,
  education: /^(education|academic background|qualifications|ausbildung|bildung|studium|bildungsweg|formation|études|educación|formación|estudios|vzdělání|wykształcenie|edukacja)$/,
  skills: /^(skills|technical skills|core skills|key skills|competencies|kenntnisse|fähigkeiten|kompetenzen|compétences|habilidades|aptitudes|competencias|dovednosti|schopnosti|umiejętności|kompetencje)$/,
  languages: /^(languages|sprachen|sprachkenntnisse|langues|idiomas|lenguas|jazyky|jazykové znalosti|języki|znajomość języków)$/,
  projects: /^(projects|projekte|projets|proyectos|projekty)$/,
  certifications: /^(certifications|certificates|licenses|zertifikate|zertifizierungen|certifications et licences|certificaciones|certificados|certifikáty|certyfikaty)$/,
  custom: /^(awards|honors|publications|volunteer(ing)?|interests|hobbies|references|auszeichnungen|ehrenamt|interessen|hobbys|referenzen|prix|bénévolat|centres d'intérêt|premios|voluntariado|intereses|ocenění|zájmy|nagrody|wolontariat|zainteresowania)$/,
};
const DATE_RE = /((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mär|mai|okt|dez|janv|févr|avr|juil|sept|déc|ene|abr|ago|dic|led|úno|bře|dub|kvě|čer|srp|zář|říj|lis|pro|sty|lut|kwi|maj|cze|lip|wrz|paź|gru)[a-zéèûúíáěščřžýů.]*\s+)?(?:\d{1,2}[./]\s?)?(19|20)\d{2}\s*(?:[-–—]|to|bis|à|a|až|do)\s*(?:(?:[a-zéèûúíáěščřžýů.]+\s+)?(?:\d{1,2}[./]\s?)?(19|20)\d{2}|present|current|now|today|heute|aktuell|bis heute|présent|aujourd'hui|actualidad|actual|presente|současnost|dosud|obecnie|teraz)/i;
const CONTACT_RE = /^(contact( details| information)?|personal details|kontakt(daten)?|persönliche daten|coordonnées|(datos de )?contacto|datos personales|kontaktní údaje|osobní údaje|dane (kontaktowe|osobowe)):?$/i;
const ONE_DATE = /^(?:[\p{L}.]{3,10}\s+|\d{1,2}[./])?(?:19|20)\d{2}$/u;
const BULLET_RE = /^[•·▪●◦‣\-–*➢►✓]\s*/;

/** Read a PDF: our own PDFs carry their data; other resumes are parsed from their text. */
export async function fromPdf(bytes, { onProgress } = {}) {
  const pdf = await openPdfjs(bytes);
  try {
    const att = await pdf.getAttachments().catch(() => null);
    const mine = att && Object.values(att).find(a => (a.filename || '').endsWith(ATTACHMENT));
    if (mine) {
      const json = JSON.parse(new TextDecoder().decode(mine.content));
      if (isStudioData(json)) return { data: normalize(json), exact: true };
    }
    const lines = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      // Two-column resumes: read each column on its own (left, then right)
      const split = columnSplit(tc.items, vp.width);
      if (split) {
        lines.push(...groupLines(tc.items.filter(it => it.transform[4] < split), vp.width, i));
        lines.push(...groupLines(tc.items.filter(it => it.transform[4] >= split), vp.width, i));
      } else lines.push(...groupLines(tc.items, vp.width, i));
      onProgress?.(i / pdf.numPages);
    }
    return { data: parseLines(lines), exact: false };
  } finally {
    pdf.destroy();
  }
}

/** Read a Word file. */
export async function fromDocx(bytes) {
  const { linesFromDocx } = await import('./docx.js');
  const lines = await linesFromDocx(bytes);
  if (!lines.length) throw new Error(t('This Word file has no text.'));
  return parseLines(lines);
}

/** An x position that no text crosses and that has plenty of text on both sides, or null. */
export function columnSplit(items, pageW) {
  const boxes = items.filter(it => it.str && it.str.trim()).map(it => [it.transform[4], it.transform[4] + (it.width || 0)]);
  if (boxes.length < 20) return null;
  let best = null;
  for (let g = pageW * 0.22; g <= pageW * 0.78; g += 1) {
    if (boxes.some(([a, b]) => a <= g && b >= g)) continue;
    const left = boxes.filter(([a]) => a < g).length, right = boxes.length - left;
    const score = Math.min(left, right);
    if (score < boxes.length * 0.15) continue;
    if (!best || score > best.score) best = { g, score, from: g, to: g };
    else if (score === best.score && g - best.to <= 1.01) { best.to = g; best.g = (best.from + best.to) / 2; }
  }
  return best ? best.g : null;
}

function groupLines(items, pageW, pageNo) {
  const rows = [];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    const x = it.transform[4], y = it.transform[5], size = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
    const bold = /bold|black|heavy|semibold/i.test(it.fontName || '');
    let row = rows.find(r => Math.abs(r.y - y) < size * 0.45);
    if (!row) { row = { y, x, size, parts: [], page: pageNo, bold }; rows.push(row); }
    row.parts.push({ x, str: it.str, w: it.width });
    row.size = Math.max(row.size, size);
    row.bold ||= bold;
    row.x = Math.min(row.x, x);
  }
  rows.sort((a, b) => b.y - a.y || a.x - b.x);
  return rows.map(r => {
    r.parts.sort((a, b) => a.x - b.x);
    let text = '';
    let end = null;
    for (const p of r.parts) {
      if (end !== null && p.x - end > r.size * 0.15 && !text.endsWith(' ')) text += p.x - end > r.size * 0.8 ? '  |  ' : ' ';
      text += p.str;
      end = p.x + (p.w || 0);
    }
    return { text: text.replace(/\s+/g, ' ').trim(), size: r.size, bold: r.bold, page: r.page, x: r.x };
  }).filter(l => l.text);
}

function headingType(text) {
  const s = text.toLowerCase().replace(/[:：]$/, '').replace(/\s+/g, ' ').trim();
  if (s.length > 40) return null;
  for (const [type, re] of Object.entries(HEADINGS)) if (re.test(s)) return type;
  return null;
}

export function parseLines(lines) {
  const data = blankData('resume');
  data.sections = [];
  const P = data.profile;
  const all = lines.map(l => l.text).join('\n');
  P.email = (all.match(/[\w.+-]+@[\w-]+\.[\w.-]+/) || [''])[0];
  P.phone = ((all.match(/(\+?\d[\d ()/.-]{7,}\d)/) || [''])[0] || '').trim();
  P.linkedin = ((all.match(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[\w%-]+\/?/i) || [''])[0] || '').replace(/^https?:\/\/(www\.)?/, '');
  const web = all.match(/(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+\.(?:com|net|org|io|dev|design|de|fr|es|cz|pl|uk|me|info|eu|app)\b(?:\/[\w/-]*)?/gi) || [];
  P.website = (web.find(w => !/linkedin|@/.test(w) && !P.email.endsWith(w)) || '').replace(/^https?:\/\//, '');

  // Name: the largest text near the top of page 1
  const first = lines.filter(l => l.page === 1).slice(0, 8);
  const nameLine = lines.find(l => l.name) || [...first].filter(l => !headingType(l.text)).sort((a, b) => b.size - a.size)[0];
  if (nameLine) P.fullName = nameLine.text.replace(/\s*\|\s*/g, ' ');
  const nameIdx = lines.indexOf(nameLine);
  const contactLike = s => s.includes('@') || /\d{4,}/.test(s.replace(/\s/g, '')) || /linkedin|www\.|https?:/i.test(s) || s.includes('|');
  const afterName = lines[nameIdx + 1];
  if (afterName && !headingType(afterName.text) && !contactLike(afterName.text) && afterName.text.length < 70) P.title = afterName.text;
  const locLine = lines.slice(0, 12).find(l => /,\s*[A-ZÄÖÜ][\w ]+$/.test(l.text) && l.text.length < 50 && !contactLike(l.text) && l !== nameLine && l !== afterName);
  if (locLine) P.location = locLine.text;
  else {
    const seg = lines.slice(0, 10).flatMap(l => l.text.split(/\s*[|•·]\s*/)).find(s => /^[A-ZÄÖÜ][\p{L} .-]+,\s*[\p{L} .-]+$/u.test(s) && s.length < 40);
    if (seg) P.location = seg;
  }

  let sec = null, item = null;
  const used = new Set([nameLine, afterName === undefined ? null : P.title ? afterName : null]);
  const bodySize = median(lines.map(l => l.size));
  for (const line of lines) {
    if (used.has(line)) continue;
    const type = headingType(line.text) || (line.heading && !DATE_RE.test(line.text) ? 'custom' : null);
    if (CONTACT_RE.test(line.text.trim())) { sec = null; continue; } // taken from the whole text above
    if (type) {
      sec = newSection(type, { title: titleCase(line.text.replace(/[:：]$/, '')) });
      data.sections.push(sec); item = null;
      continue;
    }
    if (!sec) continue; // header lines (contact details) are already taken
    const dots = line.text.match(/\s*\|?\s*([●•]{0,5}[○◦]{0,5})$/), rated = dots?.[1].length === 5;
    const text = rated ? line.text.slice(0, dots.index) : line.text;
    if (sec.type === 'summary') {
      if (!sec.items.length) sec.items.push(newItem('summary', { text }));
      else sec.items[0].text += ` ${text}`;
      continue;
    }
    if (sec.type === 'skills') {
      for (const part of text.replace(BULLET_RE, '').split(/\s*[,;|•·]\s*/)) if (part.trim() && part.length < 60) sec.items.push(newItem('skills', { title: part.trim(), level: rated ? dots[1].replace(/[○◦]/g, '').length : 0 }));
      continue;
    }
    if (sec.type === 'languages') {
      for (const part of text.replace(BULLET_RE, '').split(/\s*[,;•·]\s*/)) {
        const m = part.match(/^([\p{L}]+(?: [\p{L}]+)?)\s*(?:\|\s*|[-–:(]\s*|\s)(.+?)\)?$/u);
        const name = (m ? m[1] : part).trim(), level = (m ? m[2] + (m[2].includes('(') && /\)$/.test(part) ? ')' : '') : '').trim();
        if (name) sec.items.push(newItem('languages', { title: name, org: level, level: levelOf(level) }));
      }
      continue;
    }
    const bullet = BULLET_RE.test(text);
    const date = text.match(DATE_RE);
    const isTitle = !bullet && (date || (line.bold && line.size >= bodySize * 0.98) || (!item));
    if (isTitle && (!item || date || item.bullets?.length || (item.title && item.org))) {
      const rest = date ? text.replace(date[0], '').replace(/\s*\|\s*$|^\s*\|\s*/g, '').trim().replace(/[,|–-]\s*$/, '').trim() : text;
      if (item && !item.start && date && !item.bullets?.length && (!rest || rest.length < 3)) { setDates(item, date[0]); continue; }
      if (item && date && !line.bold && !item.start && !item.org && !item.bullets?.length) {
        // "Company · Place · dates" below the title
        const parts = rest.split(/\s*[|·•]\s*|\s+[–—]\s+/).filter(Boolean);
        item.org = parts[0]; setDates(item, date[0]);
        if ('location' in item) item.location = parts.slice(1).join(', '); else if (parts.length > 1) item.org = parts.join(' · ');
        continue;
      }
      item = newItem(sec.type === 'certifications' ? 'certifications' : sec.type, {});
      const parts = rest.split(/\s*\|\s*|\s+[–—]\s+|,\s+(?=[A-ZÄÖÜ])/).filter(Boolean);
      // "Certificate | 2020": a single date
      const single = date ? -1 : parts.findIndex((x, i) => i > 0 && ONE_DATE.test(x.trim()));
      if (single > 0) item.end = parts.splice(single, 1)[0].trim();
      item.title = parts[0] || '';
      if (parts[1]) item.org = parts[1];
      if (parts[2] && 'location' in item) item.location = parts.slice(2).join(', ');
      if (date) setDates(item, date[0]);
      sec.items.push(item);
      continue;
    }
    if (!item) { item = newItem(sec.type, {}); sec.items.push(item); }
    if (bullet || (item.bullets && item.title && item.org)) {
      if (!item.bullets) { item.org = item.org ? `${item.org} ${text}` : text; continue; }
      if (bullet || !item.bullets.length) item.bullets.push(text.replace(BULLET_RE, ''));
      else item.bullets[item.bullets.length - 1] += ` ${text}`;
      continue;
    }
    if (!item.org) {
      const parts = text.split(/\s*[|·•]\s*|\s+[–—]\s+/);
      const when = parts.findIndex((x, i) => i > 0 && ONE_DATE.test(x.trim()));
      if (when > 0 && !item.end) item.end = parts.splice(when, 1)[0].trim();
      item.org = 'location' in item ? parts[0] : parts.join(' · ');
      if (parts[1] && 'location' in item && !item.location) item.location = parts.slice(1).join(', ');
    } else if ('location' in item && !item.location && text.length < 40) item.location = text;
    else if (item.bullets) item.bullets.push(text);
    else item.org += ` ${text}`;
  }
  if (!data.sections.length) {
    // Nothing recognisable: keep all text in one section so nothing is lost
    const s = newSection('custom', { title: t('Imported text') });
    s.items.push(newItem('custom', { title: t('Imported text'), bullets: lines.filter(l => !used.has(l)).map(l => l.text) }));
    data.sections.push(s);
  }
  return normalize(data);
}

function setDates(item, str) {
  const [a, b] = str.split(/\s*[-–—]\s*|\s+(?:to|bis|à|a|až|do)\s+/i);
  item.start = (a || '').trim(); item.end = (b || '').trim();
}

function median(v) { const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] || 10; }
function titleCase(s) { return s === s.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase() : s; }

void uid;
