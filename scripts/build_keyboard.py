"""Generate the original Cloud 75 product, in a new background Blender session.

blender -b --factory-startup --python-exit-code 1 -P scripts/build_keyboard.py -- dist
Without Blender, python3.11 scripts/build_keyboard.py -- dist builds the GLB alone.
All design dimensions are millimetres. Export uses metres with +Y up, +Z toward the viewer.
"""

import sys
from functools import cache
from math import cos, pi, sin, tau
from pathlib import Path

try:
    import bpy
    from mathutils import Vector
except ModuleNotFoundError:
    import keyboard_glb

    bpy = None

PITCH = 19.05
LEFT = -155.5875
ROWS = (50.8, 26.075, 7.025, -12.025, -31.075, -50.125)
# sRGB, metallic, roughness
FINISHES = {
    "Aubergine anodized": ("433858", 0.56, 0.32),
    "Edge tint": ("837391", 0.65, 0.26),
    "Graphite": ("272333", 0.15, 0.47),
    "Rubber": ("19191f", 0.0, 0.82),
    "Porcelain": ("fff6e5", 0.0, 0.42),
    "Lilac": ("b0a6c8", 0.0, 0.44),
    "Lavender": ("80749a", 0.0, 0.42),
    "Tangerine": ("ff7038", 0.0, 0.37),
    "Aluminium": ("dddde9", 0.75, 0.29),
    "Ink": ("302c45", 0.0, 0.54),
    "Switch housing": ("dacdd5", 0.1, 0.36),
    "Switch stem": ("f64736", 0.0, 0.31),
    "Desk": ("d3c8bd", 0.0, 0.67),
}


@cache
def material(name):
    color, metal, rough = FINISHES[name]
    rgb = [n / 255 for n in bytes.fromhex(color)]
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*linear, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = mat.diffuse_color
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = rough
    return mat


def rounded(x, y, z, width, depth, radius, steps=4):
    """Counter-clockwise outline with matching point count across bevel layers."""
    ring = []
    for i, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        cx = x + sx * (width / 2 - radius)
        cy = y + sy * (depth / 2 - radius)
        for step in range(steps + 1):
            angle = (i + step / steps) * pi / 2
            ring.append((cx + radius * cos(angle), cy + radius * sin(angle), z))
    return ring


@cache
def lettering(label):
    """Tessellate Blender's built-in font. The exported lettering needs no texture."""
    if bpy is None:
        return keyboard_glb.lettering(label)
    font = bpy.data.curves.new("Legend", "FONT")
    font.body = label
    font.resolution_u = 4
    font.dimensions = "2D"
    obj = bpy.data.objects.new("Legend", font)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.update()
    mesh = obj.to_mesh()
    mesh.calc_loop_triangles()
    points = [(v.co.x, v.co.y) for v in mesh.vertices]
    triangles = [tuple(t.vertices) for t in mesh.loop_triangles if t.normal.z > 0]
    obj.to_mesh_clear()
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.curves.remove(font)
    if not triangles:
        raise ValueError(f"Missing key legend {label!r}")
    xs, ys = zip(*points, strict=True)
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    return [(x - cx, y - cy) for x, y in points], triangles


class Part:
    """Batch geometry by movable part. Each material becomes one GLB primitive."""

    def __init__(self, name, origin=(0, 0, 0)):
        self.name = name
        self.origin = Vector(origin) if bpy else origin
        self.verts = []
        self.faces = []
        self.styles = []

    def face(self, indices, finish, smooth=False):
        self.faces.append(tuple(indices))
        self.styles.append((finish, smooth))

    def loft(self, rings, finish, smooth=True, close_bottom=True):
        prev = None
        for ring in rings:
            start = len(self.verts)
            self.verts.extend(ring)
            ids = list(range(start, len(self.verts)))
            if prev is None:
                if close_bottom:
                    self.face(reversed(ids), finish)
            else:
                for i in range(len(ids)):
                    self.face((prev[i - 1], prev[i], ids[i], ids[i - 1]), finish, smooth)
            prev = ids
        self.face(ids, finish)

    def block(self, x, y, z, width, depth, height, finish, radius=0.35):
        r = min(radius, width * 0.45, depth * 0.45)
        a = rounded(x, y, z, width, depth, r, 2)
        b = rounded(x, y, z + height, width, depth, r, 2)
        self.loft([a, b], finish, smooth=False)

    def text(self, label, x, y, z, size, finish, front=False):
        points, triangles = lettering(label)
        start = len(self.verts)
        for u, v in points:
            pt = (x + u * size, y, z + v * size) if front else (x + u * size, y + v * size, z)
            self.verts.append(pt)
        for triangle in triangles:
            self.face([start + i for i in triangle], finish)

    def create(self):
        if bpy is None:
            return self
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata([(Vector(v) - self.origin) * 0.001 for v in self.verts], [], self.faces)
        indices = {}
        for face, (name, smooth) in zip(mesh.polygons, self.styles, strict=True):
            if name not in indices:
                indices[name] = len(indices)
                mesh.materials.append(material(name))
            face.material_index = indices[name]
            face.use_smooth = smooth
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        obj.location = self.origin * 0.001
        bpy.context.scene.collection.objects.link(obj)
        return obj


