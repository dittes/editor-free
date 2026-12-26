"""The instruments. Each function calculates one note: p is its pitch (C4 = 60), h how hard it is played (0 to 1).
It returns the sound, starting at the attack, and for held notes the stretch that repeats."""

import numpy as np
from scipy import signal

from audio import SR, compress, cut, freq, peak, saturate, shelf
from synth import (Held, body, conv, fade, ladder, overtones, pan, pulse, random, ring, rise, room, scan, steady)

I = np.interp
PIANO = dict(modes=((62, .5, 9), (98, .7, 11), (142, .6, 13), (205, .5, 15), (310, .4, 18)), low=260, high=9000, q=24, tilt=-3.5, sec=.3, density=1.5, width=.22, grain=.6)
GUITAR = dict(modes=((104, 1.1, 14), (207, 1.2, 20), (262, .45, 22), (390, .55, 24), (555, .4, 26)), low=620, high=8500, q=30, tilt=-4.0, width=.25)
VIOLIN = dict(modes=((276, 1.0, 16), (405, .5, 20), (462, 1.0, 24), (555, 1.1, 24), (850, .5, 16)), low=900, high=7500, q=22, tilt=-1.5, width=.25, grain=1.0)
CELLO = dict(modes=((98, .8, 14), (178, 1.0, 18), (222, .9, 20), (330, .5, 18), (480, .5, 16)), low=560, high=6000, q=22, tilt=-2.5, width=.25, grain=.9)
BASS = dict(modes=((62, .9, 9), (104, 1.1, 11), (165, .6, 13), (240, .5, 14), (380, .3, 14)), low=450, high=4500, q=16, tilt=-5.0, width=.2)
HARP = dict(modes=((140, .5, 10), (215, .6, 12), (330, .5, 14), (470, .3, 14)), low=600, high=8000, q=20, tilt=-3.0, width=.25)


def noise(r, n, low, high, sec, order=2):
    x = r.normal(0, 1, n) * np.exp(-np.arange(n) / SR * 6.9 / sec)
    return cut(cut(x, low, order=order), min(high, SR * .45), 'lowpass', order)


# ─── Pianos ───────────────────────────────────────────────────────────────────

def piano(p, h, soft=False, bright=1.0):
    r, f0 = random('piano', p), freq(p)
    sec = float(I(p, [21, 48, 72, 96, 108], [9, 8, 5.5, 2.8, 1.7]))
    n = int(sec * SR)
    B = np.exp(.0926 * p - 13.64) + np.exp(-.0847 * p - 5.82)       # stiffness of real strings
    k = np.arange(1, 120)
    fk = f0 * k * np.sqrt(1 + B * k * k)
    k, fk = k[fk < 14000], fk[fk < 14000]
    # The felt gets harder the faster it hits: more overtones
    fc = I(p, [21, 40, 60, 84, 108], [560, 760, 1150, 1700, 2600]) * 2 ** (I(h, [0, .5, 1], [-1.05, 0, .95])) * bright * (.55 if soft else 1)
    strike = I(p, [21, 60, 90, 108], [.118, .121, .095, .07])
    a = (np.abs(np.sin(np.pi * k * strike)) + .05) * (1 + (fk / fc) ** 2) ** -1.15 * k ** -float(I(p, [60, 78], [0, .5])) * r.lognormal(0, .22, len(k))
    base = I(p, [21, 40, 60, 84, 108], [.42, .55, .8, 1.5, 4.5])
    rate = (base * .8 + 1.2e-7 * fk ** 2 + .0012 * fk) * r.lognormal(0, .25, len(k))
    n_str = 1 if p < 30 else 2 if p < 44 else 3
    ear = np.zeros((n, 2))
    # Two or three strings per note, never exactly alike: they drift apart and give the note its long, singing end
    for s in range(n_str):
        cents = (s - (n_str - 1) / 2) * I(p, [30, 60, 100], [.55, .42, .8]) + r.normal(0, .08)
        fs = fk * 2 ** (cents / 1200)
        x = ring(fs, a * r.uniform(.85, 1.15) / n_str, rate * 1.6, n) + ring(fs, a * .26 / n_str, rate * .34, n, .3)
        ear += pan(x, (s - (n_str - 1) / 2) * .2)
    if p < 56:      # the growl of the wound strings
        m = np.arange(8, 26)
        fm = f0 * (2 * m + 1) * np.sqrt(1 + B * (m + .5) ** 2)
        ear += ring(fm, .02 * h * (1 + (fm / fc) ** 2) ** -.8, 5.0, n)[:, None]
    push = pulse(I(p, [21, 60, 108], [4.2, 2.6, .9]) * (1.25 - .5 * h), n)
    knock = push * I(p, [21, 60, 108], [.5, .8, 1.1]) * (.35 + .9 * h) + .05 * noise(r, n, 900, 5200, .03) * (.3 + h)
    ear = ear + knock[:, None] * .55
    x = conv(ear, body('piano', **PIANO))
    x += .012 * conv(noise(r, n, 40, 260, .09), body('piano', **PIANO)) * (1.2 - h)
    x = shelf(peak(x, 280, -1.5, .8), 5200, 2.5 * bright, high=True)
    side = np.clip((p - 64) / 44, -1, 1) * .16
    x *= np.array([1 - side, 1 + side])
    return fade(room(x, .1 if not soft else .16, 1.5, 5200, .3), .5), None


