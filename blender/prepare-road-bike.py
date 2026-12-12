"""Adapt jeremy's CC-BY 3.0 Bicycle without adding geometry. See models/road-bike/SOURCES.md."""
import bpy, sys
from mathutils import Vector,Matrix
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=sys.argv[sys.argv.index('--')+1])
o=bpy.context.scene.objects[0];bpy.context.view_layer.objects.active=o;o.select_set(True)
bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.mesh.remove_doubles(threshold=.0001);bpy.ops.mesh.separate(type='LOOSE');bpy.ops.object.mode_set(mode='OBJECT')
# Imported Blender coordinates: across x, forward y, up z. Export keeps x-forward, y-up, z-across.
scale=.095;floor=.0558210015
parts={}
for o in list(bpy.context.scene.objects):
 if o.type!='MESH':continue
 for v in o.data.vertices:
  p=o.matrix_world@v.co;v.co=Vector((p.y*scale,-p.x*scale,(p.z-floor)*scale))
 o.matrix_world=Matrix.Identity(4)
 parts[o.name]=o
wheel_names=['Circle.002','Circle.003']; crank_names=['Circle.013']
pedal_names=['Circle.011','Circle.012']
# Leave the chain and rear sprocket stationary; only the author's original moving pieces get pivots.
for name,ns,pivot in [
 ('wheel-rear',[wheel_names[0]],(-4.0657706*scale,.009844996*scale,(3.6862746-floor)*scale)),
 ('wheel-front',[wheel_names[1]],(8.2500601*scale,.009844996*scale,(3.6862746-floor)*scale)),
 ('cranks',crank_names,(.8444*scale,0,(3.588193-floor)*scale)),
 ('frame',[n for n in parts if n not in wheel_names+crank_names+pedal_names],(0,0,0))]:
 bpy.ops.object.select_all(action='DESELECT')
 for n in ns:parts[n].select_set(True)
 bpy.context.view_layer.objects.active=parts[ns[0]];bpy.ops.object.join();o=bpy.context.object;o.name=name
 bpy.context.scene.cursor.location=pivot;bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
# The pedal meshes stay separate so the runtime can counter-rotate them.
for i,n in enumerate(pedal_names):
 o=parts[n];o.name='pedal-'+str(i)
 bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o
 center=sum((v.co for v in o.data.vertices),Vector())/len(o.data.vertices)
 bpy.context.scene.cursor.location=center;bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
bpy.ops.export_scene.gltf(filepath=sys.argv[sys.argv.index('--')+2],export_format='GLB',export_yup=True,export_animations=False)
