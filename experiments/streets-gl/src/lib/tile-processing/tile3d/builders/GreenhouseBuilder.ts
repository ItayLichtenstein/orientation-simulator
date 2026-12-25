import Tile3DMultipolygon from "~/lib/tile-processing/tile3d/builders/Tile3DMultipolygon";
import {Greenhouse} from "~/lib/tile-processing/vector/qualifiers/descriptors";
import MathUtils from "~/lib/math/MathUtils";

// Texture ids from here on are not textures: 240 + the cover (0 = clear plastic, 1 = netting, 2 = white), + 4 on a wall. Only
// extruded.vert reads them. The cities of WallsBuilder end at 171
export const FirstGreenhouseTextureId = 240;

const PiecesPerTunnel = 10;
const EavesShare = 0.58; // of the height, from the shadows of large greenhouses in Khan Yunis: 2.6 of 4.5 m
const WallDepth = 0.5; // meters under the ground, so that no gap opens on a slope
const WallPhotoInset = 2.5; // a wall takes its color from the photo of the roof, this far inside

type Point = [number, number]; // north and east, as in the rest of the tile

interface Piece {
	from: number; // meters across the tunnels
	to: number;
	left: number; // the tunnel it belongs to
	right: number;
}

export interface GreenhouseGeometry {
	position: number[];
	normal: number[];
	uv: number[];
	textureId: number[];
}

// A row of plastic tunnels over one outline: low walls, a half ellipse over every tunnel, and the end walls that close them.
// The uv carries two distances and the shift in the aerial photo: 4096 * (1 + distance) + (shift + 64) * 32, read by
// extruded.vert. The distances of a roof: across the tunnel (0 and 2 = its sides, 1 = its ridge, in steps of 1/1024) and along it
// (1/16 m). Of a wall: along it (1/16 m) and up from the ground (1/64 m)
export default class GreenhouseBuilder {
	private readonly multipolygon: Tile3DMultipolygon;
	private readonly height: number;
	private readonly eaves: number;
	private readonly mercatorScale: number;
	private readonly photoShift: [number, number];
	private readonly cover: number;
	private readonly getGround: (x: number, z: number) => number;
	private readonly along: Point;
	private readonly across: Point;
	private readonly pieces: Piece[] = [];
	private alongFrom: number = Infinity;
	private readonly geometry: GreenhouseGeometry = {position: [], normal: [], uv: [], textureId: []};

	public constructor(
		{
			multipolygon,
			greenhouse,
			height,
			mercatorScale,
			photoShift,
			getGround
		}: {
			multipolygon: Tile3DMultipolygon;
			greenhouse: Greenhouse;
			height: number;
			mercatorScale: number;
			photoShift: [number, number];
			getGround: (x: number, z: number) => number;
		}
	) {
		const [direction, cover, ...valleys] = greenhouse;
		const angle = MathUtils.toRad(direction);

		this.multipolygon = multipolygon;
		this.height = height;
		this.eaves = height * EavesShare;
		this.mercatorScale = mercatorScale;
		this.photoShift = photoShift ?? [0, 0];
		this.cover = cover;
		this.getGround = getGround;
		this.along = [Math.cos(angle), Math.sin(angle)];
		this.across = [-Math.sin(angle), Math.cos(angle)];

		let from = Infinity;
		let to = -Infinity;

		for (const ring of multipolygon.rings) {
			for (const node of ring.nodes) {
				const distance = this.getAcross([node.x, node.y]);
				from = Math.min(from, distance);
				to = Math.max(to, distance);
				this.alongFrom = Math.min(this.alongFrom, this.getAlong([node.x, node.y]));
			}
		}

		const sides = [0, ...valleys, 1].map(value => from + value * (to - from));

		for (let i = 0; i < sides.length - 1; i++) {
			const middle = (sides[i] + sides[i + 1]) / 2;
			const radius = (sides[i + 1] - sides[i]) / 2;

			for (let j = 0; j < PiecesPerTunnel; j++) {
				this.pieces.push({
					from: middle - radius * Math.cos(Math.PI * j / PiecesPerTunnel),
					to: middle - radius * Math.cos(Math.PI * (j + 1) / PiecesPerTunnel),
					left: sides[i],
					right: sides[i + 1]
				});
			}
		}
	}

	public build(): GreenhouseGeometry {
		this.addRoof();
		this.addWalls();

		return this.geometry;
	}

	private getAcross(point: Point): number {
		return point[0] * this.across[0] + point[1] * this.across[1];
	}

	private getAlong(point: Point): number {
		return point[0] * this.along[0] + point[1] * this.along[1];
	}

	// -1 and 1 = the sides of the tunnel, 0 = its ridge
	private static getPlaceInTunnel(distance: number, piece: Piece): number {
		const place = (distance - piece.left) / (piece.right - piece.left) * 2 - 1;

		return Math.max(-1, Math.min(1, place));
	}

	private getArchHeight(place: number): number {
		return this.eaves + (this.height - this.eaves) * Math.sqrt(1 - place * place);
	}

