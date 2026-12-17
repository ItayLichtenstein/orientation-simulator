# Orientation Simulator

A browser game that trains orientation from an aerial camera. A house is marked on a satellite map, and the player steers
a simulated camera until its crosshair is on the same house.

Live: https://orientation-simulator.pages.dev (Hebrew)

## What is inside

- `demo/` – the site: Vite and plain JavaScript, Leaflet for the map, Cloudflare Pages Functions and D1 for the weekly
  score table, the contact form and the link between a phone and the computer. The phone works as a stick over WebRTC.
- `experiments/streets-gl/` – the 3D world, based on [Streets GL](https://github.com/StrandedKitty/streets-gl) (MIT).
  The second commit is the original engine, so `git diff` against it shows what was changed here: aerial photos on the
  ground and roofs, a thermal camera, measured building heights, trees and camera stabilisation.
- `experiments/streets-gl/scripts-*` – how the map data was prepared. The data itself is not in the repository.

## Run

```bash
cd demo
cp .env.example .env   # fill in your own keys
npm install
npm run dev            # http://localhost:5173
```

The 3D world also needs the prepared data in `experiments/world-data`, which is not published.

## Credits

Map data, imagery, models and libraries are listed in `demo/credits.html`.
