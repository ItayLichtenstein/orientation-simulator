// Finds tree crowns in the aerial photo: round patches of real green, dark enough not to be grass.
// Runs only when the data is prepared ahead of time (scripts-trees-preview.py draws the same method on a photo).

const PhotoZoom = 18;
const TilePixels = 256;
const WorldSize = 40075016.68;
const PixelSize = WorldSize / (1 << PhotoZoom) / TilePixels;
const MinRadius = 4; // pixels
const MaxRadius = 9;
const MaxSolidRadius = 22;
// Inside a wide green patch: lumpier than this (crowns and the dark gaps between them) is a grove, smoother is a lawn
const CanopyLumps = 6;
const CrownSpacing = 4; // meters between crown tops in a grove

type Ring = [number, number][];

function blur(source: Float32Array, size: number): Float32Array {
	const weights = [0.25, 0.205, 0.114, 0.043, 0.011];
	let from = source;

	for (const step of [1, size]) {
		const to = new Float32Array(source.length);

		for (let i = 0; i < source.length; i++) {
			const position = step === 1 ? i % size : Math.floor(i / size);
			let sum = 0;

			for (let k = -4; k <= 4; k++) {
				const clamped = Math.max(0, Math.min(size - 1, position + k));
				sum += from[i + (clamped - position) * step] * weights[Math.abs(k)];
			}

			to[i] = sum;
		}

		from = to;
	}

	return from;
}

function isInside(x: number, y: number, ring: Ring): boolean {
	let inside = false;

	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		if ((ring[i][1] > y) !== (ring[j][1] > y) &&
			x < (ring[j][0] - ring[i][0]) * (y - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) {
			inside = !inside;
		}
	}

	return inside;
}

// Returns [east, south, height] in meters from the corner of the map tile. The roofs are where the photo shows them
// A grove has no gaps, so every pixel in it is far from the edge, as on a lawn. Lawns are smooth and groves are lumpy
function lumps(pixels: Uint8ClampedArray, size: number): Float32Array {
	const grey = new Float32Array(size * size);

	for (let i = 0; i < grey.length; i++) {
		grey[i] = (pixels[i * 4] + pixels[i * 4 + 1] + pixels[i * 4 + 2]) / 3;
	}

	const smooth = blur(blur(blur(grey, size), size), size);
	const difference = grey.map((value, i) => Math.abs(value - smooth[i]));

	return blur(blur(blur(difference, size), size), size);
}

