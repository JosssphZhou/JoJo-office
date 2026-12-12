"""不理's soft feathering and red-to-white vertex paint. No new bones or textures.

Fine locks frame the face; continuous rounded volumes soften the belly, breeches
and tail. All inherit existing skin weights. Other breeds never call here.
"""
import math
import bpy
from mathutils import Vector
from mathutils.kdtree import KDTree
import aokit as ao

RED = '#e8742f'
WHITE = '#fffaf2'
EAR = '#d9622a'


def smooth(a, b, x):
    t = min(1., max(0., (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def whiteness(p):
    x, y, z = p
    muzzle = (1 - smooth(-.405, -.365, y)) * (1 - smooth(.443, .482, z))
    blaze = (1 - smooth(.017, .038, abs(x))) * (1 - smooth(-.395, -.35, y))
    bib = (1 - smooth(-.31, -.235, y)) * (1 - smooth(.37, .425, z))
    belly = (1 - smooth(.18, .245, z)) * (1 - smooth(.09, .155, abs(x)))
    socks = 1 - smooth(.105, .16, z)
    tip = smooth(.34, .41, y) * smooth(.25, .3, z)
    return max(muzzle, blaze, bib, belly, socks, tip)


def color_material(name, base):
    mat = ao.material(name, base)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = .86
    node = mat.node_tree.nodes.get('LongCoat') or mat.node_tree.nodes.new('ShaderNodeVertexColor')
    node.name = node.layer_name = 'LongCoat'
    mat.node_tree.links.new(node.outputs['Color'], bsdf.inputs['Base Color'])
    return mat


def paint(ob, amount=whiteness, ear=False):
    base = color_material('Ear' if ear else 'Fur', EAR if ear else RED)
    ob.data.materials.clear()
    ob.data.materials.append(base)
    a = tuple(base.diffuse_color[:3])
    b = tuple(ao._linear(int(WHITE[i:i + 2], 16) / 255) for i in (1, 3, 5))
    attr = ob.data.color_attributes.get('LongCoat') or ob.data.color_attributes.new(name='LongCoat', type='FLOAT_COLOR', domain='CORNER')
    ob.data.color_attributes.active_color_index = 0
    ob.data.color_attributes.render_color_index = 0
    for loop in ob.data.loops:
        t = amount(ob.data.vertices[loop.vertex_index].co)
        attr.data[loop.index].color = tuple(u * (1 - t) + v * t for u, v in zip(a, b)) + (1.,)
    for poly in ob.data.polygons:
        poly.material_index = 0
        poly.use_smooth = True


def feather(name, root, end, width, depth, weights, white=None, ear=False):
    """A rounded lock that bends down, with its broad base buried in the coat."""
    a, b = Vector(root), Vector(end)
    along = (b - a).normalized()
    across = along.cross(Vector((0, 1, 0))).normalized()
    if across.length < .1:
        across = Vector((1, 0, 0))
    normal = across.cross(along).normalized()
    verts, faces = [], []
    # Rounded root, full soft middle, narrow curved end, then a single tip.
    for t, radius in [(0, .22), (.32, 1), (.70, .76), (.94, .28)]:
        center = a.lerp(b, t)
        center.z += math.sin(t * math.pi) * .012
        for j in range(6):
            angle = j * math.tau / 6
            verts.append(tuple(center + across * (math.cos(angle) * width * radius) + normal * (math.sin(angle) * depth * radius)))
    verts.extend([tuple(a), tuple(b)])
    for j in range(6):
        k = (j + 1) % 6
        faces.append((24, k, j))
        for r in range(3):
            faces.append((r * 6 + j, r * 6 + k, (r + 1) * 6 + k, (r + 1) * 6 + j))
        faces.append((18 + j, 18 + k, 25))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], [tuple(reversed(f)) for f in faces])
    mesh.update()
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(ob)
    for bone, w in weights.items():
        if w > .00001:
            ob.vertex_groups.new(name=bone).add(list(range(len(verts))), w, 'REPLACE')
    if isinstance(white, tuple):
        color = lambda p: white[0] + (white[1] - white[0]) * smooth(0, 1, (p - a).dot(b - a) / (b - a).length_squared)
    else:
        color = (lambda p: white) if white is not None else whiteness
    paint(ob, color, ear)
    return ob


def soft_coat(name, center, radii, weight_at, white, rings=16, lobes=0, around=10):
    """One closed coat volume with broad, shallow scallops and rounded ends.

    Adjacent lobes share vertices: the lower silhouette stays continuous when
    skinned. Unlike the fine ear/bib locks this mesh has no individual tips.
    """
    cx, cy, cz = center
    rx, ry, rz = radii
    verts = [(cx, cy - ry, cz)]
    for i in range(1, rings):
        theta = math.pi * i / rings
        y = cy - ry * math.cos(theta)
        # A broad capsule instead of a row of separate pointed locks.
        radial = math.sin(theta) ** .65
        for j in range(around):
            angle = math.tau * j / around
            down = max(0., -math.sin(angle))
            wave = .22 * math.cos(lobes * math.tau * i / rings) if lobes else 0
            verts.append((cx + rx * radial * math.cos(angle), y,
                          cz + rz * radial * math.sin(angle) - rz * down * wave * radial))
    end = len(verts)
    verts.append((cx, cy + ry, cz))
    faces = []
    for j in range(around):
        k = (j + 1) % around
        faces.append((0, 1 + j, 1 + k))
        for i in range(rings - 2):
            a, b = 1 + i * around, 1 + (i + 1) * around
            faces.append((a + j, b + j, b + k, a + k))
        a = 1 + (rings - 2) * around
        faces.append((a + j, end, a + k))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(ob)
    for i, p in enumerate(verts):
        for bone, w in weight_at(Vector(p)).items():
            group = ob.vertex_groups.get(bone) or ob.vertex_groups.new(name=bone)
            group.add([i], w, 'REPLACE')
    paint(ob, white)
    return ob


def add_feathering(body, dog):
    """Call after heat weighting, before keying clips. The skeleton is untouched."""
    tree = KDTree(len(body.data.vertices))
    for v in body.data.vertices:
        tree.insert(v.co, v.index)
    tree.balance()

    def weights(at):
        out = {}
        near = tree.find_n(Vector(at), 3)
        total = sum(1 / max(d, .002) for _, _, d in near)
        for _, i, dist in near:
            for g in body.data.vertices[i].groups:
                name = body.vertex_groups[g.group].name
                out[name] = out.get(name, 0) + g.weight / max(dist, .002) / total
        top = sorted(out.items(), key=lambda item: item[1], reverse=True)[:4]
        total = sum(w for _, w in top)
        return {name: w / total for name, w in top}

    locks = []

    def add(name, root, end, width=.025, depth=.014, white=None, groups=None, ear=False):
        locks.append(feather(name, root, end, width, depth, groups or weights(root), white, ear))

    # The front of the bib also has a soft scalloped edge, not a smooth oval.
    for j in range(9):
        x = (j - 4) * .024
        root = (x, -.36 + abs(x) * .20, .33 - abs(x) * .10)
        end = (x * 1.22, -.417 + abs(x) * .30, .16 + abs(x) * .30 + .009 * (j % 2))
        add(f'bib_{j}', root, end, .026, .025, white=1, groups={'chest': 1})
    for sx in (-1, 1):
        side = 'L' if sx > 0 else 'R'
        top, turn, _ = dog.ear_frame(sx)
        # Fine, drooping feathering along both edges; the upright ear remains readable.
        for edge in (-1, 1):
            for j in range(7):
                t = .12 + j * .105
                radius = dog.B.ear_r[0] * (1 - t) + dog.B.ear_r[1] * t
                root = top + turn @ Vector((edge * radius * .88, -.004, t * dog.B.ear_len))
                end = root + turn @ Vector((edge * (.026 + .01 * (1 - t)), -.007, -.055 + .026 * t))
                add(f'fringe_{side}_{edge}_{j}', root, end, .009, .005,
                    white=.70 + .22 * (1 - t), groups=dog.ear_weights(sx)(root), ear=True)
        # Cheek feathering sweeps out and down, away from eyes and mouth.
        for j in range(4):
            root = (sx * (.105 + .005 * j), -.345 + j * .022, .43 - j * .018)
            end = (sx * (.18 + .008 * j), -.30 + j * .022, .365 - j * .021)
            add(f'cheek_{side}_{j}', root, end, .030, .016, white=.25 + j * .2, groups={'head': 1})
        # Two staggered layers form a broad, tapered white mane, not separate balls.
        for row in range(2):
            for j in range(6):
                root = (sx * (.045 + j * .022), -.30 + j * .018 + row * .016, .345 - row * .053)
                end = (sx * (.065 + j * .028), -.325 + j * .023 + row * .018, .245 - row * .061)
                add(f'ruff_{side}_{row}_{j}', root, end, .036, .029, white=1)
        # Three broad lobes share one soft lower edge along each flank.
        locks.append(soft_coat(f'skirt_{side}', (sx * .119, .005, .201),
                              (.051, .205, .067),
                              lambda p: weights((sx * .12, p.y, .24)),
                              lambda p: 1 - smooth(.15, .23, p.z), rings=20, lobes=3))
        # A pair of shallow folds within a single rounded breeches volume.
        locks.append(soft_coat(f'breeches_{side}', (sx * .132, .252, .235),
                              (.068, .104, .095),
                              lambda p: weights((sx * .12, min(p.y, .28), .26)),
                              lambda p: 1 - smooth(.16, .28, p.z), rings=14, lobes=2))
    # One plush tail, following the existing tail skin along its centre line.
    # Its full middle overlaps the original tail; the end is a rounded cap.
    locks.append(soft_coat('plume', (0, .359, .347), (.081, .112, .084),
                          lambda p: weights((0, min(.375, max(.28, p.y)),
                                             .30 + smooth(.28, .375, p.y) * .07)),
                          lambda p: smooth(.315, .42, p.y), rings=16, around=14))
    ao.join(body, locks)
    body.data.color_attributes.active_color_index = 0
    body.data.color_attributes.render_color_index = 0
    assert ao.tris(body) < 12000, f'Long coat exceeds the dog budget: {ao.tris(body)}'
