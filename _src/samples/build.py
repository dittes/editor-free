#!/usr/bin/env python3
"""Builds the recorded instruments and drum kits of Music Studio from free sample libraries.

    python3 _src/samples/build.py <folder with the libraries> [pack ...]

The libraries (sources.json) are git repositories; clone each into <folder>/<owner>_<repo>.
Every recording is trimmed, tuned, brought to the same loudness and, for held notes, given a
seamless loop. A pack is one file: four bytes with the length of the list, the list as JSON,
then the notes as MP3. Only public domain (CC0) collections are used, so no credit has to be
shown anywhere.
"""

import json
import re
import statistics
import struct
import sys
from pathlib import Path

import numpy as np

from audio import (SR, compress, cut, early_pitch_error, envelope, freq, load, loudness, make_loop, mp3, note_number, octave_vote, onset,
                   peak, pitch_error, saturate, shelf, shift, stereo, together, level_out)

HERE = Path(__file__).parent
OUT = HERE.parent.parent / 'music' / 'samples'
SOURCES = json.loads((HERE / 'sources.json').read_text())
LEAD = .012      # silence before every sound, so that MP3 cannot blur the attack
TARGET = -20     # loudness every note is played at


def folder(source):
    return LIBRARIES / SOURCES[source]['repo'].replace('/', '_')


class Pack:
    def __init__(self, name, quality=2):
        self.name, self.quality, self.zones, self.data = name, quality, [], b''

    def add(self, x, zone, loop=None, window=(0, .4)):
        """x starts at the attack. zone: p (note) or k (drum key), v (loudest velocity it is used for)."""
        top = np.abs(x).max()
        gain = 10 ** ((TARGET - loudness(x, *window)) / 20) * top / .9
        x = np.concatenate([np.zeros((int(LEAD * SR), x.shape[1])), x / top * .9])
        e = envelope(x)
        mark = int(np.argmax(e > .25 * e[:int(.4 * SR)].max())) / SR
        blob = mp3(x, self.quality)
        entry = {**zone, 'at': len(self.data), 'len': len(blob), 'on': round(mark, 5), 'g': round(float(gain), 4)}
        if loop:
            entry['loop'] = [round(t + LEAD, 5) for t in loop]
        self.zones.append(entry)
        self.data += blob

    def save(self):
        head = json.dumps({'zones': self.zones}, separators=(',', ':')).encode()
        OUT.mkdir(exist_ok=True)
        (OUT / f'{self.name}.pack').write_bytes(struct.pack('<I', len(head)) + head + self.data)
        print(f'{self.name}: {len(self.zones)} sounds, {(len(head) + len(self.data)) / 1e6:.1f} MB')


# ─── Instruments ──────────────────────────────────────────────────────────────

def collect(source, pattern, layers, note=note_number):
    """{note: [file per layer]} for files whose path matches; group n is the note, group l the layer."""
    root, found = folder(source), {}
    for f in sorted(root.rglob('*')):
        m = re.search(pattern, f.relative_to(root).as_posix())
        if m and f.is_file():
            layer = m.groupdict().get('l') or layers[0]
            if layer in layers:
                found.setdefault(note(m['n']), {}).setdefault(layer, f)
    if not found:
        raise SystemExit(f'No files for {pattern}')
    # Libraries count octaves differently: listen to what the notes really are
    votes = [v for p, by in found.items() if (v := octave_vote(load(next(iter(by.values()))), p)) is not None]
    o = statistics.mode(votes) if votes else 0
    print(f'  {source}: {len(found)} notes, octave {o:+d} ({votes.count(o)} of {len(votes)} agree)')
    return {p + 12 * o: [by.get(x) for x in layers] for p, by in sorted(found.items())}


def thin(notes, step):
    keep, last = {}, -99
    for p, files in notes.items():
        if p - last >= step or p == max(notes):
            keep[p], last = files, p
    return keep


