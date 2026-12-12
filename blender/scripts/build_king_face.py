"""Round toy head for the king; metres/+Z forward, blink is a GLB shape key.

Round eyes have blink/surprise/sleepy keys; Mouth has laugh/surprise/flat keys.
--laugh-eyes previews the crescent expression and open mouth.
"""
import math
import bpy
import build_king_scalp


# Cheek and chin radii, shared by the head and the painted features on its surface.
PROFILE = [
    (1.015, .025, .030), (1.040, .142, .129), (1.090, .244, .211),
    (1.170, .329, .276), (1.270, .377, .315), (1.390, .390, .333),
    (1.510, .377, .327), (1.630, .323, .285), (1.730, .233, .212),
    (1.795, .115, .109), (1.815, .002, .002),
]


def surface(x, y):
    for (a, rx, rz), (b, sx, sz) in zip(PROFILE, PROFILE[1:]):
        if a <= y <= b:
            t = (y-a)/(b-a)
            r, d = rx+(sx-rx)*t, rz+(sz-rz)*t
            return d*math.sqrt(max(.01, 1-(x/r)**2))
    raise ValueError(f'Face feature outside head: {x}, {y}')


def build(k):
    k.COLORS.update({
        'PortraitSkin__no_outline': '#ffe1ce',
        'PortraitHair__no_outline': '#18191f',
        'EyeInk__no_outline': '#30282b',
        'EyeGlint__no_outline': '#fff9ef',
        'Smile__no_outline': '#704b48',
        'Blush__no_outline': '#f2b6ad',
    })
    skin, hair = 'PortraitSkin__no_outline', 'PortraitHair__no_outline'
    head = k.loft('face', 'Round chibi head', skin, PROFILE, segments=40)
    build_king_scalp.paint(k, head)
    k.ell('face', 'Short neck', skin, (0, 1.045, -.025), (.092, .10, .093), 16, 10)
    for sx in [-1, 1]:
        k.ell('face', 'Small round ear', skin, (sx*.416, 1.438, -.065), (.052, .050, .038), 12, 8)
    # Keep the existing crown and fringe; clip only the hanging sides/back.
    def crop(vs, fs):
        vertices, faces = [], []
        indices = {}
        for face in fs:
            polygon = [vs[i] for i in face]
            clipped = []
            for p, q in zip(polygon, polygon[1:]+polygon[:1]):
                if p[1] >= 1.575:
                    clipped.append(p)
                if (p[1] >= 1.575) != (q[1] >= 1.575):
                    t = (1.575-p[1])/(q[1]-p[1])
                    clipped.append(tuple(p[j]+t*(q[j]-p[j]) for j in range(3)))
            if len(clipped) >= 3:
                face = []
                for point in clipped:
                    key = tuple(round(v, 10) for v in point)
                    if key not in indices:
                        indices[key] = len(vertices)
                        vertices.append(point)
                    face.append(indices[key])
                faces.append(tuple(face))
        return vertices, faces
    def hair_point(a, y, lift=0):
        yy=max(PROFILE[0][0], min(y, 1.794))
        for (lo, rx, rz), (hi, sx, sz) in zip(PROFILE, PROFILE[1:]):
            if lo <= yy <= hi:
                t=(yy-lo)/(hi-lo)
                fullness=.012+.012*max(0,min(1,(y-1.48)/.25))
                r=rx+(sx-rx)*t+fullness+lift
                d=rz+(sz-rz)*t+fullness+lift
                return (r*math.sin(a), y, d*math.cos(a))
        raise ValueError(y)
    def hem(a):
        side=abs((a+math.pi)%math.tau-math.pi)
        contour=[(0,1.665),(.85,1.63),(1.48,1.515),(1.78,1.505),
                 (2.15,1.325),(2.6,1.10),(math.pi,1.06)]
        for (lo,y0),(hi,y1) in zip(contour,contour[1:]):
            if lo <= side <= hi:
                t=(side-lo)/(hi-lo)
                return y0+(y1-y0)*(t*t*(3-2*t))
        return 1.06
    vs, fs = [], []
    n, rows = 48, 15
    for j in range(rows+1):
        t=j/rows
        for i in range(n):
            a=i*math.tau/n
            y=1.794+(hem(a)-1.794)*t
            vs.append(hair_point(a,y))
    for j in range(rows):
        for i in range(n):
            a=j*n+i; b=j*n+(i+1)%n
            fs.append((a,b,b+n,a+n))
    vs, fs = crop(vs, fs)
    k.add('face', 'Upper hair shell', hair, vs, fs)
    # Preserve the upper portions of the existing staggered tufts.
    locks=[]
    for i in range(15):
        a=.78+i*(math.tau-1.56)/14
        start=1.72-.026*(i%3)
        end=max(hem(a)+.008,1.455+.022*(i%3))
        locks.append((a,start,end,.135,.019))
    for i,(a,start,end,span,bulge) in enumerate(locks):
        verts=[]; faces=[]
        for row in range(6):
            t=row/5
            y=start+(end-start)*t
            width=span*(1-.94*t**3)
            center=a+(.11 if a<math.pi else -.11)*t
            for u in [-1,0,1]:
                verts.append(hair_point(center+u*width,y,.002+bulge*(1-abs(u))*math.sin(t*math.pi)))
        for row in range(5):
            for c in range(2):
                q=row*3+c; faces.append((q,q+1,q+4,q+3))
        verts, faces = crop(verts, faces)
        k.add('face', 'Cropped tuft %02d'%i, hair, verts, faces)
    for i, (x, tip, end) in enumerate([
        (-.318, -.329, 1.520), (-.235, -.281, 1.495),
        (-.140, -.197, 1.524), (-.047, -.111, 1.505),
        (.050, -.012, 1.529), (.149, .087, 1.545),
        (.243, .195, 1.530), (.318, .327, 1.525)]):
        verts=[]
        width=.09 if i in (0,7) else .135
        for row in range(6):
            t=row/5
            root_y=1.78-.15*(x/.4)**2
            y=root_y+(end-root_y)*t
            cx=x+(tip-x)*t*t
            w=width*(1-.82*t**4)
            for u in [-1,0,1]:
                xx=cx+u*w*.5
                zz=.347*math.sqrt(max(.08,1-(xx/.415)**2))
                zz+=.021+.012*math.sin(t*math.pi)-.008*abs(u)-.065*(1-t)**2
                verts.append((xx,y,zz))
        faces=[]
        for row in range(5):
            for c in range(2):
                a=row*3+c; faces.append((a,a+1,a+4,a+3))
        ob=k.add('face','Swept fringe %02d'%i, hair, verts, faces)
        mod=ob.modifiers.new('Lock thickness','SOLIDIFY'); mod.thickness=.018
        k.ao.apply_modifier(ob,mod.name)
    for sx in [-1,1]:
        x, y = sx*.145, 1.431
        for style in ['Round', 'Laugh']:
            start=len(k.PARTS['face'])
            if style == 'Round':
                k.ell('face','Round ink eye','EyeInk__no_outline',(x,y,0),(.032,.041,.009),16,10)
                k.ell('face','Eye highlight','EyeGlint__no_outline',(x-.010,y+.015,.010),(.009,.011,.003),10,6)
                for piece in k.PARTS['face'][start:]:
                    for vertex in piece.data.vertices:
                        vertex.co.y -= surface(vertex.co.x,vertex.co.z)+.004
            else:
                pts=[]
                for i in range(17):
                    u=i/8-1
                    xx=x+u*.057; yy=y+.034*(1-u*u)
                    pts.append((xx,yy,surface(xx,yy)+.008))
                k.tube('face','Crescent smile eye','EyeInk__no_outline',pts,
                       [.004+.004*math.sin(i*math.pi/16)**.4 for i in range(17)],8)
            pieces=k.PARTS['face'][start:]
            eye=k.ao.join(pieces[0],pieces[1:]); eye.name=style+' eye '+('L' if sx<0 else 'R')
            eye.data.name=eye.name
            k.PARTS['face'][start:]=[eye]
            eye.shape_key_add(name='Basis')
            key=eye.shape_key_add(name='blink');key.value=0
            eye.active_shape_key_index=0
            for v in key.data:
                old_surface=surface(v.co.x,v.co.z)
                v.co.z=y+(v.co.z-y)*.13
                v.co.y += old_surface-surface(v.co.x,v.co.z)
            if style == 'Round':
                for expression in ['surprise', 'sleepy']:
                    key=eye.shape_key_add(name=expression, from_mix=False); key.value=0
                    for v in key.data:
                        old_surface=surface(v.co.x,v.co.z)
                        if expression == 'surprise':
                            v.co.x=x+(v.co.x-x)*1.3
                            v.co.z=y+(v.co.z-y)*1.3
                        else:
                            # The upper lid covers the top half, leaving the lower arc.
                            v.co.z=min(y,v.co.z)
                        v.co.y += old_surface-surface(v.co.x,v.co.z)
        # Flush, pale cheek paint instead of raised cheek discs.
        verts=[(sx*.256,1.321,surface(sx*.256,1.321)+.003)]
        for i in range(32):
            a=i*math.tau/32
            xx=sx*.256+.057*math.cos(a); yy=1.321+.025*math.sin(a)
            verts.append((xx,yy,surface(xx,yy)+.003))
        k.add('face','Soft blush','Blush__no_outline',verts,
              [(0,i+1,(i+1)%32+1) for i in range(32)])
    # A tiny ink smile: no nose bridge, nostrils, lip volume or lip colour.
    pts=[]
    for i in range(17):
        u=i/8-1; x=u*.051; y=1.238+.021*u*u
        pts.append((x,y,surface(x,y)+.006))
    mouth=k.tube('face','Mouth','Smile__no_outline',pts,
           [.003+.0025*math.sin(i*math.pi/16) for i in range(17)],8)
    mouth.shape_key_add(name='Basis')
    # Reuse the original 17 x 8 tube vertices, preserving smile's exact geometry.
    # Each open mouth is a closed, shallow ribbon with a rounded silhouette.
    for expression in ['laugh', 'surprise', 'flat']:
        key=mouth.shape_key_add(name=expression, from_mix=False); key.value=0
        for i in range(17):
            u=i/8-1
            for j in range(8):
                v=key.data[i*8+j]
                if expression == 'flat':
                    old_surface=surface(v.co.x,v.co.z)
                    v.co.z -= .021*u*u-.010
                    v.co.y += old_surface-surface(v.co.x,v.co.z)
                    continue
                a=j*math.tau/8
                radius=math.sqrt(max(0,1-u*u))
                x=u*(.055 if expression == 'laugh' else .024)
                if expression == 'laugh':
                    y=1.257-.052*radius*(1+math.cos(a))*.5
                else:
                    y=1.246+.030*radius*math.cos(a)
                v.co=k.xyz((x,y,surface(x,y)+.008+.002*math.sin(a)))



def group(k, objects):
    """Keep eye and mouth morph targets separate from the static head mesh."""
    static=[o for o in objects if o.data.shape_keys is None]
    animated=[o for o in objects if o.data.shape_keys is not None]
    head=k.ao.join(static[0],static[1:]); head.name='Chibi head and hair'
    for ob in [head]+animated:
        for polygon in ob.data.polygons:
            polygon.use_smooth = True
    root=bpy.data.objects.new('face',None)
    bpy.context.collection.objects.link(root)
    root.location=k.xyz(k.PIVOTS['face'])
    bpy.context.view_layer.update()
    for ob in [head]+animated:
        world=ob.matrix_world.copy(); ob.parent=root; ob.matrix_world=world
