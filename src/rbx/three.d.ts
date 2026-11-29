import "three"

declare module "three" {
	interface SkinnedMesh {
		rbxMesh?: any
		rbxMeshLoading?: any
		rbxBones?: any
		rbxScaleMod?: any
		matrixNoScale?: any
		layeredMatrix?: any
		skinnedNoScale?: any
		skinnedPoseMatrix?: any
	}

	interface Skeleton {
		btr_apply?: any
	}
}
