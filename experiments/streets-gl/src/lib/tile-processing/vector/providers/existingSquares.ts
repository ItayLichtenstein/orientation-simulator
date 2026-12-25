import {BasePath, IsBakeWorker} from "~/app/drone/Drone";

// existing.json is written together with the site: folder -> x -> all y that are there. With it, squares outside our areas are
// not asked for in vain. Without it, or when it cannot be read, every square is asked for
type ExistingSquares = Record<string, Record<string, number[]>>;

let squares: Promise<ExistingSquares | null> = null;

function getSquares(): Promise<ExistingSquares | null> {
	squares ??= fetch(`${BasePath}/existing.json`)
		.then(response => response.ok ? response.json() : null)
		.catch((): null => null);

	return squares;
}

// folder: "tiles" or "data/<set>"
export default async function mayExist(folder: string, x: number, y: number): Promise<boolean> {
	const list = IsBakeWorker ? null : (await getSquares())?.[folder];

	return !list || (list[x]?.includes(y) ?? false);
}
