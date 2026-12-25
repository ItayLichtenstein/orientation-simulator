import fetchAgain from "~/lib/tile-processing/fetchAgain";
import {VectorTile} from "~/lib/tile-processing/vector/providers/pbf/VectorTile";
import mayExist from "~/lib/tile-processing/vector/providers/existingSquares";
import {BasePath, DataSet, IsBakeWorker} from "~/app/drone/Drone";
import findTrees from "~/lib/tile-processing/vector/providers/findTrees";
import measurePhotoShifts, {PhotoBuilding} from "~/lib/tile-processing/vector/providers/measurePhotoShifts";
import {Greenhouse, RoofLine} from "~/lib/tile-processing/vector/qualifiers/descriptors";

type HeightPoint = [number, number, number];

const WorldSize = 40075016.68;
const CellSize = 50;
const MaxDistance = 15;

interface HeightData {
	grid: Map<string, HeightPoint[]>;
	// Estimated from the photo and the shape (scripts-estimate-heights-*.py), for buildings that have nothing else
	estimated: Map<string, HeightPoint[]>;
	// Height for buildings that have no data at all
	defaultHeight: number;
	// Typical height in specific cities: [minX, minY, maxX, maxY] in Web Mercator
	regions: {box: number[]; h: number; photo?: string; bySize?: boolean}[];
	// Places of destroyed buildings
	destroyed: Map<string, HeightPoint[]>;
	// Measured roof shifts in the aerial photo (scripts-roof-lean.py): per building. Only for comparison
	shifts: Map<string, [number, number, number, number][]>;
	// Show destroyed buildings as piles of rubble, instead of leaving flat ground
	rubble: boolean;
	// Whether the data is trusted more than OSM tags
	overrideOSM: boolean;
}

function getCellKey(x: number, y: number): string {
	return `${Math.floor(x / CellSize)},${Math.floor(y / CellSize)}`;
}

interface HeightFile {
	factor: number;
	b: HeightPoint[];
	estimated?: HeightPoint[];
	defaultHeight?: number;
	regions?: HeightData['regions'];
	overrideOSM?: boolean;
	rubble?: boolean;
	destroyed?: [number, number][];
	shifts?: [number, number, number, number][];
}

async function loadJSON(name: string): Promise<any> {
	const response = await fetchAgain(`${BasePath}/misc/${name}.json`);

	if (!response.ok) {
		throw new Error(`Failed to fetch ${name}: ${response.status}`);
	}

	return response.json();
}

// A player gets only the squares around, made by demo/tools/build_height_chunks.py. The whole country, in every worker,
// takes hundreds of megabytes
const ChunkTiles = 4;
const KeptChunks = 4;
const chunks: Map<string, Promise<HeightData>> = new Map();
let indexPromise: Promise<HeightFile & {chunks: string[]}> = null;

function getHeightData(tileX: number, tileY: number): Promise<HeightData> {
	const isWhole = IsBakeWorker || !DataSet;
	const key = isWhole ? '' : `${Math.floor(tileX / ChunkTiles)}_${Math.floor(tileY / ChunkTiles)}`;
	const known = chunks.get(key);

	if (known) {
		return known;
	}

	const request = (isWhole ? loadJSON(`heights${DataSet && DataSet !== 'cities' ? `-${DataSet}` : ''}`) : loadChunk(key)).then(prepareData);
	chunks.set(key, request);
	request.catch(() => chunks.delete(key));

	if (chunks.size > KeptChunks) {
		chunks.delete(chunks.keys().next().value);
	}

	return request;
}

async function loadChunk(key: string): Promise<HeightFile> {
	indexPromise ??= loadJSON(`heights/${DataSet}/index`).catch(error => {
		indexPromise = null;
		throw error;
	});

	const index = await indexPromise;

	return {...index, b: [], ...(index.chunks.includes(key) ? await loadJSON(`heights/${DataSet}/${key}`) : {})};
}

