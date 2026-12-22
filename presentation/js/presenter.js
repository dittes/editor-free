// presenter.js
// Full-screen slideshow with transitions, keyboard / click / swipe control,
// black and white screens, and a presenter view with notes, next slide and timer.

import { state } from './store.js';
import { el } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { slideElement } from './render.js';
import { mediaUrl } from './media.js';
import { createPlayer, playerOptions, isPlayerKey, PLAYER_CSS } from './player.js';

let current = null;

export const playerLabels = () => ({ play: t('Play'), pause: t('Pause'), mute: t('Mute'), unmute: t('Unmute'), seek: t('Position') });

export function addPlayerStyles() {
  if (document.getElementById('vpStyles')) return;
  document.head.append(el('style', { id: 'vpStyles' }, PLAYER_CSS));
}

export function isPresenting() { return !!current; }

export function present(doc, { from = 0, presenterView = false } = {}) {
  if (current) current.close();
  const slides = doc.slides.filter(s => !s.hidden);
  if (!slides.length) return;
  const startSlide = doc.slides[from];
  let i = Math.max(0, slides.indexOf(startSlide?.hidden ? slides.find(s => doc.slides.indexOf(s) > from) || slides[0] : startSlide));
  if (i < 0) i = 0;

  const root = el('div.presenter', { tabindex: -1 });
  const stage = el('div.pr-stage');
  const main = el('div.pr-main', stage);
  const blank = el('div.pr-blank');
  const bar = el('div.pr-progress', el('div.pr-progress-fill'));
  const counter = el('span.pr-count');
  const ctrl = el('div.pr-ctrl',
    el('button.pr-btn', { 'aria-label': t('Previous slide'), 'data-tip': 'Previous slide', html: icon('chevronLeft', 20), onclick: e => { e.stopPropagation(); go(i - 1); } }),
    counter,
    el('button.pr-btn', { 'aria-label': t('Next slide'), 'data-tip': 'Next slide', html: icon('chevronRight', 20), onclick: e => { e.stopPropagation(); next(); } }),
    el('span.pr-sep'),
    el('button.pr-btn', { 'aria-label': t('Presenter view'), 'data-tip': 'Presenter view (S)', html: icon('note', 18), onclick: e => { e.stopPropagation(); togglePV(); } }),
    el('button.pr-btn', { 'aria-label': t('End show'), 'data-tip': 'End show (Esc)', html: icon('close', 18), onclick: e => { e.stopPropagation(); close(); } }));

  // Presenter view side panel
  const pvNext = el('div.pv-next');
  const pvNotes = el('div.pv-notes');
  const pvTimer = el('span.pv-timer', '00:00');
  const pvClock = el('span.pv-clock');
  const pv = el('aside.pv',
    el('div.pv-row', el('div.pv-times', pvTimer, pvClock), el('button.pr-btn', { 'aria-label': t('Reset timer'), 'data-tip': 'Reset timer', html: icon('undo', 16), onclick: e => { e.stopPropagation(); t0 = Date.now(); tick(); } })),
    el('div.pv-label', t('Next slide')), pvNext,
    el('div.pv-label', t('Speaker notes')), pvNotes);

  root.append(main, pv, blank, bar, ctrl);
  document.body.append(root);
  root.classList.toggle('pv-on', presenterView);

  let t0 = Date.now();
  const tick = () => {
    const s = Math.floor((Date.now() - t0) / 1000);
    pvTimer.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    pvClock.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };
  const timer = setInterval(tick, 1000);
  tick();

  const size = doc.size;
  const fitWidth = () => {
    const r = main.getBoundingClientRect();
    return Math.max(50, Math.min(r.width, r.height * size.w / size.h));
  };

  // Videos of the slide on screen
  let players = [], playersFor = null;
  const stopVideos = () => { players.forEach(p => p.destroy()); players = []; playersFor = null; };
  function mountVideos(slide, node) {
    const same = playersFor === slide.id;
    if (!same) stopVideos();
    for (const o of slide.objects) {
      if (o.type !== 'video' || !o.playable || !mediaUrl(o.media)) continue;
      const box = node.querySelector(`.sobj[data-id="${CSS.escape(o.id)}"]`);
      const old = same && players.find(p => p.id === o.id);
      // The slide was only redrawn (window size, presenter view): keep the running video
      if (old) { box.replaceWith(old.box); if (old.wanted) old.play(); continue; }
      const p = createPlayer(box, playerOptions(o), mediaUrl(o.media), playerLabels());
      p.id = o.id;
      players.push(p);
      if (p.auto) p.play();
    }
    playersFor = slide.id;
  }
  /** Next click: start the slide's next waiting video first, as PowerPoint does. */
  function next() {
    const p = blank.className === 'pr-blank' && !ended && players.find(x => !x.auto && !x.started);
    if (p) p.play(); else go(i + 1);
  }
  /** A black or white screen holds the videos; coming back continues them. */
  let held = [];
  function setBlank(color) {
    const on = color && !blank.classList.contains(color);
    blank.className = on ? `pr-blank on ${color}` : 'pr-blank';
    if (on) { if (!held.length) held = players.filter(p => p.wanted); held.forEach(p => p.pause()); }
    else { held.filter(p => players.includes(p)).forEach(p => p.play()); held = []; }
  }

  let layer = null;
  function show(idx, dir = 1, animate = true) {
    const slide = slides[idx];
    const w = fitWidth();
    const node = el('div.pr-layer', slideElement(slide, doc, w));
    const tr = animate ? (slide.transition || 'none') : 'none';
    const old = layer;
    layer = node;
    stage.style.width = `${w}px`;
    stage.style.height = `${w * size.h / size.w}px`;
    stage.append(node);
    mountVideos(slide, node);
    if (tr !== 'none' && old && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      node.classList.add(`in-${tr}`, dir < 0 ? 'back' : 'fwd');
      old.classList.add(`out-${tr}`, dir < 0 ? 'back' : 'fwd');
      requestAnimationFrame(() => requestAnimationFrame(() => { node.classList.add('run'); old.classList.add('run'); }));
      setTimeout(() => old.remove(), 520);
    } else old?.remove();
    counter.textContent = `${idx + 1} / ${slides.length}`;
    bar.firstChild.style.width = `${((idx + 1) / slides.length) * 100}%`;
    // presenter view
    const after = slides[idx + 1];
    pvNext.replaceChildren(after ? slideElement(after, doc, Math.max(120, pvNext.clientWidth || 280)) : el('div.pv-end', t('End of slideshow')));
    pvNotes.textContent = slide.notes || t('No notes for this slide.');
    root.dataset.slide = String(idx + 1);
  }

  let ended = false;
  function go(n) {
    if (blank.className !== 'pr-blank') { setBlank(null); return; }
    if (n >= slides.length) {
      if (state.opts.present.loop) n = 0;
      else if (!ended) { ended = true; stopVideos(); layer?.remove(); layer = null; stage.append(el('div.pr-layer.pr-end', t('End of slideshow. Click to exit.'))); return; }
      else return close();
    }
    if (ended) { ended = false; stage.replaceChildren(); layer = null; if (n >= slides.length) n = slides.length - 1; }
    if (n < 0) n = 0;
    const dir = n >= i ? 1 : -1;
    const changed = n !== i;
    i = n;
    show(i, dir, changed);
  }

  function togglePV() {
    root.classList.toggle('pv-on');
    requestAnimationFrame(() => { stage.replaceChildren(); layer = null; show(i, 1, false); });
  }

  let typed = '';
  function onKey(e) {
    const k = e.key;
    if (isPlayerKey(e)) return;
    if (/^\d$/.test(k)) { typed += k; return; }
    if (k === 'Enter' && typed) { go(+typed - 1); typed = ''; e.preventDefault(); return; }
    typed = '';
    const fwd = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n', 'N'];
    const prev = ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'];
    if (fwd.includes(k)) { e.preventDefault(); next(); }
    else if (prev.includes(k)) { e.preventDefault(); go(i - 1); }
    else if (k === 'Home') { e.preventDefault(); go(0); }
    else if (k === 'End') { e.preventDefault(); go(slides.length - 1); }
    else if (k === 'Escape') { e.preventDefault(); close(); }
    else if (k === 'b' || k === 'B' || k === '.') setBlank('black');
    else if (k === 'w' || k === 'W' || k === ',') setBlank('white');
    else if (k === 'k' || k === 'K') (players.find(p => p.wanted) || players.find(p => !p.started) || players[0])?.toggle();
    else if (k === 's' || k === 'S') togglePV();
    else if (k === 'f' || k === 'F') { if (!document.fullscreenElement) root.requestFullscreen?.().catch(() => {}); }
    else return;
    e.stopPropagation();
  }

  // Click: next; right click: previous; swipe on touch screens
  let sx = null, sy = null, st = 0;
  main.addEventListener('pointerdown', e => { if (e.target.closest('.vp-bar')) return; sx = e.clientX; sy = e.clientY; st = Date.now(); });
  main.addEventListener('pointerup', e => {
    if (sx === null) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    sx = null;
    if (e.button === 2) return;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) && Date.now() - st < 800) { go(dx < 0 ? i + 1 : i - 1); return; }
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8 && !e.target.closest('.vp')) next(); // a click on a video plays or pauses it
  });
  blank.addEventListener('click', () => setBlank(null));
  root.addEventListener('contextmenu', e => { e.preventDefault(); go(i - 1); });

  // Hide the cursor and controls while idle
  let idle = 0;
  const wake = () => { root.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => root.classList.add('idle'), 2200); };
  root.addEventListener('pointermove', wake);
  wake();

  const onResize = () => { stage.replaceChildren(); layer = null; if (!ended) show(i, 1, false); };
  addEventListener('resize', onResize);
  document.addEventListener('keydown', onKey, true);
  const onFs = () => { if (!document.fullscreenElement && fsEntered) close(); if (document.fullscreenElement) fsEntered = true; };
  let fsEntered = false;
  document.addEventListener('fullscreenchange', onFs);

  function close() {
    if (!current) return;
    current = null;
    stopVideos();
    clearInterval(timer);
    clearTimeout(idle);
    removeEventListener('resize', onResize);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('fullscreenchange', onFs);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    root.remove();
    // Return to the slide we stopped on
    const s = slides[Math.min(i, slides.length - 1)];
    if (s && doc.slideById(s.id)) doc.goto(s.id);
  }

  addPlayerStyles();
  current = { close, go, next, root, get index() { return i; }, get players() { return players; } };
  root.requestFullscreen?.().catch(() => {});
  root.focus({ preventScroll: true });
  requestAnimationFrame(() => show(i, 1, false));
  return current;
}

export function stopPresenting() { current?.close(); }
export function presenterState() { return current; }
