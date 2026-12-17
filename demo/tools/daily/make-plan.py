#!/usr/bin/env python3
"""Last step: deals the accepted houses to days and writes src/daily-plan.json.
Usage: make-plan.py accepted.json [first-day.json]   accepted: {area: [house]}, first-day: {a, h} to keep the running day as it is.
Areas with more houses come more often, never two days in a row. The ten houses of a day are at least 120 m apart."""
import json, math, pathlib, random, sys
from datetime import date
OUT = pathlib.Path(__file__).resolve().parents[2] / 'src/daily-plan.json'
KEYS, SIZE, APART = ('t', 'poly', 'h', 'mark'), 10, 120
accepted = {int(a): h for a, h in json.loads(pathlib.Path(sys.argv[1]).read_text()).items()}
first = json.loads(pathlib.Path(sys.argv[2]).read_text()) if len(sys.argv) > 2 else None
deal = random.Random(20261217)

def metres(a, b): return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0])))
def short(p): return [round(p[0], 6), round(p[1], 6)]
def clean(h): return {'t': short(h['t']), 'poly': [short(p) for p in h['poly']], 'h': h['h'], 'mark': short(h['mark'])}

pages = {}
for a, houses in accepted.items():
    left = [h for h in houses if not first or a != first['a'] or all(metres(h['t'], f['t']) > 5 for f in first['h'])]
    deal.shuffle(left); pages[a] = []
    while len(left) >= SIZE:
        day = []
        for h in left:
            if len(day) < SIZE and all(metres(h['t'], d['t']) >= APART for d in day): day.append(h)
        if len(day) < SIZE: break
        left = [h for h in left if not any(h is d for d in day)]
        pages[a].append(day)
days = [{'area': first['a'], 'houses': [clean(h) for h in first['h']]}] if first else []
total = {a: len(p) for a, p in pages.items()}; given = dict.fromkeys(pages, 0)
while True:
    can = [a for a in pages if given[a] < total[a] and (not days or days[-1]['area'] != a)]
    if not can: break
    a = min(can, key=lambda a: (given[a] + 0.5) / total[a]) # the area that is furthest behind its share
    days.append({'area': a, 'houses': [clean(h) for h in pages[a][given[a]]]}); given[a] += 1
OUT.write_text(json.dumps({'first': str(date.today()), 'days': days}, separators=(',', ':')))
all_houses = [(d['area'], tuple(h['t'])) for d in days for h in d['houses']]
assert len(set(all_houses)) == len(all_houses)
print(len(days), 'days,', len(all_houses), 'houses, days of each area', given, f'{OUT.stat().st_size // 1000} KB')
