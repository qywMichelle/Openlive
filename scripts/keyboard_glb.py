"""Standard-library GLB writer for the keyboard when Blender has no GPU backend.

Only handles the builder's convex faces, solid PBR finishes and independent moving parts.
"""

import json
import struct
from collections import defaultdict
from itertools import pairwise
from math import hypot
from operator import sub

# Single-stroke key legends on a 5 by 7 grid. Each pair of digits is one (x, y) point.
STROKES = {
    "A": "00273750 1343",
    "B": "00074756554404 4453514000",
    "C": "5647170601104051",
    "D": "000737465552413000",
    "E": "57070050 0444",
    "F": "000757 0444",
    "G": "56471706011040515333",
    "H": "0007 0454 5057",
    "I": "1737 2720 1030",
    "J": "575140200102",
    "K": "0007 5703 2450",
    "L": "070050",
    "M": "000723335750",
    "N": "00075057",
    "O": "011040515647170601",
    "P": "00074756544303",
    "Q": "01103041525647170601 3250",
    "R": "00074756544303 3350",
    "S": "564717060514445351401001",
    "T": "0747 2720",
    "U": "070110405157",
    "V": "07203057",
    "W": "071023334057",
    "X": "0750 0057",
    "Y": "07233357 2320",
    "Z": "07570050",
    "0": "011040515647170601 0146",
    "1": "163730 1050",
    "2": "0617475655030050",
    "3": "075734445351401001",
    "4": "40470252",
    "5": "570704445351401001",
    "6": "564717060110405153441403",
    "7": "075720",
    "8": "14445351401001131405061747565544",
    "9": "011040515647170605144454",
    "-": "0353",
    "=": "0555 0252",
    "[": "47171040",
    "]": "17474010",
    "\\": "0750",
    "/": "0057",
    "`": "1735",
    "'": "2725",
    ";": "2524 212010",
    ",": "212010",
    ".": "2021",
}


def lettering(label):
    vertices, faces = [], []
    for index, ch in enumerate(label.upper()):
        if ch == " ":
            continue
        for line in STROKES[ch].split():
            points = [(int(line[i]), int(line[i + 1])) for i in range(0, len(line), 2)]
            for (x, y), (u, v) in pairwise(points):
                length = hypot(u - x, v - y)
                if not length:
                    continue
                dx, dy = (u - x) * 0.56 / length, (v - y) * 0.56 / length
                # Overlap the end caps slightly for continuous joins at high zoom.
                k = len(vertices)
                for a, b in [
                    (x - dx + dy, y - dy - dx),
                    (u + dx + dy, v + dy - dx),
                    (u + dx - dy, v + dy + dx),
                    (x - dx - dy, y - dy + dx),
                ]:
                    vertices.append(((a + 8 * index) * 0.078, b * 0.078))
                faces.extend(((k, k + 1, k + 2), (k, k + 2, k + 3)))
    xs, ys = zip(*vertices, strict=True)
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    return [(x - cx, y - cy) for x, y in vertices], faces


def yup(point):
    x, y, z = point
    return x * 0.001, z * 0.001, -y * 0.001


def unit(vector):
    length = hypot(*vector)
    return tuple(value / length for value in vector)


def primitives(part):
    """Keep smooth normals on shaped bevels, hard edges on flat surfaces."""
    xyz = [yup(map(sub, p, part.origin)) for p in part.verts]
    groups = defaultdict(list)
    sums = defaultdict(lambda: [0, 0, 0])
    for face, (finish, smooth) in zip(part.faces, part.styles, strict=True):
        a, b, c = (xyz[i] for i in face[:3])
        x, y, z = map(sub, b, a)
        u, v, w = map(sub, c, a)
        normal = unit((y * w - z * v, z * u - x * w, x * v - y * u))
        if smooth:
            for i in face:
                for j in range(3):
                    sums[i][j] += normal[j]
        groups[finish].append((face, None if smooth else normal))
    for finish, faces in groups.items():
        lookup, indices = {}, []
        for face, normal in faces:
            ids = []
            for i in face:
                key = (xyz[i], normal or unit(sums[i]))
                ids.append(lookup.setdefault(key, len(lookup)))
            for j in range(1, len(face) - 1):
                indices.extend((ids[0], ids[j], ids[j + 1]))
        positions, normals = zip(*lookup, strict=True)
        yield finish, positions, normals, indices


def export(path, parts, finishes):
    binary = bytearray()
    nodes, meshes, views, accessors, materials = [], [], [], [], []
    data = {
        "asset": {"version": "2.0", "generator": "OpenLive Cloud 75"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(parts)))}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": materials,
        "bufferViews": views,
        "accessors": accessors,
    }

    def add(values, vector=True):
        start = len(binary)
        accessor = {
            "bufferView": len(views),
            "componentType": 5126 if vector else 5123,
            "count": len(values),
            "type": "VEC3" if vector else "SCALAR",
        }
        if vector:
            for point in values:
                binary.extend(struct.pack("<3f", *point))
            axes = list(zip(*values, strict=True))
            accessor.update(min=list(map(min, axes)), max=list(map(max, axes)))
        else:
            binary.extend(struct.pack(f"<{len(values)}H", *values))
        length = len(binary) - start
        views.append(
            {
                "buffer": 0,
                "byteOffset": start,
                "byteLength": length,
                "target": 34962 if vector else 34963,
            }
        )
        binary.extend(bytes(-length % 4))
        accessors.append(accessor)
        return len(accessors) - 1

    styles = {}
    for part in parts:
        items = []
        for finish, pos, normals, indices in primitives(part):
            if finish not in styles:
                styles[finish] = len(materials)
                color, metal, rough = finishes[finish]
                rgb = [n / 255 for n in bytes.fromhex(color)]
                linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
                materials.append(
                    {
                        "name": finish,
                        "pbrMetallicRoughness": {
                            "baseColorFactor": [*linear, 1],
                            "metallicFactor": metal,
                            "roughnessFactor": rough,
                        },
                    }
                )
            items.append(
                {
                    "attributes": {"POSITION": add(pos), "NORMAL": add(normals)},
                    "indices": add(indices, False),
                    "material": styles[finish],
                }
            )
        nodes.append({"name": part.name, "translation": yup(part.origin), "mesh": len(meshes)})
        meshes.append({"name": part.name, "primitives": items})
    data["buffers"] = [{"byteLength": len(binary)}]
    metadata = json.dumps(data, separators=(",", ":")).encode()
    metadata += b" " * (-len(metadata) % 4)
    with path.open("wb") as output:
        output.write(struct.pack("<4sII", b"glTF", 2, 28 + len(binary) + len(metadata)))
        output.write(struct.pack("<I4s", len(metadata), b"JSON"))
        output.write(metadata)
        output.write(struct.pack("<I4s", len(binary), b"BIN\0"))
        output.write(binary)
