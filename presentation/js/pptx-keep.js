// pptx-keep.js
// Saving a deck that came from a PowerPoint file. The original file is the base: its
// masters, layouts, theme, notes and every shape nobody touched go back as they were.
// A shape that was moved, retyped or recoloured is changed in place (pptx-patch.js).
// Only what is new, or changed beyond that, is taken from the slide pptx-finish.js wrote.
//
// While a deck is open, slide.xl = "package/slide" and object.xl = "package/slide/unit/leaf"
// say where it came from. A unit is a child of the slide's shape tree: a shape or a whole group.

import { uid, ASPECTS } from './doc.js';
import { resolveColor } from './themes.js';
import { NUM_ID, TEXT_ID } from './footer.js';
import { patchShape } from './pptx-patch.js';

const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
const all = (node, name) => (node ? [...node.getElementsByTagNameNS('*', name)] : []);
const kid = (node, name) => (node ? [...node.children].find(c => c.localName === name) || null : null);
const dec = new TextDecoder(), enc = new TextEncoder();
const parse = s => new DOMParser().parseFromString(s, 'application/xml');
const clone = v => JSON.parse(JSON.stringify(v));

// ─── What a file held ─────────────────────────────────────────────────────────

/** id → { id, bytes, aspect, cx, cy, scale, theme, slides: [{ path, slide, units: [{ at, leaves: [{ path, o }] }], hidden: [at], anims }] } */
const PACKAGES = new Map();
export const packagesOf = slides => [...new Set(slides.map(s => s.xl?.split('/')[0]))].map(id => PACKAGES.get(id)).filter(Boolean);
export const addPackage = p => PACKAGES.set(p.id, p);
/** Forgets files that nothing in these texts (decks, undo steps, clipboard) points at. */
export function releasePackages(texts) { for (const id of PACKAGES.keys()) if (!texts.some(x => x.includes(id))) PACKAGES.delete(id); }

const animsOf = objects => JSON.stringify(objects.filter(o => o.anim).map(o => [o.xl, o.anim]));
/** Called when a file has been read: notes what every slide and object looked like. info: the reader's [{ path, slide, units, hidden }]. */
export function rememberPackage(bytes, deck, { cx, cy, scale, info }) {
  const p = { id: uid('pk'), bytes, aspect: deck.aspect, cx, cy, scale, theme: clone(deck.theme), slides: [] };
  for (const { path, slide, units, hidden } of info) {
    const n = p.slides.length;
    slide.xl = `${p.id}/${n}`;
    const kept = units.map(({ at, leaves }, u) => ({ at, leaves: leaves.map(({ path: way, o }, l) => { o.xl = `${slide.xl}/${u}/${l}`; return { path: way, o: clone(o) }; }) }));
    p.slides.push({ path, units: kept, hidden, anims: animsOf(slide.objects), slide: clone({ ...slide, objects: [] }) });
  }
  for (const s of deck.slides) s.xl ||= `${p.id}/-`;   // the first slide of a file without any
  PACKAGES.set(p.id, p);
}

const leafOf = xl => { const [id, n, u, l] = (xl || '').split('/'); return PACKAGES.get(id)?.slides[n]?.units[u]?.leaves[l]; };
const LOOSE = new Set(['id', 'group', 'anim', 'xl', 'x', 'y', 'w', 'h', 'rot', 'flipH', 'flipV']);
/** The settings in which two objects differ, apart from their place. */
export const changedKeys = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !LOOSE.has(k) && JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null));
const near = (a, b) => Math.abs((a || 0) - (b || 0)) < 1e-6;
const sameBox = (a, b) => ['x', 'y', 'w', 'h', 'rot'].every(k => near(a[k], b[k])) && !a.flipH === !b.flipH && !a.flipV === !b.flipV;

// ─── Package parts ────────────────────────────────────────────────────────────

