"""Seated chibi counselor. Run Blender -b -t 2 -P this_file -- --shots.
No reference image or personal identity is embedded. +Z forward in exported glTF.
"""
import os, sys, math
import bpy
from mathutils import Vector
sys.path.insert(0, os.path.dirname(__file__))
import aokit as ao

ao.clear()
def xyz(p): return (p[0], -p[2], p[1])
def empty(name, p):
    ob = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(ob)
    ob.location = xyz(p)
    return ob
body = empty('body', (0, 0, 0))
head = empty('head', (0, 1.29, 0))
page = empty('page', (0, .79, .27))
colors = {'Skin':'#ddb08a', 'Hair':'#292526', 'HairLine':'#393335', 'HairTie':'#211f23', 'White':'#faf4e9', 'Shorts':'#607a87',
          'Boot':'#c09865', 'Sole':'#806447', 'Ink':'#302b30', 'Blush':'#dc9990',
          'Frame':'#bc8750', 'Lens':'#795638', 'Glint':'#ddc09a', 'Paper':'#fff4d9', 'Cover':'#678f83'}
mats={n:ao.material(n+'__no_outline',c) for n,c in colors.items()}
for m in mats.values():
    m.use_nodes = True
    bs = m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value = m.diffuse_color
    bs.inputs['Roughness'].default_value = .85
def attach(ob, part):
    mat=ob.matrix_world.copy()
    ob.parent=part
    ob.matrix_world=mat
    return ob
# Coordinates below are world metres; preserve pivots when parenting.
def ell(name, p, s, color, part=body):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, location=xyz(p))
    ob=bpy.context.object; ob.name=name; ob.scale=(s[0],s[2],s[1])
    ob.data.materials.append(mats[color])
    for poly in ob.data.polygons: poly.use_smooth=True
    bpy.context.view_layer.update()
    return attach(ob,part)
def box(name,p,s,color,part=body,bevel=.02):
    bpy.ops.mesh.primitive_cube_add(size=1, location=xyz(p))
    ob=bpy.context.object; ob.name=name; ob.scale=(s[0],s[2],s[1])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    ob.data.materials.append(mats[color])
    mod=ob.modifiers.new('Soft edges','BEVEL'); mod.width=bevel; mod.segments=3
    bpy.context.view_layer.update()
    return attach(ob,part)
def limb(name,a,b,r,color,part=body):
    mid=tuple((x+y)/2 for x,y in zip(a,b))
    ob=ell(name,mid,(r,(Vector(b)-Vector(a)).length/2+r,r),color,part)
    direction=Vector(xyz(b))-Vector(xyz(a))
    ob.rotation_euler=direction.to_track_quat('Z','Y').to_euler()
    # ellipsoid's long dimension is Blender Z
    return ob
ell('hips',(0,.58,.035),(.245,.17,.23),'Shorts')
ell('torso',(0,.87,0),(.225,.265,.145),'Skin')
ell('camisole',(0,.80,.01),(.233,.19,.155),'White')
for s in [-1,1]:
    limb('strap', (s*.16,.89,.155),(s*.16,1.065,.095),.017,'White')
    ell('short_leg',(s*.135,.59,.17),(.14,.13,.24),'Shorts')
    limb('shin',(s*.14,.53,.34),(s*.14,.20,.36),.082,'Skin')
    ell('sock',(s*.14,.205,.36),(.086,.075,.085),'White')
    box('boot_sole',(s*.14,.055,.40),(.21,.06,.32),'Sole',bevel=.028)
    ell('boot_toe',(s*.14,.12,.435),(.106,.088,.165),'Boot')
    box('boot_ankle',(s*.14,.16,.35),(.185,.18,.18),'Boot',bevel=.035)
    for y in [.13,.17,.21]:
        box('lace',(s*.14,y,.49),(.115,.012,.012),'White',bevel=.004)
    limb('upper_arm',(s*.235,1.01,0),(s*.29,.79,.08),.075,'Skin')
    limb('forearm',(s*.29,.79,.08),(s*.17,.79,.31),.064,'Skin')
    ell('hand',(s*.17,.79,.31),(.072,.052,.072),'Skin')
