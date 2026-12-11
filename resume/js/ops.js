// ops.js
// Pure operations: laid-out pages in, files out. The PDF is drawn with pdf-lib
// from exactly the elements the editor shows, as real text with embedded fonts,
// in reading order (header, sidebar, main column), with clickable links. A copy
// of the editable data is attached so Resume Studio can open the PDF again.

import { pdfLib, fontkit, fontFile } from './lib.js';
import { fileName, FEATURES } from './fonts.js';
import { FIELDS, HAS_BULLETS, docText } from './doc.js';

export const ATTACHMENT = 'resume-studio.json';

function rgbOf(lib, c) {
  const m = /^#?([0-9a-f]{6})$/i.exec(c || '#000000');
  const n = parseInt(m ? m[1] : '000000', 16);
  return lib.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function dataUrlBytes(url) {
  const b64 = url.split(',')[1] || '';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const roundRectPath = (w, h, r) => {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  const k = r * 0.5523;
  return `M ${r} 0 L ${w - r} 0 C ${w - r + k} 0 ${w} ${r - k} ${w} ${r} L ${w} ${h - r} C ${w} ${h - r + k} ${w - r + k} ${h} ${w - r} ${h} L ${r} ${h} C ${r - k} ${h} 0 ${h - r + k} 0 ${h - r} L 0 ${r} C 0 ${r - k} ${r - k} 0 ${r} 0 Z`;
};

/**
 * Build the PDF.
 * @param data     document data (for metadata and the attached source)
 * @param result   layout result in print mode
 * @param opts     { attach: true }
 */
export async function buildPdf(data, result, { attach = true, onProgress } = {}) {
  const lib = await pdfLib();
  const { PDFDocument, PDFName, PDFString, pushGraphicsState, popGraphicsState, setCharacterSpacing, beginText, endText, setFontAndSize, setFillingRgbColor, moveText, showText } = lib;
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(await fontkit());

  const fonts = new Map();
  const fontFor = async e => {
    const key = fileName(e.fam, e.b, e.i);
    if (!fonts.has(key)) fonts.set(key, pdf.embedFont(await fontFile(key), { subset: true, features: FEATURES }));
    return fonts.get(key);
  };
  const images = new Map();

  let n = 0;
  for (const pg of result.pages) {
    const page = pdf.addPage([pg.w, pg.h]);
    const H = pg.h;
    const annots = [];
    const all = [...pg.bg, ...pg.els];
    for (let k = 0; k < all.length; k++) {
      const e = all[k];
      if (e.t === 'rect') {
        if (e.r) page.drawSvgPath(roundRectPath(e.w, e.h, e.r), { x: e.x, y: H - e.y, color: rgbOf(lib, e.fill), borderWidth: 0 });
        else page.drawRectangle({ x: e.x, y: H - e.y - e.h, width: e.w, height: e.h, color: rgbOf(lib, e.fill), borderWidth: 0 });
      } else if (e.t === 'line') {
        page.drawLine({ start: { x: e.x1, y: H - e.y1 }, end: { x: e.x2, y: H - e.y2 }, thickness: e.width, color: rgbOf(lib, e.color) });
      } else if (e.t === 'image' && e.src) {
        let img = images.get(e.src);
        if (!img) {
          const bytes = dataUrlBytes(e.src);
          img = /^data:image\/png/.test(e.src) ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
          images.set(e.src, img);
        }
        page.drawImage(img, { x: e.x, y: H - e.y - e.h, width: e.w, height: e.h });
      } else if (e.t === 'text') {
        // All runs on one line go into one text object, so text extractors and
        // applicant tracking systems read the line as one piece in order.
        const line = [];
        while (k < all.length && all[k].t === 'text' && Math.abs(all[k].y - e.y) < 0.01) { if (!all[k].ph && all[k].text) line.push(all[k]); k++; }
        k--;
        if (!line.length) continue;
        const ops = [pushGraphicsState(), beginText()];
        let px = 0, py = 0, tc = 0;
        for (const r of line) {
          const font = await fontFor(r);
          page.setFont(font);
          const c = rgbOf(lib, r.color);
          ops.push(setFontAndSize(page.fontKey, r.size), setFillingRgbColor(c.red, c.green, c.blue));
          if ((r.tracking || 0) !== tc) { tc = r.tracking || 0; ops.push(setCharacterSpacing(tc)); }
          ops.push(moveText(r.x - px, (H - r.y) - py), showText(font.encodeText(r.text)));
          px = r.x; py = H - r.y;
          if (r.link) annots.push({ x: r.x, y: H - r.y - r.size * 0.25, w: r.w, h: r.size * 1.1, url: r.link });
        }
        ops.push(endText(), popGraphicsState());
        page.pushOperators(...ops);
      }
    }
    for (const a of annots) {
      const annot = pdf.context.obj({
        Type: 'Annot', Subtype: 'Link', Rect: [a.x, a.y, a.x + a.w, a.y + a.h], Border: [0, 0, 0],
        A: { Type: 'Action', S: 'URI', URI: PDFString.of(a.url) },
      });
      page.node.addAnnot(pdf.context.register(annot));
    }
    onProgress?.(++n / result.pages.length);
  }

  const p = data.profile;
  const kindLabel = data.kind === 'coverLetter' ? 'Cover letter' : 'Resume';
  pdf.setTitle(`${p.fullName || kindLabel}${p.title ? ` – ${p.title}` : ''}`, { showInWindowTitleBar: true });
  if (p.fullName) pdf.setAuthor(p.fullName);
  pdf.setSubject(kindLabel);
  const skills = (data.sections || []).filter(s => s.type === 'skills' && s.visible).flatMap(s => s.items.map(i => i.title)).filter(Boolean);
  if (skills.length) pdf.setKeywords(skills);
  pdf.setCreator('Resume Studio');
  pdf.setProducer('Resume Studio (pdf-lib)');
  pdf.setLanguage(data.meta?.lang || 'en');
  pdf.setCreationDate(new Date());
  pdf.setModificationDate(new Date());
  pdf.catalog.set(PDFName.of('ViewerPreferences'), pdf.context.obj({ DisplayDocTitle: true }));

  if (attach) {
    const json = new TextEncoder().encode(JSON.stringify(data));
    await pdf.attach(json, ATTACHMENT, { mimeType: 'application/json', description: 'Resume Studio source (lets you edit this PDF again)', creationDate: new Date(), modificationDate: new Date() });
  }
  return pdf.save({ useObjectStreams: true });
}

// ─── Photo ────────────────────────────────────────────────────────────────────

/** Crop the photo to a square (zoom and offset) with rounded corners; returns a PNG data URL. */
export async function processPhoto(src, { radius = 50, zoom = 1, x = 0, y = 0 } = {}) {
  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('image'));
    i.src = src;
  });
  const S = 480;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const side = Math.min(img.naturalWidth, img.naturalHeight) / Math.max(1, zoom);
  const sx = (img.naturalWidth - side) / 2 * (1 + Math.max(-1, Math.min(1, x)));
  const sy = (img.naturalHeight - side) / 2 * (1 + Math.max(-1, Math.min(1, y)));
  g.beginPath();
  g.roundRect(0, 0, S, S, (Math.max(0, Math.min(50, radius)) / 100) * S);
  g.clip();
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, sx, sy, side, side, 0, 0, S, S);
  return c.toDataURL('image/png');
}