def note(x, p, thr=.02, seconds=6, tune=True, mono=False):
    """From the attack until it has died away, in tune."""
    x = x[max(0, onset(x, thr) - int(.003 * SR)):]
    if tune:
        c = pitch_error(x, p)
        if 3 < abs(c) < 55:
            x = shift(x, -c / 100)
    x = x.mean(axis=1, keepdims=True) if mono else together(x)
    x = cut(x, max(25, freq(p) * .55), order=2)
    e = envelope(x, .05)
    loud = np.nonzero(e > e.max() * .003)[0]
    n = min(len(x), int(seconds * SR), loud[-1] + int(.05 * SR) if len(loud) else len(x))
    x = x[:n]
    f = int(min(.35 * n, .8 * SR))
    x[n - f:] *= (np.cos(np.linspace(0, np.pi, f)) * .5 + .5)[:, None]
    a = int(.0015 * SR)
    x[:a] *= np.linspace(0, 1, a)[:, None]
    return x


def struck(name, source, pattern, layers, tops, *, step=3, seconds=lambda p: 6, low=0, high=127, tune=True, mono=False,
           quality=2, shape=None, note_of=note_number, thr=.02):
    """Plucked and struck instruments: every note rings out."""
    pack = Pack(name, quality)
    notes = {p: f for p, f in collect(source, pattern, layers, note_of).items() if low <= p <= high}
    for p, files in thin(notes, step).items():
        for f, v in zip(files, tops):
            if f:
                x = note(load(f), p, thr, seconds(p), tune, mono)
                pack.add(shape(x, p) if shape else x, {'p': p, 'v': v})
    pack.save()


def held_note(x, p, thr=.06, end=4.6, tune=True):
    x = x[max(0, onset(x, thr) - int(.004 * SR)):]
    if tune:
        c = pitch_error(x, p)
        if 3 < abs(c) < 55:
            x = shift(x, -c / 100)
    x = cut(x, max(30, freq(p) * .6), order=2)
    x = together(x)
    # Leave out the end of the bow or breath
    e = envelope(x, .08)
    body = np.median(e[int(.3 * SR):int(.8 * len(e))])
    n = np.nonzero(e > body * .6)[0][-1]
    x = level_out(x[:max(int(1.2 * SR), n - int(.15 * SR))])
    a = int(.003 * SR)
    x[:a] *= np.linspace(0, 1, a)[:, None]
    return make_loop(x, start=min(1.3, len(x) / SR * .4), end=end)


def held(name, parts, tops, *, step=3, low=0, high=127, quality=3, end=4.6):
    """Bowed and blown instruments. parts: (source, pattern, layers, lowest note, highest note)."""
    pack, fits = Pack(name, quality), []
    for source, pattern, layers, lo, hi in parts:
        notes = {p: f for p, f in collect(source, pattern, layers).items() if lo <= p <= hi}
        for p, files in thin(notes, step).items():
            for f, v in zip(files, tops):
                if f:
                    x, loop, r = held_note(load(f), p, end=end)
                    fits.append(r)
                    pack.add(x, {'p': p, 'v': v}, loop, (.25, 1.3))
    print(f'  loops fit {statistics.median(fits):.2f} (worst {min(fits):.2f})')
    pack.save()


def amp(x, drive, warmth=0.0):
    """A guitar amplifier: tight low end, two valve stages, a loudspeaker."""
    x = cut(x, 110, order=2)
    x = peak(x, 750, 5, .7)
    x = saturate(x, drive, .15 + warmth)
    x = saturate(cut(x, 90), 2.2, .1)
    return speaker(x)


def speaker(x):
    x = cut(x, 75, order=2)
    x = peak(peak(peak(x, 110, 1, 1), 300, -5, .7), 2800, 6, .8)
    return cut(x, 6200, 'lowpass', 4)


