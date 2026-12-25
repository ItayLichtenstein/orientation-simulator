interface OutlineEdge {
	key: string;
	getDistance: (vertex: number) => number; // from the edge, inwards
}

const MaxDistance = 120; // meters

// A flat roof is drawn with a rim along its outline. For every triangle, this adds to the uv of its corners how far each one
// is from the two nearest sides of the outline: uv = 4096 * (1 + distance * 32) + (shift + 64) * 32, read by extruded.vert
export default function packRoofEdges(position: number[], uv: number[]): void {
	const vertexCount = position.length / 3;
	const getPointKey = (vertex: number): string => position[vertex * 3] + ',' + position[vertex * 3 + 2];
	const getEdgeKey = (a: number, b: number): string => {
		const keyA = getPointKey(a);
		const keyB = getPointKey(b);

		return keyA < keyB ? `${keyA};${keyB}` : `${keyB};${keyA}`;
	};
	const getNextInTriangle = (vertex: number): number => vertex % 3 === 2 ? vertex - 2 : vertex + 1;

	const edgeUses = new Map<string, number>();

	for (let i = 0; i < vertexCount; i++) {
		const key = getEdgeKey(i, getNextInTriangle(i));
		edgeUses.set(key, (edgeUses.get(key) ?? 0) + 1);
	}

	// A side of only one triangle is a side of the outline
	const outlineEdges = new Map<string, OutlineEdge[]>(); // by the points at their ends

	for (let i = 0; i < vertexCount; i++) {
		const next = getNextInTriangle(i);
		const key = getEdgeKey(i, next);

		if (edgeUses.get(key) !== 1) {
			continue;
		}

		const opposite = getNextInTriangle(next);
		const x = position[i * 3];
		const z = position[i * 3 + 2];
		const length = Math.hypot(position[next * 3] - x, position[next * 3 + 2] - z) || 1;
		let normalX = -(position[next * 3 + 2] - z) / length;
		let normalZ = (position[next * 3] - x) / length;

		if ((position[opposite * 3] - x) * normalX + (position[opposite * 3 + 2] - z) * normalZ < 0) {
			normalX = -normalX;
			normalZ = -normalZ;
		}

		const edge: OutlineEdge = {
			key,
			getDistance: vertex => (position[vertex * 3] - x) * normalX + (position[vertex * 3 + 2] - z) * normalZ
		};

		for (const point of [getPointKey(i), getPointKey(next)]) {
			if (outlineEdges.has(point)) {
				outlineEdges.get(point).push(edge);
			} else {
				outlineEdges.set(point, [edge]);
			}
		}
	}

	for (let i = 0; i < vertexCount; i += 3) {
		const triangle = [i, i + 1, i + 2];

		// The shift needs its place in the number
		if (!triangle.every(vertex => Math.abs(uv[vertex * 2]) < 63 && Math.abs(uv[vertex * 2 + 1]) < 63)) {
			continue;
		}

		const ownEdges = triangle.map(vertex => getEdgeKey(vertex, getNextInTriangle(vertex)));
		const nearest = new Map<string, {order: number; edge: OutlineEdge}>();

		for (const vertex of triangle) {
			for (const edge of outlineEdges.get(getPointKey(vertex)) ?? []) {
				if (nearest.has(edge.key)) {
					continue;
				}

				if (ownEdges.includes(edge.key)) {
					nearest.set(edge.key, {order: -1, edge});
					continue;
				}

				// An edge that only touches a corner counts if the triangle opens away from it
				const slopes = triangle.filter(other => other !== vertex).map(other => {
					const x = position[other * 3] - position[vertex * 3];
					const z = position[other * 3 + 2] - position[vertex * 3 + 2];

					return edge.getDistance(other) / (Math.hypot(x, z) || 1);
				});
				const order = Math.min(...slopes);

				if (order > 0.02) {
					nearest.set(edge.key, {order, edge});
				}
			}
		}

		const edges = [...nearest.values()].sort((a, b) => a.order - b.order);

		for (const vertex of triangle) {
			for (let k = 0; k < 2; k++) {
				const distance = edges[k] ? edges[k].edge.getDistance(vertex) : MaxDistance;
				const clamped = Math.max(0, Math.min(MaxDistance, distance));
				uv[vertex * 2 + k] = 4096 * (1 + Math.round(clamped * 32)) + Math.round((uv[vertex * 2 + k] + 64) * 32);
			}
		}
	}
}
