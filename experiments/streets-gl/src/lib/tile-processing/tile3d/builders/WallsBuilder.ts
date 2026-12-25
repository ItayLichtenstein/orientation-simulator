import Vec3 from "~/lib/math/Vec3";
import Vec2 from "~/lib/math/Vec2";
import MathUtils from "~/lib/math/MathUtils";
import Config from "~/app/Config";

// How the windows of a building are divided into columns
export interface WindowRule {
	spread: number; // columns this many times wider, 1 = as they are
	spreadFrom: number; // only in walls with more columns than this
	byDirection: boolean; // a city with a rule of its own (extruded.vert), which has to know where a wall looks
}

export interface WallSegment {
	start: number; // along the wall, in windows, above the packed facts about the wall
	end: number;
	hasWindow: boolean;
	corners: number; // start + 4 * end: 1 = outward, 2 = inward, 0 = neither, 3 = outward and a balcony may go round it
	index: number; // of the wall in the outline, 0-7
}

// Texture ids from here on are not textures: 20 + 8 * city + the index of the wall. Only extruded.vert reads them
export const FirstCityTextureId = 20;

// The next wall after an outward corner looks a quarter turn further, in this direction of counting
const TurnStep = 1;

const DefaultWindowRule: WindowRule = {spread: 1, spreadFrom: 0, byDirection: false};

export default class WallsBuilder {
	public static build(
		{
			vertices,
			minHeight,
			height,
			heightPoints,
			levels,
			windowWidth,
			textureIdWindow,
			textureIdWall,
			windowRule = DefaultWindowRule,
			uvOffset = new Vec2(0, 0.25)
		}: {
			vertices: Vec2[];
			minHeight: number;
			height: number;
			heightPoints?: number[];
			levels: number;
			windowWidth: number;
			textureIdWindow: number;
			textureIdWall: number;
			windowRule?: WindowRule;
			uvOffset?: Vec2;
		}
	): {position: number[]; uv: number[]; normal: number[]; textureId: number[]} {
		let isClosed = false;

		if (vertices[0].equals(vertices[vertices.length - 1])) {
			vertices = vertices.slice(1);
			isClosed = true;

			if (heightPoints) {
				heightPoints = heightPoints.slice(1);
			}
		}

		const edgeSmoothness = this.getEdgeSmoothness(vertices, isClosed);

		const firstNonSmoothEdgeIndex = edgeSmoothness.findIndex((smoothness) => !smoothness);

		if (firstNonSmoothEdgeIndex > 0) {
			for (let i = 0; i < firstNonSmoothEdgeIndex; i++) {
				edgeSmoothness.push(edgeSmoothness.shift());
				vertices.push(vertices.shift());

				if (heightPoints) {
					heightPoints.push(heightPoints.shift());
				}
			}
		}

		const segmentNormals = this.getSegmentsNormals(vertices, isClosed);
		const walls = this.getWalls(vertices, segmentNormals, isClosed, edgeSmoothness, windowWidth, windowRule);

		const positions = this.getWallPositions(vertices, isClosed, minHeight, height, heightPoints);
		const {uvs, textureIds} = this.getWallUVsAndTextureIds({
			vertices,
			isClosed,
			height,
			minHeight,
			heightPoints,
			levels,
			textureIdWall,
			textureIdWindow,
			walls,
			uvOffset
		});
		const normals = this.getWallNormals(segmentNormals, edgeSmoothness, isClosed);

		return {
			position: positions,
			uv: uvs,
			normal: normals,
			textureId: textureIds
		};
	}

	private static getNextVertex(vertexIndex: number, vertices: Vec2[], isClosed: boolean): Vec2 | null {
		const index = vertexIndex + 1;

		if (index > vertices.length - 1) {
			if (isClosed) {
				return vertices[0];
			} else {
				return null;
			}
		}

		return vertices[index];
	}

	private static getPreviousVertex(vertexIndex: number, vertices: Vec2[], isClosed: boolean): Vec2 | null {
		const index = vertexIndex - 1;

		if (index < 0) {
			if (isClosed) {
				return vertices[vertices.length - 1];
			} else {
				return null;
			}
		}

		return vertices[index];
	}