def brass_section():
    """Trumpets, trombone and horn together on every note."""
    vsco = r'^Brass/'
    tpt = collect('vsco', vsco + r'Trumpet/sus/.*_sus_(?P<n>[A-G]#?\d)_v(?P<l>\d)', ['1', '3'])
    tbn = collect('vsco', vsco + r'Tenor Trombone/sus/.*_sus_(?P<n>[A-G]#?\d)_v(?P<l>\d)', ['1', '3'])
    hrn = collect('vsco', vsco + r'F Horn/sus/.*_sus_(?P<n>[A-G]#?\d)_v(?P<l>\d)', ['1', '3'])
    pack = Pack('brass', 3)

    def voice(group, p, i, reach):
        q = min(group, key=lambda n: abs(n - p))
        f = group[q][i] or group[q][0] or group[q][1]
        if abs(q - p) > reach:
            return None
        x = held_note(load(f), q, thr=.12)[0]
        x = stereo(shift(x, p - q))
        return x * 10 ** ((TARGET - loudness(x, .2, 1.2)) / 20)
    for p in range(40, 86, 3):
        for i, v in enumerate((85, 127)):
            parts = [(voice(tpt, p, i, 4), 1, -.35), (voice(tpt, p + (1 if p < 80 else -1), i, 4), .7, .4), (voice(tbn, p, i, 4), .9, .3), (voice(hrn, p, i, 3), .6, -.1)]
            # The second trumpet comes from the neighbouring recording, so that two players are heard
            if parts[1][0] is not None:
                parts[1] = (shift(parts[1][0], -1 if p < 80 else 1), .7, .4)
            parts = [q for q in parts if q[0] is not None]
            n = min(len(q[0]) for q in parts)
            x = sum(q[:n] * g * np.array([1 - max(0, pan), 1 + min(0, pan)]) for q, g, pan in parts)
            x, loop, _ = make_loop(x, start=min(1.3, n / SR * .4), end=4.2)
            pack.add(x, {'p': p, 'v': v}, loop, (.15, 1.2))
    pack.save()


def crunch_guitar():
    """The electric guitar twice through a loud amplifier, one player on each side."""
    pack = Pack('crunch', 3)
    takes = [collect('emily', rf'^notes/(?P<n>[a-g]b?\d)_(?P<l>f)_rr{r}', ['f']) for r in (1, 2)]
    for p in thin(takes[0], 3):
        sides = []
        for t in takes:
            x = note(load(t[p][0]), p, .02, 5, mono=True)
            sides.append(compress(amp(x, 14), -9, 3, .004, .15)[:, 0])
        n = min(map(len, sides))
        a, b = (s[:n] / np.sqrt(np.mean(s[:SR] ** 2)) for s in sides)
        x = np.stack([a + .18 * b, b + .18 * a], axis=1)
        x[-int(.4 * SR):] *= np.linspace(1, 0, int(.4 * SR))[:, None]
        pack.add(x, {'p': p, 'v': 127}, window=(.02, .8))
    pack.save()


