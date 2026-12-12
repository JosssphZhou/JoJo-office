"""The wardrobe's pieces: hats, glasses, a backpack and things to hold, each its own .glb.

blender -b --factory-startup --python-exit-code 1 -P blender/scripts/build_wear.py -- [--sources DIR] [--only a,b] [--shots] [--no-write] [--paint]

Most come from CC0 packs (each folder's SOURCES.md says which file of which download): the script takes
the piece out, turns and scales it to sit on the king, swaps the pack's atlas texture for a flat colour
per part (a material each, by name), and writes src/client/models/<folder>/wear-<id>.glb. What no pack has
(four hats, heart glasses, a monocle) is built here from a few shapes, the way costumes.ts builds the
Santa hat. --sources (or AO_WEAR_SOURCES) is a folder holding the unpacked downloads:

  KayKit_Adventurers_2.0_FREE/   itch.io, "Free 2.0"
  lowpoly_glasses/               OpenGameArt's zip, with LowPoly Glasses Pack.blend in it
  polypizza/<id>.glb             Poly Pizza, the id from the model page's address

Each model is in the frame of the rig part it hangs on (office space: metres, +Y up, +Z the way the
person faces; Blender here is Z up and -Y forward, which the exporter turns round):
  head, face   the head group's frame: the middle of the head, fitted round everyone's own head (a ball
               0.34 round, short hair over it, the eyes at y 0.02 and z 0.3); on the king's modelled
               head person-wear.ts scales and raises them to fit (PORTRAIT_HEAD in person-king.ts)
  back         the torso's frame: its middle, 0.72 up from the feet, against everyone's own back (0.26 round);
               over the king's cape person-wear.ts moves it back and tips it (KING_CAPE_BACK)
  handL, handR the fist's: its middle, the thing standing up out of it, held upright as the arm swings
These are the frames person-wear.ts hangs each slot's pieces in, so a model needs no `fit`.
`--shots` renders each one where it's worn (review renders, never exported): what goes on the head on a
plain head, counting any of its vertices that end up inside the head or its hair; the rest on the king. `--paint` prints each one's colours by material name, which
wear-catalog.ts paints it with: the colours here are only for the review renders and the file.
"""
import json, math, os, sys
import bpy, bmesh
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import aokit as ao

TAU = math.tau
# Where each frame's origin is on the king standing, in his body space (Blender axes), for the review renders.
HEAD = Vector((0, 0, 1.32))  # the head group's origin
TORSO = Vector((0, 0, 0.72))  # the torso's middle
HAND_R = Vector((-0.33, 0, 0.52))  # the right fist, on rig.armL
HAND_L = Vector((0.33, 0, 0.52))
KING = os.path.join(ao.MODELS, 'king-regalia.glb')


def office(x, y, z):
    """An office-space point or direction (+Y up, +Z forward) in Blender's axes."""
    return Vector((x, -z, y))


def lin(h):
    h = h.lstrip('#')
    return tuple(ao._linear(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))


def srgb_dist(a, b):
    return sum((a[i] - b[i]) ** 2 for i in range(3))


def hex_rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def material(name, color):
    """A named material with its colour as the base colour, which the exporter writes as baseColorFactor."""
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    c = lin(color) + (1.0,)
    m.diffuse_color = c
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        if n.type not in ('BSDF_PRINCIPLED', 'OUTPUT_MATERIAL'):
            nt.nodes.remove(n)
    bs = nt.nodes.get('Principled BSDF') or nt.nodes.new('ShaderNodeBsdfPrincipled')
    out = nt.nodes.get('Material Output') or nt.nodes.new('ShaderNodeOutputMaterial')
    if not bs.outputs['BSDF'].links:
        nt.links.new(bs.outputs['BSDF'], out.inputs['Surface'])
    bs.inputs['Base Color'].default_value = c
    bs.inputs['Metallic'].default_value = 0.0
    bs.inputs['Roughness'].default_value = 0.8
    bs.inputs['Alpha'].default_value = 1.0
    if hasattr(m, 'blend_method'):
        m.blend_method = 'OPAQUE'
    return m


# ---- Taking pieces out of the packs ----------------------------------------------------------------

def reset():
    ao.clear()
    for coll in (bpy.data.images, bpy.data.textures, bpy.data.node_groups, bpy.data.collections):
        for d in list(coll):
            coll.remove(d)


def flatten(ob):
    """The object's mesh as it sits in the scene, on its own: no rig, no parent, its transform applied."""
    mw = ob.matrix_world.copy()
    for m in list(ob.modifiers):
        ob.modifiers.remove(m)
    ob.parent = None
    if ob.data.users > 1:
        ob.data = ob.data.copy()
    ob.data.transform(mw)
    ob.matrix_world = Matrix.Identity(4)
    ob.vertex_groups.clear()
    if ob.data.shape_keys:
        ob.shape_key_clear()
    return ob


