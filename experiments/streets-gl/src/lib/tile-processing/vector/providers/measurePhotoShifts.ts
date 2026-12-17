// Finds where the roofs appear in the aerial photo. A satellite looks at an angle, so a roof is shifted sideways
// in proportion to its height. The shift is measured on the photo itself, separately for every map tile,
// because neighboring areas may come from different satellite images.

import {IsBakeWorker} from "~/app/drone/Drone";

const WorldSize = 40075016.68;
// When the result is saved for later there is time to look at a sharper photo
const PhotoZoom = IsBakeWorker ? 18 : 17;
const TilePixels = 256;
const PixelSize = WorldSize / (1 << PhotoZoom) / TilePixels;
const MinBuildings = 12;

export interface PhotoBuilding {
	ring: [number, number][]; // Web Mercator
	height: number;
}

interface Samples {
	x: Float32Array;
	y: Float32Array;
	normalX: Float32Array;
	normalY: Float32Array;
	height: Float32Array;
	building: Uint32Array;
}

interface Gradient {
	size: number;
	x: Float32Array;
	y: Float32Array;
}

function getTileURL(photo: string, x: number, y: number): string {
	return photo === 'now' ?
		`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${PhotoZoom}/${y}/${x}` :
		`https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/${photo}/${PhotoZoom}/${y}/${x}`;
}

async function loadGradient(photo: string, originX: number, originY: number, count: number): Promise<Gradient> {
	const size = count * TilePixels;
	const context = <OffscreenCanvasRenderingContext2D>new OffscreenCanvas(size, size).getContext('2d', {willReadFrequently: true});
	const jobs: Promise<void>[] = [];

	for (let i = 0; i < count; i++) {
		for (let j = 0; j < count; j++) {
			jobs.push((async (): Promise<void> => {
				const response = await fetch(getTileURL(photo, originX + i, originY + j));
				context.drawImage(await createImageBitmap(await response.blob()), i * TilePixels, j * TilePixels);
			})());
		}
	}

	await Promise.all(jobs);

	const pixels = context.getImageData(0, 0, size, size).data;
	const gray = new Float32Array(size * size);
	const x = new Float32Array(size * size);
	const y = new Float32Array(size * size);

	for (let i = 0; i < gray.length; i++) {
		gray[i] = pixels[i * 4] * 0.3 + pixels[i * 4 + 1] * 0.59 + pixels[i * 4 + 2] * 0.11;
	}

	for (let row = 1; row < size - 1; row++) {
		for (let col = 1; col < size - 1; col++) {
			const i = row * size + col;
			const up = i - size;
			const down = i + size;
			x[i] = (gray[up + 1] - gray[up - 1] + 2 * (gray[i + 1] - gray[i - 1]) + gray[down + 1] - gray[down - 1]) / 8;
			y[i] = (gray[down - 1] - gray[up - 1] + 2 * (gray[down] - gray[up]) + gray[down + 1] - gray[up + 1]) / 8;
		}
	}

	return {size, x, y};
}

function getSamples(buildings: PhotoBuilding[], left: number, top: number): Samples {
	const values: number[][] = [[], [], [], [], [], []];

	buildings.forEach(({ring, height}, index) => {
		for (let i = 0; i < ring.length; i++) {
			const [x0, y0] = ring[i];
			const [x1, y1] = ring[(i + 1) % ring.length];
			const dx = (x1 - x0) / PixelSize;
			const dy = (y0 - y1) / PixelSize;
			const length = Math.hypot(dx, dy);

			if (length < 3) {
				continue;
			}

			for (let t = 1; t < length - 0.5; t += 1.5) {
				const sample = [
					(x0 - left) / PixelSize + dx * t / length,
					(top - y0) / PixelSize + dy * t / length,
					-dy / length,
					dx / length,
					height,
					index
				];
				sample.forEach((value, k) => values[k].push(value));
			}
		}
	});

	return {
		x: new Float32Array(values[0]),
		y: new Float32Array(values[1]),
		normalX: new Float32Array(values[2]),
		normalY: new Float32Array(values[3]),
		height: new Float32Array(values[4]),
		building: new Uint32Array(values[5])
	};
}

// How strong the photo's edges are along the shifted outlines. Optionally also adds it up per building
function getScore(gradient: Gradient, samples: Samples, lean: number[], offset: number[], perBuilding?: Float32Array): number {
	const {size} = gradient;
	const {x, y, normalX, normalY, height, building} = samples;
	let sum = 0;

	for (let i = 0; i < x.length; i++) {
		const px = x[i] + (offset[0] + lean[0] * height[i]) / PixelSize - 0.5;
		const py = y[i] + (offset[1] + lean[1] * height[i]) / PixelSize - 0.5;

		if (px < 0 || py < 0 || px >= size - 1 || py >= size - 1) {
			continue;
		}

		const col = Math.floor(px);
		const row = Math.floor(py);
		const u = px - col;
		const v = py - row;
		const a = row * size + col;
		const b = a + size;
		const gx = (gradient.x[a] * (1 - u) + gradient.x[a + 1] * u) * (1 - v) + (gradient.x[b] * (1 - u) + gradient.x[b + 1] * u) * v;
		const gy = (gradient.y[a] * (1 - u) + gradient.y[a + 1] * u) * (1 - v) + (gradient.y[b] * (1 - u) + gradient.y[b + 1] * u) * v;
		const value = Math.abs(gx * normalX[i] + gy * normalY[i]);

		sum += value;

		if (perBuilding) {
			perBuilding[building[i]] += value;
		}
	}

	return sum / x.length;
}

