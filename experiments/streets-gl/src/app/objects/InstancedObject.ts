import RenderableObject3D from "~/app/objects/RenderableObject3D";
import AbstractMesh from "~/lib/renderer/abstract-renderer/AbstractMesh";
import AbstractRenderer from "~/lib/renderer/abstract-renderer/AbstractRenderer";
import {ModelSourceBuffers} from "~/app/objects/models/ModelManager";
import Vec2 from "~/lib/math/Vec2";
import AABB3D from "~/lib/math/AABB3D";
import {InstanceStructureSchema} from "~/lib/tile-processing/tile3d/features/Tile3DInstance";
import AbstractAttributeBuffer from "~/lib/renderer/abstract-renderer/AbstractAttributeBuffer";
import {RendererTypes} from "~/lib/renderer/RendererTypes";

export default abstract class InstancedObject extends RenderableObject3D {
	protected abstract schema: InstanceStructureSchema;
	public mesh: AbstractMesh = null;
	protected instanceBuffers: ModelSourceBuffers;
	private interleavedBuffer: Float32Array = new Float32Array(1);
	protected interleavedAttributeBuffer: AbstractAttributeBuffer = null;
	public instanceCount: number = 0;
	private shownBuffers: Float32Array[] = [];
	private shownOrigin: Vec2 = new Vec2(NaN, NaN);

	protected constructor(instanceBuffers: ModelSourceBuffers) {
		super();
		this.instanceBuffers = instanceBuffers;
	}

	// Whether the instances already come from these buffers, moved to this origin. Remembers them for the next time
	public isShowing(buffers: Float32Array[], origin: Vec2): boolean {
		const isSame = this.shownOrigin.equals(origin) &&
			this.shownBuffers.length === buffers.length &&
			this.shownBuffers.every((buffer, i) => buffer === buffers[i]);

		this.shownBuffers = buffers;
		this.shownOrigin = new Vec2(origin.x, origin.y);

		return isSame;
	}

	public setInstancesInterleavedBuffer(interleavedBuffer: Float32Array): void {
		this.interleavedBuffer = interleavedBuffer;
		this.instanceCount = interleavedBuffer.length / this.schema.componentsPerInstance;

		if (this.mesh && this.interleavedAttributeBuffer) {
			this.interleavedAttributeBuffer.setData(this.interleavedBuffer);
			this.mesh.instanceCount = this.instanceCount;
		}
	}

	public isMeshReady(): boolean {
		return this.mesh !== null;
	}

	public updateMesh(renderer: AbstractRenderer): void {
		if (!this.mesh) {
			this.interleavedAttributeBuffer = renderer.createAttributeBuffer({
				data: this.interleavedBuffer,
				usage: RendererTypes.BufferUsage.DynamicDraw
			});

			this.mesh = this.createMesh(renderer);
		}
	}

	protected abstract createMesh(renderer: AbstractRenderer): AbstractMesh;

	public getInstancesAABB(interleavedBuffer: Float32Array): AABB3D {
		const modelBoundingBox = this.instanceBuffers.boundingBox;
		const totalBoundingBox = new AABB3D();

		for (let i = 0; i < interleavedBuffer.length; i += this.schema.componentsPerInstance) {
			const components: number[] = Array.from(
				interleavedBuffer.slice(i, i + this.schema.componentsPerInstance)
			);

			const transformed = this.schema.transformBoundingBox(modelBoundingBox, components);
			totalBoundingBox.includeAABB(transformed);
		}

		return totalBoundingBox;
	}
}