// doc.js
// The document model. A ResumeDoc holds one resume or cover letter as plain JSON
// data. Every edit goes through doc.change(label, fn), which keeps a snapshot for
// undo/redo; the label is shown in Edit → Undo.

import { t, LANG } from './i18n.js';
import { template } from './templates.js';

export const uid = () => Math.random().toString(36).slice(2, 10);

/** Section types: icon, default title, item fields and default column in two-column templates. */
export const SECTION_TYPES = {
  summary: { icon: 'user', title: 'Summary', column: 'main', single: true },
  experience: { icon: 'briefcase', title: 'Experience', column: 'main' },
  education: { icon: 'graduation', title: 'Education', column: 'main' },
  skills: { icon: 'star', title: 'Skills', column: 'side' },
  projects: { icon: 'folder', title: 'Projects', column: 'main' },
  certifications: { icon: 'award', title: 'Certifications', column: 'side' },
  languages: { icon: 'globe', title: 'Languages', column: 'side' },
  custom: { icon: 'list', title: 'Custom section', column: 'main' },
};

/** Labels and placeholders of the item fields per section type. */
export const FIELDS = {
  summary: [['text', 'Summary', 'A short introduction: who you are, what you are best at and what you are looking for.', 'multi']],
  experience: [['title', 'Job title'], ['org', 'Company'], ['location', 'Location'], ['start', 'Start'], ['end', 'End']],
  education: [['title', 'Degree'], ['org', 'School or university'], ['location', 'Location'], ['start', 'Start'], ['end', 'End']],
  projects: [['title', 'Project name'], ['org', 'Role or technologies'], ['url', 'Link'], ['start', 'Start'], ['end', 'End']],
  certifications: [['title', 'Certificate'], ['org', 'Issuer'], ['end', 'Date'], ['url', 'Link']],
  skills: [['title', 'Skill'], ['level', 'Level', '', 'level']],
  languages: [['title', 'Language'], ['org', 'Proficiency'], ['level', 'Level', '', 'level']],
  custom: [['title', 'Title'], ['org', 'Subtitle'], ['location', 'Location'], ['start', 'Start'], ['end', 'End']],
};
export const HAS_BULLETS = new Set(['experience', 'education', 'projects', 'custom']);

export const PROFILE_FIELDS = [
  ['fullName', 'Full name'], ['title', 'Professional title'], ['email', 'Email'], ['phone', 'Phone'],
  ['location', 'City, Country'], ['website', 'Website'], ['linkedin', 'LinkedIn'],
];

export const LETTER_FIELDS = [
  ['date', 'Date'], ['recipient', 'Recipient', 'multi'], ['subject', 'Subject'], ['greeting', 'Greeting'],
  ['body', 'Letter text', 'multi'], ['closing', 'Closing'],
];

export function newItem(type, init = {}) {
  const base = { id: uid() };
  for (const [k, , , kind] of FIELDS[type] || FIELDS.custom) base[k] = kind === 'level' ? 0 : '';
  if (HAS_BULLETS.has(type)) base.bullets = [];
  return Object.assign(base, init);
}

export function newSection(type, init = {}) {
  const def = SECTION_TYPES[type] || SECTION_TYPES.custom;
  return { id: uid(), type, title: t(def.title), visible: true, column: def.column, display: 'auto', items: [], ...init };
}

export function defaultStyle(templateId = 'modern') {
  const tp = template(templateId);
  return {
    templateId: tp.id, pageSize: /US|CA/.test(navigator.language || '') ? 'Letter' : 'A4',
    fontFamily: tp.font, fontSize: tp.fontSize || 10, lineHeight: 1.35, accentColor: tp.accent,
    margins: 16, spacing: 1, showPhoto: false,
    photo: { radius: 50, zoom: 1, x: 0, y: 0 },
  };
}

