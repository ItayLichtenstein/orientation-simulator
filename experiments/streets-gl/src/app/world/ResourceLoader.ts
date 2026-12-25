import {load} from '@loaders.gl/core';
import {GLTFLoader} from '@loaders.gl/gltf';
import isLight from "~/app/Light";
import {BasePath, DroneMode} from "~/app/drone/Drone";

export enum ResourceType {
	Image,
	GLTF
}

export type ResourceJSONTypes = "image" | "text";
export type ResourceJSON = Record<string, {url: string; type: ResourceJSONTypes}>

export interface ResourceRequest {
	url: string;
	type: ResourceType;
}

// From the air the photo covers roofs, ground and trees, and the walls and leaves are computed (tree.frag reads no picture in
// drone mode), so almost no pictures are needed
const DroneImages = ['noise', ...(isLight('pictures') ? [] : ['treeVolumeNormal', 'treeBeechDiffuse', 'treeFirDiffuse', 'treeLinden0Diffuse', 'treeLinden1Diffuse', 'treeOakDiffuse'])];

function createPlainImage(name: string): HTMLCanvasElement {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = name.startsWith('tree') && !isLight('pictures') ? 512 : 4;

	const context = canvas.getContext('2d');
	context.fillStyle = name.endsWith('Normal') ? '#8080ff' : name.endsWith('Mask') ? '#e60000' : name.endsWith('Glow') || name.startsWith('starmap') ? '#000' : '#999';
	context.fillRect(0, 0, canvas.width, canvas.height);

	return canvas;
}

export default new class ResourceLoader {
	private resources: Map<string, any> = new Map();
	private requests: Map<string, ResourceRequest> = new Map();

	public add(name: string, url: string, type: ResourceType): void {
		this.requests.set(name, {url, type});
	}

	public addFromJSON(resources: ResourceJSON): void {
		for (const [name, record] of Object.entries(resources)) {
			const type = ResourceLoader.getResourceTypeFromString(record.type);

			if (name.startsWith('aircraft')) {
				// Skip aircraft models as they are unused for now
				continue;
			}

			this.add(name, BasePath + record.url, type);
		}
	}

	public get(name: string): any {
		return this.resources.get(name);
	}

	public async load(
		{
			onFileLoad,
			onLoadedFileNameChange
		}: {
			onFileLoad: (loaded: number, total: number) => void;
			onLoadedFileNameChange: (name: string) => void;
		}
	): Promise<void> {
		let loaded = 0;
		const total = this.requests.size;

		return new Promise<void>(async resolve => {
			await Promise.all([...this.requests.entries()].map(async ([name, request]) => {
				let promise: Promise<any> = null;

				switch (request.type) {
					case ResourceType.Image: {
						promise = DroneMode && !DroneImages.includes(name) ?
							Promise.resolve(createPlainImage(name)) :
							this.loadImage(request.url);
						break;
					}
					case ResourceType.GLTF: {
						promise = this.loadGLTF(request.url);
						break;
					}
				}

				onLoadedFileNameChange(request.url);

				const r = await promise;

				this.resources.set(name, r);
				onFileLoad(++loaded, total);

				if (loaded === total) {
					onLoadedFileNameChange('');
					resolve();
				}
			}));
		});
	}

	private async loadImage(url: string): Promise<HTMLImageElement> {
		return new Promise<any>(resolve => {
			const image = new Image();

			image.crossOrigin = "anonymous";
			image.onload = (): void => {
				resolve(image);
			};

			image.src = url;
		});
	}

	private async loadGLTF(url: string): Promise<HTMLImageElement> {
		return await load(url, GLTFLoader);
	}

	private static getResourceTypeFromString(str: string): ResourceType {
		switch (str) {
			case 'image':
				return ResourceType.Image;
			case 'gltf':
				return ResourceType.GLTF;
		}

		throw new Error(`Unknown resource type: ${str}`);
	}
};
