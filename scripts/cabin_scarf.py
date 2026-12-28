"""Build the illustrative scarf in metres (+Y up, +Z front) with Python 3.11 alone."""

import json
import struct
import zlib
from math import cos, exp, hypot, pi, sin, tau
from operator import sub
from pathlib import Path
from random import Random

# Warp and weft crossings, in sRGB. The long camel intervals are intentional.
PALETTE = (
    ((214, 168, 117), (72, 56, 42), (236, 211, 179), (207, 61, 48)),
    ((57, 46, 34), (27, 22, 19), (120, 111, 98), (89, 31, 24)),
    ((239, 218, 189), (127, 114, 96), (250, 241, 218), (220, 91, 70)),
    ((193, 51, 41), (81, 27, 24), (228, 99, 76), (174, 35, 29)),
)


def band(t):
    t %= 1
    if 0.12 <= t < 0.40:
        return 1 + (int((t - 0.12) / 0.056) % 2)
    return 3 if 0.747 < t < 0.771 else 0


def weave(n=960):
    """One repeating woven tile. Fine diagonal ribs, slubs and individual yarn offsets."""
    rng = Random(75)
    raw = bytearray()
    yarn = [rng.gauss(0, 2.3) for _ in range(n)]
    rib = [sin(tau * i / 6) for i in range(6)]
    for j in range(n):
        raw.append(0)
        for i in range(n):
            d = rib[(i + j) % 6]
            x = band((i + 1.8 * d + rng.uniform(-0.8, 0.8)) / n)
            y = band((j - 1.8 * d + rng.uniform(-0.8, 0.8)) / n)
            base = PALETTE[y][x]
            noise = 9 * d + yarn[i] + yarn[j] + rng.gauss(0, 4.5)
            mix = (0.19 if d > 0 else -0.19) if x != y else 0
            for k, c in enumerate(base):
                v = c + noise + mix * (PALETTE[x][x][k] - PALETTE[y][y][k])
                raw.append(max(0, min(255, round(v))))

    def chunk(tag, payload):
        return (
            struct.pack(">I", len(payload))
            + tag
            + payload
            + struct.pack(">I", zlib.crc32(tag + payload))
        )

    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", n, n, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )


def normal(v):
    d = hypot(*v)
    return tuple(i / d for i in v)


def cross(a, b):
    x, y, z = a
    i, j, k = b
    return normal((y * k - z * j, z * i - x * k, x * j - y * i))


class Mesh:
    def __init__(self, name):
        self.name = name
        self.p, self.n, self.uv, self.ao, self.faces = [], [], [], [], []

    def point(self, pos, n, uv, value):
        self.p.append(pos)
        self.n.append(n)
        self.uv.append(uv)
        self.ao.append((value, value, value))
        return len(self.p) - 1

    def quad(self, a, b, c, d):
        self.faces.extend((a, b, c, a, c, d))

    def fabric(self, fn, cols, rows):
        # Offset both faces along a central surface's smooth differential normals.
        grid = []
        for j in range(rows + 1):
            row = []
            for i in range(cols + 1):
                u, v = i / cols, j / rows
                p, uv, shade = fn(u, v)

                def diff(a, b, u=u, v=v):
                    return tuple(map(sub, fn(u + a, v + b)[0], fn(u - a, v - b)[0]))

                n = cross(diff(0.001, 0), diff(0, 0.001))
                for sign in (1, -1):
                    pos = tuple(p[k] + 0.002 * sign * n[k] for k in range(3))
                    self.point(pos, tuple(sign * x for x in n), uv, shade)
                row.append(len(self.p) - 2)
            grid.append(row)
        for j in range(rows):
            for i in range(cols):
                a, b = grid[j][i : i + 2]
                d, c = grid[j + 1][i : i + 2]
                self.quad(a, b, c, d)
                self.quad(d + 1, c + 1, b + 1, a + 1)
        edges = [grid[0], grid[-1][::-1]]
        if self.name != "Collar":
            edges += [[row[-1] for row in grid], [row[0] for row in reversed(grid)]]
        for edge in edges:
            previous = None
            for i, a in enumerate(edge):
                tangent = map(
                    sub, self.p[edge[min(len(edge) - 1, i + 1)]], self.p[edge[max(i - 1, 0)]]
                )
                n = cross(tangent, self.n[a])
                current = self.point(self.p[a], n, self.uv[a], 0.85)
                self.point(self.p[a + 1], n, self.uv[a], 0.85)
                if previous is not None:
                    self.quad(previous, previous + 1, current + 1, current)
                previous = current