export function blankData(kind = 'resume', templateId) {
  const data = {
    version: 1, kind,
    profile: { fullName: '', title: '', email: '', phone: '', location: '', website: '', linkedin: '', photoDataUrl: '' },
    sections: [],
    style: defaultStyle(templateId),
    meta: { lang: LANG, present: t('Present'), contact: t('Contact') },
  };
  if (kind === 'resume') {
    data.sections = [
      newSection('summary', { items: [newItem('summary')] }),
      newSection('experience', { items: [newItem('experience', { bullets: [''] })] }),
      newSection('education', { items: [newItem('education')] }),
      newSection('skills', { items: [newItem('skills'), newItem('skills'), newItem('skills')] }),
      newSection('languages', { items: [newItem('languages')] }),
    ];
  } else {
    data.letter = blankLetter();
  }
  return data;
}

export function blankLetter() {
  return {
    date: new Date().toLocaleDateString(LANG, { day: 'numeric', month: 'long', year: 'numeric' }),
    recipient: '', subject: '', greeting: t('Dear Hiring Manager,'), body: '', closing: t('Kind regards,'),
  };
}

/** Bring older or imported data up to the current shape. */
export function normalize(data) {
  const d = data && typeof data === 'object' ? data : {};
  d.version = 1;
  d.kind = d.kind === 'coverLetter' ? 'coverLetter' : 'resume';
  d.profile = { fullName: '', title: '', email: '', phone: '', location: '', website: '', linkedin: '', photoDataUrl: '', ...(d.profile || {}) };
  for (const k of Object.keys(d.profile)) if (typeof d.profile[k] !== 'string') d.profile[k] = String(d.profile[k] ?? '');
  d.style = { ...defaultStyle(d.style?.templateId), ...(d.style || {}) };
  d.style.photo = { radius: 50, zoom: 1, x: 0, y: 0, ...(d.style.photo || {}) };
  d.meta = { lang: LANG, present: t('Present'), contact: t('Contact'), ...(d.meta || {}) };
  d.sections = (Array.isArray(d.sections) ? d.sections : []).map(s => {
    const type = SECTION_TYPES[s.type] ? s.type : 'custom';
    const sec = { ...newSection(type), ...s, type };
    sec.items = (Array.isArray(s.items) ? s.items : []).map(it => {
      const item = { ...newItem(type), ...it };
      for (const [k, , , kind] of FIELDS[type]) {
        if (kind === 'level') item[k] = Math.max(0, Math.min(5, Math.round(+item[k] || 0)));
        else if (typeof item[k] !== 'string') item[k] = String(item[k] ?? '');
      }
      if (HAS_BULLETS.has(type)) item.bullets = (Array.isArray(item.bullets) ? item.bullets : []).map(b => String(b ?? ''));
      return item;
    });
    return sec;
  });
  if (d.kind === 'coverLetter') d.letter = { ...blankLetter(), ...(d.letter || {}) };
  return d;
}

// ─── Field addresses ("binds") ─────────────────────────────────────────────────
// p:<field>                    profile field
// s:<sec>                      section title
// i:<sec>:<item>:<field>       item field
// b:<sec>:<item>:<n>           bullet n of an item
// l:<field>                    cover letter field

export function parseBind(bind) {
  const [k, a, b, c] = bind.split(':');
  if (k === 'p') return { kind: 'profile', field: a };
  if (k === 's') return { kind: 'sectionTitle', sec: a };
  if (k === 'i') return { kind: 'item', sec: a, item: b, field: c };
  if (k === 'b') return { kind: 'bullet', sec: a, item: b, n: +c };
  if (k === 'l') return { kind: 'letter', field: a };
  return null;
}

// ─── Document ──────────────────────────────────────────────────────────────────

const MAX_UNDO = 200;

export class ResumeDoc extends EventTarget {
  constructor(data, { name, handle = null } = {}) {
    super();
    this.id = uid();
    this.data = normalize(structuredClone(data));
    this.name = name || defaultName(this.data);
    this.fileHandle = handle;
    this.undoStack = [];
    this.redoStack = [];
    this.savedSnap = this.snapshot();
    this.dirty = false;
    this.recentId = null;
  }

