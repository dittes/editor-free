// pptx-timing.js
// A slide's timeline in PowerPoint files: objects that appear on a click and videos.
// timingXml writes it, readAnims reads the entrance effects back (pptx-video.js reads
// the videos' part).

const PRESET = { appear: [1, 0], fly: [2, 4], fade: [10, 0], zoom: [23, 16] };
const OF_PRESET = { 1: 'appear', 2: 'fly', 10: 'fade', 23: 'zoom', 53: 'zoom', 42: 'fly', 47: 'fly', 22: 'fade', 9: 'fade' };

/**
 * steps: slideSteps() with a spid on each item; videos: [{id: spid, o}];
 * texts: [{spid, paras: bool, bg: bool}] shapes PowerPoint lists as text builds.
 */
export function timingXml(steps, videos, texts) {
  let n = 2;
  const build = new Set(texts.map(x => x.spid));
  const target = (spid, p = null) => `<p:tgtEl><p:spTgt spid="${spid}"${p === null ? '/>' : `><p:txEl><p:pRg st="${p}" end="${p}"/></p:txEl></p:spTgt>`}</p:tgtEl>`;
  const start = d => `<p:stCondLst><p:cond delay="${d}"/></p:stCondLst>`;

  const entrance = (it, node) => {
    const [id, sub] = PRESET[it.type] || PRESET.fade, tgt = target(it.spid, it.p);
    let x = `<p:par><p:cTn id="${++n}" presetID="${id}" presetClass="entr" presetSubtype="${sub}" fill="hold"${build.has(it.spid) ? ' grpId="0"' : ''} nodeType="${node}">${start(0)}<p:childTnLst>`
      + `<p:set><p:cBhvr><p:cTn id="${++n}" dur="1" fill="hold">${start(0)}</p:cTn>${tgt}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>`;
    const anim = (name, from, to) => `<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="${++n}" dur="500" fill="hold"/>${tgt}<p:attrNameLst><p:attrName>${name}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val>${from}</p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="${to}"/></p:val></p:tav></p:tavLst></p:anim>`;
    if (it.type === 'fade') x += `<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="${++n}" dur="500"/>${tgt}</p:cBhvr></p:animEffect>`;
    if (it.type === 'fly') x += anim('ppt_x', '<p:strVal val="#ppt_x"/>', '#ppt_x') + anim('ppt_y', '<p:strVal val="1+#ppt_h/2"/>', '#ppt_y');
    if (it.type === 'zoom') x += anim('ppt_w', '<p:fltVal val="0"/>', '#ppt_w') + anim('ppt_h', '<p:fltVal val="0"/>', '#ppt_h');
    return `${x}</p:childTnLst></p:cTn></p:par>`;
  };
  const media = ({ id, o }, cmd, node) => {
    const pause = cmd === 'togglePause', len = pause ? 1 : Math.max(1, Math.round(((o.end || o.dur || 1) - (o.start || 0)) * 1000));
    return `<p:par><p:cTn id="${++n}" presetID="${pause ? 2 : 1}" presetClass="mediacall" presetSubtype="0" fill="hold" nodeType="${node}">${start(0)}<p:childTnLst>`
      + `<p:cmd type="call" cmd="${cmd}"><p:cBhvr><p:cTn id="${++n}" dur="${len}" fill="hold"/>${target(id)}</p:cBhvr></p:cmd></p:childTnLst></p:cTn></p:par>`;
  };
  /** One click: groups of effects, each group starting `at` ms after the click. */
  const step = (cond, groups) => {
    let x = `<p:par><p:cTn id="${++n}" fill="hold"><p:stCondLst>${cond}</p:stCondLst><p:childTnLst>`;
    for (const g of groups) x += `<p:par><p:cTn id="${++n}" fill="hold">${start(g.at)}<p:childTnLst>${g.inner()}</p:childTnLst></p:cTn></p:par>`;
    return `${x}</p:childTnLst></p:cTn></p:par>`;
  };
  const CLICK = '<p:cond delay="indefinite"/>', AUTO = '<p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>';

  const auto = videos.filter(v => v.o.play === 'auto'), click = videos.filter(v => v.o.play !== 'auto');
  let main = '';
  const groupsOf = (s, lead) => [...new Set(s.items.map(i => i.at))].map((at, g) => ({ at, inner: () => s.items.filter(i => i.at === at).map((it, k) => entrance(it, k ? 'withEffect' : g ? 'afterEffect' : lead)).join('') }));
  const first = steps[0]?.auto ? steps[0] : null;
  if (auto.length || first) {
    const groups = first ? groupsOf(first, 'withEffect') : [];
    if (auto.length) {
      const zero = groups.find(g => !g.at), clips = () => auto.map(v => media(v, 'playFrom(0.0)', 'withEffect')).join('');
      if (zero) { const inner = zero.inner; zero.inner = () => inner() + clips(); } else groups.unshift({ at: 0, inner: clips });
    }
    main += step(AUTO, groups);
  }
  for (const s of steps) if (s !== first) main += step(CLICK, groupsOf(s, 'clickEffect'));
  for (const v of click) main += step(CLICK, [{ at: 0, inner: () => media(v, 'playFrom(0.0)', 'clickEffect') }]);

  let out = `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${main}</p:childTnLst></p:cTn>`
    + '<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>';
  for (const v of videos) out += `<p:video><p:cMediaNode vol="80000"${v.o.muted ? ' mute="1"' : ''}><p:cTn id="${++n}"${v.o.loop ? ' repeatCount="indefinite"' : ''} fill="hold" display="0"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn>${target(v.id)}</p:cMediaNode></p:video>`;
  // Clicking on a video pauses and continues it
  for (const v of videos) {
    const on = `<p:cond evt="onClick" delay="0">${target(v.id)}</p:cond>`;
    out += `<p:seq concurrent="1" nextAc="seek"><p:cTn id="${++n}" restart="whenNotActive" fill="hold" evtFilter="cancelBubble" nodeType="interactiveSeq"><p:stCondLst>${on}</p:stCondLst><p:endSync evt="end" delay="0"><p:rtn val="all"/></p:endSync><p:childTnLst>${step('<p:cond delay="0"/>', [{ at: 0, inner: () => media(v, 'togglePause', 'clickEffect') }])}</p:childTnLst></p:cTn><p:nextCondLst>${on}</p:nextCondLst></p:seq>`;
  }
  const builds = texts.length ? `<p:bldLst>${texts.map(x => `<p:bldP spid="${x.spid}" grpId="0"${x.paras ? ' build="p"' : ''}${x.bg ? ' animBg="1"' : ''}/>`).join('')}</p:bldLst>` : '';
  return `${out}</p:childTnLst></p:cTn></p:par></p:tnLst>${builds}</p:timing>`;
}

const all = (node, name) => (node ? [...node.getElementsByTagNameNS('*', name)] : []);

/** Entrance effects of a slide, put on the objects: ids maps a shape id to its object or a group's objects. */
export function readAnims(doc, ids) {
  let order = 0;
  for (const c of all(all(doc, 'timing')[0], 'cTn')) {
    if (c.getAttribute('presetClass') !== 'entr') continue;
    const tgt = all(c, 'spTgt')[0];
    const objs = [].concat(ids.get(tgt?.getAttribute('spid')) || []);
    const node = c.getAttribute('nodeType');
    let start = node === 'withEffect' ? 'with' : node === 'afterEffect' ? 'after' : 'click';
    const para = all(tgt, 'pRg').length > 0;
    objs.forEach(o => {
      if (o.anim) return; // the following paragraphs of the same text
      o.anim = { type: OF_PRESET[c.getAttribute('presetID')] || 'fade', start, by: para && o.paras ? 'para' : null, n: ++order };
      start = 'with';
    });
  }
}
