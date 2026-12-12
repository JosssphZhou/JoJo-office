"""Build 卡皮 from continuous surfaces, a vertex-painted coat and cat-specific animation.

blender --background --factory-startup --python blender/scripts/build_cat.py -- --shots --no-write
AO_SHOTS selects the evidence directory. Omit --no-write only after reviewing the seven fixed views.
No shared dog helper or dog asset is modified. See blender/README.md for the model contract.
"""
import os
import sys
import json
import bpy
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import aokit as ao
import cat_geometry as cg
import cat_motion as cm
from cat_breeds import HEAD, MODEL_SCALE, head_point


def main(write=True):
    ao.clear()
    body, parts = cg.build()
    arm = ao.armature('CatRig',cm.bones())
    body = ao.join(body,parts)
    body.data.color_attributes.active_color_index=0
    body.data.color_attributes.render_color_index=0
    body.parent=arm
    mod=body.modifiers.new('Cat skin','ARMATURE');mod.object=arm
    ao.socket(arm,'socket_head','head',head_point((0,HEAD[1],HEAD[2]+.06)))
    ao.key_clips(arm,cm.clips())
    # Scale the entire rig, skin and socket together about the support origin.
    # The office's own 1.25 multiplier and surface positions remain unchanged.
    arm.scale=(MODEL_SCALE,)*3
    count=ao.tris(body)
    assert count<=15000,f'Triangle budget exceeded: {count}'
    if write: ao.export('cat-maine',arm)
    print(json.dumps({'triangles':count,'bones':len(arm.data.bones),'exported':write}))
    return arm,body


def shoot(name,view,target=(0,-.02,.33)):
    sc=bpy.context.scene
    sc.render.engine='CYCLES'
    prefs=bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type='CUDA'
    prefs.refresh_devices()
    for device in prefs.devices:
        device.use=device.type=='CUDA'
    assert any(d.use for d in prefs.devices), 'CUDA device required for review renders'
    sc.cycles.device='GPU'
    sc.cycles.samples=24
    sc.cycles.use_denoising=True
    sc.render.resolution_x=800;sc.render.resolution_y=800;sc.render.resolution_percentage=100
    sc.world.use_nodes=True
    sc.world.node_tree.nodes['Background'].inputs['Color'].default_value=(.70,.72,.74,1)
    sc.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.35
    sc.view_settings.view_transform='AgX'
    if not bpy.data.objects.get('Key light'):
        bpy.ops.mesh.primitive_plane_add(size=200, location=(0,0,-.006))
        floor=bpy.context.object;floor.name='Review floor'
        floor.data.materials.append(ao.material('Review floor','#ddd9d2'))
        for label,at,power,size in [('Key light',(-2,-3,4),220,3),('Fill light',(3,-1,2),100,2),('Rim light',(0,3,3),180,2)]:
            light=bpy.data.lights.new(label,'AREA');light.energy=power;light.shape='DISK';light.size=size
            ob=bpy.data.objects.new(label,light);sc.collection.objects.link(ob);ob.location=at
            ob.rotation_euler=(Vector((0,0,.3))-ob.location).to_track_quat('-Z','Y').to_euler()
    cam=sc.camera
    if not cam:
        cam=bpy.data.objects.new('Camera',bpy.data.cameras.new('Camera'));sc.collection.objects.link(cam);sc.camera=cam
    cam.data.type='ORTHO';cam.data.ortho_scale=1.55
    v=Vector(view).normalized();target=Vector(target)
    cam.location=target+v*3;cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    os.makedirs(ao.SHOT_DIR,exist_ok=True)
    sc.render.filepath=os.path.join(ao.SHOT_DIR,name+'.png');bpy.ops.render.render(write_still=True)
    return sc.render.filepath


def review(arm):
    for name,clip,view,t in [('站姿侧面','stand',(1,0,.10),0),
                           ('站姿正面','stand',(0,-1,.10),0),
                           ('站姿斜前','stand',(.8,-1,.42),0),
                           ('走姿斜前','walk',(.8,-1,.42),.125),
                           ('坐姿斜前','sit',(.8,-1,.42),0),
                           ('睡姿斜前','sleep',(.8,-1,.42),0),
                           ('舔毛斜前','groom',(.8,-1,.42),0)]:
        ao.show(arm,cm.clips(),clip,t)
        print(shoot(name,view,target=(0,.18,.35)))
    ao.show(arm,cm.clips(),None,0)


if __name__=='__main__' and bpy.app.background:
    args=ao.args();arm,body=main('--no-write' not in args)
    if '--shots' in args:review(arm)