def collar(u, v):
    a = u * tau
    h = v - 0.5
    front = (1 + cos(a)) / 2
    wave = 2.24 * v + 0.17 * sin(2 * a + v) + 0.18 * sin(a - 2 * v)
    fold = 0.014 * sin(tau * wave) + 0.003 * sin(2 * tau * wave + 1)
    r = 0.142 - 0.061 * h + 0.015 * cos(pi * h) + fold
    x = (r + 0.016) * sin(a)
    y = (
        0.413
        - 0.097 * front**2
        + 0.023 * sin(a + v)
        + 0.017 * sin(2 * a - 0.8)
        + h * (0.162 + 0.05 * front)
    )
    z = (r + front * 0.028) * cos(a) - 0.012
    return (x, y, z), (u * 4 + 0.05, v * 0.93 + 0.03), 0.88 + fold * 6


def tail(u, v, side):
    # v=0 is the hem. Gather the upper corners into the cowl.
    w = u - 0.5
    length = 0.743 if side < 0 else 0.592
    y = 0.317 - length * (1 - v) + w * side * 0.028 * (1 - v) + 0.008 * cos(5 * u + side) * (1 - v)
    span = 0.212 - 0.101 * v**3
    x = side * (0.092 - 0.047 * v**2) + 0.012 * sin(5 * v + 1.3 * side) + span * w
    wave = tau * (2.36 * u + 0.14 * sin(v * 4 + side) + 0.17 * v * side)
    fold = (0.009 + 0.012 * v**2) * sin(wave) + 0.004 * sin(2 * wave + v * 5)
    z = (
        (0.119 if side < 0 else 0.047)
        + 0.022 * sin(5 * v + side)
        + fold
        - 0.045 * w * w
        + 0.054 * w * sin(5 * v + side)
    )
    # Tuck the gathered ends against the inner face of the lower neck fold.
    if v > 0.55:
        a = side * 0.352 + w * 0.70
        (cx, cy, cz), _, _ = collar(a / tau, 0.29)
        t = (v - 0.55) / 0.45
        blend = t * t * (3 - 2 * t)
        x += (cx - x) * blend
        z += (cz - z - 0.002) * blend
        y += (cy - 0.317) * t**1.5
    shade = 0.93 + fold * 3.2 - 0.28 * v**8
    if side > 0:
        shade -= 0.15 * exp(-u * 9)
    return (x, y, z), (0.84 * (u if side < 0 else 1 - u), v * length / 0.252 - 0.121), shade


def fringes(side):
    mesh = Mesh("LongFringe" if side < 0 else "ShortFringe")
    rng = Random(788 + side)
    for strand in range(32):
        u = (strand + 0.5) / 32
        (x, y, z), uv, _ = tail(u, 0, side)
        length = rng.uniform(0.06, 0.073)
        phase = rng.uniform(0, tau)
        dx = rng.uniform(-0.004, 0.004)
        dz = rng.uniform(-0.007, 0.007)
        for j in range(37):
            t = j / 36
            cx = x + dx * t + 0.0016 * sin(t * 5 + phase) * t + 0.004 * t * side
            cz = z + dz * t + 0.0025 * sin(t * 8 + phase) * t
            radius = 0.00146 * (1 + 0.55 * exp(-t * 24) - 0.48 * t**10)
            for k in range(8):
                a = k * tau / 8
                twist = 2 * a - 7 * tau * t + phase
                r = radius * (1 + 0.13 * cos(twist))
                p = (cx + r * cos(a), y + 0.001 - t * length, cz + r * sin(a))
                n = normal(
                    (
                        cos(a) + 0.25 * sin(a) * sin(twist),
                        -0.12 * t**12,
                        sin(a) - 0.25 * cos(a) * sin(twist),
                    )
                )
                mesh.point(p, n, (uv[0], 0.59 + 0.11 * t), 0.86 + 0.12 * cos(twist))
            if j:
                start = len(mesh.p) - 16
                for k in range(8):
                    a = start + k
                    b = start + (k + 1) % 8
                    mesh.quad(a, b, b + 8, a + 8)
        for k in range(1, 7):
            a = len(mesh.p) - 8
            mesh.faces.extend((a, a + k, a + k + 1))
    return mesh


