"""scenes.py: the mockup scenes. Run: python scenes.py <scene> <out folder> [width] [samples] [passes]"""
import math
import os
import sys

import bpy
import numpy as np

import kit
from kit import area, box, camera, image, lathe, material, mesh, plane, reset, sun, tube

rnd = np.random.default_rng(7)


def cards():
    """Two stacks of business cards, front and back, on a table."""
    reset(world_strength=0.3)
    plane('table', (60, 60), material('bg', rough=0.7, spec=0.2, bump=[('noise', 60, 0.04, 0.01)]))
    paper1 = material('z1', rough=0.55, spec=0.35, bump=[('noise', 180, 0.05, 0.004)])
    paper2 = material('z2', rough=0.5, spec=0.4, bump=[('noise', 180, 0.05, 0.004)])
    W, H, T = 0.85, 0.55, 0.0045

    def stack(n, x, y, rot, mat, area_id, z0=0.0, jitter=0.006):
        for i in range(n):
            last = i == n - 1
            j = 0 if last else jitter
            box('card', (W, H, T * 0.9), mat, (x + rnd.normal(0, j), y + rnd.normal(0, j), z0 + i * T),
                (0, 0, math.radians(rot + (0 if last else rnd.normal(0, 0.5)))), bev=0.0006, top=area_id if last else None)
        return z0 + n * T

    stack(24, -0.33, 0.24, 14, paper2, 2)
    stack(10, 0.36, -0.22, 14, paper1, 1)
    area((-3.0, 2.8, 2.6), (0, 0, 0), 0.9, 105, (1, 0.96, 0.91))
    area((3.5, -1.5, 3), (0, 0, 0), 3, 12, (0.92, 0.96, 1))
    camera((0.25, -2.55, 2.55), (0.02, -0.02, 0.0), 62)


def smooth_noise(h, w, cell, seed=1):
    import cv2
    r = np.random.default_rng(seed).random((max(2, int(h / cell)) + 1, max(2, int(w / cell)) + 1)).astype(np.float32)
    return cv2.resize(r, (w, h), interpolation=cv2.INTER_CUBIC)


# ─── Cloth ────────────────────────────────────────────────────────────────────

def sheet(outline, step):
    """Fill a closed outline with small, even triangles. Returns points, triangles and the number of outline points."""
    from scipy.spatial import Delaunay
    from matplotlib.path import Path
    pts = []
    n = len(outline)
    for i in range(n):
        p, q = np.array(outline[i]), np.array(outline[(i + 1) % n])
        k = max(1, int(round(np.linalg.norm(q - p) / step)))
        pts += [tuple(p + (q - p) * j / k) for j in range(k)]
    edge = np.array(pts)
    path = Path(np.vstack([edge, edge[:1]]))
    lo, hi = edge.min(0), edge.max(0)
    g = []
    y, odd = lo[1], 0
    while y < hi[1]:
        xs = np.arange(lo[0] + (step / 2 if odd else 0), hi[0], step)
        g += [(x, y) for x in xs]
        y += step * 0.866
        odd ^= 1
    g = np.array(g)
    from scipy.spatial import cKDTree
    d, _ = cKDTree(edge).query(g)
    g = g[path.contains_points(g) & (d > step * 0.6)]
    p = np.vstack([edge, g])
    tri = Delaunay(p).simplices
    tri = tri[path.contains_points(p[tri].mean(1))]
    a, b, c = p[tri[:, 0]], p[tri[:, 1]], p[tri[:, 2]]
    cross = (b - a)[:, 0] * (c - a)[:, 1] - (b - a)[:, 1] * (c - a)[:, 0]
    tri = tri[np.abs(cross) > 1e-9]
    cross = cross[np.abs(cross) > 1e-9]
    tri[cross < 0] = tri[cross < 0][:, ::-1]
    return p, tri, len(edge)


def simulate(verts, faces, frames, pin=None, gravity=(0, 0, -9.81), pressure=0.0, grow=0.0, floor=None, stiff=15, bend=0.5, key='cloth'):
    """Let the cloth settle. Real metres. The result is kept in /tmp, so a scene can be lit again without a new run."""
    cache = f'/tmp/mockup-{key}.npy'
    if os.path.exists(cache):
        r = np.load(cache)
        if len(r) == len(verts):
            return r
    s = bpy.context.scene
    old = tuple(s.gravity)
    s.gravity = gravity
    o = mesh('sim', verts, faces, material(None))
    if pin is not None:
        vg = o.vertex_groups.new(name='pin')
        for i in pin:
            vg.add([int(i)], 1.0, 'REPLACE')
    m = o.modifiers.new('cloth', 'CLOTH')
    c = m.settings
    c.quality = 8
    c.mass = 0.18
    c.tension_stiffness = c.compression_stiffness = stiff
    c.shear_stiffness = stiff / 3
    c.bending_stiffness = bend
    c.air_damping = 2
    c.shrink_min = -grow
    if pressure:
        c.use_pressure = True
        c.uniform_pressure_force = pressure
    if pin is not None:
        c.vertex_group_mass = 'pin'
    k = m.collision_settings
    k.distance_min = 0.002
    k.use_self_collision = True
    k.self_distance_min = 0.002
    k.collision_quality = 3
    col = None
    if floor:
        col = plane('floor', (3, 3), material(None), floor[0], floor[1])
        col.modifiers.new('c', 'COLLISION')
        col.collision.thickness_outer = 0.002
        col.collision.cloth_friction = 12
    m.point_cache.frame_start, m.point_cache.frame_end = 1, frames
    s.frame_start, s.frame_end = 1, frames
    for f in range(1, frames + 1):
        s.frame_set(f)
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    r = np.zeros(len(verts) * 3, np.float32)
    ev.vertices.foreach_get('co', r)
    r = r.reshape(-1, 3)
    np.save(cache, r)
    for x in (o, col):
        if x:
            bpy.data.objects.remove(x)
    s.gravity = old
    return r


