import fetchAgain from "~/lib/tile-processing/fetchAgain";
import AbstractRenderer from "~/lib/renderer/abstract-renderer/AbstractRenderer";
import AbstractTexture2D from "~/lib/renderer/abstract-renderer/AbstractTexture2D";
import {RendererTypes} from "~/lib/renderer/RendererTypes";
import MathUtils from "~/lib/math/MathUtils";
import {DroneMode, DroneState} from "~/app/drone/Drone";

const TilePixels = 256;
const ParallelRequests = 16;
// Size of the Esri picture that says "Map data not yet available"
const NoDataBytes = 2521;

// Aerial photo settings come from the address: ?photo=now | ?photo=<Esri Wayback release number>, and &roofs=1
const params = new URLSearchParams(window.location.search);
const photo = params.get('photo');

// The newest photo has one more level of detail
export const SharpestZoom = DroneMode && (photo === 'now' || photo === '') ? 19 : 18;
export const AerialPhotoEnabled = photo !== null;
export const AerialRoofsEnabled = AerialPhotoEnabled && params.get('roofs') === '1';
// Tests: everything but the photo, so that they cost nothing of the monthly quota (&nophoto=1)
const NoPhoto = params.get('nophoto') === '1';

// The same photo is asked without a key first, as omap.org.il does, so that it costs nothing of our monthly quota. Our
// Esri account key, given by the trainer page around this frame, is the spare: it is used only if Esri stops answering
// without it (and then for the rest of the browser session)
const key = window.parent === window ? '' : (window.parent as any).esriKey ?? '';
const Keyless = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile';
const Keyed = 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile';
const keyedNow = (): boolean => !!key && (window.parent as any).esriKeyed?.() === true;

// The newest photo: only the squares that are in the picture are asked for. The rest of the coarsest field shows a photo of two
// levels up, a square of it for 16, so that a fast turn never shows bare ground
const InPictureOnly = SharpestZoom === 19;
const BaseZoom = 15;
const LookAgain = 120; // ms
const Around = 120; // meters. Roofs lean into the picture from outside of it
// A photo that is still in the browser is used again without asking, however old. Esri does not count those
const FromCache: RequestInit = {cache: 'force-cache'};

function getTileURL(x: number, y: number, zoom: number): string {
	return photo === 'now' || photo === '' ?
		// blankTile=false: where there is no photo at this level Esri answers "not found" instead of sending a grey picture
		// Without a key Esri's "not found" cannot be read from another site, so there the grey picture comes (NoDataBytes),
		// and it costs nothing
		(keyedNow() ? `${Keyed}/${zoom}/${y}/${x}?blankTile=false&token=${key}` : `${Keyless}/${zoom}/${y}/${x}`) :
		`https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/${Number(photo)}/${zoom}/${y}/${x}`;
}

// The texture is a little larger than the square, so the next strip gets in while the previous square is still shown
const SpareTiles = 2; // as in sampleAerialPhoto.glsl
const TilesPerFrame = 6;
const RetryAfter = 10000; // ms
const Empty = new Uint8Array(TilePixels * TilePixels * 4);

// A square of photo tiles around the camera, kept in one texture. Each tile has a fixed place in it (its number modulo
// the size), so moving the camera only sends the new tiles to the graphics card. The texture repeats, like a rolling map
export default class AerialPhoto {
	public readonly texture: AbstractTexture2D;
	public isWanted: boolean = true;
	private readonly size: number; // of the texture, in tiles
	private readonly cells: Map<number, string> = new Map(); // which tile is in each place of the texture
	private readonly waiting: Map<string, Uint8Array> = new Map(); // loaded, not in the texture yet
	private readonly parents: Map<string, Promise<Blob>> = new Map(); // photos of one level up, where there is nothing sharper
	private readonly resting: Map<string, number> = new Map(); // squares that did not come, and when to ask for them again
	private loading: number = 0;
	private lookedAt: number = 0;
	private failed: number = 0; // photos that the network lost
	private originX: number = null;
	private originY: number = null;
	private drawnX: number = 0;
	private drawnY: number = 0;
	private isReady: boolean = false;
	private isIntact: boolean = true; // false while tiles of the shown square are being replaced
	private static readonly all: AerialPhoto[] = [];
	private static canvas: CanvasRenderingContext2D;
	// Places without the sharpest photo (most villages in South Lebanon): after a few misses in a block of 32 x 32 tiles,
	// the sharpest level is not asked for there any more, and the next level is used at once
	private static readonly misses: Map<string, number> = new Map();
	private static readonly MissesToSkip = 3;
	private static prepareTurn: number = 0;