	private pack(distance: number, shift: number): number {
		return 4096 * (1 + Math.round(Math.max(0, Math.min(3900, distance)))) + Math.round((Math.max(-63, Math.min(63, shift)) + 64) * 32);
	}

	private addVertex(point: Point, y: number, normal: [number, number, number], u: number, v: number, inset: Point, textureId: number): void {
		this.geometry.position.push(point[0], this.getGround(point[0], point[1]) + y, point[1]);
		this.geometry.normal.push(...normal);
		this.geometry.uv.push(
			this.pack(u, this.photoShift[0] + inset[1]),
			this.pack(v, this.photoShift[1] - inset[0])
		);
		this.geometry.textureId.push(textureId);
	}

	private addRoof(): void {
		const footprint = this.multipolygon.getFootprint({height: 0, flip: false}).positions;
		const rise = (this.height - this.eaves) * this.mercatorScale; // heights are scaled only later (applyMercatorFactorToExtrudedFeatures)

		for (let i = 0; i < footprint.length; i += 9) {
			const triangle: Point[] = [0, 3, 6].map(offset => [footprint[i + offset], footprint[i + offset + 2]]);

			for (const piece of this.pieces) {
				const polygon = this.clip(this.clip(triangle, piece.from, 1), piece.to, -1);

				for (let j = 2; j < polygon.length; j++) {
					for (const point of [polygon[0], polygon[j - 1], polygon[j]]) {
						const place = GreenhouseBuilder.getPlaceInTunnel(this.getAcross(point), piece);
						const radius = (piece.right - piece.left) / 2;
						const sideways = place / radius;
						const up = Math.max(0.02, Math.sqrt(1 - place * place)) / rise;
						const length = Math.hypot(sideways, up);

						this.addVertex(
							point,
							this.getArchHeight(place),
							[this.across[0] * sideways / length, up / length, this.across[1] * sideways / length],
							(place + 1) * 1024,
							(this.getAlong(point) - this.alongFrom) * 16,
							[0, 0],
							FirstGreenhouseTextureId + this.cover
						);
					}
				}
			}
		}
	}

	// The part of a convex polygon on one side of a line along the tunnels
	private clip(polygon: Point[], line: number, side: 1 | -1): Point[] {
		const result: Point[] = [];

		for (let i = 0; i < polygon.length; i++) {
			const a = polygon[i];
			const b = polygon[(i + 1) % polygon.length];
			const distanceA = (this.getAcross(a) - line) * side;
			const distanceB = (this.getAcross(b) - line) * side;

			if (distanceA >= 0) {
				result.push(a);
			}

			if ((distanceA > 0 && distanceB < 0) || (distanceA < 0 && distanceB > 0)) {
				const t = distanceA / (distanceA - distanceB);
				result.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
			}
		}

		return result;
	}

	private addWalls(): void {
		for (const ring of this.multipolygon.rings) {
			for (let i = 0; i < ring.nodes.length - 1; i++) {
				const start: Point = [ring.nodes[i].x, ring.nodes[i].y];
				const end: Point = [ring.nodes[i + 1].x, ring.nodes[i + 1].y];
				const length = Math.hypot(end[0] - start[0], end[1] - start[1]);

				if (length < 0.01) {
					continue;
				}

				this.addWall(start, end, length);
			}
		}
	}

	private addWall(start: Point, end: Point, length: number): void {
		const direction: Point = [(end[0] - start[0]) / length, (end[1] - start[1]) / length];
		const normal: [number, number, number] = [direction[1], 0, -direction[0]];
		const inset: Point = [-direction[1] * WallPhotoInset, direction[0] * WallPhotoInset];
		const from = this.getAcross(start);
		const step = this.getAcross(end) - from;

		for (const piece of this.pieces) {
			let a = 0;
			let b = 1;

			if (Math.abs(step) > 0.001) {
				const t0 = (piece.from - from) / step;
				const t1 = (piece.to - from) / step;
				a = Math.max(0, Math.min(t0, t1));
				b = Math.min(1, Math.max(t0, t1));
			} else if (from < piece.from - 0.001 || from > piece.to + 0.001) {
				continue;
			}

			if (b - a < 0.0001) {
				continue;
			}

			const corners = [a, b].map(t => {
				const point: Point = [start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t];

				return {
					point,
					top: this.getArchHeight(GreenhouseBuilder.getPlaceInTunnel(this.getAcross(point), piece)),
					distance: t * length
				};
			});
			const add = (corner: 0 | 1, isTop: boolean): void => {
				const {point, top, distance} = corners[corner];

				this.addVertex(
					point,
					isTop ? top : -WallDepth,
					normal,
					distance * 16,
					((isTop ? top : -WallDepth) + WallDepth) * 64,
					inset,
					FirstGreenhouseTextureId + this.cover + 4
				);
			};

			add(1, false);
			add(0, false);
			add(0, true);
			add(1, false);
			add(0, true);
			add(1, true);

			if (Math.abs(step) <= 0.001) {
				break; // a wall along the tunnels lies in one piece
			}
		}
	}
}
