// generator.js
// "Make me a song": turns a style, a mood, an energy and a length into a complete
// arrangement on normal tracks. Everything it writes can be edited like any other song.

import { rng, clamp, PROGRESSIONS } from './theory.js';
import { STYLES, LOOPS, genId } from './loops.js';

export const MOODS = [
  { id: 'happy', name: 'Happy', mode: 'major', speed: 1.04, bright: .25, push: .5, chords: [[0, 4, 5, 3], [0, 3, 4, 3], [0, 5, 3, 4], [0, 0, 3, 4]], roots: [0, 2, 7, 5] },
  { id: 'relaxed', name: 'Relaxed', mode: 'major', speed: .93, bright: -.15, push: .3, seventh: true, space: .1, chords: [[1, 4, 0, 0], [0, 2, 3, 4], [3, 4, 2, 5], [0, 5, 1, 4]], roots: [5, 10, 3, 0] },
  { id: 'dreamy', name: 'Dreamy', mode: 'major', speed: .95, bright: -.1, push: .25, seventh: true, space: .25, chords: [[3, 0, 3, 4], [0, 2, 3, 3], [3, 4, 2, 5], [5, 3, 0, 4]], roots: [2, 9, 4, 7] },
  { id: 'sad', name: 'Sad', mode: 'minor', speed: .9, bright: -.25, push: .2, space: .12, chords: [[0, 5, 2, 6], [0, 3, 5, 4], [0, 2, 5, 6], [0, 6, 5, 5]], roots: [9, 2, 4, 0] },
  { id: 'dark', name: 'Dark', mode: 'minor', speed: .98, bright: -.35, push: .45, chords: [[0, 0, 5, 6], [0, 5, 3, 4], [0, 0, 0, 5], [0, 3, 0, 4]], roots: [0, 2, 5, 3] },
  { id: 'epic', name: 'Epic', mode: 'minor', speed: 1.03, bright: .2, push: .4, space: .1, chords: [[0, 5, 2, 6], [5, 6, 0, 0], [0, 6, 5, 6], [0, 2, 6, 3]], roots: [9, 2, 0, 7] },
];

const D = (amount = .3) => ({ time: .75, feedback: .38, mix: amount });
/** Which sounds a style is played on, and how each part behaves. */
const BANDS = {
  lofi: { chords: ['epiano', 'softpiano', 'nylon'], feel: ['half', 'half', 'long'], lead: ['musicbox', 'vibes', 'flute', 'softpiano'], arp: ['nylon', 'kalimba'], pad: ['warmpad', 'airpad'], bass: ['upright', 'bass'], bassStyle: 'walk', seventh: true, fx: { chords: { lofi: { amount: .45 } }, drums: { lofi: { amount: .35 }, comp: { amount: .4 } } } },
  house: { chords: ['housepiano', 'organ', 'supersaw'], feel: ['stab', 'stab', 'stab'], lead: ['softlead', 'pluck', 'sawlead'], arp: ['pluck', 'dxpiano'], pad: ['supersaw', 'warmpad'], bass: ['synthbass', 'subbass'], bassPush: .9, pump: .65, fx: { chords: { eq: { cut: 150, high: 2 } } } },
  trap: { chords: ['warmpad', 'strings', 'choir'], feel: ['long'], lead: ['bells', 'piano', 'flute', 'softlead'], arp: ['musicbox', 'bells'], pad: ['choir', 'airpad'], bass: ['boom'], bassLong: true, fx: { bass: { drive: { amount: .2 } } } },
  pop: { chords: ['piano', 'steel', 'epiano'], feel: ['half', 'pulse', 'half'], lead: ['softlead', 'violin', 'sawlead', 'flute'], arp: ['kalimba', 'nylon', 'pluck'], pad: ['strings', 'warmpad'], bass: ['bass', 'pickbass'], fx: { drums: { comp: { amount: .4 }, reverb: { room: 'room', mix: .14 } } } },
  rock: { chords: ['eguitar', 'organ', 'steel'], feel: ['pulse', 'half', 'pulse'], lead: ['crunch', 'sax', 'organ'], arp: ['eguitar', 'steel'], pad: ['organ', 'strings'], bass: ['pickbass'], power: true, fx: { drums: { comp: { amount: .5 } }, bass: { drive: { amount: .12 }, comp: { amount: .5 } } } },
  synthwave: { chords: ['supersaw', 'brass', 'warmpad'], feel: ['long', 'half', 'long'], lead: ['sawlead', 'squarelead', 'softlead'], arp: ['pluck', 'dxpiano'], pad: ['warmpad', 'supersaw'], bass: ['synthbass'], bassPush: .2, bassEnergy: 1.1, pump: .45, fx: { chords: { chorus: { amount: .5 } } } },
  funk: { chords: ['clav', 'eguitar', 'epiano'], feel: ['stab', 'stab', 'half'], lead: ['sax', 'organ', 'brass'], arp: ['vibes', 'clav'], pad: ['strings', 'organ'], bass: ['pickbass', 'bass'], bassPush: .9, bassStyle: 'walk', seventh: true, fx: { bass: { comp: { amount: .5 } } } },
  dnb: { chords: ['airpad', 'dxpiano', 'warmpad'], feel: ['long', 'half', 'long'], lead: ['flute', 'softlead', 'violin'], arp: ['pluck', 'dxpiano'], pad: ['choir', 'airpad'], bass: ['growl', 'subbass'], bassLong: true, pump: .4, fx: { drums: { comp: { amount: .5 } } } },
  reggae: { chords: ['eguitar', 'organ'], feel: ['stab', 'stab'], lead: ['clarinet', 'brass', 'marimba'], arp: ['marimba', 'nylon'], pad: ['organ', 'warmpad'], bass: ['bass', 'subbass'], bassStyle: 'walk', off: true, fx: { drums: { reverb: { room: 'plate', mix: .12 } } } },
  ambient: { chords: ['airpad', 'choir', 'strings'], feel: ['long'], lead: ['softpiano', 'flute', 'violin', 'kalimba'], arp: ['harp', 'kalimba', 'vibes'], pad: ['warmpad', 'choir'], bass: ['subbass'], bassEnergy: .2, bassLong: true, far: true, fx: { drums: { reverb: { room: 'hall', mix: .35 } } } },
};

