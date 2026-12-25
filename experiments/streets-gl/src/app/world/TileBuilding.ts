import Tile from "../objects/Tile";

export default class TileBuilding {
	public readonly id: number;
	public readonly parents: Tile[] = [];
	public holder: Tile = null;

	public constructor(id: number) {
		this.id = id;
	}

	public addParent(tile: Tile): void {
		const previousHolder = this.holder;

		this.parents.push(tile);
		this.holder = this.getPotentialHolder();

		if(previousHolder === this.holder) {
			tile.hideBuilding(this.id);
		} else if(previousHolder && previousHolder.isBuildingVisible(this.id)) {
			previousHolder.hideBuilding(this.id);
		}
	}

	public removeParent(tile: Tile): void {
		for(let i = 0; i < this.parents.length; i++) {
			if(tile === this.parents[i]) {
				this.parents.splice(i, 1);

				if(tile === this.holder && this.parents.length > 0) {
					this.holder = this.getPotentialHolder();

					if(!this.holder.isBuildingVisible(this.id)) {
						this.holder.showBuilding(this.id);
					}
				}

				if(this.parents.length === 0) {
					this.holder = null;
				}

				return;
			}
		}
	}

	// A building on the border of two tiles is in both, and looks a little different in each. Always the same one shows it,
	// whichever was loaded first: the one with the larger y, then x
	private getPotentialHolder(): Tile {
		return this.parents.reduce((a, b) => b.y > a.y || (b.y === a.y && b.x > a.x) ? b : a);
	}
}