def import_gltf(path, names):
    """The meshes called `names` from a glTF file, flattened; everything else it brought is deleted."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    # The file's node transforms (a Poly Pizza export's 100x scale) reach matrix_world only once evaluated.
    bpy.context.view_layer.update()
    new = [o for o in bpy.data.objects if o not in before]
    keep = {}
    for o in new:
        base = o.name.split('.')[0] if o.name.split('.')[-1].isdigit() else o.name
        if o.type == 'MESH' and (base in names or o.name in names):
            keep[base if base in names else o.name] = o
    for o in new:
        if o not in keep.values():
            continue
        flatten(o)
    for o in new:
        if o not in keep.values():
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()
    missing = [n for n in names if n not in keep]
    if missing:
        raise SystemExit(f'{os.path.basename(path)} has no {missing}')
    return [keep[n] for n in names]


def import_blend(path, names):
    with bpy.data.libraries.load(path) as (src, dst):
        dst.objects = [n for n in src.objects if n in names]
    for o in dst.objects:
        bpy.context.scene.collection.objects.link(o)
    # Their transforms only reach matrix_world once the scene has been evaluated.
    bpy.context.view_layer.update()
    out = [flatten(o) for o in dst.objects]
    if len(out) != len(names):
        raise SystemExit(f'{os.path.basename(path)} has no {set(names) - {o.name for o in out}}')
    return out


def atlas_image(ob):
    for m in ob.data.materials:
        if m and m.node_tree:
            for n in m.node_tree.nodes:
                if n.type == 'TEX_IMAGE' and n.image:
                    return n.image
    return None


def paint(ob, colors):
    """Swaps the pack's materials for flat named ones. `colors` is [(name, office colour, what it replaces)],
    where what it replaces is a list of atlas colours (each face goes to the nearest one, sampled at the
    middle of its UVs) or of the pack's own material names. Faces whose material is replaced by None are
    deleted (lenses that would hide the eyes)."""
    me = ob.data
    img = atlas_image(ob)
    by_hex = [(i, hex_rgb(h)) for i, (_, _, srcs) in enumerate(colors) for h in srcs if h.startswith('#')]
    by_name = {s: i for i, (_, _, srcs) in enumerate(colors) for s in srcs if not s.startswith('#')}
    old = [m.name if m else '' for m in me.materials]
    pick = []
    if img is not None and by_hex:
        w, h = img.size
        px = img.pixels[:]
        uv = me.uv_layers.active.data
        for p in me.polygons:
            u = sum(uv[i].uv.x for i in p.loop_indices) / p.loop_total
            v = sum(uv[i].uv.y for i in p.loop_indices) / p.loop_total
            k = (min(h - 1, max(0, int((v % 1) * h))) * w + min(w - 1, max(0, int((u % 1) * w)))) * 4
            c = tuple(px[k + j] * 255 for j in range(3))
            pick.append(min(by_hex, key=lambda e: srgb_dist(e[1], c))[0])
    else:
        for p in me.polygons:
            was = old[p.material_index]
            name = was if was in by_name else was.split('.')[0]
            if name not in by_name:
                raise SystemExit(f'{ob.name}: no colour for material {old[p.material_index]!r}')
            pick.append(by_name[name])
    me.materials.clear()
    slots = {}
    for i, (name, color, _) in enumerate(colors):
        if name is None:
            continue
        slots[i] = len(me.materials)
        me.materials.append(material(name, color))
    drop = [p.index for p, i in zip(me.polygons, pick) if colors[i][0] is None]
    for p, i in zip(me.polygons, pick):
        if colors[i][0] is not None:
            p.material_index = slots[i]
    if drop:
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.faces[i] for i in drop], context='FACES')
        loose = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=loose, context='VERTS')
        bm.to_mesh(me)
        bm.free()
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)


def tidy(ob, angle=40):
    """Welds the faces the pack split apart (for its UV seams and flat shading) and shades smooth up to
    `angle` degrees, so the file holds a vertex once where the surface is smooth."""
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bm.to_mesh(me)
    bm.free()
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(angle))
    me.validate()


def transform(ob, scale=(1, 1, 1), rot=(0, 0, 0), at=(0, 0, 0), pivot=(0, 0, 0)):
    """Scales (about `pivot`), turns (XYZ euler, Blender axes, degrees) and moves the mesh to `at` (Blender axes)."""
    s = scale if isinstance(scale, (tuple, list)) else (scale, scale, scale)
    m = (Matrix.Translation(Vector(at)) @ Euler([math.radians(a) for a in rot], 'XYZ').to_matrix().to_4x4()
         @ Matrix.Diagonal((*s, 1)) @ Matrix.Translation(-Vector(pivot)))
    ob.data.transform(m)
    ob.data.update()


def flare(ob, z0, k):
    """Widens what's below height `z0` (head-local, Blender axes) by `k` per metre further down: a
    KayKit helmet's cheek guards, cut for a narrow jaw, opened out round the king's rounder one."""
    for v in ob.data.vertices:
        if v.co.z < z0:
            f = 1 + k * (z0 - v.co.z)
            v.co.x *= f
            v.co.y *= f
    ob.data.update()


def bounds(obs):
    pts = [o.matrix_world @ v.co for o in obs for v in o.data.vertices]
    return (Vector([min(p[i] for p in pts) for i in range(3)]), Vector([max(p[i] for p in pts) for i in range(3)]))


def splay(ob, y0, out, up=0.0):
    """Bends glasses' arms: every vertex `y0` or more behind the front (Blender +Y) moves out sideways
    by `out` and up by `up` per metre further back, round the king's cheeks."""
    me = ob.data
    for v in me.vertices:
        d = v.co.y - y0
        if d <= 0:
            continue
        v.co.x += math.copysign(d * out, v.co.x)
        v.co.z += d * up
    me.update()


