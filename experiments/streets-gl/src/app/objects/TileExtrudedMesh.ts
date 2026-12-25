import RenderableObject3D from "./RenderableObject3D";
import AbstractMesh from "~/lib/renderer/abstract-renderer/AbstractMesh";
import AbstractRenderer from "~/lib/renderer/abstract-renderer/AbstractRenderer";
import {RendererTypes} from "~/lib/renderer/RendererTypes";
import Vec3 from "~/lib/math/Vec3";
import {Tile3DBuffersExtruded} from "~/lib/tile-processing/tile3d/buffers/Tile3DBuffers";
import {FirstCityTextureId} from "~/lib/tile-processing/tile3d/builders/WallsBuilder";
import {FirstGreenhouseTextureId} from "~/lib/tile-processing/tile3d/builders/GreenhouseBuilder";

const FirstWallTextureId = 12; // before it are the roofs

// What the shader of the buildings needs for a tile (HAS_... in extruded.frag)
export enum TileContents {
	TelAviv = 1,
	OtherWindows = 2,
	Greenhouses = 4
}

function getContents(textureIds: Uint8Array): TileContents {
	const has = new Uint8Array(256);
	let contents = 0;

	for (let i = 0; i < textureIds.length; i++) {
		has[textureIds[i]] = 1;
	}

	for (let id = FirstWallTextureId; id < has.length; id++) {
		if (!has[id]) {
			continue;
		}

		// As extruded.vert reads it: 8 x (the city, or 10 + part of Tel Aviv) + the number of the wall
		const city = (id - FirstCityTextureId) >> 3;

		if (id >= FirstGreenhouseTextureId) {
			contents |= TileContents.Greenhouses;
		} else if (city === 4 || city > 9) {
			contents |= TileContents.TelAviv;
		} else if (city >= 0 || id % 2 === 0) { // of the walls before the cities the odd ones have no windows
			contents |= TileContents.OtherWindows;
		}
	}

	// Two usual programs and a few rare ones, not one for every combination
	return contents === 0 || contents === TileContents.Greenhouses ? contents | TileContents.OtherWindows : contents;
}

interface MeshDisplayBufferPatch {
	start: number;
	size: number;
	value: number;
}

export default class TileExtrudedMesh extends RenderableObject3D {
	public mesh: AbstractMesh = null;
	public readonly contents: TileContents;
	private meshDisplayBufferPatches: MeshDisplayBufferPatch[] = [];

	public constructor(private buffers: Tile3DBuffersExtruded) {
		super();

		this.contents = getContents(buffers.textureIdBuffer);

		const box = buffers.boundingBox;

		this.setBoundingBox(
			new Vec3(box.minX, box.minY, box.minZ),
			new Vec3(box.maxX, box.maxY, box.maxZ)
		);
	}

	// Three numbers for every corner
	public get positions(): Float32Array {
		return this.buffers.positionBuffer;
	}

	// Three corners for every triangle
	public get indices(): Uint32Array {
		return this.buffers.indexBuffer;
	}

	public addDisplayBufferPatch(patch: MeshDisplayBufferPatch): void {
		this.meshDisplayBufferPatches.push(patch);
	}

	public isMeshReady(): boolean {
		return this.mesh !== null && this.meshDisplayBufferPatches.length === 0;
	}

	public updateMesh(renderer: AbstractRenderer): void {
		if (!this.mesh) {
			this.mesh = renderer.createMesh({
				indexed: true,
				indices: this.buffers.indexBuffer,
				attributes: [
					renderer.createAttribute({
						name: 'position',
						size: 3,
						type: RendererTypes.AttributeType.Float32,
						format: RendererTypes.AttributeFormat.Float,
						normalized: false,
						buffer: renderer.createAttributeBuffer({
							data: this.buffers.positionBuffer
						})
					}),
					renderer.createAttribute({
						name: 'normal',
						size: 3,
						type: RendererTypes.AttributeType.Byte,
						format: RendererTypes.AttributeFormat.Float,
						normalized: true,
						buffer: renderer.createAttributeBuffer({
							data: this.buffers.normalBuffer
						})
					}),
					renderer.createAttribute({
						name: 'color',
						size: 3,
						type: RendererTypes.AttributeType.UnsignedByte,
						format: RendererTypes.AttributeFormat.Float,
						normalized: true,
						buffer: renderer.createAttributeBuffer({
							data: this.buffers.colorBuffer
						})
					}),
					renderer.createAttribute({
						name: 'uv',
						size: 2,
						type: RendererTypes.AttributeType.Float32,
						format: RendererTypes.AttributeFormat.Float,
						normalized: false,
						buffer: renderer.createAttributeBuffer({
							data: this.buffers.uvBuffer
						})
					}),
					renderer.createAttribute({
						name: 'textureId',
						size: 1,
						type: RendererTypes.AttributeType.UnsignedByte,
						format: RendererTypes.AttributeFormat.Integer,
						normalized: false,
						buffer: renderer.createAttributeBuffer({
							data: this.buffers.textureIdBuffer
						})
					}),
					renderer.createAttribute({
						name: 'localId',
						size: 1,
						type: RendererTypes.AttributeType.UnsignedInt,
						format: RendererTypes.AttributeFormat.Integer,
						normalized: false,
						buffer: renderer.createAttributeBuffer({
							data: this.buffers.localIdBuffer
						})
					}),
					renderer.createAttribute({
						name: 'display',
						size: 1,
						type: RendererTypes.AttributeType.UnsignedByte,
						format: RendererTypes.AttributeFormat.Integer,
						normalized: false,
						buffer: renderer.createAttributeBuffer({
							data: new Uint8Array(this.buffers.localIdBuffer.length)
						})
					})
				]
			});
		}

		if (this.buffers.normalBuffer) {
			for (const name of ['normal', 'color', 'uv', 'textureId', 'localId']) {
				this.mesh.getAttribute(name).buffer.forget();
			}

			this.buffers = {positionBuffer: this.buffers.positionBuffer, indexBuffer: this.buffers.indexBuffer} as Tile3DBuffersExtruded;
		}

		for (const {start, size, value} of this.meshDisplayBufferPatches) {
			const buffer = this.mesh.getAttribute('display').buffer;
			const data = buffer.data;

			for (let i = start; i < start + size; i++) {
				data[i] = value;
			}

			buffer.setData(data);
		}

		this.meshDisplayBufferPatches.length = 0;
	}

	public dispose(): void {
		if (this.mesh) {
			this.mesh.getAttribute('position').buffer.delete();
			this.mesh.getAttribute('normal').buffer.delete();
			this.mesh.getAttribute('color').buffer.delete();
			this.mesh.getAttribute('uv').buffer.delete();
			this.mesh.getAttribute('textureId').buffer.delete();
			this.mesh.getAttribute('localId').buffer.delete();
			this.mesh.getAttribute('display').buffer.delete();

			this.mesh.delete();
		}
	}
}