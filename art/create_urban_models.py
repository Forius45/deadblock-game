"""Build detailed city props and drivable vehicle meshes in Blender and export flat-shaded vertex-colored geometry."""
from base64 import b64encode
import json
import math
import random
import struct
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent

# sRGB hex palette (stored as sRGB bytes in urban-models.json and decoded to linear in Three.js)
COLORS = {
    'frame': '4e5c5e',
    'edge': '7c8e8a',
    'sill': '747d7b',
    'sash': '5e4a38',
    'rubber': '252827',
    'black': '2b2e30',
    'trim': '3c4342',
    'body': '6f6a5f',
    'muted': '857961',
    'rust': '8f5434',
    'orange': 'aa5e3a',
    'metal': '909490',
    'chrome': 'c6ccc4',
    'upholstery': '5c554c',
    'interior': '474d4b',
    'dash_glow': '355a45',
    'lamp': 'd6c392',
    'tail': '9e453e',
    'plate': 'dcd4b6',
    'deep_leaf': '2f6d24',
    'green': '4d9632',
    'bright_leaf': '72bd40',
    'tip': '92d656',
    'stem': '5b4b32',
    'rim': '96a19e',
    'hub': '454d4e',
    # Neutral white/gray shading tones for paintable vehicle body panels (multiplied by car paint in JS)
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
        # Convert (rx, ry, rz) in game (X,Y,Z) to Blender (X,-Z,Y)
        obj.rotation_euler = (rot[0], -rot[2], rot[1])
    if bevel:
        modifier = obj.modifiers.new('Bevel', 'BEVEL')
        modifier.width = bevel
        modifier.segments = 1
    return obj


def prism(name, x_lo, x_hi, profile_yz, mat):
    """Extrude a 2D (y, z) polygon profile along X from x_lo to x_hi."""
    n = len(profile_yz)
    pts = [(x_lo, y, z) for (y, z) in profile_yz] + [(x_hi, y, z) for (y, z) in profile_yz]
    faces = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
    return mesh(name, pts, faces, mat)


def sloping_panel(name, lo, hi, heights, mat, thickness=0.05):
    x, z = lo
    xx, zz = hi
    pts = [(x, heights[0], z), (xx, heights[1], z), (xx, heights[2], zz), (x, heights[3], zz)]
    base = [(a, b - thickness, c) for a, b, c in pts]
    return mesh(name, base + pts, [
        (0, 1, 2, 3), (7, 6, 5, 4),
        (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0),
    ], mat)


def cylinder(name, offset, radius, width, mat, axis='z', sides=10):
    x, y, z = offset
    points = []
    for end in (-0.5, 0.5):
        for i in range(sides):
            a = i * math.tau / sides
            u, v = radius * math.cos(a), radius * math.sin(a)
            if axis == 'x':
                points.append((x + end * width, y + u, z + v))
            elif axis == 'y':
                points.append((x + u, y + end * width, z + v))
            else:
                points.append((x + u, y + v, z + end * width))
    faces = [tuple(range(sides - 1, -1, -1)), tuple(range(sides, sides * 2))]
    faces.extend((i, (i + 1) % sides, (i + 1) % sides + sides, i + sides) for i in range(sides))
    return mesh(name, points, faces, mat)


def framework():
    """Architectural recessed window frame with sloped sill, lintel, wooden sash, and mullions."""
    model('window')
    # Side jambs & outer bevel trim
    for x in (0.042, 0.958):
        box('Jamb', (x, 0.50, 0.50), (0.084, 1.00, 0.16), 'frame', 0.012)
        box('Jamb trim', (x, 0.50, 0.415), (0.052, 0.92, 0.025), 'edge', 0.006)
        box('Jamb trim back', (x, 0.50, 0.585), (0.052, 0.92, 0.025), 'edge', 0.006)
    # Top header & lintel
    box('Header', (0.50, 0.958, 0.50), (0.88, 0.084, 0.16), 'frame', 0.012)
    box('Lintel cap', (0.50, 0.975, 0.50), (0.97, 0.052, 0.24), 'sill', 0.01)
    # Sloped stone windowsill with drip edge
    box('Sill base', (0.50, 0.048, 0.50), (0.98, 0.085, 0.36), 'sill', 0.012)
    box('Sill apron', (0.50, 0.012, 0.50), (0.92, 0.028, 0.28), 'frame', 0.006)
    # Inner sash meeting rail + vertical center mullion
    box('Meeting rail', (0.50, 0.52, 0.50), (0.85, 0.036, 0.068), 'sash', 0.006)
    box('Upper mullion', (0.50, 0.74, 0.50), (0.032, 0.42, 0.052), 'sash', 0.005)
    box('Lower mullion', (0.50, 0.29, 0.50), (0.032, 0.42, 0.052), 'sash', 0.005)


def plants():
    """Lush, sunlit hanging jungle vine curtain clinging to a single face (no closed box!)."""
    rng = random.Random(73)
    model('vine')
    stems = (0.11, 0.29, 0.49, 0.69, 0.87)
    for n, base_x in enumerate(stems):
        low = 0.02 if n % 2 == 0 else 0.12 + rng.random() * 0.20
        z = 0.095 + rng.random() * 0.075
        # Segmented swaying stem from y=1.0 down to low
        segs = 5
        prev_x = base_x
        for s in range(segs):
            y1 = 1.0 - (1.0 - low) * (s / segs)
            y0 = 1.0 - (1.0 - low) * ((s + 1) / segs)
            nx = max(0.05, min(0.95, prev_x + (rng.random() - 0.5) * 0.045))
            mid_x = (prev_x + nx) * 0.5
            mid_y = (y0 + y1) * 0.5
            box('Stem seg', (mid_x, mid_y, z), (0.020, (y1 - y0) + 0.015, 0.018), 'stem')
            # Layered folded jungle leaf pairs along each segment (lush & clearly readable at distance)
            for side in (-1, 1):
                if rng.random() < 0.12:
                    continue
                reach = 0.095 + rng.random() * 0.085
                droop = 0.105 + rng.random() * 0.065
                ly = mid_y + (rng.random() - 0.5) * 0.04
                tip_x = max(0.01, min(0.99, mid_x + side * reach))
                mid_lx = mid_x + side * reach * 0.54
                leaf_mat = rng.choice(('deep_leaf', 'green', 'green', 'bright_leaf', 'tip'))
                mesh('Leaf', [
                    (mid_x, ly, z),
                    (tip_x, ly - droop, z + 0.048),
                    (mid_lx, ly - droop * 0.32, z + 0.105),
                    (mid_lx, ly + 0.056, z + 0.065),
                ], [(0, 1, 2), (0, 2, 3)], leaf_mat)
            prev_x = nx
        # Hanging cluster tip at bottom of stem
        mesh('Tip leaf', [
            (prev_x, low + 0.03, z),
            (prev_x - 0.062, max(0.0, low - 0.075), z + 0.068),
            (prev_x, max(0.0, low - 0.11), z + 0.035),
            (prev_x + 0.062, max(0.0, low - 0.075), z + 0.068),
        ], [(0, 1, 2), (0, 2, 3)], 'tip')


def wrecks():
    """Detailed post-apocalyptic wrecked car sections with recessed wheel wells, flat tires, crumpled panels, and seats."""
    for name in ('hood', 'cabin', 'trunk'):
        model('wreck_' + name)
        # Continuous rusted frame spine joining flush across all 3 blocks
        box('Chassis rail', (0.50, 0.25, 0.50), (1.00, 0.14, 0.54), 'black', 0.018)
        if name == 'cabin':
            box('Rocker body', (0.50, 0.43, 0.50), (1.00, 0.24, 0.84), 'body', 0.03)
            # Side rub strips & door sills
            for z in (0.10, 0.90):
                box('Door panel', (0.50, 0.55, z), (0.98, 0.14, 0.07), 'muted', 0.014)
                box('Door handle', (0.56, 0.59, z + (0.042 if z > 0.5 else -0.042)), (0.14, 0.026, 0.022), 'chrome', 0.005)
                # Slanted collapsed A & C pillars
                box('Front pillar', (0.14, 0.77, z), (0.075, 0.46, 0.068), 'rust', 0.014, rot=(0.0, 0.0, -0.22))
                box('Rear pillar', (0.87, 0.74, z), (0.080, 0.44, 0.068), 'body', 0.014, rot=(0.0, 0.0, 0.26))
            # Crumpled sloping roof
            sloping_panel('Crushed roof', (0.18, 0.13), (0.90, 0.87), (0.96, 0.88, 0.93, 0.99), 'body', 0.055)
            # Exposed interior: dashboard, tilted steering wheel & torn seats
            box('Wrecked dash', (0.14, 0.62, 0.50), (0.20, 0.18, 0.72), 'black', 0.02)
            cylinder('Wreck wheel', (0.27, 0.68, 0.34), 0.10, 0.03, 'rubber', axis='x', sides=8)
            for sz in (0.33, 0.67):
                box('Seat base', (0.50, 0.55, sz), (0.34, 0.14, 0.26), 'upholstery', 0.022)
                box('Seat back', (0.65, 0.69, sz), (0.10, 0.26, 0.24), 'upholstery', 0.018, rot=(0.0, 0.0, -0.15))
        else:
            front = name == 'hood'
            wheel_x = 0.56 if front else 0.44
            # Segmented fenders around wheel well + flush joint to cabin
            box('Inner apron', (0.52 if front else 0.48, 0.44, 0.50), (0.96, 0.20, 0.52), 'body', 0.022)
            box('Outer nose/tail', (0.18 if front else 0.82, 0.43, 0.50), (0.30, 0.22, 0.84), 'body', 0.028)
            box('Cabin joint', (0.93 if front else 0.07, 0.43, 0.50), (0.14, 0.24, 0.84), 'body', 0.018)
            for z in (0.10, 0.90):
                box('Fender flare', (wheel_x, 0.47, z), (0.48, 0.07, 0.10), 'trim', 0.014)
                # Deflated flat tires tucked inside wheel arches
                cylinder('Flat tire', (wheel_x, 0.195, z), 0.185, 0.155, 'rubber', axis='z', sides=12)
                cylinder('Rim', (wheel_x, 0.195, z - 0.068 if z < 0.5 else z + 0.068), 0.105, 0.032, 'rim', axis='z', sides=10)
                cylinder('Hub', (wheel_x, 0.195, z - 0.080 if z < 0.5 else z + 0.080), 0.046, 0.032, 'hub', axis='z', sides=8)
            # Sloping crumpled hood / ajar trunk lid meeting cabin cleanly
            sloping_panel(
                'Sloped hood' if front else 'Dented trunk',
                (0.06 if front else 0.00, 0.11), (1.00 if front else 0.94, 0.89),
                (0.55, 0.64, 0.67, 0.53) if front else (0.64, 0.55, 0.58, 0.66),
                'muted', 0.055,
            )
            end = 0.055 if front else 0.945
            # Bent metal bumper + rubber impact guard
            box('Bent bumper', (end, 0.30, 0.50), (0.11, 0.10, 0.88), 'metal', 0.02, rot=(0.0, 0.04 if front else -0.05, 0.0))
            box('Bumper strip', (end - 0.04 if front else end + 0.04, 0.30, 0.50), (0.04, 0.045, 0.80), 'black', 0.008)
            for z in (0.21, 0.79):
                lmat = ('lamp' if z < 0.5 else 'black') if front else 'tail'
                box('Light', (end, 0.47, z), (0.055, 0.095, 0.18), lmat, 0.014)
            if front:
                box('Grille recess', (0.025, 0.46, 0.50), (0.04, 0.12, 0.38), 'black', 0.006)
                for y in (0.43, 0.47, 0.50):
                    box('Grille slat', (0.012, y, 0.50), (0.022, 0.016, 0.34), 'chrome')
            else:
                box('Plate', (0.988, 0.42, 0.50), (0.022, 0.085, 0.24), 'plate', 0.004)
                cylinder('Exhaust', (0.95, 0.20, 0.72), 0.036, 0.14, 'metal', axis='x', sides=8)
        # Weathered rust scars
        for x, z in ((0.28, 0.09), (0.72, 0.91), (0.78, 0.09)):
            box('Rust scar', (x, 0.48, z), (0.14, 0.065, 0.024), 'orange', 0.008)


def wheel():
    """Detailed Blender road wheel with beveled tire sidewalls, 16 tread blocks, concave 6-spoke rim, and hub."""
    model('road_wheel')
    cylinder('Tire core', (0, 0, 0), 0.318, 0.206, 'rubber', axis='x', sides=16)
    for x in (-0.094, 0.094):
        cylinder('Sidewall', (x, 0, 0), 0.298, 0.048, 'black', axis='x', sides=16)
        cylinder('Rim', (x * 1.24, 0, 0), 0.220, 0.024, 'rim', axis='x', sides=14)
        cylinder('Hub', (x * 1.42, 0, 0), 0.085, 0.030, 'hub', axis='x', sides=10)
        for i in range(6):
            a = i * math.tau / 6
            y, z = 0.138 * math.cos(a), 0.138 * math.sin(a)
            cylinder('Rim cutout', (x * 1.38, y, z), 0.052, 0.014, 'black', axis='x', sides=7)
    for i in range(16):
        a = i * math.tau / 16
        lug = box('Tread lug', (0, 0.318 * math.cos(a), 0.318 * math.sin(a)), (0.224, 0.036, 0.100), 'rubber', 0.007)
        lug.rotation_euler.x = -a


def steering_wheel():
    """True smooth circular torus + 3-spoke Blender steering wheel for 1st-person vehicle interior."""
    model('steering_wheel')
    major = 14
    minor = 6
    R = 0.162
    r = 0.020
    pts = []
    faces = []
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
    # 3 spokes + horn center boss
    box('Spoke left', (-0.075, -0.01, 0.0), (0.14, 0.032, 0.022), 'trim', 0.005)
    box('Spoke right', (0.075, -0.01, 0.0), (0.14, 0.032, 0.022), 'trim', 0.005)
    box('Spoke bottom', (0.0, -0.08, 0.0), (0.036, 0.14, 0.022), 'trim', 0.005)
    cylinder('Horn pad', (0.0, 0.0, 0.006), 0.052, 0.032, 'black', axis='z', sides=10)


def drivable_cars():
    """Build 3 sculpted Blender drivable vehicle styles (sedan, wagon, hatch), sharing a compact base trim mesh."""
    for variant in ('sedan', 'wagon', 'hatch'):
        is_wagon = variant == 'wagon'
        is_hatch = variant == 'hatch'
        roof_z = 0.48 if is_wagon else (0.36 if is_hatch else 0.22)
        roof_len = 2.22 if is_wagon else (1.94 if is_hatch else 1.62)
        rear_pillar_z = 1.50 if is_wagon else (1.28 if is_hatch else 1.00)

        # Paintable sculpted body panels (tinted per-car in vehicles.js)
        model(f'car_{variant}_paint')
        box('Front apron', (0.0, 0.57, -1.69), (1.70, 0.34, 0.34), 'paint_low', 0.035)
        box('Door lower', (0.0, 0.57, 0.0), (1.72, 0.38, 1.62), 'paint_low', 0.038)
        box('Rear apron', (0.0, 0.57, 1.69), (1.70, 0.34, 0.34), 'paint_low', 0.035)
        box('Beltline', (0.0, 0.84, 0.0), (1.74, 0.22, 3.74), 'paint_mid', 0.038)
        sloping_panel('Sloped hood', (-0.82, -1.84), (0.82, -0.60), (0.91, 0.91, 1.02, 1.02), 'paint_top', 0.09)
        box('Hood ridge', (0.0, 1.02, -1.16), (0.78, 0.05, 0.96), 'paint_mid', 0.018)
        if not is_wagon:
            trunk_z0 = 1.32 if is_hatch else 1.06
            sloping_panel('Trunk lid', (-0.82, trunk_z0), (0.82, 1.84), (1.03, 1.03, 0.94, 0.94), 'paint_top', 0.09)
        box('Roof main', (0.0, 1.67, roof_z), (1.48, 0.11, roof_len), 'paint_top', 0.035)
        box('Roof crown', (0.0, 1.72, roof_z), (1.28, 0.04, roof_len - 0.24), 'paint_top', 0.015)

        for side in (-1, 1):
            x = side * 0.76
            box('Door top rail', (x, 0.96, roof_z), (0.14, 0.14, roof_len + 0.14), 'paint_mid', 0.022)
            box('A pillar', (x, 1.32, -0.64), (0.085, 0.70, 0.095), 'paint_mid', 0.016, rot=(0.24, 0.0, 0.0))
            box('B pillar', (x, 1.32, 0.24), (0.085, 0.64, 0.095), 'paint_mid', 0.014)
            rear_tilt = 0.08 if is_wagon else (0.24 if is_hatch else 0.18)
            box('C pillar', (x, 1.32, rear_pillar_z + 0.04), (0.095, 0.68, 0.11), 'paint_mid', 0.018, rot=(-rear_tilt, 0.0, 0.0))

    # Shared chassis, chrome bumpers, grille, flared wheel arches & detailed interior (used by all 3 variants!)
    model('car_base_trim')
    box('Chassis spine', (0.0, 0.36, 0.0), (1.06, 0.22, 3.54), 'black', 0.025)
    box('Front bumper', (0.0, 0.46, -1.89), (1.78, 0.15, 0.14), 'chrome', 0.03)
    box('Front pad', (0.0, 0.46, -1.94), (1.64, 0.07, 0.05), 'black', 0.012)
    box('Rear bumper', (0.0, 0.46, 1.89), (1.78, 0.15, 0.14), 'chrome', 0.03)
    box('Rear pad', (0.0, 0.46, 1.94), (1.64, 0.07, 0.05), 'black', 0.012)
    box('Grille housing', (0.0, 0.75, -1.87), (0.86, 0.21, 0.06), 'black', 0.012)
    for gy in (0.70, 0.75, 0.80):
        box('Grille bar', (0.0, gy, -1.895), (0.78, 0.022, 0.03), 'chrome', 0.004)
    box('Front plate', (0.0, 0.56, -1.915), (0.34, 0.11, 0.028), 'plate', 0.004)
    box('Rear plate', (0.0, 0.67, 1.885), (0.36, 0.12, 0.028), 'plate', 0.004)
    cylinder('Exhaust', (0.52, 0.33, 1.90), 0.052, 0.20, 'chrome', axis='z', sides=8)
    box('Dashboard', (0.0, 1.02, -0.64), (1.48, 0.22, 0.28), 'black', 0.024)
    box('Dash hood', (-0.37, 1.14, -0.60), (0.46, 0.08, 0.22), 'trim', 0.018)
    box('Gauge cluster', (-0.37, 1.08, -0.51), (0.40, 0.11, 0.04), 'dash_glow', 0.005)
    box('Console', (0.0, 0.72, -0.15), (0.24, 0.26, 0.92), 'trim', 0.02)
    cylinder('Shifter', (0.0, 0.96, -0.30), 0.022, 0.22, 'chrome', axis='y', sides=6)
    box('Shift knob', (0.0, 1.07, -0.30), (0.068, 0.068, 0.068), 'black', 0.016)
    box('Rear bench', (0.0, 0.82, 0.82), (1.42, 0.30, 0.44), 'upholstery', 0.035)
    box('Rear backrest', (0.0, 1.12, 0.98), (1.40, 0.34, 0.14), 'upholstery', 0.028)
    box('Rearview mirror', (0.0, 1.54, -0.56), (0.24, 0.065, 0.045), 'black', 0.01)

    for side in (-1, 1):
        for wz in (-1.22, 1.22):
            box('Arch top', (side * 0.855, 0.73, wz), (0.085, 0.065, 0.54), 'trim', 0.016)
            box('Arch front', (side * 0.855, 0.64, wz - 0.32), (0.08, 0.18, 0.07), 'trim', 0.014, rot=(-0.45, 0.0, 0.0))
            box('Arch back', (side * 0.855, 0.64, wz + 0.32), (0.08, 0.18, 0.07), 'trim', 0.014, rot=(0.45, 0.0, 0.0))
        box('Side trim', (side * 0.875, 0.64, 0.0), (0.04, 0.06, 1.58), 'trim', 0.008)
        box('Mirror', (side * 0.95, 1.13, -0.52), (0.16, 0.105, 0.12), 'black', 0.022)
        box('Mirror arm', (side * 0.84, 1.11, -0.52), (0.11, 0.045, 0.055), 'trim', 0.008)
        box('Handle front', (side * 0.88, 0.92, 0.06), (0.042, 0.042, 0.14), 'chrome', 0.008)
        box('Handle rear', (side * 0.88, 0.92, 0.74), (0.042, 0.042, 0.14), 'chrome', 0.008)
        box('Seat cushion', (side * 0.39, 0.78, 0.04), (0.48, 0.20, 0.48), 'interior', 0.035)
        box('Seat backrest', (side * 0.39, 1.07, 0.24), (0.46, 0.42, 0.15), 'upholstery', 0.032)
        box('Headrest', (side * 0.39, 1.35, 0.25), (0.26, 0.17, 0.12), 'upholstery', 0.026)

    # Wagon roof rack & D-pillars add-on
    model('car_wagon_rack')
    for side in (-1, 1):
        box('Roof rail', (side * 0.62, 1.76, 0.52), (0.055, 0.055, 1.92), 'black', 0.012)
        box('Wagon D pillar', (side * 0.76, 1.32, 0.92), (0.075, 0.64, 0.075), 'trim', 0.012)
    for z in (-0.22, 0.54, 1.30):
        box('Crossbar', (0.0, 1.76, z), (1.24, 0.036, 0.055), 'trim', 0.008)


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
                # Export exact sRGB bytes (decoded to linear in Three.js with full 8-bit precision!)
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
    bpy.context.view_layer.update()
    export_models()

    # Lay out the individual meshes in the source .blend for inspection & preview render
    layout = {
        'window': (-5.0, 0, 0),
        'vine': (-3.2, 0, 0),
        'wreck_hood': (-1.4, 0, 0),
        'wreck_cabin': (-0.4, 0, 0),
        'wreck_trunk': (0.6, 0, 0),
        'road_wheel': (2.4, 0.34, 0.5),
        'steering_wheel': (3.5, 0.5, 0.5),
        'car_sedan_paint': (-3.4, 0, 3.8),
        'car_wagon_paint': (0.0, 0, 3.8),
        'car_wagon_rack': (0.0, 0, 3.8),
        'car_hatch_paint': (3.4, 0, 3.8),
        'car_base_trim': (0.0, 0, 3.8),
    }
    for name, shift in layout.items():
        for obj in MODELS[name].objects:
            obj.location += Vector(coords(shift))

    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new('Studio')
    scene.world.color = (0.16, 0.18, 0.20)
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.resolution_x, scene.render.resolution_y = 1440, 720
    scene.render.resolution_percentage = 100
    scene.display.shading.color_type = 'MATERIAL'
    scene.display.shading.show_cavity = True
    camera = bpy.data.objects.new('Asset preview', bpy.data.cameras.new('Asset preview'))
    scene.collection.objects.link(camera)
    camera.location = (-5.5, 11.5, 6.2)
    camera.rotation_euler = (Vector((-0.4, -2.0, 0.7)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = 11.8
    scene.camera = camera
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / 'urban-models.blend'), compress=True)
    scene.render.filepath = str(ROOT / 'preview.png')
    bpy.ops.render.render(write_still=True)
