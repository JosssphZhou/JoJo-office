"""B1 furniture, metres, Blender -Y forward. Rebuild all four GLBs and optional five-view shots.
The seat tops stay at .76 (throne), .78 (table), .45 (bench). No external assets.
"""
import bpy, math, os, sys
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import aokit as ao

COLORS = {'Iron': '#434954', 'Steel': '#89939d', 'Gold': '#c49951',
          'Velvet': '#9b303d', 'Wood': '#956039', 'WoodLight': '#b17a47',
          'WoodDark': '#593b2c', 'Cloth': '#2f5d8a'}


def box(name, at, size, mat, bevel=.015):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    o = bpy.context.object
    o.name = name
    o.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        m = o.modifiers.new('soft_edges', 'BEVEL')
        m.width, m.segments = bevel, 2
        ao.apply_modifier(o, m.name)
    o.data.materials.append(ao.material(mat, COLORS[mat]))
    return o


def rod(name, a, b, radius, mat, vertices=8):
    a, b = Vector(a), Vector(b)
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=(b-a).length, location=(a+b)/2)
    o = bpy.context.object
    o.name = name
    o.rotation_euler = (b-a).to_track_quat('Z', 'Y').to_euler()
    o.data.materials.append(ao.material(mat, COLORS[mat]))
    return o


def merge(name, objects=None, origin=(0, 0, 0)):
    objects = objects or [o for o in bpy.context.scene.objects if o.type == 'MESH']
    ao.join(objects[0], objects[1:])
    o = objects[0]
    o.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    ao.set_origin(o, origin)
    return o


def blade(at, length, angle, index):
    # A diamond section with a raised central ridge and a blunt, bevelled point.
    w, d = .10, .026
    verts = [(-w,0,0),(0,-d,0),(w,0,0),(0,d,0),
             (-w*.65,0,length-.18),(0,-d,length-.18),(w*.65,0,length-.18),(0,d,length-.18),(0,0,length)]
    faces = [(0,3,2,1)] + [(i,(i+1)%4,4+(i+1)%4,4+i) for i in range(4)] + [(4+i,4+(i+1)%4,8) for i in range(4)]
    data = bpy.data.meshes.new('forged_blade')
    data.from_pydata(verts, [], faces)
    o = bpy.data.objects.new('blade', data)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(ao.material('Steel' if index%3 else 'Iron', COLORS['Steel' if index%3 else 'Iron']))
    pieces = [o, box('guard',(0,0,.03),(.34,.09,.07),'Gold',.02), rod('grip',(0,0,-.23),(0,0,-.02),.045,'WoodDark')]
    sword = merge('sword', pieces)
    sword.rotation_euler.y = angle
    sword.location = at


def throne():
    box('bottom_step',(0,.1,.09),(1.9,1.7,.18),'Iron',.065)
    box('upper_step',(0,.07,.255),(1.62,1.4,.15),'Steel',.045)
    box('seat_base',(0,0,.49),(1.3,1.1,.32),'Iron',.055)
    box('seat_piping',(0,-.05,.673),(1.12,.96,.046),'Gold',.02)
    box('seat_cushion',(0,-.05,.718),(1.08,.92,.084),'Velvet',.035)
    box('back_frame',(0,.55,1.58),(1.4,.30,1.86),'Iron',.10)
    box('back_piping',(0,.382,1.40),(1.10,.065,1.28),'Gold',.065)
    box('back_cushion',(0,.335,1.40),(.97,.08,1.16),'Velvet',.08)
    for x in [-.29,0,.29]:
        for z in [1.13,1.53,1.87]: rod('tuft',(x,.278,z),(x,.291,z),.023,'Gold')
    for s in [-1,1]:
        for y in [-.38,.36]: box('arm_post',(s*.72,y,.69),(.14,.15,.7),'Iron',.025)
        box('armrest',(s*.72,0,1.05),(.24,1.12,.14),'Steel',.05)
        for y in [-.4,.35]: box('arm_band',(s*.72,y,1.055),(.25,.09,.15),'Gold',.015)
    for layer in range(2):
        for i in range(15):
            a = (i-7)*.135
            blade((math.sin(a)*.30,.78+layer*.20,1.28), 1.6+1.9*math.cos(a)**2-layer*.33, a, i+layer)
    merge('throne')


