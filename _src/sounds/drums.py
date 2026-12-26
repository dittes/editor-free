"""The drum kits. Drums are skins, shells, plates and wires: each is calculated from its own ringing modes.
v is how hard the drum is hit (0 to 1); r makes every hit a little different."""

import numpy as np

from audio import SR, compress, cut, peak, saturate, shelf
from synth import body, conv, fade, pan, pulse, random, ring, rise, room

SKIN = np.array([1, 1.594, 2.136, 2.296, 2.653, 2.918, 3.156, 3.501, 3.6, 3.652, 4.06, 4.154, 4.6, 4.83, 5.13, 5.4])    # modes of a round skin


def T(n):
    return np.arange(n) / SR


def hiss(r, n, low, high, sec, order=2, attack=.0003):
    x = r.normal(0, 1, n) * np.exp(-T(n) * 6.9 / sec) * (1 - np.exp(-T(n) / attack))
    x = cut(x, low, order=order)
    return x if high > 19000 else cut(x, high, 'lowpass', order)


def glide(f, up, sec, dec, n, phase=0.0):
    """A skin is tighter while it swings far: the pitch falls right after the hit."""
    t = T(n)
    return np.sin(2 * np.pi * np.cumsum(f * (1 + up * np.exp(-t / sec))) / SR + phase) * np.exp(-t * 6.9 / dec)


def both(x):
    return np.stack([x, x], axis=1)


# ─── Acoustic drums ───────────────────────────────────────────────────────────

def kick(r, v, *, f=54, sec=.42, click=1.0, up=.55, punch=1.0, hard=2.2, amount=.12, size=1.0, finish=None):
    n = int((sec + .35) * SR)
    f = f * (1 + r.normal(0, .004))
    x = glide(f, up * (.5 + .5 * v), .019, sec, n) * rise(T(n), .0016)
    x += .62 * glide(f * 1.72, up * .7, .014, sec * .5, n, .6) * punch
    m = SKIN[1:12]
    x += .16 * ring(f * 1.5 * m * r.normal(1, .012, len(m)), 1 / m * r.lognormal(0, .3, len(m)), 6.9 / (.16 / m ** .4), n, r.uniform(0, .6, len(m))) * (.8 + 1.6 * v)
    # The beater: felt or plastic meeting the skin
    hit = pulse(hard * (1.35 - .5 * v), n)
    snap = conv(hiss(r, n, 1500, 8000, .009) * .5 + np.diff(pulse(.9, n), append=0) * 1.5, body('beater', ((1350, .5, 4), (2900, .9, 4), (4300, .6, 5)), low=1800, high=9000, q=8))[:, 0]
    x += hit * .3 + snap * 1.1 * click * (.25 + .95 * v)
    x += .05 * hiss(r, n, 150, 900, .12)
    x = both(x)
    x = room(x, amount, size, 4500, .1)
    return fade(finish(x) if finish else x, .1)


def snare(r, v, *, f=188, sec=.28, wires=1.0, wire=.3, ringing=.5, tone=1.0, crack=1.0, bright=1.0, amount=.2, size=1.1, finish=None):
    n = int((max(sec, wire) * 1.6 + .25) * SR)
    t = T(n)
    f = f * (1 + r.normal(0, .005))
    head = glide(f, .16 * (.4 + v), .012, sec, n) + .62 * glide(f * 1.61, .1, .01, sec * .62, n, .5)
    m = SKIN[2:]
    head += .3 * ring(f * 1.08 * m * r.normal(1, .008, len(m)), m ** -.7 * r.lognormal(0, .35, len(m)), 6.9 / (sec * .6 / m ** .5), n, r.uniform(0, 1, len(m)))
    head += .11 * ringing * ring(np.array([912, 1378, 1866, 2411]) * f / 188, [1, .7, .5, .35], 6.9 / (sec * 1.3), n, r.uniform(0, 6, 4))
    # The wires under the drum are thrown off and rattle back: a hail of tiny taps that thins out
    hail = r.normal(0, 1, n) * (r.uniform(0, 1, n) < np.clip(1.1 * np.exp(-t / (wire * .5)), .03, 1))
    rattle = cut(hail, 900) * (.55 * np.exp(-t * 6.9 / (wire * .5)) + .45 * np.exp(-t * 6.9 / (wire * 1.45))) * rise(t, .0045)
    rattle = peak(peak(cut(rattle, 13500, 'lowpass', 1)[:, None], 5200, 5 * bright, .7), 2300, 2.5, 1)[:, 0]
    stick = conv(hiss(r, n, 1200, 12000, .006) + np.diff(pulse(.5, n), append=0) * 2.2, body('stick', ((820, .5, 5), (1700, .7, 5), (3600, .8, 5)), low=2000, high=11000, q=7))[:, 0]
    x = tone * head * (.75 + .25 * v) * rise(t, .001) + rattle * .5 * wires * (.45 + .55 * v) + stick * .3 * crack * (.15 + .95 * v)
    x = room(both(x), amount, size, 7000, .15)
    return fade(finish(x) if finish else x, .12)


