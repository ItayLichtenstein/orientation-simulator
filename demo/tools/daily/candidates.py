#!/usr/bin/env python3
"""Step 1 of the daily houses: from the targets of every area in the round, those with a fair shape and size."""
import json, math, pathlib, sys
DEMO = pathlib.Path(__file__).resolve().parents[2]
ROUND = [0, 2, 3, 1]  # the same as in src/daily.js

def measure(b, lat):
    k = math.cos(math.radians(lat)) * 111320
    p = [((lo - b['t'][1]) * k, (la - b['t'][0]) * 111320) for la, lo in b['poly']]
    area = abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(p, p[1:] + p[:1]))) / 2
    best = None  # the tightest rectangle around it
    for i in range(0, 90, 3):
        c, s = math.cos(math.radians(i)), math.sin(math.radians(i))
        xs, ys = [x * c + y * s for x, y in p], [y * c - x * s for x, y in p]
        w, h = max(xs) - min(xs), max(ys) - min(ys)
        if best is None or w * h < best[0] * best[1]: best = (w, h)
    return area, min(best), max(best)

out = {}
for i in ROUND:
    a = json.loads((DEMO / 'src/areas.json').read_text())[i]
    good = []
    for n, b in enumerate(a['buildings']):
        area, narrow, long = measure(b, a['lat'])
        # A house, not a shed and not a huge block, not a thin strip
        if 90 <= area <= 1500 and narrow >= 8 and long <= 60 and b['h'] >= 2.5 and 'guess' not in b: good.append({**b, 'n': n})
    out[i] = {'name': a['name'], 'world': a['world'], 'houses': good}
    print(i, a['name'], len(good), 'of', len(a['buildings']))
pathlib.Path(sys.argv[1]).write_text(json.dumps(out, ensure_ascii=False))
