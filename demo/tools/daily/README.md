# The houses of the daily challenge

Everybody plays the same five houses, so each one was checked before it got into `src/daily-plan.json`: a page for every
day, with an area and ten houses, five for each level. No house comes twice until the plan ends.

1. `candidates.py` takes every house of a fair size and shape from the map data.
2. `photo.py` keeps those whose roof is clear in the photo.
3. `sheets.py` makes pictures of them, to look at one by one: the mark is on one whole roof, not on a yard, a mosque or a
   school, and the house can be told from its neighbours.
4. `engine-check.js` asks the 3D world itself: from 12 sides and 3 angles, is this house in the middle of the picture,
   and not a neighbour that hides it, or no building at all. One miss and the house is out.
5. `make-plan.py` deals the accepted houses to days.
6. `check-days.js` plays days of the plan in the real game, both levels, and looks at every house from all around the flight.
   Open the game page with `?nophoto`: the 3D world then loads no aerial photo, so the check costs nothing of the Esri quota.
   Steps 4 and 6 test only geometry, so they never need the photo.

`guard.py` runs on every upload (`build-site.mjs`). If the map data moved under one of the houses, the upload stops.
In the plan `h` is where the red mark goes (the roof over the ground at the mark, in the engine). `dataH` is the height in the
map data, written when it is another number, and the guard compares that one.
It also says how many days are left, and warns in the last 30. To go on, make more houses and add pages at the end of the
plan. Never change a page whose day has begun.
