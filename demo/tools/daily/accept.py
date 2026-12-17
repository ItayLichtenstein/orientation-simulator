#!/usr/bin/env python3
"""Step 3 of the daily houses: writes those that passed the engine and were accepted by eye to src/daily-houses.json.
Usage: accept.py candidates.json <area>:<n>,<n>,... ...   An area that is not given keeps the houses it has."""
import json, pathlib, sys
OUT = pathlib.Path(__file__).resolve().parents[2] / 'src/daily-houses.json'
found = json.loads(pathlib.Path(sys.argv[1]).read_text())
areas = json.loads(OUT.read_text())['areas'] if OUT.exists() else {}
for a in sys.argv[2:]:
    area, numbers = a.split(':'); by = {h['n']: h for h in found[area]['houses']}
    areas[area] = [{k: by[int(n)][k] for k in ('t', 'poly', 'h', 'mark')} for n in numbers.split(',')]
    print(area, found[area]['name'], len(areas[area]))
OUT.write_text(json.dumps({'areas': areas}))