# ---- Built here --------------------------------------------------------------------------------------

def obj(name, bm, mats):
    return ao.mesh_object(name, bm, [material(n, c) for n, c in mats])


def shape(fn, *a, mat=0, **k):
    """Adds one of aokit's shapes to a bmesh, its faces given material slot `mat`."""
    bm = k.pop('bm')
    before = set(bm.faces)
    fn(bm, *a, **k)
    for f in bm.faces:
        if f not in before:
            f.material_index = mat


def party_hat():
    bm = bmesh.new()
    # A cone tipped a little to one side, with a band at its foot, two stripes and a pompom on top.
    shape(ao.cylinder, (0, 0, 0), (0, 0, 0.5), 0.23, rb=0.012, segs=28, bm=bm, mat=0)
    for z, r in ((0.13, 0.172), (0.29, 0.107)):
        shape(ao.cylinder, (0, 0, z - 0.035), (0, 0, z + 0.035), r + 0.006, rb=r - 0.012, segs=28, bm=bm, mat=1)
    shape(ao.torus, (0, 0, 0.015), 0.228, 0.022, n=30, m=8, bm=bm, mat=1)
    shape(ao.ellipsoid, (0, 0, 0.53), (0.065, 0.065, 0.065), segs=12, rings=8, bm=bm, mat=2)
    bmesh.ops.transform(bm, matrix=Matrix.Rotation(math.radians(-14), 4, 'Y') @ Matrix.Rotation(math.radians(-6), 4, 'X'), verts=bm.verts[:])
    return obj('party_hat', bm, [('Paper', '#3a86ff'), ('Stripe', '#ffbe0b'), ('Pompom', '#ff4d8d')])


def top_hat():
    bm = bmesh.new()
    shape(ao.cylinder, (0, 0, 0), (0, 0, 0.022), 0.5, segs=40, bm=bm, mat=0)
    shape(ao.torus, (0, 0, 0.011), 0.5, 0.016, n=40, m=6, bm=bm, mat=0)
    shape(ao.cylinder, (0, 0, 0.01), (0, 0, 0.47), 0.31, rb=0.335, segs=36, bm=bm, mat=0)
    shape(ao.cylinder, (0, 0, 0.02), (0, 0, 0.115), 0.318, rb=0.324, segs=36, bm=bm, mat=1)
    return obj('top_hat', bm, [('Felt', '#26232b'), ('Band', '#c1121f')])


def beret():
    bm = bmesh.new()
    # A soft felt dome over the top of the head, wider than its band and pulled down over one side,
    # with the little stalk on top.
    shape(ao.lathe, [(0.37, 0.0), (0.4, 0.035), (0.47, 0.09), (0.49, 0.13), (0.45, 0.18), (0.32, 0.225), (0.15, 0.245), (0.0, 0.25)],
          segs=36, bm=bm, mat=0)
    shape(ao.torus, (0, 0, 0.012), 0.372, 0.022, n=36, m=8, bm=bm, mat=0)
    shape(ao.cylinder, (0, 0, 0.24), (0, 0, 0.3), 0.022, rb=0.012, segs=10, bm=bm, mat=0)
    bmesh.ops.transform(bm, matrix=Matrix.Rotation(math.radians(14), 4, 'Y') @ Matrix.Rotation(math.radians(-6), 4, 'X'), verts=bm.verts[:])
    return obj('beret', bm, [('Felt', '#d1495b')])