function findLean(gradient: Gradient, samples: Samples): {lean: number[]; offset: number[]; score: number; startScore: number} {
	const startScore = getScore(gradient, samples, [0, 0], [0, 0]);
	let lean = [0, 0];
	let offset = [0, 0];
	let score = startScore;

	const search = (radius: number, step: number, base: number[], test: (value: number[]) => number): number[] => {
		let best = base;

		for (let i = -radius; i <= radius; i++) {
			for (let j = -radius; j <= radius; j++) {
				const value = [base[0] + i * step, base[1] + j * step];
				const current = test(value);

				if (current > score) {
					score = current;
					best = value;
				}
			}
		}

		return best;
	};

	for (const [leanRadius, leanStep, offsetStep] of [[14, 0.05, 1], [4, 0.03, 0.7], [3, 0.015, 0.4]]) {
		lean = search(leanRadius, leanStep, lean, value => getScore(gradient, samples, value, offset));
		offset = search(3, offsetStep, offset, value => getScore(gradient, samples, lean, value));
	}

	return {lean, offset, score, startScore};
}

// For every building, the middle value of its neighbors up to 120 m away
function getNeighborMedians(centers: number[][], values: [number, number][]): [number, number][] {
	const median = (list: number[]): number => list.sort((a, b) => a - b)[list.length >> 1];

	return centers.map(([x, y]) => {
		const near = values.filter((_, i) => Math.hypot(centers[i][0] - x, centers[i][1] - y) < 120);
		return near.length < 5 ? [0, 0] : [median(near.map(value => value[0])), median(near.map(value => value[1]))];
	});
}

// Returns [east, south] in Web Mercator meters for every building, or null when there is not enough to measure
export default async function measurePhotoShifts(
	buildings: PhotoBuilding[],
	photo: string,
	tileX: number,
	tileY: number,
	zoom: number
): Promise<{shifts: [number, number][]; lean: number[]; offset: number[]; gain: number}> {
	if (buildings.length < MinBuildings) {
		return null;
	}

	// One photo tile of margin on every side, for roofs that lean out of the map tile
	const scale = 1 << (PhotoZoom - zoom);
	const originX = tileX * scale - 1;
	const originY = tileY * scale - 1;
	const gradient = await loadGradient(photo, originX, originY, scale + 2);
	const left = originX * TilePixels * PixelSize - WorldSize / 2;
	const top = WorldSize / 2 - originY * TilePixels * PixelSize;
	const samples = getSamples(buildings, left, top);
	const {lean, offset, score, startScore} = findLean(gradient, samples);

	// Every building may move a little more: further along the lean (its height may be wrong), less across it
	const counts = new Float32Array(buildings.length);
	samples.building.forEach(index => counts[index]++);

	const leanLength = Math.hypot(lean[0], lean[1]);
	const direction = leanLength > 0.03 ? [lean[0] / leanLength, lean[1] / leanLength] : [1, 0];
	let extra: [number, number][] = buildings.map(() => [0, 0]);
	const radius = 8;
	const step = IsBakeWorker ? 0.5 : 1;
	const centers = buildings.map(({ring}) => [
		ring.reduce((sum, point) => sum + point[0], 0) / ring.length,
		ring.reduce((sum, point) => sum + point[1], 0) / ring.length
	]);

	// Second round: the map itself may be a little off in a whole block, so each building starts from what its neighbors needed
	for (const expected of [extra, null]) {
		const start = expected ?? getNeighborMedians(centers, extra);
		extra = findExtraShifts(start);
	}

	function findExtraShifts(start: [number, number][]): [number, number][] {
		const best = new Float32Array(buildings.length).fill(-Infinity);
		const extra: [number, number][] = buildings.map(() => [0, 0]);

		for (let along = -radius; along <= radius; along += step) {
			for (let across = -4; across <= 4; across += step) {
				const move = [direction[0] * along - direction[1] * across, direction[1] * along + direction[0] * across];
				const values = new Float32Array(buildings.length);
				getScore(gradient, samples, lean, [offset[0] + move[0], offset[1] + move[1]], values);

				for (let i = 0; i < buildings.length; i++) {
					const alongLimit = 1.5 + 0.3 * buildings[i].height * leanLength;
					const startAlong = start[i][0] * direction[0] + start[i][1] * direction[1];
					const startAcross = -start[i][0] * direction[1] + start[i][1] * direction[0];
					const penalty = ((along - startAlong) / alongLimit) ** 2 + ((across - startAcross) / 1.5) ** 2;
					const value = values[i] / Math.max(1, counts[i]) / score - 0.1 * penalty;

					if (value > best[i]) {
						best[i] = value;
						extra[i] = [move[0], move[1]];
					}
				}
			}
		}

		return extra;
	}

	return {
		shifts: buildings.map(({height}, i) => [
			offset[0] + lean[0] * height + extra[i][0],
			offset[1] + lean[1] * height + extra[i][1]
		]),
		lean,
		offset,
		gain: score / startScore
	};
}