	public static getReadyShare(): number {
		return AerialPhoto.all.filter(photo => photo.isReady || !photo.isWanted).length / AerialPhoto.all.length;
	}

	public constructor(renderer: AbstractRenderer, private readonly zoom: number, private readonly count: number) {
		const size = count > 1 ? count + SpareTiles : 1;

		this.size = size;

		AerialPhoto.all.push(this);
		this.texture = renderer.createTexture2D({
			width: size * TilePixels,
			height: size * TilePixels,
			data: null,
			anisotropy: 16,
			minFilter: RendererTypes.MinFilter.LinearMipmapLinear,
			magFilter: RendererTypes.MagFilter.Linear,
			wrap: RendererTypes.TextureWrap.Repeat,
			format: RendererTypes.TextureFormat.RGBA8Unorm,
			mipmaps: true
		});
	}

	public update(cameraX: number, cameraZ: number): void {
		const center = MathUtils.meters2tile(cameraX, cameraZ, this.zoom);

		if (
			this.originX !== null &&
			Math.abs(center.x - this.originX - this.count / 2) < this.count / 8 &&
			Math.abs(center.y - this.originY - this.count / 2) < this.count / 8
		) {
			// The same field, but other squares of it came into the picture
			if (InPictureOnly && !this.loading && performance.now() - this.lookedAt > LookAgain) {
				this.lookedAt = performance.now();
				if (this.getPositions(this.originX, this.originY).some(([x, y]) => this.isMissing(x, y) && this.isInPicture(x, y))) {
					this.load(this.originX, this.originY);
				}
			}
			return;
		}

		// A jump to another place starts over, so that nothing old is shown and the trainee waits for the new photo
		if (this.originX !== null && Math.hypot(center.x - this.originX - this.count / 2, center.y - this.originY - this.count / 2) > this.count) {
			this.isReady = false;
			this.parents.clear();
			this.resting.clear();
		}

		this.originX = Math.round(center.x - this.count / 2);
		this.originY = Math.round(center.y - this.count / 2);
		this.load(this.originX, this.originY);
	}

	private isMissing(x: number, y: number): boolean {
		const key = `${x},${y}`;

		return this.cells.get(this.getCell(x, y)) !== key && !this.waiting.has(key) && !(this.resting.get(key) > performance.now());
	}

	// Does the square touch the ground that is in the picture (two convex shapes: no line passes between them)
	private isInPicture(x: number, y: number): boolean {
		const corners = DroneState.footprint;

		if (!InPictureOnly || !corners) {
			return true;
		}

		const shape = corners.map(([a, b]) => MathUtils.meters2tile(a, b, this.zoom));
		const pad = Around / MathUtils.getTileSizeInMeters(this.zoom);
		const square = [[x - pad, y - pad], [x + 1 + pad, y - pad], [x + 1 + pad, y + 1 + pad], [x - pad, y + 1 + pad]];
		const axes = [[1, 0], [0, 1], ...shape.map((p, i) => [p.y - shape[(i + 1) % 4].y, shape[(i + 1) % 4].x - p.x])];

		return axes.every(([a, b]) => {
			const one = shape.map(p => p.x * a + p.y * b);
			const two = square.map(p => p[0] * a + p[1] * b);

			return Math.max(...one) >= Math.min(...two) && Math.max(...two) >= Math.min(...one);
		});
	}

	private getPositions(originX: number, originY: number): [number, number][] {
		const positions: [number, number][] = [];

		for (let x = originX; x < originX + this.count; x++) {
			for (let y = originY; y < originY + this.count; y++) {
				positions.push([x, y]);
			}
		}

		return positions;
	}

	private async load(originX: number, originY: number): Promise<void> {
		this.loading++;

		try {
			await this.loadField(originX, originY);
		} finally {
			this.loading--;
		}
	}

