import Vec2 from "~/lib/math/Vec2";
import MathUtils from "~/lib/math/MathUtils";
import Config from "~/app/Config";

// Cities whose walls follow photos of real ones (extruded.vert, extruded.frag)
export enum City {
	Unknown = 0,
	Gaza = 1,
	SouthLebanon = 2,
	Beirut = 3,
	TelAviv = 4,
	KhanYunis = 5
}

// Parts of Tel Aviv that were built alike
export enum TelAvivPart {
	OldCenter = 1, // and the north
	Housing = 2, // of the 1950-70s. 9 to 15 are housing too: with 2 the eight kinds of rows, each of one design
	Newer = 3,
	HomeTower = 4,
	OfficeTower = 5,
	OldJaffa = 6,
	Industry = 7, // with 12 floors and more: the white grids of the Azrieli towers
	SmallHouse = 8
}

// By the latitude, which is all that the Mercator scale depends on
export function getCity(mercatorScale: number): City {
	if (mercatorScale < 1.1722) return City.KhanYunis;
	if (mercatorScale < 1.175) return City.Gaza;
	if (mercatorScale > 1.1791 && mercatorScale < 1.1824) return City.TelAviv;
	if (mercatorScale < 1.187) return City.Unknown;
	if (mercatorScale < 1.199) return City.SouthLebanon;

	return City.Beirut;
}

// Floors of a wall, by its height in real meters. A whole house has 3.4 to 3.7 m to a floor
export function getFloorCount(city: City, height: number, mercatorScale: number): number {
	let floors: number;

	switch (city) {
		case City.Gaza:
		case City.KhanYunis: // as in the census, and from four floors on one row of windows less (the user's choice, 25.12)
			floors = (height - 1) / 3.7;
			if (Math.round(floors) > 3) floors -= 1;
			break;
		case City.SouthLebanon:
			floors = (height - 1.2) / 3.7;
			break;
		case City.Beirut: // a parapet, and a taller ground floor
			floors = (height - 1.9) / 3.6;
			break;
		case City.TelAviv:
			floors = height < 37.6 ? height / 4.7 : 8 + (height - 37.6) / 3.5;
			break;
		default:
			floors = (height / mercatorScale - 1) / 3.1;
	}

	return Math.min(62, Math.max(1, Math.round(floors)));
}

// The height of a floor for the shader, 0 to 7 in steps of 0.35 m. In Gaza and Khan Yunis three rows of windows and more may
// be up to 5.3 m apart. There a code over 3 with three rows also says that the house has four floors (extruded.vert, isBlock)
export function getFloorHeightCode(city: City, height: number, floorCount: number, floorHeight: number): number {
	if ((city !== City.Gaza && city !== City.KhanYunis) || floorCount < 3) {
		return Math.max(0, Math.min(7, Math.round((floorHeight - 1.9) / 0.35)));
	}

	const code = Math.max(0, Math.min(7, Math.round((floorHeight - 2.98) / 0.35)));

	if (floorCount > 3) return code;

	return Math.round((height - 1) / 3.7) > 3 ? Math.max(4, code) : Math.min(3, code);
}

export function getTelAvivPart(
	{
		nodes,
		area,
		height,
		mercatorScale,
		id,
		tileX,
		tileY
	}: {
		nodes: {x: number; y: number}[];
		area: number;
		height: number;
		mercatorScale: number;
		id: number;
		tileX: number;
		tileY: number;
	}
): TelAvivPart {
	const center = new Vec2();
	let perimeter = 0;

	nodes.forEach((node, i) => {
		const next = nodes[(i + 1) % nodes.length];
		center.x += node.x / nodes.length;
		center.y += node.y / nodes.length;
		perimeter += Math.hypot(node.x - next.x, node.y - next.y) / mercatorScale;
	});

	const realArea = area / mercatorScale / mercatorScale;
	// Inside a tile the x of a node goes north from its south edge, and the y goes east
	const {lat, lon} = MathUtils.tile2degrees(tileX + center.y / Config.TileSize, tileY + 1 - center.x / Config.TileSize);
	const floors = Math.max(1, Math.round((height / mercatorScale - 1) / 3.1));
	const random = getBuildingRandom(id);
	const isLong = perimeter * perimeter / realArea > 24;
	const ayalonLon = 34.7855 + Math.max(0, lat - 32.058) * 0.45; // the highway, east of the center
	const isCenter = (lat > 32.0575 && lon < ayalonLon) || (lat > 32.0535 && lon > 34.763 && lon < 34.776);

	if (floors > 11) {
		if (lat > 32.0733 && lat < 32.0756 && lon > 34.7905 && lon < 34.7935) return TelAvivPart.Industry; // everyone knows these three

		return Math.abs(lon - ayalonLon) < 0.007 && random < 0.68 ? TelAvivPart.OfficeTower : TelAvivPart.HomeTower;
	}

	if (lat > 32.0505 && lat < 32.056 && lon < 34.756 && floors < 6) return TelAvivPart.OldJaffa;
	if (realArea > 1200 && floors < 4) return TelAvivPart.Industry;
	// A row of housing blocks that stand together is of one design, the next row of another
	const row = TelAvivPart.Housing + [0, 7, 8, 9, 10, 11, 12, 13][Math.floor(getBuildingRandom(Math.floor(lat * 750) * 31 + Math.floor(lon * 640) * 17) * 8)];

	if (floors > 7) return !isCenter && random < 0.6 ? row : TelAvivPart.Newer;
	if (floors < 3 && realArea < 250) return TelAvivPart.SmallHouse;

	if (isCenter) {
		if (isLong && realArea > 350 && floors > 2) return row;

		return floors === 7 && random < 0.5 ? TelAvivPart.Newer : TelAvivPart.OldCenter;
	}

	const isLowHouse = floors < 4;

	if (lon < 34.758 && lat > 32.044) return isLowHouse ? TelAvivPart.SmallHouse : TelAvivPart.OldCenter;
	if (realArea > 170 || isLong) return row;

	return isLowHouse ? TelAvivPart.SmallHouse : TelAvivPart.OldCenter;
}

// 0 to 1, the same for a building at every load
export function getBuildingRandom(id: number): number {
	return (id % 9973) * 0.618034 % 1;
}
