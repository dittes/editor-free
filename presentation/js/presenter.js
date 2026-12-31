// presenter.js
// Full-screen slideshow with transitions, objects that appear on a click, keyboard /
// click / swipe control, black and white screens, a laser pointer and pen, an overview
// of all slides, and a presenter view with notes, next slide and timer, in the
// slideshow itself or in a window of its own for the second screen.

import { state, emit } from './store.js';
import { el } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { slideElement } from './render.js';
import { mediaUrl } from './media.js';
import { slideSteps, createSteps } from './anim.js';
import { createPen } from './pen.js';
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
  let laserBtn, penBtn;
  const inks = el('span.pr-inks', ...['#ef4444', '#facc15', '#22c55e', '#3b82f6'].map((c, k) => el(`button.pr-ink${k ? '' : '.on'}`, { 'aria-label': `${t('Pen')} ${k + 1}`, style: { background: c }, onclick: e => {
    e.stopPropagation(); pen.color = c;
    inks.querySelectorAll('.pr-ink').forEach(n => n.classList.toggle('on', n === e.currentTarget));
  } })));
  const ctrl = el('div.pr-ctrl',
    el('button.pr-btn', { 'aria-label': t('Previous slide'), 'data-tip': 'Previous slide', html: icon('chevronLeft', 20), onclick: e => { e.stopPropagation(); prev(); } }),
    counter,
    el('button.pr-btn', { 'aria-label': t('Next slide'), 'data-tip': 'Next slide', html: icon('chevronRight', 20), onclick: e => { e.stopPropagation(); next(); } }),
    el('span.pr-sep'),
    el('button.pr-btn', { 'aria-label': t('All slides'), 'data-tip': 'All slides (G)', html: icon('grid', 18), onclick: e => { e.stopPropagation(); toggleGrid(); } }),
    laserBtn = el('button.pr-btn', { 'aria-label': t('Laser pointer'), 'data-tip': 'Laser pointer (L)', html: icon('laser', 18), onclick: e => { e.stopPropagation(); setPen('laser'); } }),
    penBtn = el('button.pr-btn', { 'aria-label': t('Pen'), 'data-tip': 'Pen (D), remove drawings (C)', html: icon('pen', 18), onclick: e => { e.stopPropagation(); setPen('pen'); } }),
    inks,
    el('span.pr-sep'),
    el('button.pr-btn', { 'aria-label': t('Presenter view'), 'data-tip': 'Presenter view (S)', html: icon('note', 18), onclick: e => { e.stopPropagation(); togglePV(); } }),
    el('button.pr-btn', { 'aria-label': t('End show'), 'data-tip': 'End show (Esc)', html: icon('close', 18), onclick: e => { e.stopPropagation(); close(); } }));

  // Presenter view side panel
  const pvNext = el('div.pv-next');
  const pvNotes = el('div.pv-notes');
  const pvTimer = el('span.pv-timer', '00:00');
  const pvClock = el('span.pv-clock');
  const pvNow = el('div.pv-now');
  const popBtn = el('button.pr-btn.pv-pop', { 'aria-label': t('Notes in their own window'), 'data-tip': 'Notes in their own window, for a second screen', html: icon('external', 16), onclick: e => { e.stopPropagation(); openWindow(); } });
  const pv = el('aside.pv',
    el('div.pv-row', el('div.pv-times', pvTimer, pvClock), popBtn, el('button.pr-btn', { 'aria-label': t('Reset timer'), 'data-tip': 'Reset timer', html: icon('undo', 16), onclick: e => { e.stopPropagation(); t0 = Date.now(); tick(); } })),
    pvNow,
    el('div.pv-block', el('div.pv-label', t('Next slide')), pvNext),
    el('div.pv-block.pv-text', el('div.pv-label', t('Speaker notes')), pvNotes));

  const pen = createPen(main);
  const gridView = el('div.pr-grid', { onclick: e => e.stopPropagation() });
  root.append(main, pv, blank, bar, ctrl, gridView, el('div.pr-hint', t('Click the slide for full screen')));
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
  // Objects that appear on a click
  let steps = null;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Next click: the next object, then the slide's next waiting video, then the next slide, as PowerPoint does. */
  function next() {
    if (blank.className === 'pr-blank' && !ended && steps?.next()) { count(); return; }
    const p = blank.className === 'pr-blank' && !ended && players.find(x => !x.auto && !x.started);
    if (p) p.play(); else go(i + 1);
  }
  /** One click back. A slide reached backwards shows everything it has. */
  function prev() {
    if (blank.className === 'pr-blank' && !ended && steps?.back()) { count(); return; }
    go(i - 1, true);
  }
  function count() { root.dataset.left = String(steps?.left() ?? 0); }
  /** A black or white screen holds the videos; coming back continues them. */
  let held = [];
  function setBlank(color) {
    const on = color && !blank.classList.contains(color);
    blank.className = on ? `pr-blank on ${color}` : 'pr-blank';
    if (on) { if (!held.length) held = players.filter(p => p.wanted); held.forEach(p => p.pause()); }
    else { held.filter(p => players.includes(p)).forEach(p => p.play()); held = []; }
  }

  let layer = null;
  /** how: 'new' plays from the first click, 'all' shows everything, 'keep' redraws at the same click. */
  function show(idx, dir = 1, animate = true, how = 'new') {
    const slide = slides[idx];
    const list = slideSteps(slide), done = how === 'keep' && steps ? steps.total - steps.left() : 0;
    const w = fitWidth();
    const node = el('div.pr-layer', slideElement(slide, doc, w));
    const tr = animate ? (slide.transition || 'none') : 'none';
    const old = layer;
    layer = node;
    stage.style.width = `${w}px`;
    stage.style.height = `${w * size.h / size.w}px`;
    stage.append(node);
    steps = createSteps(node, list, still);
    if (how === 'all') steps.all(); else { steps.skip(done); steps.start(); }
    count();
    pen.show(slide.id, w, w * size.h / size.w);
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
    if (popup) pvNow.replaceChildren(slideElement(slide, doc, Math.max(160, pvNow.clientWidth || 480)));
    pvNotes.textContent = slide.notes || t('No notes for this slide.');
    root.dataset.slide = String(idx + 1);
  }

  let ended = false;
  function go(n, back = false) {
    if (blank.className !== 'pr-blank') { setBlank(null); return; }
    if (n >= slides.length) {
      if (state.opts.present.loop) n = 0;
      else if (!ended) { ended = true; stopVideos(); pen.show(null); layer?.remove(); layer = null; stage.append(el('div.pr-layer.pr-end', t('End of slideshow. Click to exit.'))); return; }
      else return close();
    }
    if (ended) { ended = false; stage.replaceChildren(); layer = null; if (n >= slides.length) n = slides.length - 1; }
    if (n < 0) n = 0;
    const dir = n >= i ? 1 : -1;
    const changed = n !== i;
    i = n;
    show(i, dir, changed, back ? 'all' : 'new');
  }

  function togglePV() {
    root.classList.toggle('pv-on');
    requestAnimationFrame(redraw);
  }
  const redraw = () => { if (!ended && current) { stage.replaceChildren(); layer = null; show(i, 1, false, 'keep'); } };

  function setPen(mode) {
    pen.mode = pen.mode === mode ? null : mode;
    laserBtn.classList.toggle('on', pen.mode === 'laser');
    penBtn.classList.toggle('on', pen.mode === 'pen');
    root.classList.toggle('drawing', pen.mode === 'pen');
    root.classList.toggle('pointing', pen.mode === 'laser');
  }

  /** All slides at a glance; a click goes there. */
  function toggleGrid(on = !root.classList.contains('grid-on')) {
    root.classList.toggle('grid-on', on);
    if (!on) { gridView.replaceChildren(); return; }
    gridView.replaceChildren(...slides.map((s, k) => el(`button.pr-cell${k === i ? '.on' : ''}`, { 'aria-label': `${t('Slide')} ${k + 1}`, onclick: () => { toggleGrid(false); if (k !== i || ended) go(k); } }, slideElement(s, doc, 236), el('span', String(k + 1)))));
    gridView.querySelector('.on')?.scrollIntoView({ block: 'center' });
  }

  // Presenter view in a window of its own: the audience's screen shows only the slide
  let popup = null, opening = false;
  function openWindow() {
    if (popup) { popup.focus(); return; }
    opening = true;
    setTimeout(() => { opening = false; }, 1500);
    const w = open('', 'ef-presenter', 'popup,width=1100,height=720');
    if (!w) { emit('status', t('The browser blocked the window. Allow pop-ups for this site and try again.')); return; }
    popup = w;
    const d = w.document;
    d.title = t('Presenter view');
    d.documentElement.lang = document.documentElement.lang;
    d.body.replaceChildren();
    for (const n of document.querySelectorAll('link[rel="stylesheet"], style')) { const c = d.importNode(n, true); if (n.href) c.href = n.href; d.head.append(c); }
    d.body.className = 'pv-window';
    d.body.append(pv);
    root.classList.remove('pv-on');
    d.addEventListener('keydown', onKey, true);
    w.addEventListener('pagehide', () => { if (popup !== w) return; popup = null; pvNow.replaceChildren(); main.after(pv); redraw(); });
    w.addEventListener('resize', redraw);
    // The style sheets arrive a moment later and change the sizes
    setTimeout(redraw, 150); setTimeout(redraw, 600);
  }

  let typed = '';
  function onKey(e) {
    const k = e.key;
    if (isPlayerKey(e)) return;
    if (/^\d$/.test(k)) { typed += k; return; }
    if (k === 'Enter' && typed) { go(+typed - 1); typed = ''; e.preventDefault(); return; }
    typed = '';
    const fwd = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n', 'N'];
    const back = ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'];
    if (fwd.includes(k)) { e.preventDefault(); next(); }
    else if (back.includes(k)) { e.preventDefault(); prev(); }
    else if (k === 'Home') { e.preventDefault(); go(0); }
    else if (k === 'End') { e.preventDefault(); go(slides.length - 1); }
    else if (k === 'Escape') { e.preventDefault(); if (root.classList.contains('grid-on')) toggleGrid(false); else if (pen.mode) setPen(pen.mode); else close(); }
    else if (k === 'g' || k === 'G') toggleGrid();
    else if (k === 'l' || k === 'L') setPen('laser');
    else if (k === 'd' || k === 'D') setPen('pen');
    else if (k === 'c' || k === 'C') pen.clear();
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
  main.addEventListener('pointerdown', e => { if (pen.mode === 'pen' || e.target.closest('.vp-bar')) return; sx = e.clientX; sy = e.clientY; st = Date.now(); });
  main.addEventListener('pointerup', e => {
    if (sx === null) return;
    if (root.classList.contains('fs-hint')) { sx = null; root.classList.remove('fs-hint'); root.requestFullscreen?.().catch(() => {}); return; }
    const dx = e.clientX - sx, dy = e.clientY - sy;
    sx = null;
    if (e.button === 2) return;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) && Date.now() - st < 800) { if (dx < 0) next(); else prev(); return; }
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8 && !e.target.closest('.vp')) next(); // a click on a video plays or pauses it
  });
  blank.addEventListener('click', () => setBlank(null));
  root.addEventListener('contextmenu', e => { e.preventDefault(); if (e.target.closest('.pr-main')) prev(); });

  // Hide the cursor and controls while idle
  let idle = 0;
  const wake = () => { root.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => root.classList.add('idle'), 2200); };
  root.addEventListener('pointermove', wake);
  wake();

  const onResize = redraw;
  addEventListener('resize', onResize);
  document.addEventListener('keydown', onKey, true);
  // Opening the notes window ends full screen in Chrome: that is no reason to stop presenting
  const onFs = () => {
    if (document.fullscreenElement) { fsEntered = true; root.classList.remove('fs-hint'); return; }
    if (!fsEntered) return;
    if (popup || opening) { root.classList.add('fs-hint'); return; }
    close();
  };
  let fsEntered = false;
  document.addEventListener('fullscreenchange', onFs);

  function close() {
    if (!current) return;
    current = null;
    const w = popup; popup = null; w?.close();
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
  current = { close, go, next, prev, root, pen, openWindow, get steps() { return steps; }, get popup() { return popup; }, get index() { return i; }, get players() { return players; } };
  root.requestFullscreen?.().catch(() => {});
  root.focus({ preventScroll: true });
  requestAnimationFrame(() => show(i, 1, false));
  return current;
}

export function stopPresenting() { current?.close(); }
export function presenterState() { return current; }