def epiano(p, h):
    """A thin steel tine in front of a magnetic pickup. Played hard it swings wide and starts to bark."""
    r, f0 = random('epiano', p), freq(p)
    up = 4
    sec = float(I(p, [28, 60, 90], [7, 5.5, 2.6]))
    n = int(sec * SR * up)
    t = np.arange(n) / (SR * up)
    rate = I(p, [28, 60, 96], [.4, .62, 2.2])
    A = I(h, [0, .5, 1], [.34, .78, 1.45]) * I(p, [28, 60, 96], [1.15, 1, .5])
    y = A * np.exp(-rate * t) * np.sin(2 * np.pi * f0 * t)
    y += .1 * A * np.exp(-rate * 1.6 * t) * np.sin(2 * np.pi * f0 * 1.0021 * t + .8)      # the tone bar
    y *= 1 - np.exp(-t / .0009)
    off = .42 + r.normal(0, .02)
    flux = 1 / (1 + (y + off) ** 2) ** 1.5
    x = np.diff(flux, append=flux[-1]) * SR * up / (2 * np.pi * f0)
    x = signal.resample_poly(x, 1, up)
    n = len(x)
    bell = ring([f0 * 6.27, f0 * 17.55, f0 * 11.4], [.05 + .07 * h, .012 + .03 * h, .01], [9 + p * .08, 34, 24], n, [0, .4, 1])
    thud = conv(pulse(2.2, n), body('tine', ((180, .5, 8), (420, .5, 10), (910, .4, 12)), low=900, high=5000, q=14))[:, 0]
    x = x + bell * .55 + thud * .035 * (.4 + h)
    x = shelf(peak(cut(x, 45), 190, 2.0, .7), 3400, 1.5, high=True)
    x = np.stack([x, x], axis=1)
    x = saturate(x, .75 + .35 * h, .08)
    # A quiet pair of moving copies, as from the stereo cabinet of the original
    t = np.arange(n) / SR
    for c, sign in ((0, 1), (1, -1)):
        d = (.0065 + sign * .0011 * np.sin(2 * np.pi * .7 * t)) * SR
        x[:, c] += .3 * np.interp(np.arange(n) - d, np.arange(n), x[:, c], left=0)
    return fade(room(x, .055, 1.0, 5000), .5), None


def glass(p, h):
    """The FM electric piano of the 1980s: two bright voices and a warm one."""
    f0, sec = freq(p), float(I(p, [28, 60, 96], [6, 5, 2.6]))
    n = int(sec * SR)
    t, out = np.arange(n) / SR, []
    d = I(p, [28, 60, 96], [.7, 1, 2.2])
    for c in (-1, 1):
        x = np.zeros(n)
        for cents, lv in ((c * 4.5, .6), (-c * 2.5, .5)):
            w = 2 * np.pi * f0 * 2 ** (cents / 1200) * t
            idx = (.35 + 1.15 * h) * I(p, [36, 60, 96], [1.3, 1, .4])
            x += lv * np.exp(-d * t) * np.sin(w + idx * np.exp(-d * 1.4 * t) * np.sin(w))
            if f0 * 15 < 17000:
                x += lv * (.1 + .3 * h) * np.exp(-6.5 * t * d) * np.sin(w + .9 * np.exp(-16 * t) * np.sin(14 * w))
            x += lv * .16 * np.exp(-2.2 * d * t) * np.sin(3 * w + .4 * np.sin(w))
        out.append(x * (1 - np.exp(-t / .0012)))
    x = shelf(np.stack(out, axis=1), 4500, 2, high=True)
    return fade(room(x, .09, 1.5, 7000), .5), None


# ─── Strings that are plucked ─────────────────────────────────────────────────

def pluck(p, r, *, at, sharp, rate, stiff=5e-5, second=.3, apart=.35, top=13000, sec=5.0, pickup=None, slope=1.0):
    """A plucked string swings in two directions; one dies soon, the other sings on. at: where it is plucked;
    sharp: up to which Hz the finger or pick excites it; rate(f): how fast each overtone fades."""
    f0, n = freq(p), int(sec * SR)
    k = np.arange(1, 260)
    fk = f0 * k * np.sqrt(1 + stiff * k * k)
    k, fk = k[fk < top], fk[fk < top]
    a = np.sin(np.pi * k * at) / k ** slope * np.exp(-(fk / sharp) ** 1.2) * r.lognormal(0, .12, len(k))
    if pickup:
        a = a * np.sin(np.pi * k * pickup) * 1.4
    d = rate(fk) * r.lognormal(0, .16, len(k))
    return (1 - second) * ring(fk, a, d * 1.45, n, np.pi / 2) + second * ring(fk * 2 ** (apart / 1200) + .08, a, d * .6, n, np.pi / 2)


def scrape(r, n, low, high, ms, level):
    x = noise(r, n, low, high, ms / 1000)
    m = int(.0006 * SR)
    x[:m] *= np.linspace(0, 1, m)
    return x * level


def nylon(p, h):
    r = random('nylon', p, h)
    n = int(5.5 * SR)
    x = pluck(p, r, at=.19 + r.uniform(-.015, .015), sharp=I(h, [0, 1], [1500, 3600]), sec=5.5, stiff=2e-5, slope=.92,
              rate=lambda f: I(p, [40, 64, 88], [.75, 1.2, 2.4]) + .0016 * f + 6e-7 * f ** 2)
    x += scrape(r, n, 500, 3800, 14, .05 + .05 * h) + pulse(2.6, n) * .22
    x = conv(x, body('guitar', **GUITAR))
    return fade(room(peak(cut(x, 60), 3200, 2.5, .8), .15, 1.0, 5200), .4), None


def steel(p, h):
    r = random('steel', p, h)
    n = int(5.5 * SR)
    x = pluck(p, r, at=.13 + r.uniform(-.012, .012), sharp=I(h, [0, 1], [3400, 8200]), sec=5.5, stiff=4.5e-5, slope=.84, top=15000,
              rate=lambda f: I(p, [40, 64, 88], [.5, .8, 1.9]) + .00055 * f + 1.6e-7 * f ** 2)
    x += scrape(r, n, 1800, 9000, 9, .05 + .09 * h) + pulse(1.3, n) * .16
    x = conv(x, body('guitar', **GUITAR))
    return fade(room(shelf(peak(cut(x, 75), 220, -2.5, .9), 5200, 4, high=True), .13, 1.0, 6500), .4), None


