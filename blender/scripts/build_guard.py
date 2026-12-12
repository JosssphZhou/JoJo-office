"""Chibi security guard, with independent limb pivots for visitor-rules poses.
Blender -b -t 2 -P blender/scripts/build_guard.py -- --shots
Metres; exported +Z forward.
"""
import os, sys, math
import bpy
from mathutils import Vector
sys.path.insert(0, os.path.dirname(__file__))
import aokit as ao


def xyz(p): return (p[0], -p[2], p[1])


_preview_backend = None


def preview_backend():
    """Choose once per run; CPU can be forced to verify the fallback locally."""
    global _preview_backend
    if _preview_backend is None:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        _preview_backend = 'CPU'
        if os.environ.get('AO_GUARD_SHOTS_CPU') != '1':
            for backend in ('CUDA', 'METAL'):
                try:
                    prefs.compute_device_type = backend
                    devices = prefs.get_devices_for_type(backend)
                except (TypeError, ValueError, RuntimeError):
                    continue  # This Blender build may not support the backend.
                if any(device.type == backend for device in devices):
                    _preview_backend = backend
                    break
        for device in prefs.devices:
            device.use = device.type == _preview_backend
        print(f'Guard preview device: {_preview_backend}', flush=True)
    return _preview_backend


def shoot(name, direction):
    """Fixed colour-managed portraits; called only after the GLB is exported."""
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU' if preview_backend() == 'CPU' else 'GPU'
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.cycles.seed = 0
    scene.render.resolution_x, scene.render.resolution_y = 800, 1000
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = 0
    scene.view_settings.gamma = 1
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes.get('Background')
    background.inputs['Color'].default_value = (.65, .71, .78, 1)
    background.inputs['Strength'].default_value = .7
    if scene.camera is None:
        camera = bpy.data.objects.new('Review camera', bpy.data.cameras.new('Review camera'))
        scene.collection.objects.link(camera)
        scene.camera = camera
        for label, position, energy, size in [
                ('Key', (3, -4, 5), 200, 4), ('Fill', (-3, -2, 3), 100, 4),
                ('Rim', (1, 4, 4), 150, 3)]:
            light = bpy.data.lights.new(label, 'AREA')
            light.energy, light.shape, light.size = energy, 'DISK', size
            ob = bpy.data.objects.new(label, light)
            scene.collection.objects.link(ob)
            ob.location = position
            ob.rotation_euler = (Vector((0, 0, .9)) - ob.location).to_track_quat('-Z', 'Y').to_euler()
    camera = scene.camera
    camera.data.lens = 50
    camera.data.clip_end = 100
    target = Vector(xyz((0, .9, 0)))
    camera.location = target + Vector(direction).normalized() * 3.45
    camera.rotation_euler = (target - camera.location).to_track_quat('-Z', 'Y').to_euler()
    os.makedirs(ao.SHOT_DIR, exist_ok=True)
    scene.render.filepath = os.path.join(ao.SHOT_DIR, name + '.png')
    bpy.ops.render.render(write_still=True)


