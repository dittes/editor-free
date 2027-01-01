// importers.js
// Turn files into resume data: Resume Studio PDFs and JSON (exact), JSON Resume
// files (jsonresume.org), and any other PDF or Word resume: pdftext.js and docx.js read
// its lines, parse.js sorts them into sections and entries.

import { openPdfjs } from './lib.js';
import { normalize, newSection, newItem, blankData } from './doc.js';
import { parseLines, levelOf } from './parse.js';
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

/** Parse a JSON file of either format. */
export function fromJsonText(text) {
  const obj = JSON.parse(text);
  if (isStudioData(obj)) return normalize(obj);
  if (isJsonResume(obj)) return fromJsonResume(obj);
  throw new Error(t('This JSON file is not a resume.'));
}

// ─── PDF and Word ─────────────────────────────────────────────────────────────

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
    const { readLines } = await import('./pdftext.js');
    const lines = await readLines(pdf, onProgress);
    if (!lines.length) throw new Error(t('This PDF has no text, it is probably a scan. Open it in PDF Studio first and recognise the text there.'));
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
