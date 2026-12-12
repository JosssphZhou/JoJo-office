"""Continuous silhouettes and vertex-painted silver tabby for 卡皮. All helpers belong to this cat only."""
import math
import bpy
import bmesh
from mathutils import Vector
import aokit as ao
from cat_breeds import HEAD, HEAD_RADIUS, TAIL_LENGTH, TAIL_BONES, COLORS, TABBY, WHITE, SHADE, head_point, head_bone

PARTS = []

def clamp(x):
    return max(0.0, min(1.0, x))

def smooth(x):
    x = clamp(x)
    return x * x * (3 - 2 * x)

def mix(a, b, t):
    return tuple(x * (1-t) + y*t for x, y in zip(a, b))

def mat(name):
    m = ao.material(name, COLORS[name])
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = m.diffuse_color
    bsdf.inputs['Roughness'].default_value = .82
    if name == 'Coat' and not m.node_tree.nodes.get('CoatColor'):
        node = m.node_tree.nodes.new('ShaderNodeVertexColor')
        node.name = 'CoatColor'
        node.layer_name = 'CoatColor'
        m.node_tree.links.new(node.outputs['Color'], bsdf.inputs['Base Color'])
    return m

def finish(ob, material, weights, color=None):
    ob.data.materials.clear()
    ob.data.materials.append(mat(material))
    groups = {}
    for v in ob.data.vertices:
        for name, w in weights(v.co).items():
            if w > 0.00001:
                g = groups.setdefault(name, ob.vertex_groups.get(name) or ob.vertex_groups.new(name=name))
                g.add([v.index], w, 'REPLACE')
    # Keep a consistent colour attribute while joining the facial parts and coat.
    attr = ob.data.color_attributes.new(name='CoatColor', type='FLOAT_COLOR', domain='CORNER')
    ob.data.color_attributes.active_color_index = 0
    ob.data.color_attributes.render_color_index = 0
    fixed = tuple(mat(material).diffuse_color)
    for loop in ob.data.loops:
        v = ob.data.vertices[loop.vertex_index]
        rgb = color(v.co) if color else None
        attr.data[loop.index].color = tuple(ao._linear(c) for c in rgb) + (1,) if rgb else fixed
    for p in ob.data.polygons:
        p.use_smooth = True
    PARTS.append(ob)
    return ob

def rigid(name):
    return lambda p: {name: 1}

def surface(name, points, faces, material, weights, color=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    bm = bmesh.new(); bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces)); bm.to_mesh(mesh); bm.free()
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(ob)
    return finish(ob, material, weights, color)

def sphere(name, center, radii, material, bone, color=None, segs=24, rings=16):
    bm = bmesh.new()
    ao.ellipsoid(bm, center, radii, segs=segs, rings=rings)
    ob = ao.mesh_object(name, bm)
    return finish(ob, material, rigid(bone), color)

def coat(p):
    # Silver back with black stripes; white throat, underside and socks.
    upper=smooth((p.z-.17)/.10)
    bib=smooth((-.10-p.y)/.18)*smooth((.18-abs(p.x))/.14)
    white=max(bib,1-upper)
    base=mix(TABBY,WHITE,white)
    stripe=smooth((math.cos(76*p.y+3*abs(p.x)+.7*math.sin(14*p.z))-.68)/.12)
    return mix(base,SHADE,stripe*upper*(1-bib))

# Fine face lines, one vertex wide: each runs along edges of the fused skin through these vertices
# (x, z before head scaling), so a vertex on a line is black and its neighbours, about 13 mm away,
# stay light. The points are the skin's vertices as the Windows build remeshes it (blender/README.md);
# another remesh moves them and the lines fall apart into dots.
M_LINES=[(-.0883,.5389),(-.0743,.5478),(-.0668,.5699),(-.0533,.5878),(-.0423,.5781),(-.0358,.5707),
         (-.0246,.5632),(-.0117,.5542),(.0012,.5435),(.0141,.5559),(.0261,.5685),(.0372,.5804),
         (.0475,.5908),(.0624,.5799),(.0762,.567),(.0785,.5408)]