	private static getEdgeSmoothness(vertices: Vec2[], isClosed: boolean): boolean[] {
		const edgeSmoothness: boolean[] = [];

		for (let i = 0; i < vertices.length; i++) {
			const vertex = vertices[i];
			const nextVertex = this.getNextVertex(i, vertices, isClosed);
			const prevVertex = this.getPreviousVertex(i, vertices, isClosed);

			if (!nextVertex || !prevVertex) {
				edgeSmoothness.push(false);
				continue;
			}

			const segmentVector = Vec2.normalize(Vec2.sub(nextVertex, vertex));
			const prevSegmentVector = Vec2.normalize(Vec2.sub(vertex, prevVertex));
			const dotProduct = Vec2.dot(segmentVector, prevSegmentVector);

			edgeSmoothness.push(dotProduct > Math.cos(MathUtils.toRad(Config.BuildingSmoothNormalsThreshold)));
		}

		return edgeSmoothness;
	}

	private static getWalls(
		vertices: Vec2[],
		segmentNormals: Vec3[],
		isClosed: boolean,
		edgeSmoothness: boolean[],
		windowWidth: number,
		windowRule: WindowRule
	): WallSegment[] {
		const uvProgress: [number, number][] = [];
		const segmentCount = isClosed ? vertices.length : (vertices.length - 1);
		let currentProgress = 0;

		for (let i = 0; i < segmentCount; i++) {
			const vertex = vertices[i];
			const nextVertex = this.getNextVertex(i, vertices, isClosed);

			if (!nextVertex) break;

			const segmentLength = Vec2.getLength(Vec2.sub(nextVertex, vertex));
			const isNextVertexSmooth = edgeSmoothness[i + 1] ?? edgeSmoothness[0];

			uvProgress.push([currentProgress, currentProgress + segmentLength]);

			if (!isNextVertexSmooth) {
				currentProgress = 0;
			} else {
				currentProgress += segmentLength
			}
		}

		const facing = windowRule.byDirection ? this.getLongestSegmentDirection(vertices, segmentNormals) : 0;
		const processedWalls: WallSegment[] = [];
		let currentWall: [number, number][] = [];
		let wallIndex: number = 0;

		for (let i = 0; i < uvProgress.length; i++) {
			const segment = uvProgress[i];
			const nextSegment = uvProgress[i + 1];

			currentWall.push(segment);

			if (!nextSegment || nextSegment[0] === 0) {
				const wallLength = currentWall[currentWall.length - 1][1];
				const firstSegment = i - currentWall.length + 1;
				const maxWindowCount = wallLength < windowWidth * 0.375 ? 0 :
					Math.max(1, Math.min(62, Math.round(wallLength / windowWidth)));
				const spreadWindowCount = windowRule.spread > 1 && maxWindowCount > windowRule.spreadFrom ?
					Math.max(2, Math.round(wallLength / windowWidth / windowRule.spread)) : maxWindowCount;
				const windowCount = windowRule.byDirection ? maxWindowCount : spreadWindowCount;
				const actualWindowWidth = (wallLength || 1) / (windowCount || 1);
				let wallNumber = wallIndex % 8;

				if (windowRule.byDirection && windowCount > 0) {
					// Where the wall looks, + 4 if it would have only two columns by the spread (its color depends on that)
					wallNumber = this.getQuarterTurns(segmentNormals[i - (currentWall.length >> 1)], facing) +
						(maxWindowCount > 2 && spreadWindowCount < 3 ? 4 : 0);
				}

				// Facts about the wall for the shader, whole numbers above the place itself: the number of columns, the number
				// of the wall, the width of a column in tenths of the usual one
				const facts = 0.25 + 64 * (windowCount || 1) + 4096 * wallNumber +
					32768 * Math.max(1, Math.min(31, Math.round(actualWindowWidth / windowWidth * 10)));
				const corners = isClosed ?
					this.getCornerType(vertices, segmentNormals, firstSegment - 1, firstSegment) +
					4 * this.getCornerType(vertices, segmentNormals, i, i + 1) : 0;

				for (const [start, end] of currentWall) {
					processedWalls.push({
						start: start / actualWindowWidth + facts,
						end: end / actualWindowWidth + facts,
						hasWindow: windowCount > 0,
						corners,
						index: wallIndex % 8
					});
				}

				currentWall = [];
				wallIndex++;
			}
		}

		if (windowRule.byDirection && isClosed) {
			this.markTurns(processedWalls, windowWidth, vertices);
		}

		return processedWalls;
	}