// What plays in each kind of section, by role: 0 silent, 1 yes; energy raises or lowers the part.
const PLAN = {
  Intro: { drums: 0, bass: 0, chords: 1, pad: 1, arp: 1, lead: 0, e: -.15 },
  Verse: { drums: 1, bass: 1, chords: 1, pad: 0, arp: 0, lead: 1, e: -.1 },
  'Build-up': { drums: 1, bass: 0, chords: 1, pad: 1, arp: 1, lead: 0, e: .05 },
  Chorus: { drums: 1, bass: 1, chords: 1, pad: 1, arp: 1, lead: 1, e: .15 },
  Bridge: { drums: 0, bass: 1, chords: 1, pad: 1, arp: 0, lead: 1, e: -.2 },
  Outro: { drums: 0, bass: 0, chords: 1, pad: 1, arp: 1, lead: 0, e: -.2 },
};
function form(bars) {
  if (bars <= 10) return [['Intro', 4], ['Chorus', 4]];
  if (bars <= 14) return [['Intro', 4], ['Chorus', 8]];
  if (bars <= 26) return [['Intro', 4], ['Verse', 8], ['Chorus', 8], ['Outro', 4]];
  if (bars <= 38) return [['Intro', 4], ['Verse', 8], ['Build-up', 4], ['Chorus', 8], ['Bridge', 4], ['Chorus', 4], ['Outro', 4]];
  const list = [['Intro', 4], ['Verse', 8], ['Build-up', 4], ['Chorus', 8], ['Verse', 8], ['Chorus', 8], ['Bridge', 8], ['Build-up', 4], ['Chorus', 8], ['Outro', 4]];
  // Drop or repeat parts until the length fits
  const total = () => list.reduce((a, x) => a + x[1], 0);
  while (total() > bars + 6 && list.length > 6) list.splice(list.length > 8 ? 7 : 5, 1);
  while (total() < bars - 6) list.splice(6, 0, ['Verse', 8], ['Chorus', 8]);
  return list;
}