def chef_hat():
    bm = bmesh.new()
    # The band round the head (a tube, open at both ends), and the puffed top over it, a crown of
    # rounded pleats round a dome.
    shape(ao.cylinder, (0, 0, 0), (0, 0, 0.24), 0.4, rb=0.415, segs=36, cap=False, bm=bm, mat=0)
    shape(ao.lathe, [(0.405, 0.22), (0.45, 0.28), (0.475, 0.36), (0.46, 0.44), (0.4, 0.51), (0.27, 0.56), (0.0, 0.58)], segs=36, bm=bm, mat=0)
    for i in range(7):
        a = TAU * i / 7
        shape(ao.ellipsoid, (math.cos(a) * 0.27, math.sin(a) * 0.27, 0.48), (0.17, 0.17, 0.15), segs=14, rings=8, bm=bm, mat=0)
    shape(ao.ellipsoid, (0, 0, 0.54), (0.2, 0.2, 0.13), segs=16, rings=8, bm=bm, mat=0)
    return obj('chef_hat', bm, [('Cotton', '#fffaf3')])


def heart_points(n=40):
    """A heart's outline, about 1 across, its dip at the top, counter-clockwise seen from the front."""
    pts = []
    for i in range(n):
        t = TAU * i / n
        x = 16 * math.sin(t) ** 3
        z = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((x / 32, z / 32))
    return pts


