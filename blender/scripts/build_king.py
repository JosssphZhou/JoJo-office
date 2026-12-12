"""Royal regalia, split at PersonRig pivots; metres, +Z forward after GLTF export.

blender -b --factory-startup --threads 3 -P blender/scripts/build_king.py -- --shots
AO_SHOTS selects the review directory. The preview body is never exported.
Thin detail materials end in __no_outline, also consumed by person-king-model.ts.
"""
import os, sys, math
import bpy, bmesh
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import aokit as ao
import build_king_face

TAU = math.tau
PARTS = {}
PIVOTS = {'crown': (0, 1.32, 0), 'face': (0, 1.32, 0),
          'torso': (0, .72, 0), 'collar': (0, 0, 0),
          'skirt': (0, .56, 0), 'cape': (0, 1., -.05),
          'sleeve_right': (-.33, .9, 0), 'sleeve_left': (.33, .9, 0),
          'scepter': (-.33, .52, .04)}
COLORS = {'Gold': '#edb83f', 'GoldShadow': '#a66a24', 'Velvet': '#b41f3d',
          'Robe': '#782443', 'Lining__no_outline': '#efbd73',
          'Fur': '#fff2dc', 'FurDetail__no_outline': '#fff2dc',
          'Ink__no_outline': '#392923', 'Ruby__no_outline': '#df3552',
          'Emerald__no_outline': '#26b49b', 'Sapphire__no_outline': '#468ce5',
          'Skin__no_outline': '#c68642', 'Hair__no_outline': '#4a3222'}


def xyz(p):
    return (p[0], -p[2], p[1])


def mat(name):
    m = ao.material(name, COLORS[name])
    m.use_nodes = True
    bs = m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value = m.diffuse_color
    bs.inputs['Metallic'].default_value = .68 if name.startswith('Gold') else .0
    bs.inputs['Roughness'].default_value = .27 if name.startswith('Gold') else .8
    if '__no_outline' in name:
        m['outline'] = False
    return m


