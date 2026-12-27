#!/usr/bin/env python3
"""Gives every target that is one building as seen, but several outlines in the 3D data, the other outlines too: 'also' in
src/areas.json and src/daily-plan.json. A hit on any of them counts (src/main.js, declare). Run again after a change of the houses.
usage: join_houses.py <world folder of the built site, with data/ and tiles/>      needs shapely and experiments/lab-roofs
1. two outlines on the same ground (over 30% of the smaller one) are one building, whatever their heights
2. one-building.json: pairs with a common wall, heights up to half a metre apart and roofs alike in the photo of the area,
   that a look at the photo confirmed. [set, place in the one, place in the other]. All other neighbours stay a miss"""
import json, math, sys, pathlib
HERE = pathlib.Path(__file__).resolve().parent; SRC = HERE.parent / 'src'
sys.path.insert(0, str(next(p for p in HERE.parents if (p / 'experiments/lab-roofs/release').exists()) / 'experiments/lab-roofs/release'))
W = pathlib.Path(sys.argv[1]).resolve(); sys.argv = sys.argv[:1]
import gzip, common as C; from common import houses, SIZE, Polygon
from shapely.geometry import Point
from shapely import STRtree
_read = pathlib.Path.read_bytes
pathlib.Path.read_bytes = lambda p: (lambda b: gzip.decompress(b) if b[:2] == b'\x1f\x8b' else b)(_read(p))  # the site's map squares are packed
C.MAPS = [W / 'tiles/16']; K = 20037508.34
to_map = lambda p: (p[1] / 180 * K + K, K - math.asinh(math.tan(math.radians(p[0]))) / math.pi * K)
to_ll = lambda x, y: [round(math.degrees(math.atan(math.sinh((K - y) / K * math.pi))), 6), round((x - K) / K * 180, 6)]
squares = {}
def square(s, x, y):
    if (s, x, y) not in squares:
        f = W / f'data/{s}/16/{x}/{y}.json'; d = json.loads(f.read_text()) if f.exists() else None
        squares[s, x, y] = [Polygon([(q[0] + x * SIZE, q[1] + y * SIZE) for q in h['ring']]).buffer(0) for h in (houses(d, x, y) or []) if not h['rubble']] if d else []
    return squares[s, x, y]
trees = {}
def around(s, x, y, shape):          # the houses within 5 m
    k = s, int(x // SIZE), int(y // SIZE)
    if k not in trees: L = [p for i in (-1, 0, 1) for j in (-1, 0, 1) for p in square(s, k[1] + i, k[2] + j)]; trees[k] = L, STRtree(L)
    L, T = trees[k]; return [L[i] for i in T.query(shape.buffer(5))]
PAIRS = json.loads((HERE / 'one-building.json').read_text())
def also(s, b):
    t = Point(to_map(b['t'])); me = Polygon([to_map(q) for q in b['poly']]).buffer(0); near = around(s, t.x, t.y, me)
    own = max(near, key=lambda p: p.intersection(me).area / p.union(me).area, default=None); out = []
    for p in near:
        if p is own: continue
        same = p.intersection(me).area > .3 * min(p.area, me.area)
        pair = any(s == s2 and (own.contains(Point(to_map(a))) and p.contains(Point(to_map(c))) or own.contains(Point(to_map(c))) and p.contains(Point(to_map(a)))) for s2, a, c in PAIRS)
        if same or pair: out.append([to_ll(*q) for q in list(p.exterior.coords)[:-1]])
    return out
areas = json.loads((SRC / 'areas.json').read_text()); plan = json.loads((SRC / 'daily-plan.json').read_text())
for name, lists in (('areas.json', [(a['world']['set'], a['buildings']) for a in areas if 'world' in a]), ('daily-plan.json', [(areas[d['area']]['world']['set'], d['houses']) for d in plan['days']])):
    f = SRC / name; before = f.stat().st_size; n = 0
    for s, L in lists:
        for b in L:
            b.pop('also', None); o = also(s, b)
            if o: b['also'] = o; n += 1
    f.write_text(json.dumps(areas if name == 'areas.json' else plan, ensure_ascii=False, separators=(',', ':')))
    print(name, 'targets with more outlines', n, 'bytes', before, '->', f.stat().st_size)