function prepareData(data: HeightFile): HeightData {
	const grid: Map<string, HeightPoint[]> = new Map();

	for (const [x, y, height] of data.b) {
		const key = getCellKey(x, y);

		if (!grid.has(key)) {
			grid.set(key, []);
		}

		grid.get(key).push([x, y, height * data.factor]);
	}

	const estimated: Map<string, HeightPoint[]> = new Map();

	for (const point of data.estimated ?? []) {
		const key = getCellKey(point[0], point[1]);
		estimated.set(key, [...estimated.get(key) ?? [], point]);
	}

	const destroyed: Map<string, HeightPoint[]> = new Map();

	for (const [x, y] of data.destroyed ?? []) {
		const key = getCellKey(x, y);

		if (!destroyed.has(key)) {
			destroyed.set(key, []);
		}

		destroyed.get(key).push([x, y, 0]);
	}

	const shifts: HeightData['shifts'] = new Map();

	for (const shift of data.shifts ?? []) {
		const key = getCellKey(shift[0], shift[1]);

		if (!shifts.has(key)) {
			shifts.set(key, []);
		}

		shifts.get(key).push(shift);
	}

	return {
		grid,
		estimated,
		shifts,
		destroyed,
		defaultHeight: data.defaultHeight ?? null,
		regions: data.regions ?? [],
		rubble: data.rubble ?? false,
		overrideOSM: data.overrideOSM ?? false
	};
}

function isInsideRing(x: number, y: number, ring: [number, number][]): boolean {
	let inside = false;

	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		if ((ring[i][1] > y) !== (ring[j][1] > y) &&
			x < (ring[j][0] - ring[i][0]) * (y - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) {
			inside = !inside;
		}
	}

	return inside;
}

const MetersPerFloor = 3.1;
// About 1 ton per built square meter (UNEP), at roughly 1.4 tons per cubic meter of loose rubble
const RubblePerFloor = 0.7;
// The pile of a tower spreads wide instead of growing: above 2.5 m the height is squeezed towards 3.6 m, so that no pile passes 1.5 floors (4.65 m)
const getRubbleHeight = (height: number): number => {
	const pile = Math.max(1, height / MetersPerFloor) * RubblePerFloor;
	return pile <= 2.5 ? pile : 2.5 + 1.1 * (1 - Math.exp((2.5 - pile) / 1.6));
};

// Buildings that have a destroyed mark inside their outline, or up to 6 m from their center, turn into rubble
function markDestroyed(tile: VectorTile.Tile, tileX: number, tileY: number, size: number, data: HeightData): void {
	const left = tileX * size - WorldSize / 2;
	const top = WorldSize / 2 - tileY * size;

	for (const layer of tile.layers.values()) {
		layer.features = layer.features.filter(feature => {
			if (feature.type !== VectorTile.FeatureType.Polygon || feature.tags.type !== 'building') {
				return true;
			}

			if (data.destroyed.size === 0) {
				return true;
			}

			const ring = feature.geometry[0].map(([x, y]) => [left + x, top - y] as [number, number]);
			const xs = ring.map(p => p[0]);
			const ys = ring.map(p => p[1]);
			const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];

			for (let cx = Math.floor((minX - 6) / CellSize); cx <= Math.floor((maxX + 6) / CellSize); cx++) {
				for (let cy = Math.floor((minY - 6) / CellSize); cy <= Math.floor((maxY + 6) / CellSize); cy++) {
					for (const [x, y] of data.destroyed.get(`${cx},${cy}`) ?? []) {
						if (Math.hypot(x - (minX + maxX) / 2, y - (minY + maxY) / 2) < 6 || isInsideRing(x, y, ring)) {
							if (!data.rubble || feature.tags.isPart) {
								return false;
							}

							const height = findHeight(data.grid, (minX + maxX) / 2, (minY + maxY) / 2, true) ?? 7;
							feature.tags.rubble = getRubbleHeight(height);
							return true;
						}
					}
				}
			}

			return true;
		});
	}
}

function findHeight(grid: Map<string, HeightPoint[]>, x: number, y: number, useNeighbors: boolean, maxDistance: number = MaxDistance): number {
	let best: number = null;
	let bestDistance = maxDistance;
	const neighbors: number[] = [];

	for (let dx = -1; dx <= 1; dx++) {
		for (let dy = -1; dy <= 1; dy++) {
			for (const point of grid.get(getCellKey(x + dx * CellSize, y + dy * CellSize)) ?? []) {
				const distance = Math.hypot(point[0] - x, point[1] - y);

				if (distance < CellSize) {
					neighbors.push(point[2]);
				}

				if (distance < bestDistance) {
					bestDistance = distance;
					best = point[2];
				}
			}
		}
	}

	if (best === null && useNeighbors && neighbors.length > 0) {
		// No data for this building: assume it is as tall as its neighbors
		return neighbors.sort((a, b) => a - b)[neighbors.length >> 1];
	}

	return best;
}

