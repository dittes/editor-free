// anim.js
// "Appear on click": the order in which a slide's objects (or the paragraphs of a
// text) come in, and the code that plays it. createSteps is copied into the HTML
// slideshow as text, so it must not use anything from outside itself.
//
// obj.anim = { type: 'appear'|'fade'|'fly'|'zoom', start: 'click'|'with'|'after', by: null|'para', n: order }

export const EFFECTS = [['none', 'None'], ['appear', 'Appear'], ['fade', 'Fade in'], ['fly', 'Fly in'], ['zoom', 'Zoom in']];
export const STARTS = [['click', 'On click'], ['with', 'With previous'], ['after', 'After previous']];

/** Objects with an effect, in playing order. */
export const animated = slide => slide.objects.filter(o => o.anim).map((o, z) => [o, z]).sort((a, b) => (a[0].anim.n || 0) - (b[0].anim.n || 0) || a[1] - b[1]).map(x => x[0]);
export const nextOrder = slide => Math.max(0, ...slide.objects.map(o => o.anim?.n || 0)) + 1;

/**
 * The slide's clicks: [{auto, items: [{id, p, type, at}]}]. p is a paragraph number or null,
 * at the start in ms after the click. The first entry plays by itself when auto is set.
 */
export function slideSteps(slide) {
  const steps = [];
  let end = 0;
  const add = (id, p, type, start) => {
    if (start === 'click' || !steps.length) { steps.push({ auto: start !== 'click', items: [] }); end = 0; }
    const step = steps.at(-1), last = step.items.at(-1);
    const at = start === 'after' ? end : last?.at || 0;
    step.items.push({ id, p, type, at });
    end = Math.max(end, at + (type === 'appear' ? 0 : 500));
  };
  for (const o of animated(slide)) {
    const { type, start = 'click', by } = o.anim;
    if (by !== 'para' || !o.paras) { add(o.id, null, type, start); continue; }
    let first = true;
    o.paras.forEach((p, i) => { if (p.runs.some(r => r.t.trim())) { add(o.id, i, type, first ? start : start === 'click' ? 'click' : 'after'); first = false; } });
  }
  return steps;
}

/** Plays the steps on a drawn slide. {left(), next(), back(), start()} */
export function createSteps(root, steps, still) {
  let at = 0;
  const boxes = {};
  root.querySelectorAll('.sobj').forEach(b => { boxes[b.dataset.id] = b; });
  const node = it => { const b = boxes[it.id]; return b && it.p !== null ? b.querySelectorAll('.tx [data-p]')[it.p] : b; };
  const hide = (step, on) => step.items.forEach(it => { const n = node(it); if (n) n.style.visibility = on ? 'hidden' : ''; });
  steps.forEach(s => hide(s, true));
  const total = steps.length;
  function play(step) {
    step.items.forEach(it => {
      const n = node(it);
      if (!n) return;
      const show = () => { n.style.visibility = ''; };
      if (still) return show();
      const from = { fade: { opacity: 0 }, fly: { translate: '0 720px' }, zoom: { scale: 0 }, appear: {} }[it.type] || {};
      const to = { fade: { opacity: n.style.opacity || 1 }, fly: { translate: '0 0' }, zoom: { scale: 1 }, appear: {} }[it.type] || {};
      const run = () => { if (!n.isConnected || !it.on) return; show(); if (it.type !== 'appear') n.animate([from, to], { duration: 500, easing: it.type === 'fade' ? 'ease' : 'cubic-bezier(.2,.8,.2,1)' }); };
      it.on = true;
      if (it.at) setTimeout(run, it.at); else run();
    });
  }
  return {
    total,
    left: () => total - at,
    next() { if (at >= steps.length) return false; play(steps[at++]); return true; },
    /** Takes the last click back; false when there is none. */
    back() { if (!at || (at === 1 && steps[0].auto)) return false; const s = steps[--at]; s.items.forEach(it => { it.on = false; }); hide(s, true); return true; },
    /** The first n clicks without movement. */
    skip(n) { while (at < n && at < steps.length) { const s = steps[at++]; s.items.forEach(it => { it.on = true; }); hide(s, false); } },
    start() { if (steps[0] && steps[0].auto && !at) play(steps[at++]); },
    all() { steps.forEach(s => { s.items.forEach(it => { it.on = true; }); hide(s, false); }); at = steps.length; },
    reset() { at = 0; steps.forEach(s => { s.items.forEach(it => { it.on = false; }); hide(s, true); }); },
  };
}
