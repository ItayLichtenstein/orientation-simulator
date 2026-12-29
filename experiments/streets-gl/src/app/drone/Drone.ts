// "Drone mode" (?embed=1): the world runs inside another page, which moves the camera. No menus, and a light start.
// This file is also loaded inside the workers, where there is no page address.

const isPage = typeof window !== 'undefined';

// The trainer page replaces the storage when the browser blocks it (demo/src/boot.js). This frame uses the same one
for (const name of isPage && window.parent !== window ? ['localStorage', 'sessionStorage'] : []) {
	try {
		(window as any)[name].getItem('');
	} catch {
		Object.defineProperty(window, name, {value: (window.parent as any)[name]});
	}
}

const params = new URLSearchParams(isPage ? window.location.search : '');

export const DroneMode = params.get('embed') === '1';

// Which set of prepared building data to use. Workers get it through their name
export const DataSet: string = isPage ? (params.get('set') ?? '').replace(/[^\w-]/g, '') : self.name.split('|')[0];
// ?bake=<lat>,<lon>,<radius in m>;...  measures the area and saves it, instead of showing it
export const BakeAreas: string = isPage ? params.get('bake') : null;
export const IsBakeWorker: boolean = !isPage && self.name.split('|')[1] === 'bake';

// The folder this site is served from, such as "" or "/world"
export const BasePath: string = self.location.pathname.replace(/\/(js\/)?[^/]*$/, '');

export enum Thermal {
	Off = 0,
	WhiteHot = 2,
	BlackHot = 3
}

export const DroneState = {
	// No drawing while nobody looks at the picture (the trainer page decides)
	paused: false,
	// Why there is no picture: 'lost' = the browser took the graphics card away, 'blank' = everything comes out black
	problem: null as string,
	shaderErrors: 0,
	// Esri answers with a message instead of a photo: the key is wrong, or the monthly quota is over
	photoDenied: false,
	photoFailing: false, // the photos do not arrive at all
	// The sharp photos wait until the player starts (&photolater=1, the trainer's start page). Only the far ground loads before
	photoHeld: isPage && new URLSearchParams(window.location.search).get('photolater') === '1',
	// Share of the full number of pixels, in each direction. Goes down by itself on a slow computer
	pixelScale: isPage ? Number(sessionStorage.getItem('world-pixel-scale')) || 1 : 1,
	thermal: Thermal.Off as Thermal,
	// The look of the picture. The trainer page owns these (demo/src/look.js) and sends them with setSensor
	look: {
		resolution: 900, // how many pixels wide the sensor is
		contrast: 1.6,
		brightness: 0,
		sharpen: 0.55,
		blur: 0.55,
		soften: 0.7, // how wide the edges of buildings are smeared, in meters
		noise: 0.04,
		vignette: 0.18,
		saturation: 1,
		haze: 0,
		// Thermal only: how warm each material looks, 0 to 1, and how strong the differences inside it are
		roof: 0.6,
		tiles: 0.76,
		road: 0.7,
		ground: 0.5,
		wall: 0.42,
		window: 0.19,
		tree: 0.26,
		water: 0.14,
		sky: 0.12,
		detail: 1,
		shadow: 1,
		harsh: 0 // 1 = an area whose photo has a low sun and much rubble, see getThermalValue.glsl
	} as Record<string, number>,
	// The first picture of a place is on its way: whatever it does not need waits (DroneSystem.updateHurry)
	isHurry: false,
	// Where practice takes place, in world coordinates. This area loads first
	anchor: null as {x: number; z: number},
	// The ground point in the center of the picture
	lookAt: null as {x: number; z: number},
	// How many meters of ground fit in the width of the picture, at its center
	pictureWidth: 1000,
	// The ground that is in the picture, four corners in the meters of the map, a little wider than the picture
	footprint: <[number, number][]>null
};
