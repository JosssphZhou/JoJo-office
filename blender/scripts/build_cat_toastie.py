"""卡皮 from J-Toastie's low-poly cat (CC BY 3.0, blender/sources/cat-toastie/SOURCES.md).

blender --background --factory-startup --python blender/scripts/build_cat_toastie.py -- --shots --no-write

Its mesh and rig are J-Toastie's. This script turns and scales them to the office, smooths the shading and
thickens the tail, keys the office's clips on the cat's own bones and paints a silver tabby coat into a new
texture, then exports src/client/models/cat-toastie.glb. AO_SHOTS selects where --shots writes review renders.
"""
import os
import sys
import json
import math
import bpy
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import aokit as ao

SOURCE = os.path.join(ao.ROOT, 'blender', 'sources', 'cat-toastie', 'Cat.glb')
# Nose to tail tip, standing, in metres.
LENGTH = 0.62


def fcurves(act):
    """Every F-curve of a (layered) action."""
    for layer in act.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                yield from bag.fcurves


# The tail, fuller than J-Toastie's: pushed out from its middle line, most along its middle and tip.
TAIL_FLUFF = 1.55


def fluff_tail(arm, body):
    bones = [arm.data.bones[b] for b in ('tail1', 'tail2', 'tail3', 'tail4')]
    line = [b.head_local.copy() for b in bones]
    names = {body.vertex_groups[b.name].index for b in bones}
    tail = [v for v in body.data.vertices if sum(g.weight for g in v.groups if g.group in names) > 0]
    # The tip: the tail vertex farthest along from the last bone.
    tip = max((v.co for v in tail), key=lambda c: (c - line[-1]).length)
    line.append(tip.copy())
    for v in tail:
        w = min(1.0, sum(g.weight for g in v.groups if g.group in names))
        best = None
        for a, b in zip(line, line[1:]):
            ab = b - a
            k = max(0.0, min(1.0, (v.co - a).dot(ab) / ab.length_squared))
            c = a + ab * k
            if best is None or (v.co - c).length < (v.co - best).length:
                best = c
        # Thinner toward the very tip, so it ends in a soft point rather than a club.
        along = min(1.0, (best - line[0]).length / max(1e-6, (line[-1] - line[0]).length))
        k = 1 + (TAIL_FLUFF - 1) * w * (1 - 0.6 * max(0.0, along - 0.8) / 0.2)
        v.co = best + (v.co - best) * k


def load():
    """The source cat, facing -Y, LENGTH long, its paws on the floor and its middle over the origin."""
    ao.clear()
    bpy.ops.import_scene.gltf(filepath=SOURCE)
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    body = next(o for o in bpy.data.objects if o.type == 'MESH' and o.modifiers)
    # The source's idle clip stays (as `stand`, below), but not on the rig: an assigned action would pose the
    # bones it keys every time the scene updates, over the poses built here.
    idle = arm.animation_data.action
    idle.name, idle.use_fake_user = 'IdleCat', True
    arm.animation_data.action = None
    # The importer's bone shape and the bones' end markers are not part of the cat.
    for o in list(bpy.data.objects):
        if o not in (arm, body):
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()
    for o in (arm, body):
        m = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = m
    world = [body.matrix_world @ v.co for v in body.data.vertices]
    length = max(w.x for w in world) - min(w.x for w in world)
    k = LENGTH / length
    # Clips keep their moves in the bones' own units, which the scale below changes.
    unit = arm.matrix_world.to_scale().x * k
    turn = Matrix.Rotation(-math.pi / 2, 4, 'Z') @ Matrix.Scale(k, 4)
    for o in (arm, body):
        o.matrix_world = turn @ o.matrix_world
    bpy.context.view_layer.update()
    for o in (arm, body):
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for act in bpy.data.actions:
        for fc in fcurves(act):
            if fc.data_path.endswith('location'):
                for kp in fc.keyframe_points:
                    kp.co.y *= unit
                    kp.handle_left.y *= unit
                    kp.handle_right.y *= unit
    # Paws on the floor, centred between its front and back feet, across and along.
    feet = [g.name for g in body.vertex_groups if 'Foot' in g.name]
    ids = {body.vertex_groups[n].index for n in feet}
    paws = [v.co for v in body.data.vertices if any(g.group in ids and g.weight > 0.5 for g in v.groups)]
    shift = Vector((-sum(p.x for p in paws) / len(paws), -(max(p.y for p in paws) + min(p.y for p in paws)) / 2,
                    -min(v.co.z for v in body.data.vertices)))
    for o in (arm, body):
        o.location = shift
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    body.parent = arm
    body.modifiers[0].object = arm
    arm.name, body.name = 'CatRig', 'Cat'
    fluff_tail(arm, body)
    # Soft, not faceted (blender/README.md): drop the imported split normals and shade it smooth.
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    body.data.shade_smooth()
    return arm, body


# ---- The rig, posed from where its paws and body go -------------------------------------------------
# J-Toastie's bones have no shared parent: the torso is four bones (belly, root, chest, butt), `root` carries
# the neck and the tail, and each leg is its own chain of three (shoulder or hip, elbow or knee, then the paw,
# which starts at the wrist or the hock). Every clip here is built per frame from a pose: where the torso
# goes (one rigid move, plus a bend or two), where each paw goes (the leg reaches it with a two-bone
# solve, knees bending the way a cat's do), and turns for the neck, the head and the tail.