def cabinet(x):
    """A guitar loudspeaker: nothing very low, a bite around 2.5 kHz and nothing above 5."""
    x = peak(peak(peak(cut(x, 85), 125, 2.5, 1.1), 420, -3.5, .8), 2500, 4.5, .9)
    return cut(cut(peak(x, 3900, 2, 1.6), 5200, 'lowpass', 4), 7500, 'lowpass', 2)


def electric(p, h, r, sec=5.5):
    n = int(sec * SR)
    x = pluck(p, r, at=.16 + r.uniform(-.02, .02), pickup=.235, sharp=I(h, [0, 1], [2600, 7500]), sec=sec, stiff=6e-5, slope=.55, second=.42, top=11000,
              rate=lambda f: I(p, [40, 64, 88], [.42, .62, 1.3]) + .00042 * f + 1.1e-7 * f ** 2)
    return x + scrape(r, n, 1500, 6000, 7, .035 + .05 * h)


def eguitar(p, h):
    r = random('eguitar', p, h)
    x = np.stack([electric(p, h, r)] * 2, axis=1)
    x = cabinet(saturate(x, .7 + 1.3 * h, .12))
    x = compress(x, -14, 1.8, .012, .2)
    return fade(room(shelf(x, 2600, 3, high=True), .13, 1.2, 5200), .4), None


def crunch(p, h):
    """Two players, one on each side, through loud amplifiers."""
    side = []
    for take in (1, 2):
        r = random('crunch', p, take)
        x = electric(p + r.normal(0, .025), .9, r, 5)[:, None]
        x = peak(cut(x, 110), 750, 5, .7)
        x = saturate(cut(saturate(x, 9, .15), 60), 3.2)
        x = compress(cabinet(x), -10, 2.5, .004, .15)[:, 0]
        side.append(x / np.sqrt(np.mean(x[:SR] ** 2)))
    x = np.stack([side[0] + .16 * side[1], side[1] + .16 * side[0]], axis=1)
    return fade(room(x, .1, 1.2, 4500), .5), None


def clav(p, h):
    r = random('clav', p, h)
    x = pluck(p, r, at=.09, pickup=.17, sharp=I(h, [0, 1], [3500, 9000]), sec=2.6, stiff=4e-5, slope=.5, second=.25, top=14000,
              rate=lambda f: I(p, [36, 60, 90], [1.3, 2.2, 5]) + .0009 * f + 1e-7 * f ** 2)
    n = len(x)
    x += scrape(r, n, 1200, 7000, 5, .1) + .05 * pulse(1.0, n)
    x = np.stack([x, x], axis=1)
    x = saturate(peak(peak(cut(x, 110), 900, 3, .8), 2700, 3, .9), .9 + .8 * h, .1)
    return fade(room(compress(x, -12, 2, .006, .1), .07, .9, 6000), .3), None


def harp(p, h):
    r = random('harp', p, h)
    sec = float(I(p, [30, 90], [6, 2.6]))
    n = int(sec * SR)
    x = pluck(p, r, at=.36, sharp=I(h, [0, 1], [1700, 4200]), sec=sec, stiff=2e-5, slope=.9, second=.4,
              rate=lambda f: I(p, [30, 60, 96], [.6, 1.1, 2.6]) + .0009 * f + 2.5e-7 * f ** 2)
    x += scrape(r, n, 700, 4500, 12, .025) + pulse(2.2, n) * .12
    return fade(room(conv(x, body('harp', **HARP)), .22, 1.8, 6000, .4), .4), None


def bass_string(p, h, r, *, at, pickup, sharp, sec, slope=.55, second=.35, warm=1.0):
    return pluck(p, r, at=at, pickup=pickup, sharp=sharp, sec=sec, stiff=9e-5, slope=slope, second=second, top=7500,
                 rate=lambda f: (I(p, [28, 43, 60], [.5, .7, 1.2]) + .0011 * f + 5e-7 * f ** 2) * warm)


def bass(p, h):
    r = random('bass', p, h)
    x = bass_string(p, h, r, at=.2, pickup=.27, sharp=I(h, [0, 1], [900, 2600]), sec=4.8, warm=1.15)
    x += scrape(r, len(x), 300, 2600, 12, .03 + .05 * h)
    x = saturate(np.stack([x, x], axis=1), .8 + .5 * h, .15)
    x = peak(peak(peak(cut(x, 32), 85, 2.5, .9), 260, -3, .9), 850, 4, .8)
    return fade(compress(cut(x, 4600, 'lowpass'), -11, 2.8, .014, .16), .3), None


def pickbass(p, h):
    r = random('pickbass', p, h)
    x = bass_string(p, h, r, at=.11, pickup=.2, sharp=I(h, [0, 1], [2400, 5200]), sec=4.8, slope=.5)
    x += scrape(r, len(x), 900, 5000, 6, .08 + .1 * h)
    x = saturate(np.stack([x, x], axis=1), 1.3 + 1.0 * h, .15)
    x = peak(peak(peak(cut(x, 34), 90, 2, .9), 280, -3.5, .9), 1500, 4.5, .8)
    return fade(compress(cut(x, 6200, 'lowpass'), -11, 3, .01, .15), .3), None


