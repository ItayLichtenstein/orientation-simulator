import Tile3DExtrudedGeometry from "~/lib/tile-processing/tile3d/features/Tile3DExtrudedGeometry";
import AABB3D from "~/lib/math/AABB3D";
import MathUtils from "~/lib/math/MathUtils";
import OSMReference, {OSMReferenceType} from "~/lib/tile-processing/vector/features/OSMReference";
import {colorToComponents} from "~/lib/tile-processing/tile3d/builders/utils";
import Tile3DMultipolygon from "~/lib/tile-processing/tile3d/builders/Tile3DMultipolygon";
import FlatRoofBuilder from "~/lib/tile-processing/tile3d/builders/roofs/FlatRoofBuilder";
import SkillionRoofBuilder from "~/lib/tile-processing/tile3d/builders/roofs/SkillionRoofBuilder";
import RoofBuilder, {
	RoofGeometry,
	RoofParams,
	RoofSkirt
} from "~/lib/tile-processing/tile3d/builders/roofs/RoofBuilder";
import PyramidalRoofBuilder from "~/lib/tile-processing/tile3d/builders/roofs/PyramidalRoofBuilder";
import HippedRoofBuilder from "~/lib/tile-processing/tile3d/builders/roofs/HippedRoofBuilder";
import RoofGeometryValidator from "~/lib/tile-processing/tile3d/builders/roofs/RoofGeometryValidator";
import GabledRoofBuilder from "~/lib/tile-processing/tile3d/builders/roofs/GabledRoofBuilder";
import MansardRoofBuilder from "~/lib/tile-processing/tile3d/builders/roofs/MansardRoofBuilder";
import QuadrupleSaltboxRoofBuilder from "~/lib/tile-processing/tile3d/builders/roofs/QuadrupleSaltboxRoofBuilder";
import WallsBuilder, {WindowRule} from "~/lib/tile-processing/tile3d/builders/WallsBuilder";
import packRoofEdges from "~/lib/tile-processing/tile3d/builders/packRoofEdges";
import GreenhouseBuilder from "~/lib/tile-processing/tile3d/builders/GreenhouseBuilder";
import {Greenhouse, RoofLine} from "~/lib/tile-processing/vector/qualifiers/descriptors";
import Config from "~/app/Config";
import OrientedGabledRoofBuilder from "~/lib/tile-processing/tile3d/builders/roofs/OrientedGabledRoofBuilder";
import Vec3 from "~/lib/math/Vec3";
import OnionRoofBuilder from "~/lib/tile-processing/tile3d/builders/roofs/OnionRoofBuilder";
import DomeRoofBuilder from "~/lib/tile-processing/tile3d/builders/roofs/DomeRoofBuilder";
import {ExtrudedTextures} from "~/lib/tile-processing/tile3d/textures";
import Vec2 from "~/lib/math/Vec2";
import GambrelRoofBuilder from "~/lib/tile-processing/tile3d/builders/roofs/GambrelRoofBuilder";
import OrientedGambrelRoofBuilder from "~/lib/tile-processing/tile3d/builders/roofs/OrientedGambrelRoofBuilder";
import OrientedRoundRoofBuilder from "~/lib/tile-processing/tile3d/builders/roofs/OrientedRoundRoofBuilder";
import OrientedSaltboxRoofBuilder from "~/lib/tile-processing/tile3d/builders/roofs/OrientedSaltboxRoofBuilder";
import Tile3DTerrainMaskGeometry from "~/lib/tile-processing/tile3d/features/Tile3DTerrainMaskGeometry";
import {appendArrayInPlace} from "~/lib/tile-processing/utils";

export enum RoofType {
	Flat,
	Gabled,
	Gambrel,
	Hipped,
	Pyramidal,
	Onion,
	Dome,
	Round,
	Skillion,
	Mansard,
	QuadrupleSaltbox,
	Saltbox
}

function smoothstep(from: number, to: number, value: number): number {
	const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
	return t * t * (3 - 2 * t);
}

// The uv of rubble, which has no use for a real one. The shaders read anything under -1000 as rubble
const RubbleMark = -4096;

// Distance from the edge of the ring, positive inside and negative outside
function getDistanceInside(x: number, y: number, ring: Vec2[]): number {
	let inside = false;
	let distance = Infinity;

	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const a = ring[i];
		const b = ring[j];
		const dx = b.x - a.x;
		const dy = b.y - a.y;

		if ((a.y > y) !== (b.y > y) && x < dx * (y - a.y) / dy + a.x) {
			inside = !inside;
		}

		const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
		distance = Math.min(distance, Math.hypot(a.x + dx * t - x, a.y + dy * t - y));
	}

	return inside ? distance : -distance;
}