TORSO = ('belly', 'root', 'chest', 'butt')
TAIL = ('tail1', 'tail2', 'tail3', 'tail4')
# Each leg: the bones from the shoulder or hip down, and which way its middle joint points.
LEGS = {
    'fl': (('L_Leg_Upper', 'L_Leg_Lower', 'L_Foot'), Vector((0, 1, 0))),
    'fr': (('R_Leg_Upper', 'R_Leg_Lower', 'R_Foot'), Vector((0, 1, 0))),
    'bl': (('L_BLeg_Upper', 'L_BLeg_Lower', 'L_BFoot'), Vector((0, -1, 0))),
    'br': (('R_BLeg_Upper', 'R_BLeg_Lower', 'R_BFoot'), Vector((0, -1, 0))),
}


class Rig:
    """The cat's rest layout, measured once: joints, limb lengths, toe tips, the tail's tip."""

    def __init__(self, arm, body):
        self.arm, self.body = arm, body
        bones = arm.data.bones
        self.rest = {b.name: b.matrix_local.copy() for b in bones}
        self.head = {b.name: b.head_local.copy() for b in bones}
        groups = {g.index: g.name for g in body.vertex_groups}
        self.weights = []
        for v in body.data.vertices:
            w = {}
            for g in v.groups:
                w[groups[g.group]] = g.weight
            self.weights.append(w)
        verts = body.data.vertices

        def heavy(name, at=0.5):
            return [verts[i].co.copy() for i, w in enumerate(self.weights) if w.get(name, 0) >= at]
        self.toe = {}
        for leg, ((up, lo, paw), _) in LEGS.items():
            pts = heavy(paw)
            # The paw's tip: its front-most point near the floor.
            low = [p for p in pts if p.z < min(q.z for q in pts) + 0.012]
            self.toe[leg] = min(low, key=lambda p: p.y)
        tip = heavy('tail4')
        self.tail_tip = max(tip, key=lambda p: (p - self.head['tail4']).length)
        self.len = {}
        for leg, ((up, lo, paw), _) in LEGS.items():
            self.len[leg] = ((self.head[lo] - self.head[up]).length, (self.head[paw] - self.head[lo]).length)


def update():
    bpy.context.view_layer.update()


def reset(arm):
    for pb in arm.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)
    update()


def turn(arm, bone, R):
    """Turns a bone (and what hangs off it) by the world rotation R about where its head is now."""
    pb = arm.pose.bones[bone]
    M = pb.matrix.copy()
    h = M.to_translation()
    pb.matrix = Matrix.Translation(h) @ R.to_4x4() @ Matrix.Translation(-h) @ M
    update()


def rot(axis, deg):
    return Matrix.Rotation(math.radians(deg), 3, axis)


def reach(rig, leg, at, paw=None, out=0.0):
    """Bends a leg so its paw joint (the wrist or the hock) is at `at`, its middle joint pointing the way a
    cat's does (and `out` metres outward); the paw then turns by `paw` (a world rotation) from its rest
    orientation."""
    arm = rig.arm
    (up, lo, ft), bend = LEGS[leg]
    a, b = rig.len[leg]
    hip = arm.pose.bones[up].head.copy()
    to = Vector(at) - hip
    d = max(min(to.length, a + b - 1e-4), abs(a - b) + 1e-4)
    e = to.normalized()
    side = Vector((math.copysign(1, rig.head[up].x), 0, 0)) * out
    hint = (bend + side) - e * (bend + side).dot(e)
    n = hint.normalized()
    along = (a * a - b * b + d * d) / (2 * d)
    knee = hip + e * along + n * math.sqrt(max(0.0, a * a - along * along))
    pu = arm.pose.bones[up]
    cur = pu.matrix.copy()
    v0 = arm.pose.bones[lo].head - hip
    R = v0.rotation_difference(knee - hip).to_matrix()
    pu.matrix = Matrix.Translation(hip) @ (R @ cur.to_3x3()).to_4x4()
    update()
    pl = arm.pose.bones[lo]
    cur = pl.matrix.copy()
    v1 = arm.pose.bones[ft].head - pl.head
    goal = hip + e * d
    R = v1.rotation_difference(goal - pl.head).to_matrix()
    pl.matrix = Matrix.Translation(pl.head.copy()) @ (R @ cur.to_3x3()).to_4x4()
    update()
    pf = arm.pose.bones[ft]
    R = paw if paw is not None else Matrix.Identity(3)
    pf.matrix = Matrix.Translation(pf.head.copy()) @ (R @ rig.rest[ft].to_3x3()).to_4x4()
    update()


def place(rig, body=Matrix.Identity(4), bends=(), feet=None, turns=()):
    """One pose: the torso moved by `body` (a world transform), then each (bone, rotation) of `bends` and
    `turns` in order, and each leg reaching its target in `feet` ({leg: (at, paw rotation or None, out)},
    rest stance for legs it doesn't name, carried along with the body)."""
    arm = rig.arm
    reset(arm)
    for b in TORSO:
        arm.pose.bones[b].matrix = body @ rig.rest[b]
    for leg, ((up, lo, ft), _) in LEGS.items():
        arm.pose.bones[up].matrix = body @ rig.rest[up]
    update()
    for bone, R in bends:
        turn(arm, bone, R)
    feet = feet or {}
    for leg in LEGS:
        at, paw, out = feet.get(leg, (None, None, 0.0))
        if at is None:
            # Planted where it stands at rest.
            at = rig.head[LEGS[leg][0][2]]
        reach(rig, leg, at, paw, out)
    for bone, R in turns:
        turn(arm, bone, R)