def upright(p, h):
    r = random('upright', p, h)
    f0, n = freq(p), int(3.6 * SR)
    x = pluck(p, r, at=.28, sharp=I(h, [0, 1], [650, 1700]), sec=3.6, stiff=8e-5, slope=.95, second=.28, top=5000,
              rate=lambda f: I(p, [28, 43, 60], [1.0, 1.5, 2.6]) + .0028 * f)
    # The string slides along the fingerboard: the middle overtones grow for a moment
    t = np.arange(n) / SR
    k = np.arange(2, 9)
    x += ring(f0 * k * np.sqrt(1 + 8e-5 * k * k), .1 / k * r.lognormal(0, .3, len(k)), 3.2, n, r.uniform(0, 6, len(k))) * rise(t, .16) * (.4 + .6 * h)
    x += scrape(r, n, 250, 2400, 18, .03 + .05 * h) + pulse(5, n) * .3
    x = conv(x, body('bass', **BASS))
    x = compress(peak(peak(cut(x, 32), 85, 2, .9), 750, 3, .8), -11, 2.2, .012, .15)
    return fade(room(x, .1, 1.0, 4000), .4), None


def pizz(p, h):
    """Eight players who never pluck at quite the same moment."""
    r, n = random('pizz', p, h), int(1.9 * SR)
    ir = body('cello', **CELLO) if p < 55 else body('violin', **VIOLIN)
    x = np.zeros((n, 2))
    for i in range(8):
        y = pluck(p + r.normal(0, .045), r, at=.24 + r.uniform(-.05, .05), sharp=I(h, [0, 1], [1100, 2600]) * r.uniform(.8, 1.2), sec=1.9, slope=.85, second=.2, top=8000,
                  rate=lambda f: I(p, [36, 60, 90], [3.2, 5.0, 10]) + .0042 * f)
        y += pulse(2.4, n) * .25 + scrape(r, n, 500, 3500, 8, .03)
        x += np.roll(pan(y, r.uniform(-.7, .7)), int(abs(r.normal(0, .004)) * SR), axis=0)
    return fade(room(conv(x, ir), .28, 1.9, 5500, .4), .3), None


# ─── Bowed strings ────────────────────────────────────────────────────────────

def bow(o, r, f, *, cents, hz, depth, sharp, late=0.0, slow=.16, scoop=14):
    """One player: the bow catches and releases the string (a sawtooth), the left hand trembles."""
    t = np.clip(o.t - late, 0, None)
    vib = depth * o.lfo(hz, r.uniform()) * rise(t, .7, 2) + 3.0 * o.drift(r, .6, 6) - scoop * r.uniform(.3, 1) * np.exp(-t / .05)
    k = overtones(f)
    at = .11
    level = (np.abs(np.sin(np.pi * k * at)) * .35 + .65) / k
    dull, open_ = (level * np.exp(-(k * f / s) ** .9) for s in (sharp * .45, sharp * 1.25))
    touch = .55 + .16 * o.drift(r, .8, 5) + .1 * o.lfo(hz, r.uniform())
    x = scan([dull, open_], o.phase(cents, vib, start=r.uniform()), np.clip(touch * rise(t, slow * 1.8), 0, 1))
    grit = o.noise(r, lambda q: np.exp(-(np.log(np.maximum(q, 1) / 3200) / .75) ** 2))
    return (x * (1 + .1 * o.drift(r, .8, 6)) + grit * (.014 + .05 * np.exp(-t / .06))) * rise(t, slow, 1.4)


def strings(p, h):
    o = Held(p, 5.2, 1.15)
    r = random('strings', p, h)
    f, x = o.f, np.zeros((o.n, 2))
    low = p < 53
    tune = r.normal(0, 7, 16)
    for i in range(16):
        y = bow(o, r, f, cents=tune[i] - tune.mean(), hz=r.uniform(4.9, 6.2), depth=r.uniform(12, 24), sharp=I(h, [0, 1], [3400, 8500]) * r.uniform(.8, 1.2), late=abs(r.normal(0, .022)), slow=I(h, [0, 1], [.3, .17]))
        x += pan(y, (i / 15 * 1.5 - .75) * (1 if not low else -1))
    x = conv(x, body('cello', **CELLO) if low else body('violin', **VIOLIN))
    x = shelf(peak(cut(x, max(40, f * .6)), 1900, 7, .5), 6500, 1, high=True)
    return room(steady(o, x, .85, .2), .3, 2.0, 5500, 0), o.loop


def violin(p, h):
    o = Held(p, 5.0, 1.2)
    r = random('violin', p, h)
    y = bow(o, r, o.f, cents=0, hz=5.7, depth=17, sharp=I(h, [0, 1], [3000, 6500]), slow=.12)
    x = conv(y, body('violin', **VIOLIN))
    return room(shelf(peak(peak(cut(x, o.f * .6), 1100, 3, .8), 2900, 10, .6), 6500, 1.5, high=True), .2, 1.7, 6000, 0), o.loop


# ─── Winds ────────────────────────────────────────────────────────────────────

def breath(o, r, f, width=.02, low=300, high=9000):
    """Air hissing through a tube: noise that is loudest near the notes the tube can play."""
    def shape(q):
        d = np.abs(q / f - np.round(q / f)) * f
        return (np.exp(-(d / (width * f + 12)) ** 2) + .14) * (1 + (q / 2600) ** 2) ** -.6 * (q > low) * (q < high)
    return o.noise(r, shape)