def heart_glasses():
    bm = bmesh.new()
    heart = heart_points()
    for sx in (-1, 1):
        cx = sx * 0.12
        # The frame: the heart a little bigger behind, the tinted lens in front of it.
        shape(ao.outline, [(cx + x * 0.21, z * 0.21) for x, z in heart][::-1 if sx < 0 else 1], 0.018, center=(0, 0.004, 0), bm=bm, mat=0)
        shape(ao.outline, [(cx + x * 0.172, z * 0.172 + 0.003) for x, z in heart][::-1 if sx < 0 else 1], 0.01, center=(0, -0.01, 0), bm=bm, mat=1)
        # The arm, from the frame's outer edge back past the temple, clear of the head.
        shape(ao.cylinder, (sx * 0.22, 0.0, 0.03), (sx * 0.37, 0.3, 0.06), 0.01, segs=8, bm=bm, mat=0)
    shape(ao.cylinder, (-0.06, 0.0, 0.025), (0.06, 0.0, 0.025), 0.011, segs=8, bm=bm, mat=0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return obj('heart_glasses', bm, [('Frame', '#ff4d8d'), ('Lens', '#ffb3c8')])


def monocle():
    bm = bmesh.new()
    # A gold ring over the right eye (the -x one), and its chain looping down past the cheek and back up
    # to the side of the head.
    shape(ao.torus, (0, 0, 0), 0.07, 0.011, rot=(math.pi / 2, 0, 0), n=32, m=8, bm=bm, mat=0)
    ring = office(-0.12, 0.02, 0.33)
    path = [office(*p) for p in ((-0.18, -0.03, 0.32), (-0.25, -0.1, 0.27), (-0.31, -0.13, 0.2), (-0.35, -0.1, 0.1),
                                 (-0.36, -0.04, 0.02), (-0.355, 0.03, -0.03))]
    pts = [p - ring for p in path]
    for a, b in zip(pts, pts[1:]):
        shape(ao.cylinder, a, b, 0.005, segs=6, bm=bm, mat=0)
        shape(ao.ellipsoid, b, (0.008, 0.008, 0.008), segs=6, rings=4, bm=bm, mat=0)
    return obj('monocle', bm, [('Gold', '#ffcf3f')])


# ---- What to make -----------------------------------------------------------------------------------

KAYKIT = 'KayKit_Adventurers_2.0_FREE'
# Between a KayKit adventurer's eyes, half way back through the head: its helmets and hats are placed
# from there, onto the same point between the king's eyes.
EYES = (0, -0.025, 1.594)
GLASSES = 'lowpoly_glasses/LowPoly Glasses Pack.blend'
STEEL = ['#737c81', '#838e93', '#9ca8ae', '#656e72', '#a8b6bc', '#808a8f', '#8e999f', '#666e72', '#c7d1d4',
         '#7c868a', '#919da3', '#6e777b', '#5f676b', '#95a1a7', '#676f74', '#757e83', '#778186', '#687075',
         '#869196', '#939fa5', '#a1aeb4', '#818c91', '#96a3a8', '#6a7277', '#a9b7bd', '#737d81', '#646c70']


def item(id, slot, folder, make, **k):
    return dict(id=id, slot=slot, folder=folder, make=make, **k)


ITEMS = [
    # ---- head: the head group's frame, round everyone's own head and its short hair ----
    item('knight-helmet', 'head', 'wear-kaykit', 'kaykit', file='Characters/gltf/Knight.glb',
         parts={'Knight_Helmet': 'helmet', 'Knight_HelmetVisor': 'visor'},
         colors=[('Steel', '#8d99a4', STEEL)], fit=dict(scale=(0.75, 0.75, 0.68), from_=EYES, at=(0, 0, 0.0), flare=(0.05, 0.6)),
         hinge=(0, -0.05, 1.78)),
    item('bear-hat', 'head', 'wear-kaykit', 'kaykit', file='Characters/gltf/Barbarian.glb',
         parts={'Barbarian_BearHat': 'bear_hat'},
         colors=[('Fur', '#8a6446', ['#6f6056']), ('FurDark', '#6a4a33', ['#5e5149']), ('FurLight', '#b89b7e', ['#9b938b']),
                 ('Teeth', '#fffaf3', ['#b3bfc5', '#ead3bc']), ('Snout', '#e8c9a8', ['#e4c6a9']),
                 ('Ink', '#1d1d1d', ['#171e21', '#0c0f11']), ('Scar', '#c0504a', ['#924b48'])],
         fit=dict(scale=(0.72, 0.7, 0.64), from_=EYES, at=(0, 0, 0.04), flare=(0.15, 0.4))),
    item('party-hat', 'head', 'wear-primitives', party_hat, fit=dict(size=0.9, at=(0.02, 0.0, 0.4))),
    item('top-hat', 'head', 'wear-primitives', top_hat, fit=dict(size=0.8, at=(0, 0.0, 0.29))),
    item('beret', 'head', 'wear-primitives', beret, fit=dict(size=0.8, at=(0, 0.0, 0.34))),
    item('chef-hat', 'head', 'wear-primitives', chef_hat, fit=dict(size=0.82, at=(0, 0.0, 0.2))),
    # ---- face: the same frame, the lenses over the eyes ----
    item('round-glasses', 'face', 'wear-glasses', 'glasses', object='glasses3.001',
         colors=[('Frame', '#e0a526', ['Gold']), ('Tips', '#3a2a20', ['black']), (None, '', ['Glass'])],
         fit=dict(width=0.5), splay=(0.2, 0.05)),
    item('square-glasses', 'face', 'wear-glasses', 'glasses', object='glasses19.001',
         colors=[('Frame', '#26232b', ['Material.033']), (None, '', ['Material.032'])],
         fit=dict(width=0.52), splay=(0.2, 0.05)),
    item('aviators', 'face', 'wear-glasses', 'glasses', object='glasses4.001',
         colors=[('Frame', '#e0a526', ['Material.018']), ('Tips', '#3a2a20', ['black']), ('Lens', '#2f3e46', ['Material.019'])],
         fit=dict(width=0.52), splay=(0.2, 0.05)),
    item('goggles', 'face', 'wear-glasses', 'glasses', object='glasses25.001',
         colors=[('Lens', '#ff9f1c', ['Material.016']), ('Strap', '#2b2d42', ['Material.037'])],
         fit=dict(width=0.62), splay=(0.0, 0.0), squash=0.92, bulge=0.07),
    item('heart-glasses', 'face', 'wear-primitives', heart_glasses, fit=dict(at=(0, -0.345, 0.02))),
    item('monocle', 'face', 'wear-primitives', monocle, fit=dict(at=(-0.12, -0.33, 0.02))),
    # ---- back: the torso's frame, against everyone's own back ----
    item('backpack', 'back', 'wear-quaternius', 'polypizza', file='vF7TuXCPDH.glb', object='Backpack',
         colors=[('Leather', '#9a5b34', ['Brown']), ('LeatherDark', '#6b3e22', ['DarkBrown']), ('Buckle', '#ffcf3f', ['Gold'])],
         fit=dict(height=0.46, depth=0.8, rot=(0, 0, 180), at=(0, 0.1, -0.395))),
    # ---- hands: the fist's frame, standing up out of it ----
    item('sword', 'handR', 'wear-kaykit', 'kaykit', file='Assets/gltf/sword_1handed.gltf', parts={'sword_1handed': 'sword'},
         colors=[('Steel', '#a3afb8', STEEL), ('Grip', '#7a3f26', ['#8a4a37', '#a05f48'])],
         fit=dict(scale=0.42, grip=(0, 0, -0.03), rot=(20, 0, 0), at=(0, -0.07, -0.02))),
    item('shield', 'handL', 'wear-kaykit', 'kaykit', file='Assets/gltf/shield_badge_color.gltf', parts={'shield_badge_color': 'shield'},
         colors=[('Gold', '#ffcf3f', STEEL), ('Red', '#d62828', ['#db363a', '#bc212d', '#e85457', '#d22227', '#a31f34']),
                 ('White', '#fffaf3', ['#dde3e5', '#eceff0']), ('Wood', '#7a5236', ['#5c4f48', '#6b5d53', '#7c6c60'])],
         fit=dict(scale=0.45, grip=(0, 0.12, 0), rot=(0, 0, 20), at=(0, -0.06, 0))),
    item('staff', 'handR', 'wear-kaykit', 'kaykit', file='Assets/gltf/staff.gltf', parts={'staff': 'staff'},
         colors=[('Wood', '#9a5a35', ['#9f5e48']), ('Steel', '#98a4ad', STEEL),
                 ('Orb', '#45c46a', ['#62ba67', '#4cae72', '#389c81', '#7ac262']), ('OrbCore', '#c6ec5a', ['#afd257', '#c8da52', '#94ca5d']),
                 ('Wrap', '#2a8a8f', ['#31626a', '#2d747a', '#288e8e'])],
         fit=dict(scale=0.56, grip=(0, 0, -0.03), rot=(10, 0, 0), at=(0, -0.07, 0))),
    item('wand', 'handR', 'wear-kaykit', 'kaykit', file='Assets/gltf/wand.gltf', parts={'wand': 'wand'},
         colors=[('Wood', '#8f5232', ['#a4634a', '#884735']), ('Wrap', '#2a8a8f', ['#31626a', '#2d747a'])],
         fit=dict(scale=0.46, grip=(0, 0, -0.05), rot=(40, 0, 0), at=(0, -0.06, -0.02))),
    item('bow', 'handL', 'wear-kaykit', 'kaykit', file='Assets/gltf/bow_withString.gltf', parts={'bow_withString': 'bow'},
         colors=[('Wood', '#8c4f2e', ['#8e4d3a', '#a16048']), ('String', '#f4e6d0', ['#f0e0cf', '#ead2bb']),
                 ('Wrap', '#2f7fd1', ['#268bc7', '#2264a7', '#215399'])],
         fit=dict(scale=0.43, grip=(0, 0, 0), rot=(90, 0, -90), at=(0, -0.07, 0))),
    item('beer-mug', 'handL', 'wear-kaykit', 'kaykit', file='Assets/gltf/mug_full.gltf', parts={'mug_full': 'beer_mug'},
         colors=[('Wood', '#9a5a35', ['#9f5e48', '#834331', '#ae6c50']), ('Steel', '#98a4ad', STEEL),
                 ('Foam', '#fff8ec', ['#ebd4be', '#e4c6a9'])],
         fit=dict(scale=0.46, grip=(0.27, 0, 0.0), rot=(0, 0, 90))),
    item('book', 'handL', 'wear-kaykit', 'kaykit', file='Assets/gltf/spellbook_closed.gltf', parts={'spellbook_closed': 'book'},
         colors=[('Cover', '#b01e5e', ['#9f1a58', '#ba1961', '#761d4b', '#d01869']), ('Leather', '#8a4a2b', ['#9a5945', '#81412f', '#a9674d']),
                 ('Pages', '#f3efe4', ['#dfe4e7', '#b6c2c7', '#ced6d9']), ('Clasp', '#ffcf3f', ['#737d81', '#808a8f', '#646c70'])],
         fit=dict(scale=0.5, grip=(0, 0.21, 0), rot=(0, 0, 25), at=(0, -0.02, 0))),
    item('potion', 'handL', 'wear-quaternius', 'polypizza', file='WJxYta4Z96.glb', object='Potion1_Empty',
         colors=[('Potion', '#ff4d8d', ['Glass']), ('Cork', '#9a6a43', ['Brown'])],
         fit=dict(height=0.2, grip=(0, -0.11, -0.07))),
]


def build(spec, src):
    """The item's objects, in its own frame. Returns them and where that frame's origin is on the king
    standing (his body space), for the review renders."""
    make = spec['make']
    fit = spec.get('fit', {})
    if callable(make):
        ob = make()
        obs = [ob]
    elif make == 'kaykit':
        names = list(spec['parts'])
        obs = import_gltf(os.path.join(src, KAYKIT, spec['file']), names)
        for o, n in zip(obs, names):
            o.name = o.data.name = spec['parts'][n]
            paint(o, spec['colors'])
            tidy(o)
    elif make == 'glasses':
        obs = import_blend(os.path.join(src, GLASSES), [spec['object']])
        obs[0].name = obs[0].data.name = spec['id'].replace('-', '_')
        paint(obs[0], spec['colors'])
        tidy(obs[0])
    elif make == 'polypizza':
        obs = import_gltf(os.path.join(src, 'polypizza', spec['file']), [spec['object']])
        obs[0].name = obs[0].data.name = spec['id'].replace('-', '_')
        paint(obs[0], spec['colors'])
        tidy(obs[0])
    else:
        raise SystemExit(f'unknown source {make}')
    slot = spec['slot']
    if slot in ('head', 'face'):
        origin = HEAD
        if make == 'kaykit':
            for o in obs:
                transform(o, fit['scale'], pivot=fit['from_'], at=Vector(fit['at']))
                if 'flare' in fit:
                    flare(o, *fit['flare'])
        elif make == 'glasses':
            o = obs[0]
            lo, hi = bounds(obs)
            k = fit['width'] / (hi.x - lo.x)
            # The pack's glasses face -Y with their arms back along +Y, the frame's front at lo.y.
            transform(o, k, pivot=((lo.x + hi.x) / 2, lo.y, (lo.z + hi.z) / 2))
            if spec.get('splay'):
                out, up = spec['splay']
                splay(o, 0.035, out, up)
            if spec.get('squash'):
                # A strap made for another head: drawn in front to back, and out over the ears, to go
                # round the king's.
                depth = max(v.co.y for v in o.data.vertices) - 0.035
                for v in o.data.vertices:
                    if v.co.y > 0.035:
                        t = (v.co.y - 0.035) / depth
                        v.co.y = 0.035 + (v.co.y - 0.035) * spec['squash']
                        v.co.x += math.copysign(spec.get('bulge', 0) * math.sin(math.pi * t), v.co.x)
                o.data.update()
            transform(o, 1, at=office(0, 0.02, fit.get('front', 0.345)))
        else:
            for o in obs:
                transform(o, fit.get('size', 1), at=Vector(fit['at']))
    elif slot == 'back':
        origin = TORSO
        o = obs[0]
        lo, hi = bounds(obs)
        k = fit['height'] / (hi.z - lo.z)
        transform(o, (k, k * fit.get('depth', 1), k), rot=fit.get('rot', (0, 0, 0)), pivot=(lo + hi) / 2, at=office(*fit['at']))
    else:
        origin = HAND_R if slot == 'handR' else HAND_L
        o = obs[0]
        if 'height' in fit:
            lo, hi = bounds(obs)
            k = fit['height'] / (hi.z - lo.z)
            transform(o, k, pivot=((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z), at=Vector(fit['grip']))
        else:
            transform(o, fit['scale'], rot=fit.get('rot', (0, 0, 0)), pivot=fit['grip'], at=fit.get('at', (0, 0, 0)))
    return obs, origin


def hinge(spec, obs):
    """The visor turns about its hinge: its origin goes there, so the office can lift and lower it. As
    the model has it, it's up; turned 0.9 rad about its x it's down over the face."""
    if 'hinge' not in spec:
        return
    for o in obs:
        if o.name == 'visor':
            fit = spec['fit']
            h = (Vector(spec['hinge']) - Vector(fit['from_']))
            h = Vector((h.x * fit['scale'][0], h.y * fit['scale'][1], h.z * fit['scale'][2])) + Vector(fit['at'])
            ao.set_origin(o, h)


def export(spec, obs):
    """Writes the item's objects, in its own frame, to src/client/models/<folder>/<id>.glb."""
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    folder = os.path.join(ao.MODELS, spec['folder'])
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, 'wear-' + spec['id'] + '.glb')
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
        export_texcoords=False, export_normals=True, export_vertex_color='NONE', export_materials='EXPORT',
        export_animations=False, export_skins=False, export_morph=False, export_cameras=False,
        export_lights=False, export_extras=False)
    return path


