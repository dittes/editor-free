"""Small audio toolbox for build.py. Sounds are float arrays [samples, channels] at 44.1 kHz."""

import re
import subprocess
from functools import lru_cache

import numpy as np
import soundfile as sf
from scipy import signal

SR = 44100
NOTES = {'c': 0, 'd': 2, 'e': 4, 'f': 5, 'g': 7, 'a': 9, 'b': 11}


@lru_cache(maxsize=64)
def _load(path):
    x, sr = sf.read(path, always_2d=True, dtype='float64')
    x = x - x.mean(axis=0)
    if sr != SR:
        g = np.gcd(sr, SR)
        x = signal.resample_poly(x, SR // g, sr // g, axis=0)
    return x


def load(path):
    return _load(str(path)).copy()


def note_number(name):
    """'F#3' or 'eb2' as a MIDI number with C4 = 60 (libraries that count differently are shifted later)."""
    m = re.fullmatch(r'([A-Ga-g])([#b]?)(-?\d)', name)
    return NOTES[m[1].lower()] + {'#': 1, 'b': -1, '': 0}[m[2]] + 12 * (int(m[3]) + 1)


def freq(p):
    return 440 * 2 ** ((p - 69) / 12)


# ─── Filters and dynamics ─────────────────────────────────────────────────────

def _biquad(x, b, a):
    return signal.lfilter(np.array(b) / a[0], np.array(a) / a[0], x, axis=0)


def peak(x, f, db, q=1.0):
    A, w = 10 ** (db / 40), 2 * np.pi * f / SR
    al, c = np.sin(w) / (2 * q), np.cos(w)
    return _biquad(x, [1 + al * A, -2 * c, 1 - al * A], [1 + al / A, -2 * c, 1 - al / A])


def shelf(x, f, db, high=False):
    A, w = 10 ** (db / 40), 2 * np.pi * f / SR
    c, s, k = np.cos(w), np.sin(w) / 2 * np.sqrt(2), 2 * np.sqrt(A)
    h = -1 if high else 1
    b = [A * ((A + 1) - h * (A - 1) * c + k * s), h * 2 * A * ((A - 1) - h * (A + 1) * c), A * ((A + 1) - h * (A - 1) * c - k * s)]
    a = [(A + 1) + h * (A - 1) * c + k * s, -h * 2 * ((A - 1) + h * (A + 1) * c), (A + 1) + h * (A - 1) * c - k * s]
    return _biquad(x, b, a)


def cut(x, f, kind='highpass', order=2):
    return signal.sosfilt(signal.butter(order, f, kind, fs=SR, output='sos'), x, axis=0)


def compress(x, thr=-18, ratio=3, attack=.005, release=.09):
    """Feed-forward compressor; thr is relative to the sound's own peak."""
    level = np.abs(x).max(axis=1)
    top = level.max() or 1
    env, e = np.empty_like(level), 0.0
    up, down = np.exp(-1 / (attack * SR)), np.exp(-1 / (release * SR))
    for i, v in enumerate(level):
        e = v + (e - v) * (up if v > e else down)
        env[i] = e
    over = np.maximum(0, 20 * np.log10(env / top + 1e-9) - thr)
    return x * (10 ** (-over * (1 - 1 / ratio) / 20))[:, None]


def saturate(x, k, bias=0.0):
    """Soft clipping, calculated at four times the rate so that it adds no false tones."""
    m = np.abs(x).max() or 1
    y = signal.resample_poly(x / m, 4, 1, axis=0)
    y = np.tanh(y * k + bias) - np.tanh(bias)
    y = signal.resample_poly(y, 1, 4, axis=0)
    return y / (np.abs(y).max() or 1) * m


def loudness(x, a=0, b=.4):
    """Level in dB of a stretch in seconds, weighted roughly like hearing."""
    y = x[int(a * SR):max(int(b * SR), 1)]
    y = shelf(cut(y, 45), 1700, 4, high=True)
    # Halfway between two loudspeakers and one
    both, one = np.sum(y ** 2, axis=1), np.sum(y, axis=1) ** 2 / y.shape[1]
    return 10 * np.log10(np.mean(both + one) / 2 + 1e-12)


# ─── Notes ────────────────────────────────────────────────────────────────────

def envelope(x, win=.002):
    n = int(win * SR)
    m = np.abs(x).max(axis=1)
    return signal.convolve(m, np.ones(n) / n, 'same')


def onset(x, thr):
    e = envelope(x)
    return int(np.argmax(e > thr * e[:int(1.5 * SR)].max()))


def stereo(x):
    return np.repeat(x, 2, axis=1) if x.shape[1] == 1 else x[:, :2]


def together(x, reach=70):
    """Moves the right side of a widely recorded note by up to 1.6 ms to where it fits the left side
    best. Otherwise some notes nearly vanish on a phone or any other single loudspeaker."""
    if x.shape[1] < 2:
        return x
    a, b = (x[:SR, c] for c in (0, 1))
    cc = signal.correlate(a, b, 'full', method='fft')
    mid = len(b) - 1
    d = int(np.argmax(cc[mid - reach:mid + reach + 1])) - reach
    y = np.zeros_like(x)
    y[:, 0] = x[:, 0]
    if d >= 0:
        y[d:, 1] = x[:len(x) - d, 1]
    else:
        y[:d, 1] = x[-d:, 1]
    return y


def level_out(x, start=.7, amount=.75):
    """Evens out the swelling of a held note after its beginning."""
    e = np.sqrt(signal.fftconvolve(np.mean(x ** 2, axis=1), np.hanning(int(.45 * SR)) / (.225 * SR), 'same').clip(1e-12))
    i = int(start * SR)
    g = (e[i] / e[i:]) ** amount
    x = x.copy()
    x[i:] *= np.clip(g, .35, 2.8)[:, None]
    return x


def pitch_error(x, p, span=60):
    """How many cents the sound is off the note p, from its first partials."""
    m = x.mean(axis=1)[int(.12 * SR):int(1.6 * SR)]
    if len(m) < .15 * SR:
        return 0
    n = 1 << 19
    s = np.abs(np.fft.rfft(m * np.hanning(len(m)), n))
    cents, weight = [], []
    for h in range(1, 5):
        f = freq(p) * h
        a, b = (int(f * 2 ** (c / 1200) * n / SR) for c in (-span, span))
        if b >= len(s) - 1:
            break
        i = a + int(np.argmax(s[a:b + 1]))
        cents.append(1200 * np.log2(i * SR / n / f))
        weight.append(s[i] / h)
    return float(np.average(cents, weights=weight))


def early_pitch_error(x, p, span=45):
    """How many cents the first half second is off the note p, by its fundamental."""
    m = x.mean(axis=1)[int(.05 * SR):int(.55 * SR)]
    m, t = m * np.hanning(len(m)), np.arange(len(m)) / SR
    return max(range(-span, span + 1), key=lambda c: abs(np.dot(m, np.exp(-2j * np.pi * freq(p) * 2 ** (c / 1200) * t))))


def octave_vote(x, p):
    """The octave shift (in octaves) at which the sound really repeats, or None if that is unclear."""
    m = x.mean(axis=1)[int(.1 * SR):int(.6 * SR)]
    ac = signal.correlate(m, m, 'full', method='fft')[len(m) - 1:]
    score = {}
    for o in (-2, -1, 0, 1, 2):
        lag = SR / freq(p + 12 * o)
        if 8 < lag < len(m) / 3:
            lo, hi = int(lag * .97), int(lag * 1.03) + 2
            score[o] = ac[lo:hi].max() / ac[0]
    best = max(score.values())
    return max(o for o, v in score.items() if v > best * .93) if best > .4 else None


def shift(x, semitones):
    """Transposes by resampling."""
    if abs(semitones) < .005:
        return x
    k = 2 ** (semitones / 12)
    t = np.arange(int((len(x) - 1) / k)) * k
    # Band-limited enough for the few semitones used here
    y = signal.resample_poly(x, 4, 1, axis=0)
    return np.stack([np.interp(t * 4, np.arange(len(y)), y[:, c]) for c in range(y.shape[1])], axis=1)


def make_loop(x, start=1.0, end=4.6, fade=.28, guard=.06):
    """Bends a held note so that it repeats without a seam. Returns the sound and the loop in seconds.

    The last stretch before the loop's end melts into what comes before its start and carries on a
    little beyond, so the seam stays clean even if a decoder shifts the sound by a few milliseconds."""
    end = min(end, len(x) / SR - .12)
    start = min(start, end - .7)
    if start < fade + guard + .1:
        start = fade + guard + .1
    # The same level at both ends
    a, b = int(start * SR), int(end * SR)
    w = int(.2 * SR)
    ra, rb = (np.sqrt(np.mean(x[max(0, i - w):i] ** 2)) + 1e-9 for i in (a, b))
    k = np.ones(len(x))
    k[a:b] = np.exp(np.linspace(0, np.log(ra / rb), b - a))
    k[b:] = ra / rb
    x = x * np.clip(k, .4, 2.5)[:, None]
    # The start that fits the end best
    m, w = x.mean(axis=1), int(.09 * SR)
    ref = m[b - w:b]
    lo, hi = max(int((fade + guard) * SR) + w, a - int(.35 * SR)), min(b - int(.5 * SR), a + int(.35 * SR))
    seg = m[lo - w:hi]
    num = signal.correlate(seg, ref, 'valid', method='fft')
    c2 = np.cumsum(np.concatenate([[0], seg ** 2]))
    den = np.sqrt((c2[w:] - c2[:-w])[:len(num)] * np.sum(ref ** 2)) + 1e-9
    j = int(np.argmax(num / den))
    r, a = float(num[j] / den[j]), lo + j
    L, f, g = b - a, int(fade * SR), int(guard * SR)
    t = np.linspace(0, 1, f)[:, None]
    u, v = (1 - t, t) if r > .6 else (np.cos(t * np.pi / 2), np.sin(t * np.pi / 2))
    tail = int(.12 * SR)
    y = np.concatenate([x[:b], np.zeros((tail, x.shape[1]))])
    s, e = b - g - f, b - g
    y[s:e] = x[s:e] * u + x[s - L:e - L] * v
    y[e:b + tail] = x[e - L:b + tail - L]
    return y, (a / SR, b / SR), r


def mp3(x, quality):
    pcm = (np.clip(x, -1, 1)).astype('<f4').tobytes()
    r = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', str(x.shape[1]), '-i', '-',
                        '-c:a', 'libmp3lame', '-q:a', str(quality), '-id3v2_version', '0', '-f', 'mp3', '-'], input=pcm, capture_output=True, check=True)
    return r.stdout