def add(part, name, material, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata([xyz(v) for v in verts], [], faces)
    me.update()
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    me.materials.append(mat(material))
    PARTS.setdefault(part, []).append(ob)
    return ob


def ell(part, name, material, p, radii, seg=12, rings=8):
    bm = bmesh.new()
    ao.ellipsoid(bm, xyz(p), (radii[0], radii[2], radii[1]), segs=seg, rings=rings)
    ob = ao.mesh_object(name, bm, [mat(material)], smooth=False)
    PARTS.setdefault(part, []).append(ob)
    return ob


def tube(part, name, material, pts, radius, sides=6, closed=False):
    vs, fs = [], []
    # Use the least-varying axis as the section reference. A ring lies in XZ,
    # so Y keeps the tube frame continuous all the way round the seam.
    spans = [max(p[k] for p in pts)-min(p[k] for p in pts) for k in range(3)]
    ref = Vector(tuple(1 if k == spans.index(min(spans)) else 0 for k in range(3)))
    for i, p in enumerate(pts):
        tangent = Vector(pts[(i+1) % len(pts)]) - Vector(pts[i-1 if i else (-1 if closed else 0)])
        if i == len(pts)-1 and not closed: tangent = Vector(p)-Vector(pts[i-1])
        tangent.normalize()
        a = tangent.cross(ref)
        if a.length < .1: a = tangent.cross(Vector((1, 0, 0)))
        a.normalize(); b = tangent.cross(a).normalized()
        r = radius[i] if isinstance(radius, list) else radius
        for k in range(sides):
            vs.append(tuple(Vector(p) + r*(math.cos(k*TAU/sides)*a + math.sin(k*TAU/sides)*b)))
    for i in range(len(pts) if closed else len(pts)-1):
        for k in range(sides):
            j = (i+1) % len(pts)
            fs.append((i*sides+k, i*sides+(k+1)%sides, j*sides+(k+1)%sides, j*sides+k))
    if not closed:
        fs += [tuple(reversed(range(sides))), tuple((len(pts)-1)*sides+k for k in range(sides))]
    return add(part, name, material, vs, fs)


def ring(part, name, material, y, r, thick, zscale=1, x=0):
    return tube(part, name, material, [(x+math.sin(a)*r, y, math.cos(a)*r*zscale) for a in [i*TAU/40 for i in range(40)]], thick, closed=True)


def loft(part, name, material, rows, segments=48, wave=0):
    vs, fs = [], []
    for y, r, depth in rows:
        for i in range(segments):
            a = i*TAU/segments
            fold = wave*math.cos(a*12)
            vs.append(((r+fold)*math.sin(a), y, (depth+fold)*math.cos(a)))
    for j in range(len(rows)-1):
        for i in range(segments):
            a=j*segments+i; b=j*segments+(i+1)%segments
            fs.append((a,b,b+segments,a+segments))
    return add(part,name,material,vs,fs)


def ornament(a, cross):
    # Each silhouette is an extruded polygon, with a gently bevelled metal edge.
    if cross:
        shape=[(-.022,0),(.022,0),(.022,.063),(.067,.063),(.067,.103),(.022,.103),(.022,.15),(-.022,.15),(-.022,.103),(-.067,.103),(-.067,.063),(-.022,.063)]
    else:
        shape=[(-.025,0),(.025,0),(.018,.033),(.061,.045),(.077,.08),(.068,.11),(.045,.118),(.028,.096),(.03,.061),(.008,.087),(.028,.135),(0,.195),(-.028,.135),(-.008,.087),(-.03,.061),(-.028,.096),(-.045,.118),(-.068,.11),(-.077,.08),(-.061,.045),(-.018,.033)]
    vs=[]
    for d in [-.014,.014]:
        for x,y in shape:
            vs.append((math.sin(a)*(.338+d)+math.cos(a)*x,1.64+y,math.cos(a)*(.338+d)-math.sin(a)*x))
    n=len(shape)
    fs=[tuple(reversed(range(n))),tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    ob=add('crown','cross' if cross else 'fleur','Gold',vs,fs)
    bevel=ob.modifiers.new('Soft gold edges','BEVEL'); bevel.width=.0035; bevel.segments=1
    ao.apply_modifier(ob,bevel.name)


def crown():
    loft('crown','Thick crown band','Gold',[(1.51,.313,.313),(1.525,.333,.333),(1.625,.343,.343),(1.643,.331,.331),(1.643,.307,.307),(1.51,.29,.29),(1.51,.313,.313)])
    ell('crown','Velvet crown cap','Velvet',(0,1.624,0),(.302,.115,.302),24,10)
    for y,r in [(1.52,.332),(1.636,.341)]: ring('crown','Crown moulding','Gold',y,r,.012)
    for i in range(8):
        a=i*TAU/8
        ornament(a,i%2==1)
        p=(math.sin(a)*.345,1.582,math.cos(a)*.345)
        # Faceted stone and a substantial gold bezel behind it.
        for name,rad,offset in [('GoldShadow',(.052,.053,.025),0),(['Ruby__no_outline','Emerald__no_outline','Sapphire__no_outline'][i%3],(.037,.038,.024),.012)]:
            ob=ell('crown','Gem bezel' if not offset else 'Crown gemstone',name,(p[0]+math.sin(a)*offset,p[1],p[2]+math.cos(a)*offset),rad,8,6)
            # Ellipsoid axes are authored globally; turn about its centre for radial mounting.
            ao.set_origin(ob,xyz((p[0]+math.sin(a)*offset,p[1],p[2]+math.cos(a)*offset)))
            ob.rotation_euler.z=-a
    for i in range(32):
        a=i*TAU/32
        ell('crown','Crown bead','Gold',(math.sin(a)*.338,1.531,math.cos(a)*.338),(.006,.006,.006),6,4)


def clothes():
    loft('torso','Velvet doublet','Robe',[(.49,.251,.247),(.57,.287,.275),(.78,.284,.279),(.91,.276,.272),(1.02,.226,.22),(1.09,.155,.15)],wave=.004)
    loft('torso','Gold waist sash','Gold',[(.535,.308,.300),(.595,.308,.300)],wave=.002)
    # Raised piping either side of the front opening.
    for sx in [-1,1]: tube('torso','Front gold braid','Gold',[(sx*.045,.6,.285),(sx*.045,.82,.288),(sx*.035,.95,.265)],.008)
    for y in [.65,.73,.81]: ell('torso','Doublet button','Gold',(0,y,.291),(.012,.012,.008),8,6)
    tube('torso','Belt buckle','Gold', [(-.052,.527,.317),(.052,.527,.317),(.052,.602,.317),(-.052,.602,.317)],.012,closed=True)
    ell('torso','Buckle ruby','Ruby__no_outline',(0,.565,.333),(.029,.026,.017),8,6)
    loft('skirt','Pleated robe','Robe',[(.565,.282,.273),(.46,.294,.282),(.31,.324,.307),(.17,.35,.329)],wave=.014)
    ring('skirt','Robe fur hem','Fur',.178,.347,.033,.95)
    for sx in [-1,1]:
        tube('skirt','Front ermine','Fur',[(sx*.036,.55,.29),(sx*.041,.36,.323),(sx*.047,.18,.356)],.025,8)
        tube('skirt','Skirt gold edge','Gold',[(sx*.073,.54,.297),(sx*.078,.35,.327),(sx*.085,.19,.355)],.007)
    for part,x in [('sleeve_right',-.33),('sleeve_left',.33)]:
        ell(part,'Puffed velvet sleeve','Velvet',(x,.748,0),(.104,.215,.105),12,10)
        for y in [.62,.64]:
            ring(part,'Embroidered cuff','Gold',y,.093,.01,1,x)
        ring(part,'Ermine cuff','Fur',.59,.091,.02,1,x)
    # The shoulder mantle is one scalloped volume, no floating necklace of balls.
    rows=[(1.112,.185,.165),(1.09,.25,.217),(1.033,.332,.271),(.957,.396,.30),(.925,.40,.295),(.905,.379,.273),(.916,.355,.260),(.94,.333,.251),(1.025,.235,.195),(1.112,.185,.165)]
    loft('collar','Sculpted ermine mantle','Fur',rows,wave=.007)
    for i in range(15):
        a=i*TAU/15
        r=.373; z=.291
        p=(math.sin(a)*r,.963+(.012 if i%2 else 0),math.cos(a)*z)
        tube('collar','Ermine tail','Ink__no_outline',[p,(p[0]*1.024,p[1]-.023,p[2]*1.04),(p[0]*1.045,p[1]-.047,p[2]*1.045)],[.008,.012,.003],5)
    # Gold clasp and short linked chain at the front.
    for x in [-.11,.11]: ell('collar','Mantle clasp','Gold',(x,.977,.294),(.032,.033,.015),10,6)
    tube('collar','Mantle chain','Gold',[(-.105,.973,.308),(-.06,.94,.319),(0,.93,.329),(.06,.94,.319),(.105,.973,.308)],.008)


def cape():
    rows,cols=14,32
    def point(t,u):
        a=math.pi+u*1.30
        r=.265+(.57-.265)*(1-(1-t)**2)
        fold=.036*math.cos(u*math.pi*5)*(t**.7)
        return (math.sin(a)*(r+fold),1.015-.935*t,math.cos(a)*(r+fold)-.05-.04*t)
    vs=[point(i/rows,j/cols*2-1) for i in range(rows+1) for j in range(cols+1)]
    fs=[]
    for i in range(rows):
        for j in range(cols):
            a=i*(cols+1)+j; fs.append((a,a+1,a+cols+2,a+cols+1))
    ob=add('cape','Folded red cape','Velvet',vs,fs)
    ob.data.materials.append(mat('Lining__no_outline'))
    solid=ob.modifiers.new('Cloth thickness','SOLIDIFY');solid.thickness=.012;solid.material_offset=1
    ao.apply_modifier(ob,solid.name)
    border=[point(i/rows,-1) for i in range(rows+1)]+[point(1,j/cols*2-1) for j in range(1,cols+1)]+[point(i/rows,1) for i in range(rows-1,-1,-1)]
    tube('cape','Ermine cape border','FurDetail__no_outline',border,.027,7)
    for j in range(1,16):
        p=point(1,j/16*2-1)
        tube('cape','Border ermine tail','Ink__no_outline',[(p[0],p[1]+.015,p[2]-.025),(p[0]+.004,p[1]-.008,p[2]-.03),(p[0]+.009,p[1]-.024,p[2]-.032)],[.006,.009,.002],5)
    # Back crest follows the cloth surface rather than floating off its slope.
    def crest(x, y):
        t=(1.015-y)/.935
        r=.265+.305*(1-(1-t)**2)
        u=-math.asin(x/r)/1.30
        p=point(t,u)
        return (p[0],p[1],p[2]-.009)
    for sx in [-1,1]:
        tube('cape','Royal back embroidery','Gold',[crest(0,.70),crest(sx*.035,.76),crest(sx*.067,.80),crest(sx*.05,.83)],.009)
    tube('cape','Royal back embroidery','Gold',[crest(0,.69),crest(0,.82),crest(0,.875)],[.009,.013,.002])


def face_and_scepter():
    build_king_face.build(sys.modules[__name__])
    x,z=-.33,.087
    tube('scepter','Gold sceptre shaft','Gold',[(x,.325,z),(x,1.035,z)],[.019,.015],10)
    for y in [.34,.76,.91,1.015]:
        ob=ell('scepter','Sceptre collar','Gold',(x,y,z),(.029,.012,.029),10,6)
    ell('scepter','Sceptre orb','Sapphire__no_outline',(x,1.085,z),(.071,.071,.071),12,8)
    # Orb's gold equator and meridian.
    tube('scepter','Orb gold band','Gold',[(x+.073*math.cos(a),1.085,z+.073*math.sin(a)) for a in [j*TAU/24 for j in range(24)]],.006,closed=True)
    tube('scepter','Orb gold arch','Gold',[(x,1.085+.073*math.sin(a),z+.073*math.cos(a)) for a in [j*math.pi/16 for j in range(17)]],.006)
    tube('scepter','Orb cross','Gold',[(x,1.153,z),(x,1.244,z)],.012,6)
    tube('scepter','Orb crossbar','Gold',[(x-.032,1.211,z),(x+.032,1.211,z)],.012,6)
    # Curled fingers wrap the forward side of the shaft, coloured from the live skin material.
    for y in [.49,.514,.538]:
        tube('scepter','Wrapped fingers','Skin__no_outline',[(x-.047,y,.03),(x-.032,y,.093),(x+.005,y,.114),(x+.034,y,.086)],[.014,.014,.014,.010],7)


def build():
    ao.clear(); PARTS.clear()
    crown(); clothes(); cape(); face_and_scepter()
    for name,objects in PARTS.items():
        if name == 'face':
            build_king_face.group(sys.modules[__name__], objects)
            continue
        ob=ao.join(objects[0],objects[1:]);ob.name=name
        ao.set_origin(ob,xyz(PIVOTS[name]))
        for p in ob.data.polygons: p.use_smooth=False
    # Uniformly enlarge the original crown and lift it around the fixed rig pivot.
    # Bake into vertices: the runtime attaches this part at its original head pivot.
    for vertex in bpy.data.objects['crown'].data.vertices:
        vertex.co *= 1.2
        vertex.co.z += .12
    tris=sum(ao.tris(o) for o in bpy.data.objects if o.type=='MESH')
    if tris>23000: raise RuntimeError(f'King budget exceeded: {tris}')
    path=ao.export('king-regalia')
    print(f'KING: {tris} triangles, {os.path.getsize(path)} bytes, {path}')


def preview():
    bpy.context.scene.view_settings.view_transform = 'Standard'
    # Body-only preview. The actual portrait head is already in the export.
    for sx in [-1,1]:
        ell('preview','Hand','Skin__no_outline',(sx*.33,.52,0),(.085,.085,.085),12,8)
        ell('preview','Boot','Ink__no_outline',(sx*.12,.09,.032),(.102,.095,.13),12,8)
    laugh = '--laugh-eyes' in ao.args()
    for ob in bpy.data.objects:
        if ob.name.startswith('Round eye'): ob.hide_render = laugh
        if ob.name.startswith('Laugh eye'): ob.hide_render = not laugh
        if ob.name == 'Mouth': ob.data.shape_keys.key_blocks['laugh'].value = 1 if laugh else 0
    for view, direction in [('front',(0,-1,.10)), ('left',(-1,0,.10)),
                            ('right',(1,0,.10)), ('back',(0,1,.10)),
                            ('rear-three-quarter',(.8,1,.12)), ('three-quarter',(.8,-1,.16))]:
        ao.shoot('king-'+view,direction,target=(0,0,1.05),dist=3.9,res=(960,1100))
    # A stepped pose for distant silhouette review; browser evidence uses live walking.
    for name,angle in [('sleeve_right',-.3),('sleeve_left',.3),('cape',-.1)]:
        bpy.data.objects[name].rotation_euler.x=angle
    ao.shoot('king-walk',(.55,-1,.20),target=(0,0,.93),dist=5.8,res=(1200,900))


if __name__=='__main__':
    build()
    if '--shots' in ao.args(): preview()
