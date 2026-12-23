"""pack.py: turn the renders of scenes.py into the files in logo/mockups/. Run: python pack.py <render folder> <logo/mockups> [scene ...]

Per scene: light.webp (light falling on a white product, untinted things as they are), gloss.webp (reflections,
half size), mask.webp (red = product, green = second product, blue = backdrop) and print.bin (where the logo goes).
print.bin is deflated: per print area a grid of u and v every STEP pixels, 16 bit, stored as differences along the row.
"""
import json
import os
import sys
import zlib

import cv2
import numpy as np
import OpenEXR

ALBEDO = np.array([0.72, 0.72, 0.5], np.float32)
STEP = 8
SCALE = 12000
NONE = -32768


def read(path):
    return OpenEXR.File(path).channels()['RGB'].pixels.astype(np.float32)


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, 12.92 * x, 1.055 * x ** (1 / 2.4) - 0.055)


def save(path, img, quality):
    ok, buf = cv2.imencode('.webp', (img[..., ::-1] * 255 + 0.5).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, quality])
    assert ok
    open(path, 'wb').write(buf.tobytes())


def grid(uv, area):
    """u and v at every STEP-th pixel; near the edge of the area they are continued by a local flat fit."""
    h, w = area.shape
    ys, xs = np.arange(0, h + STEP, STEP), np.arange(0, w + STEP, STEP)
    out = np.full((len(ys), len(xs), 2), np.nan)
    ok = area & (np.abs(uv - 0.5) < 1.6).all(-1)
    near = cv2.dilate(ok.astype(np.uint8), np.ones((41, 41), np.uint8)) > 0
    for i, y in enumerate(ys):
        for j, x in enumerate(xs):
            cy, cx = min(y, h - 1), min(x, w - 1)
            if y < h and x < w and ok[y, x]:
                out[i, j] = uv[y, x]
            elif near[cy, cx]:
                r = 24
                y0, x0 = max(0, cy - r), max(0, cx - r)
                yy, xx = np.nonzero(ok[y0:cy + r, x0:cx + r])
                if len(yy) < 12:
                    continue
                if len(yy) > 400:
                    k = np.linspace(0, len(yy) - 1, 400).astype(int)
                    yy, xx = yy[k], xx[k]
                A = np.c_[yy + y0 - y, xx + x0 - x, np.ones(len(yy))]
                out[i, j] = np.linalg.lstsq(A, uv[yy + y0, xx + x0], rcond=None)[0][2]
    out[~(np.abs(out - 0.5) < 1.6).all(-1)] = np.nan
    return out


def pack(src, dst, name):
    light, gloss, mask, uv = (read(f'{src}/{name}-{p}.exr') for p in ('light', 'gloss', 'mask', 'uv'))
    h, w = light.shape[:2]
    mask = np.clip(mask, 0, 1)
    total = np.clip(mask.sum(-1, keepdims=True), 0, 1)
    # reflections, continued a little beyond the edges of the products
    ms = cv2.resize(total, (w // 2, h // 2), interpolation=cv2.INTER_AREA)[..., None]
    core = (ms > 0.98).astype(np.float32)
    blur = lambda a, k: cv2.GaussianBlur(a, (0, 0), k).reshape(a.shape)
    g = gloss * core
    fill = blur(g, 3) / np.maximum(blur(core, 3), 1e-4)
    g = np.where(core > 0, gloss, np.where(blur(core, 3) > 1e-3, fill, 0))
    gfull = cv2.resize(g, (w, h), interpolation=cv2.INTER_LINEAR)
    albedo = (mask * ALBEDO).sum(-1, keepdims=True) + (1 - total)
    L = np.maximum(light - gfull * total, 0) / albedo
    # brightness: a white product reaches 93 % in most of its brighter parts
    zone = (mask[..., 0] > 0.99) if name != 'wall' else (mask[..., 2] > 0.99)
    k = 0.93 / np.percentile((L + gfull)[zone].max(-1), 88)
    k = float(k)
    gain = float(max(1, np.percentile(L.max(-1), 99.8) * k))      # files hold values up to 1, brighter places need headroom
    d = f'{dst}/{name}'
    os.makedirs(d, exist_ok=True)
    save(f'{d}/light.webp', srgb(L * k / gain), 88)
    save(f'{d}/gloss.webp', srgb(g * k / gain), 80)
    save(f'{d}/mask.webp', mask, 101)
    ids = np.round(uv[..., 2]).astype(int)
    parts, areas = [], []
    for a in range(1, ids.max() + 1):
        q = grid(uv[..., :2] - 4, ids == a)
        rows = np.where(~np.isnan(q[..., 0]).all(1))[0]
        cols = np.where(~np.isnan(q[..., 0]).all(0))[0]
        y0, y1, x0, x1 = rows[0], rows[-1] + 1, cols[0], cols[-1] + 1
        q = q[y0:y1, x0:x1]
        i = np.where(np.isnan(q), NONE, np.round(q * SCALE)).astype(np.int32)
        diff = np.diff(i, axis=1, prepend=0)
        parts.append(diff.transpose(2, 0, 1).astype(np.int16).tobytes())   # wraps around on purpose
        areas.append({'x': int(x0), 'y': int(y0), 'w': int(x1 - x0), 'h': int(y1 - y0)})
    raw = b''.join(parts)
    b = np.frombuffer(raw, np.uint8).reshape(-1, 2).T.tobytes()             # low bytes first, then high bytes
    open(f'{d}/print.bin', 'wb').write(zlib.compress(b, 9))
    print(name, areas, {f: os.path.getsize(f'{d}/{f}') // 1024 for f in os.listdir(d)})
    return {'gain': round(gain, 4), 'areas': areas}


if __name__ == '__main__':
    src, dst = sys.argv[1:3]
    names = sys.argv[3:] or sorted(f[:-7] for f in os.listdir(src) if f.endswith('-uv.exr'))
    path = f'{dst}/grids.json'
    info = json.load(open(path)) if os.path.exists(path) else {}
    for n in names:
        info[n] = pack(src, dst, n)
    json.dump(info, open(path, 'w'), indent=1, sort_keys=True)