// canopy = false keeps the old rule (every wide green patch is a lawn), for photos where fields look like groves (Gaza 2025)
export default async function findTrees(photo: string, tileX: number, tileY: number, zoom: number, roofs: Ring[], canopy = true): Promise<[number, number, number][]> {
	const count = 1 << (PhotoZoom - zoom);
	const size = count * TilePixels;
	const context = <OffscreenCanvasRenderingContext2D>new OffscreenCanvas(size, size).getContext('2d', {willReadFrequently: true});

	await Promise.all(new Array(count * count).fill(0).map(async (_, i) => {
		const [x, y] = [i % count, Math.floor(i / count)];
		const row = tileY * count + y;
		const col = tileX * count + x;
		const response = await fetch(photo === 'now' ?
			`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${PhotoZoom}/${row}/${col}` :
			`https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/${photo}/${PhotoZoom}/${row}/${col}`);
		context.drawImage(await createImageBitmap(await response.blob()), x * TilePixels, y * TilePixels);
	}));

	const pixels = context.getImageData(0, 0, size, size).data;
	const [red, green, blue] = [0, 1, 2].map(channel => {
		const values = new Float32Array(size * size);

		for (let i = 0; i < values.length; i++) {
			values[i] = pixels[i * 4 + channel];
		}

		return blur(values, size);
	});

	// Distance of every green pixel from the edge of its patch
	const distance = new Float32Array(size * size);

	for (let i = 0; i < distance.length; i++) {
		const margin = Math.min(green[i] - red[i], green[i] - blue[i]);
		const brightness = red[i] * 0.3 + green[i] * 0.59 + blue[i] * 0.11;
		const isGreen = margin > 6.5 && margin / (red[i] + green[i] + blue[i] + 1) > 0.035 && brightness > 22 && brightness < 115;
		distance[i] = isGreen ? 1000 : 0;
	}

	const relax = (i: number, dx: number, dy: number): void => {
		const x = i % size + dx;
		const y = Math.floor(i / size) + dy;

		if (x >= 0 && y >= 0 && x < size && y < size) {
			distance[i] = Math.min(distance[i], distance[y * size + x] + Math.hypot(dx, dy));
		}
	};

	for (let i = 0; i < distance.length; i++) {
		[[-1, 0], [0, -1], [-1, -1], [1, -1]].forEach(([dx, dy]) => relax(i, dx, dy));
	}

	for (let i = distance.length - 1; i >= 0; i--) {
		[[1, 0], [0, 1], [1, 1], [-1, 1]].forEach(([dx, dy]) => relax(i, dx, dy));
	}

	const candidates: number[] = [];
	// Lawns and the sea: green without a break
	const solid: Set<string> = new Set();
	const wide: Set<string> = new Set();
	const isCenter = (i: number): boolean => {
		for (let dx = -2; dx <= 2; dx++) {
			for (let dy = -2; dy <= 2; dy++) {
				if (distance[i + dx + dy * size] > distance[i]) {
					return false;
				}
			}
		}

		return true;
	};

	for (let i = 0; i < distance.length; i++) {
		if (distance[i] >= MinRadius && isCenter(i)) {
			candidates.push(i);
		}

		if (distance[i] > MaxSolidRadius) {
			wide.add(`${Math.floor(i % size / 20)},${Math.floor(i / size / 20)}`);
		}
	}

	// Each wide cell is a lawn (no trees in or near it) or part of a grove (trees on the bright crown tops)
	const lump = canopy && wide.size ? lumps(pixels, size) : null;
	const grove: Set<string> = new Set();

	for (const key of wide) {
		const [cellX, cellY] = key.split(',').map(Number);
		let sum = 0;
		let count = 0;

		for (let y = cellY * 20; y < Math.min(size, cellY * 20 + 20); y++) {
			for (let x = cellX * 20; x < Math.min(size, cellX * 20 + 20); x++) {
				if (distance[y * size + x] > 0) {
					sum += lump ? lump[y * size + x] : 0;
					count++;
				}
			}
		}

		(lump && count && sum / count > CanopyLumps ? grove : solid).add(key);
	}

	candidates.sort((a, b) => distance[b] - distance[a]);

	// The widest crowns first; a crown may overlap its neighbor a little
	const taken: Map<string, [number, number, number][]> = new Map();
	const boxes = roofs.map(ring => [
		Math.min(...ring.map(p => p[0])), Math.min(...ring.map(p => p[1])), Math.max(...ring.map(p => p[0])), Math.max(...ring.map(p => p[1]))
	]);
	const trees: [number, number, number][] = [];
	const scale = 1 / Math.cosh((1 - 2 * (tileY + 0.5) / (1 << zoom)) * Math.PI);

	for (const i of candidates) {
		const x = i % size;
		const y = Math.floor(i / size);
		const radius = Math.min(distance[i], MaxRadius);
		const cellX = Math.floor(x / 20);
		const cellY = Math.floor(y / 20);
		let isFree = distance[i] <= MaxSolidRadius;

		for (let dx = -1; dx <= 1 && isFree; dx++) {
			for (let dy = -1; dy <= 1 && isFree; dy++) {
				isFree = !solid.has(`${cellX + dx},${cellY + dy}`) && !(taken.get(`${cellX + dx},${cellY + dy}`) ?? []).some(([otherX, otherY, otherRadius]) =>
					Math.hypot(otherX - x, otherY - y) < 0.8 * (radius + otherRadius)
				);
			}
		}

		const east = x * PixelSize;
		const south = y * PixelSize;

		if (!isFree || roofs.some((ring, k) => east > boxes[k][0] && south > boxes[k][1] && east < boxes[k][2] && south < boxes[k][3] && isInside(east, south, ring))) {
			continue;
		}

		const key = `${cellX},${cellY}`;
		taken.set(key, [...taken.get(key) ?? [], [x, y, radius]]);

		// The crown is wider than its solid green middle. City trees are about as tall as they are wide, and a bit more
		const crown = (radius + 1.5) * 2 * PixelSize * scale;
		trees.push([east, south, Math.min(3 + crown * 0.75, 13)]);
	}

	// Crown tops in the groves: the brightest point within a crown's width, on green, not on a roof, not next to a tree found above
	if (grove.size) {
		const bright = blur(blur(red.map((value, i) => (value + green[i] + blue[i]) / 3), size), size);
		const reach = Math.max(2, Math.round(CrownSpacing / 2 / (PixelSize * scale)));

		for (const key of grove) {
			const [cellX, cellY] = key.split(',').map(Number);

			for (let y = Math.max(reach, cellY * 20 - 10); y < Math.min(size - reach, cellY * 20 + 30); y++) {
				for (let x = Math.max(reach, cellX * 20 - 10); x < Math.min(size - reach, cellX * 20 + 30); x++) {
					const i = y * size + x;
					let top = distance[i] > 0;

					for (let dy = -reach; dy <= reach && top; dy++) {
						for (let dx = -reach; dx <= reach && top; dx++) {
							top = bright[i + dx + dy * size] <= bright[i];
						}
					}

					const east = x * PixelSize;
					const south = y * PixelSize;
					const near = (taken.get(`${Math.floor(x / 20)},${Math.floor(y / 20)}`) ?? []).some(([otherX, otherY]) => Math.hypot(otherX - x, otherY - y) < 2 * reach);

					if (!top || near || trees.some(([e, s]) => Math.hypot(e - east, s - south) < 0.5) ||
						roofs.some((ring, k) => east > boxes[k][0] && south > boxes[k][1] && east < boxes[k][2] && south < boxes[k][3] && isInside(east, south, ring))) {
						continue;
					}

					trees.push([east, south, 7]);
				}
			}
		}
	}

	return trees;
}
