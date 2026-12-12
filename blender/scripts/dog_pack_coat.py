"""Golden feathering uses the existing closed, weighted locks. No thin cards."""
import bpy
import aokit as ao
from dog_longhair import feather, soft_coat, smooth

COLORS = {'golden': ('#d69a43','#f4cc7c','#b97b30'),
          'mameshiba': ('#20232b','#d6ae76','#161922')}

def finish(body, loose, arm, dog):
    breed = dog.B.name
    if breed not in COLORS:
        return
    if breed == 'mameshiba':
        paint_materials(dog)
        return
    locks = []
    def add(name, a, b, width, depth, bone, light):
        ob = feather(name, a, b, width, depth, {bone:1}, white=0)
        # Material slots remain the rig's existing Fur/Light/Ear contract.
        ob.data.materials.clear()
        ob.data.materials.append(bpy.data.materials['Light' if light else 'Fur'])
        # Closed volumes with smooth normals: no thin sheets to exclude from outlines.
        locks.append(ob)
    for j in range(11):
        x=(j-5)*.026
        add('golden_bib', (x,-.36,.55), (x*1.1,-.40,.31+abs(x)*.35), .032,.022,'chest', j%3!=0)
    for sx,side in ((1,'L'),(-1,'R')):
        for j in range(6):
            add('golden_ear', (sx*(.166+j*.007),-.34,.72-j*.013),
                (sx*(.18+j*.009),-.30,.56-j*.012),.018,.010,f'ear_tip_{side}',False)
        for kind,y,z in (('front',-.19,.31),('back',.25,.30)):
            for j in range(5):
                add('golden_leg', (sx*.11,y,z-j*.032), (sx*.12,y+.09,.11+j*.023),
                    .026,.017,f'{kind}_lower_{side}',j%2==0)
    # A continuous, gently scalloped plume avoids a comb of separate spikes.
    def tail_weights(p):
        t = max(0., min(1.99, (p.y-.34)/.18))
        bone = int(t)+1
        return {'tail_'+str(bone): 1-(t%1), 'tail_'+str(bone+1): t%1}
    plume = soft_coat('golden_plume', (0,.55,.46), (.067,.235,.09), tail_weights,
                      lambda p: 0, rings=20, lobes=2, around=14)
    plume.data.materials.clear()
    plume.data.materials.append(bpy.data.materials['Light'])
    locks.append(plume)
    ao.join(body,locks)
    for attr in list(body.data.color_attributes): body.data.color_attributes.remove(attr)
    paint_materials(dog)

def paint_materials(dog):
    palette = dict(dog.COLORS)
    palette.update(zip(('Fur','Light','Ear'), COLORS[dog.B.name]))
    for name,color in palette.items():
        mat = bpy.data.materials.get(name)
        if not mat: continue
        rgba = tuple(ao._linear(int(color[i:i+2],16)/255) for i in (1,3,5)) + (1,)
        mat.diffuse_color = rgba
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get('Principled BSDF')
        for link in list(bsdf.inputs['Base Color'].links): mat.node_tree.links.remove(link)
        bsdf.inputs['Base Color'].default_value = rgba
        bsdf.inputs['Roughness'].default_value = .86


def scale_export(file, factor):
    """Scale once at the glTF root. Scaling the Blender armature before export would
    bake the scale into its evaluated skin AND retain it on the exported root."""
    import json, struct
    with open(file, 'rb') as stream: data = stream.read()
    length = struct.unpack_from('<I', data, 12)[0]
    document = json.loads(data[20:20+length])
    for root in document['scenes'][document.get('scene',0)]['nodes']:
        node = document['nodes'][root]
        node['scale'] = [v*factor for v in node.get('scale',[1,1,1])]
    text = json.dumps(document,separators=(',',':')).encode('utf-8')
    text += b' ' * (-len(text)%4)
    tail = data[20+length:]
    with open(file, 'wb') as stream:
        stream.write(struct.pack('<III',0x46546c67,2,20+len(text)+len(tail)))
        stream.write(struct.pack('<I4s',len(text),b'JSON'))
        stream.write(text)
        stream.write(tail)
