import fetchAgain from "~/lib/tile-processing/fetchAgain";
import {BasePath} from "~/app/drone/Drone";
import * as Lerc from "lerc";

class MissingError extends Error {}

export default class EsriElevationFetcher {
	private static lerc: Promise<void> = null;

	private static loadLerc(): Promise<void> {
		return this.lerc ??= Lerc.load({locateFile: (path: string) => `${BasePath}/misc/${path}`}).catch((error: Error) => {
			this.lerc = null;
			throw error;
		});
	}

	// The height of one place, in meters above the sea, for the trainer page: it needs it to put the aircraft in the air. One
	// square at level 15 is less than a meter away from the most detailed height. Same way between the dots as Cesium
	public static async getHeight(lat: number, lon: number): Promise<number> {
		const latitudeOf = (row: number, count: number): number => Math.atan(Math.sinh(Math.PI * (1 - 2 * row / count))) * 180 / Math.PI;

		for (const zoom of [15, 12]) {
			const count = 2 ** zoom;
			const x = Math.floor((lon + 180) / 360 * count);
			const y = Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * count);

			try {
				const [data] = await Promise.all([this.loadHeightFile(x, y, zoom), this.loadLerc()]);
				const {width, height, pixels: [heights]} = Lerc.decode(data);
				const north = latitudeOf(y, count);
				const south = latitudeOf(y + 1, count);
				const east = ((lon + 180) / 360 * count - x) * (width - 1);
				const up = (lat - south) / (north - south) * (height - 1);
				const column = Math.min(Math.floor(east), width - 2);
				const row = Math.min(Math.floor(up), height - 2);
				const dx = east - column;
				const dy = up - row;
				const at = (a: number, b: number): number => heights[(height - 1 - row - b) * width + column + a];
				const result = dy < dx ?
					at(0, 0) + dx * (at(1, 0) - at(0, 0)) + dy * (at(1, 1) - at(1, 0)) :
					at(0, 0) + dx * (at(1, 1) - at(0, 1)) + dy * (at(0, 1) - at(0, 0));

				if (Number.isFinite(result) && result !== 0) {
					return result;
				}
			} catch (error) {
				console.warn(error);
			}
		}

		return null;
	}

	// When the network is down this is an error, unless the caller prefers flat ground over waiting
	public static async fetch(x: number, y: number, zoom: number, acceptFlat: boolean = false): Promise<Float32Array> {
		await this.loadLerc();

		const nextZoom = zoom + 1;
		const outputSize = 512;
		const output = new Float32Array(outputSize * outputSize);

		const promises = [];
		const missing: [number, number][] = [];
		let sum = 0;
		let count = 0;
		let failure: Error = null;

		for (let dx = 0; dx < 2; dx++) {
			for (let dy = 0; dy < 2; dy++) {
				const nextX = x * 2 + dx;
				const nextY = y * 2 + dy;

				const promise = this.loadAndDecodeHeight(nextX, nextY, nextZoom).then(pixelBlock => {
					const pixelOffsetX = dx * 256;
					const pixelOffsetY = dy * 256;

					for (let y = pixelOffsetY; y < pixelOffsetY + 256; y++) {
						for (let x = pixelOffsetX; x < pixelOffsetX + 256; x++) {
							const idx = (outputSize * y + x);

							const sourceX = x % 256 + 1;
							const sourceY = y % 256 + 1;

							output[idx] = pixelBlock.pixels[0][sourceY * pixelBlock.width + sourceX];
							sum += output[idx];
							count++;
						}
					}
				}).catch(error => {
					console.warn(error);
					failure = error;
					missing.push([dx * 256, dy * 256]);
				});

				promises.push(promise);
			}
		}

		await Promise.allSettled(promises);

		if (failure && !acceptFlat && !(failure instanceof MissingError)) {
			throw failure;
		}

		// A quarter that did not arrive is flat, at the height of the others. At sea level it would be a deep hole
		for (const [left, top] of count > 0 ? missing : []) {
			for (let y = top; y < top + 256; y++) {
				output.fill(sum / count, outputSize * y + left, outputSize * y + left + 256);
			}
		}

		return output;
	}

	private static async loadHeightFile(x: number, y: number, zoom: number): Promise<ArrayBuffer> {
		const url = `https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer/tile/${zoom}/${y}/${x}`;
		const response = await fetchAgain(url, undefined, 4);

		if (response.status === 404) {
			throw new MissingError(`No heights at ${url}`);
		}

		if (response.status !== 200) {
			throw new Error(`Failed to load tile from ${url}`);
		}

		return response.arrayBuffer();
	}

	private static async loadAndDecodeHeight(x: number, y: number, zoom: number): Promise<Lerc.LercData> {
		return Lerc.decode(await this.loadHeightFile(x, y, zoom));
	}

	private static packHeightIntoRGB(height: number): [number, number, number] {
		const elevation = Math.round((height + 10000) / 0.1);

		const b = elevation % 256;
		const g = Math.floor(elevation / 256) % 256;
		const r = Math.floor(elevation / (256 * 256)) % 256;

		return [r, g, b];
	}
}