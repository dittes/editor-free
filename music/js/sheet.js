// sheet.js
// A printable overview of the song: tracks and clips over time, sections and their chords.

import { el } from './ui.js';
import { t } from './i18n.js';
import { chordName, pitchClass } from './theory.js';
import { sectionColor, round } from './timeline.js';

const W = 842, H = 595, M = 40, SCALE = 2, BARS = 64;

/** A4 landscape pages, 64 bars each, as { canvas, width, height } in PDF points. */
export function songSheets(s) {
  const bar = s.beatsPerBar, total = Math.max(1, s.barsOf(s.end)), pages = Math.ceil(total / BARS), out = [];
  for (let p = 0; p < pages; p++) {
    const c = el('canvas', { width: W * SCALE, height: H * SCALE }), g = c.getContext('2d'), from = p * BARS, n = Math.min(BARS, Math.max(8, pages > 1 ? BARS : total)), left = M + 120, bw = (W - M - left) / n, X = b => left + (b / bar - from) * bw;
    const text = (str, x, y, size, color = '#222', weight = 400, max) => { g.font = `${weight} ${size}px system-ui, sans-serif`; g.fillStyle = color; g.fillText(str, x, y, max); };
    g.scale(SCALE, SCALE); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.textBaseline = 'alphabetic';
    text(s.meta.title || s.name, M, M + 16, 22, '#111', 700, W - 2 * M);
    const secs = Math.round(s.end * s.spb), key = `${pitchClass(s.key.root, s.key)} ${t(s.key.mode === 'minor' ? 'Minor' : 'Major')}`;
    text([s.meta.artist, `${Math.round(s.bpm)} BPM`, s.sig.join('/'), key, `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`].filter(Boolean).join('  ·  '), M, M + 34, 10.5, '#666'); if (pages > 1) { g.textAlign = 'right'; text(`${p + 1} / ${pages}`, W - M, M + 34, 10.5, '#666'); g.textAlign = 'left'; }
    let y = M + 58; const lanes = Math.max(1, s.tracks.length), rh = Math.min(34, (H - 2 * M - 86 - 58) / lanes), grid = y + 52 + lanes * rh; g.save(); g.beginPath(); g.rect(left - .5, 0, W - M - left + 1, H); g.clip();
    for (const q of s.sections) { const x = X(q.start), w = q.len / bar * bw; if (x > W || x + w < left) continue; g.globalAlpha = .22; g.fillStyle = sectionColor(q.name); round(g, x + .5, y, w - 1, 16, 3); g.fill(); g.globalAlpha = 1; text(q.name, Math.max(x, left) + 4, y + 11.5, 9, '#333', 600, Math.max(4, w - 6)); }
    y += 28; const every = bw >= 22 ? 1 : bw >= 11 ? 2 : 4; for (let b = 0; b <= n; b++) { const x = left + b * bw; g.fillStyle = b % 4 ? '#eee' : '#ccc'; g.fillRect(x, y + 4, .6, grid - y); if (b < n && b % every === 0) text(String(from + b + 1), x + 2, y, 7.5, '#888'); }
      // Chords: the pattern of the song
    if (s.chords.length) for (let b = 0; b < n; b++) text(chordName(s.key, s.chords[(from + b) % s.chords.length]), left + b * bw + 2, y + 15, Math.min(9, Math.max(5, bw / 2.6)), '#6d28d9', 600, bw - 2);
    g.restore(); y += 24;
    for (const tr of s.tracks) {
      g.fillStyle = tr.color; round(g, M, y + 3, 4, rh - 6, 2); g.fill(); text(tr.name, M + 10, y + rh / 2 + 3.5, Math.min(10.5, rh * .6), '#222', 600, 104);
      g.save(); g.beginPath(); g.rect(left, y, W - M - left, rh); g.clip();
      for (const q of s.clips) if (q.trackId === tr.id && !q.mute) {
        const x = X(q.start), w = q.len / bar * bw; if (x > W || x + w < left) continue; g.globalAlpha = .22; g.fillStyle = tr.color; round(g, x + .5, y + 2, w - 1, rh - 4, 3); g.fill(); g.globalAlpha = .9;
        if (q.notes?.length) { const ps = q.notes.map(o => o.p), lo = Math.min(...ps), span = Math.max(6, Math.max(...ps) - lo); for (let r = 0; r * q.size < q.off + q.len; r++) for (const o of q.notes) { const at = r * q.size + o.b - q.off; if (at < -1e-6 || at >= q.len) continue; g.fillRect(x + at / bar * bw, y + rh - 5 - (o.p - lo) / span * (rh - 11), Math.max(.7, Math.min(o.d, q.len - at) / bar * bw - .3), 1.4); } } else text(q.name, Math.max(x, left) + 4, y + rh / 2 + 3, 8, '#333', 500, Math.max(4, w - 8)); g.globalAlpha = 1;
      } g.restore(); y += rh;
    }
    text('Music Studio · editor-free.com', M, H - M + 8, 8, '#999'); out.push({ canvas: c, width: W, height: H });
  }
  return out;
}
