import {ModelSourceBuffers} from "~/app/objects/models/ModelManager";
import AABB3D from "~/lib/math/AABB3D";
import Vec3 from "~/lib/math/Vec3";

const Bottom = 0.22; // where the crown starts, as a share of the height of the tree

// A closed, lumpy crown on a short trunk: 1 high and 1 wide. The shader sets the width (drone mode only).
// The usual trees of the engine are crossed pictures, which look like thin lines from above and hide nothing
export default function createCrownModel(): ModelSourceBuffers {
	const t = (1 + Math.sqrt(5)) / 2;
	let points = [
		[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t],
		[0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]
	].map(normalize);
	let faces = [
		[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
		[3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
	];

	// One split: 42 points and 80 triangles
	const middles: Map<string, number> = new Map();
	const getMiddle = (a: number, b: number): number => {
		const key = a < b ? `${a},${b}` : `${b},${a}`;

		if (!middles.has(key)) {
			points.push(normalize([0, 1, 2].map(i => points[a][i] + points[b][i])));
			middles.set(key, points.length - 1);
		}

		return middles.get(key);
	};

	faces = faces.flatMap(([a, b, c]) => {
		const [ab, bc, ca] = [getMiddle(a, b), getMiddle(b, c), getMiddle(c, a)];
		return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]];
	});

	const position: number[] = [];
	const normal: number[] = [];
	const uv: number[] = []; // x is 1 on the trunk

	points.forEach(([x, y, z]) => {
		const lump = 1 + 0.1 * Math.sin(x * 5.1 + 1.3) * Math.sin(z * 4.7 + 0.4) + 0.06 * Math.sin(y * 6.3 + x * 3.1);
		position.push(x * lump * 0.5, Bottom + (1 - Bottom) * (0.5 + 0.5 * Math.max(y, -0.75) * lump), z * lump * 0.5);
		normal.push(x, y, z);
		uv.push(0, 0);
	});

	const first = points.length;

	for (let i = 0; i < 4; i++) {
		const [x, z] = [Math.cos(i * Math.PI / 2), Math.sin(i * Math.PI / 2)];

		for (const y of [0, 0.4]) {
			position.push(x * 0.04, y, z * 0.04);
			normal.push(x, 0, z);
			uv.push(1, 0);
		}

		const [a, b] = [first + i * 2, first + (i + 1) % 4 * 2];
		faces.push([a, a + 1, b], [b, a + 1, b + 1]);
	}

	return {
		position: new Float32Array(position),
		normal: new Float32Array(normal),
		uv: new Float32Array(uv),
		indices: new Uint32Array(faces.flat()),
		boundingBox: new AABB3D(new Vec3(-0.6, 0, -0.6), new Vec3(0.6, 1.1, 0.6))
	};
}

function normalize(point: number[]): number[] {
	const length = Math.hypot(...point);
	return point.map(value => value / length);
}
