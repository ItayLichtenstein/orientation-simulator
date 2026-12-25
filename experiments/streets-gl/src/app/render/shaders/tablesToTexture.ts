import AbstractRenderer from "~/lib/renderer/abstract-renderer/AbstractRenderer";
import AbstractTexture2D from "~/lib/renderer/abstract-renderer/AbstractTexture2D";
import {RendererTypes} from "~/lib/renderer/RendererTypes";

const Width = 64; // as in the function below

// Lists of numbers in a shader (const uint NAME[n] = uint[](...)) are slow: many graphics cards copy the whole list for every
// corner that is drawn. Here they move to a small texture, and every NAME[i] becomes a read of one number.
// The numbers and the picture stay the same, and the shader file keeps its lists
export default function tablesToTexture(source: string, name: string): {source: string; data: Uint32Array} {
	const numbers: number[] = [];
	const bits = new DataView(new ArrayBuffer(4));
	const tables: string[] = [];

	source = source.replace(
		/const (uint|int|float) (\w+)\[\d*\] = \1\[\d*\]\(([^()]*)\);/g,
		(_, type: string, table: string, list: string) => {
			const first = numbers.length;

			for (const item of list.split(',')) {
				if (type === 'float') {
					bits.setFloat32(0, parseFloat(item));
				} else {
					bits.setUint32(0, parseInt(item) >>> 0);
				}

				numbers.push(bits.getUint32(0));
			}

			tables.push(table);

			const read = `texelFetch(${name}, ivec2((i + ${first}) & ${Width - 1}, (i + ${first}) >> ${Math.log2(Width)}), 0).r`;
			const value = type === 'float' ? `uintBitsToFloat(${read})` : type === 'int' ? `int(${read})` : read;

			return `${type} read_${table}(int i) { return ${value}; }`;
		}
	);

	if (tables.length === 0) {
		return {source, data: null};
	}

	for (const table of tables) {
		source = replaceReads(source, table);
	}

	source = source.replace(/uniform PerMesh \{/, start => `uniform highp usampler2D ${name};\n\n${start}`);

	const data = new Uint32Array(Math.ceil(numbers.length / Width) * Width);
	data.set(numbers);

	return {source, data};
}

// NAME[...] to read_NAME(...), also when there are other brackets inside
function replaceReads(source: string, table: string): string {
	const start = new RegExp(`\\b${table}\\[`);

	for (let match = start.exec(source); match; match = start.exec(source)) {
		const from = match.index + match[0].length;
		let to = from;

		for (let depth = 1; depth > 0; to++) {
			depth += source[to] === '[' ? 1 : source[to] === ']' ? -1 : 0;
		}

		source = `${source.slice(0, match.index)}read_${table}(${source.slice(from, to - 1)})${source.slice(to)}`;
	}

	return source;
}

export function createTablesTexture(renderer: AbstractRenderer, data: Uint32Array): AbstractTexture2D {
	return renderer.createTexture2D({
		width: Width,
		height: data.length / Width,
		data,
		minFilter: RendererTypes.MinFilter.Nearest,
		magFilter: RendererTypes.MagFilter.Nearest,
		wrap: RendererTypes.TextureWrap.ClampToEdge,
		format: RendererTypes.TextureFormat.R32Uint,
		mipmaps: false
	});
}