def lowest(rig, groups=None):
    """The lowest point of the posed skin (of only the vertices mostly in `groups`, if given)."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = rig.body.evaluated_get(dg)
    me = ev.to_mesh()
    z = math.inf
    for i, v in enumerate(me.vertices):
        if groups is not None and sum(rig.weights[i].get(g, 0) for g in groups) < 0.5:
            continue
        z = min(z, v.co.z)
    ev.to_mesh_clear()
    return z


def key(arm, frame):
    for pb in arm.pose.bones:
        pb.keyframe_insert('rotation_quaternion', frame=frame)
        pb.keyframe_insert('location', frame=frame)


def clip(rig, name, frames, fn, cyclic=True):
    """Keys `fn(t)` (t from 0 to 1, posing the rig) on frames 1..frames+1 as the action `name`, every bone on
    every frame. The poses are all worked out first, with no action on the rig, then keyed in one go."""
    arm = rig.arm
    poses = []
    for f in range(frames + 1):
        fn(f / frames)
        poses.append({pb.name: (pb.location.copy(), pb.rotation_quaternion.copy()) for pb in arm.pose.bones})
    arm.animation_data_create()
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data.action = act
    for f, pose in enumerate(poses):
        for pb in arm.pose.bones:
            pb.location, pb.rotation_quaternion = pose[pb.name]
        key(arm, f + 1)
    act.use_frame_range = True
    act.frame_start, act.frame_end = 1, frames + 1
    act.use_cyclic = cyclic
    arm.animation_data.action = None
    reset(arm)
    return act


def stand(rig):
    """J-Toastie's own idle (IdleCat): breathing, a look about, a paw shifted, the tail tip curling."""
    arm = rig.arm
    src = bpy.data.actions['IdleCat']
    first, last = (int(round(v)) for v in src.frame_range)

    def at(t):
        reset(arm)
        arm.animation_data_create()
        arm.animation_data.action = src
        bpy.context.scene.frame_set(first + round(t * (last - first)))
        held = {pb.name: (pb.location.copy(), pb.rotation_quaternion.copy()) for pb in arm.pose.bones}
        arm.animation_data.action = None
        for pb in arm.pose.bones:
            pb.location, pb.rotation_quaternion = held[pb.name]
        update()
    return last - first, at


# ---- Clips --------------------------------------------------------------------------------------------

# The walk: a brisk trot (diagonal pairs together), one stride every WALK_FRAMES frames at WALK_SPEED m/s.
# Each paw sits planted on the floor for DUTY of the stride, sliding back under the body at exactly the
# walking speed, then lifts and swings forward; the office plays it faster or slower to match how fast the
# cat is going (world.ts: speed / stride), so its paws never slide.
WALK_SPEED = 0.8
WALK_FRAMES = 11
DUTY = 0.36
# Its legs stand straight at rest, so walking it carries itself this much lower, knees a little bent: a paw
# planted ahead or behind is then within the leg's reach.
CROUCH = 0.02
PHASE = {'fl': 0.0, 'br': 0.03, 'fr': 0.5, 'bl': 0.53}
LIFT = {'fl': 0.05, 'fr': 0.05, 'bl': 0.045, 'br': 0.045}


def walk(rig):
    stride = WALK_SPEED * WALK_FRAMES / ao.FPS
    reach_ = DUTY * stride

    def at(t, raise_=None):
        raise_ = raise_ or {}
        feet = {}
        for leg, ((up, lo, ft), _) in LEGS.items():
            rest = rig.head[ft]
            p = (t - PHASE[leg]) % 1.0
            if p < DUTY:
                y = rest.y - reach_ / 2 + reach_ * p / DUTY
                z, flex = rest.z, 0.0
            else:
                u = (p - DUTY) / (1 - DUTY)
                y = rest.y + reach_ / 2 - reach_ * ao.ease(u)
                z = rest.z + LIFT[leg] * math.sin(math.pi * u) ** 0.6
                flex = math.sin(math.pi * u) ** 2 * (45 if leg[0] == 'f' else 28)
            feet[leg] = (Vector((rest.x, y, z + raise_.get(leg, 0.0))), rot('X', flex), 0.0)
        bob = 0.004 * math.cos(4 * math.pi * t)
        body = (Matrix.Translation((0, 0, bob - 0.004 - CROUCH)) @ rot('Y', 1.5 * math.sin(2 * math.pi * t)).to_4x4()
                @ rot('X', 1.0 * math.sin(4 * math.pi * t)).to_4x4())
        turns = [('Neck', rot('X', -1.5 * math.cos(4 * math.pi * t))),
                 ('tail1', rot('Z', 7 * math.sin(2 * math.pi * t)) @ rot('X', 8)),
                 ('tail2', rot('Z', 6 * math.sin(2 * math.pi * t - 0.7))),
                 ('tail3', rot('Z', 7 * math.sin(2 * math.pi * t - 1.4)))]
        place(rig, body, feet=feet, turns=turns)
        # A curled paw swinging low can brush the floor: lift that paw clear (only ever a swinging one).
        under = {leg: z for leg, z in sunk(rig).items() if leg in LEGS and z < -0.0005}
        if under and raise_ is not None and not raise_.get('again'):
            at(t, {**{leg: -z + 0.002 for leg, z in under.items()}, 'again': True})
    return WALK_FRAMES, at


