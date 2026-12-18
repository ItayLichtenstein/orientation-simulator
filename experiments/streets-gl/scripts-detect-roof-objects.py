# detect.py <out dir> : finds water heaters, tanks and solar panels on the roofs of the Florentin test area in the Esri z19
# photo and writes them as small boxes per z16 tile: [{host, ring (tile meters, as the footprints), h}]
import json, math, os, sys, urllib.request, io
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
S = '/private/tmp/claude-501/s/868261326355/scratchpad'; DATA = '/Users/lichten/identification-simulator/experiments/world-data/data/' + os.environ.get('DS', 'cities') + '/16'
OSM = json.load(open('/private/tmp/claude-501/s/190944454913/scratchpad/roof/osm.json'))
WORLD = 40075016.68; TILE = WORLD / 65536; PX = WORLD / 2**19 / 256
TX, TY = int(os.environ.get('TX', 39097)), int(os.environ.get('TY', 26601)); NAME = os.environ.get('NAME', 'flor')
T16 = [(x, y) for x in (TX, TX + 1) for y in (TY, TY + 1)]
X0, Y0 = TX * 8, TY * 8; N = 16  # z19 tiles
out = sys.argv[1]; os.makedirs(out, exist_ok=True)

def get(z, x, y):
    f = f'{S}/z19/{z}_{x}_{y}.jpg' if z != 19 else f'{S}/z19/{x}_{y}.jpg'
    if not os.path.exists(f):
        b = urllib.request.urlopen(f'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', timeout=40).read()
        open(f, 'wb').write(b)
    return f
SHARP = [0, 0]
def tile(x, y):
    f = get(19, x, y)
    if os.path.getsize(f) != 2521:
        SHARP[0] += 1; return Image.open(f).convert('RGB')
    # no z19 here (the "not yet available" picture): a quarter of z18, made larger
    SHARP[1] += 1
    return Image.open(get(18, x >> 1, y >> 1)).convert('RGB').crop(((x & 1) * 128, (y & 1) * 128, (x & 1) * 128 + 128, (y & 1) * 128 + 128)).resize((256, 256), Image.BICUBIC)

mos = Image.new('RGB', (N * 256, N * 256))
for j in range(N):
    for i in range(N):
        mos.paste(tile(X0 + i, Y0 + j), (i * 256, j * 256))
mos.save(f'{S}/z19/mosaic-{NAME}.png'); print('z19 tiles', SHARP[0], 'from z18', SHARP[1])
A = np.asarray(mos, float) / 255
L = A @ [0.3, 0.59, 0.11]
bg = nd.median_filter(L, size=15)  # the usual brightness about 4 m around
s = A.sum(2) + 0.08
blue = (A[..., 2] - A[..., 0]) / s; green = (2 * A[..., 1] - A[..., 0] - A[..., 2]) / s

