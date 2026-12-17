import fetchAgain from "~/lib/tile-processing/fetchAgain";
import AbstractRenderer from "~/lib/renderer/abstract-renderer/AbstractRenderer";
import AbstractTexture2D from "~/lib/renderer/abstract-renderer/AbstractTexture2D";
import {RendererTypes} from "~/lib/renderer/RendererTypes";
import MathUtils from "~/lib/math/MathUtils";
import {BasePath, DataSet} from "~/app/drone/Drone";

const Zoom = 16;
const TilePixels = 512; // as in sampleGroundPhoto.glsl
export const HiddenTiles = 5; // across, around the place the camera looks at
const Empty = new Uint8Array(TilePixels * TilePixels * 4);

// Where buildings cover the ground in the aerial photo, and which place nearby to show instead. Prepared by
// scripts-clean-ground.py. One texture that repeats: each tile has a fixed place in it, by its number modulo the size
export default class HiddenGround {
	public readonly texture: AbstractTexture2D;
	private readonly cells: string[] = new Array(HiddenTiles * HiddenTiles).fill('');
	private originX: number = null;
	private originY: number = null;
	private queue: Promise<void> = Promise.resolve();
	private canvas: CanvasRenderingContext2D;
	private index: Promise<Set<string>> = null;

	public constructor(renderer: AbstractRenderer) {
		const size = DataSet ? HiddenTiles * TilePixels : 1;

		this.texture = renderer.createTexture2D({
			width: size,
			height: size,
			data: null,
			minFilter: RendererTypes.MinFilter.Linear,
			magFilter: RendererTypes.MagFilter.Linear,
			wrap: RendererTypes.TextureWrap.Repeat,
			format: RendererTypes.TextureFormat.RGBA8Unorm,
			mipmaps: false
		});
	}

	public update(x: number, z: number): void {
		const center = MathUtils.meters2tile(x, z, Zoom);
		const half = HiddenTiles / 2;

		if (!DataSet || (
			this.originX !== null && Math.abs(center.x - this.originX - half) < 0.8 && Math.abs(center.y - this.originY - half) < 0.8
		)) {
			return;
		}

		this.originX = Math.round(center.x - half);
		this.originY = Math.round(center.y - half);
		const tiles: [number, number][] = [];

		for (let i = 0; i < HiddenTiles ** 2; i++) {
			tiles.push([this.originX + i % HiddenTiles, this.originY + Math.floor(i / HiddenTiles)]);
		}

		tiles.sort((a, b) => Math.hypot(a[0] + 0.5 - center.x, a[1] + 0.5 - center.y) - Math.hypot(b[0] + 0.5 - center.x, b[1] + 0.5 - center.y));

		for (const [tileX, tileY] of tiles) {
			const cell = tileX % HiddenTiles + tileY % HiddenTiles * HiddenTiles;
			const key = `${tileX}/${tileY}`;

			if (this.cells[cell] !== key) {
				this.cells[cell] = key;
				this.send(tileX, tileY, Empty); // what was there belongs to another place
				this.queue = this.queue.then(() => this.load(tileX, tileY, cell, key));
			}
		}
	}

	private send(x: number, y: number, pixels: Uint8Array): void {
		this.texture.updateRegion(x % HiddenTiles * TilePixels, y % HiddenTiles * TilePixels, TilePixels, TilePixels, pixels);
	}

	private async load(x: number, y: number, cell: number, key: string): Promise<void> {
		if (this.cells[cell] !== key) {
			return; // the camera moved on
		}

		try {
			const folder = `${BasePath}/data/${DataSet}/ground`;
			this.index ??= fetchAgain(`${folder}/index.json`).then(async response => new Set(response.ok ? await response.json() : []));

			if (!(await this.index).has(key)) {
				return;
			}

			const response = await fetchAgain(`${folder}/${key}.png`);

			if (!response.ok) {
				return;
			}

			const image = await createImageBitmap(await response.blob());

			this.canvas ??= <CanvasRenderingContext2D>Object.assign(document.createElement('canvas'), {width: TilePixels, height: TilePixels})
				.getContext('2d', {willReadFrequently: true, alpha: false});
			this.canvas.drawImage(image, 0, 0);
			image.close();
			const {data} = this.canvas.getImageData(0, 0, TilePixels, TilePixels);

			await new Promise(resolve => requestAnimationFrame(resolve));

			if (this.cells[cell] === key) {
				this.send(x, y, new Uint8Array(data.buffer));
			}
		} catch (error) {
			// Without it the photo is shown as it is. The next time the camera comes here it is asked for again
			this.index = this.index && await this.index.then(() => this.index, () => null);

			if (this.cells[cell] === key) {
				this.cells[cell] = '';
			}
		}
	}

	// [u, v] = xy + [east, -north] * z, in tiles. w is the place of the first tile in the texture: column + row * 64
	public getTransform(x: number, z: number): Float32Array {
		if (this.originX === null) {
			return new Float32Array(4);
		}

		const tile = MathUtils.meters2tile(x, z, Zoom);

		return new Float32Array([
			tile.x - this.originX,
			tile.y - this.originY,
			1 / MathUtils.getTileSizeInMeters(Zoom),
			this.originX % HiddenTiles + this.originY % HiddenTiles * 64
		]);
	}
}