# A lying or sitting pose rests its torso on the floor and lifts any leg or the tail that would go through it.
PARTS = {**{leg: bones for leg, (bones, _) in LEGS.items()}, 'tail': TAIL}


def sunk(rig):
    """How far below the floor each leg and the tail go (0 where they don't)."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = rig.body.evaluated_get(dg)
    me = ev.to_mesh()
    worst = {p: 0.0 for p in PARTS}
    for i, v in enumerate(me.vertices):
        if v.co.z >= 0:
            continue
        g = max(rig.weights[i].items(), key=lambda kv: kv[1])[0]
        for part, bones in PARTS.items():
            if g in bones:
                worst[part] = min(worst[part], v.co.z)
    ev.to_mesh_clear()
    return worst


def settle(rig, pose, groups, gap=0.003):
    """Runs `pose(dz, lift)`, a pose with its torso `dz` lower and each part in `lift` raised that much, with `dz`
    found so the lowest point of `groups` sits `gap` over the floor and the lifts so nothing goes under it."""
    lift = {p: 0.0 for p in PARTS}
    pose(0.0, lift)
    dz = lowest(rig, groups) - gap
    for _ in range(4):
        pose(dz, lift)
        dz += lowest(rig, groups) - gap
        pose(dz, lift)
        under = sunk(rig)
        if all(z > -0.0005 for z in under.values()):
            break
        for part, z in under.items():
            if z < -0.0005:
                lift[part] += -z + 0.0015
    for _ in range(2):
        pose(dz, lift)
        under = sunk(rig)
        for part, z in under.items():
            if z < -0.0005:
                lift[part] += -z + 0.0015
    pose(dz, lift)
    under = min(lowest(rig), 0.0)
    if under < -0.0005:
        dz += under
        pose(dz, lift)
    return dz, lift


def about(pivot, R):
    p = Vector(pivot)
    return Matrix.Translation(p) @ R.to_4x4() @ Matrix.Translation(-p)


def flat(rig, leg, toward):
    """The paw's turn that lays it from its rest slope along `toward` (a world direction)."""
    (up, lo, ft), _ = LEGS[leg]
    v = rig.toe[leg] - rig.head[ft]
    return v.rotation_difference(Vector(toward)).to_matrix()


def lay_tail(rig, points):
    """Lays the tail along `points` (where tail2, tail3, tail4 and the tip should be), bone by bone."""
    arm = rig.arm
    joints = list(TAIL[1:]) + [None]
    for bone, nxt, goal in zip(TAIL, joints, points):
        pb = arm.pose.bones[bone]
        if nxt is None:
            tip = pb.matrix @ (rig.rest[bone].inverted() @ rig.tail_tip)
        else:
            tip = arm.pose.bones[nxt].head
        R = (tip - pb.head).rotation_difference(Vector(goal) - pb.head).to_matrix()
        turn(arm, bone, R)


def curl_tail(rig, bend, z, side=1.0, slope=0.8):
    """Lays the tail down onto the floor (its middle `z` up) curling round the body's side: back from the rump,
    each bone `bend` degrees further round toward the front, coming down at most `slope` of its length until it
    reaches the floor."""
    arm = rig.arm
    joints = [rig.head[b] for b in TAIL] + [rig.tail_tip]
    lens = [(b - a).length for a, b in zip(joints, joints[1:])]
    pts = [arm.pose.bones['tail1'].head.copy()]
    for i, length in enumerate(lens):
        drop = min(slope * length, max(0.0, pts[-1].z - z))
        run = math.sqrt(max(0.0, length * length - drop * drop))
        a = math.radians(bend * i)
        pts.append(pts[-1] + Vector((side * math.sin(a) * run, math.cos(a) * run, -drop)))
    lay_tail(rig, pts[1:])


# Sitting: the torso tips up about its rump, which rests on the floor; the front legs stand straight under
# the chest, the hind legs fold with the feet flat along the floor, the head stays level and the tail curls
# round its left side.
SIT_TILT = 38
# Forward, so its footprint stays over the spot it sits on.
SIT_FORWARD = -0.08


def sit_pose(rig, t=0.0, head=None, paw=None):
    """Sitting, breathing (t through the breath); `head` turns it adds to the head, `paw` a front paw raised."""
    breath = math.sin(2 * math.pi * t)

    def pose(dz, lift):
        body = Matrix.Translation((0, SIT_FORWARD, -dz)) @ about((0, 0.17, 0.16), rot('X', -SIT_TILT - 0.6 * breath))
        bends = [('chest', rot('X', -4))]
        place(rig, body, bends=bends)
        feet = {}
        for leg in ('fl', 'fr'):
            (up, lo, ft), _ = LEGS[leg]
            sh = rig.arm.pose.bones[up].head
            feet[leg] = (Vector((rig.head[ft].x * 1.05, sh.y - 0.012, rig.head[ft].z + lift[leg])), None, 0.0)
        for leg in ('bl', 'br'):
            (up, lo, ft), _ = LEGS[leg]
            hip = rig.arm.pose.bones[up].head
            feet[leg] = (Vector((rig.head[ft].x * 1.35, hip.y + 0.012, 0.026 + lift[leg])), flat(rig, leg, (0, -1, -0.05)), 0.03)
        if paw:
            feet.update(paw(rig))
        turns = [('Neck', rot('X', SIT_TILT * 0.55)), ('Head', rot('X', SIT_TILT * 0.4))] + list(head or [])
        place(rig, body, bends=bends, feet=feet, turns=turns)
        curl_tail(rig, 58, 0.018 + lift['tail'])
    return settle(rig, pose, ('butt',))