def flute(p, h):
    o = Held(p, 5.0, 1.2)
    r, f, t = random('flute', p, h), o.f, o.t
    k = overtones(f)
    db = lambda *v: 10 ** (np.interp(k, np.arange(1, len(v) + 1), v, right=v[-1] - 30) / 20) * np.where(k > len(v), .0, 1)
    reach = I(p, [60, 76, 96], [6, 0, -7])
    quiet, loud = db(0, -14 + reach, -25 + reach, -36, -44, -52), db(0, -4 + reach, -11 + reach, -20 + reach, -27, -33, -38, -44)
    w = o.lfo(5.1, .1) * rise(np.clip(t - .18, 0, None), .7, 2)
    air = I(h, [0, 1], [.2, .72]) * rise(t, .11) + .15 * w + .06 * o.drift(r, .7, 5)
    x = scan([quiet, loud], o.phase(0, 7 * w + 2.5 * o.drift(r, .6, 5) - 22 * np.exp(-t / .028)), np.clip(air, 0, 1))
    x *= (1 + .13 * w + .04 * o.drift(r)) * rise(t, .085, 1.6)
    chiff = np.exp(-t / .035) * (1 - np.exp(-t / .004))
    x += breath(o, r, f) * (.022 * rise(t, .06) + .075 * chiff)
    x += scan(np.eye(3)[1:3], o.phase(12), 0) * .12 * chiff
    return room(np.stack([x, x], axis=1), .24, 1.8, 6500, 0), o.loop


def clarinet(p, h):
    o = Held(p, 4.6, 1.0)
    r, f, t = random('clarinet', p, h), o.f, o.t
    k = overtones(f)
    even = I(k * f, [400, 1500, 3200], [.035, .3, .8]) * I(p, [50, 66, 80], [.7, 1, 2])
    base = np.where(k % 2 == 1, 1, np.minimum(even, 1)) / k ** .55
    form = 1 + .8 * np.exp(-(np.log(k * f / 1500) / .35) ** 2)
    quiet, loud = (base * form * np.exp(-(k * f / s) ** 1.1) for s in (1050, 2900))
    w = o.lfo(4.8) * rise(np.clip(t - .3, 0, None), .8, 2)
    x = scan([quiet, loud], o.phase(0, 3 * w + 2 * o.drift(r, .6, 5) - 16 * np.exp(-t / .02)), np.clip(I(h, [0, 1], [.25, .75]) * rise(t, .09) + .05 * w + .05 * o.drift(r), 0, 1))
    x *= (1 + .035 * w + .03 * o.drift(r)) * rise(t, .06, 1.6)
    x += breath(o, r, f) * (.008 * rise(t, .05) + .03 * np.exp(-t / .02)) + .02 * np.exp(-t / .006) * o.noise(r, lambda q: (q > 900) * (q < 5000) * 1.0)
    return room(np.stack([x, x], axis=1), .2, 1.6, 5500, 0), o.loop


def sax(p, h):
    o = Held(p, 4.8, 1.1)
    r, f, t = random('sax', p, h), o.f, o.t
    k = overtones(f)
    q = k * f
    form = 1 + 1.5 * np.exp(-(np.log(q / 620) / .4) ** 2) + 1.3 * np.exp(-(np.log(q / 1450) / .28) ** 2) + .9 * np.exp(-(np.log(q / 3000) / .25) ** 2)
    jag = random('sax reed').lognormal(0, .28, 1200)[:len(k)]
    quiet, loud = (form * jag / k ** .6 * np.exp(-(q / s) ** 1.0) for s in (1000, 3300))
    w = o.lfo(5.2, .2) * rise(np.clip(t - .25, 0, None), .7, 2)
    I_ = np.clip(I(h, [0, 1], [.25, .8]) * rise(t, .07) + .1 * w + .08 * o.drift(r, .8, 7), 0, 1)
    ph = o.phase(0, 12 * w + 3.5 * o.drift(r, .7, 7) - 45 * np.exp(-t / .03), start=.2)
    x = scan([quiet, loud], ph, I_)
    x *= (1 + .09 * w + .05 * o.drift(r, 1, 8)) * rise(t, .05, 1.5) * (1 + .22 * np.exp(-t / .07))
    x += breath(o, r, f, .03) * x.std() * (.035 + .16 * np.exp(-t / .025))
    x = saturate(np.stack([x, x], axis=1), .7 + .7 * h, .12)
    return room(shelf(cut(x, f * .6), 5200, -1, high=True), .17, 1.5, 6000, 0), o.loop


def brass(p, h):
    """Two trumpets, a horn and two trombones. The louder the lips swing, the brighter it gets."""
    o = Held(p, 4.6, 1.0)
    r, f, t = random('brass', p, h), o.f, o.t
    k = overtones(f)
    q, x = k * f, np.zeros((o.n, 2))
    for i, (where, dark, lv) in enumerate(((-.55, 1.15, 1), (.5, 1.05, .95), (0, .6, .75), (-.25, .8, .85), (.3, .75, .85))):
        form = 1 + 1.2 * np.exp(-(np.log(q / (1250 * dark)) / .5) ** 2)
        s = np.array([420, 950, 2100, 4600]) * dark * I(p, [40, 60, 84], [.8, 1, 1.35])
        sp = [form * np.exp(-q / z) / k ** .12 / np.sqrt(1 + (z / f)) for z in s]
        late = abs(r.normal(0, .008))
        u = np.clip(t - late, 0, None)
        w = o.lfo(r.uniform(4.8, 5.6), r.uniform()) * rise(np.clip(u - .35, 0, None), .8, 2)
        push = I(h, [0, 1], [1.05, 2.25]) * rise(u, .09, 1.2) * (1 + .28 * np.exp(-u / .09)) + .12 * w + .12 * o.drift(r, .8, 6)
        y = scan(sp, o.phase(r.normal(0, 5), 6 * w + 3 * o.drift(r, .7, 6) - r.uniform(25, 60) * np.exp(-u / .022), start=r.uniform(0, .06)), np.clip(push, 0, 3))
        y = y * rise(u, .055, 1.5) * (1 + .15 * np.exp(-u / .08)) + breath(o, r, f, .03) * .006
        x += pan(y * lv, where)
    x = saturate(steady(o, x, .7), .5 + .5 * h, .1)
    return room(shelf(peak(cut(x, f * .6), 380, -1.5, .8), 6000, 1.5, high=True), .22, 1.9, 6000, 0), o.loop