  get kind() { return this.data.kind; }
  get profile() { return this.data.profile; }
  get sections() { return this.data.sections; }
  get style() { return this.data.style; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  snapshot() { return JSON.stringify(this.data); }

  restore(snap) { this.data = JSON.parse(snap); }

  /** Apply fn as one undoable step. */
  change(label, fn, detail = {}) {
    const before = this.snapshot();
    const res = fn(this.data);
    this.commitFrom(label, before, detail);
    return res;
  }

  /** Record a step whose changes were already made live (typing, dragging). */
  commitFrom(label, before, detail = {}) {
    const after = this.snapshot();
    if (after === before) { this.emitChange(detail); return; }
    this.undoStack.push({ label, snap: before });
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
    this.emitChange({ label, ...detail });
  }

  /** Change without an undo step (live preview while typing). */
  live(fn) {
    fn(this.data);
    this.emitChange({ live: true });
  }

  undo() {
    const step = this.undoStack.pop();
    if (!step) return null;
    this.redoStack.push({ label: step.label, snap: this.snapshot() });
    this.restore(step.snap);
    this.emitChange({ undo: true });
    return step.label;
  }

  redo() {
    const step = this.redoStack.pop();
    if (!step) return null;
    this.undoStack.push({ label: step.label, snap: this.snapshot() });
    this.restore(step.snap);
    this.emitChange({ redo: true });
    return step.label;
  }

  emitChange(detail) {
    this.dirty = this.snapshot() !== this.savedSnap;
    this.dispatchEvent(new CustomEvent('change', { detail }));
  }

  markSaved() {
    this.savedSnap = this.snapshot();
    this.dirty = false;
    this.dispatchEvent(new CustomEvent('saved'));
  }

  // ─── Lookups ───────────────────────────────────────────────────────────

  section(id) { return this.data.sections.find(s => s.id === id) || null; }
  item(secId, itemId) { return this.section(secId)?.items.find(i => i.id === itemId) || null; }

  get(bind) {
    const b = parseBind(bind);
    if (!b) return '';
    const d = this.data;
    if (b.kind === 'profile') return d.profile[b.field] ?? '';
    if (b.kind === 'sectionTitle') return this.section(b.sec)?.title ?? '';
    if (b.kind === 'item') return String(this.item(b.sec, b.item)?.[b.field] ?? '');
    if (b.kind === 'bullet') return this.item(b.sec, b.item)?.bullets?.[b.n] ?? '';
    if (b.kind === 'letter') return d.letter?.[b.field] ?? '';
    return '';
  }

  /** Set a field directly (callers wrap it in change() or live()). */
  set(bind, value, data = this.data) {
    const b = parseBind(bind);
    if (!b) return;
    if (b.kind === 'profile') data.profile[b.field] = value;
    else if (b.kind === 'sectionTitle') { const s = data.sections.find(x => x.id === b.sec); if (s) s.title = value; }
    else if (b.kind === 'item') { const it = data.sections.find(x => x.id === b.sec)?.items.find(x => x.id === b.item); if (it) it[b.field] = value; }
    else if (b.kind === 'bullet') { const it = data.sections.find(x => x.id === b.sec)?.items.find(x => x.id === b.item); if (it && it.bullets) it.bullets[b.n] = value; }
    else if (b.kind === 'letter') { data.letter ||= blankLetter(); data.letter[b.field] = value; }
  }

  /** All words in the document, for statistics and the ATS check. */
  plainText() {
    return docText(this.data);
  }

  toJSON() { return structuredClone(this.data); }
}

export function defaultName(data) {
  const who = (data.profile?.fullName || '').trim();
  const base = data.kind === 'coverLetter' ? t('Cover letter') : t('Resume');
  return `${who ? `${who} – ` : ''}${base}`.replace(/[\\/:*?"<>|]/g, '');
}

/** Visible text of a document in reading order (headers, sections, items). */
export function docText(data) {
  const out = [];
  const p = data.profile;
  out.push(p.fullName, p.title, p.email, p.phone, p.location, p.website, p.linkedin);
  if (data.kind === 'coverLetter') {
    const l = data.letter || {};
    out.push(l.date, l.recipient, l.subject, l.greeting, l.body, l.closing, p.fullName);
  } else {
    for (const s of data.sections) {
      if (!s.visible) continue;
      out.push(s.title);
      for (const it of s.items) {
        for (const [k, , , kind] of FIELDS[s.type] || []) if (kind !== 'level') out.push(it[k]);
        if (it.bullets) out.push(...it.bullets);
      }
    }
  }
  return out.filter(Boolean).join('\n').replace(/\*\*/g, '');
}