def sit(rig):
    return 72, lambda t: sit_pose(rig, t)


# Asleep: lying like a sphinx, chest on its forelegs, hind legs folded, head down and turned a little on its
# paws, the tail curled round its side; it breathes slowly.
def sleep(rig):
    def at(t):
        breath = math.sin(2 * math.pi * t)

        def pose(dz, lift):
            body = Matrix.Translation((0, 0, -dz)) @ rot('Y', 5).to_4x4() @ about((0, -0.03, 0.2), rot('X', -7 + 0.8 * breath))
            place(rig, body)
            feet = {}
            for leg in ('fl', 'fr'):
                (up, lo, ft), _ = LEGS[leg]
                sh = rig.arm.pose.bones[up].head
                feet[leg] = (Vector((rig.head[ft].x * 1.1, sh.y - 0.057, 0.02 + lift[leg])), flat(rig, leg, (0, -1, -0.15)), 0.0)
            for leg in ('bl', 'br'):
                (up, lo, ft), _ = LEGS[leg]
                hip = rig.arm.pose.bones[up].head
                feet[leg] = (Vector((rig.head[ft].x * 1.6, hip.y + 0.012, 0.024 + lift[leg])), flat(rig, leg, (0, -1, -0.05)), 0.05)
            turns = [('Neck', rot('X', 34)), ('Head', rot('X', 12) @ rot('Z', 18))]
            place(rig, body, feet=feet, turns=turns)
            curl_tail(rig, 55, 0.018 + lift['tail'])
        settle(rig, pose, ('belly', 'chest', 'butt'), gap=0.025)
    return 72, at


# Sniffing: standing, nose down near the floor, sniffing in short nods as it looks about.
def sniff(rig):
    def at(t):
        nod = math.sin(2 * math.pi * 7 * t)
        turns = [('Neck', rot('X', 38) @ rot('Z', 14 * math.sin(2 * math.pi * t))), ('Head', rot('X', 22 + 3 * nod)),
                 ('tail1', rot('Z', 9 * math.sin(2 * math.pi * 2 * t)))]
        place(rig, turns=turns)
    return 72, at


# The jump (the office plays it by hand, matched to the arc through the air): crouch, spring off the hind
# legs with the front ones reaching, fly stretched out, land on the front paws and settle.
def jump(rig):
    def at(t):
        def seg(a, b):
            return ao.ease(min(1.0, max(0.0, (t - a) / (b - a))))
        crouch = seg(0.0, 0.22) * (1 - seg(0.22, 0.4))
        air = seg(0.25, 0.42) * (1 - seg(0.72, 0.9))
        land = seg(0.72, 0.84) * (1 - seg(0.84, 1.0))
        body = (Matrix.Translation((0, 0, -0.045 * crouch - 0.03 * land + 0.01 * air))
                @ about((0, 0.05, 0.2), rot('X', -14 * air + 6 * land)))
        feet = {}
        for leg, ((up, lo, ft), _) in LEGS.items():
            rest = rig.head[ft]
            if leg[0] == 'f':
                off = Vector((0, -0.085, 0.08)) * air
            else:
                off = Vector((0, 0.09, 0.05)) * air
            feet[leg] = (rest + off, rot('X', (50 if leg[0] == 'f' else 30) * air), 0.0)
        turns = [('Neck', rot('X', 8 * air)), ('tail1', rot('X', -25 * air))]
        place(rig, body, feet=feet, turns=turns)
    return 14, at


# Washing: sitting, one forepaw raised to its mouth, the head bowed to it and licking.
def groom(rig):
    def at(t):
        lick = math.sin(2 * math.pi * 9 * t)

        def paw(rig):
            sh = rig.arm.pose.bones['R_Leg_Upper'].head
            return {'fr': (sh + Vector((-0.012, -0.06, 0.035 + 0.006 * lick)), rot('X', -75), 0.0)}
        sit_pose(rig, t, head=[('Neck', rot('X', 22)), ('Head', rot('X', 24 + 6 * lick) @ rot('Z', 14))], paw=paw)
    return 72, at


# Stretching: a long bow, forepaws walked out in front and the chest down, rump and tail up, held a moment,
# then back up and standing.
def stretch(rig):
    def at(t):
        k = ao.ease(min(1.0, t / 0.18)) * (1 - ao.ease(min(1.0, max(0.0, (t - 0.55) / 0.17))))
        quiver = math.sin(2 * math.pi * 14 * t) * k * 0.6
        body = Matrix.Translation((0, 0, -0.012 * k)) @ about((0, 0.14, 0.21), rot('X', (20 + quiver) * k))
        feet = {}
        for leg in ('fl', 'fr'):
            ft = LEGS[leg][0][2]
            feet[leg] = (rig.head[ft] + Vector((0, -0.1 * k, 0)), None, 0.0)
        turns = [('Neck', rot('X', -16 * k)), ('Head', rot('X', -8 * k)), ('tail1', rot('X', 30 * k)),
                 ('tail2', rot('X', -10 * k))]
        place(rig, body, feet=feet, turns=turns)
    return 96, at


