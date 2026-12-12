"""Render exported companions, plus the unchanged 不理, for reproducible visual review.
blender -b -P blender/scripts/render_dog_pack.py -- --out /absolute/evidence
"""
import os, sys, math
import bpy
from mathutils import Vector, Matrix
sys.path.insert(0,os.path.dirname(__file__))
import aokit as ao
args=ao.args()
out=args[args.index('--out')+1]
os.makedirs(out,exist_ok=True)

def load(breed,x=0):
    before=set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ao.MODELS,'dog-'+breed+'.glb'))
    for ob in set(bpy.data.objects)-before:
        if ob.parent is None: ob.location.x+=x
        if ob.type == 'ARMATURE':
            ob.animation_data_clear()
            for bone in ob.pose.bones: bone.matrix_basis = Matrix.Identity(4)
    # Public assets use viewport-only colors for these fixed details; match the client palette.
    for mat in bpy.data.materials:
        key=mat.name.split('.')[0]
        color={'Ink':'#1d1d1d','Nose':'#1d1d1d','Shine':'#ffffff','Tongue':'#ff7f9a','Collar':'#ef476f','Tag':'#ffd166'}.get(key)
        if color:
            mat.use_nodes=True
            base=mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color']
            for link in list(base.links): mat.node_tree.links.remove(link)
            base.default_value=tuple(ao._linear(int(color[i:i+2],16)/255) for i in (1,3,5))+(1,)
    bpy.context.view_layer.update()

def setup():
    sc=bpy.context.scene
    sc.render.engine='CYCLES';sc.cycles.samples=24
    sc.render.resolution_x=1200;sc.render.resolution_y=900;sc.render.resolution_percentage=100
    sc.world.color=(.35,.35,.35)
    bpy.ops.mesh.primitive_plane_add(size=200)
    ground=bpy.context.object;ground.name='Ground'
    ground.data.materials.append(ao.material('Ground','#e8ded0'))
    for name,loc,power,size in [('Key',(2,-3,5),420,5),('Fill',(-3,-1,3),230,4),('Rim',(1,4,4),350,3)]:
        data=bpy.data.lights.new(name,'AREA');data.energy=power;data.shape='DISK';data.size=size
        ob=bpy.data.objects.new(name,data);sc.collection.objects.link(ob);ob.location=loc
        ob.rotation_euler=(-ob.location).to_track_quat('-Z','Y').to_euler()
    cam=bpy.data.objects.new('Camera',bpy.data.cameras.new('Camera'));sc.collection.objects.link(cam);sc.camera=cam
    cam.data.type='ORTHO';cam.data.ortho_scale=1.65
    return sc,cam

def shot(sc,cam,name,view,target=(0,0,.42),scale=1.65):
    at=Vector(target);cam.location=at+Vector(view)*4
    cam.rotation_euler=(at-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=scale
    sc.render.filepath=os.path.join(out,name+'.png');bpy.ops.render.render(write_still=True)

breeds=[] if '--group-only' in args else ['golden','mameshiba']
if '--breed' in args: breeds=[args[args.index('--breed')+1]]
for breed in breeds:
    ao.clear();load(breed);sc,cam=setup()
    for name,view in [('front',(0,-1,.13)),('side',(1,0,.12)),('back',(0,1,.13))]:
        shot(sc,cam,breed+'-'+name,view)
if '--breed' not in args:
    ao.clear()
    for breed,x in [('golden',-1.05),('corgi_long',0),('mameshiba',.95)]: load(breed,x)
    sc,cam=setup();shot(sc,cam,'three-dogs',(1,-2,.8),target=(0,0,.40),scale=3.5)
