#!/usr/bin/env python3
"""Stops the upload when the map data has changed under a house of the daily challenge since it was checked.
Every house has to be in the data, at the same place, with the same height and the same roof in the photo.
`h` is the height of the roof over the ground at the mark, as the engine shows it; on a slope it differs from the height in the data, and then `dataH` holds that one."""
import json, math, pathlib, sys
from datetime import date
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from build_world_areas import DATA, SIZE, K, WORLD, AREAS, deep_point, roof_shifts, to_ll
DEMO = pathlib.Path(__file__).resolve().parents[2]
areas, tiles, bad, count = json.loads(AREAS.read_text()), {}, [], 0

def houses(data, tx, ty):
    if (data, tx, ty) not in tiles:
        f = DATA / data / 'targets' / str(tx) / f'{ty}.json'; out = []
        shift_of = roof_shifts(DATA / data / '16' / str(tx) / f'{ty}.json')
        for b in json.loads(f.read_text()):
            r = [tuple(p) for p in b['ring']]; r = r[:-1] if r[0] == r[-1] else r
            if len(r) < 3: continue
            d, p = deep_point(r); (east, south), sure = shift_of(b['ring'], b['height'])
            X, Y = tx * SIZE - K, K - ty * SIZE
            out.append((to_ll(X + p[0], Y - p[1]), b['height'], to_ll(X + p[0] + east, Y - p[1] - south)))
        tiles[data, tx, ty] = out
    return tiles[data, tx, ty]

def metres(a, b): return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0])))
plan = json.loads((DEMO / 'src/daily-plan.json').read_text())
for page in plan['days']:
    area = areas[page['area']]
    for h in page['houses']:
        count += 1
        x, y = h['t'][1] / 180 * K, math.asinh(math.tan(math.radians(h['t'][0]))) / math.pi * K
        near = min(houses(area['world']['set'], int((x + K) / SIZE), int((K - y) / SIZE)), key=lambda b: metres(b[0], h['t']), default=None)
        if not near or metres(near[0], h['t']) > 0.5 or abs(near[1] - h.get('dataH', h['h'])) > 0.5 or metres(near[2], h['mark']) > 1: bad.append(f"{area['name']} {h['t']}")
if bad: sys.exit('The map changed under houses of the daily challenge. Check them again (tools/daily/README.md):\n' + '\n'.join(bad))
left = (date.fromisoformat(plan['first']) - date.today()).days + len(plan['days'])
print(f'daily challenge: {count} houses are where they were checked, {left} days until houses come back')
if left < 30: print('WARNING: make more days (tools/daily/README.md)')
