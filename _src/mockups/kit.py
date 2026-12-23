"""kit.py: helpers to model and render the mockup scenes of Logo Studio with Blender (pip install bpy).

Every product is rendered in plain white. For each scene four pictures come out of Blender:
  light  the scene with white products
  gloss  the same with black products: only reflections are left
  mask   red = product, green = second product, blue = backdrop
  uv     where on the print area each pixel lies (u, v, area number)
pack.py turns them into the files Logo Studio loads. Units: 1 = 10 cm.
"""
import math
import bpy
import numpy as np
from mathutils import Matrix, Vector

ALBEDO = {'z1': 0.72, 'z2': 0.72, 'bg': 0.5}
MASK = {'z1': (1, 0, 0), 'z2': (0, 1, 0), 'bg': (0, 0, 1)}


def reset(exposure=1.0, world=(1, 1, 1), world_strength=0.35):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.view_settings.view_transform = 'Standard'
    s.view_settings.exposure = 0
    w = bpy.data.worlds.new('w')
    s.world = w
    w.use_nodes = True
    n = w.node_tree.nodes.get('Background') or w.node_tree.nodes.new('ShaderNodeBackground')
    n.inputs[0].default_value = (*world, 1)
    n.inputs[1].default_value = world_strength
    out = w.node_tree.nodes.get('World Output') or w.node_tree.nodes.new('ShaderNodeOutputWorld')
    w.node_tree.links.new(n.outputs[0], out.inputs[0])
    return s


def camera(loc, target, lens=50, shift=(0, 0), up=(0, 0, 1)):
    cam = bpy.data.cameras.new('cam')
    cam.lens = lens
    cam.clip_end = 1000
    cam.shift_x, cam.shift_y = shift
    o = bpy.data.objects.new('cam', cam)
    o.location = loc
    z = (Vector(loc) - Vector(target)).normalized()
    x = Vector(up).cross(z).normalized()
    o.rotation_euler = Matrix((x, z.cross(x), z)).transposed().to_euler()
    bpy.context.collection.objects.link(o)
    bpy.context.scene.camera = o
    return o


def area(loc, target, size, power, color=(1, 1, 1), size_y=None):
    l = bpy.data.lights.new('area', 'AREA')
    l.energy = power
    l.color = color
    l.size = size
    if size_y:
        l.shape = 'RECTANGLE'
        l.size_y = size_y
    o = bpy.data.objects.new('area', l)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.collection.objects.link(o)
    return o


def sun(direction, power, angle=2.0, color=(1, 1, 1)):
    l = bpy.data.lights.new('sun', 'SUN')
    l.energy = power
    l.color = color
    l.angle = math.radians(angle)
    o = bpy.data.objects.new('sun', l)
    o.rotation_euler = Vector(direction).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.collection.objects.link(o)
    return o