ell('neck',(0,1.08,0),(.085,.12,.09),'Skin')
ell('round_face',(0,1.29,0),(.34,.34,.32),'Skin',head)
# One continuous fitted cap: a round forehead arc, close temples and a covered nape.
# Vary the boundary latitude smoothly from forehead to nape; separate side blobs
# create the old ear-muff silhouette and a pinched hairline where they intersect.
segments, rings = 64, 20
verts = [xyz((0, 1.652, -.008))]
for j in range(1, rings + 1):
    for i in range(segments):
        a = 2 * math.pi * i / segments
        edge = 1.60 - .60 * math.cos(a)
        t = edge * j / rings
        verts.append(xyz((.351 * math.sin(t) * math.sin(a),
                          1.29 + .362 * math.cos(t),
                          -.008 + .337 * math.sin(t) * math.cos(a))))
faces = [(0, 1 + i, 1 + (i + 1) % segments) for i in range(segments)]
for j in range(rings - 1):
    for i in range(segments):
        a = 1 + j * segments + i
        b = 1 + j * segments + (i + 1) % segments
        faces.append((a, a + segments, b + segments, b))
mesh = bpy.data.meshes.new('swept_hair')
mesh.from_pydata(verts, [], faces)
mesh.update()
hair = bpy.data.objects.new('swept_hair', mesh)
bpy.context.collection.objects.link(hair)
hair.data.materials.append(mats['Hair'])
for poly in mesh.polygons: poly.use_smooth = True
shell = hair.modifiers.new('Tucked hairline', 'SOLIDIFY')
shell.thickness = .012
shell.offset = -1
attach(hair, head)
# A small centred tail hangs from the nape, narrowing to a soft tip. Its whole
# depth stays in front of the existing chair back; the head pivot is unchanged.
tail_rows = [(1.145,.025,.020,-.300), (1.120,.040,.029,-.302),
             (1.095,.045,.032,-.304), (1.055,.070,.038,-.302),
             (1.015,.066,.036,-.300), (.965,.049,.029,-.295),
             (.920,.030,.021,-.287), (.890,.014,.012,-.280)]
tail_segments = 32
tail_verts = []
for y, rx, rz, z in tail_rows:
    for i in range(tail_segments):
        a = 2 * math.pi * i / tail_segments
        tail_verts.append(xyz((rx * math.cos(a), y, z + rz * math.sin(a))))
tail_faces = [tuple(reversed(range(tail_segments)))]
for j in range(len(tail_rows) - 1):
    for i in range(tail_segments):
        a = j * tail_segments + i
        b = j * tail_segments + (i + 1) % tail_segments
        tail_faces.append((a, b, b + tail_segments, a + tail_segments))
tip = len(tail_verts)
tail_verts.append(xyz((0,.881,-.277)))
last = (len(tail_rows) - 1) * tail_segments
for i in range(tail_segments):
    tail_faces.append((last + i, last + (i + 1) % tail_segments, tip))
tail_mesh = bpy.data.meshes.new('ponytail')
tail_mesh.from_pydata(tail_verts, [], tail_faces)
tail_mesh.update()
tail = bpy.data.objects.new('ponytail', tail_mesh)
bpy.context.collection.objects.link(tail)
tail.data.materials.append(mats['Hair'])
for poly in tail_mesh.polygons: poly.use_smooth = True
soft = tail.modifiers.new('Soft tapered tail', 'SUBSURF')
soft.levels = soft.render_levels = 2
attach(tail, head)

def tube(name, points, radius, color):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = radius
    curve.bevel_resolution = 3
    line = curve.splines.new('POLY')
    line.points.add(len(points) - 1)
    for p, co in zip(line.points, points): p.co = (*xyz(co), 1)
    ob = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(ob)
    curve.materials.append(mats[color])
    bpy.context.view_layer.update()
    return attach(ob, head)