function findPhotoShift(data: HeightData, x: number, y: number): [number, number] {
	for (let dx = -1; dx <= 1; dx++) {
		for (let dy = -1; dy <= 1; dy++) {
			for (const shift of data.shifts.get(getCellKey(x + dx * 2, y + dy * 2)) ?? []) {
				if (Math.abs(shift[0] - x) < 0.3 && Math.abs(shift[1] - y) < 0.3) {
					return [shift[2], shift[3]];
				}
			}
		}
	}

	return null;
}

// Everything that was worked out for one map tile, in the order of its buildings
interface PreparedData {
	height: number[]; // 0 = as tagged, -1 = the building is gone
	shift: number[]; // east and south, per building
	roofFrom?: Record<number, [number, number]>; // instead of shift, where a taller building hides the roof in the photo (scripts-clean-ground.py)
	roofLine?: Record<number, RoofLine>; // the roof as seen in the photo, corner by corner, where one shift is not enough
	wall?: Record<number, number>; // colors of walls, taken from photos
	greenhouse?: Record<number, Greenhouse>; // drawn as a row of plastic tunnels (GreenhouseBuilder.ts). Only from a list that was checked by eye, never from the OSM tag
	rubble: Record<number, number>;
	trees: number[]; // east, south, height
	added?: ([number, number][] | [number, number][][])[]; // buildings that are missing in OSM: an outline, or an outline and its holes
	outline?: Record<number, [number, number][]>; // outlines that were fitted to the photo (scripts-refine-buildings.py)
	lean: number[]; // of this tile: lean east, lean south, offset east, offset south
}

type BuildingFeatures = VectorTile.Tile['layers'] extends Map<any, infer Layer> ? (Layer extends {features: infer Features} ? Features : never) : never;

function addBuildings(tile: VectorTile.Tile, rings: PreparedData['added'], tileX: number, tileY: number): BuildingFeatures {
	// Unique across neighboring tiles: the engine hides buildings whose id it has already drawn. Higher than any OSM way
	const firstId = 3e9 + ((tileX % 100) * 100 + tileY % 100) * 10000;
	const features = rings.map((ring, i): VectorTile.PolygonFeature => ({
		id: firstId + i,
		type: VectorTile.FeatureType.Polygon,
		tags: {type: 'building', osmId: firstId + i, osmType: 1},
		geometry: <[number, number][][]>(Array.isArray(ring[0][0]) ? ring : [ring])
	}));
	tile.layers.set('addedBuildings', {features});

	return <BuildingFeatures>features;
}

function getPreparedURL(tileX: number, tileY: number, zoom: number): string {
	return `${BasePath}/data/${DataSet}/${zoom}/${tileX}/${tileY}.json`;
}

async function applyPreparedData(tile: VectorTile.Tile, buildings: BuildingFeatures, tileX: number, tileY: number, zoom: number): Promise<boolean> {
	if (!await mayExist(`data/${DataSet}`, tileX, tileY)) {
		return false;
	}

	const response = await fetchAgain(getPreparedURL(tileX, tileY, zoom));

	if (!response.ok) {
		return false;
	}

	const {height, shift, rubble, trees, added, outline, roofFrom, roofLine, wall, greenhouse}: PreparedData = await response.json();

	if (added) {
		buildings.push(...addBuildings(tile, added, tileX, tileY));
	}

	const gone = new Set<BuildingFeatures[number]>();

	if (height.length !== buildings.length) {
		return false;
	}

	buildings.forEach((feature, i) => {
		if (height[i] < 0) {
			gone.add(feature);
			return;
		}

		if (height[i] > 0) {
			feature.tags.height = height[i];
		}

		if (outline?.[i]) {
			(<VectorTile.PolygonGeometry>feature.geometry)[0] = outline[i];
		}

		if (rubble[i]) {
			feature.tags.rubble = rubble[i];
		}

		if (wall?.[i]) {
			feature.tags.color = wall[i];
		}

		if (greenhouse?.[i]) {
			feature.tags.greenhouse = <any>greenhouse[i];
		}

		if (roofLine?.[i]) {
			feature.tags.roofLine = <any>roofLine[i];
		}

		[feature.tags.photoShiftX, feature.tags.photoShiftY] = roofFrom?.[i] ?? [shift[i * 2], shift[i * 2 + 1]];
	});

	for (const layer of tile.layers.values()) {
		layer.features = layer.features.filter(feature =>
			!gone.has(<any>feature) && !(trees && ['tree', 'treeRow', 'forest'].includes(<string>feature.tags.type))
		);
	}

	if (trees) {
		const features: VectorTile.Feature[] = [];

		for (let i = 0; i < trees.length; i += 3) {
			features.push({
				id: i,
				type: VectorTile.FeatureType.Point,
				tags: {type: 'tree', height: trees[i + 2]},
				geometry: [[trees[i], trees[i + 1]]]
			});
		}

		tile.layers.set('photoTrees', {features});
	}

	return true;
}