def material(role=None, color=(0.5, 0.5, 0.5), rough=0.6, spec=0.3, metal=0.0, coat=0.0, bump=None):
    """role 'z1' | 'z2' | 'bg' makes a white surface that Logo Studio colours later.
    bump: list of (kind, scale, strength, distance), kind 'noise' or an image; image bumps use the UV layer 'rest'."""
    m = bpy.data.materials.new(role or 'fixed')
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes.get('Principled BSDF')
    a = ALBEDO.get(role)
    b.inputs['Base Color'].default_value = (a, a, a, 1) if role else (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Specular IOR Level'].default_value = spec
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = 0.04
    m['role'] = role or ''
    prev = None
    for kind, scale, strength, dist in bump or []:
        bn = nt.nodes.new('ShaderNodeBump')
        bn.inputs['Strength'].default_value = strength
        bn.inputs['Distance'].default_value = dist
        if isinstance(kind, str):
            tc = nt.nodes.new('ShaderNodeTexCoord')
            tx = nt.nodes.new('ShaderNodeTexNoise')
            tx.inputs['Scale'].default_value = scale
            tx.inputs['Detail'].default_value = 5
            nt.links.new(tc.outputs['Object'], tx.inputs['Vector'])
            nt.links.new(tx.outputs[0], bn.inputs['Height'])
        else:
            uv = nt.nodes.new('ShaderNodeUVMap')
            uv.uv_map = 'rest'
            tx = nt.nodes.new('ShaderNodeTexImage')
            tx.image = kind
            nt.links.new(uv.outputs[0], tx.inputs['Vector'])
            nt.links.new(tx.outputs[0], bn.inputs['Height'])
        if prev:
            nt.links.new(prev.outputs[0], bn.inputs['Normal'])
        prev = bn
    if prev:
        nt.links.new(prev.outputs[0], b.inputs['Normal'])
    return m


def image(arr, name='img'):
    """Grey numpy picture (row 0 at the bottom) as a Blender image."""
    h, w = arr.shape[:2]
    img = bpy.data.images.new(name, w, h, float_buffer=True, is_data=True)
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = arr[..., None] if arr.ndim == 2 else arr
    img.pixels.foreach_set(px.ravel())
    img.update()
    img.pack()
    return img


def mesh(name, verts, faces, mat, smooth=False, uv=None, area_id=None, rest=None):
    """uv: per-vertex (u, v) on the print area; area_id: number for all faces, or a list per face."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(map(int, f)) for f in faces])
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    me.materials.append(mat)
    idx = np.zeros(len(me.loops), np.int32)
    me.loops.foreach_get('vertex_index', idx)
    for layer, data in (('print', uv), ('rest', rest)):
        if data is None:
            continue
        l = me.uv_layers.new(name=layer)
        l.data.foreach_set('uv', np.asarray(data, np.float32)[idx].ravel())
    if area_id is not None:
        at = me.attributes.new('area', 'FLOAT', 'FACE')
        ids = np.full(len(me.polygons), area_id, np.float32) if np.isscalar(area_id) else np.asarray(area_id, np.float32)
        at.data.foreach_set('value', ids)
    if smooth:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.update()
    return o


def bevel(o, width, segments=3):
    m = o.modifiers.new('bevel', 'BEVEL')
    m.width = width
    m.segments = segments
    m.limit_method = 'ANGLE'
    return o


def box(name, size, mat, loc=(0, 0, 0), rot=(0, 0, 0), bev=0.0, top=None, front=None):
    """Box with its base centre at loc. top/front: area number printed on that face, with u, v from 0 to 1 across it."""
    x, y, z = size[0] / 2, size[1] / 2, size[2]
    v = [(-x, -y, 0), (x, -y, 0), (x, y, 0), (-x, y, 0), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    f = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    o = mesh(name, v, f, mat, area_id=[0, top or 0, front or 0, 0, 0, 0])
    l = o.data.uv_layers.new(name='print')
    for p in o.data.polygons:
        if p.index in (1, 2):
            for li, uv in zip(p.loop_indices, ((0, 0), (1, 0), (1, 1), (0, 1))):
                l.data[li].uv = uv
    o.location = loc
    o.rotation_euler = rot
    if bev:
        bevel(o, bev)
        o.data.polygons.foreach_set('use_smooth', [True] * 6)
        n = o.modifiers.new('wn', 'WEIGHTED_NORMAL')
        n.keep_sharp = False
    return o


def lathe(name, profile, mat, seg=192, loc=(0, 0, 0), uv=None, area_id=None):
    """Turn a (radius, z) profile around the z axis."""
    n = len(profile)
    v, f = [], []
    for k in range(seg):
        a = 2 * math.pi * k / seg
        v += [(r * math.cos(a), r * math.sin(a), z) for r, z in profile]
    for k in range(seg):
        j = (k + 1) % seg
        for i in range(n - 1):
            f.append((k * n + i, j * n + i, j * n + i + 1, k * n + i + 1))
    o = mesh(name, v, f, mat, smooth=True)
    o.location = loc
    return o


def tube(name, pts, radius, mat, cyclic=False, res=12):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = radius
    cu.bevel_resolution = 6
    cu.resolution_u = res
    sp = cu.splines.new('NURBS')
    sp.points.add(len(pts) - 1)
    for p, q in zip(sp.points, pts):
        p.co = (*q, 1)
    sp.use_endpoint_u = not cyclic
    sp.use_cyclic_u = cyclic
    sp.order_u = 4
    cu.use_fill_caps = True
    o = bpy.data.objects.new(name, cu)
    cu.materials.append(mat)
    bpy.context.collection.objects.link(o)
    return o


def plane(name, size, mat, loc=(0, 0, 0), rot=(0, 0, 0)):
    x, y = size[0] / 2, size[1] / 2
    o = mesh(name, [(-x, -y, 0), (x, -y, 0), (x, y, 0), (-x, y, 0)], [(0, 1, 2, 3)], mat)
    o.location = loc
    o.rotation_euler = rot
    return o


# ─── Rendering ────────────────────────────────────────────────────────────────

def _render(path, w, h, samples, denoise):
    s = bpy.context.scene
    r = s.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = samples > 16
    s.cycles.adaptive_threshold = 0.02
    s.cycles.use_denoising = denoise
    s.cycles.max_bounces = 6
    s.cycles.caustics_reflective = False
    s.cycles.caustics_refractive = False
    r.image_settings.file_format = 'OPEN_EXR'
    r.image_settings.color_depth = '32'
    r.image_settings.color_mode = 'RGB'
    r.filepath = path
    bpy.ops.render.render(write_still=True)


def _emission(nt, value):
    nt.nodes.clear()
    e = nt.nodes.new('ShaderNodeEmission')
    o = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(e.outputs[0], o.inputs[0])
    if value is not None:
        e.inputs[0].default_value = (*value, 1)
    return e


def render_all(out, w=2000, h=1500, samples=160, passes=('light', 'gloss', 'mask', 'uv')):
    s = bpy.context.scene
    mats = [m for m in bpy.data.materials if 'role' in m]
    if 'light' in passes:
        _render(f'{out}-light.exr', w, h, samples, True)
    if 'gloss' in passes:
        for m in mats:
            if m['role']:
                m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0, 0, 0, 1)
        _render(f'{out}-gloss.exr', w // 2, h // 2, max(32, samples // 2), True)
    for l in [o for o in s.objects if o.type == 'LIGHT']:
        bpy.data.objects.remove(l)
    s.world.node_tree.nodes['Background'].inputs[1].default_value = 0
    s.cycles.max_bounces = 0
    if 'mask' in passes:
        for m in mats:
            _emission(m.node_tree, MASK.get(m['role'], (0, 0, 0)))
        _render(f'{out}-mask.exr', w, h, 32, False)
    if 'uv' in passes:
        for m in mats:
            nt = m.node_tree
            e = _emission(nt, None)
            uv = nt.nodes.new('ShaderNodeUVMap')
            uv.uv_map = 'print'
            at = nt.nodes.new('ShaderNodeAttribute')
            at.attribute_name = 'area'
            sep = nt.nodes.new('ShaderNodeSeparateXYZ')
            com = nt.nodes.new('ShaderNodeCombineXYZ')
            # shifted by 4 so that places outside the print area (below 0) survive as light
            add = [nt.nodes.new('ShaderNodeMath') for _ in range(2)]
            nt.links.new(uv.outputs[0], sep.inputs[0])
            for k in range(2):
                add[k].inputs[1].default_value = 4
                nt.links.new(sep.outputs[k], add[k].inputs[0])
                nt.links.new(add[k].outputs[0], com.inputs[k])
            nt.links.new(at.outputs['Fac'], com.inputs[2])
            nt.links.new(com.outputs[0], e.inputs[0])
        s.cycles.pixel_filter_type = 'BOX'
        s.cycles.filter_width = 0.01
        _render(f'{out}-uv.exr', w, h, 1, False)
