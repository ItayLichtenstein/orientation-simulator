#!/usr/bin/env python3
"""Adds the practice areas of our own 3D world to src/areas.json.
Targets come from the same outlines as the 3D buildings (world-data/data/<set>/targets, written while preparing the data)."""
import json, math, random, pathlib
ROOT = pathlib.Path(__file__).resolve().parents[2]
DATA = ROOT / 'experiments/world-data/data'
AREAS = ROOT / 'demo/src/areas.json'
SIZE = 40075016.68 / 65536
K = 20037508.34
# name, region, lat, lon, radius in metres, data set, photo
WORLD = [
    ('תל אביב – פלורנטין', 'ישראל', 32.0565, 34.769, 900, 'cities', 'now'),
    ('תל אביב – לב העיר', 'ישראל', 32.078, 34.781, 900, 'cities', 'now'),
    ('ביירות – דאחייה', 'לבנון', 33.852, 35.51, 900, 'cities', 'now'),
    ("בינת ג'בייל והכפרים", 'לבנון', 33.1197, 35.4331, 1500, 'cities', 'now'),
    ("עזה וג'באליה – 2021", 'עזה', 31.532, 34.488, 1000, 'cities', '64776'),
    ("ח'אן יונס – 2022", 'עזה', 31.344, 34.305, 1000, 'cities', '64776'),
    ("עזה וג'באליה – 2025", 'עזה', 31.532, 34.488, 1000, 'gaza-after', 'now'),
    ("ח'אן יונס – 2025", 'עזה', 31.344, 34.305, 1000, 'gaza-after', 'now'),
]

def inside(x, y, r):
    c = False
    for (x1, y1), (x2, y2) in zip(r, r[1:] + r[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c

def edge(x, y, r):
    best = 1e9
    for (x1, y1), (x2, y2) in zip(r, r[1:] + r[:1]):
        dx, dy = x2 - x1, y2 - y1; L = dx * dx + dy * dy
        t = max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / L)) if L else 0
        best = min(best, math.hypot(x - x1 - t * dx, y - y1 - t * dy))
    return best

def deep_point(r):  # the point furthest from the edges, on a grid
    xs, ys = [p[0] for p in r], [p[1] for p in r]
    best = (0, (0, 0))
    for i in range(1, 12):
        for j in range(1, 12):
            x = min(xs) + (max(xs) - min(xs)) * i / 12; y = min(ys) + (max(ys) - min(ys)) * j / 12
            if inside(x, y, r): best = max(best, (edge(x, y, r), (x, y)))
    return best

def to_ll(x, y): return [round(math.degrees(math.atan(math.sinh(y / K * math.pi))), 7), round(x / K * 180, 7)]

def main():
    random.seed(1)
    areas = json.loads(AREAS.read_text())
    if 'world' not in areas[0]:
        for i, a in enumerate(areas): a['b3d'] = i  # the file number in public/buildings
    areas = [a for a in areas if 'world' not in a and a['name'] not in {w[0] for w in WORLD} | {'בני ברק', "בינת ג'בייל"}]
    new = []
    for name, region, lat, lon, radius, data, photo in WORLD:
        cx, cy = lon / 180 * K, math.asinh(math.tan(math.radians(lat))) / math.pi * K
        scale = math.cos(math.radians(lat)); R = radius / scale; found = []
        for tx in range(int((cx - R + K) / SIZE), int((cx + R + K) / SIZE) + 1):
            for ty in range(int((K - cy - R) / SIZE), int((K - cy + R) / SIZE) + 1):
                f = DATA / data / 'targets' / str(tx) / f'{ty}.json'
                if not f.exists(): continue
                for b in json.loads(f.read_text()):
                    r = [(x, y) for x, y in b['ring']]
                    if r[0] == r[-1]: r.pop()
                    if len(r) < 3 or min(p[0] for p in r) < 0 or min(p[1] for p in r) < 0 or max(p[0] for p in r) > SIZE or max(p[1] for p in r) > SIZE: continue
                    X, Y = tx * SIZE - K, K - ty * SIZE
                    d, p = deep_point(r)
                    if d * scale < 4 or math.hypot(X + p[0] - cx, Y - p[1] - cy) > R: continue  # too narrow or too far
                    found.append({'t': to_ll(X + p[0], Y - p[1]), 'poly': [to_ll(X + x, Y - y) for x, y in r], 'h': b['height']})
        random.shuffle(found)
        print(name, len(found))
        if found: new.append({'name': name, 'region': region, 'lat': lat, 'lon': lon, 'world': {'set': data, 'photo': photo}, 'buildings': found[:300]})
    AREAS.write_text(json.dumps(new + areas, ensure_ascii=False))

main()