def to_px(tx, ty, X, Y): return (((tx * 8 - X0) * 256 * PX + X) / PX, ((ty * 8 - Y0) * 256 * PX + Y) / PX)
# The sun of this photo, from small bright things on roofs: the side of them that is brighter faces the sun
spots = (L - bg > 0.2) & (green < 0.05); lab0, n0 = nd.label(spots); sz0 = nd.sum(spots, lab0, range(1, n0 + 1))
cy0, cx0 = np.array(nd.center_of_mass(spots, lab0, 1 + np.where((sz0 >= 5) & (sz0 <= 40))[0])).T
def at(dy, dx): return L[np.clip((cy0 + dy).astype(int), 0, L.shape[0] - 1), np.clip((cx0 + dx).astype(int), 0, L.shape[1] - 1)]
best = max((sum((at(np.sin(t) * k, np.cos(t) * k) - at(-np.sin(t) * k, -np.cos(t) * k)).mean() for k in (3, 4, 5)), t) for t in np.arange(0, 2 * np.pi, np.pi / 16))
SUN = np.array([np.cos(best[1]), np.sin(best[1])])  # toward the sun of the photo, in image x (east), y (south)
print('sun toward', SUN.round(2))
dbg = mos.copy(); D = ImageDraw.Draw(dbg); total = 0
for tx, ty in T16:
    q = json.load(open(f'{DATA}/{tx}/{ty}.json')); o = OSM.get(f'{tx}/{ty}', []); ad = q.get('added') or []; ol = q.get('outline') or {}; rf = q.get('roofFrom') or {}
    objs = []
    for i, hh in enumerate(q['height']):
        if hh < 0 or str(i) in q['rubble']: continue
        r = ol.get(str(i)) or (o[i]['r'] if i < len(o) else ad[i - len(o)] if i - len(o) < len(ad) else None)
        if not r: continue
        if isinstance(r[0][0], list): r = r[0]
        sx, sy = rf.get(str(i)) or q['shift'][2 * i:2 * i + 2]
        poly = [to_px(tx, ty, X + sx, Y + sy) for X, Y in r]
        xs = [p[0] for p in poly]; ys = [p[1] for p in poly]
        if max(xs) < 0 or max(ys) < 0 or min(xs) >= N * 256 or min(ys) >= N * 256: continue
        a, b = max(0, int(min(xs)) - 2), max(0, int(min(ys)) - 2); c, d = min(N * 256, int(max(xs)) + 3), min(N * 256, int(max(ys)) + 3)
        if c - a < 8 or d - b < 8: continue
        m = Image.new('L', (c - a, d - b)); ImageDraw.Draw(m).polygon([(x - a, y - b) for x, y in poly], fill=1)
        roof = nd.binary_erosion(np.asarray(m, bool), iterations=2)
        if roof.sum() < 60: continue
        # The main direction of the roof: its longest edge
        e = max(range(len(r)), key=lambda k: math.dist(r[k], r[(k + 1) % len(r)]))
        ang = math.atan2(r[(e + 1) % len(r)][1] - r[e][1], r[(e + 1) % len(r)][0] - r[e][0])
        l, g, bl, gr = L[b:d, a:c], bg[b:d, a:c], blue[b:d, a:c], green[b:d, a:c]
        bright = roof & (l - g > 0.17) & (gr < 0.05)
        dark = roof & (g - l > 0.15) & (gr < 0.03) & (bl > -0.03)
        # a tank stands up from the roof, so it has its own shadow 0.5 to 1.2 m ESE of it
        shade = np.zeros_like(bright)
        for k in (2, 3, 4, 5):
            dy, dx = int(round(SUN[1] * k)), int(round(SUN[0] * k))
            shade |= np.roll(np.roll(g - l > 0.10, dy, 0), dx, 1)
        # a dark spot just ESE of a bright one is its shadow, not a solar panel
        near = np.zeros_like(bright)
        for k in (2, 3, 5):
            dy, dx = int(round(-SUN[1] * k)), int(round(-SUN[0] * k))
            near |= np.roll(np.roll(bright, dy, 0), dx, 1)
        for kind, mask, lo, hi, h in (('tank', bright, 5, 40, 1.3), ('panel', dark & ~near, 8, 60, 0.5)):
            lab, n = nd.label(nd.binary_opening(mask, iterations=1) if kind == 'panel' else mask)
            if kind == 'tank':  # only spots that have their shadow
                keep = nd.maximum(shade, lab, range(1, n + 1)) if n else []
                lab[~np.isin(lab, [k + 1 for k, v in enumerate(keep) if v])] = 0
            for k, sl in enumerate(nd.find_objects(lab), 1):
                pts = np.argwhere(lab[sl] == k)
                if not lo <= len(pts) <= hi: continue
                py, px = pts[:, 0] + sl[0].start + b + 0.5, pts[:, 1] + sl[1].start + a + 0.5
                # a box along the roof's direction around the spot
                u = (px - px.mean()) * math.cos(ang) + (py - py.mean()) * math.sin(ang)
                v = -(px - px.mean()) * math.sin(ang) + (py - py.mean()) * math.cos(ang)
                hu, hv = max(np.ptp(u) / 2 + 0.5, 1.6), max(np.ptp(v) / 2 + 0.5, 1.6)  # at least 0.8 m
                if max(hu, hv) > 9: continue  # longer than 4.5 m: not one object
                cx, cy = px.mean(), py.mean()
                corners = [(cx + U * math.cos(ang) - V * math.sin(ang), cy + U * math.sin(ang) + V * math.cos(ang)) for U, V in ((-hu, -hv), (hu, -hv), (hu, hv), (-hu, hv))]
                D.polygon(corners, outline=(255, 60, 0) if kind == 'tank' else (0, 200, 255))
                # back to the place of the footprint: the photo of the roof is `shift` away from it
                ring = [[round(x * PX - (tx * 8 - X0) * 256 * PX - sx, 2), round(y * PX - (ty * 8 - Y0) * 256 * PX - sy, 2)] for x, y in corners]
                objs.append({'host': i, 'ring': ring, 'h': h, 'kind': kind})
    os.makedirs(f'{out}/{tx}', exist_ok=True); json.dump(objs, open(f'{out}/{tx}/{ty}.json', 'w')); total += len(objs)
    print(tx, ty, len(objs), sum(o['kind'] == 'tank' for o in objs))
dbg.save(f'{S}/detect-{NAME}.png')
print('total', total)