# From each eye's outer corner, out and up.
EYE_LINES=[[(-.1225,.4701),(-.1333,.4836),(-.1428,.4962),(-.162,.4949)],
           [(.1234,.4596),(.1349,.473),(.1437,.4867),(.1631,.4864)]]
LINE_WIDTH=.006

def line_distance(x,z,path):
    distance=1.0
    for (ax,az),(bx,bz) in zip(path,path[1:]):
        dx,dz=bx-ax,bz-az
        t=clamp(((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz))
        distance=min(distance,math.hypot(x-ax-t*dx,z-az-t*dz))
    return distance

def head_color(p):
    crown=smooth((p.z-.43)/.16)
    muzzle=1-smooth((p.z-.423)/.055)
    base=mix(TABBY,WHITE,muzzle)
    # Crown stripes stay on top and behind; in front, round the eyes and on the brow, only the fine lines.
    front=smooth((-.24-p.y)/.055)
    stripe=smooth((math.cos(108*p.x+6*p.z)-.82)/.08)*crown
    line=max(clamp(1-line_distance(p.x,p.z,path)/LINE_WIDTH) for path in [M_LINES]+EYE_LINES)
    # The muzzle stays white, but an eye line is black right from the corner of the eye.
    marking=max(stripe*(1-front)*(1-muzzle),line*front)
    return mix(base,SHADE,marking)

def spheroid(name, center, radius, material, weights, color, head=False, n=48, m=28):
    points, faces = [], []
    for j in range(m+1):
        lat = -math.pi/2 + math.pi*j/m
        z = math.sin(lat)
        r = max(.00005, math.cos(lat))
        # Cheek fullness is part of the surface, not spheres stuck on a face.
        cheek = 1 + (.095*math.exp(-((z+.35)/.32)**2) if head else 0)
        for i in range(n):
            a = 2*math.pi*i/n
            x = r*math.cos(a)
            y = r*math.sin(a)
            if head:
                # A soft squared oval allows both eyes to face forward.
                y = math.copysign(abs(y)**.83, y)
                edge = .009*math.sin(7*a)**2*math.exp(-((z+.32)/.35)**2)
            else:
                edge = .004*math.sin(9*a)**2*(1-z*z)
            points.append((center[0] + x*(radius[0]*cheek+edge), center[1] + y*radius[1], center[2]+z*radius[2]))
    for j in range(m):
        for i in range(n):
            k=j*n+i; q=j*n+(i+1)%n
            faces.append((k,q,q+n,k+n))
    faces.extend([tuple(range(n-1,-1,-1)),tuple(m*n+i for i in range(n))])
    return surface(name, points, faces, material, weights, color)

def head_front(x,z):
    nx=x/HEAD_RADIUS[0]
    nz=(z-HEAD[2])/HEAD_RADIUS[2]
    return HEAD[1]-HEAD_RADIUS[1]*max(.025,1-nx*nx-nz*nz)**.415

def tube(name, path, radii, material, bone, color=None, sides=8):
    pts, faces=[],[]
    for i,p in enumerate(path):
        tangent=Vector(path[min(i+1,len(path)-1)])-Vector(path[max(0,i-1)])
        tangent.normalize()
        axis=Vector((0,0,1)) if abs(tangent.z)<.9 else Vector((1,0,0))
        u=tangent.cross(axis).normalized(); v=tangent.cross(u).normalized()
        for j in range(sides):
            a=2*math.pi*j/sides
            pts.append(Vector(p)+radii[i]*(u*math.cos(a)+v*math.sin(a)))
    for i in range(len(path)-1):
        for j in range(sides):
            a=i*sides+j;b=i*sides+(j+1)%sides
            faces.append((a,b,b+sides,a+sides))
    faces.extend([tuple(range(sides-1,-1,-1)),tuple((len(path)-1)*sides+j for j in range(sides))])
    return surface(name,pts,faces,material,bone if callable(bone) else rigid(bone),color)

def face():
    for sx,s in ((1,'L'),(-1,'R')):
        ex=sx*.077; ez=.454; ey=head_front(ex,ez)-.002
        # Shallow eye lens on the face, with a softly shaded green iris.
        sphere('eye_'+s,(ex,ey,ez),(.046,.011,.053),'Ink','eye_'+s,segs=20)
        sphere('iris_'+s,(ex,ey-.005,ez+.001),(.041,.010,.048),'Eye','eye_'+s,segs=20)
        sphere('pupil_'+s,(ex,ey-.0135,ez+.003),(.020,.005,.034),'Ink','eye_'+s,segs=18,rings=12)
        sphere('shine_'+s,(ex-.012,ey-.017,ez+.022),(.009,.004,.010),'Shine','eye_'+s,segs=12,rings=8)
        sphere('shine_small_'+s,(ex+.014,ey-.016,ez-.013),(.0035,.002,.004),'Shine','eye_'+s,segs=10,rings=6)
        # Sleeping eye is only a fine curve on the head, no lid bulb or eye bag.
        path=[]
        for i in range(17):
            t=-1+2*i/16; x=ex+.037*t; z=ez-.012+.012*t*t
            path.append((x,head_front(x,z)-.003,z))
        tube('closed_eye_'+s,path,[.0022]*17,'Ink','lid_'+s,sides=6)
        # Two understated whiskers per cheek, tapered like hairs.
        for row in range(2):
            path=[]
            for i in range(9):
                t=i/8;x=sx*(.105+.091*t);z=.399+row*.017+.008*math.sin(t*math.pi)
                path.append((x,-.353+.018*t,z))
            tube('whisker_'+s+str(row),path,[.0013*(1-.85*i/8) for i in range(9)],'Shine','head',sides=5)
    # Rounded triangular pink nose, small compared with the eyes.
    verts=[(-.018,-.387,.414),(.018,-.387,.414),(0,-.394,.400),(0,-.378,.411)]
    ob=surface('nose',verts,[(0,2,1),(0,1,3),(1,2,3),(2,0,3)],'Nose',rigid('head'))
    bevel=ob.modifiers.new('Soft nose corners','BEVEL');bevel.width=.003;bevel.segments=3
    ao.apply_modifier(ob,bevel.name)
    for sx in (-1,1):
        path=[]
        for i in range(13):
            t=i/12;x=sx*.026*t;z=.396-.013*math.sin(t*math.pi)
            path.append((x,head_front(x,z)-.012,z))
        tube('smile',path,[.0018]*13,'Ink','head',sides=6)

def ear(sx,s):
    # Triangular shell with a rounded rim.
    outline=[(.065,-.20,.548),(.163,-.16,.700),(.193,-.13,.546)]
    pts=[(sx*x,y-.023,z) for x,y,z in outline]+[(sx*x,y+.026,z) for x,y,z in outline]
    faces=[(0,1,2),(5,4,3),(0,3,4,1),(1,4,5,2),(2,5,3,0)]
    if sx<0: faces=[tuple(reversed(f)) for f in faces]
    ob=surface('ear_'+s,pts,faces,'Coat',rigid('ear_'+s),head_color)
    bevel=ob.modifiers.new('Rounded ear rim','BEVEL');bevel.width=.013;bevel.segments=3
    ao.apply_modifier(ob,bevel.name)
    # Material and colour attributes interpolate through bevels.
    inset=[(sx*.102,-.230,.57),(sx*.161,-.185,.67),(sx*.170,-.172,.567)]
    surface('pinna_'+s,inset,[(0,1,2) if sx>0 else (2,1,0)],'Pink',rigid('ear_'+s))
    for j in range(5):
        a=(sx*(.153+j*.004),-.163,.682)
        b=(sx*(.154+j*.007),-.16,.749-abs(j-2)*.011)
        tube('ear_tuft_'+s+str(j),[a,b],[.0065,.0005],'Coat','ear_tip_'+s,lambda p:SHADE,sides=6)
    # A small white fold of long inner-ear fur.
    for j in range(2):
        tube('ear_fluff_'+s+str(j),[(sx*(.115+.019*j),-.229,.568),(sx*(.132+.018*j),-.218,.597)], [.012,.0008],'Coat','ear_'+s,lambda p:WHITE,sides=7)

def mane():
    # Overlapping tapered locks emerge from inside the chest and cheek skin.
    # Keep the base hidden so this reads as a ruff rather than attached beads.
    # Three broad, drooping locks with rounded ends. Their roots overlap
    # inside the chest instead of forming an evenly spaced sawtooth collar.
    for x,length in [(-.086,.118),(0,.148),(.086,.108)]:
        path=[];radii=[]
        for i in range(9):
            t=i/8
            path.append((x*(1+.20*t),-.257-.066*math.sin(t*math.pi*.72),.388-length*t))
            radii.append(.052*math.sqrt(max(.006,1-t*t))*(1-.20*t))
        tube('chest_ruff',path,radii,'Coat','chest',lambda p:WHITE,sides=12)
    for sx,side in ((1,'L'),(-1,'R')):
        for i in range(3):
            z=.435-i*.026
            tube('cheek_ruff',[(sx*.145,-.21,z),(sx*.19,-.22,z-.012),
                 (sx*(.229-i*.005),-.20,z-.047)],
                 [.023,.027,.0008],'Coat','head',head_color,sides=7)


def build():
    PARTS.clear()
    def torso_weights(p):
        front=smooth((.12-p.y)/.34)
        return {'hips':1-front,'chest':front}
    # One lofted pear-shaped torso, no stacked ellipsoids or visible waist.
    profile=[(.100,.02,.025,.04),(.120,.025,.135,.20),(.17,.01,.180,.250),
             (.24,.005,.200,.265),(.30,-.02,.207,.245),(.365,-.08,.205,.198),
             (.405,-.145,.192,.161),(.447,-.17,.13,.115),(.465,-.17,.005,.005)]
    points,faces=[],[];n=48;m=42
    from cat_motion import catmull
    # Interpolate each of the four profile components with the same cubic basis.
    for j in range(m+1):
        t=j/m
        z,y,rx=catmull([p[:3] for p in profile],t)
        ry=catmull([(p[3],0,0) for p in profile],t).x
        for i in range(n):
            a=2*math.pi*i/n
            fluff=1+.020*math.sin(a*9)**2*math.exp(-((z-.34)/.11)**2)
            points.append((rx*math.cos(a)*fluff,y+ry*math.sin(a),z))
    for j in range(m):
        for i in range(n):
            k=j*n+i;q=j*n+(i+1)%n;faces.append((k,q,q+n,k+n))
    faces.extend([tuple(range(n-1,-1,-1)),tuple(m*n+i for i in range(n))])
    body=surface('Cat',points,faces,'Coat',torso_weights,coat)
    spheroid('head',HEAD,HEAD_RADIUS,'Coat',rigid('head'),head_color,head=True,n=40,m=24)
    for sx,s in ((1,'L'),(-1,'R')):
        for kind,y in (('front',-.185),('back',.19)):
            sphere(kind+'_leg_'+s,(sx*.135,y,.130),(.057,.059,.125),'Coat',kind+'_upper_'+s,coat,segs=16,rings=10)
            sphere(kind+'_paw_'+s,(sx*.123,y-.023,.036),(.064,.080,.035),'Coat',kind+'_paw_'+s,lambda p:WHITE,segs=18,rings=10)
    # Fuse only the soft skin; preserve facial lenses and ear shells separately.
    source=ao.join(body,PARTS[1:])
    ao.fuse(source,voxel=.005,smooth=6,quads=2800)
    source.vertex_groups.clear()
    for attr in list(source.data.color_attributes):
        source.data.color_attributes.remove(attr)
    def fused_weights(p):
        # Continuous fields across the fused neck and shoulders avoid seams when
        # the independent head/limb bones move (their hierarchy stays unchanged).
        head=smooth((p.z-.30)/.12)*smooth((.02-p.y)/.16)
        side='L' if p.x>0 else 'R'
        kind,y=('front',-.185) if p.y<0 else ('back',.19)
        leg=smooth((.25-p.z)/.12)*smooth((abs(p.x)-.015)/.035)
        shoulder=smooth((p.z-.08)/.13)
        leg*=(1-shoulder+shoulder*math.exp(-((p.y-y)/.11)**4))*(1-head)
        paw=smooth((.064-p.z)/.028)
        upper=smooth((p.z-.09)/.10)
        weights={name:value*(1-head-leg) for name,value in torso_weights(p).items()}
        weights.update({'head':head,kind+'_upper_'+side:leg*upper,
                        kind+'_lower_'+side:leg*(1-upper)*(1-paw),
                        kind+'_paw_'+side:leg*(1-upper)*paw})
        return weights
    def fused_color(p):
        head=fused_weights(p).get('head',0)
        return mix(coat(p),head_color(p),head)
    PARTS.clear()
    body=finish(source,'Coat',fused_weights,fused_color)
    for sx,s in ((1,'L'),(-1,'R')):
        ear(sx,s)
    mane()
    face()
    # A long plume with many rings and blended joint weights, so it can curl over the nose.
    def tail_radius(t):
        return (.04+.10*math.sin(math.pi*t)**.9)*smooth((1-t)/.23)+.002
    points,faces=[],[];n=40;sides=12
    for i in range(n+1):
        t=i/n;r=tail_radius(t)
        for j in range(sides):
            a=2*math.pi*j/sides
            points.append((r*math.cos(a),.24+t*(TAIL_LENGTH+.06),.19+.72*r*math.sin(a)))
    for i in range(n):
        for j in range(sides):
            k=i*sides+j;q=i*sides+(j+1)%sides
            faces.append((k,q,q+sides,k+sides))
    faces.extend([tuple(range(sides-1,-1,-1)),tuple(n*sides+j for j in range(sides))])
    def tw(p):
        u=clamp((p.y-.24)/(TAIL_LENGTH+.06))*(TAIL_BONES-1);i=min(TAIL_BONES-2,int(u));f=u-i
        return {f'tail_{i+1}':1-f,f'tail_{i+2}':f}
    def tc(p):
        t=clamp((p.y-.24)/(TAIL_LENGTH+.06))
        # Align ten narrow rings with the existing forty longitudinal segments.
        stripe=smooth((math.cos(t*math.pi*20)-.55)/.25)
        return mix(TABBY,SHADE,max(stripe,smooth((t-.98)/.02)))
    surface('tail',points,faces,'Coat',tw,tc)
    # A sparse outer layer of tapered locks breaks up the tubular silhouette.
    # Every point receives the same twelve-joint interpolation as the core.
    for ring in range(6):
        t=.16+ring*.12
        for j in range(4):
            a=2*math.pi*(j+(ring%2)*.5)/4
            path=[]
            for dt,extra in [(0,-.030),(.025,-.018),(.045,-.006),(.060,.002),(.070,.003)]:
                u=min(.96,t+dt);r=tail_radius(u)+extra
                path.append((r*math.cos(a),.24+u*(TAIL_LENGTH+.06),.19+.72*r*math.sin(a)))
            tube('tail_lock',path,[.022,.020,.015,.009,.004],'Coat',tw,tc,sides=7)

    # Scale face, ear shells and their supporting skin together; blend through
    # the neck using its existing head weight instead of opening a new seam.
    for ob in PARTS:
        groups={g.index:g.name for g in ob.vertex_groups}
        for vertex in ob.data.vertices:
            influence=sum(g.weight for g in vertex.groups if head_bone(groups[g.group]))
            if influence:
                vertex.co=vertex.co.lerp(Vector(head_point(vertex.co)),influence)
    return body, PARTS[1:]
