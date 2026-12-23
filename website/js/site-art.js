// site-art.js
// Pictures for the website templates: one wide scene per template and simple tiles for
// galleries. Plain SVG drawn in code, so a template starts with fitting pictures that weigh
// a few KB and are easy to swap for photos.

const svg = (w, h, body, defs = '') => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`;
const grad = (id, a, b, o = 'x1="0" y1="0" x2="0" y2="1"') => `<linearGradient id="${id}" ${o}><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
const range = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('');
/** Repeatable "random" numbers from 0 to 1, so a picture always looks the same. */
const rnd = (i, k = 1) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return Math.round((x - Math.floor(x)) * 1000) / 1000; };
const f1 = n => Math.round(n * 10) / 10;

/** A twig with leaves on both sides, growing upwards from 0,0. */
const twig = (x, y, turn, len, color, size = 1) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${size})"><path d="M0 0Q${len * 0.12} ${-len / 2} 0 ${-len}" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round"/>${range(6, i => { const p = -len * (i + 1.2) / 7; return [-1, 1].map(s => `<path d="M${f1(len * 0.05)} ${f1(p)}q${s * 34} ${-34} ${s * 58} ${-26}q${s * -14} 34 ${s * -58} 26z" fill="${color}"/>`).join(''); })}<path d="M0 ${-len}q-15 -28 0 -52q15 24 0 52z" fill="${color}"/></g>`;

export const SCENES = {
  restaurant: () => svg(1600, 900, `<rect width="1600" height="900" fill="url(#t)"/>
${range(7, i => `<rect y="${i * 130 + 124}" width="1600" height="5" fill="#000" opacity=".22"/>`)}
${range(26, i => `<path d="M${f1(rnd(i) * 1600)} ${f1(rnd(i, 2) * 900)}h${f1(80 + rnd(i, 3) * 220)}" stroke="#000" stroke-width="2" opacity=".12"/>`)}
<ellipse cx="1150" cy="480" rx="330" ry="330" fill="#000" opacity=".28"/>
<circle cx="1140" cy="455" r="322" fill="#f6efe4"/><circle cx="1140" cy="455" r="318" fill="none" stroke="#d9c9ae" stroke-width="4"/><circle cx="1140" cy="455" r="225" fill="#fffaf2"/><circle cx="1140" cy="455" r="225" fill="none" stroke="#e6d9c3" stroke-width="3"/>
<g fill="none" stroke-linecap="round" stroke-width="17">${range(17, i => { const a = i * 21.2, r = 60 + (i % 5) * 20; return `<ellipse cx="1140" cy="455" rx="${r + 42}" ry="${r - 8}" transform="rotate(${f1(a)} 1140 455)" stroke="${i % 2 ? '#efc46a' : '#e3ae4b'}" stroke-dasharray="${200 + i * 22} ${90 + i * 7}"/>`; })}</g>
${range(9, i => { const a = i * 0.72, r = 40 + (i % 3) * 52, x = f1(1140 + Math.cos(a * 1.9) * r), y = f1(455 + Math.sin(a * 1.9) * r); return `<circle cx="${x}" cy="${y}" r="27" fill="#c2371f"/><circle cx="${f1(x - 7)}" cy="${f1(y - 8)}" r="8" fill="#ef7d5f" opacity=".85"/>`; })}
${twig(1120, 430, -38, 58, '#4f7a34', 0.85)}${twig(1178, 500, 118, 58, '#5f8f3f', 0.8)}
<g fill="#d5d9de"><rect x="708" y="330" width="20" height="400" rx="10"/><path d="M692 180h9v110h9V180h8v110h9V180h9v130q0 34-22 40q-22-6-22-40z"/><rect x="1530" y="430" width="20" height="300" rx="10"/><path d="M1526 170q40 40 34 260h-34z"/></g>
${twig(560, 960, -22, 300, '#566f3a', 1.15)}${twig(1480, -30, 200, 220, '#566f3a', 1)}
<circle cx="860" cy="130" r="74" fill="#f3e7d2"/><circle cx="860" cy="130" r="58" fill="#7d1a24"/><ellipse cx="842" cy="112" rx="18" ry="11" fill="#fff" opacity=".25"/>`, grad('t', '#5b3420', '#331a10')),

  event: () => svg(1600, 900, `<rect width="1600" height="900" fill="url(#b)"/>