const relPath = path => path.replace(/([^/]*)$/, '_rels/$1.rels');
function resolve(from, target) {
  if (target[0] === '/') return target.slice(1);
  const out = from.split('/').slice(0, -1);
  for (const x of target.split('/')) if (x === '..') out.pop(); else if (x !== '.') out.push(x);
  return out.join('/');
}
const relsIn = (zip, path) => (zip[relPath(path)] ? all(parse(dec.decode(zip[relPath(path)])), 'Relationship').map(r => ({ id: r.getAttribute('Id'), type: r.getAttribute('Type'), ext: r.getAttribute('TargetMode') === 'External', target: r.getAttribute('TargetMode') === 'External' ? r.getAttribute('Target') : resolve(path, r.getAttribute('Target')) })) : []);
const xesc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const relsXml = list => enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${PR}">${list.map(r => `<Relationship Id="${r.id}" Type="${r.type}" Target="${xesc(r.ext ? r.target : `/${r.target}`)}"${r.ext ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`);
function typesIn(zip) {
  const doc = parse(dec.decode(zip['[Content_Types].xml'])), ext = {}, part = {};
  for (const n of all(doc, 'Default')) ext[n.getAttribute('Extension').toLowerCase()] = n.getAttribute('ContentType');
  for (const n of all(doc, 'Override')) part[n.getAttribute('PartName').slice(1)] = n.getAttribute('ContentType');
  return { ext, part, of: p => part[p] || ext[p.split('.').pop().toLowerCase()] };
}

/**
 * made: the package pptx-finish.js wrote; built: per slide a Map object id → { id: shape id, top: id of its group or itself }.
 * Returns the finished package, or null when the deck has nothing from a file with this slide size.
 */
