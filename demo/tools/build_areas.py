# Build demo/src/areas.json: per area, up to 300 random buildings within 800 m, each with its footprint
# polygon and a target point deep inside the roof (pole of inaccessibility on a local metric grid).
import gzip, json, math, random, sys, os
BLD = sys.argv[1]; OUT = sys.argv[2]
random.seed(7)
areas = json.load(open(os.path.join(BLD, 'areas.json')))
R = 6371000.0
MIN_A, MAX_A, RADIUS, MAX_N, MIN_INSET = 80.0, 1000.0, 800.0, 300, 3.0

def to_xy(lat0, lon0, pts):
    k = math.cos(math.radians(lat0))
    return [((lon - lon0) * math.pi / 180 * R * k, (lat - lat0) * math.pi / 180 * R) for lon, lat in pts]

def area(xy):
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(xy, xy[1:] + xy[:1]))) / 2

def inside(x, y, xy):
    c = False
    for (x1, y1), (x2, y2) in zip(xy, xy[1:] + xy[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c

def seg_dist(px, py, x1, y1, x2, y2):
    dx, dy = x2 - x1, y2 - y1
    t = 0 if dx == dy == 0 else max(0, min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - x1 - t * dx, py - y1 - t * dy)

def edge_dist(x, y, xy):
    return min(seg_dist(x, y, *a, *b) for a, b in zip(xy, xy[1:] + xy[:1]))

def pole(xy):
    # coarse-to-fine grid search for the interior point farthest from the edges
    xs = [p[0] for p in xy]; ys = [p[1] for p in xy]
    best = None
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    for _ in range(3):
        n = 12
        for i in range(n + 1):
            for j in range(n + 1):
                x = x0 + (x1 - x0) * i / n; y = y0 + (y1 - y0) * j / n
                if inside(x, y, xy):
                    d = edge_dist(x, y, xy)
                    if not best or d > best[2]: best = (x, y, d)
        if not best: return None
        w, h = (x1 - x0) / 6, (y1 - y0) / 6
        x0, x1, y0, y1 = best[0] - w, best[0] + w, best[1] - h, best[1] + h
    return best

out = []
for a in areas:
    fn = os.path.join(BLD, f"{a['country']}_{a['qk']}.csv.gz")
    lat0, lon0 = a['lat'], a['lon']
    dlat = RADIUS / R * 180 / math.pi; dlon = dlat / math.cos(math.radians(lat0))
    cands = []
    with gzip.open(fn, 'rt') as f:
        for line in f:
            g = json.loads(line)['geometry']
            if g['type'] != 'Polygon': continue
            ring = g['coordinates'][0][:-1]
            lon_c = sum(p[0] for p in ring) / len(ring); lat_c = sum(p[1] for p in ring) / len(ring)
            if abs(lat_c - lat0) > dlat or abs(lon_c - lon0) > dlon: continue
            xy = to_xy(lat0, lon0, ring)
            cx = sum(p[0] for p in xy) / len(xy); cy = sum(p[1] for p in xy) / len(xy)
            if math.hypot(cx, cy) > RADIUS: continue
            if not (MIN_A <= area(xy) <= MAX_A): continue
            cands.append((ring, xy))
    random.shuffle(cands)
    blds = []
    for ring, xy in cands:
        p = pole(xy)
        if not p or p[2] < MIN_INSET: continue  # too thin: no real roof middle
        k = math.cos(math.radians(lat0))
        tlat = lat0 + p[1] / R * 180 / math.pi; tlon = lon0 + p[0] / (R * k) * 180 / math.pi
        blds.append({'t': [round(tlat, 7), round(tlon, 7)], 'poly': [[round(q[1], 7), round(q[0], 7)] for q in ring]})
        if len(blds) >= MAX_N: break
    print(a['name'], len(cands), '->', len(blds), file=sys.stderr)
    out.append({'name': a['name'], 'region': a['region'], 'lat': lat0, 'lon': lon0, 'buildings': blds})
json.dump(out, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