${range(7, i => { const x = 420 + i * 165, d = (i - 3) * 90; return `<path d="M${x - 9} 90L${x + d - 130} 780H${x + d + 130}L${x + 9} 90z" fill="${['#c084fc', '#f472b6', '#818cf8', '#fbbf24'][i % 4]}" opacity=".2"/><circle cx="${x}" cy="88" r="13" fill="#fff"/><rect x="${x - 17}" y="58" width="34" height="24" rx="6" fill="#0d0720"/>`; })}
<rect x="380" y="46" width="1080" height="12" fill="#0d0720"/>
<rect x="640" y="250" width="640" height="340" rx="14" fill="url(#s)"/><g fill="#fff"><rect x="700" y="320" width="250" height="26" rx="13"/><rect x="700" y="368" width="330" height="14" rx="7" opacity=".7"/><rect x="700" y="396" width="280" height="14" rx="7" opacity=".7"/><circle cx="1150" cy="410" r="72" opacity=".22"/><path d="M1126 372v76l66-38z"/></g>
<rect x="520" y="640" width="880" height="34" fill="#0d0720"/>
<g fill="#0a0518"><circle cx="1330" cy="462" r="27"/><path d="M1290 640v-104q0-40 40-40t40 40v104z"/></g>
<g fill="#0a0518">${range(27, i => { const x = i * 64 + rnd(i) * 26 - 20, y = 742 + rnd(i, 2) * 34; return `<circle cx="${f1(x)}" cy="${f1(y)}" r="27"/><path d="M${f1(x - 46)} 900v-56q0-42 46-42t46 42v56z"/>`; })}</g>
<g fill="#050210">${range(22, i => { const x = i * 80 + rnd(i, 4) * 30 - 40, y = 818 + rnd(i, 5) * 24; return `<circle cx="${f1(x)}" cy="${f1(y)}" r="33"/><path d="M${f1(x - 56)} 960v-60q0-46 56-46t56 46v60z"/>${i % 5 === 2 ? `<path d="M${f1(x + 38)} ${f1(y + 60)}l26-128" stroke="#050210" stroke-width="20" stroke-linecap="round"/>` : ''}`; })}</g>`, grad('b', '#2b1257', '#150a33') + grad('s', '#7c3aed', '#db2777', 'x1="0" y1="0" x2="1" y2="1"')),

  craft: () => svg(1600, 900, `<rect width="1600" height="900" fill="#26323b"/>
${range(9, r => range(17, c => `<circle cx="${c * 100 + 50}" cy="${r * 66 + 40}" r="4" fill="#1b252c"/>`))}
<g transform="translate(820 90)"><path d="M0 60L330 20q26 0 30 26L20 128z" fill="#cfd8dc"/><path d="M20 128${range(17, i => `l10 12l10 -16`)}" fill="none" stroke="#cfd8dc" stroke-width="7"/><path d="M-120 20h112q14 0 14 16v64q0 18-18 18h-70q-52 0-52-52q0-46 14-46z" fill="#b8703a"/><rect x="-84" y="50" width="54" height="34" rx="17" fill="#26323b"/></g>
<g transform="translate(1300 80) rotate(8)"><rect x="42" y="50" width="30" height="330" rx="13" fill="#c98548"/><path d="M-26 0H104q24 0 24 26v26q0 12-12 12H-20q-30 0-46-34q18-30 40-30z" fill="#9aa7ae"/></g>
<g transform="translate(1100 270) rotate(-6)" fill="none" stroke="#e0a63f" stroke-width="28"><path d="M0 0V190H230"/></g><g transform="translate(1100 270) rotate(-6)" stroke="#8a5f17" stroke-width="3">${range(9, i => `<path d="M${30 + i * 22} 178v${i % 2 ? 12 : 20}"/>`)}</g>
<rect y="620" width="1600" height="280" fill="url(#w)"/><rect y="612" width="1600" height="18" fill="#e2a968"/>
${range(5, i => `<path d="M0 ${672 + i * 50}Q400 ${660 + i * 50 + rnd(i) * 30} 800 ${672 + i * 50}T1600 ${668 + i * 50}" fill="none" stroke="#8a5124" stroke-width="3" opacity=".45"/>`)}
<g transform="translate(760 500)"><rect y="70" width="560" height="50" fill="#e8b878"/><path d="M0 95q140-16 280 0t280 0" fill="none" stroke="#b87c40" stroke-width="3"/><rect x="150" y="-6" width="240" height="76" rx="12" fill="#b8703a"/><rect x="132" y="52" width="280" height="20" rx="4" fill="#9aa7ae"/><path d="M184 -4q-6-60 34-60t22 60z" fill="#8f5228"/><path d="M318 0l34-58l22 12l-30 52z" fill="#cfd8dc"/><g fill="none" stroke="#f1cf9c" stroke-width="8">${range(4, i => `<path d="M${440 + i * 42} 62a16 16 0 1 1 20-16a9 9 0 1 1-12-8"/>`)}</g></g>`, grad('w', '#c98548', '#94571f')),

  club: () => svg(1600, 900, `<rect width="1600" height="900" fill="url(#sky)"/><circle cx="1290" cy="190" r="74" fill="#ffe9a8"/>
