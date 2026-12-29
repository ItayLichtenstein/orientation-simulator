import isLight from "~/app/Light";
import System from "~/app/System";
import SceneSystem from "~/app/systems/SceneSystem";
import TerrainSystem from "~/app/systems/TerrainSystem";
import TileSystem from "~/app/systems/TileSystem";
import RenderSystem from "~/app/systems/RenderSystem";
import MapWorkerSystem from "~/app/systems/MapWorkerSystem";
import MathUtils from "~/lib/math/MathUtils";
import Vec3 from "~/lib/math/Vec3";
import Config from "~/app/Config";
import AerialPhoto from "~/app/terrain/AerialPhoto";
import {BakeAreas, DroneMode, DroneState, Thermal} from "~/app/drone/Drone";

interface DroneView {
	lat: number;
	lon: number;
	height: number; // meters above the ground at the practice area
	heading: number; // radians, clockwise from north
	pitch: number; // radians, negative is down
	fov: number; // vertical, radians
}

export interface DroneHit {
	lat: number;
	lon: number;
	height: number; // meters above the ground
	onBuilding: boolean;
}

const HurryTime = 20000; // ms
const MaxPickDistance = 12000;

export default class DroneSystem extends System {
	private view: DroneView = null;
	private hurrySince: number = null;
	private anchorLat: number = 0;

	public postInit(): void {
		if (BakeAreas) {
			this.bake();
			return;
		}

		if (DroneMode) {
			(window as any).droneWorld = {
				setArea: (lat: number, lon: number): void => this.setArea(lat, lon),
				setView: (view: DroneView): void => {
					this.view = view;
				},
				setSensor: (thermal: Thermal, look: Record<string, number>): void => {
					DroneState.thermal = thermal;
					Object.assign(DroneState.look, look);
				},
				getProgress: (): number => this.getProgress(),
				setPaused: (paused: boolean): void => {
					DroneState.paused = paused;
				},
				getProblem: (): string => DroneState.problem,
				isPhotoDenied: (): boolean => DroneState.photoDenied,
				startPhoto: (): void => {
					DroneState.photoHeld = false;
				},
				isPhotoFailing: (): boolean => DroneState.photoFailing,
				getDevice: (): string => this.systemManager.getSystem(RenderSystem).getDevice(),
				findWrongPhotos: (): Promise<string[]> => AerialPhoto.findWrongTiles((this.systemManager.getSystem(RenderSystem) as any).renderer.gl),
				pick: (): DroneHit => this.pick(),
				project: (lat: number, lon: number, height: number): [number, number] => this.project(lat, lon, height)
			};
		}
	}

	private setArea(lat: number, lon: number): void {
		const {x, y} = MathUtils.degrees2meters(lat, lon);
		this.anchorLat = lat;
		DroneState.anchor = {x, z: y};
		AerialPhoto.prepare(x, y);
	}

	private getGround(x: number, z: number): number {
		return this.systemManager.getSystem(TerrainSystem).terrainHeightProvider.getHeightGlobalInterpolated(x, z, false) ?? 0;
	}

	private get scale(): number {
		return MathUtils.getMercatorScaleFactor(this.anchorLat);
	}

	public update(): void {
		if (!this.view || !DroneState.anchor) {
			return;
		}

		this.updateHurry();

		const {camera} = this.systemManager.getSystem(SceneSystem).objects;
		const {lat, lon, height, heading, pitch, fov} = this.view;
		const {x, y: z} = MathUtils.degrees2meters(lat, lon);
		const ground = this.getGround(DroneState.anchor.x, DroneState.anchor.z);
		const direction = MathUtils.polarToCartesian(heading, pitch);

		camera.position.set(x, (ground + height) * this.scale, z);
		camera.lookAt(new Vec3(x + direction.x, camera.position.y + direction.y, z + direction.z));
		camera.updateMatrixWorld();

		const fovDegrees = MathUtils.toDeg(fov);

		if (Math.abs(camera.fov - fovDegrees) > 1e-5) {
			camera.fov = fovDegrees;
			camera.updateProjectionMatrix();
		}

		// Near the horizon the picture has no useful center, so it stays limited to a few kilometers ahead
		const distance = Math.min(height * this.scale / Math.max(-direction.y, 0.01), 5000);
		this.fitShadows(height * this.scale, pitch, fov);

		const widthFactor = 2 * Math.tan(fov / 2) * camera.aspect;
		DroneState.pictureWidth = height / Math.max(-direction.y, 0.05) * widthFactor;
		DroneState.footprint = this.getFootprint(x, z, height * this.scale, heading, pitch, fov, camera.aspect);
		DroneState.lookAt = {x: x + direction.x * distance, z: z + direction.z * distance};
	}