	private async loadField(originX: number, originY: number): Promise<void> {
		this.failed = 0;
		const needed: Set<string> = new Set();
		const positions = this.getPositions(originX, originY);
		const half = (this.count - 1) / 2;
		positions.sort((a, b) =>
			Math.hypot(a[0] - originX - half, a[1] - originY - half) - Math.hypot(b[0] - originX - half, b[1] - originY - half)
		);

		const queue: [number, number, string][] = [];

		for (const [x, y] of positions) {
			const key = `${x},${y}`;
			needed.add(key);

			if (this.isMissing(x, y) && this.isInPicture(x, y)) {
				queue.push([x, y, key]);
			}
		}

		if (InPictureOnly && this.zoom === BaseZoom) {
			await Promise.all(positions.map(async ([x, y]) => {
				const coarse = `${x},${y}~`;

				if (this.isMissing(x, y) && !this.waiting.has(coarse) && this.cells.get(this.getCell(x, y)) !== coarse) {
					const blob = await this.fetchParent(x >> 2, y >> 2, 2).catch((): Blob => null);

					if (blob) {
						const part = TilePixels / 4;
						this.waiting.set(coarse, AerialPhoto.getPixels(await createImageBitmap(blob), (x & 3) * part, (y & 3) * part, part));
					}
				}
			}));
		}

		// A few at a time, the center first. Stops when the camera has already moved on to another place
		const isCurrent = (): boolean => originX === this.originX && originY === this.originY;
		const loadUntil = (left: number): Promise<void[]> => Promise.all(new Array(ParallelRequests).fill(0).map(async () => {
			while (queue.length > left && isCurrent()) {
				const [x, y, key] = queue.shift();
				await this.loadTile(x, y, key);
			}
		}));

		if (!this.isReady && this.count > 1) {
			// The first time, the center is shown as soon as it arrives
			await loadUntil(Math.floor(queue.length * 0.8));
			await this.show(originX, originY, needed);

			while (DroneState.isHurry && isCurrent()) {
				await new Promise(resolve => setTimeout(resolve, 100)); // the rest waits for the houses of the first picture
			}
		}

		await loadUntil(0);
		await this.show(originX, originY, needed);

		// Where the picture is looked at again and again (update), the squares that failed come back by themselves
		if (this.failed > 0 && isCurrent() && !InPictureOnly) {
			await new Promise(resolve => setTimeout(resolve, RetryAfter));

			if (isCurrent()) {
				this.load(originX, originY); // only what is missing
			}
		}
	}

	private getCell(x: number, y: number): number {
		return (x % this.size) + (y % this.size) * this.size;
	}

	private async show(originX: number, originY: number, needed: Set<string>): Promise<void> {
		if (originX !== this.originX || originY !== this.originY) {
			return;
		}

		// Tiles that take the place of something now on the screen go last. Meanwhile the coarser photo is shown
		const replaces = (key: string): boolean => {
			const [x, y] = key.split(',').map(Number);
			const old = this.cells.get(this.getCell(x, y));

			return this.isReady && old !== undefined && old !== key && old !== `${key}~` && this.isInDrawnSquare(old);
		};
		const keys = [...needed];
		const perFrame = this.isReady ? TilesPerFrame : TilesPerFrame * 5;
		let sent = 0;

		for (const key of [...keys.filter(key => !replaces(key)), ...keys.filter(replaces)]) {
			const [x, y] = key.split(',').map(Number);
			const cell = this.getCell(x, y);
			const sharp = this.waiting.get(key);
			const image = sharp ?? this.waiting.get(`${key}~`);

			if (!sharp && (this.cells.get(cell) === key || this.cells.get(cell) === `${key}~` || (!image && !this.cells.has(cell)))) {
				continue;
			}

			if (replaces(key)) {
				this.isIntact = false;
			}

			// A tile that did not arrive leaves a hole, where the coarser photo shows
			this.texture.updateRegion(
				(x % this.size) * TilePixels, (y % this.size) * TilePixels, TilePixels, TilePixels, image ?? Empty
			);

			if (image) {
				this.cells.set(cell, sharp ? key : `${key}~`);
				this.waiting.delete(key);
				this.waiting.delete(`${key}~`);
			} else {
				this.cells.delete(cell);
			}

			if (++sent % perFrame === 0) {
				await new Promise(resolve => requestAnimationFrame(resolve));

				if (originX !== this.originX || originY !== this.originY) {
					return; // the camera moved on, and the next square finishes the work
				}
			}
		}

		this.texture.generateMipmaps();

		for (const key of this.waiting.keys()) {
			if (!needed.has(key.replace('~', ''))) {
				this.waiting.delete(key);
			}
		}

		this.drawnX = originX;
		this.drawnY = originY;
		this.isReady = true;
		this.isIntact = true;
	}