<path d="M0 430Q240 330 520 410T1040 390T1600 410V560H0z" fill="#4f9a76"/>
${range(24, i => { const x = f1(i * 70 + rnd(i) * 34), h = f1(74 + rnd(i, 2) * 70); return `<rect x="${x - 4}" y="462" width="8" height="30" fill="#5c4632"/><ellipse cx="${x}" cy="${f1(470 - h / 2)}" rx="${f1(28 + rnd(i, 3) * 18)}" ry="${f1(h / 2)}" fill="${i % 2 ? '#2f7a55' : '#24664a'}"/>`; })}
<rect y="488" width="1600" height="412" fill="url(#g)"/>${range(6, i => `<path d="M${-520 + i * 480} 900L${330 + i * 180} 488h90L${-280 + i * 480} 900z" fill="#fff" opacity=".07"/>`)}
<g fill="none" stroke="#fff" stroke-width="7" opacity=".9"><path d="M0 505H1600"/><path d="M880 505L800 640H1490L1400 505"/><path d="M1010 505L980 560H1310L1275 505"/></g>
<g stroke="#fff" fill="none"><path d="M1010 505V345H1275V505" stroke-width="12"/><g stroke-width="2" opacity=".6">${range(13, i => `<path d="M${1010 + i * 22} 345V500"/>`)}${range(7, i => `<path d="M1010 ${367 + i * 22}H1275"/>`)}</g></g>
<ellipse cx="1130" cy="806" rx="112" ry="20" fill="#000" opacity=".22"/><circle cx="1130" cy="706" r="104" fill="#fff"/><clipPath id="c"><circle cx="1130" cy="706" r="104"/></clipPath><g clip-path="url(#c)"><path d="M1130 664l40 29l-15 47h-50l-15-47z" fill="#1f2937"/><g fill="#1f2937">${range(5, i => `<path d="M1130 580l34 24l-13 40h-42l-13-40z" transform="rotate(${i * 72 + 36} 1130 706) translate(0 -8)"/>`)}</g><g stroke="#1f2937" stroke-width="5">${range(5, i => `<path d="M1130 664v-44" transform="rotate(${i * 72} 1130 706)"/>`)}</g></g>`, grad('sky', '#7cc4e8', '#dff3f6') + grad('g', '#2f9a5a', '#15723d')),

  wedding: () => svg(1600, 900, `<rect width="1600" height="900" fill="url(#p)"/>
