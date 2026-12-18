# South Lebanon: the added buildings from current OSM (Overpass) instead of Microsoft. Since 2025 OSM has the village
# buildings (535 vs 243 in the Bint Jbeil test cell, 71% of photo roofs vs 56%: docs/research/lebanon-buildings-imagery.md),
# but the Streets GL vector tiles the engine reads are older (46 buildings in the whole area).
# usage: python3 scripts-osm-added.py <x0> <x1> <y0> <y1> <osm.json of the vector tiles> <world-data folder>
#   writes <world-data>/misc/added/<x>/<y>.json (same format as scripts-added-buildings.py); skips outlines the vector tile has
import sys, json, math, collections, urllib.request, urllib.parse, pathlib
from shapely.geometry import Polygon
x0, x1, y0, y1 = map(int, sys.argv[1:5]); OSM, OUT = sys.argv[5], pathlib.Path(sys.argv[6]) / 'misc/added'
K = 20037508.34; S = 2 * K / 65536
lon = lambda x: x / 65536 * 360 - 180; lat = lambda y: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 65536))))
q = f'[out:json][timeout:180];(way["building"]({lat(y1 + 1)},{lon(x0)},{lat(y0)},{lon(x1 + 1)}););out geom;'
for url in ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'] * 2:
    try:
        d = json.load(urllib.request.urlopen(urllib.request.Request(url, data=urllib.parse.urlencode({'data': q}).encode(), headers={'User-Agent': 'orientation-simulator-data'}), timeout=300)); break
    except Exception as e: print(url, e)
M = lambda lo, la: (lo / 180 * K, math.asinh(math.tan(math.radians(la))) / math.pi * K)
old = json.load(open(OSM)); T = collections.defaultdict(list); skipped = 0
for e in d['elements']:
    r = [M(p['lon'], p['lat']) for p in e.get('geometry', [])]
    if len(r) < 4: continue
    x = sum(p[0] for p in r[:-1]) / (len(r) - 1); y = sum(p[1] for p in r[:-1]) / (len(r) - 1); tx, ty = int((x + K) / S), int((K - y) / S)
    if not (x0 <= tx <= x1 and y0 <= ty <= y1): continue
    qq = [[round(a + K - tx * S, 1), round(K - b - ty * S, 1)] for a, b in r]
    P = Polygon(qq).buffer(0)
    if P.is_empty or P.area < 4: continue
    if any(Polygon(b['r']).buffer(0).intersection(P).area > 0.5 * P.area for b in old.get(f'{tx}/{ty}', []) if len(b['r']) > 2): skipped += 1; continue
    if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(qq, qq[1:])) < 0: qq.reverse()
    T[tx, ty].append(qq)
for (x, y), v in T.items():
    (OUT / str(x)).mkdir(parents=True, exist_ok=True); (OUT / str(x) / f'{y}.json').write_text(json.dumps(v, separators=(',', ':')))
print(len(d['elements']), 'OSM ways,', len(T), 'tiles,', sum(map(len, T.values())), 'buildings,', skipped, 'already in the vector tiles')
