import {DroneMode} from "~/app/drone/Drone";
import Shaders from "../shaders/Shaders";
import MaterialContainer from "./MaterialContainer";
import {RendererTypes} from "~/lib/renderer/RendererTypes";
import AbstractRenderer from "~/lib/renderer/abstract-renderer/AbstractRenderer";
import {AerialRoofsEnabled} from "~/app/terrain/AerialPhoto";
import ResourceLoader from "~/app/world/ResourceLoader";
import {TileContents} from "~/app/objects/TileExtrudedMesh";
import isLight from "~/app/Light";
import tablesToTexture, {createTablesTexture} from "~/app/render/shaders/tablesToTexture";
import {Uniform} from "~/lib/renderer/abstract-renderer/Uniform";
import AbstractTexture2D from "~/lib/renderer/abstract-renderer/AbstractTexture2D";

const Vertex = isLight('tables') ? tablesToTexture(Shaders.extruded.vertex, 'tTables') : {source: Shaders.extruded.vertex, data: null};

export default class ExtrudedMeshMaterialContainer extends MaterialContainer {
	private static tables: AbstractTexture2D;

	public constructor(renderer: AbstractRenderer, contents: TileContents) {
		super(renderer);

		if (Vertex.data) {
			ExtrudedMeshMaterialContainer.tables ??= createTablesTexture(renderer, Vertex.data);
		}

		this.material = this.renderer.createMaterial({
			name: `Extruded mesh material ${contents}`, // every program has its own name: a mesh keeps the places of its attributes by it
			uniforms: [
				...(Vertex.data ? [<Uniform>{
					name: 'tTables',
					block: null,
					type: RendererTypes.UniformType.Texture2D,
					value: ExtrudedMeshMaterialContainer.tables
				}] : []),
				{
					name: 'photoTransform0',
					block: 'PerMesh',
					type: RendererTypes.UniformType.Float4,
					value: new Float32Array(4)
				}, {
					name: 'tPhoto0',
					block: null,
					type: RendererTypes.UniformType.Texture2D,
					value: null
				}, {
					name: 'photoTransform1',
					block: 'PerMesh',
					type: RendererTypes.UniformType.Float4,
					value: new Float32Array(4)
				}, {
					name: 'tPhoto1',
					block: null,
					type: RendererTypes.UniformType.Texture2D,
					value: null
				}, {
					name: 'photoTransform2',
					block: 'PerMesh',
					type: RendererTypes.UniformType.Float4,
					value: new Float32Array(4)
				}, {
					name: 'tPhoto2',
					block: null,
					type: RendererTypes.UniformType.Texture2D,
					value: null
				}, {
					name: 'modelViewMatrix',
					block: 'PerMesh',
					type: RendererTypes.UniformType.Matrix4,
					value: new Float32Array(16)
				}, {
					name: 'modelViewMatrixPrev',
					block: 'PerMesh',
					type: RendererTypes.UniformType.Matrix4,
					value: new Float32Array(16)
				}, {
					name: 'tileId',
					block: 'PerMesh',
					type: RendererTypes.UniformType.Uint1,
					value: new Uint32Array(1)
				}, {
					name: 'projectionMatrix',
					block: 'PerMaterial',
					type: RendererTypes.UniformType.Matrix4,
					value: new Float32Array(16)
				}, {
					name: 'windowLightThreshold',
					block: 'PerMaterial',
					type: RendererTypes.UniformType.Float1,
					value: new Float32Array(1)
				}, {
					name: 'isThermalPicture',
					block: 'PerMaterial',
					type: RendererTypes.UniformType.Float1,
					value: new Float32Array(1)
				}, {
					name: 'tMap',
					block: null,
					type: RendererTypes.UniformType.Texture2DArray,
					value: null
				}, {
					name: 'tNoise',
					block: null,
					type: RendererTypes.UniformType.Texture2D,
					value: this.renderer.createTexture2D({
						data: ResourceLoader.get('noise'),
						minFilter: RendererTypes.MinFilter.Nearest,
						magFilter: RendererTypes.MagFilter.Nearest,
						wrap: RendererTypes.TextureWrap.Repeat,
						format: RendererTypes.TextureFormat.RGBA8Unorm,
						mipmaps: false
					})
				}
			],
			defines: {
				HAS_TEL_AVIV: contents & TileContents.TelAviv ? '1' : '0',
				HAS_OTHER_WINDOWS: contents & TileContents.OtherWindows ? '1' : '0',
				HAS_GREENHOUSES: contents & TileContents.Greenhouses ? '1' : '0',
				DRONE_MODE: DroneMode ? '1' : '0',
				USE_PHOTO_ROOFS: AerialRoofsEnabled ? '1' : '0'
			},
			primitive: {
				frontFace: RendererTypes.FrontFace.CCW,
				cullMode: RendererTypes.CullMode.Back
			},
			depth: {
				depthWrite: true,
				depthCompare: RendererTypes.DepthCompare.LessEqual
			},
			blend: {
				color: {
					operation: RendererTypes.BlendOperation.Add,
					srcFactor: RendererTypes.BlendFactor.One,
					dstFactor: RendererTypes.BlendFactor.Zero
				},
				alpha: {
					operation: RendererTypes.BlendOperation.Add,
					srcFactor: RendererTypes.BlendFactor.One,
					dstFactor: RendererTypes.BlendFactor.Zero
				}
			},
			vertexShaderSource: Vertex.source,
			fragmentShaderSource: Shaders.extruded.fragment
		});
	}
}
