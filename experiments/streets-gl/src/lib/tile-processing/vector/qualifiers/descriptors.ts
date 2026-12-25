import {OMBBResult} from "~/lib/tile-processing/tile3d/builders/Tile3DMultipolygon";
import Vec3 from "~/lib/math/Vec3";

type TreeType = 'genericBroadleaved' | 'genericNeedleleaved' | 'beech' | 'fir' | 'linden' | 'oak';

export interface VectorNodeDescriptor {
	type?: 'tree' | 'rock' | 'hydrant' | 'transmissionTower' | 'utilityPole' | 'artwork' | 'adColumn' | 'windTurbine' |
	'bench' | 'picnicTable' | 'busStop' | 'memorial' | 'statue' | 'sculpture';
	treeType?: TreeType;
	direction?: number;
	height?: number;
	minHeight?: number;
}

export interface VectorPolylineDescriptor {
	type: 'path' | 'fence' | 'wall' | 'powerLine' | 'waterway';
	pathType?: 'roadway' | 'footway' | 'cycleway' | 'railway' | 'tramway' | 'runway';
	wallType?: 'stone' | 'concrete' | 'hedge';
	pathMaterial?: 'asphalt' | 'concrete' | 'dirt' | 'sand' | 'gravel' | 'cobblestone' | 'wood';
	isRoadwayMarked?: boolean;
	fenceMaterial?: 'wood' | 'chainLink' | 'metal' | 'concrete';
	width?: number;
	height?: number;
	minHeight?: number;
	lanesForward?: number;
	lanesBackward?: number;
	side?: 'both' | 'left' | 'right';
}

// Corners of a roof: east and south in the tile, then the shift of this corner in the aerial photo [east, south]
export type RoofLine = [number, number, number, number][];

// A greenhouse: direction of its tunnels in degrees from north clockwise, its cover (0 = clear plastic, 1 = netting, 2 = white), then
// the lines between the tunnels, as parts of the width of the outline toward direction + 90 (0-1)
export type Greenhouse = [number, number, ...number[]];

export interface VectorAreaDescriptor {
	label?: string;
	type: 'building' | 'buildingPart' | 'asphalt' | 'roadwayIntersection' | 'pavement' | 'water' | 'farmland' |
		'grass' | 'sand' | 'rock' | 'pitch' | 'manicuredGrass' | 'helipad' | 'forest' | 'garden' | 'construction' |
		'buildingConstruction' | 'shrubbery' | 'roadwayArea';
	intersectionMaterial?: 'asphalt' | 'concrete' | 'cobblestone';
	pitchType?: 'generic' | 'football' | 'basketball' | 'tennis';
	treeType?: TreeType;
	buildingLevels?: number;
	buildingHeight?: number;
	buildingMinHeight?: number;
	buildingRoofHeight?: number;
	buildingRoofType?: 'flat' | 'hipped' | 'gabled' | 'gambrel' | 'pyramidal' | 'onion' | 'dome' | 'round' |
		'skillion' | 'mansard' | 'quadrupleSaltbox' | 'saltbox';
	buildingRoofOrientation?: 'along' | 'across';
	buildingRoofDirection?: number;
	buildingRoofAngle?: number;
	buildingFacadeMaterial?: 'plaster' | 'brick' | 'wood' | 'glass' | 'cementBlock';
	buildingFacadeColor?: number;
	buildingRoofMaterial?: 'default' | 'tiles' | 'metal' | 'concrete' | 'thatch' | 'eternit' | 'grass' | 'glass' |
		'tar';
	buildingRoofColor?: number;
	buildingWindows?: boolean;
	buildingFoundation?: boolean;
	// Typical height of the rubble, if the building was destroyed
	buildingRubble?: number;
	// Where the roof appears in the aerial photo, relative to the outline: [east, south] in Web Mercator meters
	buildingPhotoShift?: [number, number];
	// The same for every corner of the roof, where one shift is not enough
	buildingRoofLine?: RoofLine;
	buildingGreenhouse?: Greenhouse;
	ombb?: OMBBResult;
	poi?: Vec3;
}

export type VectorDescriptor = VectorNodeDescriptor | VectorAreaDescriptor | VectorPolylineDescriptor;