# A narrow dark elastic, not a bead, wraps the neck of the tail.
tube('pony_tie', [(.042 * math.cos(2*math.pi*i/48), 1.120,
                   -.302 + .031 * math.sin(2*math.pi*i/48))
                  for i in range(49)], .005, 'HairTie')
# Three close-fitting comb lines remain visible when the client replaces the
# authored material with its toon paint (which does not preserve roughness).
for offset in [-.52, 0, .52]:
    points = []
    for i in range(41):
        u = i / 40
        t = .48 + 1.62 * u
        a = math.pi + offset * (1 - .70 * u)
        points.append((.353 * math.sin(t) * math.sin(a),
                       1.29 + .364 * math.cos(t),
                       -.008 + .339 * math.sin(t) * math.cos(a)))
    tube('combed_hair', points, .0025, 'HairLine')

tilt = math.radians(55)
for s in [-1,1]:
    ell('ear',(s*.326,1.26,-.015),(.053,.073,.045),'Skin',head)
    ell('round_eye',(s*.115,1.31,.292),(.039,.047,.023),'Ink',head)
    ell('eye_spark',(s*.115-.010,1.324,.312),(.012,.014,.008),'White',head)
    ell('soft_cheek',(s*.198,1.22,.249),(.052,.026,.009),'Blush',head)
    # Amber rims surround tea lenses, tilted back onto the crown above the hairline.
    lens = ell('sunglass_lens',(s*.132,1.665,.025),(.106,.061,.012),'Lens',head)
    lens.rotation_euler.x = -tilt
    def rim_point(a):
        return (s*.132 + .11*math.cos(a), 1.665 + .065*math.sin(a)*math.cos(tilt),
                .025 - .065*math.sin(a)*math.sin(tilt))
    tube('sunglass_frame',[rim_point(2*math.pi*i/48) for i in range(49)],.011,'Frame')
    tube('lens_glint',[(s*.132 + x,1.68,.035) for x in [-.052,-.015,.01]],.0035,'Glint')
    tube('glasses_arm',[(s*.243,1.665,.025),(s*.255,1.53,-.16),
                        (s*.268,1.43,-.20)],.009,'Frame')
tube('glasses_bridge',[(-.023,1.665,.025),(0,1.675,.022),(.023,1.665,.025)],.009,'Frame')
ell('smile',(0,1.197,.309),(.035,.015,.008),'Ink',head)
box('notebook_cover',(0,.741,.30),(.39,.022,.29),'Cover',bevel=.01)
box('notebook_pages',(0,.761,.30),(.37,.023,.27),'Paper',bevel=.006)
box('turning_page',(.087,.786,.30),(.174,.006,.26),'Paper',page,bevel=.002)
box('spine',(0,.78,.30),(.012,.012,.27),'Cover',bevel=.003)
# Export before introducing review cameras.
ao.export('counselor')
if '--shots' in ao.args():
    ao.shoot('front','front',target=xyz((0,1.29,0)),dist=1.7,res=(900,1000))
    ao.shoot('left',(1,0,.12),target=xyz((0,1.25,0)),dist=1.9,res=(900,1000))
    ao.shoot('right',(-1,0,.12),target=xyz((0,1.25,0)),dist=1.9,res=(900,1000))
    ao.shoot('back',(0,1,.18),target=xyz((0,1.25,0)),dist=1.9,res=(900,1000))
    ao.shoot('rear-three-quarter',(.75,1,.22),target=xyz((0,1.25,0)),dist=1.9,res=(900,1000))
    ao.shoot('portrait','front',target=xyz((0,1.30,0)),dist=1.45,res=(512,512))
    import shutil
    shutil.copyfile(os.path.join(ao.SHOT_DIR,'portrait.png'),os.path.join(ao.ROOT,'src/client/features/counselor/portrait.png'))
