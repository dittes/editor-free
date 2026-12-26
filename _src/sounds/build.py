#!/usr/bin/env python3
"""Calculates every instrument and drum of Music Studio. Nothing is recorded or taken from elsewhere.

    python3 _src/sounds/build.py [pack ...]        (needs numpy, scipy, numba and ffmpeg)

notes.py holds the instruments, drums.py the kits, synth.py and audio.py what they are made with.
A pack (music/samples/*.pack) is one file: four bytes with the length of the list, the list as JSON,
then the notes as MP3. After a change, raise VERSION in music/js/samples.js and measure the levels
again (REC_LEVEL in instruments.js, REC_KIT_LEVEL in engine.js).
"""

import json
import struct
import sys
from multiprocessing import Pool
from pathlib import Path

import numpy as np

import drums
import notes
from audio import SR, envelope, loudness, mp3
from synth import random

OUT = Path(__file__).parent.parent.parent / 'music' / 'samples'
LEAD = 529 / SR      # silence before every sound, so that MP3 cannot blur the attack
LEAN = 1.2       # how much louder one side of a note may be, in dB
TARGET = -20     # loudness every note is played at

class Pack:
    def __init__(self, name, quality=2):
        self.name, self.quality, self.zones, self.data = name, quality, [], b''

    def add(self, x, zone, loop=None, window=(0, .4)):
        """x starts at the attack. zone: p (note) or k (drum key), v (loudest velocity it is used for)."""
        if 'p' in zone:      # the room may lean to one side, but notes must not jump from left to right
            left, right = (np.sqrt((x[:int(1.5 * SR), c] ** 2).mean()) for c in (0, 1))
            lean = 20 * np.log10(left / right)
            fix = 10 ** ((np.clip(lean, -LEAN, LEAN) - lean) / 40)
            x = x * [fix, 1 / fix]
        top = np.abs(x).max()
        gain = 10 ** ((TARGET - loudness(x, *window)) / 20) * top / .9
        x = np.concatenate([np.zeros((int(LEAD * SR), x.shape[1])), x / top * .9])
        e = envelope(x)
        mark = int(np.argmax(e > .25 * e[:int(.4 * SR)].max())) / SR
        blob = mp3(x, self.quality)
        entry = {**zone, 'at': len(self.data), 'len': len(blob), 'on': round(mark, 5), 'g': round(float(gain), 4)}
        if loop:
            entry['loop'] = [round(t + LEAD, 7) for t in loop]
        self.zones.append(entry)
        self.data += blob

    def save(self):
        head = json.dumps({'zones': self.zones}, separators=(',', ':')).encode()
        OUT.mkdir(exist_ok=True)
        (OUT / f'{self.name}.pack').write_bytes(struct.pack('<I', len(head)) + head + self.data)
        return (f'{self.name}: {len(self.zones)} sounds, {(len(head) + len(self.data)) / 1e6:.1f} MB')


