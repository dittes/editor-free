// player.js
// One clock for everything: a video or sound file, or just the time when there is none.

export class Player extends EventTarget {
  constructor() {
    super();
    this.video = document.createElement('video');
    this.video.playsInline = true; this.video.preload = 'auto';
    this.doc = null; this.ms = 0; this.on = false; this.rate = 1; this.until = null; this.last = 0;
    for (const e of ['seeked', 'loadeddata']) this.video.addEventListener(e, () => this.tick(true));
    for (const e of ['play', 'pause', 'ended']) this.video.addEventListener(e, () => { if (!this.media) return; const on = !this.video.paused; if (on !== this.on) { this.on = on; this.say('state'); if (on) this.loop(); } });
  }
  say(type) { this.dispatchEvent(new CustomEvent(type)); }
  get media() { return this.doc?.media || null; }
  get time() { return this.media ? this.video.currentTime * 1000 : this.ms; }
  get playing() { return this.on; }

  /** Show a document. Each one remembers where it was. */
  setDoc(doc) {
    if (this.doc) this.doc.playAt = this.time;
    this.pause();
    this.doc = doc;
    this.load();
  }
  load() {
    const m = this.media, at = this.doc?.playAt || 0;
    if (m) { if (this.video.src !== m.url) { this.video.src = m.url; this.video.playbackRate = this.rate; } this.video.currentTime = at / 1000; }
    else { if (this.video.hasAttribute('src')) { this.video.removeAttribute('src'); this.video.load(); } this.ms = at; }
    this.tick(true);
  }
  seek(ms) {
    const t = Math.max(0, Math.min(ms, this.doc?.length || 0));
    this.until = null;
    if (this.media) this.video.currentTime = t / 1000; else this.ms = t;
    this.last = performance.now();
    this.tick(true);
  }
  play(until = null) {
    if (!this.doc) return;
    this.until = until;
    if (this.time >= this.doc.length - 60 && until == null) this.seek(0);
    if (this.media) { this.video.play().catch(() => {}); return; }
    if (this.on) return;
    this.on = true; this.last = performance.now();
    this.say('state'); this.loop();
  }
  pause() {
    if (this.media) { if (!this.video.paused) this.video.pause(); return; }
    if (this.on) { this.on = false; this.say('state'); }
  }
  toggle() { if (this.on) this.pause(); else this.play(); }
  setRate(r) { this.rate = r; this.video.playbackRate = r; this.video.defaultPlaybackRate = r; }
  loop() {
    cancelAnimationFrame(this.raf);
    const step = now => {
      if (!this.on) return;
      if (!this.media) { this.ms += (now - this.last) * this.rate; this.last = now; if (this.ms >= this.doc.length) { this.ms = this.doc.length; this.pause(); } }
      if (this.until != null && this.time >= this.until) { const u = this.until; this.pause(); this.seek(u - 1); return; }
      this.tick();
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(now => { this.last = Math.max(this.last, now - 50); step(now); });
  }
  tick(still = false) { this.still = still; this.say('time'); }
}