// Random heights on a 1x1 grid with smooth steps between them, 0 to 1
function getSmoothNoise(x: number, y: number, seed: number): number {
	const random = (i: number, j: number): number => {
		const value = Math.sin(i * 127.1 + j * 311.7 + (seed % 1000) * 74.7) * 43758.5453;
		return value - Math.floor(value);
	};
	const i = Math.floor(x);
	const j = Math.floor(y);
	const u = smoothstep(0, 1, x - i);
	const v = smoothstep(0, 1, y - j);

	return (random(i, j) * (1 - u) + random(i + 1, j) * u) * (1 - v) + (random(i, j + 1) * (1 - u) + random(i + 1, j + 1) * u) * v;
}

export default class Tile3DExtrudedGeometryBuilder {
	private readonly osmReference: OSMReference;
	private readonly arrays: {
		position: number[];
		uv: number[];
		normal: number[];
		textureId: number[];
		color: number[];
	} = {
		position: [],
		uv: [],
		normal: [],
		textureId: [],
		color: []
	};
	private readonly terrainMaskPositions: number[] = [];
	private readonly multipolygon: Tile3DMultipolygon;
	private readonly boundingBox: AABB3D = new AABB3D();

	public constructor(osmReference: OSMReference, multipolygon: Tile3DMultipolygon) {
		this.osmReference = osmReference;
		this.multipolygon = multipolygon;
	}

	public getAreaToOMBBRatio(): number {
		const ombb = this.multipolygon.getOMBB();
		const ombbArea = MathUtils.getPolygonAreaSigned(ombb);
		const multipolygonArea = this.multipolygon.getArea();

		return multipolygonArea / ombbArea;
	}

	public addWalls(
		{
			terrainHeight,
			minHeight,
			height,
			skirt,
			levels,
			windowWidth,
			color,
			textureIdWindow,
			textureIdWall,
			windowRule,
			floorHeightCode = 0,
			plainHeight = 0,
			isFoundation = false
		}: {
			terrainHeight: number;
			minHeight: number;
			height: number;
			skirt: RoofSkirt;
			levels: number;
			windowWidth: number;
			color: number;
			textureIdWindow: number;
			textureIdWall: number;
			windowRule?: WindowRule;
			floorHeightCode?: number; // height of a floor for the shader, 0-7 (getFloorHeightCode)
			plainHeight?: number; // the wall goes on so far below its floors, without windows
			isFoundation?: boolean; // a wall below the floors of a building, whose footprint is already there
		}
	): void {
		const noWalls = minHeight >= height;

		if (skirt) {
			for (const {points, hasWindows} of skirt) {
				const vertices = points.map(point => point.position);
				const heights = points.map(point => point.height);

				let skirtPartMaxHeight = 0;

				for (const height of heights) {
					skirtPartMaxHeight = Math.max(skirtPartMaxHeight, height);
				}

				let levelHeight = (height - minHeight) / levels;

				if (levelHeight < 0.01 || levels === 0) {
					levelHeight = 4;
				}

				let skirtLevels = (skirtPartMaxHeight - height) / levelHeight;

				if (hasWindows && skirtLevels > 0.5) {
					skirtLevels = Math.round(skirtLevels);
				}

				const walls = WallsBuilder.build({
					vertices,
					minHeight: height,
					height: skirtPartMaxHeight,
					heightPoints: heights,
					levels: skirtLevels,
					windowWidth,
					textureIdWall,
					textureIdWindow: hasWindows ? textureIdWindow : textureIdWall,
					windowRule
				});

				this.addAndPaintGeometry({
					position: walls.position,
					normal: walls.normal,
					uv: walls.uv,
					color,
					textureId: walls.textureId,
					heightOffset: terrainHeight
				});
			}
		}

		if (!noWalls) {
			// The uv also carries the number of floors and their height, whole numbers above the place on the wall
			const hasWindows = textureIdWindow !== textureIdWall;
			const uvOffset = new Vec2(0, 0.25);

			if (hasWindows) {
				uvOffset.y += 64 * Math.min(62, Math.floor(levels)) + 65536 * floorHeightCode;
			}

			const plainLevels = plainHeight / (height - minHeight) * levels;
			uvOffset.y -= plainLevels;

			for (const ring of this.multipolygon.rings) {
				const walls = WallsBuilder.build({
					vertices: ring.nodes.slice(),
					minHeight: minHeight - plainHeight,
					height: height,
					levels: levels + plainLevels,
					windowWidth,
					textureIdWall,
					textureIdWindow,
					windowRule,
					uvOffset
				});

				this.addAndPaintGeometry({
					position: walls.position,
					normal: walls.normal,
					uv: walls.uv,
					color,
					textureId: walls.textureId,
					heightOffset: terrainHeight
				});
			}
		}

		if (minHeight > 0) {
			const roof = new FlatRoofBuilder().build({
				multipolygon: this.multipolygon,
				buildingHeight: minHeight,
				height: 0,
				minHeight: minHeight,
				flip: true,
				direction: 0,
				angle: 0,
				orientation: null,
				scaleX: 10,
				scaleY: 10,
				isStretched: false
			});

			this.addAndPaintGeometry({
				position: roof.position,
				normal: roof.normal,
				uv: roof.uv,
				color,
				textureId: ExtrudedTextures.RoofConcrete,
				heightOffset: terrainHeight
			});
		} else if (!isFoundation) {
			const footprint = this.multipolygon.getFootprint({
				height: 0,
				flip: false
			});

			this.addMaskGeometry(footprint.positions);
		}
	}

