import "three"
import type { Mesh } from "@/engine/Parser/MeshParser"

declare module "three" {
	interface SkinnedMesh {
		rbxMesh?: Mesh
		/** The mesh id being loaded, compared when it arrives. */
		rbxMeshLoading?: unknown
		rbxBones?: Bone[]
		rbxScaleMod?: Vector3
		matrixNoScale?: Matrix4
		layeredMatrix?: Matrix4
		skinnedNoScale?: Matrix4
		skinnedPoseMatrix?: Matrix4
	}

	interface Skeleton {
		btr_apply?: () => void
	}
}
