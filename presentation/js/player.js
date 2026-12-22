// player.js
// The video player used in the slideshow, in the editor's preview and inside the
// standalone HTML slideshow. createPlayer is copied into that file as text
// (createPlayer.toString()), so it must not use anything from outside itself.

export const PLAYER_CSS = `
.vp{cursor:pointer}
.vp video{position:absolute;max-width:none;object-fit:fill;opacity:0}
.vp.vp-on video{opacity:1}
.vp-badge{position:absolute;left:50%;top:50%;width:84px;height:84px;margin:-42px 0 0 -42px;border-radius:50%;background:rgba(0,0,0,.58);color:#fff;display:grid;place-items:center;opacity:0;transition:opacity .15s;pointer-events:none}
.vp:hover:not(.vp-playing) .vp-badge,.vp.vp-blocked .vp-badge{opacity:1}
.vp-bar{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;gap:12px;padding:26px 14px 10px;background:linear-gradient(transparent,rgba(0,0,0,.66));color:#fff;font:500 17px/1 system-ui,sans-serif;opacity:0;transition:opacity .15s;cursor:default}
.vp:hover .vp-bar,.vp-bar:focus-within{opacity:1}
.idle .vp-bar,.idle .vp:not(.vp-blocked) .vp-badge{opacity:0}
.vp-bar button{flex:none;width:34px;height:34px;padding:0;border:0;border-radius:8px;background:none;color:inherit;display:grid;place-items:center;cursor:pointer}
.vp-bar button:hover{background:rgba(255,255,255,.18)}
.vp-bar input{flex:1;min-width:0;height:20px;margin:0;accent-color:#fff;cursor:pointer}
.vp-bar span{flex:none;font-variant-numeric:tabular-nums}
@media (hover:none){.vp:not(.vp-playing) .vp-badge{opacity:1}}
`;

/**
 * Turns a slide's video box (which shows the preview picture) into a player.
 * o = {start, end, dur, loop, muted, auto}; labels = {play, pause, mute, unmute, seek}.
 */
export function createPlayer(box, o, url, labels) {
  const doc = box.ownerDocument;
  const svg = (d, n) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
  const PLAY = 'M8 5v14l11-7z', PAUSE = 'M6 5h4v14H6zM14 5h4v14h-4z';
  const LOUD = 'M3 9v6h4l5 5V4L7 9zM16.5 12a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z';
  const QUIET = 'M3 9v6h4l5 5V4L7 9zM21 9.4 19.6 8 17 10.6 14.4 8 13 9.4l2.6 2.6-2.6 2.6 1.4 1.4 2.6-2.6 2.6 2.6 1.4-1.4-2.6-2.6z';
  const first = o.start || 0, last = o.end || o.dur || 0;
  const make = (tag, cls) => { const n = doc.createElement(tag); n.className = cls || ''; return n; };
  const img = box.querySelector('img');
  const video = make('video');
  video.style.left = img.style.left; video.style.top = img.style.top; video.style.width = img.style.width; video.style.height = img.style.height;
  video.playsInline = true; video.preload = 'auto'; video.muted = !!o.muted; video.disablePictureInPicture = true;
  video.loop = !!o.loop && !first && !o.end;
  video.src = url;
  const badge = make('div', 'vp-badge');
  badge.innerHTML = svg(PLAY, 44);
  const bar = make('div', 'vp-bar');
  const btn = make('button'), range = make('input'), time = make('span'), mute = make('button');
  btn.type = mute.type = 'button';
  range.type = 'range'; range.min = 0; range.max = 1000; range.value = 0;
  range.setAttribute('aria-label', labels.seek);
  bar.append(btn, range, time, mute);
  img.after(video);
  box.append(badge, bar);
  box.classList.add('vp');

  const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const api = { box, video, auto: !!o.auto, started: false, wanted: false, play, pause, toggle, reset, destroy };
  let raf = 0;

  function draw() {
    const at = Math.max(0, video.currentTime - first), len = Math.max(0.01, last - first);
    range.value = Math.round(Math.min(1, at / len) * 1000);
    time.textContent = `${clock(Math.min(at, len))} / ${clock(len)}`;
  }
  function icons() {
    const on = !video.paused;
    box.classList.toggle('vp-playing', on);
    btn.innerHTML = svg(on ? PAUSE : PLAY, 22);
    btn.setAttribute('aria-label', on ? labels.pause : labels.play);
    mute.innerHTML = svg(video.muted ? QUIET : LOUD, 22);
    mute.setAttribute('aria-label', video.muted ? labels.unmute : labels.mute);
  }
  function finished() {
    if (o.loop) { video.currentTime = first; video.play().catch(() => {}); return; }
    api.wanted = false;
    video.pause();
  }
  function watch() {
    cancelAnimationFrame(raf);
    if (video.paused) return;
    if (o.end && video.currentTime >= o.end - 0.02) finished();
    draw();
    raf = requestAnimationFrame(watch);
  }
  function play() {
    api.started = api.wanted = true;
    box.classList.remove('vp-blocked');
    if (video.ended || (last && video.currentTime >= last - 0.05) || video.currentTime < first - 0.05) video.currentTime = first;
    return video.play().catch(err => {
      // The browser wants a click before it plays sound: show the play button instead
      if (err.name === 'NotAllowedError') { api.started = api.wanted = false; box.classList.add('vp-blocked'); }
    });
  }
  function pause() { api.wanted = false; video.pause(); }
  function toggle() { if (video.paused) play(); else pause(); }
  /** Back to the preview picture, ready to start again. */
  function reset() { pause(); api.started = false; video.currentTime = first; box.classList.remove('vp-on', 'vp-blocked'); }
  function destroy() { cancelAnimationFrame(raf); api.wanted = false; video.pause(); video.removeAttribute('src'); video.load(); }

  video.addEventListener('loadedmetadata', () => { if (first && !api.started) video.currentTime = first; draw(); });
  video.addEventListener('playing', () => { box.classList.add('vp-on'); icons(); watch(); });
  video.addEventListener('pause', icons);
  video.addEventListener('volumechange', icons);
  video.addEventListener('ended', finished);
  box.addEventListener('click', e => { if (!bar.contains(e.target)) toggle(); });
  btn.addEventListener('click', toggle);
  mute.addEventListener('click', () => { video.muted = !video.muted; });
  range.addEventListener('input', () => {
    video.currentTime = Math.min(last - 0.06, first + (range.value / 1000) * (last - first));
    box.classList.add('vp-on');
    api.started = true;
    draw();
  });
  // After a mouse click the keys go back to the slideshow; only Tab keeps them on a control
  bar.addEventListener('click', e => { if (e.detail) e.target.closest('button, input')?.blur(); });
  icons(); draw();
  return api;
}

/** Does this key belong to a player control reached with Tab? Then the slideshow must leave it alone. Also copied into the HTML file. */
export function isPlayerKey(e) {
  const n = e.target;
  if (!n.closest || !n.closest('.vp-bar')) return false;
  return (n.tagName === 'INPUT' ? ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'] : [' ', 'Enter']).includes(e.key);
}

/** What the player needs to know about a video object. */
export const playerOptions = o => ({ start: o.start || 0, end: o.end || 0, dur: o.dur || 0, loop: !!o.loop, muted: !!o.muted, auto: o.play === 'auto' });
