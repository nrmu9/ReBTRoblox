import * as THREE from "three"

// instanceof narrows to Mesh<any, any>. These keep three's default type arguments.

export const isMesh = (object: THREE.Object3D): object is THREE.Mesh => object instanceof THREE.Mesh

export const isSkinnedMesh = (object: THREE.Object3D): object is THREE.SkinnedMesh =>
	object instanceof THREE.SkinnedMesh
