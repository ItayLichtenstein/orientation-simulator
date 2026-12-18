# Trees in closed groves. A grove has no gaps, so the tree finders saw it as one wide green patch and took it for a lawn:
# 0 trees in the pine grove of Bint Jbeil. Here: inside wide green patches, lumpy (crowns and the dark gaps between them) is a
# grove and smooth is a lawn; groves get a tree on each bright crown top, about 4 m apart, where no tree stands within 3 m.
# Checked by eye on 20 places in all areas (docs/feedback/lebanon-cell/round3-trees): 13 of 14 right outside Gaza 2025,
# 1 of 6 there (green fields and weeds). So never for gaza-after.
#   find:  python3 scripts-canopy-trees.py find <data folder> <set> <x0> <x1> <photo cache> <out.json>
#   apply: python3 scripts-canopy-trees.py apply <out.json> <data folder>...   (adds the trees, field by field; running twice adds nothing)
import sys, os, io, json, math, glob, urllib.request, multiprocessing as mp, numpy as np
from scipy import ndimage as nd
from PIL import Image
TILE = 40075016.68 / 65536
def photo(cache, rel, x, y):
    f = f'{cache}/{"" if rel == "now" else rel + "_"}18_{x}_{y}.jpg'
    if not os.path.exists(f):
        u = (f'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/{rel}/18/{y}/{x}' if rel != 'now'
             else f'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/18/{y}/{x}')
        b = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=40).read()
        open(f + '.tmp', 'wb').write(b); os.replace(f + '.tmp', f)
    return Image.open(f).convert('RGB')
def grove_trees(job):
    root, s, x, y, cache = job
    d = json.load(open(f'{root}/{s}/16/{x}/{y}.json')); rel = '64776' if s == 'cities' and 39000 <= x <= 39060 else 'now'
    im = Image.new('RGB', (1024, 1024))
    for i in range(4):
        for j in range(4): im.paste(photo(cache, rel, x * 4 + i, y * 4 + j), (i * 256, j * 256))
    im = im.resize((2048, 2048), Image.BICUBIC)  # the numbers were set on this grid (z19)
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + .5) / 65536))))
    mpp = TILE / 2048 * math.cos(math.radians(lat)); merc = TILE / 2048
    a = np.asarray(im).astype(np.float32)
    R, G, B = (nd.gaussian_filter(a[..., c], 3.2) for c in range(3)); m = np.minimum(G - R, G - B); br = .3 * R + .59 * G + .11 * B
    green = (m > 6.5) & (m / (R + G + B + 1) > .035) & (br > 22) & (br < 115)
    dist = nd.distance_transform_edt(green) * mpp
    wide = nd.binary_dilation(dist > 11, iterations=int(15 / mpp)) & green
    grey = a.mean(2); lump = nd.gaussian_filter(np.abs(grey - nd.gaussian_filter(grey, 6)), 6)
    canopy = wide & (lump > 6)
    lab, n = nd.label(canopy); sizes = nd.sum(canopy, lab, range(1, n + 1)); canopy = np.isin(lab, 1 + np.nonzero(sizes * mpp ** 2 > 150)[0])
    top = nd.gaussian_filter(grey, 4); peak = (top == nd.maximum_filter(top, size=int(4 / mpp))) & canopy
    old = np.array(d.get('trees') or [], float).reshape(-1, 3); new = []
    tall = np.percentile(top[canopy], 60) if canopy.any() else 0
    for py, px in zip(*np.nonzero(peak)):
        e, so = px * merc, py * merc
        if len(old) and np.min(np.hypot(old[:, 0] - e, old[:, 1] - so)) < 3 / math.cos(math.radians(lat)): continue
        new.append([round(float(e), 1), round(float(so), 1), 8 if top[py, px] > tall else 6])
    return f'{s}/{x}/{y}', new
if __name__ == '__main__':
    if sys.argv[1] == 'find':
        root, s, x0, x1, cache, out = sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5]), sys.argv[6], sys.argv[7]
        if s == 'gaza-after': sys.exit('not for gaza-after: fields there look like groves')
        jobs = [(root, s, x, int(os.path.basename(f)[:-5]), cache) for x in range(x0, x1 + 1) for f in sorted(glob.glob(f'{root}/{s}/16/{x}/*.json'))]
        with mp.Pool(4) as p: res = dict(p.map(grove_trees, jobs))
        json.dump(res, open(out, 'w')); print(s, x0, x1, len(jobs), 'tiles,', sum(map(len, res.values())), 'grove trees')
    else:
        res = json.load(open(sys.argv[2]))
        for root in sys.argv[3:]:
            added = 0
            for k, new in res.items():
                f = f'{root}/{k.split("/")[0]}/16/{"/".join(k.split("/")[1:])}.json'; q = json.load(open(f)); t = q.get('trees') or []
                have = {(t[i], t[i + 1]) for i in range(0, len(t), 3)}; extra = [v for e in new if (e[0], e[1]) not in have for v in e]
                if extra:
                    q['trees'] = t + extra; added += len(extra) // 3
                    json.dump(q, open(f + '.tmp', 'w'), separators=(',', ':')); os.replace(f + '.tmp', f)
            print(root, 'added', added)
