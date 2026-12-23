// live.js
// Hovering over a chart: hints, a guide line, and a legend that highlights its series.
// The same function runs in the app and, copied as text, in exported web pages, so it uses nothing from outside.

export function live(box, svg) {
  const NS = 'http://www.w3.org/2000/svg';
  const tip = document.createElement('div'); tip.className = 'ct-tip'; tip.hidden = true; box.append(tip);
  const guide = document.createElementNS(NS, 'line'); guide.setAttribute('class', 'ct-guide'); guide.setAttribute('pointer-events', 'none');
  let last = null;
  const at = e => { const p = svg.getBoundingClientRect(), v = svg.viewBox.baseVal; return [(e.clientX - p.left) / p.width * v.width, (e.clientY - p.top) / p.height * v.height]; };
  function show(el, e) {
    if (el !== last) {
      last = el; tip.replaceChildren(); guide.remove();
      const d = JSON.parse(el.dataset.tip);
      const h = document.createElement('b'); h.textContent = d.t; tip.append(h);
      for (const [name, value, color] of d.r || []) {
        const r = document.createElement('div'), n = document.createElement('span'), v = document.createElement('strong');
        if (color) { const i = document.createElement('i'); i.style.background = color; n.append(i); }
        n.append(name); v.textContent = value; r.append(n, v); tip.append(r);
      }
      if (el.dataset.cross) { const [x, y0, y1] = el.dataset.cross.split(' '); for (const [k, a] of [['x1', x], ['x2', x], ['y1', y0], ['y2', y1]]) guide.setAttribute(k, a); svg.append(guide); }
      tip.hidden = false;
    }
    const b = box.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    let x = e.clientX - b.left + 14, y = e.clientY - b.top + 14;
    if (x + w > b.width - 4) x = Math.max(4, e.clientX - b.left - w - 14);
    if (y + h > b.height - 4) y = Math.max(4, e.clientY - b.top - h - 14);
    tip.style.transform = `translate(${x}px, ${y}px)`;
  }
  const hide = () => { last = null; tip.hidden = true; guide.remove(); };
  const parts = [...svg.querySelectorAll('[data-s]')], hinted = [...svg.querySelectorAll('[data-tip]')];
  const light = name => { for (const n of parts) n.style.opacity = name && n.dataset.s !== name ? 0.18 : ''; };
  let pinned = null;
  svg.addEventListener('pointermove', e => {
    const el = e.target.closest('[data-tip]'), leg = e.target.closest('[data-leg]');
    if (!pinned) light(leg ? leg.dataset.leg : null);
    if (el) show(el, e); else hide();
  });
  svg.addEventListener('pointerleave', e => {
    if (e.pointerType === 'touch') return;   // the finger is lifted, the hint stays
    hide(); if (!pinned) light(null);
  });
  // On touch screens a tap shows the hint of the nearest mark.
  svg.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch') return;
    let el = e.target.closest('[data-tip]');
    if (!el) {
      let best = 40;
      for (const n of hinted) { const r = n.getBoundingClientRect(), d = Math.hypot(e.clientX - (r.left + r.right) / 2, e.clientY - (r.top + r.bottom) / 2); if (d < best) { best = d; el = n; } }
    }
    if (el) show(el, e); else hide();
  });
  return { hide, at, pin(name) { pinned = pinned === name ? null : name; light(pinned); } };
}
export const LIVE_CSS = `.ct-tip{position:absolute;left:0;top:0;z-index:5;width:max-content;max-width:320px;padding:8px 11px;border-radius:8px;background:rgba(22,24,29,.95);color:#fff;font:12.5px/1.5 "Chart Inter",Inter,system-ui,sans-serif;pointer-events:none;box-shadow:0 4px 18px rgba(0,0,0,.28)}
.ct-tip[hidden]{display:none}.ct-tip b{display:block;font-weight:700}.ct-tip div{display:flex;justify-content:space-between;gap:16px}.ct-tip span{color:#c9ccd4}.ct-tip i{display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:6px}.ct-tip strong{font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
.ct-guide{stroke:currentColor;stroke-width:1;stroke-dasharray:3 3;opacity:.55}`;