	// A soft mound over the outline of a destroyed building. The aerial photo is draped over it (a roof with no photo shift)
	public addRubble({terrainHeight, height, seed}: {terrainHeight: number; height: number; seed: number}): void {
		const ring = this.multipolygon.rings[0].nodes;
		const xs = ring.map(node => node.x);
		const ys = ring.map(node => node.y);
		const spill = 2.5;
		const margin = spill + 1.5;
		const minX = Math.min(...xs) - margin;
		const minY = Math.min(...ys) - margin;
		const sizeX = Math.max(...xs) + margin - minX;
		const sizeY = Math.max(...ys) + margin - minY;
		const step = Math.max(2.4, Math.max(sizeX, sizeY) / 20);
		const countX = Math.ceil(sizeX / step);
		const countY = Math.ceil(sizeY / step);
		const clampX = (i: number): number => Math.min(countX, Math.max(0, i));
		const clampY = (j: number): number => Math.min(countY, Math.max(0, j));

		// Distance from the edge of the pile, positive inside. Blurring it rounds the corners of the outline
		let edge: number[][] = [];

		for (let i = 0; i <= countX; i++) {
			edge.push([]);

			for (let j = 0; j <= countY; j++) {
				edge[i].push(getDistanceInside(minX + i * step, minY + j * step, ring) + spill);
			}
		}

		for (let pass = 0; pass < 2; pass++) {
			edge = edge.map((column, i) => column.map((_, j) => {
				let sum = 0;

				for (let di = -1; di <= 1; di++) {
					for (let dj = -1; dj <= 1; dj++) {
						sum += edge[clampX(i + di)][clampY(j + dj)];
					}
				}

				return sum / 9;
			}));
		}

		// The sides fall gradually to the ground: over the whole pile for a small house, over 7 m for a large one
		const deepest = Math.max(...edge.map(column => Math.max(...column)));
		const skirt = Math.min(7, Math.max(3, deepest * 0.85));
		const lumpSize = Math.max(5, step * 2.5);
		const lumpHeight = Math.min(0.9, 0.3 + height * 0.2);
		const heights: number[][] = edge.map((column, i) => column.map((distance, j) => {
			const x = minX + i * step;
			const y = minY + j * step;
			const rise = smoothstep(0, skirt, distance);
			// Broad mounds with gentle lumps, no sharp folds
			const mounds = getSmoothNoise(x / 11, y / 11, seed);
			const lumps = getSmoothNoise(x / lumpSize, y / lumpSize, seed + 1) - 0.5;

			return rise * (height * (0.5 + 0.6 * mounds) + lumps * lumpHeight) + Math.max(-2, Math.min(0, distance) * 0.8) - 0.12;
		}));

		// Smooth shading: one normal per grid point, from the slope of the pile there
		const normals: number[][][] = heights.map((column, i) => column.map((_, j) => {
			const dx = (heights[clampX(i + 1)][j] - heights[clampX(i - 1)][j]) / ((clampX(i + 1) - clampX(i - 1)) * step);
			const dy = (heights[i][clampY(j + 1)] - heights[i][clampY(j - 1)]) / ((clampY(j + 1) - clampY(j - 1)) * step);
			const length = Math.hypot(dx, 1, dy);

			return [-dx / length, 1 / length, -dy / length];
		}));

		const position: number[] = [];
		const normal: number[] = [];

		for (let i = 0; i < countX; i++) {
			for (let j = 0; j < countY; j++) {
				const corners = [[i, j], [i, j + 1], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i + 1, j]];

				// Squares that are entirely under the ground
				if (corners.every(([a, b]) => heights[a][b] <= -0.8)) {
					continue;
				}

				for (const [a, b] of corners) {
					position.push(minX + a * step, heights[a][b], minY + b * step);
					normal.push(...normals[a][b]);
				}
			}
		}