# ─── Voices and pads ──────────────────────────────────────────────────────────

def choir(p, h):
    o = Held(p, 5.6, 1.4)
    r, f, t = random('choir', p), o.f, o.t
    k = overtones(f, 9000)
    q, x = k * f, np.zeros((o.n, 2))
    woman = float(np.clip((p - 52) / 8, 0, 1))
    for i in range(14):
        big = r.uniform(.94, 1.07) * (1 + .15 * woman)
        form = sum(g * np.exp(-((q - c * big) / (b * 1.2)) ** 2) + g * .12 / (1 + ((q - c * big) / (b * 2.5)) ** 2) for c, b, g in ((620, 110, 1), (1040, 120, .62), (2550, 210, .26), (3250, 260, .2), (3900, 340, .08)))
        form = form + .5 * np.exp(-((q - f) / (f * .4)) ** 2)
        quiet, loud = form / k ** 1.25, form / k ** .75
        u = np.clip(t - abs(r.normal(0, .035)), 0, None)
        w = o.lfo(r.uniform(4.9, 6.1), r.uniform()) * rise(u, 1.0, 2)
        y = scan([quiet, loud], o.phase(r.normal(0, 7.5), r.uniform(14, 28) * w + 5 * o.drift(r, .5, 5) - 30 * np.exp(-u / .06), start=r.uniform()), np.clip(.5 + .1 * w + .2 * o.drift(r), 0, 1))
        y = y / y[o.a:].std() * (1 + .1 * o.drift(r)) + .035 * o.noise(r, lambda z: np.exp(-(np.log(np.maximum(z, 1) / 2700) / .7) ** 2))
        x += pan(y * rise(u, .3, 1.5), i / 13 * 1.7 - .85)
    return room(shelf(steady(o, cut(x, f * .6)), 4500, 1.5, high=True), .4, 2.2, 5200, 0), o.loop


def saws(o, r, players, spread, fc, res=.1, *, shape=None, sub=0.0, width=.9, drift=2.0, start=None):
    """Several slightly detuned saws. fc: the filter, one value or one for every sample."""
    f, x = o.f, np.zeros((o.n, 2))
    k = overtones(f, 18500)
    wave = (1 / k) if shape is None else shape(k)
    grid = np.geomspace(60, 19000, 48)
    if np.ndim(fc):
        sp, pos = [wave * ladder(k * f, c, res) for c in grid], np.interp(np.log(np.clip(fc, 60, 19000)), np.log(grid), np.arange(48))
    else:
        sp, pos = [wave * ladder(k * f, fc, res)], None
    for i in range(players):
        u = (i / (players - 1) * 2 - 1) if players > 1 else 0
        cents = np.sign(u) * abs(u) ** 1.3 * spread
        x += pan(scan(sp, o.phase(cents, drift * o.drift(r, .3, 2), start=r.uniform() if start is None else start), pos), width * u * (-1) ** i) / np.sqrt(players)
    if sub:
        x += (scan([[1, 0, .12]], o.phase(0, ratio=.5)) * sub)[:, None]
    return x


def warmpad(p, h):
    o = Held(p, 7.0, 2.2)
    r, t = random('warmpad', p), o.t
    fc = 1250 * max(1, o.f / 330) ** .6 * 2 ** (.35 * o.lfo(.15) + .2 * o.drift(r, .2, 1)) * (.35 + .65 * rise(t, 2.0))
    x = saws(o, r, 8, 15, fc, .12, sub=.22) * rise(t, .7, 1.5)[:, None]
    return room(steady(o, saturate(x, .5), .7, .6), .3, 2.2, 5000, 0), o.loop


def airpad(p, h):
    """Bowed glass: soft overtones that come and go, and a breath of air."""
    o = Held(p, 7.6, 2.4)
    r, t, x = random('airpad', p), o.t, 0
    for i, (ratio, lv) in enumerate(((1, 1), (1, .8), (2, .42), (2, .36), (3, .16), (4, .12), (6, .05), (8, .03))):
        if o.f * ratio > 12000:
            continue
        y = scan([[1, .1, .03]], o.phase(r.normal(0, 6), 4 * o.drift(r, .2, 2), ratio=ratio, start=r.uniform()))
        x = x + pan(y * lv * (1 + .55 * o.lfo(r.choice([.13, .26, .39]), r.uniform())), .62 * (-1) ** i * r.uniform(.4, 1))
    air = np.stack([o.noise(r, lambda q: np.exp(-(np.log(np.maximum(q, 1) / 6200) / .5) ** 2) + .4 * np.exp(-(np.log(np.maximum(q, 1) / (o.f * 4)) / .12) ** 2)) for _ in (0, 1)], axis=1)
    x = (x + air * .045) * rise(t, .85, 1.5)[:, None]
    return room(steady(o, x, .7, .6), .5, 2.4, 7000, 0), o.loop


# ─── Organ and synthesizers ───────────────────────────────────────────────────