def clips(rig):
    return {'stand': stand(rig), 'walk': walk(rig), 'sit': sit(rig), 'sleep': sleep(rig), 'sniff': sniff(rig), 'jump': jump(rig),
            'groom': groom(rig), 'stretch': stretch(rig)}


def faces(rig):
    """Close-ups of the face at rest, front and three quarters, and the whole cat from four sides."""
    reset(rig.arm)
    flat_shoot = ao.shoot
    ao.shoot = shoot_coat
    shots = [(None, (0.0, -1.0, 0.1)), (None, (0.7, -1.0, 0.25)), (None, 'side'), (None, 'back')]
    print('sheet', ao.sheet('toastie-face', shots[:2], cell=(420, 330), target=(0, -0.17, 0.5), dist=0.45))
    print('sheet', ao.sheet('toastie-coat', [(None, 'tq'), (None, 'side'), (None, 'back'), (None, 'front')],
                            cell=(420, 330), target=(0, 0.04, 0.28), dist=1.25))
    ao.shoot = flat_shoot


def review(rig, made):
    """A sheet per clip, for looking at: its frames from the side, and two from three quarters, on a floor."""
    bpy.ops.mesh.primitive_plane_add(size=3, location=(0, 0, 0))
    plane = bpy.context.object
    # ao.sheet draws with ao.shoot; this review wants the painted coat rather than the materials' flat colours.
    flat_shoot = ao.shoot
    ao.shoot = shoot_coat
    for name, (frames, fn) in made.items():
        ts = [0, 0.25, 0.5, 0.75]
        shots = [((lambda t=t: fn(t)), 'side') for t in ts] + [((lambda t=t: fn(t)), 'tq') for t in ts[:2]]
        print('sheet', ao.sheet(f'toastie-{name}', shots, cell=(420, 330), target=(0, 0.04, 0.2), dist=1.2))
        under = {}
        for t in [i / 16 for i in range(16)]:
            fn(t)
            for part, z in sunk(rig).items():
                if z < -0.0005:
                    under[part] = min(under.get(part, 0), round(z, 4))
        print('lowest', name, under)
    ao.shoot = flat_shoot
    bpy.data.objects.remove(plane, do_unlink=True)


def shoot_coat(name, view='tq', target=(0, 0, 0.35), dist=1.9, res=(900, 700)):
    """ao.shoot with the texture showing."""
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sh = sc.display.shading
    sh.light = 'STUDIO'
    sh.color_type = 'TEXTURE'
    sh.show_object_outline = True
    sh.object_outline_color = (0.17, 0.18, 0.26)
    sh.show_shadows = False
    sh.show_cavity = False
    sh.show_specular_highlight = False
    sc.display.render_aa = '8'
    if sc.world is None:
        sc.world = bpy.data.worlds.new('World')
    sc.world.color = (0.52, 0.76, 1.0)
    cam = sc.camera
    if cam is None:
        cam = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera'))
        sc.collection.objects.link(cam)
        sc.camera = cam
    cam.data.lens = 50
    d = Vector(ao.VIEWS.get(view, view)).normalized()
    t = Vector(target)
    cam.location = t + d * dist
    cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
    os.makedirs(ao.SHOT_DIR, exist_ok=True)
    sc.render.filepath = os.path.join(ao.SHOT_DIR, name + '.png')
    bpy.ops.render.render(write_still=True)
    return sc.render.filepath


# ---- The coat ---------------------------------------------------------------------------------------
# A silver classic tabby painted into a new texture: J-Toastie's flat colours tell which faces are the pink
# nose and inner ears and the pale belly; everything else is fur, painted from where it is on the cat at rest
# (silver, darker along the back, black stripes across the back and sides, rings round the tail and legs, an
# M on the forehead) with a white bib, chin and paws, and green eyes. The faces are given fresh texture space
# (a smart projection) so every bit of fur has its own texels.

COAT_SIZE = 1024
# A cool silver grey, as a real silver tabby's (#C9CDD2 on the sides, #AEB3BA along the back); the office
# keeps it silver under its warm lights (breeds.ts takes the warmth out of the light on the coat).
SILVER = (0.788, 0.804, 0.824)
SILVER_TOP = (0.682, 0.702, 0.729)
INK = (0.17, 0.18, 0.21)
WHITE = (0.95, 0.955, 0.96)
PINK = (0.92, 0.63, 0.67)
NOSE = (0.82, 0.49, 0.56)
IRIS = (0.50, 0.76, 0.26)
IRIS_RIM = (0.22, 0.40, 0.12)
# Where its eyes are on its face at rest, and how big (half width and half height), in metres.
EYE_AT = (0.029, -0.178, 0.521)
EYE_SIZE = (0.0125, 0.0095)


def _smooth(a, b, v):
    import numpy as np
    k = np.clip((v - a) / (b - a), 0.0, 1.0)
    return k * k * (3 - 2 * k)


def _mix(a, b, k):
    import numpy as np
    return np.asarray(a) * (1 - k[:, None]) + np.asarray(b) * k[:, None]


