import TileSystem from "./TileSystem";
import Vec2 from "~/lib/math/Vec2";
import {DroneMode} from "~/app/drone/Drone";
import System from "../System";
import PickingSystem from "./PickingSystem";
import GBufferPass from "../render/passes/GBufferPass";
import WebGL2Renderer from "~/lib/renderer/webgl2-renderer/WebGL2Renderer";
import AbstractRenderer from "~/lib/renderer/abstract-renderer/AbstractRenderer";
import * as RG from "~/lib/render-graph";
import RenderGraphResourceFactory from "../render/render-graph/RenderGraphResourceFactory";
import PassManager from '../render/PassManager';
import SceneSystem from './SceneSystem';
import TAAPass from '../render/passes/TAAPass';
import ShadowMappingPass from "../render/passes/ShadowMappingPass";
import ShadingPass from "../render/passes/ShadingPass";
import ScreenPass from "../render/passes/ScreenPass";
import SSAOPass from "../render/passes/SSAOPass";
import SelectionPass from "../render/passes/SelectionPass";
import LabelPass from "../render/passes/LabelPass";
import AtmosphereLUTPass from "../render/passes/AtmosphereLUTPass";
import SSRPass from "../render/passes/SSRPass";
import DoFPass from "../render/passes/DoFPass";
import TerrainTexturesPass from "../render/passes/TerrainTexturesPass";
import BloomPass from "../render/passes/BloomPass";
import FullScreenTriangle from "../objects/FullScreenTriangle";
import Node from "../../lib/render-graph/Node";
import SettingsSystem from "~/app/systems/SettingsSystem";
import SlippyMapPass from "~/app/render/passes/SlippyMapPass";
import AbstractTexture2D from "~/lib/renderer/abstract-renderer/AbstractTexture2D";
import ResourceLoader from "~/app/world/ResourceLoader";
import {RendererTypes} from "~/lib/renderer/RendererTypes";
import ControlsSystem from "~/app/systems/ControlsSystem";
import CursorStyleSystem from "~/app/systems/CursorStyleSystem";
import {DroneState} from "~/app/drone/Drone";

const SlowTime = 4; // seconds
const SlowLimit = 27; // frames per second

export default class RenderSystem extends System {
	private renderer: AbstractRenderer;
	private frameCount: number = 0;
	private darkChecks: number = 0;

	private renderGraph: RG.RenderGraph;
	private renderGraphResourceFactory: RenderGraphResourceFactory;
	private passManager: PassManager;
	public fullScreenTriangle: FullScreenTriangle;

	public postInit(): void {
		const canvas = <HTMLCanvasElement>document.getElementById('canvas');

		const context = canvas.getContext('webgl2', {
			// The second try (demo/src/world.js) asks for less
			powerPreference: new URLSearchParams(location.search).has('again') ? "default" : "high-performance",
			antialias: !DroneMode, // the canvas only gets a finished picture
			depth: !DroneMode,
			alpha: !DroneMode
		});

		// The browser may refuse, or give a context that is already dead. Both look like strange errors later on
		if (!context || context.isContextLost()) {
			throw new Error(context ? `WebGL is lost at the start, error ${context.getError()}` : 'WebGL is refused');
		}

		this.renderer = new WebGL2Renderer(context);
		this.renderer.setSize(this.resolutionUI.x, this.resolutionUI.y);

		console.log(`Vendor: ${this.renderer.rendererInfo[0]} \nRenderer: ${this.renderer.rendererInfo[1]}`);

		window.addEventListener('resize', () => this.resize());
		canvas.addEventListener('webglcontextlost', () => {
			DroneState.problem = 'lost';
		});

		this.initScene();
	}

	private initScene(): void {
		this.fullScreenTriangle = new FullScreenTriangle(this.renderer);

		this.renderGraph = new RG.RenderGraph();
		this.renderGraphResourceFactory = new RenderGraphResourceFactory(this.renderer);
		this.passManager = new PassManager(
			this.systemManager,
			this.renderer,
			this.renderGraphResourceFactory,
			this.renderGraph,
			this.systemManager.getSystem(SettingsSystem).settings
		);

		this.passManager.addPasses(
			new GBufferPass(this.passManager),
			new TAAPass(this.passManager),
			new ShadowMappingPass(this.passManager),
			new ShadingPass(this.passManager),
			new ScreenPass(this.passManager),
			new SSAOPass(this.passManager),
			new SelectionPass(this.passManager),
			new LabelPass(this.passManager),
			new AtmosphereLUTPass(this.passManager),
			new SSRPass(this.passManager),
			new DoFPass(this.passManager),
			new BloomPass(this.passManager),
			new TerrainTexturesPass(this.passManager),
			new SlippyMapPass(this.passManager)
		);

		this.passManager.listenToSettings();
	}

	private slowTime = 0;
	private slowFrames = 0;

