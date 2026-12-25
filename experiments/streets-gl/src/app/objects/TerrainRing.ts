import RenderableObject3D from "./RenderableObject3D";
import Camera from "~/lib/core/Camera";
import AbstractMesh from "~/lib/renderer/abstract-renderer/AbstractMesh";
import AbstractRenderer from "~/lib/renderer/abstract-renderer/AbstractRenderer";
import {RendererTypes} from "~/lib/renderer/RendererTypes";

const BlockCells = 16; // the ground is drawn in blocks of so many cells, only those that the camera sees
const LowestGround = -600; // in units of the map, with some to spare. The Dead Sea
const HighestGround = 4000; // Mount Lebanon

interface GroundBlock {
	fromX: number; // in cells
	fromY: number;
	start: number; // in vertices
	count: number;
}

interface GroundGrid {
	mesh: AbstractMesh;
	blocks: GroundBlock[];
}

export default class TerrainRing extends RenderableObject3D {
	private static readonly grids: Map<string, GroundGrid> = new Map();
	public mesh: AbstractMesh = null;
	private blocks: GroundBlock[] = [];
	public segmentCount: number;
	public holeSegmentCount: number;
	public size: number;
	public maskTextureTransform: Float32Array = new Float32Array(3);
	public waterTextureTransform0: Float32Array = new Float32Array(4);
	public waterTextureTransform1: Float32Array = new Float32Array(4);
	public heightTextureTransform0: Float32Array = new Float32Array(4);
	public heightTextureTransform1: Float32Array = new Float32Array(4);
	public morphOffset: Float32Array = new Float32Array(2);
	public isLastRing: boolean = false;

	public constructor(segmentCount: number, holeSegmentCount: number, size: number) {
		super();

		this.segmentCount = segmentCount;
		this.holeSegmentCount = holeSegmentCount;
		this.size = size;
	}

	public isMeshReady(): boolean {
		return this.mesh !== null;
	}

	public updateMesh(renderer: AbstractRenderer): void {
		if (this.mesh) {
			return;
		}

		// All rings but the first have the same grid, only its size differs. The shader sets the size
		const key = `${this.segmentCount} ${this.holeSegmentCount}`;
		let grid = TerrainRing.grids.get(key);

		if (!grid) {
			const {vertices, blocks} = this.getGrid();

			grid = {
				blocks,
				mesh: renderer.createMesh({
					attributes: [
						renderer.createAttribute({
							name: 'position',
							size: 2,
							type: RendererTypes.AttributeType.UnsignedShort,
							format: RendererTypes.AttributeFormat.Float,
							normalized: false,
							buffer: renderer.createAttributeBuffer({
								data: vertices
							})
						})
					]
				})
			};
			TerrainRing.grids.set(key, grid);
		}

		this.mesh = grid.mesh;
		this.blocks = grid.blocks;
	}

	public drawVisible(camera: Camera): void {
		const cellSize = this.size / this.segmentCount / 2;
		const blockSize = (BlockCells + 2) * cellSize; // a cell to spare on each side
		const matrix = this.matrixWorld.values;
		let start = 0;
		let count = 0;

		for (const block of this.blocks) {
			const minX = matrix[12] - this.size / 2 + (block.fromX - 1) * cellSize;
			const maxZ = matrix[14] + this.size / 2 - (block.fromY - 1) * cellSize;

			if (!TerrainRing.isBoxVisible(
				camera, minX, matrix[13] + LowestGround, maxZ - blockSize, minX + blockSize, matrix[13] + HighestGround, maxZ
			)) {
				continue;
			}

			if (start + count !== block.start) {
				if (count > 0) {
					this.mesh.drawRange(start, count);
				}

				start = block.start;
				count = 0;
			}

			count += block.count;
		}

		if (count > 0) {
			this.mesh.drawRange(start, count);
		}
	}

	private static isBoxVisible(
		camera: Camera, minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number
	): boolean {
		for (const {x, y, z, w} of camera.frustumPlanes) {
			if (x * (x > 0 ? maxX : minX) + y * (y > 0 ? maxY : minY) + z * (z > 0 ? maxZ : minZ) + w < 0) {
				return false;
			}
		}

		return true;
	}

	// Vertices are the numbers of the column and the row in the grid
	private getGrid(): {vertices: Uint16Array; blocks: GroundBlock[]} {
		const cells = this.segmentCount * 2;
		const hole = this.holeSegmentCount > 0;
		const holeFrom = (this.segmentCount - this.holeSegmentCount) + 1;
		const holeTo = cells - holeFrom;
		const vertices: number[] = [];
		const blocks: GroundBlock[] = [];

		for (let fromY = 0; fromY < cells; fromY += BlockCells) {
			for (let fromX = 0; fromX < cells; fromX += BlockCells) {
				const start = vertices.length / 2;

				for (let y = fromY; y < fromY + BlockCells; y++) {
					for (let x = fromX; x < fromX + BlockCells; x++) {
						if (hole && x >= holeFrom && x <= holeTo && y >= holeFrom && y <= holeTo) {
							continue;
						}

						if ((x + y) % 2 === 0) {
							vertices.push(x, y, x + 1, y, x + 1, y + 1, x, y, x + 1, y + 1, x, y + 1);
						} else {
							vertices.push(x, y, x + 1, y, x, y + 1, x + 1, y, x + 1, y + 1, x, y + 1);
						}
					}
				}

				const count = vertices.length / 2 - start;

				if (count > 0) {
					blocks.push({fromX, fromY, start, count});
				}
			}
		}

		return {vertices: new Uint16Array(vertices), blocks};
	}
}