async function savePreparedData(
	tile: VectorTile.Tile,
	buildings: BuildingFeatures,
	lean: number[],
	offset: number[],
	photo: string,
	added: [number, number][][],
	tileX: number,
	tileY: number,
	zoom: number
): Promise<void> {
	const left = new Set([...tile.layers.values()].flatMap(layer => layer.features));
	const round = (value: unknown): number => Math.round((Number(value) || 0) * 10) / 10;
	const data: PreparedData = {height: [], shift: [], rubble: {}, trees: null, lean: lean ? [...lean, ...offset] : null};

	if (added) {
		data.added = added;
	}

	buildings.forEach((feature, i) => {
		data.height.push(left.has(feature) ? round(feature.tags.height) : -1);
		data.shift.push(round(feature.tags.photoShiftX), round(feature.tags.photoShiftY));

		if (feature.tags.rubble) {
			data.rubble[i] = round(feature.tags.rubble);
		}
	});

	if (photo) {
		const roofs = buildings.filter(feature => left.has(feature)).map(feature => (<VectorTile.PolygonGeometry>feature.geometry)[0].map(([x, y]) =>
			[x + (Number(feature.tags.photoShiftX) || 0), y + (Number(feature.tags.photoShiftY) || 0)] as [number, number]
		));
		const trees = await findTrees(photo, tileX, tileY, zoom, roofs).catch((): null => null);
		data.trees = trees && trees.flat().map(round);
	}

	// Buildings that are big enough to be a target, for demo/tools/build_world_areas.py
	const targets = buildings.filter(feature => left.has(feature) && !feature.tags.rubble && !feature.tags.isPart).map(feature => ({
		ring: (<VectorTile.PolygonGeometry>feature.geometry)[0].map(point => point.map(round)),
		height: round(feature.tags.height ?? Number(feature.tags.levels ?? 1) * 4)
	}));
	await fetch(getPreparedURL(tileX, tileY, zoom).replace(`/${zoom}/`, '/targets/'), {method: 'POST', body: JSON.stringify(targets)});

	await fetch(getPreparedURL(tileX, tileY, zoom), {method: 'POST', body: JSON.stringify(data)});
}

