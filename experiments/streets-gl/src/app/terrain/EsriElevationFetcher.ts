import fetchAgain from "~/lib/tile-processing/fetchAgain";
import {BasePath} from "~/app/drone/Drone";
import * as Lerc from "lerc";

class MissingError extends Error {}

export default class EsriElevationFetcher {
	private static lercLoaded: boolean = false;

	// When the network is down this is an error, unless the caller prefers flat ground over waiting
	public static async fetch(x: number, y: number, zoom: number, acceptFlat: boolean = false): Promise<Float32Array> {
		if (!this.lercLoaded) {
			await Lerc.load({ locateFile: (path, _) => `${BasePath}/misc/${path}` });
			this.lercLoaded = true;
		}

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

	private static async loadAndDecodeHeight(x: number, y: number, zoom: number): Promise<Lerc.LercData> {
		const url = `https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer/tile/${zoom}/${y}/${x}`;
		const response = await fetchAgain(url, undefined, 4);

		if (response.status === 404) {
			throw new MissingError(`No heights at ${url}`);
		}

		if (response.status !== 200) {
			throw new Error(`Failed to load tile from ${url}`);
		}

		const arrayBuffer = await response.arrayBuffer();

		return Lerc.decode(arrayBuffer);
	}

	private static packHeightIntoRGB(height: number): [number, number, number] {
		const elevation = Math.round((height + 10000) / 0.1);

		const b = elevation % 256;
		const g = Math.floor(elevation / 256) % 256;
		const r = Math.floor(elevation / (256 * 256)) % 256;

		return [r, g, b];
	}
}