def tom(r, v, *, f=100, sec=.6, up=.3, click=1.0, amount=.2, size=1.2, where=0.0, finish=None):
    n = int((sec * 1.25 + .2) * SR)
    f = f * (1 + r.normal(0, .004))
    x = glide(f, up * (.4 + .6 * v), .035, sec, n) + .5 * glide(f * 1.5, up * .8, .03, sec * .5, n, .4)
    m = SKIN[2:]
    x += .6 * v * ring(f * m * r.normal(1, .01, len(m)), m ** -.8 * r.lognormal(0, .35, len(m)), 6.9 / (sec * .4 / m ** .6), n, r.uniform(0, 1, len(m)))
    stick = conv(hiss(r, n, 700, 7000, .008) + np.diff(pulse(.8, n), append=0) * 1.8, body('stick', ((820, .5, 5), (1700, .7, 5), (3600, .8, 5)), low=2000, high=11000, q=7))[:, 0]
    x = x * rise(T(n), .0015) + stick * .8 * click * (.2 + .9 * v) + .12 * hiss(r, n, 200, 1500, .1)
    x = room(pan(x, where), amount, size, 5500, .15)
    return fade(finish(x) if finish else x, .15)


def rim(r, v, *, f=1.0, amount=.2, finish=None):
    n = int(.32 * SR)
    m = np.array([418, 835, 1240, 1735, 2480, 3310, 4720]) * f * r.normal(1, .006, 7)
    x = ring(m, [.45, .5, .55, 1, .6, .4, .25], 6.9 / np.array([.09, .07, .06, .055, .04, .03, .02]), n, r.uniform(0, .8, 7)) + hiss(r, n, 1500, 9000, .006) * .5 * v
    x = room(both(x), amount, 1.1, 6500, .1)
    return fade(finish(x) if finish else x, .1)


# ─── Metal ────────────────────────────────────────────────────────────────────

def plate(r, name, n, low, high, count, *, tilt=0.0, dec, build=None, spread=.6, strike=None):
    """A thin metal plate has hundreds of modes, closer and closer together. They belong to the plate;
    where the stick lands decides how strong each one is. dec(f): seconds to −60 dB."""
    p = random('plate', name)
    f = low * (high / low) ** (np.sort(p.uniform(0, 1, count)) ** .72)
    own = p.lognormal(0, .55, count)
    out = []
    a = own * r.lognormal(0, .4, count) * (f / low) ** tilt
    ph = r.uniform(0, 2 * np.pi, count)
    rate = 6.9 / (dec(f) * p.lognormal(0, .22, count))
    for c in range(2):
        g = a * (1 + spread * p.uniform(-1, 1, count))
        x = np.zeros(n)
        # The high part takes a moment to build up, as the bending waves run around the plate
        for lo, hi, late in ((0, 3000, 0), (3000, 7000, .3), (7000, 30000, 1)):
            k = (f >= lo) & (f < hi)
            y = ring(f[k], g[k], rate[k], n, ph[k] + (c * p.uniform(-.7, .7, k.sum())))
            x += y * (rise(T(n), build * late) if build and late else 1)
        out.append(x)
    x = np.stack(out, axis=1)
    return x / np.abs(x[:int(.2 * SR)]).max()