def instruments():
    yield 'piano', lambda: struck('piano', 'vcsl', r'Grand Piano, Steinway B/Sus/JHPiano_Sus_Close_(?P<n>[A-G]#?\d)_(?P<l>vl[234])_rr1', ['vl2', 'vl3', 'vl4'], [62, 96, 127],
                                  tune=False, seconds=lambda p: float(np.interp(p, [21, 48, 72, 96, 108], [9, 8, 5.5, 2.6, 1.6])), quality=3)
    yield 'epiano', electric_piano
    yield 'nylon', lambda: struck('nylon', 'spanish', r'^samples/(?P<n>[A-G]#?\d)\.flac', ['x'], [127], seconds=lambda p: 5.5, step=2)
    yield 'steel', lambda: struck('steel', 'gmbank', r'MartinGM2_\d+_+(?P<n>[A-G]b?\d)_1\.wav', ['x'], [127], seconds=lambda p: 5)
    yield 'eguitar', lambda: struck('eguitar', 'emily', r'^notes/(?P<n>[a-g]b?\d)_(?P<l>p|mf|f)_rr1', ['p', 'mf', 'f'], [70, 104, 127], seconds=lambda p: 5,
                                    mono=True, shape=lambda x, p: speaker(peak(saturate(x, 1.3), 3000, 3, .7)))
    yield 'crunch', crunch_guitar
    yield 'harp', lambda: struck('harp', 'vcsl', r'Concert Harp/KSHarp_(?P<n>[A-G]#?\d)_(?P<l>mf|f)1', ['mf', 'f'], [88, 127], seconds=lambda p: float(np.interp(p, [30, 90], [6, 2.5])), quality=3)
    yield 'bass', lambda: struck('bass', 'darkblack', r'darkblack/reg/darkblack_(?P<n>[a-g]b?\d)_(?P<l>p|mf|f)_rr1', ['p', 'mf', 'f'], [70, 104, 127], mono=True, seconds=lambda p: 4.5,
                                 shape=lambda x, p: compress(peak(peak(shelf(x, 90, 1.5), 800, 4, .8), 230, -4, .9), -10, 2.5, .012, .15))
    yield 'pickbass', lambda: struck('pickbass', 'growly', r'^sustain/(?P<n>[a-g]b?\d)_(?P<l>p|f|ff)_rr1', ['p', 'f', 'ff'], [70, 104, 127], mono=True, seconds=lambda p: 4.5,
                                     shape=lambda x, p: compress(cut(peak(peak(peak(saturate(x, 1.8), 230, -4, .9), 1100, 4, .8), 2800, 4, .9), 7000, 'lowpass'), -10, 3, .01, .15))
    yield 'upright', lambda: struck('upright', 'meat', r'Samples/pizz/(?P<n>[a-g]b?\d)_(?P<l>vl[1-4])_rr1', ['vl2', 'vl3', 'vl4'], [70, 104, 127], mono=True, seconds=lambda p: 3.5,
                                    shape=lambda x, p: compress(x, -10, 2, .015, .15))
    yield 'vibes', lambda: struck('vibes', 'vcsl', r'Vibraphone/Soft Mallets/Vibes_soft_(?P<n>[A-G]#?\d)_(?P<l>v[12])', ['v1', 'v2'], [84, 127], seconds=lambda p: 6, quality=3)
    yield 'marimba', lambda: struck('marimba', 'vcsl', r'Marimba/Marimba_hit_Outrigger_(?P<n>[A-G]#?\d)_(?P<l>soft|med|loud)', ['soft', 'med', 'loud'], [62, 100, 127], seconds=lambda p: 2.5)
    yield 'bells', lambda: struck('bells', 'vcsl', r'Hand Chimes/sus_(?P<n>[A-G]#?\d)_r01_main', ['x'], [127], seconds=lambda p: 6, quality=3)
    yield 'pizz', lambda: pizzicato()
    yield 'strings', lambda: held('strings', [
        ('vsco', r'Cello Section/susvib/susvib_(?P<n>[A-G]#?\d)_(?P<l>v[13])', ['v1', 'v3'], 24, 53),
        ('vsco', r'Viola Section/susvib/.*_susvib_(?P<n>[A-G]#?\d)_(?P<l>v[12])', ['v1', 'v2'], 54, 61),
        ('vsco', r'Violin Section/susVib/.*_susVib_(?P<n>[A-G]#?\d)_(?P<l>v[12])', ['v1', 'v2'], 62, 100)], [84, 127])
    yield 'violin', lambda: held('violin', [('vsco', r'Solo Violin/Arco Vib/LLVln_ArcoVib_(?P<n>[A-G]#?\d)_(?P<l>p|f)', ['p', 'f'], 0, 127)], [84, 127])
    yield 'flute', lambda: held('flute', [('vsco', r'Flute/susvib/LDFlute_susvib_(?P<n>[A-G]#?\d)_v1_1', ['x'], 0, 127)], [127])
    yield 'clarinet', lambda: held('clarinet', [('vsco', r'Clarinet/susLong/DCClar_susLong_(?P<n>[A-G]#?\d)_(?P<l>v[123])', ['v1', 'v3'], 0, 127)], [84, 127])
    yield 'sax', lambda: held('sax', [('weresax', r'Samples/alto/(?P<n>[a-g]b?\d)_(?P<l>p|f)_rr1_cnd', ['p', 'f'], 0, 127)], [84, 127])
    yield 'brass', brass_section