/** Shrink a picked photo so documents stay small (longest side 900 px, JPEG). */
export async function shrinkPhoto(file) {
  const url = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); });
  const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url; });
  const k = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.88);
}

// ─── JSON Resume (jsonresume.org) ─────────────────────────────────────────────

const strip = s => (s || '').replace(/\*\*/g, '');

export function toJsonResume(data) {
  const p = data.profile;
  const out = {
    $schema: 'https://raw.githubusercontent.com/jsonresume/resume-schema/v1.0.0/schema.json',
    basics: {
      name: p.fullName, label: p.title, email: p.email, phone: p.phone, url: p.website ? (/^https?:/.test(p.website) ? p.website : `https://${p.website}`) : '',
      summary: '', location: { address: p.location }, profiles: p.linkedin ? [{ network: 'LinkedIn', url: /^https?:/.test(p.linkedin) ? p.linkedin : `https://${p.linkedin}` }] : [],
    },
    work: [], education: [], skills: [], languages: [], projects: [], certificates: [],
    meta: { canonical: '', version: 'v1.0.0', lastModified: new Date().toISOString(), resumeStudio: { style: data.style, sections: data.sections.map(s => ({ id: s.id, type: s.type, title: s.title, visible: s.visible, column: s.column, display: s.display })) } },
  };
  if (p.photoDataUrl) out.basics.image = p.photoDataUrl;
  const custom = [];
  for (const s of data.sections) {
    for (const it of s.items) {
      const dates = { startDate: it.start || undefined, endDate: it.end || undefined };
      if (s.type === 'summary') out.basics.summary = [out.basics.summary, strip(it.text)].filter(Boolean).join('\n\n');
      else if (s.type === 'experience') out.work.push({ name: it.org, position: it.title, location: it.location, ...dates, highlights: it.bullets.map(strip) });
      else if (s.type === 'education') out.education.push({ institution: it.org, area: '', studyType: it.title, location: it.location, ...dates, courses: it.bullets.map(strip) });
      else if (s.type === 'skills') out.skills.push({ name: it.title, level: it.level ? String(it.level) : '' });
      else if (s.type === 'languages') out.languages.push({ language: it.title, fluency: it.org });
      else if (s.type === 'projects') out.projects.push({ name: it.title, description: it.org, url: it.url, ...dates, highlights: it.bullets.map(strip) });
      else if (s.type === 'certifications') out.certificates.push({ name: it.title, issuer: it.org, date: it.end, url: it.url });
      else custom.push({ section: s.title, title: it.title, subtitle: it.org, location: it.location, ...dates, highlights: (it.bullets || []).map(strip) });
    }
  }
  if (custom.length) out.meta.resumeStudio.custom = custom;
  return out;
}

