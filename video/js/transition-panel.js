// transition-panel.js
// The Transitions tab in the sidebar: samples of every transition, and the settings of
// the cut that is being edited (the one at the selected clip, else the nearest one).

import { state } from './store.js';
import { el, segmented, slider, field } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { TRANSITIONS, DIRECTIONS, DEFAULT_TRANSITION, compose, makeLayer } from './transitions.js';
import { drawBackdrop } from './backdrops.js';

const SW = 116, SH = 66;
let pics = null;
/** Two little landscapes to mix in the samples. */
function samples() {
  if (pics) return pics;
  const paint = (sky, sun, hill, x) => {
    const c = makeLayer(SW * 2, SH * 2), g = c.getContext('2d');
    g.scale(2, 2);
    drawBackdrop(g, { look: 'gradient', colors: sky }, SW, SH, 0);
    g.fillStyle = sun; g.beginPath(); g.arc(SW * x, SH * 0.42, 11, 0, 7); g.fill();
    g.fillStyle = hill; g.beginPath(); g.moveTo(0, SH); g.quadraticCurveTo(SW * 0.3, SH * 0.45, SW * 0.62, SH * 0.8); g.quadraticCurveTo(SW * 0.8, SH * 0.6, SW, SH * 0.72); g.lineTo(SW, SH); g.fill();
    return c;
  };
  return (pics = [paint(['#fdba74', '#f472b6'], '#fff7ed', '#7c2d5a', 0.7), paint(['#67e8f9', '#4f46e5'], '#fef9c3', '#1e3a5f', 0.3)]);
}

function sampleCard(tr, dir, on, onPick) {
  const canvas = el('canvas', { width: SW * 2, height: SH * 2 });
  const ctx = canvas.getContext('2d'), [a, b] = samples();
  const draw = p => { ctx.clearRect(0, 0, canvas.width, canvas.height); if (p <= 0) ctx.drawImage(a, 0, 0); else if (p >= 1) ctx.drawImage(b, 0, 0); else compose(ctx, { type: tr.id, dir }, a, b, p, canvas.width, canvas.height); };
  draw(tr.id === 'black' || tr.id === 'white' || tr.id === 'spin' ? 0.32 : 0.5);
  const card = el(`button.trans-card${on ? '.on' : ''}`, { 'aria-pressed': String(on), dataset: { trans: tr.id }, onclick: onPick }, canvas, el('span', t(tr.label)));
  let raf = 0;
  const stop = () => { cancelAnimationFrame(raf); raf = 0; draw(tr.id === 'black' || tr.id === 'white' || tr.id === 'spin' ? 0.32 : 0.5); };
  card.addEventListener('pointerenter', () => {
    if (raf || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t0 = performance.now();
    const loop = now => { if (!canvas.isConnected) return; const s = ((now - t0) / 1000) % 1.7; draw((s - 0.25) / 0.9); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
  });
  card.addEventListener('pointerleave', stop);
  return card;
}

/** The cut the panel works on: the second clip of the pair, or null. */
export function currentCut(doc, time) {
  const cuts = doc.cuts(), sel = state.selection && doc.clip(state.selection);
  if (!cuts.length) return null;
  if (sel) {
    if (cuts.includes(sel)) return sel;
    const next = doc.clipAfter(sel);
    if (cuts.includes(next)) return next;
  }
  return cuts.reduce((m, c) => (Math.abs(c.timelineStart - time) < Math.abs(m.timelineStart - time) ? c : m));
}

export function renderTransitions(view, { doc, player, actions }) {
  const c = currentCut(doc, player.time);
  if (!c) {
    view.replaceChildren(el('div.empty-note', el('div', { html: icon('transition', 30) }), el('p', t('No cuts yet.')), el('p.muted', t('A transition goes between two clips that touch on a video track. Add a second clip, or split one with S.'))));
    return;
  }
  const cur = doc.transitionInto(c), prev = doc.clipBefore(c), saved = { ...DEFAULT_TRANSITION, ...state.opts.transition };
  const set = patch => actions.setTransition(c.id, { type: cur?.type || saved.type, dir: cur?.dir || saved.dir || 'left', dur: c.transition?.dur || saved.dur, ...patch });
  const def = cur && TRANSITIONS.find(x => x.id === cur.type);
  const name = x => (x.kind === 'color' ? t(x.name) : x.name);
  const many = doc.cuts().length;
  view.replaceChildren(...[
    el('div.trans-where', el('span', { title: name(prev) }, name(prev)), el('i', { html: icon('chevronRight', 14) }), el('span', { title: name(c) }, name(c))),
    el('div.trans-grid',
      el(`button.trans-card${cur ? '' : '.on'}`, { 'aria-pressed': String(!cur), dataset: { trans: 'none' }, onclick: () => actions.setTransition(c.id, null) }, el('span.trans-none', { html: icon('close', 20) }), el('span', t('None'))),
      ...TRANSITIONS.map(x => sampleCard(x, cur?.dir || 'left', cur?.type === x.id, () => set({ type: x.id })))),
    cur ? el('div.trans-set',
      def?.dir ? field('Direction', segmented(DIRECTIONS.map(([k, l]) => [k, l, { left: 'chevronLeft', right: 'chevronRight', up: 'chevronUp', down: 'chevronDown' }[k]]), cur.dir || 'left', v => set({ dir: v }))) : null,
      field('Duration', slider(0.1, 3, 0.1, c.transition.dur, (v, final) => { if (final) set({ dur: v }); }, v => `${v.toFixed(1)} s`)),
      el('div.row.wrap',
        el('button.btn.sm', { onclick: () => actions.playCut(c.id) }, el('span', { html: icon('play', 13) }), t('Play')),
        many > 1 ? el('button.btn.sm', { onclick: () => actions.transitionEverywhere(c.id) }, t('Use for all {n} cuts', { n: many })) : null)) : null,
    el('p.side-hint', t('The first clip runs on under the transition. If it has no footage left, its last picture is held. The video keeps its length.')),
  ].filter(Boolean));
}
