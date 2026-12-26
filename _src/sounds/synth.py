"""How the sounds are made: ringing modes, tables of overtones, bodies, rooms and noise that repeats."""

from functools import lru_cache

import numpy as np
from numba import njit
from scipy import signal

from audio import SR


def random(*seed):
    return np.random.default_rng([abs(hash(s)) % (1 << 32) if not isinstance(s, str) else sum(ord(c) * 131 ** i for i, c in enumerate(s)) % (1 << 32) for s in seed])


# ─── Things that ring ─────────────────────────────────────────────────────────

@njit(cache=True, fastmath=True)
def _ring(freqs, amps, rates, phases, n):
    x = np.zeros(n)
    for j in range(len(freqs)):
        w, r = 2 * np.pi * freqs[j] / SR, np.exp(-rates[j] / SR)
        k1, k2 = 2 * r * np.cos(w), r * r
        y1, y2 = amps[j] * np.sin(phases[j]), amps[j] * np.sin(phases[j] - w) / r
        m = min(n, int(14 / max(rates[j], 1e-3) * SR))
        for i in range(m):
            x[i] += y1
            y1, y2 = k1 * y1 - k2 * y2, y1
    return x


def ring(freqs, amps, rates, n, phases=None):
    """A sum of fading sines. rates: how fast each one fades, in 1/seconds (6.9 / rate is the time to −60 dB)."""
    f, a, r = np.broadcast_arrays(np.atleast_1d(np.asarray(freqs, float)), amps, rates)
    p = np.zeros(len(f)) if phases is None else np.broadcast_to(phases, f.shape)
    ok = (f < SR * .46) & (f > 0) & (np.abs(a) > 1e-9)
    return _ring(f[ok].copy(), a[ok].astype(float).copy(), r[ok].astype(float).copy(), p[ok].astype(float).copy(), int(n))


def pulse(ms, n=None):
    """A soft push, as from a felt hammer or a fingertip."""
    m = max(2, int(ms * SR / 1000))
    x = np.sin(np.linspace(0, np.pi, m)) ** 2
    return x if n is None else np.pad(x, (0, max(0, n - m)))[:n]


def conv(x, ir):
    """x (one channel) in a stereo body or room."""
    if ir.ndim == 1:
        ir = ir[:, None]
    return np.stack([signal.fftconvolve(x if x.ndim == 1 else x[:, min(c, x.shape[1] - 1)], ir[:, c])[:len(x)] for c in range(ir.shape[1])], axis=1)


@lru_cache(maxsize=32)
def body(name, modes, density=1.0, low=700, high=9000, q=28, tilt=-3.0, sec=.25, width=.3, grain=.8):
    """How a wooden body or soundboard answers a push: a few known resonances (Hz, gain, Q) and above
    them many narrow ones, the irregularity that makes every note of an instrument a little different.
    grain: how strong those are next to the plain sound."""
    r, n = random('body', name), int(sec * SR)
    m = int(150 * density)
    f = np.exp(np.sort(r.uniform(np.log(low), np.log(high), m)))
    rate = np.pi * f / (q * r.uniform(.6, 1.6, m))
    a, b = r.normal(0, 1, (2, m)) * (f / low) ** (tilt / 6.02) * rate
    ph, out = r.uniform(0, 2 * np.pi, m), []
    for c in (-1, 1):
        x = ring(f, a * np.sqrt(1 - width ** 2) + c * b * width, rate, n, ph)
        if not out:
            h = np.abs(np.fft.rfft(x, 1 << 15))[int(low / SR * (1 << 15)):int(min(high, low * 4) / SR * (1 << 15))]
            k = grain / np.sqrt(np.mean(h ** 2))
        x = x * k
        for hz, g, z in modes:
            x += ring([hz * (1 + .003 * c)], g * 2 * np.pi * hz / z / SR * 2, np.pi * hz / z, n)
        out.append(x)
    ir = np.stack(out, axis=1)
    ir[0] += 1
    ir[-400:] *= np.linspace(1, 0, 400)[:, None]
    return ir