def electric_piano():
    """Recorded in one strength. Playing softer makes the tines rounder, playing harder makes the pickups growl."""
    pack = Pack('epiano', 3)
    for p, (f,) in collect('gmbank', r'005-Electric Piano 1/A_\d+_+(?P<n>[A-G][#b]?\d)_\d\.wav', ['x']).items():
        x = note(load(f), p, .02, float(np.interp(p, [28, 60, 90], [6.5, 5, 2.5])))
        x = x / np.abs(x).max()
        pack.add(shelf(x, 900, -7, high=True), {'p': p, 'v': 62})
        pack.add(x, {'p': p, 'v': 100})
        pack.add(cut(saturate(x, 1.6, .25), max(25, freq(p) * .55)), {'p': p, 'v': 127})
    pack.save()


def pizzicato():
    pack = Pack('pizz', 2)
    for pattern, layers, lo, hi in [
            (r'Cello Section/pizzT/pizzT_(?P<n>[A-G]#?\d)_(?P<l>v[12])_RR1', ['v1', 'v2'], 24, 53),
            (r'Viola Section/pizz/.*_pizz_(?P<n>[A-G]#?\d)_(?P<l>v[12])_rr1', ['v1', 'v2'], 54, 61),
            (r'Violin Section/Pizz/.*_Pizz_(?P<n>[A-G]#?\d)_(?P<l>v[12])_rr1', ['v1', 'v2'], 62, 100)]:
        for p, files in thin({p: f for p, f in collect('vsco', pattern, layers).items() if lo <= p <= hi}, 3).items():
            for f, v in zip(files, (84, 127)):
                if f:
                    x = note(load(f), p, .04, 2)
                    # The notes are short: tuned once more by the part that is heard
                    x = shift(x, -early_pitch_error(x, p) / 100)
                    pack.add(x, {'p': p, 'v': v}, window=(0, .25))
    pack.save()


# ─── Drums ────────────────────────────────────────────────────────────────────

def hits(source, mics, pattern):
    """All hits of one drum, soft to loud, as [{microphone: file}]. mics: {name: (folder, prefix)}."""
    root, found = folder(source), []
    first = next(iter(mics))
    for f in sorted((root / mics[first][0]).glob('*')):
        m = re.fullmatch(re.escape(mics[first][1]) + pattern, f.name)
        if m:
            files = {k: root / d / (pre + f.name[len(mics[first][1]):]) for k, (d, pre) in mics.items()}
            if all(p.exists() for p in files.values()):
                found.append((int(m.groupdict().get('v') or 0), int(m.groupdict().get('r') or 0), files))
    if not found:
        raise SystemExit(f'No files for {source} {mics} {pattern}')
    return [f for *_, f in sorted(found, key=lambda t: t[:2])]


def pad(pack, key, takes, mix, *, layers=4, rounds=3, seconds=1.5, shape=None, tail=.25, thr=.05, floor=.15):
    """Puts one drum into a kit: a few strengths, several different hits of each. The softest takes are left out."""
    takes = takes[int(len(takes) * floor):] if len(takes) > layers * rounds else takes
    layers = min(layers, len(takes))
    groups = [g for g in np.array_split(np.arange(len(takes)), layers) if len(g)]
    for i, g in enumerate(groups):
        v = round(127 - (len(groups) - 1 - i) * 82 / len(groups))
        for r, j in enumerate(sorted({int(q) for q in np.linspace(g[0], g[-1], min(rounds, len(g))).round()})):
            tracks = [stereo(load(f)) * mix[k] for k, f in takes[j].items()]
            n = min(map(len, tracks))
            x = sum(t[:n] for t in tracks)
            x = x[max(0, onset(x, thr) - int(.002 * SR)):][:int(seconds * SR)]
            x = cut(x, 32)
            if shape:
                x = shape(x)
            e = envelope(x, .02)
            n = min(len(x), int(np.nonzero(e > e.max() * .004)[0][-1]) + 400)
            x = x[:n]
            f = int(min(tail * SR, n * .5))
            x[n - f:] *= np.linspace(1, 0, f)[:, None] ** 1.5
            x[:30] *= np.linspace(0, 1, 30)[:, None]
            pack.add(x, {'k': key, 'v': v, 'r': r}, window=(0, .12))


