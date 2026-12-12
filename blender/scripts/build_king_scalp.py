"""Paint cropped hair onto the actual scalp with a hard edge at ears and nape."""
import math
import bpy


def paint(k, head):
    source = head.data
    for polygon in source.polygons:
        polygon.use_smooth = True
    source.update()
    # Keep the existing tessellation and normals, including the former fade
    # subdivisions, so recolouring cannot change the head or hairline contour.
    edge_width, bands = .075, 8

    def distance(p):
        # Blender axes here: Z is height, -Y is the front of the face.
        angle = abs(math.atan2(p.x, -p.y))
        contour = [(0, 1.502), (1.55, 1.502), (1.85, 1.388),
                   (2.1, 1.388), (2.65, 1.14), (math.pi, 1.14)]
        for (a, lo), (b, hi) in zip(contour, contour[1:]):
            if a <= angle <= b:
                t = (angle-a)/(b-a)
                edge = lo+(hi-lo)*t*t*(3-2*t)
                return min(p.z-edge, (angle-1.0)*.30)
        return -1

    def clip(polygon, boundary, above):
        result = []
        for a, b in zip(polygon, polygon[1:]+polygon[:1]):
            inside_a = (a[2] >= boundary) if above else (a[2] <= boundary)
            inside_b = (b[2] >= boundary) if above else (b[2] <= boundary)
            if inside_a:
                result.append(a)
            if inside_a != inside_b:
                t = (boundary-a[2])/(b[2]-a[2])
                result.append((a[0].lerp(b[0], t), a[1].lerp(b[1], t), boundary))
        return result

    vertices, normals, faces, paints, indices = [], [], [], [], {}

    def emit(polygon, material):
        face = []
        for point, normal, _ in polygon:
            key = tuple(round(v, 10) for v in point)
            if key not in indices:
                indices[key] = len(vertices)
                vertices.append(tuple(point))
                normals.append(tuple(normal.normalized()))
            index = indices[key]
            if index not in face:
                face.append(index)
        if len(face) >= 3:
            faces.append(face)
            paints.append(material)

    # Split the original scalp faces only along colour boundaries; there is
    # no second shell. Interpolated normals keep the original roundness.
    for face in source.polygons:
        polygon = [(source.vertices[i].co.copy(), source.vertices[i].normal.copy(),
                    distance(source.vertices[i].co)) for i in face.vertices]
        emit(clip(polygon, 0, False), 0)
        for i in range(bands):
            part = clip(polygon, edge_width*i/bands, True)
            emit(clip(part, edge_width*(i+1)/bands, False), 1)
        emit(clip(polygon, edge_width, True), 1)

    mesh = bpy.data.meshes.new('Head with painted short stubble')
    mesh.from_pydata(vertices, [], faces)
    mesh.materials.append(source.materials[0])
    mesh.materials.append(k.mat('PortraitHair__no_outline'))
    mesh.update()
    for polygon, material in zip(mesh.polygons, paints):
        polygon.use_smooth = True
        polygon.material_index = material
    mesh.normals_split_custom_set_from_vertices(normals)
    head.data = mesh
    bpy.data.meshes.remove(source)