def flag():
    box('foot',(0,0,.07),(.55,.55,.14),'Iron',.06)
    box('foot_cap',(0,0,.16),(.28,.28,.12),'Gold',.03)
    rod('pole',(0,0,.2),(0,0,3.4),.05,'Iron',12)
    rod('finial',(0,0,3.38),(0,0,3.57),.075,'Gold')
    rod('crossbar',(-.09,0,3.28),(1.59,0,3.28),.032,'Gold')
    for z in [.3,2.05,3.1]: rod('collar',(0,0,z-.04),(0,0,z+.04),.07,'Gold')
    merge('flag_frame')
    # Centre stays flat for the replaceable text; small pleats along both hems.
    verts, faces = [], []
    for j in range(5):
        for i in range(13):
            x = i*1.5/12
            y = .065*math.sin(i*math.pi/2) if i < 3 or i > 9 else 0
            z = 3.25-j*1.05/4 - (.09*abs(math.sin(i*math.pi/6)) if j == 4 else 0)
            verts.append((x,y,z))
    for j in range(4):
        for i in range(12):
            k=j*13+i
            faces.append((k,k+1,k+14,k+13))
    data=bpy.data.meshes.new('cloth')
    data.from_pydata(verts,[],faces)
    o=bpy.data.objects.new('flag_cloth',data)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(ao.material('Cloth',COLORS['Cloth']))
    solid=o.modifiers.new('cloth_thickness','SOLIDIFY'); solid.thickness=.018
    ao.apply_modifier(o,solid.name)
    for x in [.055,1.445]: box('hem',(x,0,2.73),(.025,.15,1.03),'Gold',.008)
    merge('flag_trim',[o for o in bpy.context.scene.objects if o.name.startswith('hem')])


def table():
    # Default unit table is 1.5 x 10; bench centres +/-(.75+.52).
    for i in range(5): box('plank',(-.6+i*.3,0,.69),(.29,10,.18),'WoodLight' if i%2 else 'Wood',.025)
    for y in [-4.5,-1.5,1.5,4.5]:
        box('trestle_foot',(0,y,.06),(1.28,.34,.12),'WoodDark',.03)
        for x in [-.46,.46]:
            leg=box('splayed_leg',(x,y,.365),(.19,.26,.58),'WoodDark',.025)
            leg.rotation_euler.y = -.15 if x<0 else .15
        box('under_top',(0,y,.56),(1.38,.32,.12),'WoodDark',.02)
        for x in [-.55,.55]: rod('peg',(x,y-.17,.5),(x,y-.13,.5),.035,'Gold')
    box('stretcher',(0,0,.26),(.16,9.3,.16),'WoodDark',.025)
    merge('table')
    for side in [-1,1]:
        before=set(bpy.context.scene.objects)
        x=side*1.27
        box('bench_top',(x,0,.4),(.44,9.8,.1),'Wood',.035)
        box('bench_rail',(x,0,.23),(.09,9.2,.13),'WoodDark',.01)
        for y in [-4.5,-1.5,1.5,4.5]:
            box('bench_leg',(x,y,.175),(.32,.16,.35),'WoodDark',.025)
            box('bench_shoe',(x,y,.035),(.43,.25,.07),'WoodLight',.02)
        merge('bench_left' if side<0 else 'bench_right',[o for o in bpy.context.scene.objects if o not in before], (x,0,0))


def jail():
    # Side panels span .55..2.0 from centre. Door keeps its 1.1m opening and left hinge.
    for s in [-1,1]:
        before=set(bpy.context.scene.objects)
        for i in range(8):
            x=s*(.68+i*.18)
            rod('bar',(x,0,.08),(x,0,2.46),.031,'Iron')
            for z in [.16,1.25,2.4]: box('rivet',(x,-.049,z),(.07,.035,.065),'Steel',.012)
        for z in [.16,1.25,2.4]: box('band',(s*1.275,0,z),(1.45,.09,.09),'Iron',.015)
        box('jamb',(s*.61,0,1.25),(.12,.16,2.5),'Steel',.025)
        merge('bars_left' if s<0 else 'bars_right',[o for o in bpy.context.scene.objects if o not in before], (s*.55,0,0))
    before=set(bpy.context.scene.objects)
    for x in [.1,.3,.5,.7,.9,1.04]: rod('door_bar',(x,0,.06),(x,0,2.42),.03,'Iron')
    for z in [.15,1.25,2.38]: box('door_band',(.55,0,z),(1.1,.10,.1),'Steel',.018)
    for z in [.3,2.13]: rod('hinge',(0,0,z-.11),(0,0,z+.11),.075,'Gold')
    box('lock',(.98,-.045,1.1),(.18,.13,.24),'Gold',.035)
    box('keyhole',(.98,-.114,1.1),(.032,.008,.085),'Iron',.008)
    bpy.ops.mesh.primitive_torus_add(major_segments=12,minor_segments=6,location=(.98,-.14,.91),major_radius=.07,minor_radius=.013,rotation=(math.pi/2,0,0))
    bpy.context.object.data.materials.append(ao.material('Steel',COLORS['Steel']))
    door=merge('cell_door',[o for o in bpy.context.scene.objects if o not in before])
    # Export at the left hinge, so the runtime can parent it to the existing moving leaf.
    door.location.x=-.55


def main():
    for name, build, target, dist in [
        ('throne',throne,(0,.3,2.3),10), ('flag',flag,(.65,0,1.8),7.2),
        ('table',table,(0,0,.4),19), ('jail',jail,(0,0,1.25),8)]:
        ao.clear(); build(); ao.export('castle-'+name)
        if '--shots' in ao.args():
            for label, view in [('front',(0,-1,.18)),('left',(-1,0,.18)),('right',(1,0,.18)),('back',(0,1,.18)),('rear-quarter',(1,1,.55))]:
                ao.shoot('castle-'+name+'-'+label,view=view,target=target,dist=dist,res=(1000,800))

if __name__=='__main__': main()
