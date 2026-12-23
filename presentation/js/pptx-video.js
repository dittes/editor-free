// pptx-video.js
// Videos in PowerPoint files. PptxGenJS writes the deck with each video's preview
// picture; embedVideos then swaps in the video itself with its trim, crop, frame and
// playback settings, the way PowerPoint 2010 and later store them. videoTiming reads
// those playback settings back.

import { fflate } from './lib.js';
import { videoRect, VIDEO_MIME } from './media.js';

const EMU = 914400;
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\x00-\x1f]/g, ' ');

// ─── Reading ──────────────────────────────────────────────────────────────────

const all = (node, name) => (node ? [...node.getElementsByTagNameNS('*', name)] : []);

/** {play, loop, muted} of the video with this shape id. */
export function videoTiming(doc, id) {
  const targets = node => all(node, 'spTgt').some(n => n.getAttribute('spid') === id);
  const timing = all(doc, 'timing')[0];
  const node = all(timing, 'cMediaNode').find(targets);
  const out = { play: 'click', loop: false, muted: ['1', 'true'].includes(node?.getAttribute('mute')) };
  out.loop = all(node, 'cTn')[0]?.getAttribute('repeatCount') === 'indefinite';
  const cmd = all(timing, 'cmd').find(n => /^play/.test(n.getAttribute('cmd') || '') && targets(n));
  let effect = null;
  for (let n = cmd; n && n !== timing; n = n.parentElement) {
    if (n.localName !== 'cTn') continue;
    if (!effect && n.hasAttribute('presetClass')) effect = n.getAttribute('nodeType');
    // Starts with the slide when its step begins together with the main sequence
    const begins = [...n.children].find(c => c.localName === 'stCondLst');
    if ([...(begins?.children || [])].some(c => c.getAttribute('evt') === 'onBegin') && effect !== 'clickEffect') out.play = 'auto';
  }
  return out;
}

// ─── Writing ──────────────────────────────────────────────────────────────────

function picXml({ o, media, W, H, stroke }, { id, poster, rVideo, rMedia, xfrm }) {
  const r = videoRect(o, W, H);
  const share = v => Math.round(Math.max(0, v) * 100000);
  let crop = '', box = xfrm;
  if (o.fit === 'contain') {
    // PowerPoint has no letterbox: the frame becomes as large as the visible video
    const e = v => Math.round(v * EMU);
    const [, x, y] = /<a:off x="(-?\d+)" y="(-?\d+)"/.exec(xfrm);
    box = xfrm.replace(/<a:off [^>]*>/, `<a:off x="${+x + e(r.x)}" y="${+y + e(r.y)}"/>`).replace(/<a:ext [^>]*>/, `<a:ext cx="${e(r.w)}" cy="${e(r.h)}"/>`);
  } else {
    const l = share(-r.x / r.w), t = share(-r.y / r.h), rr = share((r.x + r.w - W) / r.w), b = share((r.y + r.h - H) / r.h);
    if (l || t || rr || b) crop = `<a:srcRect l="${l}" t="${t}" r="${rr}" b="${b}"/>`;
  }
  const ms = v => Math.round(v * 1000);
  const st = ms(o.start || 0), end = ms(o.playable ? (o.end ? o.dur - o.end : 0) : o.tail || 0);
  const trim = st || end ? `<p14:trim${st ? ` st="${st}"` : ''}${end ? ` end="${end}"` : ''}/>` : '';
  const geom = o.radius ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.round(o.radius * 50000)}"/></a:avLst></a:prstGeom>` : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
  const line = stroke ? `<a:ln w="${Math.round(stroke.pt * 12700)}"><a:solidFill><a:srgbClr val="${stroke.color}"/></a:solidFill></a:ln>` : '';
  const shadow = o.shadow ? '<a:effectLst><a:outerShdw blurRad="101600" dist="50800" dir="5400000" algn="tl" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="25000"/></a:srgbClr></a:outerShdw></a:effectLst>' : '';
  const name = esc(o.name || media.name);
  return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${name}" descr="${name}"><a:hlinkClick r:id="" action="ppaction://media"/></p:cNvPr><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>`
    + `<p:nvPr><a:videoFile r:link="${rVideo}"/><p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}"><p14:media xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" r:embed="${rMedia}">${trim}</p14:media></p:ext></p:extLst></p:nvPr></p:nvPicPr>`
    + `<p:blipFill><a:blip r:embed="${poster}"/>${crop}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${box}${geom}${line}${shadow}</p:spPr></p:pic>`;
}