# ---- Review renders --------------------------------------------------------------------------------

# Everyone's own head (Person's constructor and person-hair.ts): a ball 0.34 round, and short hair, a cap
# 0.355 round over its top and back, its middle 0.02 up and 0.02 back, tipped 0.25 rad back.
PLAIN_HEAD = 0.34
HAIR = dict(r=0.355, at=(0, 0.02, -0.02), tip=-0.25, reach=0.45 * math.pi)


def inside_plain(p):
    """How deep the office-space point `p` (head-local) is inside the plain head or its hair, or 0."""
    deep = PLAIN_HEAD - p.length
    q = p - Vector(HAIR['at'])
    q = Matrix.Rotation(-HAIR['tip'], 3, 'X') @ q
    if q.length < HAIR['r'] and q.length > 1e-6 and math.acos(max(-1, min(1, q.y / q.length))) <= HAIR['reach']:
        deep = max(deep, HAIR['r'] - q.length)
    return max(deep, 0.0)


def inside_head(obs):
    """How many of the item's vertices (head-local, Blender axes) are inside the plain head or its hair, and the deepest."""
    n, deepest = 0, 0.0
    for o in obs:
        for v in o.data.vertices:
            c = o.matrix_basis @ v.co
            d = inside_plain(Vector((c.x, c.z, -c.y)))
            if d > 0.002:
                n += 1
                deepest = max(deepest, d)
    return n, deepest


