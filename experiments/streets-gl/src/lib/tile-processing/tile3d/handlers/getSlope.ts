// The plane that fits the heights of the ground under an outline best. A greenhouse is low and up to 100 m long: standing level, as a
// house does, one end of it would sink into a gentle slope
export default function getSlope(positions: ArrayLike<number>, heights: ArrayLike<number>): (x: number, z: number) => number {
	const count = heights.length;
	const mean = [0, 0, 0];

	for (let i = 0; i < count; i++) {
		mean[0] += positions[i * 2] / count;
		mean[1] += positions[i * 2 + 1] / count;
		mean[2] += heights[i] / count;
	}

	let xx = 0;
	let xz = 0;
	let zz = 0;
	let xh = 0;
	let zh = 0;

	for (let i = 0; i < count; i++) {
		const x = positions[i * 2] - mean[0];
		const z = positions[i * 2 + 1] - mean[1];
		const h = heights[i] - mean[2];

		xx += x * x;
		xz += x * z;
		zz += z * z;
		xh += x * h;
		zh += z * h;
	}

	const determinant = xx * zz - xz * xz;

	if (!(determinant > 1e-6 * (xx + zz) ** 2)) {
		return () => mean[2];
	}

	const slopeX = (xh * zz - zh * xz) / determinant;
	const slopeZ = (zh * xx - xh * xz) / determinant;

	return (x, z) => mean[2] + (x - mean[0]) * slopeX + (z - mean[1]) * slopeZ;
}
