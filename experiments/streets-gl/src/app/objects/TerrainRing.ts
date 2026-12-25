import isLight from "~/app/Light";
import RenderableObject3D from "./RenderableObject3D";
import AbstractMesh from "~/lib/renderer/abstract-renderer/AbstractMesh";
import AbstractRenderer from "~/lib/renderer/abstract-renderer/AbstractRenderer";
import {RendererTypes} from "~/lib/renderer/RendererTypes";

export default class TerrainRing extends RenderableObject3D {
	public mesh: AbstractMesh = null;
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
		if (!this.mesh) {
			const buffers = this.getBuffers();

			this.mesh = renderer.createMesh({
				indexed: true,
				indices: buffers.index,
				attributes: [
					renderer.createAttribute({
						name: 'position',
						size: 3,
						type: RendererTypes.AttributeType.Float32,
						format: RendererTypes.AttributeFormat.Float,
						normalized: false,
						buffer: renderer.createAttributeBuffer({
							data: buffers.position
						})
					}),
					renderer.createAttribute({
						name: 'uv',
						size: 2,
						type: RendererTypes.AttributeType.Float32,
						format: RendererTypes.AttributeFormat.Float,
						normalized: false,
						buffer: renderer.createAttributeBuffer({
							data: buffers.uv
						})
					})
				]
			});
		}
	}

	private getBuffers(): {position: Float32Array; uv: Float32Array; index: Uint32Array} {
		const start = Math.floor((this.segmentCount - this.holeSegmentCount) / 2);
		const end = this.segmentCount - start;

		const buffers = TerrainRing.createSquareGridGeometryWithHole(
			this.size,
			this.segmentCount,
			this.holeSegmentCount > 0,
			start + 0.5,
			end - 0.5
		);

		return {
			position: buffers.positions,
			uv: buffers.uvs,
			index: buffers.index
		};
	}

	// Every corner of the grid once, and three of them for every triangle. The diagonals change sides like on a chessboard
	private static createSquareGridGeometryWithHole(
		gridSize: number,
		segmentCount: number,
		hole: boolean,
		holeFromSegment: number = 0,
		holeToSegment: number = 0
	): {positions: Float32Array; uvs: Float32Array; index: Uint32Array} {
		const cells = segmentCount * 2;
		const places: Map<number, number> = new Map();
		const positions: number[] = [];
		const uvs: number[] = [];
		const index: number[] = [];

		const getCorner = (x: number, y: number): number => {
			const key = y * (cells + 1) + x;

			if (!places.has(key) || !isLight('corners')) {
				places.set(key, positions.length / 3);
				positions.push(
					x * (gridSize / segmentCount * 0.5) - gridSize / 2,
					0,
					gridSize - y * (gridSize / segmentCount * 0.5) - gridSize / 2
				);
				uvs.push(x * (0.5 / segmentCount), y * (0.5 / segmentCount));
			}

			return places.get(key);
		};

		for (let y = 0; y < cells; y++) {
			for (let x = 0; x < cells; x++) {
				const sx = x / 2;
				const sy = y / 2;

				if (hole && sx >= holeFromSegment && sx <= holeToSegment && sy >= holeFromSegment && sy <= holeToSegment) {
					continue;
				}

				const [a, b, c, d] = [getCorner(x, y), getCorner(x + 1, y), getCorner(x, y + 1), getCorner(x + 1, y + 1)];

				if ((x + y) % 2 === 0) {
					index.push(a, b, d, a, d, c);
				} else {
					index.push(a, b, c, b, d, c);
				}
			}
		}

		return {
			positions: new Float32Array(positions),
			uvs: new Float32Array(uvs),
			index: new Uint32Array(index)
		};
	}
}