def hat(r, v, *, sec=.1, name='hat', low=420, grit=.45, hp=500, bright=1.0, tight=1.0, amount=.09, finish=None):
    """Two cymbals pressed together: short, dense, with the tick of the stick."""
    sec = sec * (.7 + .5 * v)
    n = int((sec * 2.2 + .12) * SR)
    x = plate(r, name, n, low, 17500, 420, tilt=.62, dec=lambda f: sec * 1.5 * (f / 6000) ** -.25)
    air = np.stack([hiss(r, n, 5500, 20000, sec * 1.2), hiss(r, n, 5500, 20000, sec * 1.2)], axis=1)
    x = x + grit * .3 * air
    tick = conv(np.diff(pulse(.35, n), append=0) * 1.5 + .6 * hiss(r, n, 2500, 15000, .003), body('tick', ((3300, .8, 5), (5200, .9, 6), (7800, .7, 6)), low=3000, high=14000, q=8))
    x = x + tick * .22 * tight * (.2 + v)
    x = shelf(cut(x, hp), 8000, 2.5 * bright + 3 * (v - .6), high=True)
    x = room(x, amount, 1.0, 9000, .05)
    return fade(finish(x) if finish else x, .04)


def open_hat(r, v, *, sec=.75, name='hat', low=420, hp=420, bright=1.0, amount=.1, sizzle=1.0, finish=None):
    n = int((sec * 1.25 + .15) * SR)
    x = plate(r, name, n, low, 17500, 520, tilt=.5, build=.012, dec=lambda f: sec * 1.35 * (f / 5000) ** -.3)
    # The edges chatter against each other
    chat = np.repeat(r.uniform(.3, 1, n // 90 + 2), 90)[:n]
    air = np.stack([hiss(r, n, 5000, 20000, sec * 1.05), hiss(r, n, 5000, 20000, sec * 1.05)], axis=1)
    x = x + .17 * sizzle * air * chat[:, None] + hiss(r, n, 3000, 14000, .004)[:, None] * .12 * v
    x = shelf(cut(x, hp), 8000, 2.5 * bright, high=True)
    x = room(x, amount, 1.1, 9000, .05)
    return fade(finish(x) if finish else x, .12)


def ride(r, v, *, sec=3.0, bright=1.0, amount=.1, finish=None):
    n = int(sec * SR)
    wash = plate(r, 'ride', n, 330, 16500, 900, tilt=.32, build=.05, dec=lambda f: np.interp(f, [300, 1500, 5000, 12000], [3.6, 3.0, 2.1, 1.0]) * sec / 3)
    p = random('ride ping')
    m = np.array([2.05, 2.94, 3.37, 4.42, 5.21, 6.85, 8.1]) * 1000 * p.normal(1, .01, 7)
    ping = np.stack([ring(m, r.lognormal(0, .2, 7) * [.5, 1, .8, .7, .55, .4, .25], 6.9 / (np.array([1.1, .9, .85, .6, .5, .35, .25]) * 1.3), n, r.uniform(0, 1, 7) + c * .5) for c in (0, 1)], axis=1)
    tick = conv(np.diff(pulse(.4, n), append=0) + .5 * hiss(r, n, 2500, 14000, .003), body('tick', ((3300, .8, 5), (5200, .9, 6), (7800, .7, 6)), low=3000, high=14000, q=8))
    x = wash * (.25 + .4 * v) + ping * .17 + tick * .16 * (.3 + v)
    x = room(shelf(cut(x, 260), 8500, 2 * bright, high=True), amount, 1.3, 9000, .1)
    return fade(finish(x) if finish else x, .8)


def crash(r, v, *, sec=3.4, name='crash', bright=1.0, amount=.12, finish=None):
    n = int(sec * SR)
    x = plate(r, name, n, 260, 17500, 1500, tilt=.36, build=.028, dec=lambda f: np.interp(f, [250, 1200, 4000, 9000, 16000], [4.2, 3.6, 2.7, 1.8, 1.1]) * sec / 3.4)
    t = T(n)
    air = np.stack([hiss(r, n, 3500, 20000, sec * .5, attack=.012) for _ in (0, 1)], axis=1)
    x = x + .1 * air * (.5 + v) + hiss(r, n, 900, 9000, .02)[:, None] * .14 * v
    x = x * (1 + .5 * np.exp(-t / .09))[:, None]
    x = room(shelf(cut(x, 240), 8500, 2 * bright, high=True), amount, 1.5, 9000, .1)
    return fade(finish(x) if finish else x, 1.2)


# ─── Hands and small percussion ───────────────────────────────────────────────

def clap(r, v, *, people=7, sec=.16, tight=1.0, amount=.4, bright=1.0, finish=None):
    """A few people clapping: every pair of hands has its own hollow and its own idea of the beat."""
    n = int((sec * 2 + .25) * SR)
    x = np.zeros((n, 2))
    for i in range(people):
        at = int(np.clip(r.normal(.012, .0085 / tight), 0, .034) * SR) if i else 0
        f = r.uniform(900, 1550)
        hit = hiss(r, n, 500, 12000, .02 if i < people - 1 else sec * .8, attack=.0002)
        y = conv(hit, body('hands %d' % i, ((f, 1.6, 3), (f * 2.3, .9, 4), (f * 4.1, .45, 4)), low=1500, high=9000, q=6, sec=.06))[:, 0]
        x += np.roll(pan(y * r.uniform(.6, 1), r.uniform(-.55, .55)), at, axis=0)
    x = shelf(cut(x, 420), 5500, 1.5 * bright, high=True)
    x = room(x, amount, 1.3, 7000, .1)
    return fade(finish(x) if finish else x, .15)


def shaker(r, v, *, sec=.085, finish=None):
    """Grains thrown against a shell: first a few, then all, then a few again."""
    n = int(.26 * SR)
    t = T(n)
    hump = np.exp(-((t - .028) / .02) ** 2) + .4 * np.exp(-np.clip(t - .03, 0, None) * 6.9 / sec) * (t > .015)
    grains = r.normal(0, 1, n) * (r.uniform(0, 1, n) < .02 + .3 * hump) * hump
    x = conv(grains, body('shaker', ((3900, .8, 3), (6400, 1.6, 3), (9300, 1.2, 4)), low=3000, high=15000, q=6, sec=.05))
    x = room(cut(x, 2200), .1, 1.0, 9000, .05)
    return fade(finish(x) if finish else x, .05)


def conga(r, v, *, f=212, finish=None):
    n = int(.75 * SR)
    x = glide(f, .05 * v, .02, .42, n) * rise(T(n), .0012)
    m = SKIN[1:10]
    x += .42 * ring(f * m * r.normal(1, .008, len(m)), m ** -.9 * r.lognormal(0, .25, len(m)), 6.9 / (.2 / m ** .55), n, r.uniform(0, .8, len(m)))
    slap = conv(hiss(r, n, 500, 6000, .01) + pulse(1.6, n) * .6, body('hands 0', ((1050, 1.6, 3), (2400, .9, 4), (4300, .45, 4)), low=1500, high=9000, q=6, sec=.06))[:, 0]
    x = room(both(x + slap * .12 * (.3 + v)), .2, 1.2, 6000, .1)
    return fade(finish(x) if finish else x, .2)


def cowbell(r, v, *, finish=None):
    n = int(.6 * SR)
    m = np.array([562, 845, 1390, 1995, 2680, 3420, 4380, 5900]) * r.normal(1, .003, 8)
    x = ring(m, [.8, 1, .45, .5, .3, .26, .2, .12], 6.9 / np.array([.34, .3, .2, .16, .12, .1, .08, .05]), n, r.uniform(0, 1, 8)) + hiss(r, n, 1500, 9000, .005) * .35 * v
    x = room(both(cut(x, 300)), .15, 1.1, 7000, .1)
    return fade(finish(x) if finish else x, .15)


# ─── Drum computers ───────────────────────────────────────────────────────────

def e_kick(r, v, *, f=48, top=5.0, drop=.016, second=.35, slow=.06, sec=.45, drive=2.0, click=.5, hold=0.0, finish=None):
    """A sine that falls from high to low, pushed into a warm amplifier."""
    n = int((sec + hold + .15) * SR)
    t = T(n)
    ph = np.cumsum(f * (1 + top * np.exp(-t / drop) + second * np.exp(-t / slow))) / SR
    x = np.sin(2 * np.pi * ph) * np.exp(-np.clip(t - hold, 0, None) * 6.9 / sec / 1.5) * rise(t, .0008)
    x = saturate(both(x), drive, .32)
    x += both(hiss(r, n, 2200, 12000, .004) * .2 + np.diff(pulse(.4, n), append=0) * .5) * click * (.4 + .6 * v)
    x = cut(x, 28)
    return fade(finish(x) if finish else x, .06)


def e_snare(r, v, *, f=185, sec=.2, noise=.8, body_sec=.11, low=900, bright=1.0, amount=.12, size=1.2, gate=None, drive=1.4, finish=None):
    n = int((sec * 1.7 + (.35 if gate else .15)) * SR)
    t = T(n)
    x = glide(f, 1.1, .008, body_sec * 1.6, n) + .6 * glide(f * 1.78, .8, .007, body_sec, n, .3)
    wire = np.stack([hiss(r, n, low, 20000, sec * 1.2, attack=.0006) for _ in (0, 1)], axis=1)
    wire = .75 * wire.mean(axis=1, keepdims=True) * np.sqrt(2) + .35 * wire
    wire = shelf(peak(wire, 3800, 2.5, .7), 8500, -2 + 2 * bright, high=True)
    x = both(x * .85) + wire * .36 * noise + both(hiss(r, n, 2500, 14000, .005) * .35)
    x = saturate(x, drive, .05)
    x = room(x, amount * (4 if gate else 1), size * (1.9 if gate else 1), 7500, .1)
    if gate:
        x *= (1 / (1 + np.exp((T(len(x)) - gate) / .007)))[:, None]
    return fade(finish(x) if finish else x, .06)


def e_hat(r, v, *, sec=.05, tone=1.0, hp=7000, squash=1.0, long=False, finish=None):
    """Six square waves that do not fit together, as in the drum computers of the 1980s, with only the top left."""
    sec = sec * (1 if long else .8 + .3 * v)
    n = int((sec * 1.5 + .05) * SR)
    x = np.zeros((n, 2))
    for i, f0 in enumerate((205.3, 304.4, 369.6, 522.7, 540, 800)):
        k = np.arange(1, 90, 2)
        y = ring(k * f0 * 1.9 * r.normal(1, .0006), 1 / k, .01, n, r.uniform(0, 6.28))
        x += pan(y, (-.25, .2, .1, -.1, .25, -.2)[i])
    x = x / x.std() * .5 * tone + .5 * (.85 * r.normal(0, 1, (n, 1)) + .4 * r.normal(0, 1, (n, 2))) * (1.15 - .55 * tone)
    x = cut(cut(x, hp, order=3), hp * .8)
    t = T(n)
    x *= (np.exp(-t * 6.9 / sec) * .85 + .15 * np.exp(-t * 6.9 / (sec * 2.2)) + .5 * np.exp(-t / .0025))[:, None] * rise(t, .0006)[:, None]
    x = room(x, .06, .9, 10000, .03)
    return fade(finish(x) if finish else x, .03)


def e_tom(r, v, *, f=100, sec=.5, where=0.0, finish=None):
    n = int((sec * 1.2 + .1) * SR)
    x = glide(f, 1.2, .045, sec * 1.3, n) + .25 * glide(f * 1.5, 1.0, .04, sec * .6, n) + hiss(r, n, 900, 9000, .012) * .14
    x = room(saturate(pan(x * rise(T(n), .001), where), 1.4, .05), .12, 1.4, 6000, .1)
    return fade(finish(x) if finish else x, .1)


def e_clap(r, v, *, sec=.18, bright=1.0, amount=.25, finish=None):
    n = int((sec * 1.8 + .2) * SR)
    x = np.zeros((n, 2))
    for at, lv, d in ((0, .8, .012), (.0105, .75, .012), (.0212, .85, .013), (.0315, 1, sec * 1.4)):
        for c in (0, 1):
            y = hiss(r, n, 700, 14000, d, attack=.0002) * lv
            x[:, c] += np.roll(y, int((at + r.normal(0, .0004)) * SR))
    x = .8 * x.mean(axis=1, keepdims=True) * np.sqrt(2) + .35 * x
    x = shelf(peak(peak(cut(x, 600), 1150, 8, 1.3), 2600, 3, 1), 6500, 1 * bright, high=True)
    x = room(saturate(x, 1.3), amount, 1.5, 7500, .1)
    return fade(finish(x) if finish else x, .1)


# ─── The kits ─────────────────────────────────────────────────────────────────

def dusty(x):
    """An old sampler with a worn tape behind it."""
    x = saturate(peak(cut(cut(x, 55), 7600, 'lowpass', 3), 190, 2, .8), 2.0, .12)
    m = np.abs(x).max()
    return cut(cut(np.round(x / m * 150) / 150 * m, 45), 8800, 'lowpass', 2)


def press(thr=-10, ratio=3, attack=.006, release=.09, warm=0.0):
    return lambda x: compress(saturate(x, warm, .08) if warm else x, thr, ratio, attack, release)


# {drum: (function, settings, strengths, different hits of each strength)}
def kits():
    toms = ((45, 82, -.35), (47, 116, .05), (50, 158, .4))
    small = {70: (shaker, {}, 1, 4), 63: (conga, {}, 3, 2), 56: (cowbell, {}, 2, 2)}
    return {
        'studio': {
            36: (kick, dict(f=55, sec=.62, click=1.0, finish=lambda x: compress(peak(peak(x, 60, 2.5, 1), 330, -5, .9), -9, 3, .008, .08)), 4, 3),
            38: (snare, dict(finish=lambda x: compress(peak(peak(cut(x, 90), 205, 2.5, 1), 480, -2.5, 1.1), -10, 2.6, .006, .09)), 5, 3),
            39: (clap, {}, 2, 3), 37: (rim, {}, 3, 2), 42: (hat, {}, 4, 4), 46: (open_hat, {}, 3, 2),
            **{k: (tom, dict(f=f, where=w, sec=1.05, finish=press(-10, 2.4, .008, .12)), 3, 2) for k, f, w in toms},
            51: (ride, {}, 3, 2), 49: (crash, {}, 2, 2), **small},
        'rock': {
            36: (kick, dict(f=58, sec=.55, click=1.7, up=.7, hard=1.7, amount=.3, size=1.6, finish=lambda x: compress(saturate(peak(peak(peak(x, 62, 3, 1), 380, -6, .9), 3600, 3, .8), 1.5), -11, 4, .009, .1)), 4, 3),
            38: (snare, dict(f=196, sec=.32, wire=.36, crack=1.5, ringing=.8, amount=.42, size=1.8, finish=lambda x: compress(saturate(peak(cut(x, 95), 200, 4, 1), 1.5), -12, 3.5, .007, .12)), 5, 3),
            39: (clap, dict(amount=.55), 2, 3), 37: (rim, dict(amount=.35), 3, 2), 42: (hat, dict(sec=.12, low=360, name='hat rock', amount=.16), 4, 4), 46: (open_hat, dict(sec=1.0, low=360, name='hat rock', amount=.2), 3, 2),
            **{k: (tom, dict(f=f * .93, where=w * 1.2, sec=1.2, click=1.4, amount=.38, size=1.8, finish=lambda x: compress(saturate(x, 1.3), -11, 3.2, .009, .16)), 3, 2) for k, f, w in toms},
            51: (ride, dict(amount=.18), 3, 2), 49: (crash, dict(sec=4.0, name='crash rock', amount=.22), 2, 2), **small},
        'lofi': {
            36: (kick, dict(f=57, sec=.45, click=.5, up=.4, hard=3, amount=.2, finish=lambda x: dusty(press(-9, 3)(x))), 4, 2),
            38: (snare, dict(f=176, sec=.2, wire=.21, crack=.7, bright=.4, amount=.3, finish=dusty), 4, 3),
            39: (clap, dict(people=4, sec=.12, finish=dusty), 2, 3), 37: (rim, dict(f=.9, finish=dusty), 3, 2), 42: (hat, dict(sec=.08, name='hat lofi', finish=dusty), 4, 4), 46: (open_hat, dict(sec=.42, name='hat lofi', finish=dusty), 2, 2),
            **{k: (tom, dict(f=f, where=w * .6, sec=.7, finish=dusty), 3, 1) for k, f, w in toms},
            51: (ride, dict(sec=2.2, finish=dusty), 2, 2), 49: (crash, dict(sec=2.2, finish=dusty), 2, 1), **{k: (f, dict(finish=dusty), a, b) for k, (f, _, a, b) in small.items()}},
        'brush': {
            36: (kick, dict(f=62, sec=.6, click=.3, up=.25, hard=4.2, amount=.3, size=1.5), 4, 2),
            38: (brush, {}, 4, 3), 39: (clap, dict(people=4, amount=.5), 2, 3), 37: (rim, dict(amount=.35), 3, 2),
            42: (hat, dict(sec=.11, name='hat jazz', low=380, tight=.5, bright=.6, amount=.2), 4, 4), 46: (open_hat, dict(sec=.8, name='hat jazz', low=380, bright=.6, amount=.2), 3, 2),
            **{k: (tom, dict(f=f * 1.12, where=w, sec=1.1, click=.5, amount=.32, size=1.5), 3, 2) for k, f, w in toms},
            51: (ride, dict(sec=3.4, bright=.6, amount=.22), 3, 2), 49: (crash, dict(name='crash jazz', bright=.6, amount=.22), 2, 2), **small},
        'boom': {
            36: (e_kick, dict(f=45, top=3.2, drop=.012, second=.3, slow=.05, sec=.85, hold=.05, drive=1.9, click=.5), 2, 1),
            38: (e_snare, dict(f=205, sec=.24, noise=1.0, body_sec=.11, low=1300, bright=1.6, drive=1.8), 3, 2),
            39: (e_clap, dict(bright=2), 2, 2), 37: (rim, dict(f=1.12, amount=.08), 2, 1), 42: (e_hat, dict(sec=.07, hp=7000), 3, 2), 46: (e_hat, dict(sec=.5, hp=6600, long=True), 2, 1),
            **{k: (e_tom, dict(f=f * .8, where=w, sec=.6), 2, 1) for k, f, w in toms}, 51: (ride, dict(sec=2.4, bright=1.5), 2, 2), 49: (crash, dict(sec=2.8, bright=1.6), 2, 1), **small},
        'club': {
            36: (e_kick, dict(f=50, top=6.5, drop=.0095, second=.75, slow=.036, sec=.3, hold=.03, drive=2.8, click=.9, finish=press(-8, 3, .004, .06)), 2, 1),
            38: (e_snare, dict(f=195, sec=.27, noise=1.1, low=800, bright=1.3, drive=1.7, amount=.2), 3, 2),
            39: (e_clap, dict(sec=.22, amount=.4, bright=2), 2, 2), 37: (rim, dict(f=1.05, amount=.12), 2, 1), 42: (e_hat, dict(sec=.08, tone=.75, hp=6400), 3, 2), 46: (e_hat, dict(sec=.42, tone=.75, hp=6200, long=True), 2, 1),
            **{k: (e_tom, dict(f=f, where=w, sec=.4), 2, 1) for k, f, w in toms}, 51: (ride, dict(sec=2.2, bright=1.5), 2, 2), 49: (crash, dict(sec=3.0, bright=1.6), 2, 1), **small},
        'electro': {
            36: (e_kick, dict(f=54, top=4.0, drop=.02, second=.5, slow=.05, sec=.32, drive=1.7, click=.9), 2, 1),
            38: (e_snare, dict(f=215, sec=.34, noise=1.0, body_sec=.16, low=700, gate=.23, amount=.24, drive=1.6), 3, 2),
            39: (e_clap, dict(sec=.2, amount=.5), 2, 2), 37: (rim, dict(f=1.2, amount=.15), 2, 1), 42: (e_hat, dict(sec=.075, hp=5800), 3, 2), 46: (e_hat, dict(sec=.45, hp=5600, long=True), 2, 1),
            **{k: (e_tom, dict(f=f * 1.05, where=w * 1.4, sec=.55), 2, 1) for k, f, w in toms}, 51: (ride, dict(sec=2.4), 2, 2), 49: (crash, dict(sec=3.0), 2, 1), **small},
    }


def brush(r, v, *, finish=None):
    """Wire brushes on a snare drum: many thin wires land one after another."""
    n = int(.5 * SR)
    t = T(n)
    land = np.exp(-((t - .008) / .009) ** 2) + .22 * np.exp(-t * 6.9 / .3)
    x = shelf(cut(r.normal(0, 1, n) * land, 700)[:, None], 6000, -4, high=True)[:, 0] * .4
    x += (glide(196, .05, .01, .16, n) + .5 * glide(318, .05, .01, .1, n, .4)) * .5 * (.4 + v) * rise(t, .004)
    x += .2 * hiss(r, n, 1500, 9000, .22, attack=.008) * (.4 + v)
    return fade(room(both(x), .32, 1.5, 7000, .15), .15)