def chassis():
    shell = Part("Cloud75")
    shell.loft(
        [
            rounded(0, 0, z, w, d, r, 10)
            for z, w, d, r in [
                (-13, 321, 131, 9),
                (-12.7, 324, 134, 9.5),
                (-11, 327, 137, 10),
                (-7, 329, 139, 10),
                (-4, 330, 140, 10),
                (3, 330, 140, 10),
                (4, 329.5, 139.5, 9.8),
                (4.8, 328, 138, 9),
                (5, 326, 136, 8),
                (5, 319, 129, 5),
                (4.5, 317.5, 127.5, 4.3),
                (3.5, 317, 127, 4),
                (0.2, 317, 127, 4),
            ]
        ],
        "Aubergine anodized",
    )
    shell.block(0, 0, 0.3, 316.8, 126.8, 0.6, "Graphite", 4)
    for x in [-136, 136]:
        for y in [-52, 52]:
            shell.block(x, y, -15, 33, 8, 2.05, "Rubber", 3)
    shell.block(0, 0, -5.6, 329.85, 139.85, 0.42, "Edge tint", 10)
    shell.text("C L O U D   /   7 5", 124, -70.08, -0.5, 5.1, "Porcelain", front=True)
    # Exposed rear USB-C socket, inset contacts, three indicator lights.
    shell.block(-123, 70, -1.2, 12, 0.5, 4.6, "Aluminium")
    shell.block(-123, 70.4, -0.8, 10.6, 0.35, 3.8, "Rubber")
    shell.block(-123, 70.76, 0.8, 7.4, 0.2, 0.65, "Graphite")
    for i in range(3):
        shell.block(146.4, -27.5 - 3.7 * i, 1.1, 9.5, 1.35, 1, "Tangerine" if not i else "Lilac")
    return shell.create()


def dial():
    x, y = 146.4, ROWS[0]
    knob = Part("Dial", (x, y, 5))

    def circle(z, radius, knurl=0):
        return [
            (x + (radius + i % 2 * knurl) * cos(a), y + (radius + i % 2 * knurl) * sin(a), z)
            for i in range(128)
            for a in [tau * i / 128]
        ]

    knob.loft([circle(1, 11.2), circle(4, 11.2), circle(5, 10.8)], "Tangerine")
    knob.loft(
        [
            circle(5, 9.7),
            circle(5.6, 9.9, 0.43),
            circle(14.7, 9.9, 0.43),
            circle(15.2, 9.7),
            circle(15.6, 9),
        ],
        "Aluminium",
        smooth=False,
    )
    knob.loft([circle(15.6, 8), circle(15.7, 8)], "Edge tint")
    knob.loft([circle(15.7, 7.75), circle(15.8, 7.75)], "Aluminium")
    knob.block(x, y + 6.4, 15.81, 1, 4.2, 0.13, "Ink")
    return knob.create()


def cap(part, x, y, width, label, finish):
    height = 15
    # An inward return under the skirt keeps the F key hollow in the exploded view.
    part.loft(
        [
            rounded(x, y, z, width - shrink, 18.1 - shrink, r)
            for z, shrink, r in [
                (13, 4.5, 1.5),
                (5.2, 1.8, 1.7),
                (5.2, 0.6, 2),
                (5.5, 0, 2.1),
                (6.4, 0, 2.1),
                (13.4, 2.4, 2.3),
                (14.4, 3, 2.2),
                (14.87, 4.2, 2),
                (height, 5.4, 1.8),
                (height, 6, 1.6),
            ]
        ],
        finish,
    )
    if label in ("Left", "Right", "Up", "Down"):
        angle = {"Left": pi, "Right": 0, "Up": pi / 2, "Down": -pi / 2}[label]
        v = len(part.verts)
        for u, w in ((-2.2, -2.6), (2.2, 0), (-2.2, 2.6)):
            part.verts.append(
                (
                    x + u * cos(angle) - w * sin(angle),
                    y + u * sin(angle) + w * cos(angle),
                    height + 0.045,
                )
            )
        part.face((v, v + 1, v + 2), "Porcelain")
    elif label != "Space":
        size = 6.9 if len(label) == 1 else (4.2 if len(label) <= 3 else 3.5)
        ink = "Ink" if finish in ("Porcelain", "Lilac") else "Porcelain"
        part.text(label, x, y, height + 0.045, size, ink)
    if label in ("F", "J"):
        part.block(x, y - 4.6, height, 4.2, 0.8, 0.32, finish)