/** Fader positions a generated song starts with; automix.js would come out close to these. */
const FADER = { drums: -3, bass: -4, chords: -11, pad: -14.5, arp: -13, lead: -6.5, power: -11 };
const NAMES = [['Midnight', 'Golden', 'Silver', 'Paper', 'Electric', 'Quiet', 'Neon', 'Distant', 'Velvet', 'Summer', 'Hidden', 'Crystal'], ['Drive', 'Garden', 'River', 'Lights', 'Letters', 'Harbour', 'Signals', 'Skyline', 'Echoes', 'Morning', 'Station', 'Waves']];
export const randomSeed = () => 1 + Math.floor(Math.random() * 999999);

/**
 * Writes the song into an empty Song.
 * o: { style, mood, energy 0–1, seconds, seed, bpm?, root?, parts?: { drums, bass, chords, arp, lead } }
 */
export function generate(song, o, tt = s => s) {
  const seed = o.seed || randomSeed(), r = rng(seed * 104729 + [...`${o.style}${o.mood}`].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7) % 99991), pick = a => a[Math.floor(r() * a.length)];
  const st = STYLES.find(s => s.id === o.style) || STYLES[0], mood = MOODS.find(m => m.id === o.mood) || MOODS[0], band = BANDS[st.id], E = clamp(o.energy ?? .5, 0, 1), bar = song.beatsPerBar;
  song.bpm = o.bpm || Math.round(st.bpm * mood.speed * (.96 + E * .08)); song.swing = st.swing || 0;
  song.key = { root: o.root ?? pick(mood.roots), mode: mood.mode }; song.chords = [...pick(mood.chords)];
  if (!PROGRESSIONS[mood.mode].length) song.chords = [0, 3, 4, 0];
  const name = `${pick(NAMES[0])} ${pick(NAMES[1])}`; song.name = name; song.meta.title = name;
  const want = k => o.parts?.[k] !== false, has = (k, p) => want(k) && r() < p;
  const ci = Math.floor(r() * band.chords.length), hall = (mix, room = 'hall') => ({ reverb: { room: mood.space > .2 || band.far ? 'space' : room, mix: clamp(mix + (mood.space || 0), 0, .7) } });
  const roles = [];
  const add = (role, kind, sound, label, extra) => { const tr = song.addTrack({ kind, name: tt(label), [kind === 'drums' ? 'kit' : 'inst']: sound, ...extra }); if (kind === 'inst') tr.sound.tone = clamp(mood.bright * (role === 'bass' ? .4 : 1), -1, 1); tr.vol = FADER[role] - (sound === 'boom' && role === 'bass' ? 4 : 0); tr.role = sound === 'brush' ? 'percussion' : role; roles.push([role, tr]); return tr; };
  if (want('drums')) add('drums', 'drums', st.kit, 'Drums', { fx: band.fx?.drums || {} });
  const drumId = roles[0]?.[0] === 'drums' ? roles[0][1].id : null, pump = band.pump && drumId ? { duck: { src: drumId, amount: band.pump } } : {};
  if (want('bass')) add('bass', 'inst', pick(band.bass), 'Bass', { fx: { ...band.fx?.bass, ...pump } });
  if (want('chords')) add('chords', 'inst', band.chords[ci], 'Chords', { fx: { ...band.fx?.chords, ...hall(.2, 'plate'), ...pump }, pan: r() < .5 ? -.12 : .12 });
  if (want('chords') && (E > .45 || band.far || mood.space)) add('pad', 'inst', pick(band.pad.filter(x => x !== band.chords[ci])), 'Pad', { fx: { eq: { cut: 180 }, ...hall(.35), ...pump } });
  if (has('arp', .55 + E * .4)) add('arp', 'inst', pick(band.arp), 'Arpeggio', { fx: { delay: D(.22), ...hall(.2) }, pan: r() < .5 ? -.35 : .35 });
  if (want('lead')) add('lead', 'inst', pick(band.lead), 'Melody', { fx: { delay: D(.16), ...hall(.24) } });
  if (band.power && want('chords')) { add('power', 'inst', 'crunch', 'Rhythm guitar', { fx: { eq: { cut: 90, mid: 1 }, reverb: { room: 'room', mix: .1 } }, pan: -.4 }); }

  const S = k => seed + { drums: 1, bass: 2, chords: 3, pad: 4, arp: 5, lead: 6, hook: 7, bridge: 8 }[k] * 1009;
  const grooves = LOOPS.filter(l => l.style === st.id && l.kind === 'drums' && !/fill|only|Congas|Claps/i.test(l.name)), g0 = Math.floor(r() * grooves.length), seventh = !!(band.seventh || mood.seventh), power = LOOPS.filter(l => l.power);
  const total = (o.seconds || 120) / 60 * song.bpm / bar; let at = 0, verse = 0;
  const list = form(total);
  list.forEach(([kind, bars], i) => {
    const plan = PLAN[kind], len = bars * bar, e = clamp(E + plan.e, .05, 1), next = list[i + 1]; if (kind === 'Verse') verse++;
    song.sections.push({ id: `s${i}`, name: tt(kind), start: at, len });
    for (const [role, tr] of roles) {
      let on = plan[role === 'power' ? 'pad' : role];
      if (role === 'lead' && kind === 'Verse' && verse === 1 && E < .35) on = 0;
      if (role === 'drums' && kind === 'Intro' && E > .7) on = 1;
      if (role === 'power') on = kind === 'Chorus' || (kind === 'Verse' && E > .55);
      if (role === 'chords' && kind === 'Intro' && roles.some(x => x[0] === 'arp') && r() < .3) on = 0;
      if (role === 'pad' && kind === 'Verse' && band.far) on = 1;
      if (!on) continue;
      const put = (from, n, lib, label) => { const c = song.addLoop(tr.id, from, { id: lib, name: label }); c.len = n; c.name = label; return c; };
      if (role === 'drums') {
        // Four-bar phrases; the last one before a change gets a fill, the first of a chorus a crash
        const base = grooves[(g0 + (kind === 'Chorus' ? 1 : 0)) % grooves.length].id;
        for (let b = 0; b < bars; b += 4) put(at + b * bar, Math.min(4, bars - b) * bar, genId('drums', { seed: S('drums') + (kind === 'Chorus' ? 50 : 0), base, energy: e, fill: b + 4 >= bars && !!next && bars >= 4, crash: b === 0 && kind === 'Chorus' }), tt('Drums'));
      } else if (role === 'power') put(at, len, power[kind === 'Chorus' ? 0 : 1].id, tt('Rhythm guitar'));
      else {
        const spec = {
          bass: () => genId('bass', { seed: S('bass') + (kind === 'Chorus' ? 40 : 0), energy: clamp(e * (band.bassEnergy || 1), .1, 1), push: band.bassPush ?? mood.push, style: band.bassStyle || 'simple', long: !!band.bassLong }),
          chords: () => genId('chords', { seed: S('chords'), energy: e, feel: band.far || kind === 'Intro' ? 'long' : band.feel[ci % band.feel.length], seventh, center: 62, v: 82 }),
          pad: () => genId('chords', { seed: S('pad'), feel: 'long', seventh: false, center: kind === 'Chorus' ? 67 : 62, v: 76 }),
          arp: () => genId('arp', { seed: S('arp'), energy: e, center: 74 }),
          lead: () => genId('melody', { seed: kind === 'Chorus' ? S('hook') : kind === 'Bridge' ? S('bridge') : S('lead'), energy: clamp(e * (band.far ? .5 : .85), .08, .9), push: mood.push, center: kind === 'Chorus' ? 77 : 72 }),
        }[role];
        put(at, len, spec(), tr.name);
      }
      // Build-ups open a filter
      if (kind === 'Build-up' && ['chords', 'arp', 'pad'].includes(role)) tr.auto.filter.push({ b: at, v: .45 }, { b: at + len - .01, v: 1 });
      if (kind === 'Outro') tr.auto.vol.push({ b: at + len / 2, v: 1 }, { b: at + len, v: .25 });
    }
    at += len;
  });
  // A filter lane that starts later must begin fully open
  for (const [, tr] of roles) if (tr.auto.filter.length && tr.auto.filter[0].b > 0) tr.auto.filter.unshift({ b: Math.max(0, tr.auto.filter[0].b - .01), v: 1 });
  song.made = { ...o, seed }; song.master.style = 'natural'; song.loop = { on: false, s: 0, e: 4 * bar }; song.sel = []; song.trackId = song.tracks[0]?.id || null;
  return song;
}
