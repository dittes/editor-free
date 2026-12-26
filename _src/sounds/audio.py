"""Small audio toolbox for build.py. Sounds are float arrays [samples, channels] at 44.1 kHz."""

import subprocess

import numpy as np
from scipy import signal

SR = 44100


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


def mp3(x, quality):
    pcm = (np.clip(x, -1, 1)).astype('<f4').tobytes()
    r = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', str(x.shape[1]), '-i', '-',
                        '-c:a', 'libmp3lame', '-q:a', str(quality), '-id3v2_version', '0', '-f', 'mp3', '-'], input=pcm, capture_output=True, check=True)
    return r.stdout
