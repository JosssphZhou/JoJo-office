"""Render the shipped GLB or the unexported long-haired corgi in identical lighting.

AO_SHOTS=/tmp/buli blender -b --factory-startup --python review_dog_longhair.py --
  --baseline /path/to/original.glb  (omit to review the new script without exporting)
"""
import os
import sys
import bpy
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import aokit as ao
import build_dog as dog


def shoot(name, view, target):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 20
    sc.cycles.use_denoising = True
    sc.render.threads_mode = 'FIXED'
    sc.render.threads = 3
    sc.render.resolution_x = 800
    sc.render.resolution_y = 700
    sc.render.resolution_percentage = 100
    sc.world.use_nodes = True
    sc.world.node_tree.nodes['Background'].inputs['Color'].default_value = (.72, .75, .8, 1)
    sc.world.node_tree.nodes['Background'].inputs['Strength'].default_value = .45
    sc.view_settings.view_transform = 'AgX'
    if not bpy.data.objects.get('Review floor'):
        bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -.012))
        floor = bpy.context.object
        floor.name = 'Review floor'
        floor.data.materials.append(ao.material('Review floor', '#dfdfdf'))
        for label, at, power, size in [('Key', (-2, -3, 4), 260, 3), ('Fill', (3, -1, 2), 140, 2), ('Rim', (0, 3, 3), 200, 2)]:
            light = bpy.data.lights.new(label, 'AREA')
            light.energy, light.size = power, size
            ob = bpy.data.objects.new(label, light)
            sc.collection.objects.link(ob)
            ob.location = at
            ob.rotation_euler = (Vector((0, 0, .3)) - ob.location).to_track_quat('-Z', 'Y').to_euler()
    if not sc.camera:
        sc.camera = bpy.data.objects.new('Review camera', bpy.data.cameras.new('Review camera'))
        sc.collection.objects.link(sc.camera)
    cam = sc.camera
    cam.data.type, cam.data.ortho_scale = 'ORTHO', 1.2
    cam.location = Vector(target) + Vector(view).normalized() * 3
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    os.makedirs(ao.SHOT_DIR, exist_ok=True)
    sc.render.filepath = os.path.join(ao.SHOT_DIR, name + '.png')
    bpy.ops.render.render(write_still=True)


def main():
    args = ao.args()
    baseline = '--baseline' in args
    if baseline:
        ao.clear()
        bpy.ops.import_scene.gltf(filepath=args[args.index('--baseline') + 1])
        arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
        # Imported glTF is Y-up in its data, with a root rotation into Blender space.
        for name, color in {**dog.COLORS, 'Fur': '#e8742f', 'Light': '#fffaf2', 'Ear': '#d9622a'}.items():
            m = ao.material(name, color)
            m.use_nodes = True
            m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = m.diffuse_color
    else:
        arm, _ = dog.main('corgi_long', write=False)
    for m in bpy.data.materials:
        m.use_nodes = True
        bsdf = m.node_tree.nodes.get('Principled BSDF')
        if bsdf and not bsdf.inputs['Base Color'].is_linked:
            bsdf.inputs['Base Color'].default_value = m.diffuse_color
        if bsdf:
            bsdf.inputs['Roughness'].default_value = .86
    for label, clip, view, target in [
        ('正面', 'stand', (0, -1, .13), (0, -.06, .34)),
        ('侧面', 'stand', (1, -.10, .18), (0, -.06, .34)),
        ('趴着', 'lie', (.9, -1, .48), (0, -.06, .24)),
    ]:
        if baseline:
            action = next(a for a in bpy.data.actions if a.name == clip or a.name.endswith('_' + clip))
            arm.animation_data.action = action
            if action.slots:
                arm.animation_data.action_slot = action.slots[0]
            bpy.context.scene.frame_set(1)
        else:
            ao.show(arm, dog.clips(), clip, 0)
        shoot(('原版-' if baseline else '长毛-') + label, view, target)


if __name__ == '__main__':
    main()