def plain_head():
    """The plain head where the king's would be, with its short hair and eyes, for the review renders."""
    bm = bmesh.new()
    ao.ellipsoid(bm, HEAD, (PLAIN_HEAD,) * 3, segs=32, rings=20)
    skin = ao.mesh_object('plain_head', bm, [material('PlainSkin', '#f2c9a0')])
    bm = bmesh.new()
    verts = bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=20, radius=HAIR['r'])['verts']
    # Keep the cap: everything within its reach of its top (+Z here, before it's tipped).
    cut = [v for v in bm.verts if v.co.z < HAIR['r'] * math.cos(HAIR['reach'])]
    bmesh.ops.delete(bm, geom=cut, context='VERTS')
    # Office x is Blender x, and the same turn tips its top back (office -z, Blender +Y) here too.
    bmesh.ops.transform(bm, matrix=Matrix.Translation(HEAD + office(*HAIR['at'])) @ Matrix.Rotation(HAIR['tip'], 4, 'X'), verts=bm.verts[:])
    hair = ao.mesh_object('plain_hair', bm, [material('PlainHair', '#3b2a20')])
    bm = bmesh.new()
    for sx in (-1, 1):
        ao.ellipsoid(bm, HEAD + office(sx * 0.12, 0.02, 0.3), (0.055,) * 3, segs=10, rings=8)
    eyes = ao.mesh_object('plain_eyes', bm, [material('PlainEyes', '#1d1d1d')])
    return [skin, hair, eyes]

