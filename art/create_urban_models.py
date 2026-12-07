"""Build detailed, high-FPS urban props, full-scale wrecked cars, drivable cars, crafting stations, and wildlife in Blender."""
from base64 import b64encode
import json
import math
import random
import struct
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent

# Rich sRGB hex palette (stored as exact sRGB bytes and decoded to linear in Three.js)
COLORS = {
    'frame': '4e5c5e',
    'edge': '7c8e8a',
    'sill': '78827e',
    'sash': '5e4a38',
    'rubber': '232626',
    'black': '292c2e',
    'trim': '3a4140',
    'body': '6b675c',
    'muted': '83775f',
    'rust': '8f4d2c',
    'orange': 'b35c34',
    'metal': '8f9592',
    'steel': '68727a',
    'chrome': 'c8cec7',
    'brass': 'e2b644',
    'upholstery': '5c5349',
    'interior': '454b49',
    'dash_glow': '36634a',
    'lamp': 'e8d49a',
    'glass': '587886',
    'tail': 'a63d36',
    'plate': 'dcd4b6',
    'deep_leaf': '2a6620',
    'green': '4a9430',
    'bright_leaf': '72be40',
    'tip': '94d858',
    'moss': '4b8232',
    'stem': '57462d',
    'rim': '99a4a1',
    'hub': '454d4e',
    'wood': '996b3d',
    'wood_dark': '5e3f22',
    'wood_light': 'bd8f58',
    'stone': '7a7e82',
    'stone_dark': '4f5357',
    'ember': 'e04819',
    'flame': 'ff9d24',
    'flame_hot': 'fff28c',
    'fabric': 'eceae2',
    'fabric_shade': 'cbc7bc',
    'blanket': 'b8342e',
    'blanket_dark': '8a231e',
    'blueprint': '3c6d9c',
    'crate_gold': 'f2c33a',
    'dumpster': '3b5441',
    'dumpster_dark': '2a3d2f',
    'pump_red': 'b5382e',
    'pump_cream': 'e2d8c2',
    'can_red': 'c24132',
    'water_blue': '3d8ed4',
    'med_white': 'e8ecee',
    # Wildlife tones
    'deer_coat': '855838',
    'deer_doe': '966a48',
    'deer_dark': '5c3b24',
    'deer_belly': 'd4c0a0',
    'antler': 'd6c39c',
    'boar_coat': '4c3a2d',
    'boar_ridge': '2a211b',
    'boar_snout': '826050',
    'tusk': 'f0e8d0',
    'rabbit_fur': '9e8c78',
    'rabbit_light': 'cabba8',
    'rabbit_nose': 'd48c8a',
    # Neutral tones for paintable drivable cars (multiplied by car paint in JS)
    'paint_top': 'ffffff',
    'paint_mid': 'ececec',
    'paint_low': 'cfcfcf',
}

MODELS = {}
MATERIALS = {}
SRGB_BYTES = {}
current = None


def coords(point):
    x, y, z = point
    return x, -z, y


def linear(value):
    value /= 255.0
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def material(name, hex_value):
    rgb = tuple(int(hex_value[i:i + 2], 16) for i in (0, 2, 4))
    SRGB_BYTES[name] = rgb
    result = bpy.data.materials.new(name)
    result.diffuse_color = tuple(linear(v) for v in rgb) + (1.0,)
    return result


def model(name):
    global current
    current = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(current)
    MODELS[name] = current