	private getFootprint(x: number, z: number, height: number, heading: number, pitch: number, fov: number, aspect: number): [number, number][] {
		const ahead = MathUtils.polarToCartesian(heading, pitch);
		const right = MathUtils.polarToCartesian(heading + Math.PI / 2, 0);
		const above = MathUtils.polarToCartesian(heading, pitch + Math.PI / 2);
		const up = Math.tan(fov / 2) * 1.12;
		const aside = up * aspect;

		return [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]): [number, number] => {
			const ray = ['x', 'y', 'z'].map((k) => (ahead as any)[k] + (right as any)[k] * a * aside + (above as any)[k] * b * up);
			const far = height / Math.max(-ray[1], 0.15);

			return [x + ray[0] * far, z + ray[2] * far];
		});
	}

	// One shadow map, stretched over the ground that is in the picture
	private fitShadows(height: number, pitch: number, fov: number): void {
		const {csm} = this.systemManager.getSystem(SceneSystem).objects;
		const step = 200;
		const margin = 250; // hills and towers
		const toAxis = Math.cos(fov / 2);
		const bottom = Math.sin(Math.min(Math.PI / 2, fov / 2 - pitch));
		const top = Math.sin(Math.max(0.01, -pitch - fov / 2));
		const near = Math.max(step, (height - margin) / Math.max(bottom, 0.01) * toAxis * 0.9);
		const far = Math.min(7000, (height + margin) / top * toAxis * 1.1);

		csm.setRange(
			Math.floor(Math.min(near, 5000) / step) * step,
			Math.ceil(Math.max(far, Math.min(near, 5000) + 2 * step) / step) * step
		);
	}

	// While the first picture of a place is not ready, only what it needs is downloaded. Never longer than HurryTime, so that a
	// file that does not come holds nothing back
	private updateHurry(): void {
		const isReady = this.getProgress() > 0.97;
		const now = performance.now();

		this.hurrySince = isReady ? null : this.hurrySince ?? now;
		DroneState.isHurry = isLight('order') && !isReady && now - this.hurrySince < HurryTime;
	}

	// 0 to 1: how much of the practice area is ready. At 1 the trainee can start, and the rest keeps loading
	private getProgress(): number {
		if (!DroneState.anchor) {
			return 0;
		}

		const {tiles} = this.systemManager.getSystem(TileSystem);
		const positions = TileSystem.getFirstTiles();
		const loaded = positions.filter(({x, y}) => tiles.get(`${x},${y}`)?.isSettled).length;

		return (loaded / positions.length) * 0.8 + AerialPhoto.getReadyShare() * 0.2;
	}

	// What is in the center of the picture: a ray against the terrain and against every wall and roof near it
	private pick(): DroneHit {
		const {camera} = this.systemManager.getSystem(SceneSystem).objects;
		const {tiles} = this.systemManager.getSystem(TileSystem);
		const origin = camera.position;
		const direction = MathUtils.polarToCartesian(this.view.heading, this.view.pitch);
		const {scale} = this;
		let best = Infinity;
		let onBuilding = false;

		for (let t = 0; t < MaxPickDistance * scale; t += 4) {
			const ground = this.getGround(origin.x + direction.x * t, origin.z + direction.z * t) * scale;

			if (origin.y + direction.y * t <= ground) {
				best = t;
				break;
			}
		}

		// The last part of the ray, up to 300 m above the ground, is the only one that can meet a building
		const start = Math.max(0, Math.min(best, MaxPickDistance) - 300 * scale / Math.max(-direction.y, 0.05));
		const visited: Set<string> = new Set();

		for (let t = start; t <= Math.min(best, MaxPickDistance) + 50; t += 50) {
			const {x, y} = MathUtils.meters2tile(origin.x + direction.x * t, origin.z + direction.z * t);

			for (const key of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => `${Math.floor(x) + dx},${Math.floor(y) + dy}`)) {
				const tile = tiles.get(key);

				if (visited.has(key) || !tile?.extrudedMesh) {
					continue;
				}

				visited.add(key);

				const distance = DroneSystem.intersectTriangles(
					tile.extrudedMesh.positions,
					tile.extrudedMesh.indices,
					[origin.x - tile.position.x, origin.y, origin.z - tile.position.z],
					[direction.x, direction.y, direction.z]
				);

				if (distance < best) {
					best = distance;
					onBuilding = true;
				}
			}
		}

		if (best === Infinity) {
			return null;
		}

		const x = origin.x + direction.x * best;
		const z = origin.z + direction.z * best;
		const {lat, lon} = MathUtils.meters2degrees(x, z);

		return {lat, lon, height: (origin.y + direction.y * best) / scale - this.getGround(x, z), onBuilding};
	}

	// Distance along the ray to the nearest triangle (Möller–Trumbore)
	private static intersectTriangles(p: Float32Array, index: Uint32Array, o: number[], d: number[]): number {
		let best = Infinity;

		for (let n = 0; n < index.length; n += 3) {
			const i = index[n] * 3, j = index[n + 1] * 3, k = index[n + 2] * 3;
			const ax = p[i], ay = p[i + 1], az = p[i + 2];
			const ux = p[j] - ax, uy = p[j + 1] - ay, uz = p[j + 2] - az;
			const vx = p[k] - ax, vy = p[k + 1] - ay, vz = p[k + 2] - az;
			const hx = d[1] * vz - d[2] * vy, hy = d[2] * vx - d[0] * vz, hz = d[0] * vy - d[1] * vx;
			const det = ux * hx + uy * hy + uz * hz;

			if (Math.abs(det) < 1e-9) {
				continue;
			}

			const sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az;
			const u = (sx * hx + sy * hy + sz * hz) / det;

			if (u < 0 || u > 1) {
				continue;
			}

			const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux;
			const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;

			if (v < 0 || u + v > 1) {
				continue;
			}

			const t = (vx * qx + vy * qy + vz * qz) / det;

			if (t > 0 && t < best) {
				best = t;
			}
		}

		return best;
	}

	// Where a point appears in the picture, as a share of its width and height. Null when it is behind the camera
	private project(lat: number, lon: number, height: number): [number, number] {
		const {camera, wrapper} = this.systemManager.getSystem(SceneSystem).objects;
		const {x, y: z} = MathUtils.degrees2meters(lat, lon);
		// The engine keeps the camera near zero and moves the whole world instead
		const point = new Vec3(x + wrapper.position.x, (this.getGround(x, z) + height) * this.scale, z + wrapper.position.z);
		const inCamera = Vec3.applyMatrix4(point, camera.matrixWorldInverse);

		if (inCamera.z >= 0) {
			return null;
		}

		const {values} = camera.projectionMatrix;

		return [
			0.5 + 0.5 * inCamera.x * values[0] / -inCamera.z,
			0.5 - 0.5 * inCamera.y * values[5] / -inCamera.z
		];
	}

	private async bake(): Promise<void> {
		const jobs: Map<string, [number, number]> = new Map();

		for (const area of BakeAreas.split(';')) {
			const [lat, lon, radius] = area.split(',').map(Number);
			const {x, y: z} = MathUtils.degrees2meters(lat, lon);

			for (const tile of TileSystem.getTilesAround(x, z, radius)) {
				jobs.set(`${tile.x},${tile.y}`, [tile.x, tile.y]);
			}
		}

		const queue = [...jobs.values()];
		const status = {total: queue.length, done: 0, failed: 0};
		(window as any).bakeStatus = status;

		const workers = this.systemManager.getSystem(MapWorkerSystem);

		await Promise.all(new Array(Config.WorkersCount).fill(0).map(async (_, i) => {
			while (queue.length > 0) {
				const [x, y] = queue.shift();

				await workers.getWorker(i).requestTile(x, y, {
					overpassEndpoint: '',
					tileServerEndpoint: Config.TileServerEndpoint,
					vectorTilesEndpointTemplate: Config.TilesEndpointTemplate,
					isTerrainHeightEnabled: false
				}).catch(() => status.failed++);
				status.done++;
			}
		}));
	}
}
