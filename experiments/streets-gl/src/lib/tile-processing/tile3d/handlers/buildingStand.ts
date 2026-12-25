import {VectorAreaRing} from "~/lib/tile-processing/vector/features/VectorArea";

// How a building stands on a slope. Its floors begin at the middle height of the ground along its walls, but never so
// low that less than one floor is left above the highest ground. Below the floors a plain wall goes down into the ground

export const OneFloor = 3.2; // no building is lower
const SampleStep = 5; // along the walls
const MissedGround = 0.2; // that may stick out between two samples
const MaxRiseWithoutFoundation = 0.6; // here the floors begin at the lowest ground, one wall is enough
const BuriedWall = 0.5; // under the lowest ground, without a foundation. Far from the camera the ground is painted with larger triangles
const FoundationDepth = 5; // under the lowest ground

export interface BuildingStand {
	base: number; // where the floors begin
	height: number; // of the roof above the base
	buried: number; // part of the height that is under the ground everywhere
	bottom: number; // of the plain wall below the base, or the same as the base if there is none
	blank: number; // how much of that plain wall can be seen, at the lowest ground
}

export interface WallPoints {
	positions: number[];
	lengths: number[]; // of wall, that every point stands for
}

export function getWallPoints(rings: VectorAreaRing[]): WallPoints {
	const positions: number[] = [];
	const lengths: number[] = [];

	for (const {nodes} of rings) {
		for (let i = 0; i < nodes.length; i++) {
			const from = nodes[i];
			const to = nodes[(i + 1) % nodes.length];
			const length = Math.hypot(to.x - from.x, to.y - from.y);
			const count = Math.max(1, Math.ceil(length / SampleStep));

			for (let j = 0; j < count; j++) {
				positions.push(from.x + (to.x - from.x) * j / count, from.y + (to.y - from.y) * j / count);
				lengths.push(length / count);
			}
		}
	}

	return {positions, lengths};
}

function getMiddle(heights: Float64Array, lengths: number[]): number {
	const order = lengths.map((_, i) => i).sort((a, b) => heights[a] - heights[b]);
	let left = lengths.reduce((sum, length) => sum + length, 0) / 2;

	for (const i of order) {
		left -= lengths[i];

		if (left <= 0) {
			return heights[i];
		}
	}

	return heights[order[order.length - 1]];
}

export function getBuildingStand(heights: Float64Array, lengths: number[], buildingHeight: number, isInAir: boolean): BuildingStand {
	let lowest = Infinity;
	let highest = -Infinity;

	for (const height of heights) {
		lowest = Math.min(lowest, height);
		highest = Math.max(highest, height);
	}

	// A canopy, or a part that begins above the ground, keeps its height
	const height = isInAir ? buildingHeight : Math.max(buildingHeight, OneFloor);
	const rise = highest - lowest;

	if (rise <= MaxRiseWithoutFoundation) {
		const buried = isInAir ? 0 : BuriedWall;
		const visible = isInAir ? height : Math.max(height, rise + MissedGround + OneFloor);

		return {base: lowest - buried, height: visible + buried, buried, bottom: lowest - buried, blank: 0};
	}

	const base = Math.max(getMiddle(heights, lengths), highest + MissedGround + Math.min(OneFloor, height) - height);

	return {base, height, buried: 0, bottom: lowest - FoundationDepth, blank: base - lowest};
}
