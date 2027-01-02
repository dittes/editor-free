// files.js
// The .design file: a ZIP with design.json, the original pictures and the user's own fonts.

import { fflate } from './lib.js';
import { DesignDoc } from './doc.js';
import { readPicture } from './pictures.js';
import { ownFonts, addOwn } from './fonts.js';
import { sanitize } from './sanitize.js';
import { pageCanvas } from './render.js';
import { prepare } from './export.js';

export async function writeDesign(doc) {
  const { zipSync, strToU8 } = await fflate(), files = {}, all = doc.pages.flatMap(p => p.objects), used = new Set(all.map(o => o.asset).filter(Boolean)), pictures = [], fonts = [];
  for (const id of used) { const a = doc.assets.get(id); if (!a) continue; const path = `pictures/${id}`; files[path] = [a.bytes, { level: /svg|bmp/.test(a.mime) ? 6 : 0 }]; pictures.push({ id, name: a.name, mime: a.mime, path }); }
  const families = new Set(all.map(o => o.font).filter(Boolean));
  for (const f of ownFonts()) if (families.has(f.name)) f.styles.forEach((s, i) => { const path = `fonts/${fonts.length}-${i}`; files[path] = s.bytes; fonts.push({ name: f.name, path }); });
  files['design.json'] = strToU8(JSON.stringify({ app: 'editor-free.com/design', version: 1, name: doc.name, ...doc.data(), pictures, fonts }));
  return zipSync(files, { level: 6 });
}

export async function readDesign(bytes, name) {
  const { unzipSync, strFromU8 } = await fflate();
  let files;
  try { files = unzipSync(bytes); } catch { throw new Error('This is not a Design Studio file.'); }
  if (!files['design.json']) throw new Error('This is not a Design Studio file.');
  const raw = JSON.parse(strFromU8(files['design.json'])), renamed = {};
  for (const f of raw.fonts || []) if (files[f.path]) try { renamed[f.name] = await addOwn(files[f.path]); } catch (err) { console.info('font', err); }
  const data = sanitize(raw);
  for (const p of data.pages) for (const o of p.objects) if (renamed[o.font]) o.font = renamed[o.font];
  const doc = new DesignDoc(name || raw.name || 'Design', data);
  for (const p of raw.pictures || []) if (files[p.path]) try { doc.assets.set(p.id, await readPicture(files[p.path], { name: String(p.name || 'picture'), mime: String(p.mime || ''), id: p.id })); } catch (err) { console.info('picture', err); }
  return doc;
}

export async function thumb(doc, size = 300, page = doc.pages[0]) {
  await prepare(doc, [page]);
  return pageCanvas(doc, page, size / Math.max(doc.w, doc.h), { paper: '#ffffff' }).toDataURL('image/jpeg', 0.85);
}