def fur(P, normal, region):
    """The fur's colour at points P (N x 3, metres at rest) of a face of `region`."""
    import numpy as np
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ax = np.abs(x)
    ink = np.zeros(len(P))
    # The white bib down the front of the chest and neck, whatever bone the face follows.
    bib = ((1 - _smooth(-0.075, -0.045, y)) * _smooth(0.12, 0.16, z) * (1 - _smooth(0.36, 0.42, z))
           * (1 - _smooth(0.035, 0.055, ax)) * (1.0 if normal[1] < -0.2 else 0.0))
    if region in ('torso', 'neck'):
        top = _smooth(0.17, 0.28, z)
        base = _mix(SILVER, SILVER_TOP, top)
        # Stripes across the back, swept back down the sides, gone toward the belly; a dark line down the spine.
        phase = y / 0.043 + 4.0 * (0.27 - z) + 0.35 * np.sin(x * 60)
        ink = _smooth(0.68, 0.82, 0.5 + 0.5 * np.sin(2 * np.pi * phase)) * _smooth(0.15, 0.21, z)
        if normal[2] > 0.5:
            ink = np.maximum(ink, (1 - _smooth(0.006, 0.012, ax)) * _smooth(0.245, 0.27, z))
        white = np.maximum(bib, 1 - _smooth(0.175, 0.205, z))
    elif region == 'tail':
        base = _mix(SILVER, SILVER_TOP, np.full(len(P), 0.45))
        along = (y - 0.25) * 0.55 + (z - 0.336) * 0.84
        ink = _smooth(0.6, 0.76, 0.5 + 0.5 * np.sin(2 * np.pi * along / 0.036))
        ink = np.maximum(ink, _smooth(0.19, 0.21, along))
        white = np.zeros(len(P))
    elif region == 'leg':
        base = np.tile(SILVER, (len(P), 1))
        ink = _smooth(0.74, 0.86, 0.5 + 0.5 * np.sin(2 * np.pi * z / 0.042)) * _smooth(0.09, 0.13, z) * _smooth(0.02, 0.04, ax)
        white = np.maximum(bib, 1 - _smooth(0.038, 0.052, z))
    else:  # head
        base = _mix(SILVER, SILVER_TOP, _smooth(0.53, 0.6, z) * 0.7)
        # The M: short stripes up the forehead, between the brows and the ears.
        fore = _smooth(0.535, 0.55, z) * (1 - _smooth(0.03, 0.04, ax)) * _smooth(0.11, 0.125, -y) * (1 - _smooth(0.16, 0.172, -y))
        ink = _smooth(0.68, 0.84, 0.5 + 0.5 * np.cos(2 * np.pi * x / 0.017)) * fore
        # Two lines back along each cheek from the eye.
        cheek = _smooth(0.042, 0.052, ax) * (1 - _smooth(-0.13, -0.11, y))
        lines = np.maximum(1 - _smooth(0.002, 0.004, np.abs(z - 0.508 - (ax - 0.045) * 0.3)),
                           1 - _smooth(0.002, 0.004, np.abs(z - 0.492 - (ax - 0.045) * 0.25)))
        ink = np.maximum(ink, lines * cheek)
        # A white muzzle and chin.
        white = (1 - _smooth(-0.21, -0.185, y)) * (1 - _smooth(0.497, 0.512, z))
        white = np.maximum(white, (1 - _smooth(0.43, 0.46, z)) * (1 - _smooth(-0.2, -0.14, y)))
        white = np.maximum(white, bib)
    col = _mix(base, INK, ink * (1 - white))
    col = _mix(col, WHITE, white)
    if region == 'head' and normal[1] < 0.2:
        # The eyes, on the front of the face: almond, outer corners a little up, a slit pupil and a glint.
        ex, ey, ez = EYE_AT
        rx, rz = EYE_SIZE
        dx = (ax - ex) / rx
        dz = (z - ez - (ax - ex) * 0.25) / rz
        r = np.sqrt(dx * dx + dz * dz)
        front = (y < ey + 0.025)
        rim = (r < 1.0) & front
        iris = (r < 0.82) & front
        pupil = (np.abs(dx) < 0.2 * (1 - (dz / 0.85) ** 2).clip(0)) & iris
        glint = (np.sqrt((dx + 0.28) ** 2 + (dz - 0.32) ** 2) < 0.2) & iris
        col[rim] = INK
        col[iris] = _mix(IRIS_RIM, IRIS, np.clip(1.6 * (1 - r[iris] / 0.82), 0, 1))
        col[pupil] = INK
        col[glint] = WHITE
    return col