def organ(p, h):
    """Tone wheels, a little valve warmth and a slowly turning loudspeaker."""
    o = Held(p, 4.9, .9)
    r, t, f = random('organ', p), o.t, o.f
    bars = ((.5, .75), (1.5, .5), (1, .9), (2, .5), (3, .2), (4, .22), (6, .08), (8, .12))
    x = np.zeros(o.n)
    for i, (ratio, lv) in enumerate(bars):
        while f * ratio > 6000:
            ratio /= 2
            lv *= .6
        contact = 1 - np.exp(-np.clip(t - .0012 * i, 0, None) / .0012)      # the contacts close one after another
        x += scan([[1, .02, .012]], o.phase(ratio=ratio, start=r.uniform())) * lv * contact
    x += scan([[1.0]], o.phase(ratio=3)) * .35 * np.exp(-t / .13) + .03 * o.noise(r, lambda q: (q > 1500) * (q < 6000) * 1.0) * np.exp(-t / .004)
    x = saturate(np.stack([x, x], axis=1), .8, .1)
    low, high = cut(x, 700, 'lowpass', 2), cut(x, 700, 'highpass', 2)
    out = np.zeros_like(x)
    at = np.arange(o.n)
    for c, ph in ((0, 0), (1, .25)):
        for band, hz, depth, wob in ((high, 6.6, .3, .00016), (low, 5.9, .14, .00005)):
            w = o.lfo(hz, ph)
            out[:, c] += np.interp(at - (.001 + wob * w) * SR, at, band[:, c], left=0) * (1 + depth * o.lfo(hz, ph + .25))
    return room(shelf(out, 3500, 2, high=True), .17, 1.4, 5500, 0), o.loop


def supersaw(p, h):
    o = Held(p, 5.0, .9)
    r, t = random('supersaw', p), o.t
    x = saws(o, r, 9, 24, 7600 + 6500 * np.exp(-t / .18), .08, width=1.0)
    x = cut(x, o.f * .85) * rise(t, .012)[:, None]
    return room(shelf(steady(o, x), 6500, 2, high=True), .1, 1.6, 8000, 0), o.loop


def sawlead(p, h):
    o = Held(p, 4.5, .9)
    r, t = random('sawlead', p, h), o.t
    fc = (1900 + 2600 * h) * max(1, o.f / 440) ** .5 * (1 + 1.6 * np.exp(-t / .12))
    x = saws(o, r, 3, 9, fc, .32, sub=.16, width=.55)
    x = saturate(x, 1.1, .1) * rise(t, .012)[:, None]
    w = o.lfo(5.4) * rise(np.clip(t - .3, 0, None), .7, 2)
    return room(steady(o, x) * (1 + .05 * w)[:, None], .09, 1.4, 7000, 0), o.loop


def squarelead(p, h):
    o = Held(p, 4.5, .9)
    r, t = random('squarelead', p, h), o.t
    w = o.lfo(5.4) * rise(np.clip(t - .28, 0, None), .6, 2)
    k = overtones(o.f)
    thin, wide = (np.sin(np.pi * k * d) / k * ladder(k * o.f, 3000 + 2500 * h, .2) for d in (.36, .5))
    x = sum(pan(scan([thin, wide], o.phase(c, 9 * w + 1.5 * o.drift(r), start=s), .5 + .45 * o.lfo(.5, s)), q) for c, s, q in ((-3, 0, -.4), (3, .3, .4)))
    return room(steady(o, saturate(x, .8)) * rise(t, .012)[:, None], .09, 1.4, 6500, 0), o.loop


def softlead(p, h):
    o = Held(p, 4.5, 1.0)
    r, t = random('softlead', p, h), o.t
    w = o.lfo(5.2) * rise(np.clip(t - .22, 0, None), .6, 2)
    k = overtones(o.f)
    tri = np.where(k % 2 == 1, 1 / k ** 1.75, .16 / k ** 1.4)
    x = sum(pan(scan([tri * ladder(k * o.f, 1700, .15), tri * ladder(k * o.f, 5200, .15)], o.phase(c, 11 * w + 1.5 * o.drift(r) - 35 * np.exp(-t / .03), start=s), np.clip(.2 + .5 * h + .12 * w, 0, 1)), q) for c, s, q in ((-3.5, 0, -.35), (3.5, .1, .35)))
    return room(steady(o, x, .9, .2) * rise(t, .04)[:, None] * (1 + .06 * w)[:, None], .14, 1.7, 6000, 0), o.loop


def pluck_synth(p, h):
    o = Held(p, 1.5, .2)
    r, t = random('pluck', p, h), o.t
    fc = o.f * .8 + (2600 + 5200 * h) * np.exp(-t / .085) + 900 * np.exp(-t / .4)
    x = saws(o, r, 5, 10, fc, .3, sub=.12, width=.7, start=0) * np.exp(-t / .36)[:, None] * rise(t, .003)[:, None]
    return fade(room(shelf(x, 5000, 2, high=True), .1, 1.5, 7000), .4), None


def chip(p, h):
    o = Held(p, 1.6, .5)
    k, t = overtones(o.f), o.t
    x = scan([np.sin(np.pi * k * .25) / k], o.phase()) * (.62 + .38 * np.exp(-t / .07)) * rise(t, .002)
    return np.stack([x, x], axis=1), o.loop


# ─── Synthesizer basses ───────────────────────────────────────────────────────

def boom(p, h):
    """The long kick drum of a drum computer, tuned."""
    f, n = freq(p), int(3.0 * SR)
    t = np.arange(n) / SR
    ph = np.cumsum(f * (1 + 2.6 * np.exp(-t / .011) + .25 * np.exp(-t / .05))) / SR
    x = np.sin(2 * np.pi * ph) * np.exp(-t / .95) * rise(t, .003)
    x += .1 * noise(random('boom'), n, 900, 5000, .012)
    x = saturate(np.stack([x, x], axis=1), 1.5 + .7 * h, .1)
    return fade(shelf(cut(x, 26), 200, 1.0, high=True), .4), None