// ─── Plain text ───────────────────────────────────────────────────────────────

export function toPlainText(data) {
  const p = data.profile;
  const lines = [p.fullName, p.title, [p.email, p.phone, p.location, p.website, p.linkedin].filter(Boolean).join(' | '), ''];
  if (data.kind === 'coverLetter') {
    const l = data.letter || {};
    lines.push(l.date, '', l.recipient, '', l.subject, '', l.greeting, '', strip(l.body), '', l.closing, p.fullName);
    return `${lines.filter(x => x !== undefined).join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
  }
  for (const s of data.sections) {
    if (!s.visible || !s.items.length) continue;
    lines.push((s.title || '').toUpperCase());
    if (s.type === 'skills') { lines.push(s.items.map(i => i.title).filter(Boolean).join(', '), ''); continue; }
    for (const it of s.items) {
      if (s.type === 'summary') { lines.push(strip(it.text)); continue; }
      if (s.type === 'languages') { lines.push([it.title, it.org].filter(Boolean).join(' – ')); continue; }
      const dates = [it.start, it.end].filter(Boolean).join(' – ');
      lines.push([it.title, it.org].filter(Boolean).join(', ') + (dates ? ` (${dates})` : ''));
      if (it.location || it.url) lines.push([it.location, it.url].filter(Boolean).join(' | '));
      for (const b of it.bullets || []) if (b.trim()) lines.push(`- ${strip(b)}`);
      lines.push('');
    }
    lines.push('');
  }
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

/** Statistics for the status bar and the export dialog. */
export function stats(data) {
  const text = docText(data);
  const words = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’.+#-]*/gu) || []).length;
  return { words, chars: text.length };
}

void FIELDS; void HAS_BULLETS;