# How many strengths an instrument has: (loudest velocity, how hard it is played)
SOFT, HARD = ((70, .3), (104, .65), (127, 1.0)), ((84, .4), (127, .9))
ONE = ((127, .7),)
# name: (function, lowest and highest note, steps between notes, (loudest velocity, how hard it is played) …, MP3 quality, seconds in which the loudness is measured)
NOTES = {
    'piano': (notes.piano, 22, 106, 3, ((56, .15), (84, .42), (108, .7), (127, 1.0)), 4, (0, .4)),
    'softpiano': (lambda p, h: notes.piano(p, h, soft=True), 22, 100, 4, ((84, .2), (127, .55)), 4, (0, .4)),
    'housepiano': (lambda p, h: notes.piano(p, h, bright=1.7), 28, 100, 3, ((127, 1.0),), 4, (0, .4)),
    'epiano': (notes.epiano, 28, 97, 3, SOFT, 4, (0, .4)),
    'dxpiano': (notes.glass, 30, 99, 3, HARD, 3, (0, .4)),
    'clav': (notes.clav, 30, 90, 3, HARD, 3, (0, .3)),
    'organ': (notes.organ, 30, 96, 4, ONE, 4, (.1, .8)),
    'nylon': (notes.nylon, 38, 89, 3, SOFT, 4, (0, .4)),
    'steel': (notes.steel, 38, 89, 3, SOFT, 4, (0, .4)),
    'eguitar': (notes.eguitar, 38, 92, 3, SOFT, 4, (0, .4)),
    'crunch': (notes.crunch, 34, 88, 4, ONE, 4, (.02, .8)),
    'harp': (notes.harp, 26, 101, 4, HARD, 4, (0, .4)),
    'pizz': (notes.pizz, 34, 91, 3, HARD, 3, (0, .25)),
    'strings': (notes.strings, 34, 97, 4, HARD, 5, (.2, 1.4)),
    'violin': (notes.violin, 54, 102, 4, HARD, 5, (.15, 1.2)),
    'bass': (notes.bass, 24, 60, 3, SOFT, 4, (0, .4)),
    'pickbass': (notes.pickbass, 24, 60, 3, SOFT, 4, (0, .4)),
    'upright': (notes.upright, 24, 63, 3, SOFT, 4, (0, .4)),
    'boom': (notes.boom, 21, 60, 3, ONE, 4, (0, .4)),
    'synthbass': (notes.synthbass, 24, 66, 3, HARD, 4, (0, .4)),
    'subbass': (notes.subbass, 21, 60, 3, ONE, 5, (.02, .5)),
    'growl': (notes.growl, 24, 60, 4, ONE, 5, (.05, .8)),
    'sawlead': (notes.sawlead, 42, 99, 4, ONE, 5, (.05, .8)),
    'supersaw': (notes.supersaw, 36, 96, 4, ONE, 4, (.05, .8)),
    'squarelead': (notes.squarelead, 42, 99, 4, ONE, 5, (.05, .8)),
    'softlead': (notes.softlead, 42, 99, 4, ONE, 5, (.05, .8)),
    'pluck': (notes.pluck_synth, 36, 99, 3, SOFT, 4, (0, .3)),
    'chip': (notes.chip, 36, 102, 3, ONE, 3, (.02, .5)),
    'warmpad': (notes.warmpad, 34, 94, 4, ONE, 5, (1, 2.6)),
    'airpad': (notes.airpad, 38, 94, 4, ONE, 5, (1, 2.6)),
    'choir': (notes.choir, 40, 88, 4, ONE, 4, (.4, 1.8)),
    'flute': (notes.flute, 58, 100, 4, HARD, 5, (.1, 1.2)),
    'clarinet': (notes.clarinet, 49, 94, 4, HARD, 5, (.1, 1.2)),
    'sax': (notes.sax, 46, 88, 4, HARD, 5, (.1, 1.2)),
    'brass': (notes.brass, 40, 88, 4, HARD, 5, (.1, 1.2)),
    'bells': (notes.bells, 48, 102, 3, HARD, 4, (0, .4)),
    'musicbox': (notes.musicbox, 54, 105, 3, HARD, 4, (0, .4)),
    'vibes': (notes.vibes, 50, 95, 3, HARD, 4, (0, .4)),
    'marimba': (notes.marimba, 43, 97, 3, SOFT, 4, (0, .3)),
    'kalimba': (notes.kalimba, 48, 96, 3, HARD, 4, (0, .4)),
}


def melt(x, loop, sec=.12):
    """The end of the loop turns into what comes before its start, so that not even the last trace of the attack jumps."""
    a, b = (round(t * SR) for t in loop)
    n = int(sec * SR)
    t = np.linspace(0, 1, n)[:, None]
    x[b - n:b] = x[b - n:b] * (1 - t) + x[a - n:a] * t
    x[b:] = x[a:a + len(x) - b]
    return x


def instrument(name):
    make, low, high, step, layers, quality, window = NOTES[name]
    pack = Pack(name, quality)
    for p in range(low, high + 1, step):
        for v, h in layers:
            x, loop = make(p, h)
            pack.add(melt(x, loop) if loop else x, {'p': p, 'v': v}, loop, window)
    return pack.save()


def kit(name):
    pack = Pack(f'kit-{name}', 3)
    for key, (make, settings, layers, rounds) in drums.kits()[name].items():
        for i in range(layers):
            v = 127 - (layers - 1 - i) * 82 / layers
            for r in range(rounds):
                pack.add(make(random(name, key, i, r), v / 127, **settings), {'k': key, 'v': round(v), 'r': r}, window=(0, .12))
    return pack.save()


def build(name):
    return kit(name[4:]) if name.startswith('kit-') else instrument(name)


if __name__ == '__main__':
    with Pool() as pool:
        for line in pool.imap_unordered(build, sys.argv[1:] or [f'kit-{k}' for k in drums.kits()] + list(NOTES), chunksize=1):
            print(line, flush=True)