/** The slide's timeline: videos that start by themselves, then one click step per remaining video. */
function timingXml(list) {
  let n = 2;
  const target = id => `<p:tgtEl><p:spTgt spid="${id}"/></p:tgtEl>`;
  const effect = ({ id, o }, cmd, node) => {
    const len = cmd === 'togglePause' ? 1 : Math.max(1, Math.round(((o.end || o.dur || 1) - (o.start || 0)) * 1000));
    return `<p:par><p:cTn id="${++n}" presetID="${cmd === 'togglePause' ? 2 : 1}" presetClass="mediacall" presetSubtype="0" fill="hold" nodeType="${node}"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>`
      + `<p:cmd type="call" cmd="${cmd}"><p:cBhvr><p:cTn id="${++n}" dur="${len}" fill="hold"/>${target(id)}</p:cBhvr></p:cmd></p:childTnLst></p:cTn></p:par>`;
  };
  const step = (cond, inner) => {
    const a = ++n, b = ++n;
    return `<p:par><p:cTn id="${a}" fill="hold"><p:stCondLst>${cond}</p:stCondLst><p:childTnLst><p:par><p:cTn id="${b}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>${inner()}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`;
  };
  const auto = list.filter(v => v.o.play === 'auto'), click = list.filter(v => v.o.play !== 'auto');
  let main = '';
  if (auto.length) main += step('<p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>', () => auto.map(v => effect(v, 'playFrom(0.0)', 'withEffect')).join(''));
  for (const v of click) main += step('<p:cond delay="indefinite"/>', () => effect(v, 'playFrom(0.0)', 'clickEffect'));
  let out = `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${main}</p:childTnLst></p:cTn>`
    + '<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>';
  for (const v of list) out += `<p:video><p:cMediaNode vol="80000"${v.o.muted ? ' mute="1"' : ''}><p:cTn id="${++n}"${v.o.loop ? ' repeatCount="indefinite"' : ''} fill="hold" display="0"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn>${target(v.id)}</p:cMediaNode></p:video>`;
  // Clicking on a video pauses and continues it
  for (const v of list) {
    const on = `<p:cond evt="onClick" delay="0">${target(v.id)}</p:cond>`;
    out += `<p:seq concurrent="1" nextAc="seek"><p:cTn id="${++n}" restart="whenNotActive" fill="hold" evtFilter="cancelBubble" nodeType="interactiveSeq"><p:stCondLst>${on}</p:stCondLst><p:endSync evt="end" delay="0"><p:rtn val="all"/></p:endSync><p:childTnLst>${step('<p:cond delay="0"/>', () => effect(v, 'togglePause', 'clickEffect'))}</p:childTnLst></p:cTn><p:nextCondLst>${on}</p:nextCondLst></p:seq>`;
  }
  return `${out}</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;
}

/** Turns the marked pictures in a written .pptx into videos. Returns the new file. */
export async function embedVideos(bytes, videos, type) {
  const { unzipSync, deflateSync } = await fflate();
  const zip = unzipSync(bytes);
  const enc = new TextEncoder(), dec = new TextDecoder();
  const files = new Map(); // media object → path in the package
  for (const v of videos) if (!files.has(v.media)) files.set(v.media, `ppt/media/video${files.size + 1}.${v.ext}`);

  for (const path of Object.keys(zip).filter(p => /^ppt\/slides\/slide\d+\.xml$/.test(p))) {
    let xml = dec.decode(zip[path]);
    if (!xml.includes('ef-video-')) continue;
    const relPath = path.replace('slides/', 'slides/_rels/') + '.rels';
    let rels = '';
    const here = [];
    xml = xml.replace(/<p:pic>.*?<\/p:pic>/gs, pic => {
      const v = videos.find(x => pic.includes(`descr="${x.mark}"`));
      if (!v) return pic;
      const k = here.length + 1, id = /<p:cNvPr id="(\d+)"/.exec(pic)[1];
      const target = `../media/${files.get(v.media).split('/').pop()}`;
      rels += `<Relationship Id="rIdVideo${k}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/video" Target="${target}"/><Relationship Id="rIdMedia${k}" Type="http://schemas.microsoft.com/office/2007/relationships/media" Target="${target}"/>`;
      here.push({ id, o: v.o });
      return picXml(v, { id, poster: /r:embed="([^"]+)"/.exec(pic)[1], rVideo: `rIdVideo${k}`, rMedia: `rIdMedia${k}`, xfrm: /<a:xfrm.*?<\/a:xfrm>/s.exec(pic)[0] });
    });
    xml = xml.replace('</p:sld>', `${timingXml(here)}</p:sld>`);
    zip[path] = enc.encode(xml);
    zip[relPath] = enc.encode(dec.decode(zip[relPath]).replace('</Relationships>', `${rels}</Relationships>`));
  }

  let types = dec.decode(zip['[Content_Types].xml']);
  for (const ext of new Set(videos.map(v => v.ext))) {
    if (!new RegExp(`Extension="${ext}"`, 'i').test(types)) types = types.replace(/<Default /, `<Default Extension="${ext}" ContentType="${VIDEO_MIME[ext]}"/><Default `);
  }
  zip['[Content_Types].xml'] = enc.encode(types);

  const entries = Object.entries(zip).filter(([n]) => !n.endsWith('/')).map(([name, data]) => {
    const packed = /\.(png|jpe?g|gif)$/i.test(name) ? null : deflateSync(data, { level: 6 });
    return { name, crc: crcOf(data), size: data.length, body: packed || data, method: packed ? 8 : 0 };
  });
  for (const [media, name] of files) entries.push({ name, crc: await crcOfBlob(media.blob), size: media.blob.size, body: media.blob, method: 0 });
  return zipBlob(entries, type);
}

// ─── Zip ──────────────────────────────────────────────────────────────────────
// Written here instead of with fflate so a large video goes from its Blob into the
// file without a second copy in memory.

const CRC = new Uint32Array(256).map((_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crcOf(bytes, crc = 0) {
  let c = ~crc;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}
async function crcOfBlob(blob) {
  let crc = 0;
  const STEP = 8 * 1024 * 1024;
  for (let at = 0; at < blob.size; at += STEP) crc = crcOf(new Uint8Array(await blob.slice(at, at + STEP).arrayBuffer()), crc);
  return crc;
}

function zipBlob(entries, type) {
  const parts = [], central = [];
  let offset = 0;
  for (const e of entries) {
    const name = new TextEncoder().encode(e.name);
    const packed = e.body.size ?? e.body.length;
    // Fields shared by the local and the central header: version … name length, extra length
    const fields = new DataView(new ArrayBuffer(26));
    [[0, 20], [2, 0x800], [4, e.method], [6, 0], [8, 0x21]].forEach(([at, v]) => fields.setUint16(at, v, true));
    [[10, e.crc], [14, packed], [18, e.size]].forEach(([at, v]) => fields.setUint32(at, v, true));
    fields.setUint16(22, name.length, true);
    parts.push(new Uint8Array([0x50, 0x4b, 3, 4]), fields.buffer, name, e.body);
    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, offset, true);
    central.push(new Uint8Array([0x50, 0x4b, 1, 2, 20, 0]), fields.buffer, tail.buffer, name);
    offset += 30 + name.length + packed;
  }
  const size = central.reduce((n, p) => n + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type });
}