export function mergeKept(made, deck, built, unzip, extraParts = []) {
  const base = packagesOf(deck.slides).find(p => p.aspect === deck.aspect);
  if (!base) return null;
  const zip = unzip(base.bytes), types = typesIn(zip), madeTypes = typesIn(made), out = { ...zip };
  const A0 = ASPECTS[deck.aspect], kx = base.cx / (A0.inW * 914400), ky = base.cy / (A0.inH * 914400);
  const newTheme = JSON.stringify(deck.theme) !== JSON.stringify(base.theme);
  const copied = new Map();
  /** A part of the new package with everything it points at goes into the old one. */
  const bring = path => {
    if (copied.has(path)) return copied.get(path);
    const [, dir, stem, ext] = /^(.*\/)?([^/]*?)(\.[^./]+)?$/.exec(path);
    let name = `${dir || ''}${stem.replace(/\d+$/, '')}_ef1${ext || ''}`;
    for (let n = 2; out[name] || extraParts.includes(name); n++) name = name.replace(/\d+(\.[^.]+)$/, `${n}$1`);
    if (extraParts.includes(path)) name = path;   // a video goes in later, under the name it has
    copied.set(path, name);
    if (made[path]) out[name] = made[path];
    types.part[name] = madeTypes.of(path) || 'application/octet-stream';
    const rels = relsIn(made, path);
    if (rels.length) out[relPath(name)] = relsXml(rels.map(r => (r.ext ? r : { ...r, target: bring(r.target) })));
    return name;
  };

  // ── Slides ──
  const old = new Map(base.slides.map(s => [s.path, null])), paths = [];
  const taken = new Set(Object.keys(zip));
  const fresh = (dir, stem) => { let n = 1; while (taken.has(`${dir}${stem}${n}.xml`)) n++; taken.add(`${dir}${stem}${n}.xml`); return `${dir}${stem}${n}.xml`; };
  deck.slides.forEach((s, k) => {
    const src = s.xl?.startsWith(`${base.id}/`) ? base.slides[+s.xl.split('/')[1]] : null;
    const first = src && !old.get(src.path);
    paths[k] = first ? src.path : fresh('ppt/slides/', 'slide');
    if (first) old.set(src.path, paths[k]);
  });
  const presRels = relsIn(zip, 'ppt/presentation.xml');
  const layouts = Object.keys(zip).filter(p => /^ppt\/slideLayouts\/[^/]+\.xml$/.test(p)).sort();
  const blank = layouts.find(p => /<p:sldLayout[^>]*type="blank"/.test(dec.decode(zip[p]))) || layouts.at(-1);

  deck.slides.forEach((slide, k) => {
    const src = slide.xl?.startsWith(`${base.id}/`) ? base.slides[+slide.xl.split('/')[1]] : null;
    const madePath = `ppt/slides/slide${k + 1}.xml`, madeDoc = parse(dec.decode(made[madePath])), madeRels = relsIn(made, madePath);
    const doc = src ? parse(dec.decode(zip[src.path])) : madeDoc;
    const rels = src ? relsIn(zip, src.path).map(r => (!r.ext && old.has(r.target) ? { ...r, target: old.get(r.target) || paths[k] } : r))
      : [];
    const addRel = (type, target, ext = false) => { const have = rels.find(r => r.type === type && r.target === target); if (have) return have.id; let n = rels.length + 1; while (rels.some(r => r.id === `rId${n}`)) n++; rels.push({ id: `rId${n}`, type, target, ext }); return `rId${n}`; };
    /** New XML for this slide: its references become this slide's, its measures the file's. */
    const adopt = el => {
      const node = doc === madeDoc ? el : doc.importNode(el, true);
      for (const n of [node, ...node.getElementsByTagName('*')]) for (const at of [...n.attributes]) {
        if (at.namespaceURI !== R || !at.value) continue;
        const r = madeRels.find(x => x.id === at.value);
        if (r) at.value = addRel(r.type, r.ext ? r.target : bring(r.target), r.ext);
      }
      rescale(node, kx, ky, 1 / base.scale);
      return node;
    };
    const tree = all(doc, 'spTree')[0], madeTree = all(madeDoc, 'spTree')[0];
    const finalId = new Map();   // shape id in the new slide → in this one

    if (!src) {
      for (const el of [...tree.children].slice(2)) adopt(el);
      const bg = all(doc, 'bg')[0];
      if (bg) adopt(bg);
      rels.push({ id: 'rIdLayout', type: `${R}/slideLayout`, target: blank });
      const notes = madeRels.find(r => r.type.endsWith('/notesSlide'));
      if (slide.notes && notes) bringNotes(notes.target);
    } else {
      const nodes = [...tree.children];
      // What was read but shows nothing here stays behind the shape it followed
      const after = new Map();
      for (const h of src.hidden) {
        const prev = src.units.filter(u => u.at < h).at(-1)?.at ?? -1;
        after.set(prev, [...(after.get(prev) || []), nodes[h]]);
      }
      const ids = new Set(all(tree, 'cNvPr').map(c => +c.getAttribute('id')));
      let top = Math.max(1, ...ids);
      const renumber = node => { const map = new Map(); for (const c of all(node, 'cNvPr')) { const id = ++top; map.set(c.getAttribute('id'), String(id)); c.setAttribute('id', id); } for (const c of [...all(node, 'stCxn'), ...all(node, 'endCxn')]) if (map.has(c.getAttribute('id'))) c.setAttribute('id', map.get(c.getAttribute('id'))); return map; };
      const shapeId = node => all(node, 'cNvPr')[0]?.getAttribute('id');
      const madeNode = o => { const id = built[k].get(o.id)?.id; const c = all(madeTree, 'cNvPr').find(x => x.getAttribute('id') === id); let el = c; while (el && !/^(sp|pic|cxnSp|graphicFrame)$/.test(el.localName)) el = el.parentElement; return el; };
      const note = (o, node) => { const b = built[k].get(o.id); if (b) { finalId.set(b.id, shapeId(node)); if (!finalId.has(b.top)) finalId.set(b.top, shapeId(node)); } };
      const originals = nodes.map(n => n.cloneNode(true)), used = new Set(), list = [];
      const from = way => way.slice(1).reduce((n, i) => n.children[i], originals[way[0]]).cloneNode(true);
      const themed = { old: base.theme, now: deck.theme, restyle: o => newTheme && usesTheme(o) };

      for (let i = 0; i < slide.objects.length; i++) {
        const o = slide.objects[i], [pk, sn, u] = (o.xl || '').split('/');
        const unit = o.xl?.startsWith(`${slide.xl}/`) ? src.units[+u] : null;
        const foreign = !unit && pk === base.id ? base.slides[+sn] : null;
        // A whole group or drawing that nobody changed, perhaps moved
        if (unit && !used.has(unit) && (unit.leaves.length > 1 || !unit.leaves[0].path || unit.leaves[0].path.length > 1)) {
          const run = slide.objects.slice(i, i + unit.leaves.length);
          const whole = run.length === unit.leaves.length && run.every((x, l) => x.xl === `${slide.xl}/${u}/${l}` && !changedKeys(unit.leaves[l].o, x).length && !(newTheme && usesTheme(x)));
          // Ungrouped, or grouped in another way: each shape goes back by itself
          const asRead = whole && run.every((x, l) => !x.group === !unit.leaves[l].o.group && (x.group === run[0].group) === (unit.leaves[l].o.group === unit.leaves[0].o.group));
          const outer = asRead && run[0].group && run.every(x => x.group === run[0].group) && slide.objects.some(x => x.group === run[0].group && !run.includes(x)) ? run[0].group : null;
          const moved = asRead && shiftOf(unit.leaves.map(l => l.o), run);
          if (moved) {
            const node = from([unit.at]);
            if ((moved.dx || moved.dy) && !shiftNode(node, moved.dx * base.cx, moved.dy * base.cy)) { /* no place of its own: below */ } else {
              used.add(unit);
              list.push({ node, unit, group: outer, keep: true });
              run.forEach(x => note(x, node));
              i += run.length - 1;
              continue;
            }
          }
        }
        const leaf = unit || foreign ? leafOf(o.xl) : null;
        let node = null;
        if (leaf?.path && !(foreign && hasPlaceholder(base, zip, foreign, leaf))) {
          node = unit ? from(leaf.path) : doc.importNode(leaf.path.reduce((n, x) => n.children[x], all(parse(dec.decode(zip[foreign.path])), 'spTree')[0]), true);
          const ok = patchShape(node, leaf.o, o, { theme: themed, base, sameBox: sameBox(leaf.o, o) && leaf.path.length === 1, lifted: leaf.path.length > 1, changed: changedKeys(leaf.o, o), made: () => adopt(madeNode(o).cloneNode(true)) });
          if (!ok) node = null;
          else if (foreign) {
            const theirs = relsIn(zip, foreign.path);
            for (const n of [node, ...node.getElementsByTagName('*')]) for (const a of [...n.attributes]) if (a.namespaceURI === R && a.value) { const r = theirs.find(x => x.id === a.value); if (r) a.value = addRel(r.type, r.ext ? r.target : old.get(r.target) || r.target, r.ext); }
          }
        }
        if (node) { if (used.has(leaf) || foreign) renumber(node); used.add(leaf); }
        else { const el = madeNode(o); if (!el) continue; node = adopt(el.cloneNode(true)); renumber(node); }
        note(o, node);
        list.push({ node, unit: unit && !used.has(unit) ? unit : null, group: o.type === 'table' ? null : o.group || null });
      }
      // The slide number and footer line this app adds
      for (const id of [TEXT_ID, NUM_ID]) { const b = built[k].get(id); const el = b && madeNode({ id }); if (el) { const node = adopt(el.cloneNode(true)); renumber(node); list.push({ node, group: null }); } }

      for (const n of nodes.slice(2)) n.remove();
      const ext = kid(tree, 'extLst');
      const put = n => (ext ? ext.before(n) : tree.append(n));
      for (const n of after.get(-1) || []) put(n);
      const done = new Set([-1]);
      const follow = at => { if (!done.has(at)) { done.add(at); for (const n of after.get(at) || []) put(n); } };
      let open = null;
      list.forEach((it, i) => {
        const next = list[i + 1];
        if (it.group && it.group === open?.id) open.el.append(it.node);
        else if (it.group && next?.group === it.group) { open = { id: it.group, el: doc.createElementNS(P, 'p:grpSp') }; put(open.el); open.el.append(it.node); }
        else { open = null; put(it.node); }
        if (open && next?.group !== open.id) { wrapGroup(open.el, ++top); open = null; }
        if (it.unit && !list.slice(i + 1).some(x => x.unit === it.unit)) follow(it.unit.at);
      });
      for (const u of after.keys()) follow(u);

      // ── The slide itself ──
      const root = doc.documentElement, cSld = kid(root, 'cSld');
      const flat = (bg, th) => JSON.stringify(bg ? { ...bg, color: resolveColor(bg.color, th), from: resolveColor(bg.from, th), to: resolveColor(bg.to, th) } : th.colors.bg);
      if (flat(slide.background, deck.theme) !== flat(src.slide.background, base.theme)) {
        kid(cSld, 'bg')?.remove();
        const bg = all(madeDoc, 'bg')[0];
        if (bg) cSld.prepend(adopt(bg.cloneNode(true)));
      }
      if (!!slide.hidden !== !!src.slide.hidden) { if (slide.hidden) root.setAttribute('show', '0'); else root.removeAttribute('show'); }
      const put2 = (name, node) => {
        for (const n of [...root.children]) if (n.localName === name || (n.localName === 'AlternateContent' && all(n, name)[0])) n.remove();
        if (!node) return;
        const before = [...root.children].find(n => (name === 'transition' ? /^(timing|extLst)$/ : /^extLst$/).test(n.localName));
        const el = doc.importNode(node, true);
        if (before) before.before(el); else root.append(el);
      };
      if (slide.transition !== src.slide.transition) put2('transition', kid(madeDoc.documentElement, 'transition'));
      const here = new Set(all(tree, 'cNvPr').map(c => c.getAttribute('id')));
      const lostTarget = all(kid(root, 'timing'), 'spTgt').some(n => !here.has(n.getAttribute('spid')));
      const videos = slide.objects.some(o => o.type === 'video' && (!leafOf(o.xl) || changedKeys(leafOf(o.xl).o, o).length));
      if (animsOf(slide.objects) !== src.anims || lostTarget || videos) {
        const timing = kid(madeDoc.documentElement, 'timing');
        for (const n of all(timing, '*').filter(x => x.hasAttribute('spid'))) n.setAttribute('spid', finalId.get(n.getAttribute('spid')) || n.getAttribute('spid'));
        put2('timing', timing);
      }
      // ── Notes ──
      const mine = rels.find(r => r.type.endsWith('/notesSlide'));
      if (mine) {
        const text = slide.notes !== src.slide.notes ? setNotes(dec.decode(zip[mine.target])) : zip[mine.target], from2 = mine.target;
        if (paths[k] !== src.path) { const name = fresh('ppt/notesSlides/', 'notesSlide'); types.part[name] = types.of(from2); mine.target = name; }
        out[mine.target] = text;
        out[relPath(mine.target)] = relsXml(relsIn(zip, from2).map(r => (r.type.endsWith('/slide') ? { ...r, target: paths[k] } : r)));
      } else if (slide.notes) { const r = madeRels.find(x => x.type.endsWith('/notesSlide')); if (r) bringNotes(r.target); }
    }

    function setNotes(xml) {
      const nd = parse(xml), body = all(nd, 'sp').find(sp => all(sp, 'ph')[0]?.getAttribute('type') === 'body'), tx = kid(body, 'txBody');
      if (!tx) return enc.encode(xml);
      const like = kid(tx, 'p'), rPr = all(like, 'rPr')[0];
      for (const p of [...tx.children].filter(n => n.localName === 'p')) p.remove();
      for (const line of slide.notes.split('\n')) {
        const p = nd.createElementNS(A, 'a:p');
        if (kid(like, 'pPr')) p.append(kid(like, 'pPr').cloneNode(true));
        if (line) { const r = nd.createElementNS(A, 'a:r'), tt = nd.createElementNS(A, 'a:t'); if (rPr) r.append(rPr.cloneNode(true)); tt.textContent = line; r.append(tt); p.append(r); }
        tx.append(p);
      }
      return enc.encode(new XMLSerializer().serializeToString(nd));
    }
    function bringNotes(target) {
      const name = fresh('ppt/notesSlides/', 'notesSlide');
      let master = presRels.find(r => r.type.endsWith('/notesMaster'));
      const theirs = relsIn(made, target);
      if (!master) {
        const m = theirs.find(r => r.type.endsWith('/notesMaster'));
        master = { id: 'rIdNotesMaster', type: `${R}/notesMaster`, target: bring(m.target), fresh: true };
        presRels.push(master);
      }
      out[name] = made[target];
      types.part[name] = madeTypes.of(target);
      out[relPath(name)] = relsXml([{ id: 'rId1', type: `${R}/notesMaster`, target: master.target }, { id: 'rId2', type: `${R}/slide`, target: paths[k] }]);
      addRel(`${R}/notesSlide`, name);
    }
    out[paths[k]] = enc.encode(new XMLSerializer().serializeToString(doc));
    out[relPath(paths[k])] = relsXml(rels);
    types.part[paths[k]] = 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml';
  });

  // ── The presentation ──
  const pres = parse(dec.decode(zip['ppt/presentation.xml'])), idList = all(pres, 'sldIdLst')[0], entries = [...(idList?.children || [])];
  const byPath = new Map(entries.map(e => [presRels.find(r => r.id === e.getAttributeNS(R, 'id'))?.target, e]));
  let maxId = Math.max(255, ...entries.map(e => +e.getAttribute('id')));
  const slideIds = deck.slides.map((s, k) => {
    const have = byPath.get(paths[k]);
    if (have && paths[k] === base.slides[+(s.xl || '').split('/')[1]]?.path) return have;
    const e = pres.createElementNS(P, 'p:sldId'), id = `rIdSlide${k + 1}`;
    e.setAttribute('id', ++maxId);
    e.setAttributeNS(R, 'r:id', id);
    presRels.push({ id, type: `${R}/slide`, target: paths[k] });
    return e;
  });
  if (idList) idList.replaceChildren(...slideIds);
  // Sections list every slide: a new one joins the section of the slide before it
  const live = new Set(slideIds.map(e => e.getAttribute('id')));
  const section = all(pres, 'sectionLst')[0];
  if (section) {
    for (const e of all(section, 'sldId')) if (!live.has(e.getAttribute('id'))) e.remove();
    slideIds.forEach((e, k) => {
      const find = id => all(section, 'sldId').find(n => n.getAttribute('id') === id);
      if (find(e.getAttribute('id'))) return;
      const n = pres.createElementNS(section.namespaceURI, `${section.prefix}:sldId`), prev = k && find(slideIds[k - 1].getAttribute('id'));
      n.setAttribute('id', e.getAttribute('id'));
      if (prev) prev.after(n); else all(section, 'sldIdLst')[0]?.prepend(n);
    });
  }
  const rids = new Set(slideIds.map(e => e.getAttributeNS(R, 'id')));
  for (const n of all(kid(pres.documentElement, 'custShowLst'), 'sld')) if (!rids.has(n.getAttributeNS(R, 'id'))) n.remove();
  const master = presRels.find(r => r.fresh);
  if (master) {
    const l = pres.createElementNS(P, 'p:notesMasterIdLst'), e = pres.createElementNS(P, 'p:notesMasterId');
    e.setAttributeNS(R, 'r:id', master.id);
    l.append(e);
    all(pres, 'sldMasterIdLst')[0].after(l);
  }
  out['ppt/presentation.xml'] = enc.encode(new XMLSerializer().serializeToString(pres));
  out[relPath('ppt/presentation.xml')] = relsXml(presRels.filter(r => !r.type.endsWith('/slide') || rids.has(r.id)));
  // A template or slideshow file becomes an ordinary presentation
  types.part['ppt/presentation.xml'] = 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml';

  // ── Only parts that something points at ──
  const seen = new Set(), walk = path => { if (seen.has(path)) return; seen.add(path); for (const r of relsIn(out, path)) if (!r.ext) walk(r.target); };
  walk('');
  const res = {};
  for (const [p, data] of Object.entries(out)) {
    const owner = /(^|\/)_rels\/([^/]*)\.rels$/.exec(p) ? p.replace(/(^|\/)_rels\/([^/]*)\.rels$/, '$1$2') : p;
    if (!p.endsWith('/') && p !== '[Content_Types].xml' && seen.has(owner)) res[p] = data;
  }
  const here = p => res[p] || extraParts.includes(p);
  res['[Content_Types].xml'] = enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${Object.entries({ rels: 'application/vnd.openxmlformats-package.relationships+xml', xml: 'application/xml', ...types.ext }).map(([e, v]) => `<Default Extension="${xesc(e)}" ContentType="${v}"/>`).join('')}${Object.entries(types.part).filter(([p]) => here(p)).map(([p, v]) => `<Override PartName="/${xesc(p)}" ContentType="${v}"/>`).join('')}</Types>`);
  return res;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Charts and tables are drawn in the deck's theme here, so a new theme has to go into them. */
const usesTheme = o => o.type === 'chart' || o.type === 'table' || (o.type !== 'image' && /"(text|accent2?|bg|surface|muted|heading|body)"/.test(JSON.stringify({ ...o, type: 0 })));

/** How far a group was moved, or null when its parts moved apart. */
function shiftOf(was, now) {
  const dx = now[0].x - was[0].x, dy = now[0].y - was[0].y;
  const ok = now.every((o, i) => sameBox({ ...was[i], x: was[i].x + dx, y: was[i].y + dy }, o));
  return ok ? { dx: near(dx, 0) ? 0 : dx, dy: near(dy, 0) ? 0 : dy } : null;
}
function shiftNode(node, dx, dy) {
  const list = node.localName === 'AlternateContent' ? [...node.children].map(c => c.children[0]).filter(Boolean) : [node];
  return list.every(n => {
    const off = kid(kid(kid(n, 'grpSpPr') || kid(n, 'spPr') || n, 'xfrm'), 'off');
    if (!off) return false;
    off.setAttribute('x', Math.round(+off.getAttribute('x') + dx)); off.setAttribute('y', Math.round(+off.getAttribute('y') + dy));
    return true;
  });
}

function hasPlaceholder(base, zip, slide, leaf) {
  const node = leaf.path.reduce((n, i) => n?.children[i], all(parse(dec.decode(zip[slide.path])), 'spTree')[0]);
  return !node || !!all(node, 'ph')[0];
}

/** Shapes that were gathered in a group get its frame. */
function wrapGroup(el, id) {
  const boxes = [...el.children].map(n => { const x = kid(kid(n, 'spPr') || kid(n, 'grpSpPr'), 'xfrm') || kid(n, 'xfrm'), o = kid(x, 'off'), e = kid(x, 'ext'); return o && e && [+o.getAttribute('x'), +o.getAttribute('y'), +e.getAttribute('cx'), +e.getAttribute('cy')]; }).filter(Boolean);
  const x = Math.min(...boxes.map(b => b[0])), y = Math.min(...boxes.map(b => b[1]));
  const cx = Math.max(...boxes.map(b => b[0] + b[2])) - x, cy = Math.max(...boxes.map(b => b[1] + b[3])) - y;
  const head = parse(`<p:g xmlns:p="${P}" xmlns:a="${A}"><p:nvGrpSpPr><p:cNvPr id="${id}" name="Group ${id - 1}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/><a:chOff x="${x}" y="${y}"/><a:chExt cx="${cx}" cy="${cy}"/></a:xfrm></p:grpSpPr></p:g>`).documentElement;
  el.prepend(...[...head.children].map(n => el.ownerDocument.importNode(n, true)));
}

