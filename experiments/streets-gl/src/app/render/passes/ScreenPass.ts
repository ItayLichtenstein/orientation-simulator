import Pass from "./Pass";
import * as RG from "~/lib/render-graph";
import RenderPassResource from "../render-graph/resources/RenderPassResource";
import {InternalResourceType} from "~/lib/render-graph";
import PassManager from "../PassManager";
import AbstractMaterial from "~/lib/renderer/abstract-renderer/AbstractMaterial";
import FullScreenTriangle from "../../objects/FullScreenTriangle";
import AbstractTexture2D from "~/lib/renderer/abstract-renderer/AbstractTexture2D";
import ScreenMaterialContainer from "../materials/ScreenMaterialContainer";
import {UniformFloat1, UniformFloat2} from "~/lib/renderer/abstract-renderer/Uniform";
import AbstractTexture2DArray from "~/lib/renderer/abstract-renderer/AbstractTexture2DArray";
import {DroneMode, DroneState} from "~/app/drone/Drone";
import ControlsSystem from "~/app/systems/ControlsSystem";

export default class ScreenPass extends Pass<{
	GBuffer: {
		type: InternalResourceType.Input;
		resource: RenderPassResource;
	};
	HDR: {
		type: InternalResourceType.Input;
		resource: RenderPassResource;
	};
	Labels: {
		type: InternalResourceType.Input;
		resource: RenderPassResource;
	};
	SlippyMap: {
		type: RG.InternalResourceType.Input;
		resource: RenderPassResource;
	};
	Output: {
		type: RG.InternalResourceType.Output;
		resource: RenderPassResource;
	};
}> {
	private readonly material: AbstractMaterial;
	private readonly fullScreenTriangle: FullScreenTriangle;

	public constructor(manager: PassManager) {
		super('ScreenPass', manager, {
			GBuffer: {type: InternalResourceType.Input, resource: manager.getSharedResource('GBufferRenderPass')},
			HDR: {type: InternalResourceType.Input, resource: manager.getSharedResource('Bloom')},
			Labels: {type: InternalResourceType.Input, resource: manager.getSharedResource('Labels')},
			SlippyMap: {type: InternalResourceType.Input, resource: manager.getSharedResource('SlippyMap')},
			Output: {type: InternalResourceType.Output, resource: manager.getSharedResource('BackbufferRenderPass')}
		});

		this.fullScreenTriangle = new FullScreenTriangle(this.renderer);
		this.material = new ScreenMaterialContainer(this.renderer).material;
	}

	private getLabelsTexture(): AbstractTexture2D | null {
		let texture = null;

		if (this.getResource('Labels')) {
			texture = <AbstractTexture2D>this.getPhysicalResource('Labels').colorAttachments[0].texture;
		}

		return texture;
	}

	private getHDRTexture(): AbstractTexture2D | null {
		let texture = null;

		if (this.getResource('HDR')) {
			texture = <AbstractTexture2D>this.getPhysicalResource('HDR').colorAttachments[0].texture;
		}

		return texture;
	}

	private getSlippyMapTexture(): AbstractTexture2D | null {
		let texture = null;

		if (this.getResource('SlippyMap')) {
			texture = <AbstractTexture2D>this.getPhysicalResource('SlippyMap').colorAttachments[0].texture;
		}

		return texture;
	}

	private updateMaterialDefines(): void {
		let needsRecompilation = false;

		const newValues = {
			LABELS_ENABLED: this.getResource('Labels') ? '1' : '0'
		};

		for (const [k, v] of Object.entries(newValues)) {
			if (this.material.defines[k] !== v) {
				this.material.defines[k] = v;
				needsRecompilation = true;
			}
		}

		if (needsRecompilation) {
			this.material.recompile();
		}
	}

	public render(): void {
		this.updateMaterialDefines();

		const slippyMapFactor = this.manager.systemManager.getSystem(ControlsSystem).slippyMapAndTilesFactor;
		const uiResolution = this.manager.renderSystem.resolutionUI;

		this.renderer.beginRenderPass(this.getPhysicalResource('Output'));

		this.material.getUniform('tHDR').value = this.getHDRTexture();
		this.material.getUniform('tLabels').value = this.getLabelsTexture();
		this.material.getUniform('tSlippyMap').value = this.getSlippyMapTexture();
		this.material.getUniform<UniformFloat2>('resolution', 'Uniforms').value[0] = uiResolution.x;
		this.material.getUniform<UniformFloat2>('resolution', 'Uniforms').value[1] = uiResolution.y;
		this.material.getUniform<UniformFloat1>('slippyMapFactor', 'Uniforms').value[0] = slippyMapFactor;
		const {look} = DroneState;
		this.material.getUniform('sensor', 'Uniforms').value = new Float32Array([DroneState.thermal, look.contrast, look.noise, look.resolution]);
		this.material.getUniform('sensorLook', 'Uniforms').value = new Float32Array([look.brightness, look.sharpen, look.blur, look.vignette]);
		this.material.getUniform('sensorColor', 'Uniforms').value = new Float32Array([look.saturation, look.haze, DroneMode ? 1 : 0, 0]);
		this.material.getUniform('tDepth').value = <AbstractTexture2D>this.getPhysicalResource('GBuffer').depthAttachment.texture;
		this.material.getUniform('sensorEdges', 'Uniforms').value = new Float32Array([look.soften, DroneState.pictureWidth, 0, 0]);
		this.material.getUniform('projectionMatrixInverse', 'Uniforms').value =
			new Float32Array(this.manager.sceneSystem.objects.camera.jitteredProjectionMatrixInverse.values);
		this.material.getUniform<UniformFloat1>('sensorTime', 'Uniforms').value[0] = performance.now() * 0.001 % 100;
		this.material.updateUniformBlock('Uniforms');

		this.renderer.useMaterial(this.material);
		this.fullScreenTriangle.mesh.draw();
	}

	public setSize(width: number, height: number): void {

	}
}