# Build demo/public/buildings/<i>.json: every footprint (>= 20 m2) within RADIUS of each area centre,
# as [[lat,lon],...] rings, for extruding 3D buildings in the camera view. Microsoft footprints have no heights here.
import gzip, json, math, sys, os
BLD = sys.argv[1]; OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)
areas = json.load(open(os.path.join(BLD, 'areas.json')))
R = 6371000.0; RADIUS = 1100.0; MIN_A = 20.0
for i, a in enumerate(areas):
    lat0, lon0 = a['lat'], a['lon']; k = math.cos(math.radians(lat0))
    dlat = RADIUS / R * 180 / math.pi; dlon = dlat / k
    polys = []
    with gzip.open(os.path.join(BLD, f"{a['country']}_{a['qk']}.csv.gz"), 'rt') as f:
        for line in f:
            g = json.loads(line)['geometry']
            if g['type'] != 'Polygon': continue
            ring = g['coordinates'][0][:-1]
            lon_c = sum(p[0] for p in ring) / len(ring); lat_c = sum(p[1] for p in ring) / len(ring)
            if abs(lat_c - lat0) > dlat or abs(lon_c - lon0) > dlon: continue
            xy = [((p[0] - lon0) * math.pi / 180 * R * k, (p[1] - lat0) * math.pi / 180 * R) for p in ring]
            cx = sum(p[0] for p in xy) / len(xy); cy = sum(p[1] for p in xy) / len(xy)
            if math.hypot(cx, cy) > RADIUS: continue
            ar = abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(xy, xy[1:] + xy[:1]))) / 2
            if ar < MIN_A: continue
            polys.append([[round(p[1], 6), round(p[0], 6)] for p in ring])
    json.dump(polys, open(os.path.join(OUT, f'{i}.json'), 'w'), separators=(',', ':'))
    print(i, a['name'], len(polys), file=sys.stderr)