${range(46, i => `<circle cx="${f1(rnd(i) * 1600)}" cy="${f1(rnd(i, 2) * 900)}" r="${f1(6 + rnd(i, 3) * 34)}" fill="#fff" opacity="${f1(0.1 + rnd(i, 4) * 0.2)}"/>`)}
<g fill="none"><circle cx="1050" cy="470" r="150" stroke="#a87b2c" stroke-width="30"/><circle cx="1050" cy="466" r="150" stroke="#edcb7c" stroke-width="20"/><circle cx="1240" cy="470" r="150" stroke="#a87b2c" stroke-width="30"/><circle cx="1240" cy="466" r="150" stroke="#f3d892" stroke-width="20"/><path d="M1146 351A150 150 0 0 1 1196 432" stroke="#edcb7c" stroke-width="20"/></g>
<path d="M1206 268l34-42l34 42l-34 46z" fill="#fff"/><path d="M1206 268h68M1240 226l-14 42l14 46l14-46z" fill="none" stroke="#c9d6e4" stroke-width="4"/>
${[[1580, 940, -38, 420, '#7f9a80'], [1500, 960, -14, 380, '#9ab39a'], [1330, 960, 12, 250, '#7f9a80'], [820, -20, 160, 230, '#9ab39a'], [1500, -40, 214, 330, '#7f9a80'], [1300, -40, 186, 180, '#9ab39a']].map(a => twig(...a, 1)).join('')}
${[[1470, 720, 1.35], [1330, 810, 1], [1560, 560, 0.9], [1420, 60, 1.15], [1555, 170, 0.9], [830, 80, 0.8]].map(([x, y, k], n) => `<g transform="translate(${x} ${y}) scale(${k})">${range(8, i => `<ellipse cy="-42" rx="27" ry="42" fill="${n % 2 ? '#fdf3f1' : '#f7d5d2'}" stroke="#e2aeb0" stroke-width="2" transform="rotate(${i * 45})"/>`)}<circle r="17" fill="#e8bf6a"/></g>`).join('')}`, grad('p', '#b98288', '#8c545f', 'x1="0" y1="0" x2="1" y2="1"')),
};

/** Line drawings on a 24 × 24 grid for the tiles. */
export const MOTIFS = {
  leaf: 'M5 19C5 9 11 4 20 4c0 9-5 15-15 15zM5 19l8-8',
  stairs: 'M3 20h5v-5h5v-5h5V5h3M3 20h18V5',
  kitchen: 'M3 10h18v10H3zM3 14h18M8 17h2M14 17h2M6 10V4h5v6M16 4v3M14 7h4',
  door: 'M6 21V3h12v18M3 21h18M14.5 12v1.5',
  table: 'M2 9h20M4 9v11M20 9v11M7 9V6h10v3',
  people: 'M8 11a3 3 0 1 0 0-6a3 3 0 0 0 0 6zM16 11a3 3 0 1 0 0-6a3 3 0 0 0 0 6zM2 20c0-4 2.5-6 6-6s6 2 6 6M14.5 14.3c4-1 7.500 1.200 7.500 5.700',
  chef: 'M7 14a4 4 0 1 1 1-7.900a4.500 4.500 0 0 1 8 0A4 4 0 1 1 17 14v6H7zM7 17h10',
  trophy: 'M8 4h8v6a4 4 0 0 1-8 0zM8 5H4v2a4 4 0 0 0 4 4M16 5h4v2a4 4 0 0 1-4 4M12 14v4M8 20h8',
};

/** A picture made of a line drawing on a colour gradient; hue 0–360. */
export function tile(motif, hue, w = 800, h = 600) {
  const s = Math.min(w, h) * 0.42 / 24;
  return svg(w, h, `<rect width="${w}" height="${h}" fill="url(#g)"/><circle cx="${w * 0.84}" cy="${h * 0.12}" r="${h * 0.42}" fill="#fff" opacity=".08"/><circle cx="${w * 0.1}" cy="${h * 0.95}" r="${h * 0.5}" fill="#fff" opacity=".07"/><path d="${MOTIFS[motif]}" transform="translate(${f1(w / 2 - 12 * s)} ${f1(h / 2 - 12 * s)}) scale(${f1(s)})" fill="none" stroke="#fff" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>`,
    grad('g', `hsl(${hue} 42% 52%)`, `hsl(${(hue + 25) % 360} 46% 34%)`, 'x1="0" y1="0" x2="1" y2="1"'));
}