def build():
    ao.clear()
    parts = {}
    def part(name, p):
        ob = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(ob)
        ob.location = xyz(p)
        parts[name] = ob
        return ob
    body = part('body', (0, 0, 0))
    head = part('head', (0, 1.39, 0))
    colors = {'Skin': '#a87353', 'Hair': '#483a32',
              'Fade': '#535459', 'FadeMid': '#3c3d42', 'FadeTop': '#2c2d32', 'White': '#f5f2e9', 'Vest': '#ffffff', 'Trim': '#f4f1ea', 'Shorts': '#353841',
              'Shoe': '#252933', 'Sole': '#e1dfd7', 'Ink': '#252329', 'Lip': '#9d6a55'}
    mats = {n: ao.material(n+'__no_outline', c) for n,c in colors.items()}
    for mat in mats.values():
        mat.use_nodes = True
        bs = mat.node_tree.nodes.get('Principled BSDF')
        bs.inputs['Base Color'].default_value = mat.diffuse_color
        bs.inputs['Roughness'].default_value = .85
    def attach(ob, parent):
        bpy.context.view_layer.update()
        matrix = ob.matrix_world.copy()
        ob.parent = parent
        ob.matrix_world = matrix
        return ob
    def ell(name, p, scale, color, parent=body):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, location=xyz(p))
        ob = bpy.context.object; ob.name = name; ob.scale = (scale[0], scale[2], scale[1])
        ob.data.materials.append(mats[color])
        for poly in ob.data.polygons: poly.use_smooth = True
        return attach(ob, parent)
    def box(name, p, scale, color, parent=body, bevel=.025):
        bpy.ops.mesh.primitive_cube_add(size=1, location=xyz(p))
        ob = bpy.context.object; ob.name = name; ob.scale = (scale[0],scale[2],scale[1])
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        ob.data.materials.append(mats[color])
        mod = ob.modifiers.new('Soft seams','BEVEL'); mod.width=bevel; mod.segments=3
        return attach(ob,parent)
    def limb(name, a, b, r, color, parent=body):
        ob = ell(name, tuple((x+y)/2 for x,y in zip(a,b)), (r,(Vector(b)-Vector(a)).length/2+r*.45,r), color,parent)
        # Rotation before parenting is expressed in Blender world axes.
        direction = Vector(xyz(b))-Vector(xyz(a))
        ob.rotation_euler = direction.to_track_quat('Z','Y').to_euler()
        return ob
    def surface(name, vertices, faces, color, parent=body, cloth=False):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([xyz(p) for p in vertices], [], faces); mesh.update()
        ob = bpy.data.objects.new(name, mesh); bpy.context.collection.objects.link(ob)
        mesh.materials.append(mats[color])
        for poly in mesh.polygons: poly.use_smooth = True
        if cloth:
            mod = ob.modifiers.new('Fabric thickness', 'SOLIDIFY'); mod.thickness = .006
        return attach(ob, parent)
    def muscle(name, x, profile, parent):
        # A single closed skin per moving arm segment, with broad muscle bellies and a tapered wrist.
        count = 24
        vertices = [(x + rx * math.cos(i * math.tau / count), y,
                     z + rz * math.sin(i * math.tau / count))
                    for y, rx, rz, z in profile for i in range(count)]
        faces = [(j*count+i, j*count+(i+1)%count,
                  (j+1)*count+(i+1)%count, (j+1)*count+i)
                 for j in range(len(profile)-1) for i in range(count)]
        faces += [tuple(range(count-1, -1, -1)),
                  tuple((len(profile)-1)*count+i for i in range(count))]
        return surface(name, vertices, faces, 'Skin', parent)
    # A continuous loose fabric shell. The low sides are real armholes, not white blocks.
    ell('chest',(0,.96,0),(.26,.16,.16),'Skin')
    for s in [-1,1]:
        ell('scapula',(s*.20,.975,-.005),(.073,.10,.13),'Skin')
    knots = [(0,.99),(.68,1.067),(1.20,.86),(1.57,.795),(2.12,.865),(2.58,1.064),(math.pi,1.006)]
    def neckline(a):
        a = abs(a)
        for (a0,y0),(a1,y1) in zip(knots,knots[1:]):
            if a <= a1:
                t = (1-math.cos(math.pi*(a-a0)/(a1-a0)))/2
                return y0+(y1-y0)*t
        return knots[-1][1]
    def tank_point(a,t):
        y=.644+(neckline(a)-.644)*t
        # The hem flares away from the waist, with shallow vertical fabric folds.
        rx=.274-.023*math.sin(t*math.pi/2)
        rz=.184-.010*t
        fold=.0025*math.cos(a*10)*(1-t)
        x=(rx+fold)*math.copysign(abs(math.sin(a))**.72,math.sin(a))
        z=(rz+fold)*math.copysign(abs(math.cos(a))**.55,math.cos(a))
        return (x,y,z)
    count=96; rows=12
    verts=[tank_point(-math.pi+2*math.pi*i/count,j/rows) for j in range(rows+1) for i in range(count)]
    faces=[(j*count+i,j*count+(i+1)%count,(j+1)*count+(i+1)%count,(j+1)*count+i) for j in range(rows) for i in range(count)]
    surface('loose_tank',verts,faces,'Vest',cloth=True)
    # Continuous narrow binding strips avoid bead-like seams and hundreds of separate meshes.
    for edge in [0,1]:
        points=[Vector(tank_point(-math.pi+2*math.pi*i/count,edge)) for i in range(count)]
        vertices=[]
        for i,p in enumerate(points):
            tangent=(points[(i+1)%count]-points[(i-1)%count]).normalized()
            across=tangent.cross(Vector((p.x,0,p.z))).normalized()
            normal=tangent.cross(across).normalized()
            for k in range(6):
                a=k*math.tau/6
                vertices.append(tuple(p+.005*(across*math.cos(a)+normal*math.sin(a))))
        faces=[(i*6+k,i*6+(k+1)%6,((i+1)%count)*6+(k+1)%6,((i+1)%count)*6+k) for i in range(count) for k in range(6)]
        surface('tank_binding',vertices,faces,'Trim')
    for side in [-1,1]:
        vertices=[]
        for i in range(17):
            t=i/16; z=.144-.288*t; x=side*(.189-.025*t)
            y=1.06+.037*math.sin(math.pi*t)
            vertices.extend([(x-.036,y,z),(x+.036,y,z)])
        surface('shoulder_strap',vertices,[(i*2,i*2+1,i*2+3,i*2+2) for i in range(16)],'Vest',cloth=True)
    # Actual front-facing bold mesh text, never mirrored and independent of fonts at runtime.
    curve=bpy.data.curves.new('Security lettering','FONT'); curve.body='SECURITY'; curve.align_x='CENTER'; curve.align_y='CENTER'
    fonts = ['/System/Library/Fonts/Supplemental/Arial Bold.ttf',
             '/mnt/c/Windows/Fonts/arialbd.ttf']
    font = next((path for path in fonts if os.path.isfile(path)), None)
    if font is None:
        raise FileNotFoundError('Arial Bold is required for SECURITY lettering; checked: ' + ', '.join(fonts))
    curve.font = bpy.data.fonts.load(font)
    curve.size=.10; curve.extrude=.0007; curve.resolution_u=4
    text=bpy.data.objects.new('SECURITY',curve); bpy.context.collection.objects.link(text)
    text.location=xyz((0,.681,.192)); text.rotation_euler=(math.pi/2,0,0)
    text.data.materials.append(mats['Ink'])
    bpy.context.view_layer.update()
    text.scale *= .29/text.dimensions.x
    bpy.context.view_layer.objects.active=text; text.select_set(True)
    # glTF exports meshes; curves must be converted explicitly.
    bpy.ops.object.select_all(action='DESELECT'); text.select_set(True); bpy.ops.object.convert(target='MESH')
    attach(bpy.context.object,body)
    ell('neck',(0,1.105,0),(.11,.14,.105),'Skin')
    ell('round_head',(0,1.39,0),(.352,.318,.297),'Skin',head)
    for s in [-1,1]:
        ell('ear',(s*.333,1.365,0),(.052,.077,.045),'Skin',head)
        ell('ear_inner',(s*.355,1.367,.023),(.015,.035,.011),'Lip',head)
        ell('eye',(s*.117,1.395,.286),(.027,.030,.014),'Ink',head)
        ell('eye_glint',(s*.117-.006,1.404,.299),(.006,.007,.004),'White',head)
        brow=ell('brow',(s*.12,1.455,.29),(.061,.014,.013),'Hair',head)
        brow.rotation_euler.y=s*.055
    ell('nose',(0,1.327,.306),(.039,.042,.035),'Skin',head)
    ell('calm_mouth',(0,1.243,.28),(.052,.009,.008),'Lip',head)
    # One close-cut crew silhouette, fitted to the scalp instead of stacked round masses.
    columns=64; rows=18; vertices=[]
    for j in range(rows+1):
        t=j/rows
        for i in range(columns):
            a=-math.pi+math.tau*i/columns
            front=max(0,math.cos(a))
            bottom=1.32+.245*front**.65+.065*abs(math.sin(a))
            y=bottom+(1.722-bottom)*t
            radius=math.sqrt(max(0,1-((y-1.39)/.332)**2))
            # A low forelock sweeps to one side, growing out of the same fitted scalp mesh.
            x=.362*radius*math.sin(a)
            z=.307*radius*math.cos(a)
            sweep=math.exp(-((a+.28)/.72)**2)*math.sin(math.pi*t)**1.2
            vertices.append((x+.055*sweep,y+.012*math.sin(a)*math.sin(math.pi*t)+.085*sweep,
                             z+.04*sweep))
    faces=[(j*columns+i,j*columns+(i+1)%columns,(j+1)*columns+(i+1)%columns,(j+1)*columns+i)
           for j in range(rows) for i in range(columns)]
    surface('short_crew',vertices,faces,'Hair',head)
    for s, suffix in [(-1,'right'),(1,'left')]:
        leg=part('leg_'+suffix,(s*.139,.565,0))
        box('shorts',(s*.139,.525,0),(.244,.225,.303),'Shorts',leg,bevel=.035)
        ell('calf',(s*.139,.301,.0),(.092,.165,.091),'Skin',leg)
        ell('sock',(s*.139,.165,.008),(.092,.066,.091),'White',leg)
        box('sole',(s*.139,.047,.064),(.208,.073,.337),'Sole',leg,bevel=.03)
        ell('trainer',(s*.139,.109,.072),(.101,.079,.16),'Shoe',leg)
        for y,z in [(.145,.15),(.16,.12),(.17,.09)]: box('laces',(s*.139,y,z),(.092,.009,.016),'White',leg,bevel=.003)
        upper=part('upper_'+suffix,(s*.326,1.024,0))
        upper_mesh=muscle('upper_muscles', s*.326, [
            (1.184,.005,.005,0), (1.170,.055,.055,0), (1.145,.100,.100,0),
            (1.110,.133,.133,0), (1.070,.149,.149,0), (1.030,.143,.142,.004),
            (.990,.126,.130,.012), (.950,.136,.140,.024), (.910,.153,.151,.033),
            (.875,.144,.143,.035), (.830,.118,.120,.023), (.785,.101,.103,.010),
            (.735,.084,.088,0), (.695,.057,.060,0), (.67,.005,.005,0)], upper)
        rounding=upper_mesh.modifiers.new('Continuous muscle curvature', 'SUBSURF')
        rounding.levels=rounding.render_levels=1
        fore=part('fore_'+suffix,(s*.326,.754,0))
        muscle('forearm_muscles', s*.326, [
            (.790,.005,.005,.005), (.774,.047,.045,.005), (.745,.078,.075,.005),
            (.700,.097,.093,.005), (.660,.103,.098,.005), (.610,.094,.090,.003),
            (.560,.078,.076,0), (.520,.067,.065,0), (.480,.058,.056,0),
            (.452,.035,.034,0), (.446,.005,.005,0)], fore)
        # Hands point up in their own space; the runtime rotates each to the desired palm direction.
        for open_hand in [False,True]:
            hand=part(('palm_' if open_hand else 'fist_')+suffix,(s*.326,.505,0))
            ell('palm',(s*.326,.505,0),(.073,.061,.040) if open_hand else (.074,.068,.062),'Skin',hand)
            if open_hand:
                for i in range(4):
                    x=s*.326+(i-1.5)*.034
                    length=[.062,.09,.095,.077][i]
                    limb('finger',(x,.542,0),(x,.542+length,0),.015,'Skin',hand)
                limb('thumb',(s*.326+s*.06,.504,0),(s*.326+s*.095,.542,.004),.023,'Skin',hand)
            else:
                for i in range(4): ell('knuckle',(s*.326+(i-1.5)*.031,.548,.035),(.019,.026,.029),'Skin',hand)
    # Open palms are exported too; select the fist in the modelling preview.
    name='guard-generic'
    ao.export(name)
    if '--shots' in ao.args():
        for suffix in ['left','right']:
            for ob in parts['palm_'+suffix].children_recursive: ob.hide_render = True
        # Fixed elevation, distance, lighting and resolution across all review rounds.
        for view, direction in [('front', (0, -1, .18)), ('side', (1, 0, .18)),
                                ('back', (0, 1, .18)), ('quarter', (1, -1, .18 * math.sqrt(2)))]:
            shoot(name+'-'+view, direction)

build()