def synthbass(p, h):
    o = Held(p, 2.4, .9)
    r, t = random('synthbass', p, h), o.t
    k = overtones(o.f)
    fc = 330 * max(1, o.f / 90) ** .5 + (900 + 2600 * h) * np.exp(-t / .11)
    grid = np.geomspace(60, 9000, 40)
    pos = np.interp(np.log(fc), np.log(grid), np.arange(40))
    x = scan([ladder(k * o.f, c, .42) / k for c in grid], o.phase(4, 1.5 * o.drift(r)), pos) + scan([ladder(k * o.f, c, .42) / k for c in grid], o.phase(-4, start=.4), pos)
    x += .8 * scan([np.sin(np.pi * k / 2) / k * ladder(k * o.f, 500, 0)], o.phase()) + .5 * scan([[1.0]], o.phase())
    x = saturate(np.stack([x, x], axis=1), 1.2, .15) * (.72 + .28 * np.exp(-t / .2))[:, None] * rise(t, .005)[:, None]
    return cut(x, 28), o.loop


def subbass(p, h):
    o = Held(p, 2.0, .5)
    x = scan([[1, .1, .13, .03, .05, 0, .02]], o.phase()) * rise(o.t, .012) * (.88 + .12 * np.exp(-o.t / .15))
    return np.stack([x, x], axis=1), o.loop


def growl(p, h):
    """Two saws that beat against each other over a clean low sine; the engine moves the filter with the tempo."""
    o = Held(p, 4.0, .6)
    r, t, k = random('growl', p, h), o.t, overtones(o.f)
    wave = np.sin(np.pi * k * .42) / k ** .85
    side = [scan([wave * ladder(k * o.f, 3200, .15)], o.phase(c, start=r.uniform())) for c in (-13, 12, -4)]
    x = np.stack([side[0] + .5 * side[2], side[1] + .5 * side[2]], axis=1)
    x = saturate(peak(cut(x, 130), 700, 5, .9), 2.6, .2)
    x = x / x[o.a:].std() * .5 + (scan([[1, .12]], o.phase()) * .8)[:, None]
    return cut(x * rise(t, .006)[:, None], 28), o.loop


# ─── Bells and mallets ────────────────────────────────────────────────────────

def struck(name, p, h, modes, sec, *, stick, soft, wood=None, level=.06, spread=.3, attack=.0004, amount=.2, size=1.7):
    """modes: (ratio, level, seconds to −60 dB). stick: Hz up to which a soft / a hard mallet excites it."""
    r, f, n = random(name, p, h), freq(p), int(sec * SR)
    lim = I(h, [0, 1], stick)
    x = np.zeros((n, 2))
    for i, (ratio, a, d) in enumerate(modes):
        q = f * ratio * (1 + r.normal(0, .0008))
        a = a * np.exp(-(q / lim) ** 1.3 + (f / lim) ** 1.3)
        twin = r.uniform(.25, .8)       # nothing is perfectly round: every tone is a close pair
        y = ring([q, q + twin], [a * .85, a * .15], 6.9 / d, n, [0, r.uniform(0, 3)])
        x += pan(y, spread * (0 if i == 0 else r.uniform(-1, 1)))
    knock = pulse(soft, n) * level * 3 + noise(r, n, 700, lim * 1.5, .012) * level * (.4 + h)
    x += conv(knock, body(name, wood or ((400, .5, 6), (900, .4, 8)), low=1000, high=7000, q=10)) if level else 0
    x *= (1 - np.exp(-np.arange(n) / SR / attack))[:, None]
    return x


def vibes(p, h):
    dec = float(I(p, [53, 90], [13, 7]))
    x = struck('vibes', p, h, ((1, 1, dec), (3.98, .3, dec * .3), (10.1, .12, .5), (17.5, .04, .2)), 6.5, stick=(1700, 4200), soft=1.6, level=.03)
    t = np.arange(len(x)) / SR
    x *= np.stack([1 + .13 * np.sin(2 * np.pi * 4.6 * t), 1 + .13 * np.sin(2 * np.pi * 4.6 * t + .9)], axis=1)
    return fade(room(x, .24, 1.8, 7000, .4), .6), None


def marimba(p, h):
    dec = float(I(p, [45, 60, 84, 100], [2.6, 1.7, .75, .4]))
    x = struck('marimba', p, h, ((1, 1, dec), (3.93, .34, dec * .28), (9.4, .16, dec * .12), (.997, .15, dec * 1.6)), 2.6, stick=(1200, 3800), soft=2.2, level=.09, wood=((330, .5, 7), (760, .6, 9)))
    return fade(room(x, .24, 1.7, 5500, .4), .4), None


def kalimba(p, h):
    dec = float(I(p, [55, 90], [3.2, 1.4]))
    x = struck('kalimba', p, h, ((1, 1, dec), (2.01, .05, dec * .5), (5.42, .22, .28), (6.3, .1, .2), (11.8, .05, .09)), 3.2, stick=(3000, 6500), soft=1.8, level=.09, wood=((190, .7, 8), (410, .6, 9), (980, .3, 9)))
    return fade(room(x, .17, 1.2, 6000), .5), None


def musicbox(p, h):
    dec = float(I(p, [60, 96], [4.6, 2.4]))
    x = struck('musicbox', p, h, ((1, 1, dec), (6.24, .16, dec * .3), (2.0, .06, dec * .6), (17.2, .05, .25)), 4.2, stick=(7000, 12000), soft=.6, level=.035, wood=((520, .5, 9), (1250, .4, 10)))
    return fade(room(x, .22, 1.3, 7500, .4), .6), None


def bells(p, h):
    dec = float(I(p, [48, 72, 96], [8, 6, 3.5]))
    x = struck('bells', p, h, ((.5, .34, dec * 1.1), (1, .8, dec), (1.19, .3, dec * .6), (1.5, .17, dec * .5), (2, .62, dec * .55), (2.52, .16, dec * .3), (2.67, .13, dec * .3), (3.01, .2, dec * .28), (4.17, .16, dec * .18), (5.43, .1, dec * .12), (6.8, .06, dec * .08)), 6.5, stick=(4200, 9000), soft=.7, level=.02, spread=.6)
    return fade(room(x, .3, 2.2, 7500, .5), .9), None