def coat(arm, body):
    """Gives the cat its painted coat (the texture CatCoat on the material Coat)."""
    import numpy as np
    me = body.data
    mat = me.materials[0]
    tex = next(n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE')
    src = tex.image
    sw, sh = src.size
    spx = np.array(src.pixels[:], dtype=np.float32).reshape(sh, sw, 4)
    uv0 = me.uv_layers.active.data
    groups = {g.index: g.name for g in body.vertex_groups}
    kinds, regions = {}, {}
    for poly in me.polygons:
        u = sum(uv0[l].uv.x for l in poly.loop_indices) / poly.loop_total
        v = sum(uv0[l].uv.y for l in poly.loop_indices) / poly.loop_total
        c = spx[min(sh - 1, int(v * sh)), min(sw - 1, int(u * sw)), :3] * 255
        kinds[poly.index] = 'pink' if c[0] > 150 and c[1] < 130 else 'light' if c[0] > 130 else 'fur'
        w = {}
        for vi in poly.vertices:
            for g in me.vertices[vi].groups:
                w[groups[g.group]] = w.get(groups[g.group], 0) + g.weight
        top = max(w.items(), key=lambda kv: kv[1])[0]
        regions[poly.index] = ('head' if top in ('Head',) else 'neck' if top == 'Neck' else 'tail' if top.startswith('tail')
                               else 'leg' if ('Leg' in top or 'Foot' in top) else 'torso')
    # Fresh texture space.
    old = me.uv_layers.active.name
    layer = me.uv_layers.new(name='Coat')
    me.uv_layers.active = layer
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.006)
    bpy.ops.object.mode_set(mode='OBJECT')
    me.uv_layers.remove(me.uv_layers[old])
    layer = me.uv_layers['Coat']
    me.uv_layers.active = layer
    layer.active_render = True
    S = COAT_SIZE
    img = np.zeros((S, S, 4), dtype=np.float32)
    me.calc_loop_triangles()
    co = np.array([v.co for v in me.vertices], dtype=np.float64)
    for tri in me.loop_triangles:
        uv = np.array([layer.data[l].uv for l in tri.loops], dtype=np.float64) * S - 0.5
        pos = co[list(tri.vertices)]
        x0, y0 = np.floor(uv.min(axis=0)).astype(int) - 1
        x1, y1 = np.ceil(uv.max(axis=0)).astype(int) + 1
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, S - 1), min(y1, S - 1)
        if x1 < x0 or y1 < y0:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        gx, gy = gx.ravel().astype(np.float64), gy.ravel().astype(np.float64)
        (ax_, ay_), (bx, by), (cx, cy) = uv
        den = (by - cy) * (ax_ - cx) + (cx - bx) * (ay_ - cy)
        if abs(den) < 1e-12:
            continue
        w0 = ((by - cy) * (gx - cx) + (cx - bx) * (gy - cy)) / den
        w1 = ((cy - ay_) * (gx - cx) + (ax_ - cx) * (gy - cy)) / den
        w2 = 1 - w0 - w1
        pad = 1.2 / max(1.0, np.sqrt(abs(den)))
        inside = (w0 >= -pad) & (w1 >= -pad) & (w2 >= -pad)
        if not inside.any():
            continue
        W3 = np.stack([w0, w1, w2], axis=1)[inside].clip(0, 1)
        W3 /= W3.sum(axis=1, keepdims=True)
        P = W3 @ pos
        kind, region = kinds[tri.polygon_index], regions[tri.polygon_index]
        n = tri.normal
        if kind == 'pink' and region == 'head':
            col = np.tile(NOSE if P[:, 1].mean() < -0.2 else PINK, (len(P), 1))
        elif kind == 'pink':
            col = fur(P, (n.x, n.y, n.z), region)
        elif kind == 'light':
            col = np.tile(WHITE, (len(P), 1))
        else:
            col = fur(P, (n.x, n.y, n.z), region)
        ix, iy = gx[inside].astype(int), gy[inside].astype(int)
        img[iy, ix, :3] = col
        img[iy, ix, 3] = 1.0
    # Spread each island's edge colour into the gaps around it, so filtering never pulls in black.
    for _ in range(6):
        empty = img[:, :, 3] == 0
        if not empty.any():
            break
        grown = img.copy()
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            shifted = np.roll(np.roll(img, dy, axis=0), dx, axis=1)
            take = empty & (shifted[:, :, 3] > 0) & (grown[:, :, 3] == 0)
            grown[take] = shifted[take]
        img = grown
    img[:, :, 3] = 1.0
    out = bpy.data.images.new('CatCoat', S, S, alpha=False)
    out.pixels = img.ravel()
    out.pack()
    tex.image = out
    tex.interpolation = 'Linear'
    bpy.data.images.remove(src)
    mat.name = 'Coat'
    return out


def report(arm, body):
    out = {'triangles': ao.tris(body), 'bones': {}}
    for b in arm.data.bones:
        out['bones'][b.name] = [round(v, 4) for v in b.head_local]
    vs = [v.co for v in body.data.vertices]
    out['min'] = [round(min(v[i] for v in vs), 4) for i in range(3)]
    out['max'] = [round(max(v[i] for v in vs), 4) for i in range(3)]
    print(json.dumps(out))


# The crown of the head, where the office would hang a hat (as on the dogs): between the ears.
CROWN = (0.0, -0.125, 0.56)
# Everything above is worked out at LENGTH; the exported cat is this much bigger, a big cat beside the office's
# round people and dogs. The rig, the skin and the socket scale together about the floor under its middle, so
# its walk carries it WALK_SPEED * MODEL_SCALE metres a second (breeds.ts's stride).
MODEL_SCALE = 1.15


def main(write=True, shots=False, only=None):
    arm, body = load()
    rig = Rig(arm, body)
    coat(arm, body)
    made = clips(rig)
    if only:
        made = {k: v for k, v in made.items() if k in only}
    if shots:
        faces(rig)
        review(rig, made)
    if not write:
        report(arm, body)
        return
    for name, (frames, fn) in made.items():
        clip(rig, name, frames, fn, cyclic=name != 'jump')
    bpy.data.actions.remove(bpy.data.actions['IdleCat'])
    reset(arm)
    ao.socket(arm, 'socket_head', 'Head', Vector(CROWN))
    arm.scale = (MODEL_SCALE,) * 3
    path = ao.export('cat-toastie', arm, uvs=True)
    report(arm, body)
    print('exported', path, os.path.getsize(path))


if __name__ == '__main__':
    a = ao.args()
    only = a[a.index('--only') + 1].split(',') if '--only' in a else None
    main(write='--no-write' not in a, shots='--shots' in a, only=only)