def hats(open_db=0):
    return lambda x: shelf(cut(x, 350, order=2), 9000, 4 + open_db, high=True)


VIRT = r'_vl(?P<v>\d+)(?:_rr(?P<r>\d+))?\.flac'
RUST = r'_vl(?P<v>\d+)_rr(?P<r>\d+)\.flac'


def percussion(pack, dirt=None):
    """Shaker, conga and cowbell, the same for all recorded kits."""
    then = dirt or (lambda x: x)
    P = 'Samples/perc/mid/'
    pad(pack, 70, hits('virtuosity', {'m': (P + 'shaker', 'LShaker_Shake1')}, r'[DU]_rr(?P<r>\d+)_Mid\.wav'), {'m': 1}, layers=1, rounds=4, seconds=.4, tail=.08, thr=.12, shape=lambda x: then(cut(x, 900)))
    pad(pack, 63, hits('virtuosity', {'m': (P + 'conga', 'Conga_22_HitN_')}, r'(?P<v>\d+)_\d+_rr(?P<r>\d+)_Mid\.wav'), {'m': 1}, layers=3, rounds=3, seconds=1, shape=lambda x: then(cut(x, 90)))
    pad(pack, 56, hits('virtuosity', {'m': (P + 'cowbell', 'Cowbell1_Normal_v')}, r'(?P<v>\d+)_rr(?P<r>\d+)_Mid\.wav'), {'m': 1}, layers=2, rounds=2, seconds=.9, shape=lambda x: then(cut(x, 250)))


def claps(pack, then=lambda x: x):
    pad(pack, 39, hits('vcsl', {'m': ('Idiophones/Struck Idiophones/Claps', 'Clap')}, r'_rr(?P<r>\d+)\.wav'), {'m': 1}, layers=1, rounds=4, seconds=.7,
        shape=lambda x: then(compress(peak(cut(x, 350), 1300, 3, .8), -12, 3, .003, .08)))


def virtuosity(name, mics, mix, shapes, extra=None, snare='center'):
    pack = Pack(name, 1)

    def of(drum, article, part):
        return hits('virtuosity', {m: (f'Samples/{m}/{drum}', f'{m}_{article}') for m in mics if m in mix[part]}, VIRT)
    m = mix.get
    pad(pack, 36, of('kick', 'kick_snon', 'kick'), m('kick'), layers=4, rounds=3, seconds=.8, shape=shapes['kick'])
    pad(pack, 38, of('snare', f'snare_{snare}', 'snare'), m('snare'), layers=5, rounds=3, seconds=.9, shape=shapes['snare'])
    pad(pack, 37, of('snare', 'snare_crossstick', 'snare'), m('snare'), layers=3, rounds=2, seconds=.5, shape=shapes['rim'])
    pad(pack, 42, of('hh', 'hh_closed', 'cym'), m('cym'), layers=4, rounds=4, seconds=.5, shape=shapes['hat'])
    pad(pack, 46, of('hh', 'hh_open', 'cym'), m('cym'), layers=3, rounds=2, seconds=1.8, shape=shapes['hat'])
    pad(pack, 45, of('ltom', 'ltom_center', 'tom'), m('tom'), layers=4, rounds=2, seconds=1.4, shape=shapes['tom'])
    pad(pack, 47, of('htom', 'htom_center', 'tom'), m('tom'), layers=4, rounds=2, seconds=1.2, shape=lambda x: shapes['tom'](shift(x, -2.5)))
    pad(pack, 50, of('htom', 'htom_center', 'tom'), m('tom'), layers=4, rounds=2, seconds=1.2, shape=shapes['tom'])
    pad(pack, 51, of('ride', 'ride_ride', 'cym'), m('cym'), layers=3, rounds=2, seconds=3, tail=1, shape=shapes['cym'])
    pad(pack, 49, of('crash', 'crash_crash', 'cym'), m('cym'), layers=2, rounds=2, seconds=4, tail=1.5, shape=shapes['cym'])
    (extra or (lambda q: (percussion(q), claps(q))))(pack)
    pack.save()