def sharp(outline, index):
    """Points where the outline turns a corner."""
    a = outline - np.roll(outline, 1, 0)
    b = np.roll(outline, -1, 0) - outline
    c = (a * b).sum(1) / (np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1))
    return set(int(i) for i in np.asarray(index)[c < 0.8])


def relax(v, faces, times, rims=(), corners=()):
    """Average every point with its neighbours to take out small ripples. rims: closed rows of
    points along seams and hems, which are smoothed along the row only so the outline stays clean."""
    for _ in range(160):
        acc, cnt = np.zeros((len(v), 3)), np.zeros(len(v))
        for q in rims:
            q = np.asarray(q)
            a, b, c = v[np.roll(q, 1)], v[q], v[np.roll(q, -1)]
            np.add.at(acc, q, (a + c) / 2)
            np.add.at(cnt, q, 1)
        hit = cnt > 0
        hit[list(corners)] = False
        v = v.copy()
        v[hit] = 0.5 * v[hit] + 0.5 * acc[hit] / cnt[hit][:, None]
    e = np.unique(np.sort(np.vstack([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]]), 1), axis=0)
    e_n = np.unique(np.vstack([e, e[:, ::-1]]), axis=0)
    inner = np.ones(len(v), bool)
    for q in rims:
        inner[np.asarray(q)] = False
    # points next to a seam get more rounds, so the edge does not look beaded
    from scipy.spatial import cKDTree
    close = cKDTree(np.vstack([v[np.asarray(q)] for q in rims])).query(v)[0] < 0.022
    for k in range(times + 25):
        acc = np.zeros((len(v), 3))
        cnt = np.zeros(len(v))
        np.add.at(acc, e_n[:, 0], v[e_n[:, 1]])
        np.add.at(cnt, e_n[:, 0], 1)
        move = inner & (close | (k < times))
        v = np.where(move[:, None], 0.5 * v + 0.5 * acc / np.maximum(cnt, 1)[:, None], v)
    return v


def curve(p0, p1, p2, n):
    t = np.linspace(0, 1, n + 1)[:, None]
    p0, p1, p2 = map(np.array, (p0, p1, p2))
    return [tuple(q) for q in (1 - t) ** 2 * p0 + 2 * t * (1 - t) * p1 + t ** 2 * p2]


