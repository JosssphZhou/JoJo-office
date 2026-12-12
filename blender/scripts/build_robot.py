"""CoreS3 face, yaw servo and pitch servo. +Z in the office is forward.
Run: blender -b -P blender/scripts/build_robot.py -- --shots
Review output goes to AO_SHOTS, outside the repository.
"""
import bpy, math, os, sys
from mathutils import Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import aokit as ao

COLORS = {'RobotShell': '#fff3dc', 'RobotInk': '#253447', 'RobotScreen': '#101d2b',
          'RobotServo': '#547897', 'RobotMetal': '#bdc8d0', 'RobotEye': '#74dccc', 'RobotAccent': '#ef9862'}

def box(name, center, size, material, radius=.025, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center)
    ob = bpy.context.object
    ob.name = name
    ob.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel = ob.modifiers.new('Rounded edges', 'BEVEL')
    bevel.width = radius
    bevel.segments = 3
    ao.apply_modifier(ob, bevel.name)
    ob.data.materials.append(ao.material(material, COLORS[material]))
    if parent: ob.parent = parent
    return ob

def disc(name, center, radius, depth, material, rot=(0,0,0), parent=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=radius, depth=depth, location=center, rotation=rot)
    ob = bpy.context.object
    ob.name = name
    ob.data.materials.append(ao.material(material, COLORS[material]))
    if parent: ob.parent = parent
    return ob

def main():
    ao.clear()
    box('robot_base', (0,0,.06), (.62,.5,.12), 'RobotShell', .05)
    box('yaw_servo', (0,0,.17), (.3,.24,.18), 'RobotServo')
    disc('yaw_horn', (0,0,.275), .19,.045,'RobotMetal')
    box('pitch_servo', (0,0,.33), (.4,.18,.1), 'RobotServo')
    for x in [-.24,.24]:
        disc('pitch_horn', (x,0,.35), .09,.05, 'RobotMetal', (0,math.pi/2,0))
        box('yoke', (x,0,.4), (.055,.13,.27), 'RobotAccent')
    # The head's pivot is at the pitch axis. Children keep their world geometry when parented.
    head = bpy.data.objects.new('robot_head', None)
    bpy.context.scene.collection.objects.link(head)
    head.location = (0,0,.35)
    pieces = [
        box('cores3_shell',(0,0,.54),(.62,.19,.5),'RobotShell',.045),
        box('screen_bezel',(0,-.106,.54),(.555,.04,.43),'RobotInk',.025),
        box('screen',(0,-.132,.55),(.49,.018,.355),'RobotScreen',.025),
        box('eye_left',(-.135,-.15,.575),(.085,.018,.135),'RobotEye',.03),
        box('eye_right',(.135,-.15,.575),(.085,.018,.135),'RobotEye',.03),
        box('chin',(0,-.113,.322),(.2,.018,.027),'RobotAccent',.007),
    ]
    for x in [-.1,.1]: pieces.append(disc('camera',(x,-.14,.37),.016,.02,'RobotMetal',(math.pi/2,0,0)))
    for x in [-.15,-.05,.05,.15]: pieces.append(box('vent',(x,.102,.54),(.025,.012,.16),'RobotInk',.006))
    for ob in pieces:
        world = ob.matrix_world.copy()
        ob.parent = head
        ob.matrix_parent_inverse = head.matrix_world.inverted()
        ob.matrix_world = world
    ao.export('robot-cores3')
    if '--shots' in ao.args():
        for name, view in [('front','front'),('side','side'),('back','back')]:
            ao.shoot('robot-'+name,view=view,target=(0,0,.4),dist=1.7,res=(800,700))
        head.rotation_euler.x = math.radians(65)
        for ob in pieces:
            if ob.name.startswith('eye_'): ob.data.materials[0].diffuse_color = ao.material('OfflineEye','#7a8792').diffuse_color
        ao.shoot('robot-offline',view='tq',target=(0,0,.3),dist=1.7,res=(800,700))

if __name__ == '__main__': main()