// Buildings that have neither a height nor a level count in OSM take the height of the nearest building in heights.json
export default async function fillMissingHeights(
	tile: VectorTile.Tile,
	tileX: number,
	tileY: number,
	zoom: number
): Promise<void> {
	const buildings = [...tile.layers.values()].flatMap(layer => layer.features.filter(feature =>
		feature.type === VectorTile.FeatureType.Polygon && feature.tags.type === 'building'
	));

	if (DataSet && !IsBakeWorker && await applyPreparedData(tile, buildings, tileX, tileY, zoom)) {
		return;
	}

	let added: [number, number][][] = null;

	if (IsBakeWorker) {
		const response = await fetch(`${BasePath}/misc/added/${tileX}/${tileY}.json`);

		if (response.ok && buildings.length < 30) {
			added = await response.json();
			buildings.push(...addBuildings(tile, added, tileX, tileY));
		}
	}

	const heightData = await getHeightData(tileX, tileY);
	const {grid, defaultHeight, regions, overrideOSM} = heightData;
	const size = WorldSize / (1 << zoom);
	markDestroyed(tile, tileX, tileY, size, heightData);
	const measured: PhotoBuilding[] = [];
	const measuredTags: VectorTile.FeatureTags[] = [];
	let photo: string = null;
	let missing = 0;
	let filled = 0;
	let total = 0;

	for (const layer of tile.layers.values()) {
		for (const feature of layer.features) {
			if (feature.type !== VectorTile.FeatureType.Polygon || feature.tags.type !== 'building') {
				continue;
			}

			total++;

			const ring = feature.geometry[0];
			const xs = ring.map(p => p[0]);
			const ys = ring.map(p => p[1]);
			const x = tileX * size - WorldSize / 2 + (Math.min(...xs) + Math.max(...xs)) / 2;
			const y = WorldSize / 2 - tileY * size - (Math.min(...ys) + Math.max(...ys)) / 2;
			const region = regions.find(({box}) => x > box[0] && y > box[1] && x < box[2] && y < box[3]);
			const setPhotoShift = (): void => {
				const height = <number>feature.tags.height ?? (<number>feature.tags.levels ?? 1) * 4;
				// Measuring every tile while flying is slow, so outside the prepared areas the roofs stay a little off
				if (region?.photo && !feature.tags.rubble && (IsBakeWorker || !DataSet)) {
					const left = tileX * size - WorldSize / 2;
					const top = WorldSize / 2 - tileY * size;

					photo = region.photo;
					measured.push({ring: ring.map(p => [left + p[0], top - p[1]]), height});
					measuredTags.push(feature.tags);
				}
			};

			const hasOSMHeight = feature.tags.height !== undefined || feature.tags.levels !== undefined;

			if (hasOSMHeight && (!overrideOSM || feature.tags.isPart || feature.tags.minHeight !== undefined || feature.tags.minLevel !== undefined)) {
				setPhotoShift();
				continue;
			}

			if (!hasOSMHeight) {
				missing++;
			}

			// In villages: a shed, a house of two floors, or a bigger house of three
			const area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) * 0.7;
			const typical = region?.bySize ? (area < 60 ? 3.5 : area < 320 ? 7 : 10) : region?.h ?? defaultHeight;
			const estimate = hasOSMHeight ? null : findHeight(heightData.estimated, x, y, false, 2);
			const height = estimate ?? findHeight(grid, x, y, !hasOSMHeight) ?? (hasOSMHeight ? null : typical);

			if (height !== null) {
				feature.tags.height = height;
				filled++;
			}

			setPhotoShift();
		}
	}

	const start = performance.now();
	const result = await measurePhotoShifts(measured, photo, tileX, tileY, zoom).catch(() => null);

	if (result) {
		measuredTags.forEach((tags, i) => [tags.photoShiftX, tags.photoShiftY] = result.shifts[i]);

		// Comparison with the shifts that were measured ahead of time (scripts-roof-lean.py)
		const differences = measured.map(({ring}, i) => {
			const xs = ring.map(p => p[0]);
			const ys = ring.map(p => p[1]);
			const known = findPhotoShift(heightData, (Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
			return known ? Math.hypot(known[0] - result.shifts[i][0], known[1] - result.shifts[i][1]) : null;
		}).filter(value => value !== null).sort((a, b) => a - b);

		const message = `[photo] ${tileX},${tileY}: ${measured.length} buildings, lean ${result.lean.map((v: number) => v.toFixed(2))}, offset ${result.offset.map((v: number) => v.toFixed(1))}, gain ${result.gain.toFixed(2)}, compared ${differences.length}, median difference ${differences[differences.length >> 1]?.toFixed(1)} m, ${Math.round(performance.now() - start)} ms`;

		console.log(message);
		new BroadcastChannel('photo-shifts').postMessage(message);
	}

	if (IsBakeWorker) {
		const [x, y] = [(tileX + 0.5) * size - WorldSize / 2, WorldSize / 2 - (tileY + 0.5) * size];
		const region = regions.find(({box}) => x > box[0] && y > box[1] && x < box[2] && y < box[3]);
		await savePreparedData(tile, buildings, result?.lean, result?.offset, region?.photo ?? null, added, tileX, tileY, zoom);
	}

	console.log(`[heights] ${tileX},${tileY}: ${total} buildings, ${missing} without height, ${filled} filled`);
}