	// Once in a few seconds looks at five pixels of the finished picture. Sensor noise makes a real picture never fully black
	private checkPicture(): void {
		if (!DroneMode || this.frameCount < 100 || this.frameCount % 200 !== 0) {
			return;
		}

		const {gl} = this.renderer as WebGL2Renderer;
		const pixel = new Uint8Array(4);
		let light = 0;

		gl.bindFramebuffer(gl.FRAMEBUFFER, null);

		for (const [x, y] of [[0.5, 0.5], [0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]]) {
			gl.readPixels(Math.floor(x * gl.drawingBufferWidth), Math.floor(y * gl.drawingBufferHeight), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
			light += pixel[0] + pixel[1] + pixel[2];
		}

		this.darkChecks = light === 0 ? this.darkChecks + 1 : 0;

		if (this.darkChecks === 3) {
			DroneState.problem = 'blank';
		}
	}

	// A computer that stays slow after everything has loaded gets a picture with fewer pixels, instead of a jumpy one.
	// Only down, and kept until the browser tab is closed, so that the picture does not keep changing
	private slowPeriods: number = 0;

	private adaptToComputer(deltaTime: number): void {
		const {tiles} = this.systemManager.getSystem(TileSystem);
		// Loading is slow on any computer. But whoever keeps moving keeps loading, so after a while it counts too
		const isLoading = this.frameCount < 60 ||
			(performance.now() < 30000 && [...tiles.values()].some(tile => !tile.isSettled));

		if (!DroneMode || isLoading || deltaTime > 1.5 || document.hidden) {
			this.slowTime = this.slowFrames = 0;
			return;
		}

		this.slowTime += deltaTime;

		if (++this.slowFrames < 5 || this.slowTime < SlowTime) {
			return;
		}

		const framesPerSecond = this.slowFrames / this.slowTime;
		this.slowTime = this.slowFrames = 0;

		this.slowPeriods = framesPerSecond < SlowLimit ? this.slowPeriods + 1 : 0;

		if (this.slowPeriods >= 2 && DroneState.pixelScale > 0.5) {
			this.slowPeriods = 0;
			DroneState.pixelScale = DroneState.pixelScale > 0.8 && framesPerSecond > SlowLimit / 2 ? 0.75 : 0.5;
			sessionStorage.setItem('world-pixel-scale', String(DroneState.pixelScale));
			this.resize();
		}
	}

	// For trouble reports
	public getDevice(): string {
		return `${this.renderer.rendererInfo[1]}, shader errors ${DroneState.shaderErrors}, scale ${DroneState.pixelScale}`;
	}

	private resize(): void {
		const {x: widthUI, y: heightUI} = this.resolutionUI;
		const {x: widthScene, y: heightScene} = this.resolutionUI;

		this.renderer.setSize(widthUI, heightUI);
		this.passManager.resize();

		for (const pass of this.passManager.passes) {
			pass.setSize(widthScene, heightScene);
		}
	}

	public update(deltaTime: number): void {
		const controlsSystem = this.systemManager.getSystem(ControlsSystem);
		const sceneSystem = this.systemManager.getSystem(SceneSystem);
		const settings = this.systemManager.getSystem(SettingsSystem).settings;
		const tiles = sceneSystem.objects.tiles;

		this.passManager.updateRenderGraph(
			controlsSystem.isSlippyMapVisible,
			controlsSystem.isTilesVisible
		);

		if (settings.get('labels').statusValue === 'on') {
			sceneSystem.objects.labels.updateFromTiles(tiles, sceneSystem.objects.camera, this.resolutionScene);
		}

		for (const object of sceneSystem.getObjectsToUpdateMesh()) {
			object.updateMesh(this.renderer);
		}

		const jitterFactor = settings.get('taa').statusValue === 'on' ? 1 : 0;

		sceneSystem.objects.camera.updateJitteredProjectionMatrix(
			this.frameCount,
			this.resolutionScene.x,
			this.resolutionScene.y,
			jitterFactor
		);

		this.renderGraph.render();
		this.checkPicture();
		this.adaptToComputer(deltaTime);

		if (!DroneMode) {
			this.pickObjectId();
		}

		++this.frameCount;
	}

	public getLastRenderGraph(): Set<RG.Node> {
		return this.renderGraph.lastGraph;
	}

	public getLastRenderGraphPassList(): RG.Pass<any>[] {
		return this.renderGraph.lastSortedPassList;
	}

	public getRenderGraphNodeConnectionSets(): {
		indegree: Map<Node, Set<Node>>;
		outdegree: Map<Node, Set<Node>>;
	} {
		return {
			indegree: this.renderGraph.indegreeSets,
			outdegree: this.renderGraph.outdegreeSets
		};
	}

	public createTileTexture(image: HTMLImageElement): AbstractTexture2D {
		return this.renderer.createTexture2D({
			width: image.width,
			height: image.height,
			data: image,
			minFilter: RendererTypes.MinFilter.Linear,
			magFilter: RendererTypes.MagFilter.Linear,
			wrap: RendererTypes.TextureWrap.ClampToEdge,
			format: RendererTypes.TextureFormat.RGBA8Unorm,
			mipmaps: false,
			flipY: false
		});
	}

	private pickObjectId(): void {
		const pickingSystem = this.systemManager.getSystem(PickingSystem);
		const controlsSystem = this.systemManager.getSystem(ControlsSystem);
		const pass = <GBufferPass>this.passManager.getPass('GBufferPass');

		if (!pass || !controlsSystem.isTilesVisible) {
			pickingSystem.clearHoveredObjectId();
			return;
		}

		pass.objectIdX = pickingSystem.pointerPosition.x;
		pass.objectIdY = pickingSystem.pointerPosition.y;

		pickingSystem.readObjectId(pass.objectIdBuffer);
	}

	public get resolutionUI(): Vec2 {
		const pixelRatio = DroneMode ? DroneState.pixelScale : window.devicePixelRatio; // the sensor has far fewer pixels than the screen
		return new Vec2(Math.round(window.innerWidth * pixelRatio), Math.round(window.innerHeight * pixelRatio));
	}

	public get resolutionScene(): Vec2 {
		const pixelRatio = DroneMode ? DroneState.pixelScale : 1;
		return new Vec2(Math.round(window.innerWidth * pixelRatio), Math.round(window.innerHeight * pixelRatio));
	}
}
