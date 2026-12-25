import {Tile3DBuffersExtruded} from "~/lib/tile-processing/tile3d/buffers/Tile3DBuffers";

// How many of the last corners a new one is compared with. The two triangles of a wall stand one after the other
const Window = 6;

// The houses arrive as separate triangles, so a wall of four corners has six. Equal corners are kept once, and an index says
// which three make every triangle. The picture is the same to the dot: a third less work for the graphics card, and less memory
export default function shareVertices(buffers: Tile3DBuffersExtruded, isOn: boolean = true): void {
	const {positionBuffer, uvBuffer, normalBuffer, textureIdBuffer, colorBuffer, localIdBuffer, offsetBuffer} = buffers;
	const count = localIdBuffer.length;
	const index = new Uint32Array(count);
	const source = new Uint32Array(count); // where each kept corner stood

	const isSame = (a: number, b: number): boolean => {
		if (localIdBuffer[a] !== localIdBuffer[b] || textureIdBuffer[a] !== textureIdBuffer[b]) {
			return false;
		}

		for (let i = 0; i < 3; i++) {
			if (
				positionBuffer[a * 3 + i] !== positionBuffer[b * 3 + i] ||
				normalBuffer[a * 3 + i] !== normalBuffer[b * 3 + i] ||
				colorBuffer[a * 3 + i] !== colorBuffer[b * 3 + i]
			) {
				return false;
			}
		}

		return uvBuffer[a * 2] === uvBuffer[b * 2] && uvBuffer[a * 2 + 1] === uvBuffer[b * 2 + 1];
	};

	let kept = 0;
	let building = 0;

	for (let i = 0; i < count; i++) {
		while (building < offsetBuffer.length && offsetBuffer[building] === i) {
			offsetBuffer[building++] = kept;
		}

		let same = -1;

		for (let k = kept - 1; isOn && k >= 0 && k >= kept - Window; k--) {
			if (isSame(source[k], i)) {
				same = k;
				break;
			}
		}

		if (same < 0) {
			same = kept;
			source[kept++] = i;
		}

		index[i] = same;
	}

	const take = <T extends Float32Array | Int8Array | Uint8Array | Uint32Array>(from: T, size: number): T => {
		const result = new (from.constructor as new (length: number) => T)(kept * size);

		for (let k = 0; k < kept; k++) {
			for (let i = 0; i < size; i++) {
				result[k * size + i] = from[source[k] * size + i];
			}
		}

		return result;
	};

	buffers.positionBuffer = take(positionBuffer, 3);
	buffers.uvBuffer = take(uvBuffer, 2);
	buffers.normalBuffer = take(normalBuffer, 3);
	buffers.textureIdBuffer = take(textureIdBuffer, 1);
	buffers.colorBuffer = take(colorBuffer, 3);
	buffers.localIdBuffer = take(localIdBuffer, 1);
	buffers.indexBuffer = index;
}
