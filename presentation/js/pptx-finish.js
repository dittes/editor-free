// pptx-finish.js
// Second half of the PowerPoint export. PptxGenJS writes slides, text, pictures and
// tables; this adds what it cannot: charts Keynote accepts (pptx-chart.js), objects that
// appear on a click and videos (pptx-timing.js), transitions, groups, slide numbers,
// and clean ids and references. Every object carries the name "ef<n>" until here.

import { fflate } from './lib.js';
import { VIDEO_MIME } from './media.js';
import { slideSteps } from './anim.js';
import { NUM_ID, TEXT_ID } from './footer.js';
import { chartXml, chartWorkbook } from './pptx-chart.js';
import { timingXml } from './pptx-timing.js';
import { mergeKept, packagesOf } from './pptx-keep.js';
import { outlineXml } from './pptx-outline.js';
import { gradientOf } from './shapes.js';
import { picXml, packPptx } from './pptx-video.js';

const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const all = (node, name) => [...node.getElementsByTagNameNS('*', name)];
const TRANSITIONS = { fade: '<p:fade/>', slide: '<p:push dir="l"/>', zoom: '<p:zoom dir="in"/>' };
const NAMES = { text: 'Text', shape: 'Shape', image: 'Picture', video: 'Video', table: 'Table', chart: 'Chart' };