/** New XML is measured for a slide 7.5 inches high; the file's slides may be smaller or larger. */
function rescale(node, kx, ky, k) {
  if (Math.abs(kx - 1) < 1e-4 && Math.abs(ky - 1) < 1e-4) return;
  const mul = (n, a, f) => { if (n.hasAttribute(a)) n.setAttribute(a, Math.round(+n.getAttribute(a) * f)); };
  for (const n of [node, ...node.getElementsByTagName('*')]) {
    const name = n.localName;
    if (/^(off|chOff)$/.test(name)) { mul(n, 'x', kx); mul(n, 'y', ky); }
    else if (/^(ext|chExt)$/.test(name)) { mul(n, 'cx', kx); mul(n, 'cy', ky); }
    else if (name === 'gridCol') mul(n, 'w', kx);
    else if (name === 'tr') mul(n, 'h', ky);
    else if (/^(ln|ln[LRTB])$/.test(name)) mul(n, 'w', k);
    else if (/^(rPr|defRPr|endParaRPr)$/.test(name)) mul(n, 'sz', k);
    else if (/^(pPr|lvl\dpPr)$/.test(name)) { mul(n, 'marL', k); mul(n, 'indent', k); }
    else if (name === 'bodyPr') for (const a of ['lIns', 'tIns', 'rIns', 'bIns']) mul(n, a, k);
    else if (name === 'tcPr') for (const a of ['marL', 'marR', 'marT', 'marB']) mul(n, a, k);
    else if (name === 'outerShdw') { mul(n, 'blurRad', k); mul(n, 'dist', k); }
  }
}