	// For tests: which places of the texture hold a different picture than they should
	public static async findWrongTiles(gl: WebGL2RenderingContext): Promise<string[]> {
		const wrong: string[] = [];
		const small = <CanvasRenderingContext2D>Object.assign(document.createElement('canvas'), {width: 16, height: 16}).getContext('2d', {willReadFrequently: true});
		const shrink = (image: CanvasImageSource): Uint8ClampedArray => {
			small.drawImage(image, 0, 0, 16, 16);
			return small.getImageData(0, 0, 16, 16).data;
		};
		let checked = 0;

		for (const photo of AerialPhoto.all) {
			for (const [cell, key] of [...photo.cells]) {
				if (key.endsWith('~')) {
					continue;
				}

				const [x, y] = key.split(',').map(Number);
				const pixels = new Uint8ClampedArray(TilePixels * TilePixels * 4);
				const framebuffer = gl.createFramebuffer();

				gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
				gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, (photo.texture as any).WebGLTexture, 0);
				gl.readPixels(
					(cell % photo.size) * TilePixels, Math.floor(cell / photo.size) * TilePixels, TilePixels, TilePixels, gl.RGBA, gl.UNSIGNED_BYTE, pixels
				);
				gl.bindFramebuffer(gl.FRAMEBUFFER, null);
				gl.deleteFramebuffer(framebuffer);

				const blob = await AerialPhoto.fetchPhoto(x, y, photo.zoom);

				if (!blob || photo.cells.get(cell) !== key) {
					continue;
				}

				// Decoded in another way than the game does, so that a fault of the browser is not taken for a fault of the picture
				const image = new Image();
				image.src = URL.createObjectURL(blob);
				await image.decode();
				const real = shrink(image);
				URL.revokeObjectURL(image.src);
				const whole = <CanvasRenderingContext2D>Object.assign(document.createElement('canvas'), {width: TilePixels, height: TilePixels}).getContext('2d');
				whole.putImageData(new ImageData(pixels, TilePixels, TilePixels), 0, 0);
				const shown = shrink(whole.canvas);
				const difference = real.reduce((sum, value, i) => sum + Math.abs(value - shown[i]), 0) / real.length;
				checked++;

				if (difference > 8) {
					wrong.push(`z${photo.zoom} ${key} cell ${cell} difference ${difference.toFixed(0)}`);
				}
			}
		}