	// Corners where a balcony can go round: both walls are straight and 5.5 m long (a column is 4.8 m) and look to two
	// neighbouring sides of the house. Both walls hear of it, so the shader puts the same thing on both sides
	private static markTurns(walls: WallSegment[], windowWidth: number, vertices: Vec2[]): void {
		const MinLength = windowWidth * 5.5 / 4.8;
		const getSide = (wall: WallSegment): number => Math.floor(wall.start / 4096) % 4;
		// not a piece of a curved wall
		const isAlone = (i: number): boolean => walls[(i + 1) % walls.length].index !== walls[i].index &&
			walls[(i + walls.length - 1) % walls.length].index !== walls[i].index;
		const lengths = vertices.map((vertex, i) => Vec2.distance(vertex, vertices[(i + 1) % vertices.length]));

		walls.forEach((wall, i) => {
			const j = (i + 1) % walls.length;
			const next = walls[j];

			if (
				(wall.corners >> 2) === 1 && (next.corners & 3) === 1 && isAlone(i) && isAlone(j) &&
				wall.hasWindow && next.hasWindow && lengths[i] >= MinLength && lengths[j] >= MinLength &&
				getSide(next) === (getSide(wall) + TurnStep) % 4
			) {
				wall.corners += 8;
				next.corners += 2;
			}
		});
	}

	private static getLongestSegmentDirection(vertices: Vec2[], segmentNormals: Vec3[]): number {
		let maxLength = 0;
		let direction = 0;

		for (let i = 0; i < segmentNormals.length; i++) {
			const length = Vec2.distance(vertices[i], vertices[(i + 1) % vertices.length]);

			if (length > maxLength) {
				maxLength = length;
				direction = Math.atan2(segmentNormals[i].z, segmentNormals[i].x);
			}
		}

		return direction;
	}

	// 0 = looks in this direction, 2 = away from it, 1 and 3 = to its sides
	private static getQuarterTurns(normal: Vec3, direction: number): number {
		const turns = Math.round((Math.atan2(normal.z, normal.x) - direction) / Math.PI * 2);

		return ((turns % 4) + 4) % 4;
	}

	// The corner between two segments of a closed outline: 1 = outward, 2 = inward, 0 = neither
	private static getCornerType(vertices: Vec2[], segmentNormals: Vec3[], segmentIndex: number, nextIndex: number): number {
		const count = segmentNormals.length;
		const normal = segmentNormals[(segmentIndex + count) % count];
		const start = vertices[(nextIndex + count) % count];
		const end = vertices[(nextIndex + 1) % count];
		const side = Vec2.sub(end, start);
		const lengths = Vec2.getLength(side) * Math.hypot(normal.x, normal.z);
		const turn = (side.x * normal.x + side.y * normal.z) / (lengths || 1);

		return turn < -0.3 ? 1 : (turn > 0.3 ? 2 : 0);
	}

	private static getSegmentsNormals(vertices: Vec2[], isClosed: boolean): Vec3[] {
		const normals: Vec3[] = [];
		const segmentCount = isClosed ? vertices.length : (vertices.length - 1);

		for (let i = 0; i < segmentCount; i++) {
			const vertex = vertices[i];
			const nextVertex = this.getNextVertex(i, vertices, isClosed);
			const segmentLength = Vec2.distance(vertex, nextVertex);

			const normal = MathUtils.calculateNormal(
				new Vec3(nextVertex.x, 0, nextVertex.y),
				new Vec3(vertex.x, 0, vertex.y),
				new Vec3(vertex.x, 1, vertex.y),
			);

			normals.push(Vec3.multiplyScalar(normal, segmentLength));
		}

		return normals;
	}

	private static getNextSegmentNormal(segmentIndex: number, segmentNormals: Vec3[], isClosed: boolean): Vec3 | null {
		const index = segmentIndex + 1;

		if (index > segmentNormals.length - 1) {
			if (isClosed) {
				return segmentNormals[0];
			} else {
				return null;
			}
		}

		return segmentNormals[index];
	}

	private static getPreviousSegmentNormal(segmentIndex: number, segmentNormals: Vec3[], isClosed: boolean): Vec3 | null {
		const index = segmentIndex - 1;

		if (index < 0) {
			if (isClosed) {
				return segmentNormals[segmentNormals.length - 1];
			} else {
				return null;
			}
		}

		return segmentNormals[index];
	}