def studio_kit():
    """Close and clear, mixed like a finished record."""
    virtuosity('kit-studio', ['kickmic', 'mid', 'oh'], {'kick': {'kickmic': 1, 'mid': .35, 'oh': .25}, 'snare': {'mid': 1, 'oh': .8, 'kickmic': .15}, 'tom': {'mid': 1, 'oh': .7}, 'cym': {'mid': .5, 'oh': 1}}, {
        'kick': lambda x: compress(peak(peak(peak(x, 62, 5, 1), 330, -6, .9), 3800, 6, .8), -9, 3, .008, .08),
        'snare': lambda x: compress(shelf(peak(peak(cut(x, 95), 210, 3, 1), 480, -3, 1.2), 5500, 4, high=True), -10, 3, .006, .09),
        'rim': lambda x: shelf(cut(x, 200), 5000, 3, high=True),
        'hat': hats(), 'cym': lambda x: shelf(cut(x, 280), 8000, 4, high=True),
        'tom': lambda x: compress(peak(peak(peak(cut(x, 55), 100, 4, 1), 400, -5, .9), 4000, 4, .8), -10, 2.5, .008, .12)})


def lofi_kit():
    """The kit's own worn microphone, then a tired sampler."""
    def dirt(x):
        x = saturate(cut(cut(x, 60), 7200, 'lowpass', 4), 2.4)
        m = np.abs(x).max()
        return cut(np.round(x / m * 110) / 110 * m, 9000, 'lowpass')
    virtuosity('kit-lofi', ['lofi'], {k: {'lofi': 1} for k in ('kick', 'snare', 'tom', 'cym')}, {
        'kick': lambda x: dirt(compress(peak(peak(x, 75, 6, 1), 400, -3, 1), -8, 4, .006, .07)),
        'snare': lambda x: dirt(compress(peak(x, 190, 3, 1), -10, 3, .005, .08)),
        'rim': dirt, 'hat': lambda x: dirt(cut(x, 500)), 'cym': lambda x: dirt(cut(x, 300)), 'tom': dirt},
        extra=lambda q: (percussion(q, dirt), claps(q, dirt)))


