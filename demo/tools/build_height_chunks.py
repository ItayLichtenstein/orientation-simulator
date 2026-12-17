"""Splits world-data/misc/heights*.json into small squares, so that a visitor's browser gets only the part it looks at.
Run again after changing one of the heights files. The engine side: fillMissingHeights.ts, loadChunk."""
import json
import shutil
from collections import defaultdict
from pathlib import Path

MISC = Path(__file__).resolve().parents[2] / 'experiments/world-data/misc'
WORLD = 40075016.68
SIZE = WORLD / 2 ** 14  # a square of 4 by 4 engine tiles
MARGIN = 300  # buildings cross the edges, and a building without a height looks at its neighbours
POINTS = ('b', 'estimated', 'destroyed')

for name, source in (('cities', 'heights.json'), ('gaza-after', 'heights-gaza-after.json')):
    data = json.loads((MISC / source).read_text())
    assert not data.get('shifts')
    chunks = defaultdict(lambda: defaultdict(list))
    for kind in POINTS:
        for point in data.get(kind, []):
            x, y = point[0] + WORLD / 2, WORLD / 2 - point[1]
            for i in range(int((x - MARGIN) // SIZE), int((x + MARGIN) // SIZE) + 1):
                for j in range(int((y - MARGIN) // SIZE), int((y + MARGIN) // SIZE) + 1):
                    chunks[f'{i}_{j}'][kind].append(point)
    folder = MISC / 'heights' / name
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    for key, chunk in chunks.items():
        (folder / f'{key}.json').write_text(json.dumps(chunk, separators=(',', ':')))
    common = {k: v for k, v in data.items() if k not in POINTS and k != 'shifts'}
    (folder / 'index.json').write_text(json.dumps({**common, 'chunks': sorted(chunks)}, separators=(',', ':')))
    sizes = [f.stat().st_size for f in folder.iterdir()]
    print(name, len(sizes), 'files,', sum(sizes) // 1000, 'KB, largest', max(sizes) // 1000, 'KB')