		return [`checked ${checked}`, ...wrong];
	}

	private isInDrawnSquare(key: string): boolean {
		const [x, y] = key.replace('~', '').split(',').map(Number);

		return x >= this.drawnX && x < this.drawnX + this.count && y >= this.drawnY && y < this.drawnY + this.count;
	}

	private static keylessFailures = 0;

	// A photo, or null where there is none at this level of detail
	private static async fetchPhoto(x: number, y: number, zoom: number): Promise<Blob> {
		const block = `${zoom}/${x >> 5},${y >> 5}`;

		if (NoPhoto || (AerialPhoto.misses.get(block) ?? 0) >= AerialPhoto.MissesToSkip) {
			return null;
		}

		const keyed = keyedNow();
		let response: Response;

		try {
			response = await fetchAgain(getTileURL(x, y, zoom), FromCache);
		} catch (error) {
			// Without a key, a refusal can also come as no answer at all (no permission for another site)
			if (!keyed && key && ++AerialPhoto.keylessFailures >= 6 && navigator.onLine) {
				(window.parent as any).useEsriKey?.();
				return AerialPhoto.fetchPhoto(x, y, zoom);
			}

			throw error;
		}

		if (!keyed && key && (response.status === 401 || response.status === 403)) {
			(window.parent as any).useEsriKey?.();
			return AerialPhoto.fetchPhoto(x, y, zoom);
		}

		const blob = await response.blob();

		if (response.ok && blob.type.startsWith('image/')) {
			DroneState.photoDenied = DroneState.photoFailing = false;

			if (blob.size === NoDataBytes) {
				AerialPhoto.misses.set(block, (AerialPhoto.misses.get(block) ?? 0) + 1);
				return null;
			}

			return blob;
		}

		if (response.status !== 404 && response.status < 500 && response.status !== 429) {
			DroneState.photoDenied = true;
		}

		if (response.status !== 404) {
			throw new Error(`Photo: ${response.status}`);
		}

		AerialPhoto.misses.set(block, (AerialPhoto.misses.get(block) ?? 0) + 1);
		return null;
	}

	// Safari reuses the memory of a picture before the graphics card has taken it, and then one tile shows another tile's
	// photo (a piece of the city in the sea). So the pixels are copied out at once
	private static getPixels(image: ImageBitmap, x: number, y: number, size: number): Uint8Array {
		AerialPhoto.canvas ??= <CanvasRenderingContext2D>Object.assign(document.createElement('canvas'), {width: TilePixels, height: TilePixels})
			.getContext('2d', {willReadFrequently: true, alpha: false});

		AerialPhoto.canvas.imageSmoothingQuality = 'high';
		AerialPhoto.canvas.drawImage(image, x, y, size, size, 0, 0, TilePixels, TilePixels);
		const {data} = AerialPhoto.canvas.getImageData(0, 0, TilePixels, TilePixels);
		image.close();

		return new Uint8Array(data.buffer);
	}

	// Brings the photos around the target into the browser's storage, so that whoever gets there fast does not wait.
	// Nothing changes on the screen, so it does not give the place away
	public static async prepare(x: number, z: number): Promise<void> {
		const turn = ++AerialPhoto.prepareTurn;
		const isCurrent = (): boolean => turn === AerialPhoto.prepareTurn;

		if (NoPhoto) {
			return;
		}

		do { // what is on the screen comes first, and nothing while the trainer page holds the photo (its start page)
			await new Promise(resolve => setTimeout(resolve, 1000));
		} while (isCurrent() && (DroneState.photoHeld || AerialPhoto.getReadyShare() < 1));

		const queue: [number, number, number][] = [];

		// Only right around the target (8 x 8 of the middle level, 6 x 6 of the sharpest): the rest comes if the player really
		// looks there
		for (const [photo, count] of AerialPhoto.all.slice(0, 2).reverse().map((p, i): [AerialPhoto, number] => [p, Math.min(InPictureOnly ? 4 : i ? 6 : 8, p.count)])) {
			const center = MathUtils.meters2tile(x, z, photo.zoom);
			const left = Math.round(center.x - count / 2);
			const top = Math.round(center.y - count / 2);

			for (let i = 0; i < count ** 2; i++) {
				queue.push([left + i % count, top + Math.floor(i / count), photo.zoom]);
			}
		}

		await Promise.all(new Array(6).fill(0).map(async () => {
			while (queue.length && isCurrent()) {
				const [tileX, tileY, zoom] = queue.shift();
				await AerialPhoto.fetchPhoto(tileX, tileY, zoom).catch(() => null);
			}
		}));
	}

	// The same photo is often wanted for four tiles at once
	private fetchParent(x: number, y: number, up: number = 1): Promise<Blob> {
		const key = up === 1 ? `${x},${y}` : `${x},${y}/${up}`;

		if (!this.parents.has(key)) {
			const request = AerialPhoto.fetchPhoto(x, y, this.zoom - up);
			request.catch(() => this.parents.delete(key));
			this.parents.set(key, request);
		}

		return this.parents.get(key);
	}

	private async loadTile(x: number, y: number, key: string): Promise<void> {
		try {
			const parentKey = `${x >> 1},${y >> 1}`;
			const blob = this.parents.has(parentKey) ? null : await AerialPhoto.fetchPhoto(x, y, this.zoom);

			if (!blob) {
				// This place was not photographed so sharply: a quarter of the tile one level up
				const parent = await this.fetchParent(x >> 1, y >> 1);

				if (!parent) {
					this.resting.set(key, Infinity); // no photo of this place at all
					return;
				}

				const half = TilePixels / 2;
				this.waiting.set(key, AerialPhoto.getPixels(await createImageBitmap(parent), (x & 1) * half, (y & 1) * half, half));
				return;
			}

			this.waiting.set(key, AerialPhoto.getPixels(await createImageBitmap(blob), 0, 0, TilePixels));
		} catch (error) {
			this.failed++;
			this.resting.set(key, performance.now() + RetryAfter - 100);
			DroneState.photoFailing = true;
		}
	}

	// [u, v] = xy + [east, -north] * z, where east and north are in meters from the given point. z = 0 when nothing is loaded.
	// w is where the square starts in the repeating texture: column + row * 64, in tiles
	public getTransform(x: number, z: number): Float32Array {
		if (!this.isReady || !this.isIntact) {
			return new Float32Array(4);
		}

		const tile = MathUtils.meters2tile(x, z, this.zoom);

		return new Float32Array([
			(tile.x - this.drawnX) / this.count,
			(tile.y - this.drawnY) / this.count,
			1 / (MathUtils.getTileSizeInMeters(this.zoom) * this.count),
			(this.drawnX % this.size) + (this.drawnY % this.size) * 64
		]);
	}
}
