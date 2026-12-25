import AbstractAttribute from "~/lib/renderer/abstract-renderer/AbstractAttribute";

export interface AbstractMeshParams {
	indexed?: boolean;
	indices?: Uint32Array;
	instanced?: boolean;
	instanceCount?: number;
	attributes?: AbstractAttribute[];
}

export default interface AbstractMesh {
	indexed: boolean;
	indices: Uint32Array;
	instanced: boolean;
	instanceCount: number;
	getAttribute(name: string): AbstractAttribute;
	addAttribute(attribute: AbstractAttribute): void;
	setIndices(indices: Uint32Array): void;
	draw(): void;
	drawRange(start: number, count: number): void; // a part of the vertices, of a mesh without indices or instances
	delete(): void;
}