def rusty(name, room, shapes, brush=False):
    """Big Rusty Drums: a 24 inch kick, 14 inch snare and heavy cymbals."""
    pack = Pack(name, 1)
    S = 'Samples/'
    root = folder('rusty')

    def of(drum, art, mics):
        sample = next(iter(sorted((root / S / drum / art / mics[0]).glob('*_vl1_rr1.flac'))))
        pre = sample.name[:-len('_vl1_rr1.flac')]
        out = {}
        for m in mics:
            q = next(iter(sorted((root / S / drum / art / m).glob('*_vl1_rr1.flac')))).name[:-len('_vl1_rr1.flac')]
            out[m] = (f'{S}{drum}/{art}/{m}', q)
        assert pre
        return hits('rusty', out, RUST)
    b = 'brush' if brush else 'center'
    pad(pack, 36, of('kick_24', 'kick', ['kick', 'oh']), {'kick': 1, 'oh': room}, layers=4, rounds=3, seconds=1, shape=shapes['kick'])
    pad(pack, 38, of('snare_14', b, ['top', 'btm', 'oh']), {'top': 1, 'btm': .5, 'oh': room * 1.3}, layers=5, rounds=3, seconds=1.1, shape=shapes['snare'])
    pad(pack, 37, of('snare_14', 'sidestick', ['top', 'oh']), {'top': 1, 'oh': room}, layers=3, rounds=2, seconds=.6, shape=shapes['rim'])
    pad(pack, 42, of('hihat_14', 'tc_brush' if brush else 'tc', ['cl', 'oh']), {'cl': 1, 'oh': room}, layers=4, rounds=4, seconds=.6, shape=shapes['hat'])
    pad(pack, 46, of('hihat_14', 'open_brush' if brush else 'open', ['cl', 'oh']), {'cl': 1, 'oh': room}, layers=3, rounds=2, seconds=2, shape=shapes['hat'])
    for key, drum in ((45, 'tom_18'), (47, 'tom_15'), (50, 'tom_14')):
        pad(pack, key, of(drum, b, ['cl', 'oh']), {'cl': 1, 'oh': room}, layers=3, rounds=2, seconds=1.6, shape=shapes['tom'])
    pad(pack, 51, of('ride_22', 'brush' if brush else 'rd', ['cl', 'oh']), {'cl': .7, 'oh': 1}, layers=3, rounds=2, seconds=3.2, tail=1, shape=shapes['cym'])
    pad(pack, 49, of('crash_17', 'brush' if brush else 'cr', ['cl', 'oh']), {'cl': .6, 'oh': 1}, layers=2, rounds=2, seconds=4, tail=1.5, shape=shapes['cym'])
    percussion(pack)
    claps(pack)
    pack.save()


def rock_kit():
    rusty('kit-rock', .9, {
        'kick': lambda x: saturate(compress(peak(peak(peak(x, 60, 5, 1), 380, -7, .9), 3500, 8, .8), -10, 4, .009, .1), 1.6),
        'snare': lambda x: saturate(compress(shelf(peak(peak(cut(x, 90), 200, 4, 1), 550, -3, 1), 5000, 4, high=True), -12, 4, .007, .12), 1.5),
        'rim': lambda x: compress(cut(x, 180), -10, 3), 'hat': hats(), 'cym': lambda x: compress(shelf(cut(x, 250), 8000, 5, high=True), -12, 2, .01, .2),
        'tom': lambda x: compress(peak(peak(peak(cut(x, 50), 90, 5, 1), 400, -6, .9), 3800, 5, .8), -11, 3.5, .009, .16)})


def jazz_kit():
    soft = lambda x: cut(x, 45)
    rusty('kit-brush', .8, {'kick': lambda x: peak(soft(x), 90, 3, 1), 'snare': lambda x: shelf(cut(x, 120), 6000, 3, high=True), 'rim': lambda x: cut(x, 180),
                            'hat': hats(1), 'cym': lambda x: shelf(cut(x, 250), 8000, 4, high=True), 'tom': soft}, brush=True)


def electric_extras():
    """Real claps, cymbals and percussion for the electronic kits, whose other drums are calculated."""
    pack = Pack('kit-extras', 1)
    claps(pack, lambda x: shelf(compress(x, -8, 5, .002, .06), 6000, 4, high=True))
    percussion(pack)
    for key, drum, art, sec, n in ((51, 'ride', 'ride_ride', 2.2, 2), (49, 'crash', 'crash_crash', 3.6, 1)):
        takes = hits('virtuosity', {m: (f'Samples/{m}/{drum}', f'{m}_{art}') for m in ('mid', 'oh')}, VIRT)
        pad(pack, key, takes, {'mid': .4, 'oh': 1}, layers=n, rounds=2, seconds=sec, tail=1.2, floor=.4, shape=lambda x: shelf(cut(x, 600, order=4), 8000, 5, high=True))
    pack.save()


KITS = {'kit-studio': studio_kit, 'kit-lofi': lofi_kit, 'kit-rock': rock_kit, 'kit-brush': jazz_kit, 'kit-extras': electric_extras}


def main():
    global LIBRARIES
    LIBRARIES = Path(sys.argv[1])
    jobs = {**dict(instruments()), **KITS}
    for name in sys.argv[2:] or jobs:
        jobs[name]()


if __name__ == '__main__':
    main()