def shirt():
    """T-shirt laid flat, seen from above."""
    reset(world_strength=0.28)
    plane('floor', (80, 80), material('bg', rough=0.75, spec=0.15, bump=[('noise', 9, 0.05, 0.02)]))
    half = lambda neck: neck + [(0.236, 0.655)] + curve((0.236, 0.655), (0.30, 0.62), (0.405, 0.488), 5)[1:] + \
        [(0.318, 0.418)] + curve((0.318, 0.418), (0.262, 0.462), (0.252, 0.448), 4)[1:] + curve((0.252, 0.448), (0.243, 0.25), (0.256, 0.0), 6)[1:]
    neck_f = curve((0.0, 0.592), (0.083, 0.594), (0.094, 0.69), 10)
    neck_b = curve((0.0, 0.668), (0.075, 0.668), (0.094, 0.69), 10)

    def closed(neck):
        h = half(neck)
        return h + [(-x, y) for x, y in reversed(h) if x > 1e-9]

    step = 0.0085
    pf, tf, ef = sheet(closed(neck_f), step)
    pb, tb, eb = sheet(closed(neck_b), step)
    # sew front and back along the sides, sleeves and shoulders, but not at neck, cuffs and hem
    def sewn(p):
        x, y = abs(p[0]), p[1]
        cuff = 0.318 < x and abs((y - 0.418) - (x - 0.318) * (0.07 / 0.087)) < 1e-3
        return y > 0.001 and not cuff and x > 0.0935
    from scipy.spatial import cKDTree
    d, near = cKDTree(pf[:ef]).query(pb[:eb])
    remap = np.arange(len(pb)) + len(pf)
    for i in range(eb):
        if d[i] < 1e-6 and sewn(pb[i]):
            remap[i] = near[i]
    rng = np.random.default_rng(3)
    # a few long folds to start from, running from the armpits and across the waist
    def fold(p, a, b, w, hgt):
        a, b = np.array(a), np.array(b)
        d = b - a
        t = np.clip(((p - a) @ d) / (d @ d), 0, 1)
        dd = np.linalg.norm(p - a - t[:, None] * d, axis=1)
        return hgt * np.exp(-(dd / w) ** 2) * np.sin(np.pi * np.clip(t * 0.9 + 0.05, 0, 1))
    folds = [((-0.25, 0.45), (-0.07, 0.27), .013, .017), ((0.25, 0.46), (0.10, 0.31), .012, .015), ((0.25, 0.40), (0.14, 0.16), .014, .016),
             ((-0.25, 0.30), (-0.10, 0.10), .014, .017), ((0.24, 0.20), (0.02, 0.09), .013, .016), ((-0.22, 0.10), (0.02, 0.05), .012, .014),
             ((-0.33, 0.58), (-0.25, 0.47), .011, .014), ((0.33, 0.58), (0.26, 0.48), .011, .013), ((0.16, 0.62), (0.21, 0.50), .012, .010), ((-0.16, 0.62), (-0.20, 0.52), .012, .010)]
    bumpy = lambda p: sum(fold(p, *q) for q in folds) + 0.002 * np.sin(p[:, 0] * 14 + p[:, 1] * 8) + rng.normal(0, 0.0001, len(p))
    v = np.vstack([np.c_[pf, 0.022 + bumpy(pf)], np.c_[pb, 0.010 + bumpy(pb) * 0.4]])
    v[:ef, 2] = 0.016
    v[len(pf):len(pf) + eb, 2] = 0.012
    faces = np.vstack([tf, remap[tb][:, ::-1]])
    used = np.unique(faces)
    lut = np.full(len(v), -1)
    lut[used] = np.arange(len(used))
    faces, v = lut[faces], v[used]
    rest = np.vstack([pf, pb])[used]
    r = simulate(v, faces, 36, pressure=0.5, grow=0.006, floor=((0, 0, 0), (0, 0, 0)), stiff=25, bend=3, key='shirt')
    rim_f = lut[np.arange(ef)]
    rim_b = lut[remap[np.arange(eb)]]
    r = relax(r, faces, 4, (rim_f, rim_b), sharp(pf[:ef], rim_f) | sharp(pb[:eb], rim_b))

    # Fine details as a height picture: fabric grain, seams, hems and the ribbed collar
    N = 3072
    span = 0.86
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / N * span
    xx -= span / 2
    yy -= 0.08
    h = 0.5 + 0.10 * (smooth_noise(N, N, 2.2, 2) - 0.5) + 0.05 * np.sin(xx * 2 * np.pi / 0.0013)
    from scipy.spatial import cKDTree as KD
    grid = np.c_[xx[::4, ::4].ravel(), yy[::4, ::4].ravel()]
    import cv2
    up = lambda a: cv2.resize(a.reshape(N // 4, N // 4).astype(np.float32), (N, N), interpolation=cv2.INTER_LINEAR)

    def dist(line):
        dense = np.vstack([np.linspace(a, b, 24, endpoint=False) for a, b in zip(line[:-1], line[1:])])
        return up(KD(dense).query(grid)[0])
    mirror = lambda c: [(-x, y) for x, y in reversed(c)][:-1] + c
    groove = lambda dd, at, w: np.exp(-((dd - at) / w) ** 2)

    def details(neck):
        out = h.copy()
        dn = dist(mirror(neck))
        rib = np.arctan2(yy - 0.66, xx)
        out += np.where(dn < 0.019, 0.55 + 0.12 * np.sin(rib * 260), 0)
        out -= 0.55 * groove(dn, 0.0195, 0.0009)
        out -= 0.35 * groove(dn, 0.0225, 0.0006)
        for at in (0.021, 0.0245):
            out -= 0.5 * groove(yy, at, 0.0007) * (0.65 + 0.35 * np.sin(xx * 2 * np.pi / 0.004))
        for sx in (1, -1):
            nx, ny = 0.627 * sx, -0.779   # across the cuff
            dc = np.abs((xx - 0.318 * sx) * nx + (yy - 0.418) * ny)
            for at in (0.020, 0.0235):
                out -= 0.5 * groove(dc, at, 0.0007) * (np.abs(xx) > 0.27)
            sl = dist([(0.236 * sx, 0.655), (0.226 * sx, 0.60), (0.228 * sx, 0.53), (0.252 * sx, 0.448)])
            out -= 0.8 * groove(sl, 0, 0.0011)
        return out

    S = 10
    off = np.array([0, -0.345, 0])
    front_n = int(np.searchsorted(used, len(pf)))
    is_front = (faces < front_n).sum(1) >= 2
    uvr = np.c_[(rest[:, 0] + span / 2) / span, (rest[:, 1] + 0.08) / span]
    uvp = np.c_[(rest[:, 0] + 0.155) / 0.31, (rest[:, 1] - 0.205) / 0.355]
    fab = dict(rough=0.92, spec=0.12)
    for name, sel, neck, aid in (('front', is_front, neck_f, 1), ('back', ~is_front, neck_b, 0)):
        mat = material('z1', **fab, bump=[(image(details(neck), name), 0, 0.55, 0.012)])
        o = mesh(name, (r + off) * S, faces[sel], mat, smooth=True, uv=uvp, rest=uvr, area_id=aid)
        w = o.modifiers.new('w', 'WELD')
        o.modifiers.remove(w)
        m = o.modifiers.new('sub', 'SUBSURF')
        m.levels = m.render_levels = 2
        m.subdivision_type = 'CATMULL_CLARK'
    area((-15, 12.5, 11.5), (0, 0, 0), 5, 4200, (1, 0.97, 0.93))
    area((7, -4, 8), (0, 0, 0), 6, 120, (0.93, 0.96, 1))
    camera((0, -0.4, 17.5), (0, 0.02, 0), 58, up=(0, 1, 0))


def tote():
    """Cotton tote bag hanging from a wall hook."""
    reset(world_strength=0.3)
    plane('wall', (80, 80), material('bg', rough=0.8, spec=0.15, bump=[('noise', 5, 0.10, 0.03), ('noise', 40, 0.08, 0.01)]))
    # x across, y up, z away from the wall; metres
    W, H = 0.19, 0.40
    step = 0.009
    out = [(-W, 0), (W, 0), (W * 0.985, H), (-W * 0.985, H)]
    p, tri, e = sheet(out, step)
    n = len(p)
    on_edge = lambda q: q[1] < 1e-6 or abs(abs(q[0]) - (W - 0.015 * W * q[1] / H)) < 1e-6
    remap = np.arange(n) + n
    for i in range(e):
        if on_edge(p[i]) and p[i][1] < H - 1e-6:
            remap[i] = i
    wob = 0.004 * np.sin(p[:, 0] * 33 + 1) * np.clip(p[:, 1] / H + 0.3, 0, 1)
    belly = 0.012 * np.cos(p[:, 0] / W * np.pi / 2) * np.sin(np.clip(p[:, 1] / H, 0, 1) * np.pi * 0.8 + 0.3)
    v = [np.c_[p, 0.030 + belly + wob], np.c_[p, 0.022 - belly * 0.4 + wob * 0.6]]
    f = [tri, remap[tri][:, ::-1]]
    rest = [p, p]
    pins = []
    base = 2 * n
    # handles: strips along an arch, sewn to the top edge
    for side, z in ((0, 0.031), (1, 0.021)):
        k = 64
        t = np.linspace(0, 1, k + 1)
        ax = 0.078
        top = 0.70
        cx = -ax * np.cos(np.pi * t) * np.where(np.abs(t - .5) < .5, 1, 1)
        cx = np.sign(cx) * np.minimum(np.abs(cx) * 1.25, ax) * np.clip((1 - np.abs(2 * np.abs(t - 0.5) - 0) * 0) , 0, 1)
        cy = H - 0.035 + (top - H + 0.035) * np.sin(np.pi * t) ** 0.62
        c = np.c_[cx, cy]
        d = np.gradient(c, axis=0)
        d /= np.linalg.norm(d, axis=1)[:, None]
        nn = np.c_[-d[:, 1], d[:, 0]]
        hw = 0.0125
        rows = [c + nn * o for o in (-hw, 0, hw)]
        pts = np.stack(rows, 1).reshape(-1, 2)
        v.append(np.c_[pts, np.full(len(pts), z + (0.0035 if side == 0 else -0.003)) + 0.012 * 0 * pts[:, 0]])
        ff = []
        for i in range(k):
            for j in range(2):
                a = base + i * 3 + j
                ff.append((a, a + 1, a + 4)); ff.append((a, a + 4, a + 3))
        f.append(np.array(ff)[:, ::-1])
        rest.append(pts)
        pins += [base + i * 3 + j for i in range(k + 1) for j in range(3) if abs(t[i] - 0.5) < 0.03 or t[i] < 0.045 or t[i] > 0.955]
        base += len(pts)
    v = np.vstack(v)
    rest = np.vstack(rest)
    faces = np.vstack(f)
    # the top edge near the handles carries the bag
    for off_ in (0, n):
        q = p
        pins += [off_ + i for i in np.where((np.abs(np.abs(q[:, 0]) - 0.078) < 0.0135) & (q[:, 1] > H - 0.037))[0]]
    used = np.unique(faces)
    lut = np.full(len(v), -1)
    lut[used] = np.arange(len(used))
    faces, v, rest = lut[faces], v[used], rest[used]
    pins = [lut[i] for i in pins if lut[i] >= 0]
    r = simulate(v, faces, 40, pin=pins, gravity=(0, -9.81, 0), pressure=1.2, grow=0.012, stiff=30, bend=0.6, floor=((0, 0, 0), (0, 0, 0)), key='tote')
    rim_f, rim_b = lut[np.arange(e)], lut[remap[np.arange(e)]]
    r = relax(r, faces, 2, (rim_f, rim_b), sharp(p[:e], rim_f) | sharp(p[:e], rim_b))
    N = 2048
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / N * 0.8
    xx -= 0.4
    weave = np.sin(xx * 2 * np.pi / 0.0016) * np.sin(yy * 2 * np.pi / 0.0016)
    h = 0.5 + 0.16 * weave + 0.25 * (smooth_noise(N, N, 3, 5) - 0.5)
    for at in (H - 0.030, H - 0.0325):
        h -= 0.45 * np.exp(-((yy - at) / 0.0008) ** 2)
    hm = image(h, 'canvas')
    uvr = np.c_[(rest[:, 0] + 0.4) / 0.8, rest[:, 1] / 0.8]
    uvp = np.c_[(rest[:, 0] + 0.145) / 0.29, (rest[:, 1] - 0.035) / 0.29]
    front = lut[np.arange(n)]
    is_front = np.isin(faces, front[front >= 0]).sum(1) >= 2
    mat = material('z1', rough=0.95, spec=0.1, bump=[(hm, 0, 0.6, 0.012)])
    S = 10
    o = mesh('bag', (r + np.array([0, -0.33, 0])) * S, faces, mat, smooth=True, uv=uvp, rest=uvr, area_id=is_front.astype(float))
    m = o.modifiers.new('sub', 'SUBSURF')
    m.levels = m.render_levels = 2
    m = o.modifiers.new('sol', 'SOLIDIFY')
    m.thickness = 0.018
    metal = material(None, (0.03, 0.03, 0.03), rough=0.35, spec=0.5)
    top = (0.70 - 0.33) * S - 0.16
    tube('peg', [(0, top - 0.02, -0.1), (0, top - 0.02, 0.3), (0, top - 0.02, 0.62)], 0.055, metal)
    knob = lathe('knob', [(0, 0.10), (0.06, 0.10), (0.10, 0.07), (0.11, 0.03), (0.10, 0), (0, 0)], metal, loc=(0, top - 0.02, 0.6))
    lathe('plate', [(0, 0.05), (0.15, 0.05), (0.17, 0.03), (0.17, 0), (0, 0)], metal, loc=(0, top - 0.02, 0))
    area((-12, 12, 12), (0, 0, 0), 3.4, 2500, (1, 0.96, 0.91))
    area((6, -2, 8), (0, 0, 0), 5, 110, (0.93, 0.96, 1))
    camera((1.6, -0.6, 15), (0, 0.17, 0), 52, up=(0, 1, 0))


# ─── Hard objects ─────────────────────────────────────────────────────────────

def mug():
    """Glossy ceramic mug on a table."""
    reset(world_strength=0.35)
    # curved backdrop without a visible corner
    n = 40
    prof = [(-30, 0)] + [(6 + 3 * math.sin(a), 3 - 3 * math.cos(a)) for a in np.linspace(0, math.pi / 2, n)] + [(9, 30)]
    v = [(x, y, z) for y, z in prof for x in (-40, 40)]
    f = [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(prof) - 1)]
    mesh('sweep', v, f, material('bg', rough=0.45, spec=0.3), smooth=True)
    glaze = material('z1', rough=0.16, spec=0.5, coat=0.6)
    R, Z = 0.41, 0.95
    prof = [(0, 0.03), (0.30, 0.03), (0.32, 0.0), (0.345, 0.0), (0.37, 0.012), (0.395, 0.035), (R, 0.075)]
    prof += [(R, z) for z in np.linspace(0.09, Z - 0.03, 24)]
    prof += [(R - 0.003, Z - 0.012), (R - 0.012, Z), (R - 0.026, Z), (R - 0.036, Z - 0.012), (R - 0.040, Z - 0.03)]
    prof += [(R - 0.042, z) for z in np.linspace(Z - 0.05, 0.12, 10)] + [(R - 0.06, 0.08), (R - 0.12, 0.06), (0, 0.055)]
    seg = 240
    o = lathe('mug', prof, glaze, seg)
    me = o.data
    P = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get('co', P)
    P = P.reshape(-1, 3)
    ang = np.arctan2(P[:, 1], P[:, 0]) + math.pi / 2       # 0 = towards -y
    ang = (ang + math.pi) % (2 * math.pi) - math.pi
    half = math.radians(62)
    uv = np.c_[ang / (2 * half) + 0.5, (P[:, 2] - 0.12) / (Z - 0.21)]
    idx = np.zeros(len(me.loops), int)
    me.loops.foreach_get('vertex_index', idx)
    me.uv_layers.new(name='print').data.foreach_set('uv', uv[idx].astype(np.float32).ravel())
    npf = len(prof) - 1
    ids = []
    for p in me.polygons:
        i = p.index % npf
        a = ang[list(p.vertices)]
        ids.append(1.0 if 6 <= i <= 29 and abs(a).max() < 1.75 else 0.0)
    me.attributes.new('area', 'FLOAT', 'FACE').data.foreach_set('value', ids)
    pts = [(R - 0.02, 0, 0.76), (R + 0.09, 0, 0.785), (R + 0.24, 0, 0.75), (R + 0.30, 0, 0.56), (R + 0.27, 0, 0.36), (R + 0.13, 0, 0.215), (R - 0.02, 0, 0.20)]
    hnd = tube('handle', pts, 0.052, glaze)
    hnd.scale = (1, 1.35, 1)
    tilt = math.radians(-22)
    hnd.rotation_euler = (0, 0, tilt)
    lathe('coffee', [(0, 0.78), (R - 0.05, 0.78), (R - 0.043, 0.785)], material(None, (0.022, 0.009, 0.004), rough=0.08, spec=0.5))
    area((-3.2, -0.6, 2.8), (0, 0, 0.45), 1.3, 85, (1, 0.97, 0.93), size_y=2.2)
    area((3.4, -2.2, 2.2), (0, 0, 0.45), 1.6, 22, (0.93, 0.96, 1))
    camera((0.18, -4.6, 1.75), (0.10, 0, 0.46), 80)


def sign():
    """Round shop sign on a bracket, sticking out from a brick wall."""
    reset(world=(0.93, 0.96, 1), world_strength=0.75)
    mortar = material('bg', rough=0.95, spec=0.1, bump=[('noise', 30, 0.3, 0.02)])
    plane('mortar', (80, 80), mortar, (0, 0, 0), (math.radians(90), 0, 0))
    brick = material('bg', rough=0.85, spec=0.15, bump=[('noise', 7, 0.35, 0.03), ('noise', 45, 0.35, 0.012)])
    L, Hh, g = 2.1, 0.62, 0.10
    v, f = [], []
    r = np.random.default_rng(5)
    for row in range(-14, 15):
        for c in range(-12, 13):
            cx = c * (L + g) + (row % 2) * (L + g) / 2
            cz = row * (Hh + g)
            d = 0.07 + r.normal(0, 0.012)
            a, b = L / 2 + r.normal(0, 0.015), Hh / 2 + r.normal(0, 0.01)
            tilt = r.normal(0, 0.008, 2)
            base = len(v)
            for y, k in ((0.02, 0.0), (-d + 0.025, 0.0), (-d, 0.03)):
                for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    v.append((cx + sx * (a - k), y + (sx * tilt[0] + sz * tilt[1] if y < 0 else 0), cz + sz * (b - k)))
            for q in range(2):
                for e in range(4):
                    m = (e + 1) % 4
                    f.append((base + q * 4 + e, base + q * 4 + m, base + q * 4 + 4 + m, base + q * 4 + 4 + e))
            f.append((base + 8, base + 9, base + 10, base + 11))
    o = mesh('bricks', v, f, brick)
    metal = material(None, (0.018, 0.018, 0.02), rough=0.42, spec=0.5, bump=[('noise', 60, 0.05, 0.004)])
    R, T = 2.35, 0.17
    cy, cz = -3.15, -0.35
    face = material('z1', rough=0.32, spec=0.45, coat=0.15)
    # disc: axis along x, facing the camera side (+x)
    seg = 256
    ring = [(R - 0.10, T / 2), (0, T / 2)]
    v = [(T / 2, 0, 0)] + [(T / 2, (R - 0.11) * math.cos(2 * math.pi * k / seg), (R - 0.11) * math.sin(2 * math.pi * k / seg)) for k in range(seg)]
    f = [(0, 1 + k, 1 + (k + 1) % seg) for k in range(seg)]
    # seen from +x the wall (+y) is on the right
    uv = [(y / (2 * R) + 0.5, z / (2 * R) + 0.5) for _, y, z in v]
    d = mesh('disc', v, f, face, uv=uv, area_id=1)
    d.location = (0, cy, cz)
    rim = lathe('rim', [(R - 0.115, T / 2 - 0.02), (R - 0.115, T / 2 + 0.05), (R - 0.10, T / 2 + 0.065), (R - 0.015, T / 2 + 0.065), (R, T / 2 + 0.05), (R, -T / 2 - 0.05), (R - 0.02, -T / 2 - 0.06), (R - 0.10, -T / 2 - 0.06), (R - 0.11, -T / 2), (0, -T / 2)], metal, 256, loc=(0, cy, cz))
    rim.rotation_euler = (0, math.radians(90), 0)
    zt = cz + R + 0.62
    tube('bar', [(0, 0.05, zt), (0, cy - 1.7, zt), (0, cy - 2.0, zt)], 0.075, metal)
    lathe('ball', [(0, 0.13), (0.07, 0.11), (0.12, 0.05), (0.13, 0), (0.12, -0.05), (0.07, -0.11), (0, -0.13)], metal, loc=(0, cy - 2.05, zt))
    tube('brace', [(0, -0.05, zt - 1.55), (0, -0.55, zt - 1.45), (0, -1.15, zt - 0.8), (0, -1.45, zt - 0.03)], 0.05, metal)
    box('plate', (0.36, 0.08, 2.3), metal, (0, -0.10, zt - 1.85), bev=0.03)
    for y in (cy - 1.05, cy + 1.05):
        zz = cz + math.sqrt(R * R - 1.05 ** 2)
        tube('hang', [(0, y, zt), (0, y, (zt + zz) / 2), (0, y, zz - 0.02)], 0.035, metal)
        lathe('ring', [(0.075, -0.07), (0.12, -0.07), (0.12, 0.07), (0.075, 0.07), (0.075, -0.07)], metal, 48, loc=(0, y, zt)).rotation_euler = (math.radians(90), 0, 0)
    sun((-0.75, 0.62, -0.75), 3.1, 1.2, (1, 0.94, 0.86))
    camera((16.5, -11.5, -1.6), (0, -2.35, 0.42), 74)


def wall():
    """Raised lettering on the wall of a sunlit office, above a reception desk."""
    reset(world=(0.95, 0.97, 1), world_strength=0.55)
    o = plane('wall', (60, 40), material('bg', rough=0.85, spec=0.15, bump=[('noise', 2.2, 0.08, 0.05), ('noise', 30, 0.10, 0.01)]), (0, 0, 20), (math.radians(90), 0, 0))
    w, h, cz = 26.0, 11.0, 21.0
    uv = [((x) / w + 0.5, (y + 20 - cz + h / 2) / h) for x, y in ((-30, -20), (30, -20), (30, 20), (-30, 20))]
    l = o.data.uv_layers.new(name='print')
    for k, c in enumerate(uv):
        l.data[k].uv = c
    o.data.attributes.new('area', 'FLOAT', 'FACE').data.foreach_set('value', [1.0])
    plane('floor', (90, 60), material(None, (0.30, 0.27, 0.24), rough=0.35, spec=0.4), (0, -20, 0))
    # desk: counter top, body with wooden slats
    wood = material(None, (0.36, 0.20, 0.10), rough=0.5, spec=0.3, bump=[('noise', 3, 0.1, 0.02)])
    top = material(None, (0.72, 0.71, 0.69), rough=0.35, spec=0.4)
    x0, x1, yd, ht = -11.5, 11.5, -9.0, 10.6
    box('body', (x1 - x0, 5.5, ht - 0.6), material(None, (0.10, 0.055, 0.03), rough=0.6), (0, yd, 0))
    for i in range(int((x1 - x0) / 0.62)):
        box('slat', (0.40, 0.30, ht - 0.6), wood, (x0 + 0.31 + i * 0.62, yd - 2.85, 0), bev=0.03)
    box('top', (x1 - x0 + 0.8, 6.6, 0.6), top, (0, yd, ht - 0.6), bev=0.05)
    # vase with a few twigs
    clay = material(None, (0.62, 0.55, 0.47), rough=0.7, spec=0.2)
    lathe('vase', [(0, 0), (0.55, 0), (0.95, 0.5), (1.05, 1.1), (0.85, 1.8), (0.42, 2.3), (0.38, 2.6), (0.48, 2.75), (0.40, 2.75), (0.30, 2.6), (0.33, 2.2), (0, 2.0)], clay, 96, loc=(8.9, yd + 0.2, ht))
    leaf = material(None, (0.10, 0.17, 0.07), rough=0.6, spec=0.3)
    r = np.random.default_rng(11)
    for k in range(9):
        a = r.uniform(0, 2 * math.pi)
        lean, ln = r.uniform(0.7, 2.1), r.uniform(3.2, 5.6)
        P = [np.array([8.9 + math.cos(a) * lean * t ** 1.6, yd + 0.2 + math.sin(a) * lean * t ** 1.6, ht + 2.2 + ln * t]) for t in np.linspace(0, 1, 9)]
        tube('twig', P, 0.035, leaf)
        for q in range(2, 9):
            for side in (-1, 1):
                b = r.uniform(0, 2 * math.pi)
                u = np.array([math.cos(b) * 0.8, math.sin(b) * 0.8, r.uniform(0.2, 0.9)])
                u /= np.linalg.norm(u)
                n_ = np.cross(u, [0.3, 0.4, 1]); n_ /= np.linalg.norm(n_)
                s_ = r.uniform(0.55, 0.95)
                c = P[q]
                nrm = np.cross(u, n_) * 0.06
                mesh('leaf', [c, c + u * s_ * 0.35 + n_ * s_ * 0.22 + nrm, c + u * s_ * 0.8 + n_ * s_ * 0.16, c + u * s_, c + u * s_ * 0.8 - n_ * s_ * 0.16, c + u * s_ * 0.35 - n_ * s_ * 0.22 + nrm, c + u * s_ * 0.5 - nrm * 0.6],
                     [(0, 1, 6), (1, 2, 6), (2, 3, 6), (3, 4, 6), (4, 5, 6), (5, 0, 6)], leaf, smooth=True)
    # window that throws panes of light on the wall
    fr = material(None, (0.02, 0.02, 0.02))
    dirn = np.array([0.72, 0.60, -0.36])
    at = lambda x, z: tuple(np.array([x, 0, z]) - dirn * 110)
    def shade(xa, xb, za, zb):
        mesh('shade', [at(xa, za), at(xb, za), at(xb, zb), at(xa, zb)], [(0, 1, 2, 3)], fr)
    X0, X1, Z0, Z1 = -10, 13, 9, 29
    shade(-200, X0, -200, 200); shade(X1, 200, -200, 200); shade(X0, X1, Z1, 200); shade(X0, X1, -200, Z0)
    for x in (-2.6, 5.2):
        shade(x - 0.35, x + 0.35, Z0, Z1)
    shade(X0, X1, 21.8, 22.4)
    sun(dirn, 2.6, 0.3, (1, 0.90, 0.78))
    area((-22, -26, 24), (0, 0, 16), 14, 9000, (0.95, 0.97, 1))
    camera((-5.5, -44, 16.5), (0.2, 0, 18.4), 52)


def carton():
    """Cardboard mailing box."""
    reset(world_strength=0.35)
    plane('table', (80, 80), material('bg', rough=0.65, spec=0.2))
    card = material('z1', rough=0.88, spec=0.12, bump=[('noise', 26, 0.10, 0.01)])
    W, D, H = 3.1, 2.3, 0.95
    rot = math.radians(24)
    t = 0.028
    # body and lid with a visible gap, the lid's front flap tucked in between the side walls
    parts = [
        box('body', (W, D, H - t), card, (0, 0, 0), (0, 0, rot), bev=0.012),
        box('lid', (W, D, t), card, (0, 0, H - t + 0.006), (0, 0, rot), bev=0.010, top=1),
        box('front', (W - 0.10, t, H - 0.05), card, (math.sin(rot) * (D / 2 + 0.008), -math.cos(rot) * (D / 2 + 0.008), 0.025), (0, 0, rot), bev=0.010, front=2),
    ]
    for sx in (-1, 1):
        # dust-flap slots on the lid's front edge
        lx, ly = sx * (W / 2 - 0.42), -D / 2 + 0.012
        box('slot', (0.26, 0.012, 0.012), material(None, (0.05, 0.04, 0.03)), (lx * math.cos(rot) - ly * math.sin(rot), lx * math.sin(rot) + ly * math.cos(rot), H + 0.0005), (0, 0, rot))
    area((-5, 4, 5), (0, 0, 0.4), 1.5, 330, (1, 0.96, 0.91))
    area((4.5, -5, 3.2), (0, 0, 0.4), 3.5, 95, (0.93, 0.96, 1))
    camera((0.3, -7.6, 5.6), (0.0, 0.02, 0.36), 60)


def notebook():
    """Hardcover notebook with an elastic band, and a pencil."""
    reset(world_strength=0.32)
    plane('desk', (80, 80), material('bg', rough=0.6, spec=0.2, bump=[('noise', 14, 0.05, 0.01)]))
    cover = material('z1', rough=0.62, spec=0.3, bump=[('noise', 95, 0.16, 0.006)])
    paper = material(None, (0.80, 0.77, 0.70), rough=0.9, spec=0.1)
    W, H, T = 1.45, 2.1, 0.165
    rot = math.radians(-16)
    R = lambda x, y: (x * math.cos(rot) - y * math.sin(rot) - 0.25, x * math.sin(rot) + y * math.cos(rot))
    box('back', (W, H, 0.022), cover, (*R(0, 0), 0), (0, 0, rot), bev=0.009)
    box('pages', (W - 0.05, H - 0.06, T - 0.04), paper, (*R(0.0, 0), 0.021), (0, 0, rot), bev=0.004)
    box('front', (W, H, 0.022), cover, (*R(0, 0), T - 0.022), (0, 0, rot), bev=0.009, top=1)
    box('spine', (0.03, H, T), cover, (*R(-W / 2 + 0.004, 0), 0), (0, 0, rot), bev=0.012)
    band = material('z2', rough=0.7, spec=0.2)
    box('band', (0.045, H + 0.012, 0.006), band, (*R(W / 2 - 0.17, 0), T - 0.001), (0, 0, rot), bev=0.002)
    for s in (-1, 1):
        box('bandside', (0.045, 0.006, T + 0.004), band, (*R(W / 2 - 0.17, s * (H / 2 + 0.003)), 0.001), (0, 0, rot), bev=0.002)
    # pencil: hexagonal body in the second colour, sharpened end
    pr = math.radians(-16 + 5)
    px, py, L, r = 1.02, -0.28, 1.72, 0.037
    def hexa(name, x0, x1, r0, r1, mat, seg=6):
        v = [(x, rr * math.cos(math.pi * 2 * k / seg + math.pi / seg), rr * math.sin(math.pi * 2 * k / seg + math.pi / seg)) for x, rr in ((x0, r0), (x1, r1)) for k in range(seg)]
        f = [(k, (k + 1) % seg, seg + (k + 1) % seg, seg + k) for k in range(seg)] + [tuple(range(seg))[::-1], tuple(range(seg, 2 * seg))]
        o = mesh(name, v, f, mat)
        o.location = (px, py, r * math.cos(math.pi / 6))
        o.rotation_euler = (0, 0, pr + math.radians(90))
        return o
    bevel = kit.bevel(hexa('pencil', -L / 2, L / 2, r, r, band), 0.004)
    hexa('wood', L / 2, L / 2 + 0.14, r * 0.97, 0.010, material(None, (0.62, 0.42, 0.25), rough=0.8), 24)
    hexa('lead', L / 2 + 0.14, L / 2 + 0.175, 0.010, 0.002, material(None, (0.03, 0.03, 0.035), rough=0.4), 24)
    area((-4.5, 3.6, 3.6), (0, 0, 0), 1.1, 230, (1, 0.96, 0.91))
    area((4, -3, 4), (0, 0, 0), 3.5, 28, (0.93, 0.96, 1))
    camera((0.35, -3.7, 5.4), (0.12, -0.03, 0.0), 68)


SCENES = {f.__name__: f for f in (cards, shirt, sign, wall, mug, tote, carton, notebook)}

if __name__ == '__main__':
    name, out = sys.argv[1], sys.argv[2]
    w = int(sys.argv[3]) if len(sys.argv) > 3 else 2000
    samples = int(sys.argv[4]) if len(sys.argv) > 4 else 160
    passes = sys.argv[5].split(',') if len(sys.argv) > 5 else ('light', 'gloss', 'mask', 'uv')
    os.makedirs(out, exist_ok=True)
    SCENES[name]()
    kit.render_all(f'{out}/{name}', w, w * 3 // 4, samples, passes)