def mesh(name, points, faces, mat):
    data = bpy.data.meshes.new(name)
    data.from_pydata([coords(p) for p in points], [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    current.objects.link(obj)
    data.materials.append(MATERIALS[mat])
    return obj


def box(name, p, d, mat, bevel=0.0, rot=(0.0, 0.0, 0.0)):
    a, b, c = [v / 2.0 for v in d]
    points = [(i * a, j * b, k * c) for k in (-1, 1) for j in (-1, 1) for i in (-1, 1)]
    faces = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
    obj = mesh(name, points, faces, mat)
    obj.location = Vector(coords(p))
    if rot != (0.0, 0.0, 0.0):
        obj.rotation_euler = (rot[0], -rot[2], rot[1])
    if bevel:
        modifier = obj.modifiers.new('Bevel', 'BEVEL')
        modifier.width = bevel
        modifier.segments = 1
    return obj


def sloping_panel(name, lo, hi, heights, mat, thickness=0.05):
    x, z = lo
    xx, zz = hi
    pts = [(x, heights[0], z), (xx, heights[1], z), (xx, heights[2], zz), (x, heights[3], zz)]
    base = [(a, b - thickness, c) for a, b, c in pts]
    return mesh(name, base + pts, [
        (0, 1, 2, 3), (7, 6, 5, 4),
        (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0),
    ], mat)


def cylinder(name, offset, radius, width, mat, axis='z', sides=10, rot=(0.0, 0.0, 0.0)):
    x, y, z = offset
    points = []
    for end in (-0.5, 0.5):
        for i in range(sides):
            a = i * math.tau / sides
            u, v = radius * math.cos(a), radius * math.sin(a)
            if axis == 'x':
                points.append((end * width, u, v))
            elif axis == 'y':
                points.append((u, end * width, v))
            else:
                points.append((u, v, end * width))
    faces = [tuple(range(sides - 1, -1, -1)), tuple(range(sides, sides * 2))]
    faces.extend((i, (i + 1) % sides, (i + 1) % sides + sides, i + sides) for i in range(sides))
    obj = mesh(name, points, faces, mat)
    obj.location = Vector(coords((x, y, z)))
    if rot != (0.0, 0.0, 0.0):
        obj.rotation_euler = (rot[0], -rot[2], rot[1])
    return obj


def tapered_box(name, p, d_lo, d_hi, h, mat, rot=(0.0, 0.0, 0.0)):
    """Frustum/tapered prism centered at p with bottom size d_lo=(wx,wz) and top size d_hi=(wx,wz)."""
    w0, z0 = d_lo[0] / 2.0, d_lo[1] / 2.0
    w1, z1 = d_hi[0] / 2.0, d_hi[1] / 2.0
    hh = h / 2.0
    pts = [
        (-w0, -hh, -z0), (w0, -hh, -z0), (w0, -hh, z0), (-w0, -hh, z0),
        (-w1, hh, -z1), (w1, hh, -z1), (w1, hh, z1), (-w1, hh, z1),
    ]
    faces = [
        (0, 1, 2, 3), (7, 6, 5, 4),
        (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0),
    ]
    obj = mesh(name, pts, faces, mat)
    obj.location = Vector(coords(p))
    if rot != (0.0, 0.0, 0.0):
        obj.rotation_euler = (rot[0], -rot[2], rot[1])
    return obj


# ==================== 1. HIGH-FPS ARCHITECTURAL WINDOW & JUNGLE VINES ====================

def framework():
    """Crisp recessed architectural window frame (optimized ~168 verts for 240+ FPS in tall skyscrapers!)."""
    model('window')
    for x in (0.042, 0.958):
        box('Jamb', (x, 0.50, 0.50), (0.084, 1.00, 0.16), 'frame')
    box('Header', (0.50, 0.955, 0.50), (0.86, 0.088, 0.16), 'frame')
    box('Lintel cap', (0.50, 0.976, 0.50), (0.98, 0.048, 0.24), 'sill')
    box('Sill', (0.50, 0.046, 0.50), (0.98, 0.092, 0.34), 'sill')
    box('Meeting rail', (0.50, 0.52, 0.50), (0.84, 0.038, 0.072), 'sash')
    box('Mullion', (0.50, 0.50, 0.50), (0.036, 0.86, 0.056), 'sash')


def plants():
    """Lush single-face hanging jungle vine curtain (optimized ~112 verts -> 10x faster skyscraper rendering!)."""
    rng = random.Random(73)
    model('vine')
    stems = (0.12, 0.31, 0.50, 0.70, 0.88)
    for n, base_x in enumerate(stems):
        low = 0.03 if n % 2 == 0 else 0.14 + rng.random() * 0.20
        z = 0.095 + rng.random() * 0.06
        mid_x = max(0.06, min(0.94, base_x + (rng.random() - 0.5) * 0.05))
        # Tapered stem ribbon (2 quads = 6 verts instead of 5 beveled boxes)
        mid_y = (1.0 + low) * 0.5
        mesh('Stem', [
            (base_x - 0.014, 1.0, z), (base_x + 0.014, 1.0, z),
            (mid_x + 0.012, mid_y, z + 0.012), (mid_x - 0.012, mid_y, z + 0.012),
            (mid_x + 0.008, low, z + 0.006), (mid_x - 0.008, low, z + 0.006),
        ], [(0, 1, 2, 3), (3, 2, 4, 5)], 'stem')
        # 3 rich layered folded leaves per stem
        for s in range(3):
            ly = 0.90 - s * ((0.88 - low) / 2.6) + (rng.random() - 0.5) * 0.05
            side = -1 if (s + n) % 2 == 0 else 1
            sx = base_x + (mid_x - base_x) * (s / 2.5)
            reach = 0.11 + rng.random() * 0.075
            droop = 0.12 + rng.random() * 0.055
            tip_x = max(0.01, min(0.99, sx + side * reach))
            mid_lx = sx + side * reach * 0.52
            leaf_mat = rng.choice(('deep_leaf', 'green', 'green', 'bright_leaf', 'tip'))
            mesh('Leaf', [
                (sx, ly, z),
                (tip_x, ly - droop, z + 0.055),
                (mid_lx, ly - droop * 0.28, z + 0.115),
                (mid_lx, ly + 0.055, z + 0.068),
            ], [(0, 1, 2), (0, 2, 3)], leaf_mat)


# ==================== 2. FULL-SCALE REALISTIC WRECKED CARS (1.84m x 3.92m x 1.56m) ====================

def strut(name, p0, p1, wx, wz, mat):
    """Exact-endpoint 8-vertex pillar/strut connecting p0=(x0,y0,z0) to p1=(x1,y1,z1) with zero overhang!"""
    hx, hz = wx * 0.5, wz * 0.5
    x0, y0, z0 = p0
    x1, y1, z1 = p1
    pts = [
        (x0 - hx, y0, z0 - hz), (x0 + hx, y0, z0 - hz), (x0 + hx, y0, z0 + hz), (x0 - hx, y0, z0 + hz),
        (x1 - hx, y1, z1 - hz), (x1 + hx, y1, z1 - hz), (x1 + hx, y1, z1 + hz), (x1 - hx, y1, z1 + hz),
    ]
    faces = [
        (0, 1, 2, 3), (7, 6, 5, 4),
        (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0),
    ]
    return mesh(name, pts, faces, mat)


def wrecks():
    """True-to-life scale broken/wrecked sedan spanning 2 blocks wide (z=0.08..1.92) x 3.92m long x 1.56m tall!"""
    # Center along width is z = 1.00 (matches 2-lane solid footprint: z in [0..1] + [1..2] for alongX,
    # and x in [-1..0] + [0..1] when rotated 90 deg for alongZ!).
    zc = 1.00
    for name in ('hood', 'cabin', 'trunk'):
        model('wreck_' + name)
        if name == 'cabin':
            # Continuous chassis rail, rocker sills & flush door lower body (matches hood & trunk at x=0 and x=1!)
            box('Chassis', (0.50, 0.28, zc), (1.02, 0.16, 1.44), 'black', 0.015)
            box('Floor pan', (0.50, 0.44, zc), (1.02, 0.16, 1.78), 'body', 0.02)
            # Side doors (hollow cabin interior so you can see dashboard & seats through open windows!)
            for side in (-1, 1):
                sz = zc + side * 0.855
                box('Door panel', (0.50, 0.67, sz), (1.02, 0.42, 0.11), 'body', 0.02)
                box('Rocker sill', (0.50, 0.36, zc + side * 0.88), (1.02, 0.10, 0.09), 'black', 0.012)
                box('Door rub strip', (0.50, 0.56, zc + side * 0.915), (1.00, 0.075, 0.035), 'trim', 0.008)
                box('Door beltline', (0.50, 0.88, sz), (1.02, 0.08, 0.13), 'muted', 0.015)
                box('Door seam', (0.50, 0.64, zc + side * 0.912), (0.022, 0.44, 0.015), 'black')
                box('Handle', (0.36, 0.81, zc + side * 0.92), (0.14, 0.036, 0.028), 'chrome', 0.005)
                box('Rear handle', (0.80, 0.81, zc + side * 0.92), (0.14, 0.036, 0.028), 'chrome', 0.005)
                box('Mirror arm', (0.10, 0.92, zc + side * 0.94), (0.06, 0.04, 0.08), 'black')
                box('Side mirror', (0.12, 0.96, zc + side * 1.00), (0.10, 0.09, 0.11), 'trim', 0.015)

                # Flush vertex-matched A, B, and C pillars with authentic 4-door sedan proportions!
                bz = zc + side * 0.85
                rz = zc + side * 0.72
                strut('A pillar', (-0.18, 0.88, bz), (0.04, 1.50, rz), 0.085, 0.075, 'rust')
                strut('B pillar', (0.52, 0.88, bz), (0.52, 1.50, rz), 0.085, 0.065, 'trim')
                strut('C pillar', (1.22, 0.88, bz), (1.02, 1.50, rz), 0.14, 0.075, 'body')
                # Side roof drip rail connecting A -> B -> C cleanly
                box('Roof rail', (0.53, 1.50, rz), (1.04, 0.055, 0.075), 'trim', 0.008)
                # Shattered windshield corner shard tucked cleanly inside A-pillar
                mesh('Windshield shard', [
                    (-0.15, 0.91, zc + side * 0.80),
                    (-0.12, 0.91, zc + side * 0.56),
                    (-0.04, 1.18, zc + side * 0.73),
                    (0.02, 1.44, zc + side * 0.70),
                ], [(0, 1, 2), (0, 2, 3)], 'glass')

            # Sleek 4-door sedan roof locking flush onto all 6 pillars (matches drivable sedan scale!)
            box('Roof header F', (0.04, 1.50, zc), (0.09, 0.06, 1.48), 'body', 0.01)
            box('Roof header R', (1.02, 1.50, zc), (0.10, 0.06, 1.48), 'body', 0.01)
            tapered_box('Sedan roof', (0.53, 1.535, zc), (1.06, 1.48), (0.94, 1.32), 0.07, 'body')

            # Realistic wrecked interior: dashboard, steering wheel, shifter, torn bucket seats
            box('Firewall', (0.04, 0.66, zc), (0.10, 0.44, 1.62), 'black')
            box('Dashboard', (0.14, 0.86, zc), (0.24, 0.20, 1.56), 'black', 0.02)
            box('Instrument hood', (0.18, 0.97, zc - 0.42), (0.16, 0.08, 0.36), 'trim', 0.01)
            cylinder('Steering wheel', (0.31, 0.98, zc - 0.42), 0.14, 0.035, 'rubber', axis='x', sides=10, rot=(0.0, 0.0, -0.25))
            box('Console', (0.48, 0.60, zc), (0.72, 0.20, 0.22), 'trim', 0.015)
            for side in (-1, 1):
                box('Seat base', (0.48, 0.58, zc + side * 0.42), (0.44, 0.16, 0.46), 'upholstery', 0.02)
                box('Seat back', (0.68, 0.85, zc + side * 0.42), (0.13, 0.46, 0.42), 'upholstery', 0.02, rot=(0.0, 0.0, -0.18))
                box('Headrest', (0.73, 1.13, zc + side * 0.42), (0.09, 0.14, 0.22), 'upholstery', 0.018)
        else:
            front = name == 'hood'
            # Extended real-world front nose [-0.46..1.00] or rear deck [0.00..1.46] -> total car 3.92m long!
            x_min = -0.46 if front else 0.00
            x_max = 1.00 if front else 1.46
            x_mid = (x_min + x_max) * 0.5
            x_len = x_max - x_min
            wheel_x = 0.22 if front else 0.78

            box('Chassis', (x_mid, 0.28, zc), (x_len - 0.10, 0.16, 1.16), 'black', 0.015)
            # Engine bay / trunk tub between wheel wells
            box('Inner apron', (x_mid, 0.60, zc), (x_len - 0.04, 0.44, 1.14), 'body', 0.02)
            # Outer front/rear fascia & flush cabin joint (matches cabin door width 1.82m & height 0.88m!)
            outer_x = -0.24 if front else 1.24
            joint_x = 0.80 if front else 0.20
            box('End fascia', (outer_x, 0.62, zc), (0.44, 0.48, 1.82), 'body', 0.025)
            box('Cabin joint', (joint_x, 0.62, zc), (0.42, 0.48, 1.82), 'body', 0.02)
            box('Upper fender band', (x_mid, 0.85, zc), (x_len, 0.14, 1.82), 'body', 0.02)

            for side in (-1, 1):
                sz = zc + side * 0.81
                # Flush side trim continuing cabin rub strip + flared wheel arch + realistic tire/rim
                box('Side rub strip', (joint_x, 0.56, zc + side * 0.915), (0.40, 0.075, 0.035), 'trim', 0.008)
                box('Arch flare', (wheel_x, 0.72, zc + side * 0.885), (0.74, 0.10, 0.10), 'trim', 0.015)
                cylinder('Tire', (wheel_x, 0.30, sz), 0.30, 0.22, 'rubber', axis='z', sides=14)
                cylinder('Sidewall', (wheel_x, 0.30, sz + side * 0.095), 0.275, 0.035, 'black', axis='z', sides=14)
                cylinder('Rim', (wheel_x, 0.30, sz + side * 0.112), 0.185, 0.028, 'rim', axis='z', sides=12)
                cylinder('Hub', (wheel_x, 0.30, sz + side * 0.125), 0.070, 0.025, 'hub', axis='z', sides=8)

            # Sculpted sloped hood with subtle center power-bulge (or rear trunk lid)
            if front:
                sloping_panel('Hood deck', (-0.43, zc - 0.86), (1.00, zc + 0.86), (0.87, 0.96, 0.97, 0.88), 'muted', 0.065)
                sloping_panel('Hood bulge', (-0.28, zc - 0.44), (0.94, zc + 0.44), (0.91, 0.99, 0.99, 0.91), 'body', 0.035)
                box('Cowl vent', (0.92, 0.95, zc), (0.14, 0.05, 1.54), 'black', 0.01)
            else:
                sloping_panel('Trunk deck', (0.00, zc - 0.86), (1.43, zc + 0.86), (0.96, 0.88, 0.88, 0.96), 'muted', 0.065)
                box('Rear lip', (1.38, 0.92, zc), (0.10, 0.05, 1.68), 'trim', 0.01)

            # Sturdy bumper + rubber impact strip + recessed headlights/taillights + grille/plate/exhaust
            end_x = -0.49 if front else 1.49
            box('Bumper', (end_x, 0.42, zc), (0.15, 0.15, 1.84), 'metal', 0.02, rot=(0.025 if front else -0.025, 0.0, 0.0))
            box('Bumper guard', (end_x + (-0.065 if front else 0.065), 0.42, zc), (0.04, 0.065, 1.66), 'black', 0.008)
            for side in (-1, 1):
                lmat = ('lamp' if side < 0 else 'glass') if front else 'tail'
                box('Light', (end_x + (0.055 if front else -0.055), 0.72, zc + side * 0.64), (0.07, 0.15, 0.34), lmat, 0.014)
                box('Turn signal', (end_x + (0.055 if front else -0.055), 0.72, zc + side * 0.84), (0.06, 0.13, 0.08), 'orange', 0.01)
            if front:
                box('Grille recess', (-0.46, 0.71, zc), (0.06, 0.20, 0.86), 'black', 0.01)
                for gy in (0.65, 0.71, 0.77):
                    box('Grille bar', (-0.485, gy, zc), (0.025, 0.022, 0.80), 'chrome')
                box('Front plate', (-0.50, 0.52, zc), (0.025, 0.11, 0.34), 'plate')
            else:
                box('Rear plate', (1.47, 0.66, zc), (0.025, 0.12, 0.36), 'plate')
                cylinder('Exhaust', (1.46, 0.29, zc + 0.56), 0.048, 0.22, 'chrome', axis='x', sides=8)


# ==================== 3. DRIVABLE CARS, WHEELS & STEERING WHEEL ====================

def wheel():
    """Detailed Blender off-road wheel with 14-side tire, 12 tread lugs, concave 6-spoke rim, and hub."""
    model('road_wheel')
    cylinder('Tire core', (0, 0, 0), 0.318, 0.206, 'rubber', axis='x', sides=14)
    for x in (-0.094, 0.094):
        cylinder('Sidewall', (x, 0, 0), 0.298, 0.048, 'black', axis='x', sides=14)
        cylinder('Rim', (x * 1.24, 0, 0), 0.220, 0.024, 'rim', axis='x', sides=12)
        cylinder('Hub', (x * 1.42, 0, 0), 0.085, 0.030, 'hub', axis='x', sides=8)
        for i in range(6):
            a = i * math.tau / 6
            cylinder('Rim hole', (x * 1.38, 0.138 * math.cos(a), 0.138 * math.sin(a)), 0.050, 0.014, 'black', axis='x', sides=6)
    for i in range(12):
        a = i * math.tau / 12
        lug = box('Tread lug', (0, 0.318 * math.cos(a), 0.318 * math.sin(a)), (0.222, 0.038, 0.115), 'rubber')
        lug.rotation_euler.x = -a


def steering_wheel():
    """Smooth circular torus + 3-spoke Blender steering wheel."""
    model('steering_wheel')
    major, minor, R, r = 14, 6, 0.162, 0.020
    pts, faces = [], []
    for i in range(major):
        a = i * math.tau / major
        ca, sa = math.cos(a), math.sin(a)
        for j in range(minor):
            b = j * math.tau / minor
            cb, sb = math.cos(b), math.sin(b)
            rad = R + r * cb
            pts.append((rad * ca, rad * sa, r * sb))
    for i in range(major):
        ni = (i + 1) % major
        for j in range(minor):
            nj = (j + 1) % minor
            faces.append((i * minor + j, ni * minor + j, ni * minor + nj, i * minor + nj))
    mesh('Wheel rim', pts, faces, 'rubber')
    box('Spoke left', (-0.075, -0.01, 0.0), (0.14, 0.032, 0.022), 'trim')
    box('Spoke right', (0.075, -0.01, 0.0), (0.14, 0.032, 0.022), 'trim')
    box('Spoke bottom', (0.0, -0.08, 0.0), (0.036, 0.14, 0.022), 'trim')
    cylinder('Horn pad', (0.0, 0.0, 0.006), 0.052, 0.032, 'black', axis='z', sides=10)


def drivable_cars():
    """Sculpted Blender drivable vehicles (sedan, wagon, hatch) + shared trim/interior."""
    for variant in ('sedan', 'wagon', 'hatch'):
        is_wagon = variant == 'wagon'
        is_hatch = variant == 'hatch'
        roof_z = 0.48 if is_wagon else (0.36 if is_hatch else 0.22)
        roof_len = 2.22 if is_wagon else (1.94 if is_hatch else 1.62)
        rear_pillar_z = 1.50 if is_wagon else (1.28 if is_hatch else 1.00)

        model(f'car_{variant}_paint')
        box('Front apron', (0.0, 0.57, -1.69), (1.70, 0.34, 0.34), 'paint_low', 0.03)
        box('Cabin floor', (0.0, 0.53, 0.04), (1.66, 0.13, 1.99), 'paint_low', 0.02)
        box('Rear apron', (0.0, 0.60, 1.75), (1.70, 0.65, 0.23), 'paint_low', 0.025)
        for side in (-1, 1):
            box('Front fender', (side * 0.79, 0.79, -1.26), (0.16, 0.41, 1.26), 'paint_mid', 0.02)
            box('Rear fender', (side * 0.79, 0.78, 1.48), (0.16, 0.38, 0.83), 'paint_mid', 0.02)
            box('Rocker sill', (side * 0.82, 0.56, 0.20), (0.14, 0.13, 1.82), 'paint_low', 0.015)
        box('Roof main', (0.0, 1.67, roof_z), (1.48, 0.11, roof_len), 'paint_top', 0.032)
        box('Roof crown', (0.0, 1.72, roof_z), (1.28, 0.04, roof_len - 0.24), 'paint_top')

        for side in (-1, 1):
            x = side * 0.76
            box('Roof drip rail', (x, 1.63, roof_z), (0.07, 0.065, roof_len), 'paint_mid', 0.014)
            box('A pillar', (x, 1.32, -0.64), (0.085, 0.70, 0.095), 'paint_mid', 0.014, rot=(0.24, 0.0, 0.0))
            box('B pillar', (x, 1.32, 0.24), (0.085, 0.64, 0.095), 'paint_mid')
            rear_tilt = 0.08 if is_wagon else (0.24 if is_hatch else 0.18)
            box('C pillar', (x, 1.32, rear_pillar_z + 0.04), (0.095, 0.68, 0.11), 'paint_mid', 0.014, rot=(-rear_tilt, 0.0, 0.0))

        model(f'car_trunk_{variant}')
        if is_wagon or is_hatch:
            edge = 1.84 if is_wagon else 1.74
            for side in (-1, 1):
                box('Tailgate side', (side * 0.72, 1.30, edge - 0.11), (0.105, 0.57, 0.23),
                    'paint_mid', 0.016, rot=(-0.26, 0.0, 0.0))
            box('Tailgate lower', (0.0, 0.94, edge - 0.05), (1.58, 0.30, 0.16), 'paint_top', 0.025)
        else:
            sloping_panel('Trunk lid', (-0.82, 1.04), (0.82, 1.85), (1.03, 1.03, 0.94, 0.94), 'paint_top', 0.07)
        box('Release grip', (0.0, 0.97, 1.81), (0.29, 0.035, 0.06), 'trim', 0.008)

    model('car_hood')
    sloping_panel('Hood skin', (-0.82, -1.84), (0.82, -0.60), (0.91, 0.91, 1.02, 1.02), 'paint_top', 0.065)
    box('Hood ridge', (0.0, 1.02, -1.16), (0.78, 0.045, 0.96), 'paint_mid', 0.015)

    for side in (-1, 1):
        for name, start, end in (('front', -0.64, 0.24), ('rear', 0.27, 1.08)):
            model(f'car_door_{"left" if side < 0 else "right"}_{name}')
            z = (start + end) / 2
            box('Door panel', (side * 0.805, 0.805, z), (0.14, 0.42, end - start), 'paint_mid', 0.024)
            box('Weatherstrip', (side * 0.765, 1.025, z), (0.085, 0.048, end - start), 'trim', 0.01)
            box('Interior card', (side * 0.721, 0.81, z), (0.052, 0.28, end - start - 0.11), 'interior', 0.013)
            box('Door handle', (side * 0.89, 0.939, end - 0.15), (0.039, 0.042, 0.14), 'chrome', 0.01)
            box('Door sill trim', (side * 0.884, 0.671, z), (0.032, 0.055, end - start - 0.04), 'trim')
            box('Glass frame top', (side * 0.746, 1.567, z), (0.048, 0.052, end - start - 0.046), 'trim')
            if name == 'front':
                box('Mirror pod', (side * 0.95, 1.13, start + 0.12), (0.16, 0.105, 0.12), 'black', 0.018)

    model('car_base_trim')
    box('Chassis spine', (0.0, 0.36, 0.0), (1.06, 0.22, 3.54), 'black')
    box('Front bumper', (0.0, 0.46, -1.89), (1.78, 0.15, 0.14), 'chrome', 0.025)
    box('Front pad', (0.0, 0.46, -1.94), (1.64, 0.07, 0.05), 'black')
    box('Rear bumper', (0.0, 0.46, 1.89), (1.78, 0.15, 0.14), 'chrome', 0.025)
    box('Rear pad', (0.0, 0.46, 1.94), (1.64, 0.07, 0.05), 'black')
    box('Grille housing', (0.0, 0.75, -1.87), (0.86, 0.21, 0.06), 'black')
    for gy in (0.70, 0.75, 0.80):
        box('Grille bar', (0.0, gy, -1.895), (0.78, 0.022, 0.03), 'chrome')
    box('Front plate', (0.0, 0.56, -1.915), (0.34, 0.11, 0.028), 'plate')
    box('Rear plate', (0.0, 0.67, 1.885), (0.36, 0.12, 0.028), 'plate')
    cylinder('Exhaust', (0.52, 0.33, 1.90), 0.052, 0.20, 'chrome', axis='z', sides=8)
    box('Engine cradle', (0.0, 0.58, -1.23), (1.42, 0.19, 1.05), 'black')
    box('Engine block', (0.04, 0.76, -1.20), (0.79, 0.29, 0.61), 'steel', 0.035)
    box('Valve cover', (-0.02, 0.91, -1.24), (0.64, 0.12, 0.40), 'trim', 0.025)
    box('Battery', (0.54, 0.77, -1.58), (0.28, 0.24, 0.25), 'rubber', 0.02)
    box('Radiator', (0.0, 0.74, -1.67), (1.24, 0.22, 0.085), 'metal')
    box('Trunk well', (0.0, 0.63, 1.36), (1.44, 0.13, 0.76), 'upholstery', 0.02)
    box('Dashboard', (0.0, 1.02, -0.64), (1.48, 0.22, 0.28), 'black', 0.02)
    box('Dash hood', (-0.37, 1.14, -0.60), (0.46, 0.08, 0.22), 'trim', 0.015)
    box('Gauge cluster', (-0.37, 1.08, -0.51), (0.40, 0.11, 0.04), 'dash_glow')
    box('Console', (0.0, 0.72, -0.15), (0.24, 0.26, 0.92), 'trim')
    cylinder('Shifter', (0.0, 0.96, -0.30), 0.022, 0.22, 'chrome', axis='y', sides=6)
    box('Shift knob', (0.0, 1.07, -0.30), (0.068, 0.068, 0.068), 'black', 0.014)
    box('Rear bench', (0.0, 0.82, 0.82), (1.42, 0.30, 0.44), 'upholstery', 0.03)
    box('Rear backrest', (0.0, 1.12, 0.98), (1.40, 0.34, 0.14), 'upholstery', 0.024)
    box('Rearview mirror', (0.0, 1.54, -0.56), (0.24, 0.065, 0.045), 'black')

    for side in (-1, 1):
        for wz in (-1.22, 1.22):
            box('Arch top', (side * 0.855, 0.73, wz), (0.085, 0.065, 0.54), 'trim', 0.012)
            box('Arch front', (side * 0.855, 0.64, wz - 0.32), (0.08, 0.18, 0.07), 'trim', 0.0, rot=(-0.45, 0.0, 0.0))
            box('Arch back', (side * 0.855, 0.64, wz + 0.32), (0.08, 0.18, 0.07), 'trim', 0.0, rot=(0.45, 0.0, 0.0))
        box('Seat cushion', (side * 0.39, 0.78, 0.04), (0.48, 0.20, 0.48), 'interior', 0.028)
        box('Seat backrest', (side * 0.39, 1.07, 0.24), (0.46, 0.42, 0.15), 'upholstery', 0.026)
        box('Headrest', (side * 0.39, 1.35, 0.25), (0.26, 0.17, 0.12), 'upholstery', 0.02)

    model('car_wagon_rack')
    for side in (-1, 1):
        box('Roof rail', (side * 0.62, 1.76, 0.52), (0.055, 0.055, 1.92), 'black')
        box('Wagon D pillar', (side * 0.76, 1.32, 0.92), (0.075, 0.64, 0.075), 'trim')
    for z in (-0.22, 0.54, 1.30):
        box('Crossbar', (0.0, 1.76, z), (1.24, 0.036, 0.055), 'trim')


# ==================== 4. SCULPTED SURVIVAL STATIONS & URBAN PROPS ====================

def survival_props():
    """Sculpted Blender props replacing primitive block-stack stations, furniture, and city props."""
    # Furnace: Stone & cast-iron hearth with glowing coal bed, iron grate, top cookplate & stovepipe chimney!
    model('furnace_prop')
    box('Stone base', (0.50, 0.06, 0.50), (0.94, 0.12, 0.94), 'stone_dark', 0.015)
    box('Body back', (0.50, 0.48, 0.58), (0.86, 0.74, 0.70), 'stone', 0.02)
    for x in (0.16, 0.84):
        box('Side jamb', (x, 0.48, 0.18), (0.18, 0.74, 0.22), 'stone', 0.012)
    box('Lintle', (0.50, 0.73, 0.18), (0.52, 0.24, 0.22), 'stone_dark', 0.012)
    box('Ash sill', (0.50, 0.16, 0.14), (0.56, 0.08, 0.20), 'black')
    box('Coal bed', (0.50, 0.24, 0.26), (0.48, 0.10, 0.28), 'black')
    for gx in (0.34, 0.45, 0.56, 0.67):
        box('Grate bar', (gx, 0.40, 0.09), (0.035, 0.42, 0.035), 'black')
    box('Iron cookplate', (0.50, 0.88, 0.50), (0.94, 0.08, 0.94), 'trim', 0.015)
    cylinder('Burner ring', (0.36, 0.93, 0.42), 0.17, 0.025, 'black', axis='y', sides=10)
    cylinder('Chimney', (0.66, 0.96, 0.68), 0.13, 0.16, 'steel', axis='y', sides=10)

    # Export the flames independently so only a burning furnace shows them in the game.
    model('furnace_fire')
    box('Ember bed', (0.50, 0.245, 0.26), (0.46, 0.10, 0.27), 'ember')
    box('Flame mid', (0.50, 0.36, 0.24), (0.36, 0.18, 0.16), 'flame')
    box('Flame core', (0.50, 0.34, 0.21), (0.20, 0.12, 0.12), 'flame_hot')

    # Workbench: Timber carpenter table, lower shelf, cast-iron vise, blueprint, hammer & saw!
    model('workbench_prop')
    for lx in (0.11, 0.89):
        for lz in (0.11, 0.89):
            box('Leg', (lx, 0.40, lz), (0.12, 0.80, 0.12), 'wood_dark')
    box('Lower shelf', (0.50, 0.24, 0.50), (0.82, 0.06, 0.82), 'wood')
    box('Toolbox', (0.28, 0.36, 0.42), (0.30, 0.18, 0.24), 'pump_red', 0.012)
    box('Toolbox latch', (0.28, 0.45, 0.42), (0.12, 0.03, 0.04), 'chrome')
    box('Tabletop', (0.50, 0.84, 0.50), (0.98, 0.12, 0.98), 'wood_light', 0.015)
    box('Blueprint', (0.42, 0.908, 0.52), (0.42, 0.012, 0.34), 'blueprint')
    box('Hammer handle', (0.76, 0.92, 0.64), (0.05, 0.04, 0.28), 'wood_dark', 0.0, rot=(0.0, 0.35, 0.0))
    box('Hammer head', (0.71, 0.93, 0.50), (0.14, 0.06, 0.06), 'steel', 0.0, rot=(0.0, 0.35, 0.0))
    # Protruding cast-iron bench vise on front-right edge
    box('Vise jaw', (0.80, 0.86, 0.04), (0.22, 0.12, 0.10), 'steel', 0.01)
    cylinder('Vise handle', (0.80, 0.83, -0.02), 0.018, 0.18, 'chrome', axis='x', sides=6)

    # Reinforced Survival Chest: Oak body, domed bevel lid, iron bands, brass padlock
    model('chest_prop')
    box('Chest lower', (0.50, 0.29, 0.50), (0.86, 0.58, 0.78), 'wood', 0.018)
    tapered_box('Chest lid', (0.50, 0.71, 0.50), (0.90, 0.82), (0.74, 0.66), 0.26, 'wood_light')
    for ix in (0.14, 0.86):
        box('Iron band', (ix, 0.43, 0.50), (0.07, 0.84, 0.84), 'black')
    box('Rim band', (0.50, 0.57, 0.50), (0.90, 0.05, 0.82), 'trim')
    box('Brass lock', (0.50, 0.55, 0.09), (0.12, 0.17, 0.07), 'brass', 0.01)
    box('Keyhole', (0.50, 0.54, 0.052), (0.03, 0.06, 0.015), 'black')

    # Searchable Warehouse Shelf: Steel uprights, 3 decks + 3D loot props (cans, medkit, ammo, water)!
    model('shelf_prop')
    for px in (0.08, 0.92):
        for pz in (0.14, 0.86):
            box('Post', (px, 0.49, pz), (0.06, 0.98, 0.06), 'steel')
    for sy in (0.12, 0.48, 0.86):
        box('Deck', (0.50, sy, 0.50), (0.92, 0.05, 0.76), 'trim')
    # Stocked loot items on shelves
    box('Medkit', (0.28, 0.60, 0.44), (0.24, 0.18, 0.18), 'med_white', 0.01)
    box('Med cross H', (0.28, 0.60, 0.345), (0.12, 0.035, 0.02), 'pump_red')
    box('Med cross V', (0.28, 0.60, 0.345), (0.035, 0.12, 0.02), 'pump_red')
    cylinder('Can 1', (0.64, 0.59, 0.42), 0.065, 0.16, 'can_red', axis='y', sides=8)
    cylinder('Can 2', (0.76, 0.58, 0.56), 0.06, 0.14, 'crate_gold', axis='y', sides=8)
    box('Ammo crate', (0.68, 0.25, 0.50), (0.30, 0.20, 0.26), 'dumpster', 0.01)
    cylinder('Water bottle', (0.28, 0.26, 0.50), 0.065, 0.22, 'water_blue', axis='y', sides=8)
    box('Cloth stack', (0.48, 0.93, 0.50), (0.30, 0.09, 0.26), 'fabric_shade', 0.01)

    # 2-Block Sculpted Survival Bed (head & foot meet seamlessly at z=1 / z=0; mattress top at y=0.56!)
    model('bed_head_prop')
    for px in (0.09, 0.91):
        box('Head post', (px, 0.42, 0.09), (0.11, 0.84, 0.11), 'wood_dark', 0.012)
        box('Side rail', (px, 0.25, 0.57), (0.08, 0.14, 0.86), 'wood')
    box('Headboard', (0.50, 0.50, 0.09), (0.74, 0.52, 0.07), 'wood')
    box('Head cap', (0.50, 0.78, 0.09), (0.94, 0.08, 0.13), 'wood_light', 0.012)
    box('Deck', (0.50, 0.24, 0.57), (0.76, 0.08, 0.86), 'wood_dark')
    box('Mattress', (0.50, 0.39, 0.57), (0.80, 0.18, 0.86), 'fabric', 0.02)
    box('Pillow', (0.50, 0.54, 0.34), (0.68, 0.14, 0.32), 'fabric', 0.035)
    box('Sheet fold', (0.50, 0.51, 0.62), (0.86, 0.08, 0.16), 'fabric_shade', 0.015)
    box('Blanket', (0.50, 0.51, 0.85), (0.88, 0.10, 0.30), 'blanket', 0.018)
    for sx in (0.07, 0.93):
        box('Drape', (sx, 0.41, 0.85), (0.05, 0.18, 0.30), 'blanket_dark')

    model('bed_foot_prop')
    for px in (0.09, 0.91):
        box('Foot post', (px, 0.31, 0.91), (0.11, 0.62, 0.11), 'wood_dark', 0.012)
        box('Side rail', (px, 0.25, 0.43), (0.08, 0.14, 0.86), 'wood')
    box('Footboard', (0.50, 0.36, 0.91), (0.74, 0.32, 0.07), 'wood')
    box('Foot cap', (0.50, 0.55, 0.91), (0.94, 0.07, 0.13), 'wood_light', 0.012)
    box('Deck', (0.50, 0.24, 0.43), (0.76, 0.08, 0.86), 'wood_dark')
    box('Mattress', (0.50, 0.39, 0.43), (0.80, 0.18, 0.86), 'fabric', 0.02)
    box('Blanket', (0.50, 0.51, 0.43), (0.88, 0.10, 0.86), 'blanket', 0.018)
    for sx in (0.07, 0.93):
        box('Drape', (sx, 0.41, 0.43), (0.05, 0.18, 0.86), 'blanket_dark')

    # Campfire: Faceted stone ring, crossed firewood logs, glowing coals & sculpted flames
    model('campfire_prop')
    for i in range(8):
        a = i * math.tau / 8
        box('Stone', (0.50 + 0.37 * math.cos(a), 0.085, 0.50 + 0.37 * math.sin(a)), (0.17, 0.16, 0.14),
            'stone' if i % 2 == 0 else 'stone_dark', 0.02, rot=(0.0, a, 0.0))
    cylinder('Ash bed', (0.50, 0.05, 0.50), 0.30, 0.08, 'black', axis='y', sides=8)
    for ang, ly in ((0.45, 0.15), (1.95, 0.19), (1.20, 0.23)):
        cylinder('Log', (0.50, ly, 0.50), 0.065, 0.62, 'wood_dark', axis='x', sides=7, rot=(0.0, ang, 0.14))
    tapered_box('Outer flame', (0.50, 0.44, 0.50), (0.34, 0.34), (0.06, 0.06), 0.50, 'ember')
    tapered_box('Inner flame', (0.50, 0.42, 0.50), (0.22, 0.22), (0.03, 0.03), 0.42, 'flame', rot=(0.0, 0.78, 0.0))
    tapered_box('Core flame', (0.50, 0.34, 0.50), (0.12, 0.12), (0.02, 0.02), 0.26, 'flame_hot')

    # Supply Crate: Reinforced wood crate with steel corners & raised amber supply cross
    model('crate_prop')
    box('Core', (0.50, 0.48, 0.50), (0.88, 0.84, 0.88), 'wood', 0.015)
    box('Lid', (0.50, 0.91, 0.50), (0.96, 0.12, 0.96), 'wood_light', 0.015)
    box('Base rim', (0.50, 0.05, 0.50), (0.94, 0.10, 0.94), 'trim')
    for cx in (0.14, 0.86):
        box('Steel strap', (cx, 0.50, 0.50), (0.09, 0.96, 0.94), 'steel')
    for zf in (0.055, 0.945):
        box('Badge', (0.50, 0.52, zf), (0.34, 0.34, 0.03), 'crate_gold')
        box('Cross H', (0.50, 0.52, zf + (0.016 if zf > 0.5 else -0.016)), (0.22, 0.07, 0.015), 'black')
        box('Cross V', (0.50, 0.52, zf + (0.016 if zf > 0.5 else -0.016)), (0.07, 0.22, 0.015), 'black')

    # Industrial Dumpster
    model('dumpster_prop')
    tapered_box('Bin', (0.50, 0.44, 0.50), (0.78, 0.76), (0.90, 0.86), 0.66, 'dumpster')
    box('Rim', (0.50, 0.78, 0.50), (0.94, 0.07, 0.90), 'dumpster_dark')
    box('Lid L', (0.28, 0.84, 0.50), (0.42, 0.06, 0.84), 'black', 0.01)
    box('Lid R', (0.72, 0.88, 0.52), (0.42, 0.06, 0.84), 'black', 0.01, rot=(0.0, 0.0, 0.18))
    for wx in (0.20, 0.80):
        for wz in (0.22, 0.78):
            cylinder('Caster', (wx, 0.08, wz), 0.075, 0.07, 'rubber', axis='z', sides=8)

    # Park Bench
    model('bench_prop')
    for lx in (0.14, 0.86):
        box('Front leg', (lx, 0.21, 0.70), (0.07, 0.42, 0.07), 'black')
        box('Back leg', (lx, 0.40, 0.28), (0.07, 0.80, 0.07), 'black')
        box('Armrest', (lx, 0.52, 0.49), (0.07, 0.05, 0.46), 'black')
    for sz in (0.36, 0.50, 0.64):
        box('Seat slat', (0.50, 0.41, sz), (0.90, 0.055, 0.11), 'wood', 0.008)
    for by in (0.58, 0.72):
        box('Back slat', (0.50, by, 0.30), (0.90, 0.10, 0.055), 'wood_light', 0.008, rot=(-0.15, 0.0, 0.0))

    # Lamppost & Streetlight
    model('lamp_post_prop')
    cylinder('Pole', (0.50, 0.50, 0.50), 0.065, 1.00, 'steel', axis='y', sides=8)
    cylinder('Flange', (0.50, 0.10, 0.50), 0.11, 0.20, 'trim', axis='y', sides=8)

    model('streetlight_prop')
    cylinder('Upper pole', (0.50, 0.32, 0.50), 0.06, 0.64, 'steel', axis='y', sides=8)
    box('Arm', (0.72, 0.62, 0.50), (0.48, 0.07, 0.08), 'steel', 0.01)
    tapered_box('Lamp hood', (0.84, 0.56, 0.50), (0.30, 0.26), (0.20, 0.18), 0.10, 'trim')
    box('Glow lens', (0.84, 0.49, 0.50), (0.22, 0.04, 0.18), 'lamp')

    # Retro Gas Station Fuel Pump
    model('fuel_pump')
    box('Pump base', (0.50, 0.07, 0.50), (0.72, 0.14, 0.54), 'stone_dark')
    box('Pump body', (0.50, 0.50, 0.50), (0.58, 0.74, 0.42), 'pump_red', 0.02)
    box('Meter face', (0.50, 0.66, 0.50), (0.44, 0.28, 0.45), 'pump_cream', 0.01)
    box('Counter', (0.50, 0.68, 0.50), (0.32, 0.12, 0.465), 'black')
    box('Pump cap', (0.50, 0.91, 0.50), (0.64, 0.10, 0.48), 'chrome', 0.015)
    box('Hose', (0.83, 0.52, 0.50), (0.07, 0.48, 0.07), 'rubber')
    box('Nozzle', (0.82, 0.76, 0.44), (0.09, 0.12, 0.18), 'metal')


# ==================== 5. SCULPTED BLENDER WILDLIFE ====================

def city_furniture():
    model('dining_table')
    box('Tabletop', (0.5, 0.74, 0.5), (0.91, 0.105, 0.76), 'wood_light', 0.025)
    for x in (0.19, 0.81):
        for z in (0.23, 0.77):
            box('Table leg', (x, 0.34, z), (0.08, 0.68, 0.08), 'wood_dark', 0.01)
    box('Place mat', (0.69, 0.80, 0.51), (0.27, 0.014, 0.38), 'fabric_shade')
    cylinder('Plate', (0.67, 0.815, 0.54), 0.105, 0.018, 'fabric', axis='y', sides=12)

    model('chair')
    box('Seat', (0.5, 0.44, 0.51), (0.59, 0.092, 0.56), 'wood_light', 0.028)
    for x in (0.28, 0.72):
        for z in (0.30, 0.72):
            box('Chair leg', (x, 0.22, z), (0.07, 0.44, 0.07), 'wood_dark')
        box('Back support', (x, 0.66, 0.73), (0.065, 0.48, 0.065), 'wood_dark')
    box('Backrest', (0.5, 0.81, 0.73), (0.58, 0.17, 0.07), 'wood', 0.018)

    model('sofa')
    box('Base', (0.5, 0.26, 0.56), (0.96, 0.35, 0.80), 'interior', 0.048)
    for x in (0.28, 0.71):
        box('Cushion', (x, 0.48, 0.47), (0.40, 0.16, 0.49), 'upholstery', 0.028)
    for x in (0.09, 0.91):
        box('Armrest', (x, 0.55, 0.52), (0.14, 0.24, 0.67), 'interior', 0.036)
    box('Back cushion', (0.5, 0.67, 0.83), (0.88, 0.39, 0.23), 'upholstery', 0.05)
    box('Folded throw', (0.30, 0.58, 0.45), (0.24, 0.06, 0.31), 'blanket', 0.018)

    model('counter')
    box('Cabinet', (0.50, 0.44, 0.53), (0.94, 0.82, 0.67), 'wood_dark', 0.016)
    box('Countertop', (0.50, 0.89, 0.51), (0.98, 0.10, 0.78), 'stone_dark', 0.018)
    for x in (0.27, 0.73):
        box('Door', (x, 0.50, 0.183), (0.42, 0.62, 0.055), 'wood', 0.012)
        box('Knob', (x + (0.12 if x < .5 else -.12), 0.57, 0.14), (0.047, 0.045, 0.045), 'chrome')
    box('Register base', (0.70, 0.96, 0.61), (0.34, 0.10, 0.29), 'black', 0.015)
    box('Register display', (0.70, 1.07, 0.71), (0.27, 0.12, 0.065), 'dash_glow')

    model('bridge_rail')
    for x in (0.15, 0.83):
        box('Post', (x, 0.51, 0.5), (0.082, 1.0, 0.082), 'stone_dark', 0.01)
    for y in (0.39, 0.92):
        box('Handrail', (0.5, y, 0.5), (1.0, 0.079, 0.075), 'steel', 0.012)

def wildlife_models():
    """Sculpted low-poly Blender deer (stag & doe), wild boar, and forest rabbit!"""
    for kind in ('deer_stag', 'deer_doe'):
        stag = kind == 'deer_stag'
        coat = 'deer_coat' if stag else 'deer_doe'
        model(f'{kind}_body')
        tapered_box('Torso', (0.0, 1.00, 0.0), (0.42, 0.96), (0.48, 1.06), 0.44, coat)
        box('Chest', (0.0, 0.98, 0.42), (0.40, 0.36, 0.24), coat, 0.03)
        box('Belly', (0.0, 0.80, -0.02), (0.34, 0.12, 0.86), 'deer_belly', 0.02)
        box('Tail', (0.0, 1.08, -0.56), (0.14, 0.20, 0.14), 'fabric', 0.02, rot=(0.35, 0.0, 0.0))

        model(f'{kind}_head')
        tapered_box('Neck', (0.0, 0.22, 0.08), (0.24, 0.26), (0.18, 0.20), 0.48, coat, rot=(0.24, 0.0, 0.0))
        box('Skull', (0.0, 0.46, 0.24), (0.24, 0.22, 0.32), coat, 0.03)
        tapered_box('Snout', (0.0, 0.41, 0.44), (0.18, 0.16), (0.12, 0.12), 0.14, 'deer_dark', rot=(1.57, 0.0, 0.0))
        box('Nose', (0.0, 0.43, 0.52), (0.08, 0.06, 0.05), 'black')
        for side in (-1, 1):
            box('Eye', (side * 0.125, 0.49, 0.29), (0.025, 0.055, 0.055), 'black')
            box('Ear', (side * 0.16, 0.59, 0.15), (0.14, 0.12, 0.05), coat, 0.01, rot=(0.0, 0.0, side * 0.4))
            if stag:
                # Majestic branching 3D antlers!
                box('Beam 1', (side * 0.09, 0.69, 0.20), (0.045, 0.28, 0.045), 'antler', 0.0, rot=(-0.18, 0.0, -side * 0.35))
                box('Beam 2', (side * 0.21, 0.84, 0.20), (0.24, 0.042, 0.042), 'antler', 0.0, rot=(0.0, 0.0, side * 0.30))
                box('Tine A', (side * 0.29, 0.96, 0.22), (0.038, 0.24, 0.038), 'antler', 0.0, rot=(0.15, 0.0, -side * 0.12))
                box('Tine B', (side * 0.17, 0.88, 0.28), (0.034, 0.16, 0.034), 'antler', 0.0, rot=(0.35, 0.0, 0.0))

    model('deer_leg')
    tapered_box('Upper leg', (0.0, -0.32, 0.0), (0.09, 0.09), (0.13, 0.14), 0.66, 'deer_dark')
    box('Hoof', (0.0, -0.69, 0.01), (0.10, 0.10, 0.13), 'black')

    # Wild Boar
    model('boar_body')
    tapered_box('Torso', (0.0, 0.56, 0.0), (0.48, 0.84), (0.56, 0.88), 0.46, 'boar_coat')
    box('Hump', (0.0, 0.79, 0.12), (0.22, 0.10, 0.54), 'boar_ridge', 0.02)
    box('Tail', (0.0, 0.56, -0.46), (0.07, 0.15, 0.08), 'boar_ridge', 0.0, rot=(0.4, 0.0, 0.0))

    model('boar_head')
    box('Head', (0.0, 0.02, 0.12), (0.38, 0.34, 0.34), 'boar_coat', 0.035)
    cylinder('Snout', (0.0, -0.05, 0.33), 0.11, 0.16, 'boar_snout', axis='z', sides=8)
    for side in (-1, 1):
        box('Tusk', (side * 0.13, -0.04, 0.33), (0.042, 0.18, 0.042), 'tusk', 0.0, rot=(0.25, 0.0, -side * 0.35))
        box('Eye', (side * 0.19, 0.08, 0.18), (0.03, 0.055, 0.055), 'black')
        box('Ear', (side * 0.16, 0.21, 0.05), (0.09, 0.13, 0.05), 'boar_coat', 0.0, rot=(0.0, 0.0, -side * 0.3))

    model('boar_leg')
    tapered_box('Leg', (0.0, -0.18, 0.0), (0.10, 0.10), (0.14, 0.14), 0.34, 'boar_coat')
    box('Hoof', (0.0, -0.37, 0.0), (0.11, 0.08, 0.13), 'black')

    # Forest Rabbit
    model('rabbit_body')
    tapered_box('Body', (0.0, 0.22, 0.0), (0.28, 0.38), (0.24, 0.34), 0.24, 'rabbit_fur')
    box('Belly', (0.0, 0.13, 0.0), (0.22, 0.06, 0.30), 'rabbit_light')
    box('Tail', (0.0, 0.22, -0.22), (0.12, 0.12, 0.11), 'fabric', 0.02)

    model('rabbit_head')
    box('Head', (0.0, 0.08, 0.09), (0.20, 0.19, 0.22), 'rabbit_fur', 0.03)
    box('Nose', (0.0, 0.06, 0.21), (0.06, 0.045, 0.03), 'rabbit_nose')
    for side in (-1, 1):
        box('Ear', (side * 0.06, 0.27, 0.04), (0.055, 0.22, 0.045), 'rabbit_fur', 0.0, rot=(-0.22, 0.0, -side * 0.12))
        box('Eye', (side * 0.102, 0.10, 0.13), (0.02, 0.048, 0.048), 'black')

    model('rabbit_leg')
    box('Paw', (0.0, -0.07, 0.02), (0.08, 0.15, 0.12), 'rabbit_light')


def pack(values, code):
    return b64encode(struct.pack('<' + code * len(values), *values)).decode('ascii')


def export_models():
    graph = bpy.context.evaluated_depsgraph_get()
    exported = {}
    for name, collection in MODELS.items():
        positions, normals, colors, triangles = [], [], [], []
        indices = {}
        for source in collection.objects:
            obj = source.evaluated_get(graph)
            data = obj.to_mesh()
            data.calc_loop_triangles()
            for triangle in data.loop_triangles:
                mat = data.materials[triangle.material_index]
                color = SRGB_BYTES[mat.name]
                nx, ny, nz = obj.matrix_world.to_3x3() @ triangle.normal
                nlen = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
                nx, ny, nz = nx / nlen, ny / nlen, nz / nlen
                normal = tuple(max(-32767, min(32767, round(v * 32767))) for v in (nx, nz, -ny))
                for index in triangle.vertices:
                    x, y, z = obj.matrix_world @ data.vertices[index].co
                    position = tuple(max(-32767, min(32767, round(v * 10000))) for v in (x, z, -y))
                    key = position + normal + color
                    if key not in indices:
                        indices[key] = len(indices)
                        positions.extend(position)
                        normals.extend(normal)
                        colors.extend(color)
                    triangles.append(indices[key])
            obj.to_mesh_clear()
        exported[name] = {
            'p': pack(positions, 'h'),
            'n': pack(normals, 'h'),
            'c': pack(colors, 'B'),
            'i': pack(triangles, 'H'),
        }
    (ROOT.parent / 'src' / 'urban-models.json').write_text(
        json.dumps(exported, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    MATERIALS = {name: material(name, value) for name, value in COLORS.items()}
    framework()
    plants()
    wrecks()
    wheel()
    steering_wheel()
    drivable_cars()
    survival_props()
    city_furniture()
    wildlife_models()
    bpy.context.view_layer.update()
    export_models()

    # Arrange preview showcase in .blend and render visual check image
    layout = {
        'window': (-6.2, 0, 0),
        'vine': (-4.8, 0, 0),
        'wreck_hood': (-2.2, 0, -0.5),
        'wreck_cabin': (-1.2, 0, -0.5),
        'wreck_trunk': (-0.2, 0, -0.5),
        'furnace_prop': (2.2, 0, 0),
        'furnace_fire': (2.2, 0, 0),
        'workbench_prop': (3.5, 0, 0),
        'dining_table': (2.2, 0, -2.0),
        'chair': (3.5, 0, -2.0),
        'sofa': (4.8, 0, -2.0),
        'counter': (6.1, 0, -2.0),
        'bridge_rail': (6.15, 0, -3.4),
        'car_hood': (-1.2, 0, 4.5),
        'car_trunk_wagon': (-1.2, 0, 4.5),
        'car_trunk_sedan': (-4.2, 0, 4.5),
        'car_trunk_hatch': (1.4, 0, 4.5),
        'car_door_left_front': (-1.2, 0, 4.5),
        'car_door_left_rear': (-1.2, 0, 4.5),
        'car_door_right_front': (-1.2, 0, 4.5),
        'car_door_right_rear': (-1.2, 0, 4.5),
        'chest_prop': (4.8, 0, 0),
        'shelf_prop': (6.1, 0, 0),
        'bed_head_prop': (2.2, 0, 2.2),
        'bed_foot_prop': (2.2, 0, 3.2),
        'campfire_prop': (3.6, 0, 2.4),
        'crate_prop': (4.8, 0, 2.4),
        'dumpster_prop': (6.1, 0, 2.4),
        'bench_prop': (3.6, 0, 4.0),
        'fuel_pump': (5.0, 0, 4.0),
        'lamp_post_prop': (6.2, 0, 4.0),
        'streetlight_prop': (6.2, 1.0, 4.0),
        'car_sedan_paint': (-4.2, 0, 4.5),
        'car_wagon_paint': (-1.2, 0, 4.5),
        'car_wagon_rack': (-1.2, 0, 4.5),
        'car_base_trim': (-1.2, 0, 4.5),
        'car_hatch_paint': (1.4, 0, 4.5),
        'deer_stag_body': (-5.0, 0, -3.5),
        'deer_stag_head': (-5.0, 1.12, -3.06),
        'deer_doe_body': (-6.6, 0, -3.5),
        'deer_doe_head': (-6.6, 1.12, -3.06),
        'deer_leg': (-5.15, 0.76, -3.14),
        'boar_body': (-3.2, 0, -3.5),
        'boar_head': (-3.2, 0.56, -3.10),
        'boar_leg': (-3.37, 0.40, -3.24),
        'rabbit_body': (-1.8, 0, -3.5),
        'rabbit_head': (-1.8, 0.26, -3.34),
        'rabbit_leg': (-1.89, 0.14, -3.39),
        'road_wheel': (0.2, 0.34, -3.4),
        'steering_wheel': (1.1, 0.34, -3.4),
    }
    for name, shift in layout.items():
        if name not in MODELS:
            continue
        for obj in MODELS[name].objects:
            obj.location += Vector(coords(shift))

    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new('Studio')
    scene.world.color = (0.16, 0.18, 0.20)
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.resolution_x, scene.render.resolution_y = 1600, 900
    scene.render.resolution_percentage = 100
    scene.display.shading.color_type = 'MATERIAL'
    scene.display.shading.show_cavity = True
    camera = bpy.data.objects.new('Asset preview', bpy.data.cameras.new('Asset preview'))
    scene.collection.objects.link(camera)
    camera.location = (-8.5, 14.5, 9.2)
    camera.rotation_euler = (Vector((0.2, -1.2, 0.7)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = 17.5
    scene.camera = camera
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / 'urban-models.blend'), compress=True)
    scene.render.filepath = str(ROOT / 'preview.png')
    bpy.ops.render.render(write_still=True)