		this.addAndPaintGeometry({
			position,
			normal,
			uv: new Array(position.length / 3 * 2).fill(RubbleMark), // tells the shaders that this is rubble
			color: 0xffffff,
			textureId: ExtrudedTextures.RoofConcrete,
			heightOffset: terrainHeight
		});
	}

	public addGreenhouse(
		{
			greenhouse,
			height,
			mercatorScale,
			photoShift,
			getGround
		}: {
			greenhouse: Greenhouse;
			height: number;
			mercatorScale: number;
			photoShift: [number, number];
			getGround: (x: number, z: number) => number;
		}
	): void {
		const geometry = new GreenhouseBuilder({
			multipolygon: this.multipolygon,
			greenhouse,
			height,
			mercatorScale,
			photoShift,
			getGround
		}).build();

		this.addAndPaintGeometry({
			...geometry,
			color: 0xffffff,
			heightOffset: 0
		});
		this.addMaskGeometry(this.multipolygon.getFootprint({height: 0, flip: false}).positions);
	}

	public addRoof(params: {
		terrainHeight: number;
		type: RoofType;
		buildingHeight: number;
		minHeight: number;
		height: number;
		direction: number;
		angle: number;
		orientation: 'along' | 'across';
		color: number;
		textureId: number;
		scaleX: number;
		scaleY: number;
		isStretched: boolean;
		flip: boolean;
		photoShift?: [number, number];
		roofLine?: RoofLine;
	}): {skirt?: RoofSkirt; facadeHeightOverride?: number} {
		let builder: RoofBuilder;

		switch (params.type) {
			case RoofType.Skillion: {
				builder = new SkillionRoofBuilder();
				break;
			}
			case RoofType.Pyramidal: {
				builder = new PyramidalRoofBuilder();
				break;
			}
			case RoofType.Onion: {
				builder = new OnionRoofBuilder();
				break;
			}
			case RoofType.Dome: {
				builder = new DomeRoofBuilder();
				break;
			}
			case RoofType.Hipped: {
				builder = new HippedRoofBuilder();
				break;
			}
			case RoofType.Gabled: {
				if (params.orientation === 'along' || params.orientation === 'across') {
					builder = new OrientedGabledRoofBuilder();
				} else {
					builder = new GabledRoofBuilder();
				}
				break;
			}
			case RoofType.Gambrel: {
				if (params.orientation === 'along' || params.orientation === 'across') {
					builder = new OrientedGambrelRoofBuilder();
				} else {
					builder = new GambrelRoofBuilder();
				}
				break;
			}
			case RoofType.Mansard: {
				builder = new MansardRoofBuilder();
				break;
			}
			case RoofType.Round:
				if (!params.orientation) {
					params.orientation = 'along';
				}

				builder = new OrientedRoundRoofBuilder();

				break;
			case RoofType.QuadrupleSaltbox: {
				builder = new QuadrupleSaltboxRoofBuilder();
				break;
			}
			case RoofType.Saltbox: {
				if (params.direction === null) {
					params.orientation = 'along';
				}

				builder = new OrientedSaltboxRoofBuilder();
				break;
			}
			default: {
				builder = new FlatRoofBuilder();
				break;
			}
		}

		const roof = this.buildRoofSafe(builder, {
			multipolygon: this.multipolygon,
			...params
		});

		if (params.roofLine) {
			this.applyRoofLine(roof, params.roofLine);
		} else if (params.photoShift) {
			// With an aerial photo, roof UVs hold the way from the vertex to its place in the photo: [east, south].
			// Edges are pulled 4% inwards, so that the street next to the building does not leak in
			const {x, y} = this.multipolygon.getPoleOfInaccessibility();

			for (let i = 0; i < roof.position.length / 3; i++) {
				roof.uv[i * 2] = params.photoShift[0] + (y - roof.position[i * 3 + 2]) * 0.04;
				roof.uv[i * 2 + 1] = params.photoShift[1] - (x - roof.position[i * 3]) * 0.04;
			}
		}

		if ((params.roofLine || params.photoShift) && roof.normal.every((value, i) => i % 3 !== 1 || value > 0.999)) {
			packRoofEdges(roof.position, roof.uv);
		}

		this.addAndPaintGeometry({
			position: roof.position,
			normal: roof.normal,
			uv: roof.uv,
			color: params.color,
			textureId: params.textureId,
			heightOffset: params.terrainHeight
		});

		return {
			skirt: roof.addSkirt ? roof.skirt : null,
			facadeHeightOverride: roof.facadeHeightOverride
		};
	}

	// Every vertex takes the shift of the nearest corner of the roof line
	private applyRoofLine(roof: RoofGeometry, roofLine: RoofLine): void {
		for (let i = 0; i < roof.position.length / 3; i++) {
			const east = roof.position[i * 3 + 2];
			const south = Config.TileSize - roof.position[i * 3];
			let nearest = roofLine[0];
			let minDistance = Infinity;

			for (const corner of roofLine) {
				const distance = (corner[0] - east) ** 2 + (corner[1] - south) ** 2;

				if (distance < minDistance) {
					minDistance = distance;
					nearest = corner;
				}
			}

			roof.uv[i * 2] = nearest[2];
			roof.uv[i * 2 + 1] = nearest[3];
		}
	}

	private buildRoofSafe(builder: RoofBuilder, params: RoofParams): RoofGeometry {
		let roof = builder.build(params);

		if (roof === null/* || !RoofGeometryValidator.validate(roof, params.multipolygon)*/) {
			roof = new FlatRoofBuilder().build(params);
		}

		return roof;
	}

	private addAndPaintGeometry(
		{
			position,
			normal,
			uv,
			color,
			textureId,
			heightOffset
		}: {
			position: number[];
			normal: number[];
			uv: number[];
			color: number;
			textureId: number | number[];
			heightOffset: number;
		}
	): void {
		this.applyHeightOffsetToVertices(position, heightOffset);
		this.addVerticesToBoundingBox(position);

		let shouldPushTextureId = true;

		appendArrayInPlace(this.arrays.position, position);
		appendArrayInPlace(this.arrays.normal, normal);
		appendArrayInPlace(this.arrays.uv, uv);

		if (typeof textureId !== 'number') {
			this.arrays.textureId.push(...textureId);
			shouldPushTextureId = false;
		}

		const vertexCount = position.length / 3;
		const colorComponents = colorToComponents(color);

		for (let i = 0; i < vertexCount; i++) {
			this.arrays.color.push(...colorComponents);

			if (shouldPushTextureId) {
				this.arrays.textureId.push(textureId as number);
			}
		}
	}

	private addMaskGeometry(position: number[]): void {
		for (let i = 0; i < position.length; i += 3) {
			this.terrainMaskPositions.push(position[i], position[i + 2]);
		}
	}

	private addVerticesToBoundingBox(vertices: number[]): void {
		const tempVec3 = new Vec3();

		for (let i = 0; i < vertices.length; i += 3) {
			tempVec3.set(vertices[i], vertices[i + 1], vertices[i + 2]);
			this.boundingBox.includePoint(tempVec3);
		}
	}

	private applyHeightOffsetToVertices(vertices: number[], heightOffset: number): void {
		for (let i = 1; i < vertices.length; i += 3) {
			vertices[i] += heightOffset;
		}
	}

	private getIDBuffer(): Uint32Array {
		const idBuffer = new Uint32Array(2);
		const osmType = this.osmReference.type;
		const osmId = this.osmReference.id;

		if (osmType === OSMReferenceType.Way || osmType === OSMReferenceType.Relation) {
			const typeInt = osmType === OSMReferenceType.Way ? 0 : 1;

			idBuffer[0] = Math.min(osmId, 0xffffffff);
			idBuffer[1] = MathUtils.shiftLeft(typeInt, 19) + MathUtils.shiftRight(typeInt, 32);
		}

		return idBuffer;
	}

	public getGeometry(): Tile3DExtrudedGeometry {
		return {
			type: 'extruded',
			boundingBox: this.boundingBox,
			positionBuffer: new Float32Array(this.arrays.position),
			normalBuffer: new Float32Array(this.arrays.normal),
			uvBuffer: new Float32Array(this.arrays.uv),
			textureIdBuffer: new Uint8Array(this.arrays.textureId),
			colorBuffer: new Uint8Array(this.arrays.color),
			idBuffer: this.getIDBuffer()
		};
	}

	public getTerrainMaskGeometry(): Tile3DTerrainMaskGeometry {
		return {
			type: 'mask',
			positionBuffer: new Float32Array(this.terrainMaskPositions)
		};
	}
}
