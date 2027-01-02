// thumb.js
// A small picture of the first page for the list of recent files, drawn from the page as laid out.

export const thumbnail = (ed, width = 180) => ed.paged(() => draw(ed, width));
function draw(ed, width) {
  const page = ed.pager.pages[0];
  if (!page || !ed.stage.isConnected) return null;
  const f = width / page.w, c = document.createElement('canvas'), g = c.getContext('2d'), z = f / ed.zoom, o = ed.stage.getBoundingClientRect();
  const x0 = o.left + page.x * ed.zoom, y0 = o.top + page.y * ed.zoom, bottom = y0 + page.h * ed.zoom;
  c.width = width; c.height = Math.round(page.h * f);
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.textBaseline = 'alphabetic';
  const r = document.createRange();
  let words = 0;
  for (const p of ed.flow.querySelectorAll('p')) {
    const pr = p.getBoundingClientRect();
    if (pr.top > bottom || words > 1500) break;
    for (const img of p.querySelectorAll('img.im')) { const b = img.getBoundingClientRect(); try { g.drawImage(img, (b.left - x0) * z, (b.top - y0) * z, b.width * z, b.height * z); } catch { /* not loaded yet */ } }
    const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const s = getComputedStyle(n.parentElement), size = parseFloat(s.fontSize);
      g.fillStyle = s.color; g.font = `${s.fontStyle} ${s.fontWeight} ${size * f}px ${s.fontFamily}`;
      for (const m of n.data.matchAll(/\S+/g)) {
        r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
        const b = r.getBoundingClientRect();
        if (b.top > bottom) break;
        g.fillText(m[0], (b.left - x0) * z, (b.bottom - y0) * z - size * f * 0.22);
        words++;
      }
    }
  }
  return c.toDataURL('image/jpeg', 0.8);
}