	private static getWallNormals(segmentNormals: Vec3[], edgeSmoothness: boolean[], isClosed: boolean): number[] {
		const normals: number[] = [];

		for (let i = 0; i < segmentNormals.length; i++) {
			const normal = segmentNormals[i];
			const normalNormalized = Vec3.normalize(segmentNormals[i]);

			const nextNormal = this.getNextSegmentNormal(i, segmentNormals, isClosed) ?? normal;
			const prevNormal = this.getPreviousSegmentNormal(i, segmentNormals, isClosed) ?? normal;

			const isSmooth: [boolean, boolean] = [
				edgeSmoothness[i],
				i === edgeSmoothness.length - 1 ? edgeSmoothness[0] : edgeSmoothness[i + 1]
			];

			const vertexSides: number[] = [1, 0, 0, 1, 0, 1];

			for (let j = 0; j < 6; j++) {
				const side = vertexSides[j];

				if (isSmooth[side]) {
					const neighborNormal = side === 1 ? nextNormal : prevNormal;
					normals.push(...Vec3.toArray(Vec3.normalize(Vec3.add(normal, neighborNormal))));
				} else {
					normals.push(normalNormalized.x, normalNormalized.y, normalNormalized.z);
				}
			}
		}

		return normals;
	}

	private static getWallPositions(
		vertices: Vec2[],
		isClosed: boolean,
		minHeight: number,
		height: number,
		heightPoints?: number[]
	): number[] {
		const positions: number[] = [];

		const segmentCount = isClosed ? vertices.length : (vertices.length - 1);

		for (let i = 0; i < segmentCount; i++) {
			const vertex = vertices[i];
			const nextVertex = this.getNextVertex(i, vertices, isClosed);
			let vertexHeight: number;
			let nextVertexHeight: number;

			if (heightPoints) {
				vertexHeight = heightPoints[i];
				nextVertexHeight = heightPoints[i + 1] ?? heightPoints[0];
			} else {
				vertexHeight = height;
				nextVertexHeight = height;
			}

			positions.push(nextVertex.x, minHeight, nextVertex.y);
			positions.push(vertex.x, minHeight, vertex.y);
			positions.push(vertex.x, vertexHeight, vertex.y);

			positions.push(nextVertex.x, minHeight, nextVertex.y);
			positions.push(vertex.x, vertexHeight, vertex.y);
			positions.push(nextVertex.x, nextVertexHeight, nextVertex.y);
		}

		return positions;
	}

	private static getWallUVsAndTextureIds(
		{
			vertices,
			isClosed,
			height,
			minHeight,
			heightPoints,
			levels,
			textureIdWall,
			textureIdWindow,
			walls,
			uvOffset
		}: {
			vertices: Vec2[];
			isClosed: boolean;
			height: number;
			minHeight: number;
			heightPoints?: number[];
			levels: number;
			textureIdWall: number;
			textureIdWindow: number;
			walls: WallSegment[];
			uvOffset: Vec2;
		}
	): {
		uvs: number[];
		textureIds: number[];
	} {
		const uvs: number[] = [];
		const textureIds: number[] = [];

		const segmentCount = isClosed ? vertices.length : (vertices.length - 1);

		for (let i = 0; i < segmentCount; i++) {
			let vertexHeight: number;
			let nextVertexHeight: number;

			if (heightPoints) {
				vertexHeight = heightPoints[i];
				nextVertexHeight = heightPoints[i + 1] ?? heightPoints[0];
			} else {
				vertexHeight = height;
				nextVertexHeight = height;
			}

			vertexHeight -= minHeight;
			nextVertexHeight -= minHeight;

			const {start, end, hasWindow, corners, index} = walls[i];
			const uvY = uvOffset.y + 4096 * corners;

			let uvMax0 = Math.max(nextVertexHeight, vertexHeight) / (height - minHeight) * levels;
			let uvMax1 = uvMax0;

			if (vertexHeight > nextVertexHeight) {
				uvMax1 *= nextVertexHeight / vertexHeight;
			} else if (nextVertexHeight > vertexHeight) {
				uvMax0 *= vertexHeight / nextVertexHeight;
			}

			uvs.push(
				uvOffset.x + end, uvY,
				uvOffset.x + start, uvY,
				uvOffset.x + start, uvY + uvMax0
			);
			uvs.push(
				uvOffset.x + end, uvY,
				uvOffset.x + start, uvY + uvMax0,
				uvOffset.x + end, uvY + uvMax1
			);

			let textureId = hasWindow ? textureIdWindow : textureIdWall;

			if (hasWindow && textureId >= FirstCityTextureId) {
				textureId += index;
			}

			for (let i = 0; i < 6; i++) {
				textureIds.push(textureId);
			}
		}

		return {uvs, textureIds};
	}
}