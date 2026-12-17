# The houses of the daily challenge

Everybody plays the same five houses, so each one was checked before it got into `src/daily-houses.json`.

1. `candidates.py out.json` takes houses of a fair size and shape from `src/areas.json` (made by `../build_world_areas.py`).
2. `engine-check.js` asks the 3D world itself: from 12 sides and 3 angles, is this house in the middle of the picture,
   and not a neighbour that hides it, or no building at all.
3. Those that pass are looked at one by one, the map beside the camera: the mark is on a roof, the house still stands,
   no tree or deep shadow covers it. `accept.py` writes the accepted ones.
4. `check-days.js` plays the coming days in the real game, both levels, and looks at every house from all around the flight.

`guard.py` runs on every upload (`build-site.mjs`). If the map data moved under one of the houses, the upload stops.