/** marks: the objects by the number in their name; slides: the deck's slides in file order. */
export async function finishPptx(bytes, { marks, slides, videos, theme, type, deck }) {
  const kept = packagesOf(slides).length > 0, built = [];
  const { unzipSync, zipSync } = await fflate();
  const zip = unzipSync(bytes);
  const enc = new TextEncoder(), dec = new TextDecoder();
  const read = p => dec.decode(zip[p]);
  const files = new Map(); // video file → path in the package
  for (const v of videos) if (!files.has(v.media)) files.set(v.media, `ppt/media/${kept ? 'clip_ef' : 'video'}${files.size + 1}.${v.ext}`);

  slides.forEach((slide, k) => {
    const path = `ppt/slides/slide${k + 1}.xml`, relPath = `ppt/slides/_rels/slide${k + 1}.xml.rels`;
    const doc = new DOMParser().parseFromString(read(path), 'application/xml');
    let rels = read(relPath).replaceAll('Target="/ppt/', 'Target="../');
    const tree = all(doc, 'spTree')[0];
    const at = new Map(); // object id → {el, spid}
    let id = 1;
    for (const c of all(tree, 'cNvPr')) {
      if (c.parentElement.localName === 'nvGrpSpPr') continue;
      c.setAttribute('id', ++id);
      const o = marks[+/^ef(\d+)$/.exec(c.getAttribute('name'))?.[1]];
      if (!o) continue;
      let el = c;
      while (el.parentElement !== tree) el = el.parentElement;
      at.set(o.id, { o, el, spid: String(id), own: String(id) });
      const spPr = [...el.children].find(n => n.localName === 'spPr'), put = (names, x) => [...(spPr?.children || [])].find(n => names.includes(n.localName))?.replaceWith(doc.importNode(new DOMParser().parseFromString(x, 'application/xml').documentElement, true));
      if (o.shape === 'outline' && o.outline) put(['prstGeom'], outlineXml(o.outline));
      const gr = gradientOf(o);
      if (gr) put(['solidFill'], `<a:gradFill xmlns:a="${A}" rotWithShape="1"><a:gsLst>${gr.stops.map(([p, c]) => `<a:gs pos="${Math.round(p * 100000)}"><a:srgbClr val="${c.slice(1).toUpperCase()}"/></a:gs>`).join('')}</a:gsLst><a:lin ang="${gr.angle * 60000}" scaled="0"/></a:gradFill>`);
      c.setAttribute('name', o.id === NUM_ID ? 'Slide Number' : o.id === TEXT_ID ? 'Footer' : `${NAMES[o.type] || 'Object'} ${id - 1}`);
      if (o.type === 'image') c.setAttribute('descr', o.alt || '');
      if (o.id === NUM_ID) {
        const run = all(el, 'r')[0], fld = doc.createElementNS(A, 'a:fld');
        fld.setAttribute('id', '{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}');
        fld.setAttribute('type', 'slidenum');
        fld.append(...run.childNodes);
        run.replaceWith(fld);
      }
      if (o.type === 'chart') {
        const rid = all(el, 'chart')[0].getAttributeNS(R, 'id');
        const n = new RegExp(`<Relationship [^>]*Id="${rid}"[^>]*charts/chart(\\d+)\\.xml`).exec(rels)[1];
        const book = /embeddings\/([^"]+)"/.exec(read(`ppt/charts/_rels/chart${n}.xml.rels`))[1];
        zip[`ppt/charts/chart${n}.xml`] = enc.encode(chartXml(o, theme));
        zip[`ppt/embeddings/${book}`] = chartWorkbook(o, zipSync);
      }
    }

    // Groups. PowerPoint cannot hold a table in one
    const groups = new Map();
    for (const e of at.values()) if (e.o.group && e.o.type !== 'table') groups.set(e.o.group, [...(groups.get(e.o.group) || []), e]);
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const boxes = list.map(e => { const x = all(e.el, 'off')[0], s = all(e.el, 'ext').find(n => n.hasAttribute('cx')); return [+x.getAttribute('x'), +x.getAttribute('y'), +s.getAttribute('cx'), +s.getAttribute('cy')]; });
      const x = Math.min(...boxes.map(b => b[0])), y = Math.min(...boxes.map(b => b[1]));
      const cx = Math.max(...boxes.map(b => b[0] + b[2])) - x, cy = Math.max(...boxes.map(b => b[1] + b[3])) - y;
      const spid = String(++id);
      const g = new DOMParser().parseFromString(`<p:grpSp xmlns:p="${P}" xmlns:a="${A}"><p:nvGrpSpPr><p:cNvPr id="${spid}" name="Group ${id - 1}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/><a:chOff x="${x}" y="${y}"/><a:chExt cx="${cx}" cy="${cy}"/></a:xfrm></p:grpSpPr></p:grpSp>`, 'application/xml').documentElement;
      const grp = doc.importNode(g, true);
      list.at(-1).el.before(grp);
      for (const e of list) { grp.append(e.el); e.spid = spid; e.grouped = true; }
    }

    let xml = new XMLSerializer().serializeToString(doc);
    const clips = [];
    xml = xml.replace(/<p:pic>.*?<\/p:pic>/gs, pic => {
      const v = videos.find(x => pic.includes(`descr="${x.mark}"`));
      if (!v) return pic;
      const i = clips.length + 1, spid = /<p:cNvPr id="(\d+)"/.exec(pic)[1];
      const target = `../media/${files.get(v.media).split('/').pop()}`;
      rels = rels.replace('</Relationships>', `<Relationship Id="rIdVideo${i}" Type="${R}/video" Target="${target}"/><Relationship Id="rIdMedia${i}" Type="http://schemas.microsoft.com/office/2007/relationships/media" Target="${target}"/></Relationships>`);
      clips.push({ id: spid, o: v.o });
      return picXml(v, { id: spid, poster: /r:embed="([^"]+)"/.exec(pic)[1], rVideo: `rIdVideo${i}`, rMedia: `rIdMedia${i}`, xfrm: /<a:xfrm.*?<\/a:xfrm>/s.exec(pic)[0] });
    });

    const seen = new Set();
    const steps = slideSteps(slide).map(s => ({ ...s, items: s.items.map(it => ({ ...it, ...at.get(it.id), p: at.get(it.id)?.grouped ? null : it.p })).filter(it => { const key = `${it.spid}/${it.p}`; if (!it.spid || seen.has(key)) return false; return seen.add(key); }) })).filter(s => s.items.length);
    const texts = [...new Map(steps.flatMap(s => s.items).filter(it => it.el.localName === 'sp' && !it.grouped).map(it => [it.spid, { spid: it.spid, paras: it.p !== null, bg: it.p === null && (it.o.type === 'shape' || !!it.o.fill) }])).values()];
    const tr = TRANSITIONS[slide.transition];
    xml = xml.replace(/<\/p:sld>\s*$/, `${tr ? `<p:transition spd="med">${tr}</p:transition>` : ''}${steps.length || clips.length ? timingXml(steps, clips, texts) : ''}</p:sld>`);
    zip[path] = enc.encode(xml);
    zip[relPath] = enc.encode(rels);
    built.push(new Map([...at].map(([oid, e]) => [oid, { id: e.own, top: e.spid }])));
  });

  // Entries for parts that do not exist, and the wrong name for JPEG
  let types = read('[Content_Types].xml').replace(/<Override PartName="\/([^"]+)"[^>]*\/>/g, (m, p) => (zip[p] ? m : '')).replace('ContentType="image/jpg"', 'ContentType="image/jpeg"');
  for (const ext of new Set(videos.map(v => v.ext))) {
    if (!new RegExp(`Extension="${ext}"`, 'i').test(types)) types = types.replace(/<Default /, `<Default Extension="${ext}" ContentType="${VIDEO_MIME[ext]}"/><Default `);
  }
  zip['[Content_Types].xml'] = enc.encode(types);
  // A deck from a PowerPoint file goes back into that file
  if (!kept) return packPptx(zip, files, type);
  const whole = mergeKept(zip, deck, built, unzipSync, [...files.values()]) || zip;
  const named = Object.entries(whole).filter(([p]) => p.endsWith('.rels')).map(([, d]) => dec.decode(d)).join('');
  return packPptx(whole, new Map([...files].filter(([, p]) => named.includes(p.split('/').pop()))), type);
}
