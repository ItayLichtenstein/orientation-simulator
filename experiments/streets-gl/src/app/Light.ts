import "~/app/drone/Drone"; // it repairs a blocked sessionStorage

// What makes the engine lighter. Every part can be turned off alone, to compare or when it causes trouble: for good by false
// here, or for one browser session with sessionStorage['world-heavy'] = 'corners,order' (or 'all') before the page loads
const Parts = {
	corners: true, // equal corners of houses and of the ground are kept once
	tables: true, // the lists of wall designs are read from a texture
	pictures: true, // no pictures of trees, which drone mode never shows
	order: true, // what the first picture needs is downloaded first, and heights of the ground only as far as one can see
	front: true // near houses are drawn first, so that graphics cards without tiles do not work on walls that are hidden behind them
};

export type LightPart = keyof typeof Parts;

// Workers get the list through their name (MapWorker)
export const HeavyParts: string = typeof window === 'undefined' ?
	self.name.split('|')[2] ?? '' :
	(sessionStorage.getItem('world-heavy') ?? '').replace(/[^\w,]/g, '');

export default function isLight(part: LightPart): boolean {
	return Parts[part] && !HeavyParts.split(',').some(name => name === part || name === 'all');
}