def switch(x, y):
    unit = Part("DemoSwitch", (x, y, 7.5))
    unit.block(x, y, 0.9, 15.5, 15.5, 2, "Rubber", 1)
    unit.block(x, y, 2.9, 14.2, 14.2, 2.5, "Switch housing", 1)
    unit.loft([rounded(x, y, 5.4, 13, 13, 1.2), rounded(x, y, 8, 10.7, 10.7, 1)], "Switch housing")
    unit.block(x, y, 8, 8.1, 8.1, 0.1, "Graphite")
    unit.block(x, y, 8.1, 6.2, 6.2, 1, "Switch stem")
    unit.block(x, y, 9.1, 1.55, 5.5, 3.55, "Switch stem")
    for dx in (-1.75, 1.75):
        unit.block(x + dx, y, 9.1, 2, 1.55, 3.55, "Switch stem")
    return unit.create()


def keyset():
    static = Part("Keycaps")
    actions = []

    def key(row, u, label, width=1, color=None):
        x = LEFT + (u + width / 2) * PITCH
        y = ROWS[row]
        if label in ("Space", "F"):
            node = Part("Spacebar" if label == "Space" else "DemoCap", (x, y, 10))
            cap(node, x, y, width * PITCH - 0.95, label, color or "Porcelain")
            actions.append(node.create())
            if label == "F":
                actions.append(switch(x, y))
        else:
            cap(static, x, y, width * PITCH - 0.95, label, color or "Porcelain")
        return u + width

    key(0, 0, "Esc", color="Tangerine")
    for i in range(12):
        key(
            0, 1.75 + i + 0.5 * (i // 4), f"F{i + 1}", color="Lilac" if i // 4 != 1 else "Porcelain"
        )
    for i, symbol in enumerate("`1234567890-="):
        key(1, i, symbol)
    key(1, 13, "Back", 2, "Lavender")
    for row, name, length, symbols in [
        (2, "Tab", 1.5, "QWERTYUIOP[]"),
        (3, "Caps", 1.75, "ASDFGHJKL;'"),
        (4, "Shift", 2.25, "ZXCVBNM,./"),
    ]:
        u = key(row, 0, name, length, "Lilac")
        for symbol in symbols:
            u = key(row, u, symbol)
    key(2, 13.5, "\\", 1.5, "Lilac")
    key(3, 12.75, "Enter", 2.25, "Tangerine")
    key(4, 12.25, "Shift", 1.75, "Lilac")
    for row, name in enumerate(("Del", "PgUp", "PgDn"), 1):
        key(row, 15.35, name, color="Lilac")
    u = 0
    for label in ("Ctrl", "Opt", "Alt", "Space", "Alt", "Fn", "Ctrl"):
        width = 6.25 if label == "Space" else (1.25 if u < 3.75 else 1)
        u = key(5, u, label, width, "Porcelain" if label == "Space" else "Lilac")
    key(4, 14.35, "Up", color="Lavender")
    for i, label in enumerate(("Left", "Down", "Right")):
        key(5, 13.35 + i, label, color="Lavender")
    return [static.create(), *actions]


def studio():
    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new("Gallery")
    scene.world.color = (0.19, 0.18, 0.24)
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.render.resolution_x, scene.render.resolution_y = 1600, 1000
    scene.render.resolution_percentage = 100
    scene.render.filepath = "//cloud75.png"
    desk = Part("Desk")
    desk.block(0, 0, -45, 2000, 2000, 30, "Desk")
    desk.create()

    def aim(obj, position):
        obj.location = position
        obj.rotation_euler = (-obj.location).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(obj)

    camera = bpy.data.cameras.new("Portrait")
    camera.lens = 54
    camera.clip_start = 0.005
    scene.camera = bpy.data.objects.new("Camera", camera)
    aim(scene.camera, (0.15, -0.39, 0.52))
    for name, position, power, color in [
        ("Key", (-0.27, -0.25, 0.54), 6, (1, 0.92, 0.82)),
        ("Bounce", (0.4, -0.1, 0.2), 3, (0.72, 0.8, 1)),
        ("Rim", (-0.12, 0.4, 0.35), 5, (1, 0.82, 0.68)),
    ]:
        light = bpy.data.lights.new(name, "AREA")
        light.energy = power
        light.color = color
        light.size = 0.42
        aim(bpy.data.objects.new(name, light), position)


def main():
    if bpy and not bpy.app.background:
        raise RuntimeError("Start a fresh background Blender process with -b")
    output = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
    output.mkdir(parents=True, exist_ok=True)
    if bpy:
        bpy.ops.wm.read_factory_settings(use_empty=True)
    objects = [chassis(), dial(), *keyset()]
    if bpy is None:
        keyboard_glb.export(output / "cloud75.glb", objects, FINISHES)
        return
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.context.view_layer.update()
    result = bpy.ops.export_scene.gltf(
        filepath=str(output / "cloud75.glb"),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )
    if "FINISHED" not in result:
        raise RuntimeError(f"glTF export failed {result}")
    studio()
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.scene.unit_settings.length_unit = "MILLIMETERS"
    bpy.ops.wm.save_as_mainfile(filepath=str(output / "cloud75.blend"))


if __name__ == "__main__":
    main()