def king():
    """The king, as the office draws him (his crown off when something's on his head), for the review renders."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=KING)
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.type == 'MESH':
            for m in o.data.materials:
                if m and m.node_tree:
                    bs = m.node_tree.nodes.get('Principled BSDF')
                    if bs:
                        m.diffuse_color = bs.inputs['Base Color'].default_value
    return new


def shots(spec, obs, origin):
    """Renders the item where it's worn (front, the left, the right, back): on the head, a plain head and how
    much of the item is inside it; anywhere else, on the king."""
    on_head = spec['slot'] in ('head', 'face')
    clip = inside_head(obs) if on_head else (0, 0.0)
    for o in obs:
        o.location += origin
    parts = plain_head() if on_head else king()
    bpy.context.view_layer.update()
    for o in parts:
        if o.name == 'scepter' and spec['slot'] == 'handR':
            o.hide_render = True
    tgt = (0, 0, 1.45) if on_head else (0, 0, 0.9)
    dist = 2.0 if on_head else 3.2
    path = ao.sheet('wear-' + spec['id'], [(None, 'front'), (None, 'side'), (None, (-1, 0.0, 0.12)), (None, 'back')],
                    cell=(420, 420), target=tgt, dist=dist)
    for o in parts:
        bpy.data.objects.remove(o, do_unlink=True)
    for o in obs:
        o.location -= origin
    return path, clip


def built_colors(obs):
    """The colours of an item built here, by material name (from its review colour)."""
    out = {}
    for o in obs:
        for m in o.data.materials:
            r, g, b = (round(((c * 12.92) if c <= 0.0031308 else (1.055 * c ** (1 / 2.4) - 0.055)) * 255) for c in m.diffuse_color[:3])
            out[m.name] = '#%02x%02x%02x' % (r, g, b)
    return out


def main():
    a = ao.args()
    src = os.environ.get('AO_WEAR_SOURCES') or os.path.expanduser('~/.cache/agent-office/wear-sources')
    if '--sources' in a:
        src = a[a.index('--sources') + 1]
    only = a[a.index('--only') + 1].split(',') if '--only' in a else None
    for spec in ITEMS:
        if only and spec['id'] not in only:
            continue
        reset()
        obs, origin = build(spec, src)
        hinge(spec, obs)
        tris = sum(ao.tris(o) for o in obs)
        mats = sorted({m.name for o in obs for m in o.data.materials})
        line = f"{spec['id']:15} {spec['slot']:5} tris={tris:5} mats={mats}"
        if '--no-write' not in a:
            path = export(spec, obs)
            line += f' {os.path.getsize(path):7d} B {os.path.relpath(path, ao.ROOT)}'
        if '--shots' in a:
            sheet, clip = shots(spec, obs, origin)
            line += f' inside_head={clip[0]} ({clip[1]:.3f} m) {sheet}'
        if '--paint' in a:
            # The colours by material name, as wear-catalog.ts's `paint` has them.
            line += ' paint=' + json.dumps({n: c for n, c, _ in spec.get('colors', []) if n} or built_colors(obs))
        print(line)


if __name__ == '__main__':
    main()