def export(items):
    data = bytearray()
    doc = {
        "asset": {"version": "2.0", "generator": "OpenLive woven check"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(items)))}],
        "nodes": [],
        "meshes": [],
        "bufferViews": [],
        "accessors": [],
        "materials": [
            {
                "name": "Camel twill",
                "doubleSided": True,
                "pbrMetallicRoughness": {
                    "baseColorTexture": {"index": 0},
                    "roughnessFactor": 0.94,
                    "metallicFactor": 0,
                },
            }
        ],
        "textures": [{"source": 0}],
    }

    def add(raw):
        doc["bufferViews"].append({"buffer": 0, "byteOffset": len(data), "byteLength": len(raw)})
        data.extend(raw)
        data.extend(bytes(-len(raw) % 4))
        return len(doc["bufferViews"]) - 1

    def attr(values, width):
        if width == 1:
            raw = struct.pack(f"<{len(values)}H", *values)
        else:
            raw = b"".join(struct.pack(f"<{width}f", *p) for p in values)
        entry = {
            "bufferView": add(raw),
            "componentType": 5123 if width == 1 else 5126,
            "type": "SCALAR" if width == 1 else f"VEC{width}",
            "count": len(values),
        }
        if width == 3:
            axes = list(zip(*values, strict=True))
            entry.update(min=list(map(min, axes)), max=list(map(max, axes)))
        doc["accessors"].append(entry)
        return len(doc["accessors"]) - 1

    bounds = list(zip(*(p for item in items for p in item.p), strict=True))
    center = [(min(axis) + max(axis)) / 2 for axis in bounds]
    print("Size", [max(axis) - min(axis) for axis in bounds], "center", center, flush=True)
    for i, item in enumerate(items):
        item.p = [tuple(map(sub, p, center)) for p in item.p]
        print(item.name, len(item.p), len(item.faces) // 3, flush=True)
        doc["nodes"].append({"name": item.name, "mesh": i})
        doc["meshes"].append(
            {
                "name": item.name,
                "primitives": [
                    {
                        "attributes": {
                            "POSITION": attr(item.p, 3),
                            "NORMAL": attr(item.n, 3),
                            "TEXCOORD_0": attr(item.uv, 2),
                            "COLOR_0": attr(item.ao, 3),
                        },
                        "indices": attr(item.faces, 1),
                        "material": 0,
                    }
                ],
            }
        )
    doc["images"] = [{"bufferView": add(weave()), "mimeType": "image/png"}]
    doc["buffers"] = [{"byteLength": len(data)}]
    meta = json.dumps(doc, separators=(",", ":")).encode()
    meta += b" " * (-len(meta) % 4)
    output = Path(__file__).resolve().parents[1] / "dist" / "scarf.glb"
    output.parent.mkdir(exist_ok=True)
    output.write_bytes(
        struct.pack("<4sIII4s", b"glTF", 2, len(data) + len(meta) + 28, len(meta), b"JSON")
        + meta
        + struct.pack("<I4s", len(data), b"BIN\0")
        + data
    )
    print(output.stat().st_size)


if __name__ == "__main__":
    neck = Mesh("Collar")
    neck.fabric(collar, 144, 42)
    long, short = Mesh("LongTail"), Mesh("ShortTail")
    long.fabric(lambda u, v: tail(u, v, -1), 48, 96)
    short.fabric(lambda u, v: tail(u, v, 1), 48, 84)
    export([neck, long, short, fringes(-1), fringes(1)])
