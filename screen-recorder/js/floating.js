// floating.js
// A small always-on-top window with the time, the voice level, pause and stop, and the speaker
// notes (Document Picture-in-Picture, Chrome and Edge). It keeps the controls at hand while
// another window or the whole screen is being recorded.

import { SETTINGS } from './store.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { can } from './capture.js';
import { clock } from './doc.js';

const CSS = `
*{box-sizing:border-box}html,body{height:100%;margin:0}
body{display:flex;flex-direction:column;font:14px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;background:#18181b;color:#fafafa;user-select:none}
.bar{display:flex;align-items:center;gap:8px;padding:10px 12px;flex:none}
.dot{width:12px;height:12px;border-radius:50%;background:#ef4444;flex:none}
.paused .dot{background:#a1a1aa}
.time{font:600 20px/1 ui-monospace,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums;flex:1}
button{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;min-width:36px;padding:0 10px;border:0;border-radius:8px;background:#3f3f46;color:#fff;font:600 13px/1 inherit;cursor:pointer}
button:hover{background:#52525b}button:focus-visible{outline:2px solid #fff;outline-offset:1px}
.stop{background:#dc2626}.stop:hover{background:#b91c1c}
.lvl{height:4px;margin:0 12px 10px;border-radius:2px;background:#3f3f46;overflow:hidden;flex:none}
.lvl i{display:block;height:100%;width:100%;background:#4ade80;transform-origin:left;transform:scaleX(0)}
.notes{flex:1;overflow:auto;padding:4px 14px 14px;font-size:17px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;border-top:1px solid #3f3f46}
`;

export class Floating {
  constructor(actions) { this.actions = actions; this.win = null; }

  /** Must run in a click. Resolves to true when the window is open. */
  async open() {
    if (!can.floating || !SETTINGS.floating || this.win) return !!this.win;
    const notes = SETTINGS.notes.trim();
    try { this.win = await window.documentPictureInPicture.requestWindow({ width: notes ? 380 : 300, height: notes ? 320 : 76 }); }
    catch (err) { console.info('floating controls', err.name); return false; }
    const d = this.win.document;
    d.documentElement.lang = document.documentElement.lang;
    d.title = 'Screen Recorder';
    const style = d.createElement('style');
    style.textContent = CSS;
    d.head.append(style);
    d.body.innerHTML = `<div class="bar"><span class="dot"></span><span class="time" role="timer">00:00</span><button class="pause"></button><button class="stop">${icon('stopSquare', 16)}<span></span></button></div><div class="lvl"><i></i></div>`;
    d.querySelector('.stop span').textContent = t('Stop');
    if (notes) { const n = d.createElement('div'); n.className = 'notes'; n.textContent = SETTINGS.notes; d.body.append(n); }
    d.querySelector('.pause').addEventListener('click', () => this.actions.togglePause());
    d.querySelector('.stop').addEventListener('click', () => this.actions.stopRecording());
    this.win.addEventListener('pagehide', () => { this.win = null; });
    return true;
  }

  /** Runs on the floating window's own frames, which continue while this tab is hidden. */
  follow(session, doc) {
    const win = this.win;
    if (!win) return;
    const d = win.document, q = s => d.querySelector(s);
    let paused = null;
    const loop = () => {
      if (this.win !== win) return;
      const now = doc.phase === 'paused';
      if (now !== paused) {
        paused = now;
        d.body.classList.toggle('paused', now);
        q('.pause').innerHTML = icon(now ? 'recordDot' : 'pause', 16);
        q('.pause').title = t(now ? 'Resume' : 'Pause');
        q('.pause').setAttribute('aria-label', t(now ? 'Resume' : 'Pause'));
      }
      q('.time').textContent = doc.phase === 'countdown' ? String(doc.countdown || '') : clock(session.seconds);
      q('.lvl i').style.transform = `scaleX(${Math.min(1, Math.sqrt(session.level('mic') || session.level('screen')))})`;
      win.requestAnimationFrame(loop);
    };
    win.requestAnimationFrame(loop);
  }

  close() { const w = this.win; this.win = null; w?.close(); }
}
