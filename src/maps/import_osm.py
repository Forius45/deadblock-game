"""Convert public OpenStreetMap extracts to the compact offline game map."""

import argparse
import json
import math
import xml.etree.ElementTree as ET
from pathlib import Path

LON, LAT = 60.5997, 56.83678
SCALE = 0.33
BOUNDS = [-128, -288, 368, 208]  # Chunk-aligned x0, z0, x1, z1.
ROAD_WIDTHS = {
    'primary': 3.4, 'secondary': 3.1, 'tertiary': 2.7,
    'residential': 2.15, 'unclassified': 2.1, 'service': 1.55,
    'living_street': 1.7, 'pedestrian': 1.65, 'footway': 0.85,
    'cycleway': 0.9, 'path': 0.8,
}


def tags(element):
    return {tag.get('k'): tag.get('v') for tag in element.findall('tag')}


def project(lon, lat):
    return [round(10 + (lon - LON) * 111_200 * math.cos(math.radians(LAT)) * SCALE, 1),
            round(8 + (LAT - lat) * 111_200 * SCALE, 1)]


def touches_map(points):
    x0, z0, x1, z1 = BOUNDS
    return (min(p[0] for p in points) < x1 + 6 and max(p[0] for p in points) > x0 - 6
            and min(p[1] for p in points) < z1 + 6 and max(p[1] for p in points) > z0 - 6)


def ring_area(points):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(points, points[1:]))) / 2


def join_rings(parts):
    remaining = [list(p) for p in parts if len(p) >= 2]
    while remaining:
        ring = list(remaining.pop())
        while ring[0] != ring[-1]:
            for i, part in enumerate(remaining):
                if part[0] == ring[-1] or part[-1] == ring[-1]:
                    ring += (part if part[0] == ring[-1] else part[::-1])[1:]
                    remaining.pop(i)
                    break
            else:
                raise ValueError('Incomplete water boundary. Supply the complete OSM relation.')
        if len(ring) >= 4:
            yield ring


def compile_map(district, waters):
    nodes, ways, relations = {}, {}, {}
    for xml in [district, *waters]:
        root = ET.parse(xml).getroot()
        for element in root.findall('node'):
            nodes[element.get('id')] = project(float(element.get('lon')), float(element.get('lat')))
        for element in root.findall('way'):
            key = element.get('id')
            ways[key] = ([node.get('ref') for node in element.findall('nd')], tags(element))
        for element in root.findall('relation'):
            relations[element.get('id')] = [(m.get('ref'), m.get('role')) for m in element.findall('member')
                                            if m.get('type') == 'way']

    roads, areas, buildings = [], [], []
    for key, (refs, t) in ways.items():
        if len(refs) < 2 or not all(ref in nodes for ref in refs):
            continue
        points = [nodes[ref] for ref in refs]
        if not touches_map(points):
            continue
        highway = t.get('highway')
        bridge = t.get('bridge') not in (None, 'no')
        if highway in ROAD_WIDTHS and (t.get('tunnel') in (None, 'no') or bridge):
            foot = highway in ('cycleway', 'pedestrian', 'footway', 'path')
            width = ROAD_WIDTHS[highway]
            roads.append([int(key), 'foot' if foot else 'street', width, bridge, points])
        if refs[0] != refs[-1] or len(refs) < 4:
            continue
        area = ring_area(points)
        if t.get('natural') == 'water' and area >= 3:
            areas.append(['water', points])
        elif t.get('amenity') == 'parking' and t.get('parking') not in ('underground', 'multi-storey') and area >= 9:
            areas.append(['parking', points])
        elif (t.get('leisure') in ('park', 'garden', 'pitch') or t.get('landuse') in ('forest', 'grass', 'recreation_ground')) and area >= 8:
            areas.append(['park', points])
        building = t.get('building')
        if not building or building in ('no', 'roof', 'bridge', 'parking_entrance') or area < 12:
            continue
        if t.get('shop') in ('mall', 'department_store') or building == 'supermarket':
            kind = 'mall'
        elif building in ('commercial', 'retail', 'office', 'hotel', 'university', 'hospital', 'government', 'civic'):
            kind = 'public'
        else:
            kind = 'house'
        try:
            levels = max(1, min(9, int(float(t.get('building:levels', '0')))))
        except (ValueError, OverflowError):
            levels = 1
        if not t.get('building:levels'):
            levels = 3 if kind == 'mall' else 2 if area > 42 else 1
        buildings.append([int(key), kind, levels, points, t.get('name', '') if kind == 'mall' else ''])

    for relation in ('2277566', '2277567'):
        if relation not in relations:
            continue
        parts = [
            ways[key][0] for key, role in relations[relation]
            if role == 'outer' and key in ways and len(ways[key][0]) >= 2
        ]
        for ring in join_rings(parts):
            if all(node in nodes for node in ring):
                areas.append(['water', [nodes[node] for node in ring]])
    return {
        'name': 'Екатеринбург',
        'attribution': '© OpenStreetMap contributors',
        'license': 'https://www.openstreetmap.org/copyright',
        'bounds': BOUNDS,
        'roads': roads,
        'areas': areas,
        'buildings': buildings,
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('district', type=Path)
    parser.add_argument('waters', type=Path, nargs=2)
    args = parser.parse_args()
    output = Path(__file__).with_name('ekaterinburg.json')
    data = compile_map(args.district, args.waters)
    with output.open('w', encoding='utf-8', newline='\n') as file:
        json.dump(data, file, ensure_ascii=False, separators=(',', ':'))
        file.write('\n')