@lru_cache(maxsize=8)
def _room(size, bright):
    """Reflections of a rectangular room (mirror sources), reaching two microphones, then a short diffuse tail."""
    r = random('room', int(size * 100))
    L = np.array([6.2, 4.7, 2.9]) * size
    src, mics = L * [.42, .36, .45], [L * [.56, .62, .52] + [d, 0, 0] for d in (-.35, .35)]
    n = int(.16 * SR * size + .22 * SR)
    ir = np.zeros((n, 2))
    direct = np.linalg.norm(src - mics[0])
    rng3 = range(-4, 5)
    for a in rng3:
        for b in rng3:
            for c in rng3:
                img = np.array([(2 * (k // 2) + (k % 2)) * l + (s if k % 2 == 0 else -s) for k, l, s in zip((a, b, c), L, src)])
                order = abs(a) + abs(b) + abs(c)
                if not order:
                    continue
                for ch, mic in enumerate(mics):
                    d = np.linalg.norm(img - mic)
                    at = (d - direct) / 343 * SR
                    i = int(at)
                    if 0 < i < n - 1:
                        g = .78 ** order * direct / d * (1 - .25 * (c != 0))
                        ir[i, ch] += g * (1 - at + i)
                        ir[i + 1, ch] += g * (at - i)
    t = np.arange(n) / SR
    tail = r.normal(0, 1, (n, 2)) * np.exp(-t * 13 / size)[:, None] * np.clip(t / .03, 0, 1)[:, None] * .035
    ir = ir + tail
    ir = signal.sosfilt(signal.butter(1, bright, 'lowpass', fs=SR, output='sos'), ir, axis=0)
    ir = signal.sosfilt(signal.butter(1, 180, 'highpass', fs=SR, output='sos'), ir, axis=0)
    ir[-800:] *= np.linspace(1, 0, 800)[:, None]
    return ir / np.sqrt(np.sum(ir ** 2, axis=0).mean())


def room(x, amount, size=1.0, bright=6000, tail=.25):
    """All acoustic sounds stand in the same room, which is what makes them belong together."""
    if x.ndim == 1:
        x = x[:, None]
    if x.shape[1] == 1:
        x = np.repeat(x, 2, axis=1)
    x = np.pad(x, ((0, int(tail * SR)), (0, 0)))
    return x + amount * conv(x, _room(size, bright))


# ─── Things that last ─────────────────────────────────────────────────────────
# A held note repeats a stretch of L samples. Everything in it (the pitch, each player's vibrato,
# the breath) is made to fit L exactly, so the repeat has no seam at all.

class Held:
    def __init__(self, p, seconds=4.0, start=1.0):
        f = 440 * 2 ** ((p - 69) / 12)
        self.k = round(f * seconds)
        self.L = round(self.k * SR / f)
        self.f = self.k * SR / self.L
        self.a = int(start * SR)
        self.n = self.a + self.L + int(.16 * SR)
        self.t = np.arange(self.n) / SR
        self.loop = (self.a / SR, (self.a + self.L) / SR)

    def lfo(self, hz, phase=0.0):
        """A slow wave with a whole number of rounds in the loop."""
        return np.sin(2 * np.pi * (max(1, round(hz * self.L / SR)) * np.arange(self.n) / self.L + phase))

    def drift(self, r, low=.3, high=4.0):
        """Slow, irregular movement around 0, about ±1."""
        k = np.arange(1, max(2, int(high * self.L / SR)) + 1)
        a = r.normal(0, 1, len(k)) / np.sqrt(1 + (k * SR / self.L / low) ** 2)
        s = np.zeros(self.L // 2 + 1, complex)
        s[k] = a * np.exp(2j * np.pi * r.uniform(0, 1, len(k)))
        x = np.fft.irfft(s, self.L)
        return self.tile(x / (x.std() + 1e-12) * .6)

    def tile(self, x):
        return np.tile(x, self.n // self.L + 1)[:self.n]

    def noise(self, r, shape=None):
        """Noise that repeats after L. shape(f): its level at each frequency."""
        f = np.fft.rfftfreq(self.L, 1 / SR)
        s = np.exp(2j * np.pi * r.uniform(0, 1, len(f))) * (1 if shape is None else shape(f))
        s[0] = 0
        x = np.fft.irfft(s, self.L)
        return self.tile(x / x.std())

    def phase(self, cents=0.0, move=None, ratio=1.0, start=None):
        """The phase of a player who is a few cents off and moves by "move" cents."""
        k = round(self.k * ratio * 2 ** (cents / 1200))
        ph = k * np.arange(self.n) / self.L
        if move is not None:
            f = k / self.L * (2 ** (move / 1200) - 1)
            base = f[self.a:self.a + self.L].mean()     # the movement must not change the number of rounds
            ph = ph + np.cumsum(f - base)
        return ph + (0 if start is None else start)


def steady(o, x, amount=.8, win=.35):
    """Many players together swell and fade at random; this evens it out, the way a good section does."""
    e = np.fft.irfft(np.fft.rfft(np.mean(x[o.a:o.a + o.L] ** 2, axis=1)) * np.exp(-(np.fft.rfftfreq(o.L, 1 / SR) * win) ** 2 * 3), o.L).clip(1e-12)
    g = (np.mean(e) / e) ** (amount / 2)
    return x * np.roll(o.tile(g), o.a % o.L)[:, None]


TABLE = 4096


@njit(cache=True, fastmath=True)
def _scan(tables, phase, pos):
    k, m = tables.shape
    y = np.empty(len(phase))
    for i in range(len(phase)):
        ph = phase[i] - np.floor(phase[i])
        u = ph * m
        j = int(u)
        d = u - j
        q = min(max(pos[i], 0.0), k - 1.001)
        t = int(q)
        e = q - t
        v = 0.0
        for z, g in ((t, 1 - e), (t + 1, e)):
            if g == 0.0:
                continue
            row = tables[z]
            a, b, c, h = row[(j - 1) % m], row[j % m], row[(j + 1) % m], row[(j + 2) % m]
            v += g * (b + .5 * d * (c - a + d * (2 * a - 5 * b + 4 * c - h + d * (3 * (b - c) + h - a))))
        y[i] = v
    return y


def scan(spectra, phase, pos=None):
    """Plays overtones. spectra: [table, overtone], real or complex levels of overtone 1, 2, 3 …;
    pos: which table, may lie between two."""
    s = np.atleast_2d(np.asarray(spectra))
    h = min(s.shape[1], TABLE // 4)
    full = np.zeros((max(2, len(s)), TABLE // 2 + 1), complex)
    full[:len(s), 1:h + 1] = s[:, :h] * -1j
    if len(s) == 1:
        full[1] = full[0]
    tables = np.fft.irfft(full, TABLE, axis=1) * TABLE / 2
    return _scan(tables, phase, np.zeros(len(phase)) if pos is None else np.broadcast_to(np.asarray(pos, float), phase.shape).copy())


def overtones(f, top=17500):
    """The numbers of the overtones of f that can be heard."""
    return np.arange(1, max(2, min(TABLE // 4, int(top / f))) + 1)


def ladder(f, fc, res=.3, poles=4):
    """What an analogue low-pass does to a frequency: level and phase."""
    g = 1 / (1 + 1j * f / fc)
    return g ** poles / (1 + res * 4 * g ** poles) * (1 + res * 1.6)


def rise(t, sec, power=1.0):
    return (1 - np.exp(-4 * np.clip(t, 0, None) / sec)) ** power


def pan(x, where):
    """where: −1 left … 1 right, equally loud everywhere."""
    a = (where + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)], axis=1) * np.sqrt(2)


def fade(x, sec):
    n = min(len(x), int(sec * SR))
    x[len(x) - n:] *= (np.cos(np.linspace(0, np.pi, n)) * .5 + .5)[:, None]
    return x
