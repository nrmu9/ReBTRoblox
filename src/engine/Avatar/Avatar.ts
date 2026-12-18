import { AccessoryEffects, collectEffects, looseEffects } from "@/engine/Avatar/Effects"
import { deferredPromise, type DeferredPromise } from "@/util/deferred"
import * as THREE from "three"
import { IS_DEV_MODE } from "@/platform/env"
import { btrLocalStorage } from "@/platform/localStorage"
import { assert, delay, hashString, must } from "@/util"
import { SETTINGS } from "@/platform/settings"
import { AssetCache } from "@/engine/AssetCache"
import { RBXAnimator } from "@/engine/Avatar/Animator"
import { RBXAvatarRigs, type RigTree } from "@/engine/Avatar/AvatarRigs"
import {
	AvatarFace,
	FaceAutoSkin,
	FaceFollower,
	faceRigOf,
	type FaceRig,
	PosedBone,
} from "@/engine/Avatar/FaceControls"
import { RBXComposites } from "@/engine/Avatar/Composites"
import {
	emissiveColor,
	fillFromPack,
	parseTexturePack,
	readSurface,
	useSurfaceEmission,
	type Surface,
} from "@/engine/Avatar/Surface"
import { AssetType, BrickColor } from "@/engine/Constants"
import { api } from "@/api"
import type { RenderError } from "@/api/endpoints/avatar"
import { fetchFile } from "@/api/files"
import { FIT_REQUEST_TIMEOUT, fitLayered, type FitFailure } from "@/engine/Avatar/layeredFit"
import { placeLayeredPart } from "@/engine/Avatar/layeredPart"
import { matchVerticesByUv } from "@/engine/Avatar/layeredMatch"
import { sampleSurface, transferSkin, type BodySurface, type SkinSource } from "@/engine/Avatar/skinTransfer"
import { AccessoryAssetTypeIds } from "@/engine/assetTypes"
import { EventEmitter } from "@/engine/EventEmitter"
import { ByteLru } from "@/engine/ByteLru"
import { imageTexture } from "@/engine/imageTexture"
import { meshPrimitive, partPrimitive, Primitive, primitiveMesh } from "@/engine/Avatar/Primitives"
import { Material, materialSurface, materialUvs } from "@/engine/Avatar/Materials"
import { decalMesh, NormalId, type PartDecal } from "@/engine/Avatar/Decals"
import { neededDefaultClothing, type DefaultClothing } from "@/engine/Avatar/defaultClothing"
import type { Mesh, MeshBone } from "@/engine/Parser/MeshParser"
import type { PoseClip } from "@/engine/Parser/AnimationParser"
import { isVector3Tuple, type CFrameTuple, type UVBox, type Vector3Tuple } from "@/engine/types"
import { MINUTE } from "@/util/time"
import { isMesh } from "@/engine/meshes"
import { getUnknown, readUnknown } from "@/util/unknown"

const APPEARANCE_RECHECK = 250
const LAYERED_FIT_KEPT_FOR = 5 * MINUTE

export const RBXAvatar = (() => {
	function getFirstLod(mesh: Mesh) {
		const [lodStart = 0, lodEnd = 0] = mesh.lods

		if (!mesh.firstLod && mesh.lods.length > 2) {
			const firstLod = (mesh.firstLod = {
				...mesh,
				faces: mesh.faces.subarray(lodStart * 3, lodEnd * 3),
				lods: mesh.lods.slice(0, 2),
			})

			let maxVertex = 0

			for (let i = firstLod.faces.length; i--;) {
				maxVertex = Math.max(maxVertex, firstLod.faces[i] ?? 0)
			}

			maxVertex += 1

			if (maxVertex < firstLod.vertices.length / 3) {
				if (firstLod.skinIndices && firstLod.skinWeights) {
					firstLod.skinIndices = firstLod.skinIndices.subarray(0, maxVertex * 4)
					firstLod.skinWeights = firstLod.skinWeights.subarray(0, maxVertex * 4)
				}

				firstLod.vertices = firstLod.vertices.subarray(0, maxVertex * 3)
				firstLod.normals = firstLod.normals.subarray(0, maxVertex * 3)
				firstLod.uvs = firstLod.uvs.subarray(0, maxVertex * 2)
			}
		}

		return mesh.firstLod ?? mesh
	}

	type PlayerType = "R6" | "R15"
	type Vec3 = [number, number, number]

	/** What the avatar reads off a model's instances. The parser sets them by Roblox's property names. */
	interface ModelInst {
		ClassName: string
		Name: string
		Children: ModelInst[]
		Tags?: string[]
		Value?: unknown
		AnimationId?: string
		Graphic?: string
		ShirtTemplate?: string
		PantsTemplate?: string
		Texture?: string
		MeshId?: string
		MeshID?: string
		TextureId?: string
		TextureID?: string
		Scale?: Vector3Tuple
		Offset?: Vector3Tuple
		VertexColor?: Vector3Tuple
		Size?: Vector3Tuple
		size?: Vector3Tuple
		InitialSize?: Vector3Tuple
		Transparency?: number
		CFrame?: CFrameTuple
		CageOrigin?: CFrameTuple
		ImportOrigin?: CFrameTuple
		ReferenceOrigin?: CFrameTuple
		AttachmentPoint?: CFrameTuple
		Grip?: CFrameTuple
		CageMeshId?: string
		ReferenceMeshId?: string
		Stiffness?: number
		Puffiness?: number
		Order?: number
		AutoSkin?: number
		Enabled?: boolean
		Color?: Vector3Tuple
		Color3uint8?: Vector3Tuple
		BrickColor?: number
		Material?: number
		/** Part.Shape. Older files spell it lowercase. */
		Shape?: number
		shape?: number
		MeshType?: number
		/** A joint's parts. */
		Part0?: ModelInst | null
		Part1?: ModelInst | null
		/** A Decal's or Texture's face (NormalId), tint, stacking and a Texture's tiling. */
		Face?: number
		Color3?: Vector3Tuple
		ZIndex?: number
		StudsPerTileU?: number
		StudsPerTileV?: number
		OffsetStudsU?: number
		OffsetStudsV?: number
		/** An R6 CharacterMesh's limb and textures. Its MeshId is an int64 too. */
		BodyPart?: number
		OverlayTextureId?: number | bigint
		BaseTextureId?: number | bigint
	}

	const PartClassNames = new Set(["Part", "MeshPart", "WedgePart", "Seat", "VehicleSeat"])
	/** What holds two parts together, once both of its parts are set. */
	const JointClassNames = new Set([
		"Weld",
		"ManualWeld",
		"Snap",
		"Glue",
		"ManualGlue",
		"Motor",
		"Motor6D",
		"Rotate",
		"RotateP",
		"RotateV",
		"VelocityMotor",
		"WeldConstraint",
	])
	/** A part's mesh instance, which a SpecialMesh can also make one of the built-in shapes. */
	const MeshClassNames = new Set(["SpecialMesh", "BlockMesh", "CylinderMesh"])

	/** The parser's instances, read as what the avatar uses of them. */
	const asModel = (model: readonly object[]) => model as readonly ModelInst[]

	const scaleTypeOf = (inst: ModelInst) => {
		const value = inst.Children.find((x) => x.Name === "AvatarPartScaleType")?.Value
		return typeof value === "string" ? value : null
	}

	/** The part and every part that joints in the model hold to it, through any others. */
	const jointedTo = (part: ModelInst, model: ModelInst) => {
		const links = new Map<ModelInst, ModelInst[]>()
		const link = (from: ModelInst, to: ModelInst) => links.set(from, [...(links.get(from) ?? []), to])

		const findJoints = (inst: ModelInst) => {
			if (JointClassNames.has(inst.ClassName) && inst.Part0 && inst.Part1 && inst.Enabled !== false) {
				link(inst.Part0, inst.Part1)
				link(inst.Part1, inst.Part0)
			}

			inst.Children.forEach(findJoints)
		}

		findJoints(model)

		const jointed = new Set([part])
		for (const from of jointed) {
			for (const to of links.get(from) ?? []) {
				jointed.add(to)
			}
		}

		return jointed
	}

	interface WrapTarget {
		cageMeshId: string
		cageOrigin: THREE.Matrix4
		importOrigin: THREE.Matrix4
		stiffness: number
	}

	interface WrapLayer {
		cageMeshId: string
		cageOrigin: THREE.Matrix4
		importOrigin: THREE.Matrix4
		refMeshId: string
		refOrigin: THREE.Matrix4
		puffiness: number
		order: number
		autoSkin: number
	}

	/** The PBR maps of a SurfaceAppearance, set by loadSurface. */
	interface SurfaceMaps {
		pbrEnabled?: boolean
		pbrAlphaMode?: number
		surfaceColor?: Vec3
		emission?: Surface["emission"]
		emissionMaskId?: string | null
		colorMapId?: string | null
		normalMapId?: string | null
		roughnessMapId?: string | null
		metalnessMapId?: string | null
	}

	interface PartAttachment {
		target: string
		cframe: THREE.Matrix4
		part: string
		scaleType: string | null
	}

	/** A body part as an asset gives it, or the rig's default, which has only the mesh and wrap. */
	interface BodyPart extends SurfaceMaps {
		asset?: AvatarAsset
		attachments?: PartAttachment[]
		target?: string
		meshId?: string | null | undefined
		texId?: string | null
		baseTexId?: string | null
		disableFace?: boolean
		projectedFace?: boolean | undefined
		scale?: Vec3
		size?: Vec3
		scaleType?: string | null
		opacity?: number
		wrapTarget?: WrapTarget | undefined
		/** For each attachment under bones, the bones above it as one CFrame from the part. A dynamic head's face attachments are like this. */
		attachmentBones?: Record<string, THREE.Matrix4>
	}

	type AssetBodyPart = BodyPart & { asset: AvatarAsset; attachments: PartAttachment[]; target: string }

	interface Clothing {
		asset: AvatarAsset
		target: string
		texId: string | null
	}

	/** A mesh's own bone, posed like the rig's joint of the same name. */
	class SkinBone extends PosedBone {
		constructor(
			name: string | undefined,
			readonly cframe: THREE.Matrix4,
			public weightCount: number,
		) {
			super()
			this.name = name ?? ""
		}
	}

	/** A skeleton over bones the avatar poses itself. three only uploads them when asked. */
	class RigSkeleton extends THREE.Skeleton {
		override update() {}

		apply() {
			super.update()
		}
	}

	/** The body's surface for AutoSkin clothing to take skin from, its bones named as the rig's joints. */
	interface BodySkinSources {
		names: string[]
		surface: BodySurface
	}

	interface Layered {
		wrapTarget?: WrapTarget | undefined
		wrapLayer?: WrapLayer | undefined
		initialScale?: THREE.Vector3 | undefined
	}

	/** Where a part or accessory sits, worked out each frame. */
	interface Posed {
		readonly rbxScaleMod: THREE.Vector3
		readonly layeredMatrix: THREE.Matrix4
		readonly matrixNoScale: THREE.Matrix4
		readonly skinnedNoScale: THREE.Matrix4
		readonly skinnedPoseMatrix: THREE.Matrix4
	}

	/**
	 * A body part or accessory. Roblox moves rigid ones by their bone instead of skinning them,
	 * so those turn three's skinning off and keep their geometry's bounds.
	 */
	class RigMesh
		extends THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
		implements Posed
	{
		/** three leaves it unset until a skeleton is bound. */
		declare skeleton: RigSkeleton
		declare rbxBodypart?: BodyPart
		declare rbxBones?: SkinBone[]
		declare rbxLayered?: Layered
		declare rbxMesh?: Mesh
		declare rbxMeshLoading?: string

		readonly rbxScaleMod = new THREE.Vector3(1, 1, 1)
		readonly layeredMatrix = new THREE.Matrix4()
		readonly matrixNoScale = new THREE.Matrix4()
		readonly skinnedNoScale = new THREE.Matrix4()
		readonly skinnedPoseMatrix = new THREE.Matrix4()

		constructor(material: THREE.MeshStandardMaterial) {
			super(undefined, material)
			this.skinned = false
			this.bindMode = "detached"
			this.matrixAutoUpdate = false
			this.frustumCulled = false
			this.castShadow = true
		}

		/** three types isSkinnedMesh as always true, but its renderer and bounds read it. */
		get skinned(): boolean {
			return this.isSkinnedMesh
		}

		set skinned(on: boolean) {
			Object.assign(this, { isSkinnedMesh: on })
		}

		/** three types the bounds as always set, but reads null as not yet computed. */
		clearBounds() {
			Object.assign(this, { boundingBox: null, boundingSphere: null })
		}

		/** Over bones the avatar poses itself. */
		bindBones(bones: PosedBone[]) {
			this.skeleton?.dispose()
			this.bind(
				new RigSkeleton(
					bones,
					bones.map((x) => x.inverse),
				),
				new THREE.Matrix4(),
			)
		}

		unbindBones() {
			this.skeleton?.dispose()
			Reflect.deleteProperty(this, "skeleton")
		}

		// three computes SkinnedMesh bounds from skin data even when off. Rigid parts have none.
		override computeBoundingBox() {
			if (!this.geometry.getAttribute("position")) {
				this.boundingBox = (this.boundingBox ?? new THREE.Box3()).makeEmpty()
				return
			}

			if (this.skinned) {
				super.computeBoundingBox()
				return
			}

			const geometry = this.geometry
			if (!geometry.boundingBox) {
				geometry.computeBoundingBox()
			}
			this.boundingBox = (this.boundingBox ?? new THREE.Box3()).copy(
				must(geometry.boundingBox, "geometry bounds"),
			)
		}

		override computeBoundingSphere() {
			// A mesh whose file failed or hasn't come has no positions, which three's skinned bounds read regardless.
			if (!this.geometry.getAttribute("position")) {
				this.boundingSphere = (this.boundingSphere ?? new THREE.Sphere()).makeEmpty()
				return
			}

			if (this.skinned) {
				super.computeBoundingSphere()
				return
			}

			const geometry = this.geometry
			if (!geometry.boundingSphere) {
				geometry.computeBoundingSphere()
			}
			this.boundingSphere = (this.boundingSphere ?? new THREE.Sphere()).copy(
				must(geometry.boundingSphere, "geometry bounds"),
			)
		}
	}

	/** What a rig part carries besides its pose. */
	interface PartState {
		rbxBodypart: BodyPart
		rbxDefaultBodypart: BodyPart
		rbxMeshId?: string | null | undefined
		rbxOrigSize: Vector3Tuple
		rbxScale: Vector3Tuple
		rbxScaleType?: string | null | undefined
		rbxSize: Vector3Tuple
	}

	class PartMesh extends RigMesh implements PartState {
		declare rbxBodypart: BodyPart
		declare rbxDefaultBodypart: BodyPart
		declare rbxMeshId?: string | null | undefined
		declare rbxOrigSize: Vector3Tuple
		declare rbxScale: Vector3Tuple
		declare rbxScaleType?: string | null | undefined
		declare rbxSize: Vector3Tuple
	}

	/** HumanoidRootPart, which has no mesh. */
	class RootPart extends THREE.Group implements PartState, Posed {
		declare rbxBodypart: BodyPart
		declare rbxDefaultBodypart: BodyPart
		declare rbxMeshId?: string | null | undefined
		declare rbxOrigSize: Vector3Tuple
		declare rbxScale: Vector3Tuple
		declare rbxScaleType?: string | null | undefined
		declare rbxSize: Vector3Tuple
		declare readonly isMesh?: undefined
		declare rbxBones?: undefined
		declare rbxLayered?: undefined
		declare rbxMesh?: undefined
		declare rbxMeshLoading?: undefined

		readonly rbxScaleMod = new THREE.Vector3(1, 1, 1)
		readonly layeredMatrix = new THREE.Matrix4()
		readonly matrixNoScale = new THREE.Matrix4()
		readonly skinnedNoScale = new THREE.Matrix4()
		readonly skinnedPoseMatrix = new THREE.Matrix4()

		constructor() {
			super()
			this.matrixAutoUpdate = false
		}
	}

	type RigPart = PartMesh | RootPart

	/** One Motor6D. */
	type RigJoint = {
		origC0: THREE.Matrix4
		origC1: THREE.Matrix4
		C0: THREE.Matrix4
		C1Inverse: THREE.Matrix4
		bakedC0: THREE.Matrix4
		bakedC1Inverse: THREE.Matrix4
		transform: THREE.Matrix4
		layeredMatrix: THREE.Matrix4
		matrixNoScale: THREE.Matrix4
		skinnedNoScale: THREE.Matrix4
		skinnedPoseMatrix: THREE.Matrix4
		parent: RigJoint | undefined
		name: string
		part0: RigPart
		part1: RigPart
	}

	/** Positioned relative to the part that owns it. */
	type RigAttachment = {
		origCFrame: THREE.Matrix4
		cframe: THREE.Matrix4
		bakedCFrame: THREE.Matrix4
		parent: RigPart
		name: string
	}

	/** An accessory as its asset gives it, and once worn, its mesh and where it sits. */
	interface Accessory extends SurfaceMaps {
		asset: AvatarAsset
		attachments: { name: string; cframe: THREE.Matrix4 }[]
		baseColor: Vec3
		opacity: number
		effects: ReturnType<typeof collectEffects>
		neon: boolean
		/** The part's Material, when no texture of its own covers it. */
		material?: Material
		legacyHatCFrame: THREE.Matrix4
		/** The part's own size, which Roblox frames its pictures by. */
		size: Vec3 | null
		/** A tool's part: where it sits from the right hand's grip. */
		grip?: THREE.Matrix4
		/** The same by the handle's RightGripAttachment, which R15 holds by when there is one. */
		attachmentGrip?: THREE.Matrix4 | undefined
		/** The tool's ThumbnailPose, how R15 holds it in Roblox's 2D pictures. */
		thumbnailPose?: PoseClip | null
		/** A tool's part that no joint holds to its Handle. It keeps its saved CFrame and Size while the Handle goes to the hand. */
		saved?: { cframe: THREE.Matrix4; size: Vec3 }
		scaleType: string | null
		scale?: Vec3 | null
		meshId?: string | null
		/** A part with no mesh file, shown as its built-in shape. */
		primitive?: Primitive
		/** The shape's Decals and Textures, from the lowest ZIndex up. */
		decals?: PartDecal[]
		texId?: string | null
		wrapLayer?: WrapLayer
		vertexColor?: Vec3 | null
		offset?: Vec3 | null
		bakedCFrame: THREE.Matrix4
		obj?: RigMesh
		parent?: RigPart | null
		attachment?: RigAttachment | null | undefined
		effectsRuntime?: AccessoryEffects | null
		faceFollower?: FaceFollower | null
		faceAutoSkin?: FaceAutoSkin | null
		/** An AutoSkin accessory whose mesh keeps its own skin, as EnabledPreserve does when it has one. */
		ownSkin?: boolean
	}

	type WornAccessory = Accessory & { obj: RigMesh }

	const isToolPart = (acc: Accessory) => !!(acc.grip ?? acc.saved)

	const isWorn = (acc: Accessory): acc is WornAccessory => !!acc.obj

	const TEXTURE_SLOTS = [
		"map",
		"normalMap",
		"roughnessMap",
		"metalnessMap",
		"emissiveMap",
		"alphaMap",
	] as const

	const disposeMaterial = (material: THREE.Material) => {
		for (const slot of TEXTURE_SLOTS) {
			const texture = getUnknown(material, slot)

			if (texture instanceof THREE.Texture && !readUnknown(texture.userData, "shared")) {
				texture.dispose()
			}
		}

		material.dispose()
	}

	const disposeObject = (root: THREE.Object3D) => {
		root.traverse((obj) => {
			const geometry = getUnknown(obj, "geometry")
			const skeleton = getUnknown(obj, "skeleton")

			if (geometry instanceof THREE.BufferGeometry) {
				geometry.dispose()
			}

			if (skeleton instanceof THREE.Skeleton) {
				skeleton.dispose()
			}

			for (const material of [getUnknown(obj, "material") ?? []].flat()) {
				if (material instanceof THREE.Material) {
					disposeMaterial(material)
				}
			}
		})
	}

	const isFaceMakeup = (acc: Accessory) =>
		acc.asset.assetTypeId === AssetType.EyebrowAccessory ||
		acc.asset.assetTypeId === AssetType.EyelashAccessory

	/** AutoSkin clothing that takes its skin from the body. Brows and lashes follow the face instead. */
	const takesBodySkin = (acc: Accessory) => !!acc.wrapLayer?.autoSkin && !acc.ownSkin && !isFaceMakeup(acc)

	/** AutoSkin clothing that is rigid until a layered fit gives it the body's skin. */
	const breaksWhenAnimated = (acc: Accessory) => takesBodySkin(acc) && !acc.obj?.rbxBones

	const AutoSkinEnabledPreserve = 1

	/** Roblox makes AutoSkin skin only where a mesh has none, unless the accessory overrides it. */
	const keepsOwnSkin = (acc: Accessory, mesh: Mesh) =>
		acc.wrapLayer?.autoSkin === AutoSkinEnabledPreserve && !!mesh.bones?.length && !isFaceMakeup(acc)

	/** Roblox always wraps brows and lashes to the head. Unwrapped they sit inside it or over the eyes, so they wait for the fit. */
	const hideUnfittedFace = (acc: Accessory, obj: MeshTarget) => {
		if (acc.wrapLayer && isFaceMakeup(acc)) {
			obj.visible = false
		}
	}

	/** Clothing that can reach down the right arm, the only limb the tool hold moves. */
	const ArmCoveringAssetTypes: ReadonlySet<number> = new Set([
		AssetType.TShirtAccessory,
		AssetType.ShirtAccessory,
		AssetType.JacketAccessory,
		AssetType.SweaterAccessory,
		AssetType.DressSkirtAccessory,
		AssetType.ShoulderAccessory,
	])

	const coversRightArm = (acc: Accessory) => ArmCoveringAssetTypes.has(acc.asset.assetTypeId)

	/** AutoSkin clothing skinned from the body it was fitted to, its bones the rig's joints. */
	function applyBodySkin(obj: RigMesh, sources: BodySkinSources) {
		const position = obj.geometry.getAttribute("position")
		if (!position) {
			return
		}

		const positions = new Float32Array(position.count * 3)
		const point = new THREE.Vector3()

		for (let i = 0; i < position.count; i++) {
			point
				.fromBufferAttribute(position, i)
				.applyMatrix4(obj.layeredMatrix)
				.toArray(positions, i * 3)
		}

		const skin = transferSkin(positions, sources.surface, sources.names.length)

		// Only the bones the clothing uses, renumbered.
		const used = new Map<number, number>()
		const bones: SkinBone[] = []

		for (let i = 0; i < skin.skinIndices.length; i++) {
			if ((skin.skinWeights[i] ?? 0) <= 0) {
				skin.skinIndices[i] = 0
				continue
			}

			const index = skin.skinIndices[i] ?? 0
			let local = used.get(index)

			if (local === undefined) {
				local = bones.length
				used.set(index, local)
				bones.push(new SkinBone(sources.names[index], new THREE.Matrix4(), 0))
			}

			skin.skinIndices[i] = local
			must(bones[local], "bone").weightCount += 1
		}

		if (bones.length === 0) {
			return
		}

		obj.skinned = true
		obj.rbxBones = bones

		obj.geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skin.skinIndices, 4))
		obj.geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skin.skinWeights, 4))
		obj.bindBones(bones)
	}

	/** A rig part, an accessory, or a composite's plain mesh. */
	type MeshTarget = Pick<THREE.Mesh, "geometry" | "visible"> & { rbxLayered?: Layered }

	function applyMesh(obj: MeshTarget, mesh: Mesh) {
		const geom = obj.geometry

		if (obj instanceof RigMesh) {
			const rig = obj
			rig.unbindBones()

			if (mesh.bones && mesh.skinIndices && mesh.skinWeights) {
				const bones: SkinBone[] = []

				rig.skinned = true
				rig.rbxBones = bones

				geom.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(mesh.skinIndices, 4))
				geom.setAttribute("skinWeight", new THREE.Float32BufferAttribute(mesh.skinWeights, 4))

				const boneCount: Record<string, number> = {}

				for (let i = 0; i < mesh.skinIndices.length; i++) {
					if ((mesh.skinWeights[i] ?? 0) > 0) {
						const boneIndex = mesh.skinIndices[i] ?? 0
						boneCount[boneIndex] = (boneCount[boneIndex] ?? 0) + 1
					}
				}

				for (const [i, meshBone] of Object.entries(mesh.bones)) {
					bones.push(
						new SkinBone(
							meshBone.name,
							CFrameToMatrix4(...must(meshBone.cframe, "bone cframe")),
							boneCount[i] ?? 0,
						),
					)
				}

				rig.bindBones(bones)
			} else {
				rig.skinned = false
				delete rig.rbxBones

				geom.deleteAttribute("skinIndex")
				geom.deleteAttribute("skinWeight")
			}
		}

		delete obj.rbxLayered

		geom.setAttribute("position", new THREE.BufferAttribute(mesh.vertices, 3))
		geom.setAttribute("normal", new THREE.BufferAttribute(mesh.normals, 3))
		geom.setAttribute("uv", new THREE.BufferAttribute(mesh.uvs, 2))
		geom.setIndex(new THREE.BufferAttribute(mesh.faces, 1))

		// Geometry is swapped in place, so any cached bounds are stale from here.
		geom.boundingBox = null
		geom.boundingSphere = null

		// Only on SkinnedMesh: on a plain Mesh, three takes the skinned branch and throws.
		if (obj instanceof RigMesh) {
			obj.clearBounds()
		}

		obj.visible = true
	}

	function clearGeometry(obj: RigMesh) {
		const geom = obj.geometry

		obj.unbindBones()
		obj.skinned = false
		delete obj.rbxBones

		geom.deleteAttribute("skinIndex")
		geom.deleteAttribute("skinWeight")

		delete obj.rbxLayered

		geom.deleteAttribute("position")
		geom.deleteAttribute("normal")
		geom.deleteAttribute("uv")
		geom.setIndex(null)

		obj.visible = false
	}

	/** A layered accessory as the render shaped it, skinned and mapped like the nearest vertex of its own mesh once both are centred. */
	function applyRenderedShape(obj: RigMesh, mesh: Mesh, group: ObjGroup, transform: THREE.Matrix4) {
		applyMesh(obj, mesh)

		const count = group.vertices.length / 3
		const vertices = new Float32Array(count * 3)
		const normals = new Float32Array(count * 3)
		const normalMatrix = new THREE.Matrix3().setFromMatrix4(transform)
		const point = new THREE.Vector3()

		for (let i = 0; i < count; i++) {
			point
				.fromArray(group.vertices, i * 3)
				.applyMatrix4(transform)
				.toArray(vertices, i * 3)
			point
				.fromArray(group.normals, i * 3)
				.applyMatrix3(normalMatrix)
				.toArray(normals, i * 3)
		}

		const centreOf = (positions: ArrayLike<number>) => {
			const centre = new THREE.Vector3()
			for (let i = 0; i < positions.length; i += 3) {
				centre.x += positions[i] ?? 0
				centre.y += positions[i + 1] ?? 0
				centre.z += positions[i + 2] ?? 0
			}
			return centre.divideScalar(Math.max(1, positions.length / 3))
		}

		const shift = centreOf(mesh.vertices).sub(centreOf(vertices))
		const uvs = new Float32Array(count * 2)
		const skinIndices = new Uint16Array(count * 4)
		const skinWeights = new Float32Array(count * 4)

		for (let i = 0; i < count; i++) {
			point.fromArray(vertices, i * 3).add(shift)

			let nearest = 0
			let nearestDistance = Infinity

			for (let j = 0; j < mesh.vertices.length / 3; j++) {
				const dx = (mesh.vertices[j * 3] ?? 0) - point.x
				const dy = (mesh.vertices[j * 3 + 1] ?? 0) - point.y
				const dz = (mesh.vertices[j * 3 + 2] ?? 0) - point.z
				const distance = dx * dx + dy * dy + dz * dz

				if (distance < nearestDistance) {
					nearestDistance = distance
					nearest = j
				}
			}

			uvs.set(mesh.uvs.subarray(nearest * 2, nearest * 2 + 2), i * 2)

			if (mesh.skinIndices && mesh.skinWeights) {
				skinIndices.set(mesh.skinIndices.subarray(nearest * 4, nearest * 4 + 4), i * 4)
				skinWeights.set(mesh.skinWeights.subarray(nearest * 4, nearest * 4 + 4), i * 4)
			}
		}

		const geom = obj.geometry
		geom.setAttribute("position", new THREE.BufferAttribute(vertices, 3))
		geom.setAttribute("normal", new THREE.BufferAttribute(normals, 3))
		geom.setAttribute("uv", new THREE.BufferAttribute(uvs, 2))
		geom.setIndex(new THREE.BufferAttribute(Uint32Array.from(group.faces), 1))

		if (obj.skinned) {
			geom.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndices, 4))
			geom.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeights, 4))
		}
	}

	/** Moves a mesh's skin onto the render's reordered vertices, matching them by uv. */
	function reorderSkin(obj: RigMesh, mesh: Mesh, uvs: ArrayLike<number>) {
		const key = (list: ArrayLike<number>, i: number) =>
			`${(list[i * 2] ?? 0).toFixed(4)},${(list[i * 2 + 1] ?? 0).toFixed(4)}`
		const byUv = new Map<string, number>()

		for (let i = 0; i < mesh.uvs.length / 2; i++) {
			byUv.set(key(mesh.uvs, i), i)
		}

		const count = uvs.length / 2
		const skinIndices = new Uint16Array(count * 4)
		const skinWeights = new Float32Array(count * 4)

		for (let i = 0; i < count; i++) {
			const from = byUv.get(key(uvs, i)) ?? i
			skinIndices.set(must(mesh.skinIndices, "skin").subarray(from * 4, from * 4 + 4), i * 4)
			skinWeights.set(must(mesh.skinWeights, "skin").subarray(from * 4, from * 4 + 4), i * 4)
		}

		obj.geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndices, 4))
		obj.geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeights, 4))
	}

	function CFrameToMatrix4(...cf: CFrameTuple) {
		const [x, y, z, r00, r01, r02, r10, r11, r12, r20, r21, r22] = cf
		return new THREE.Matrix4().fromArray([
			r00,
			r10,
			r20,
			0,
			r01,
			r11,
			r21,
			0,
			r02,
			r12,
			r22,
			0,
			x,
			y,
			z,
			1,
		])
	}

	/** An origin CFrame, which older wraps leave out. */
	const originOf = (cframe: CFrameTuple | undefined) =>
		cframe ? CFrameToMatrix4(...cframe) : new THREE.Matrix4()

	/** A Keyframe as a clip that poses each joint as Roblox's thumbnails do: by every Pose, whatever its Weight. */
	const keyframeClip = (keyframe: ModelInst): PoseClip => {
		const clip: PoseClip = { priority: 0, loop: false, length: 0, keyframes: {}, authoredHipHeight: null }
		const quat = new THREE.Quaternion()

		const addPoses = (parent: ModelInst) => {
			for (const pose of parent.Children) {
				if (pose.ClassName !== "Pose") {
					continue
				}

				// A top-level Pose names only the part its children's joints hang from.
				if (parent.ClassName === "Pose" && pose.CFrame) {
					quat.setFromRotationMatrix(CFrameToMatrix4(...pose.CFrame))
					clip.keyframes[`${parent.Name}.${pose.Name}`] = [
						{
							time: 0,
							pos: [pose.CFrame[0], pose.CFrame[1], pose.CFrame[2]],
							rot: [quat.x, quat.y, quat.z, quat.w],
							easingdir: undefined,
							easingstyle: undefined,
						},
					]
				}

				addPoses(pose)
			}
		}

		addPoses(keyframe)
		return clip
	}

	const scalePosition = (matrix: THREE.Matrix4, scale: THREE.Vector3) => {
		const elements = matrix.elements
		elements[12] *= scale.x
		elements[13] *= scale.y
		elements[14] *= scale.z
		return matrix
	}

	const corner = new THREE.Vector3()

	const expandByPartBox = (box: THREE.Box3, matrix: THREE.Matrix4, size: Vector3Tuple) => {
		for (let i = 0; i < 8; i++) {
			corner.set(
				(i & 1 ? 0.5 : -0.5) * size[0],
				(i & 2 ? 0.5 : -0.5) * size[1],
				(i & 4 ? 0.5 : -0.5) * size[2],
			)
			box.expandByPoint(corner.applyMatrix4(matrix))
		}
	}

	const solidImages = new Map<string, HTMLImageElement>()

	function solidColorImage(hex: string) {
		let img = solidImages.get(hex)

		if (!img) {
			const rgb = parseInt(hex.slice(1), 16)
			img = createImage(solidColorDataURL((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255))
			solidImages.set(hex, img)
		}

		return img
	}

	function solidColorDataURL(r: number, g: number, b: number) {
		return `data:image/gif;base64,R0lGODlhAQABAPAA${btoa(String.fromCharCode(0, r, g, b, 255, 255))}/yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==`
	}

	function createImage(src: string) {
		const img = new Image()
		img.src = src
		img.crossOrigin = "anonymous"

		return Object.assign(img, { updateListeners: [] })
	}

	// Up to this many pixels a side, as finer than that never shows in the preview.
	const MAX_TEXTURE_SIZE = 1024

	/** A power of two near the image's own size, so a detailed texture isn't blurred. */
	function textureSize(img: HTMLImageElement) {
		const side = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height, 1)
		return Math.min(MAX_TEXTURE_SIZE, Math.max(256, 2 ** Math.ceil(Math.log2(side))))
	}

	const srgb = (rgb: Readonly<Vec3>, out = new THREE.Color()) =>
		out.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace)

	function createTexture(img: HTMLImageElement) {
		const texture = imageTexture(img)
		texture.minFilter = THREE.LinearFilter
		texture.wrapS = THREE.RepeatWrapping
		texture.wrapT = THREE.RepeatWrapping

		return texture
	}

	/** A Decal or Texture over its face of a part's shape, shown once its image loads. */
	function createDecal(shape: Mesh, size: Vector3Tuple, decal: PartDecal) {
		const material = new THREE.MeshStandardMaterial({
			color: srgb(decal.color),
			opacity: decal.opacity,
			transparent: true,
			depthWrite: false,
			// Drawn over the face it lies on.
			polygonOffset: true,
			polygonOffsetFactor: -1,
			polygonOffsetUnits: -1,
			visible: false,
		})

		const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material)
		applyMesh(mesh, decalMesh(shape, size, decal))

		AssetCache.loadImage(true, decal.texId, (img: HTMLImageElement | null) => {
			if (!img) {
				return
			}

			material.map = createTexture(img)
			material.map.colorSpace = THREE.SRGBColorSpace
			material.visible = true
			material.needsUpdate = true
		})

		return mesh
	}

	type DrawFn = (ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => void
	type SourceValue = HTMLImageElement | string | DrawFn | null

	/** One layer of a MergeTexture: a source, or one of the composites. */
	interface MergeLayer {
		drawImage(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement): void
		onUpdate(listener: (layer: MergeLayer) => void): void
		removeOnUpdate?(listener: (layer: MergeLayer) => void): void
	}

	class MergeSource {
		declare _value: SourceValue
		declare listeners: ((source: MergeSource) => void)[]
		/** Shown when nothing is worn in the slot. */
		declare defaultImage?: string | undefined
		/** The texture asked for last, so a load for an older one is dropped. */
		declare rbxTexId?: string

		static fromRGB(r: number, g: number, b: number) {
			return new MergeSource().setRGB(r, g, b)
		}

		static fromHex(hex: string) {
			return new MergeSource().setHex(hex)
		}

		constructor(value?: SourceValue) {
			this._value = value || null
			this.listeners = []
		}

		getImage() {
			if (this._value instanceof Image) {
				return this._value
			} else if (typeof this._value === "string") {
				return solidColorImage(this._value)
			}

			return emptyImage
		}

		drawImage(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) {
			if (this._value instanceof Image) {
				ctx.drawImage(
					this._value,
					0,
					0,
					this._value.width,
					this._value.height,
					0,
					0,
					canvas.width,
					canvas.height,
				)
			} else if (typeof this._value === "function") {
				this._value(ctx, canvas)
			} else if (typeof this._value === "string") {
				ctx.fillStyle = this._value
				ctx.fillRect(0, 0, canvas.width, canvas.height)
			}
		}

		getValue() {
			return this._value
		}

		setValue(value: SourceValue) {
			if (this._value !== (value || null)) {
				this._value = value || null
				this.update()
			}

			return this
		}

		setHex(hex: string) {
			return this.setValue(hex[0] !== "#" ? "#" + hex : hex)
		}
		setRGB(r: number, g: number, b: number) {
			return this.setValue("#" + srgb([r, g, b]).getHexString())
		}
		setImage(img: HTMLImageElement | null) {
			return this.setValue(img)
		}

		toTexture() {
			return createTexture(this.getImage())
		}

		update() {
			for (const listener of this.listeners) {
				listener(this)
			}
		}

		onUpdate(listener: (source: MergeSource) => void) {
			this.listeners.push(listener)
		}

		removeOnUpdate(listener: (source: MergeSource) => void) {
			const index = this.listeners.indexOf(listener)

			if (index !== -1) {
				this.listeners.splice(index, 1)
			}
		}
	}

	interface MergeEntry {
		source: MergeLayer
		dirty: boolean
		enabled: boolean
	}

	class MergeTexture extends THREE.Texture {
		declare canvas: HTMLCanvasElement
		declare context: CanvasRenderingContext2D
		declare stack: MergeEntry[]
		declare sourceListener: (source: MergeLayer) => void
		declare btrNeedsUpdate: boolean

		constructor(width: number, height: number, ...sources: (MergeLayer | HTMLImageElement)[]) {
			const canvas = document.createElement("canvas")
			canvas.width = width
			canvas.height = height

			super(canvas)

			this.colorSpace = THREE.SRGBColorSpace
			this.minFilter = THREE.LinearFilter
			this.wrapS = THREE.RepeatWrapping
			this.wrapT = THREE.RepeatWrapping

			this.canvas = canvas
			this.context = must(canvas.getContext("2d"), "merge canvas")
			this.stack = []

			this.sourceListener = (source) => {
				for (const entry of this.stack) {
					if (entry.source === source) {
						entry.dirty = true
						this.requestUpdate()
					}
				}
			}

			for (const item of sources) {
				const source = item instanceof Image ? new MergeSource(item) : item

				this.stack.push({ source: source, dirty: true, enabled: true })
				source.onUpdate(this.sourceListener)
			}

			this.requestUpdate()
		}

		setSourceEnabled(index: number, isEnabled: boolean) {
			const entry = must(this.stack[index], "merge layer")

			if (entry.enabled !== isEnabled) {
				entry.enabled = isEnabled
				entry.dirty = true
				this.requestUpdate()
			}
		}

		requestUpdate() {
			this.btrNeedsUpdate = true
		}

		update() {
			this.btrNeedsUpdate = false

			if (!this.stack.some((x) => x.dirty)) {
				return
			}

			this.context.clearRect(0, 0, this.canvas.width, this.canvas.height)

			for (const entry of this.stack) {
				entry.dirty = false

				if (entry.enabled) {
					entry.source.drawImage(this.context, this.canvas)
				}
			}

			this.needsUpdate = true
		}

		override dispose() {
			for (const entry of this.stack) {
				entry.source.removeOnUpdate?.(this.sourceListener)
			}

			super.dispose()
		}
	}

	/** A face decal on a MeshPart head is projected onto its front, not laid out by its uvs. */
	class ProjectedDecal implements MergeLayer {
		declare source: MergeSource
		declare listeners: ((layer: MergeLayer) => void)[]
		declare mesh: Mesh | null
		declare scene: THREE.Scene
		declare camera: THREE.OrthographicCamera
		declare decal: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
		/** Texel offsets of the copies that pad the decal past its uv islands. */
		declare padding: [THREE.Mesh, number, number][]
		declare sourceListener: () => void

		constructor(source: MergeSource) {
			this.source = source
			this.listeners = []
			this.mesh = null
			this.sourceListener = () => this.update()

			this.scene = new THREE.Scene()
			this.camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1)
			this.decal = new THREE.Mesh(
				new THREE.BufferGeometry(),
				new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide }),
			)
			this.decal.frustumCulled = false
			this.scene.add(this.decal)

			// Texels no triangle covers showed skin through the smile. Island edges and the default head's mouth slit are such texels.
			// Nudged copies pad them.
			const directions: [number, number][] = [
				[1, 0],
				[-1, 0],
				[0, 1],
				[0, -1],
				[1, 1],
				[-1, 1],
				[1, -1],
				[-1, -1],
			]
			const offsets = [1, 2, 3].flatMap((ring) =>
				directions.map(([x, y]) => [x * ring, y * ring] as const),
			)

			this.padding = offsets.map(([x, y], index) => {
				const copy = new THREE.Mesh(this.decal.geometry, this.decal.material)
				copy.frustumCulled = false
				// Nearer copies draw first and win the depth test, so no texel blends twice.
				copy.renderOrder = index + 1
				copy.position.z = -(index + 1) / (offsets.length + 1)
				this.scene.add(copy)
				return [copy, x, y]
			})

			source.onUpdate(this.sourceListener)
		}

		dispose() {
			this.source.removeOnUpdate(this.sourceListener)
			this.listeners = []
			this.decal.geometry.dispose()
			this.decal.material.map?.dispose()
			this.decal.material.dispose()
		}

		setMesh(mesh: Mesh | null) {
			if (this.mesh === mesh) {
				return
			}
			this.mesh = mesh

			if (mesh) {
				const { vertices, normals, uvs, faces } = mesh
				const box = new THREE.Box3()

				for (const index of faces) {
					box.expandByPoint(tempVector.fromArray(vertices, index * 3))
				}

				const width = box.max.x - box.min.x || 1
				const height = box.max.y - box.min.y || 1
				const positions: number[] = []
				const decalUvs: number[] = []

				for (let i = 0; i + 2 < faces.length; i += 3) {
					const corners = [faces[i] ?? 0, faces[i + 1] ?? 0, faces[i + 2] ?? 0]

					if (corners.reduce((sum, index) => sum + (normals[index * 3 + 2] ?? 0), 0) >= 0) {
						continue
					}

					for (const index of corners) {
						positions.push(uvs[index * 2] ?? 0, uvs[index * 2 + 1] ?? 0, 0)
						decalUvs.push(
							(box.max.x - (vertices[index * 3] ?? 0)) / width,
							((vertices[index * 3 + 1] ?? 0) - box.min.y) / height,
						)
					}
				}

				const geometry = this.decal.geometry
				geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
				geometry.setAttribute("uv", new THREE.Float32BufferAttribute(decalUvs, 2))
			}

			this.update()
		}

		drawImage(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) {
			const image = this.source.getValue()
			if (!this.mesh || !(image instanceof Image)) {
				return
			}

			const material = this.decal.material
			if (material.map?.image !== image) {
				material.map?.dispose()
				material.map = imageTexture(image)
				material.map.minFilter = THREE.LinearFilter
				material.needsUpdate = true
			}

			for (const [copy, x, y] of this.padding) {
				copy.position.x = x / canvas.width
				copy.position.y = y / canvas.height
			}

			RBXComposites.renderInto(
				getCompositeRenderer(),
				ctx,
				this.scene,
				this.camera,
				canvas.width,
				canvas.height,
			)
		}

		update() {
			for (const listener of this.listeners) {
				listener(this)
			}
		}

		onUpdate(listener: (layer: MergeLayer) => void) {
			this.listeners.push(listener)
		}
	}

	const emptyImage = createImage(
		"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVQYV2NgYAAAAAMAAWgmWQ0AAAAASUVORK5CYII=",
	)

	const LocalAssets: Record<string, string> = {
		"res/previewer/characterModels.rbxm": "rbxassetid://11829118051&version=1",
		"res/previewer/face.png": "rbxasset://textures/face.png",

		"res/previewer/meshes/leftarm.mesh": "rbxasset://avatar/meshes/leftarm.mesh",
		"res/previewer/meshes/leftleg.mesh": "rbxasset://avatar/meshes/leftleg.mesh",
		"res/previewer/meshes/rightarm.mesh": "rbxasset://avatar/meshes/rightarm.mesh",
		"res/previewer/meshes/rightleg.mesh": "rbxasset://avatar/meshes/rightleg.mesh",
		"res/previewer/meshes/torso.mesh": "rbxasset://avatar/meshes/torso.mesh",
		"res/previewer/heads/head.mesh": "rbxasset://avatar/heads/head.mesh",

		"res/previewer/compositing/CompositPantsTemplate.mesh":
			"rbxasset://avatar/compositing/CompositPantsTemplate.mesh",
		"res/previewer/compositing/CompositShirtTemplate.mesh":
			"rbxasset://avatar/compositing/CompositShirtTemplate.mesh",
		"res/previewer/compositing/CompositTShirt.mesh": "rbxasset://avatar/compositing/CompositTShirt.mesh",
		"res/previewer/compositing/R15CompositLeftArmBase.mesh":
			"rbxasset://avatar/compositing/R15CompositLeftArmBase.mesh",
		"res/previewer/compositing/R15CompositRightArmBase.mesh":
			"rbxasset://avatar/compositing/R15CompositRightArmBase.mesh",
		"res/previewer/compositing/R15CompositTorsoBase.mesh":
			"rbxasset://avatar/compositing/R15CompositTorsoBase.mesh",
	}

	// R6 holds tools by the legacy RightGrip weld, which turns the grip. The R6 rig's grip attachment is not turned.
	const R6GripCFrame = CFrameToMatrix4(0, -1, 0, 1, 0, 0, 0, 0, 1, 0, -1, 0)
	// Roblox's R6 pictures stand the root at (0, 18, 22.5) of the saved world facing +Z, and R15 ones at its origin.
	const R6RootFromSaved = new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, -18, 22.5)
	// The toolnone animations Roblox's Animate scripts play while a tool is held.
	const ToolHoldAnims = { R6: 182393478, R15: 507768375 } as const
	// The Rthro Idle pose, whose first keyframe Roblox's 2D pictures stand R15 in when no idle is equipped.
	const ThumbnailIdlePose = 10921261056

	const findInst = (
		list: readonly ModelInst[],
		test: (inst: ModelInst) => boolean,
	): ModelInst | undefined => {
		for (const inst of list) {
			if (test(inst)) {
				return inst
			}

			const found = findInst(inst.Children, test)
			if (found) {
				return found
			}
		}

		return undefined
	}

	/** The pose Roblox's 2D pictures take from an idle animation asset (0 for the fallback), and the time it's at. */
	const loadIdlePose = async (idleAsset: number) => {
		let animId: string | number = ThumbnailIdlePose
		let keyframe: number | null = 1
		let curveTime: number | null = null

		if (idleAsset) {
			const model = asModel((await AssetCache.loadModel(idleAsset)) ?? [])
			// Its pose animation, else its idle's first.
			const folder =
				findInst(model, (x) => /^pose$/i.test(x.Name)) ??
				findInst(model, (x) => /^idle$/i.test(x.Name))
			const anim = findInst(folder ? [folder] : model, (x) => x.ClassName === "Animation")
			const numberValue = (name: string) => {
				const value = anim?.Children.find((x) => x.Name === name)
				return value?.ClassName === "NumberValue" && typeof value.Value === "number"
					? value.Value
					: null
			}

			animId = AssetCache.getAssetIdFromUrl(anim?.AnimationId ?? "") ?? ThumbnailIdlePose
			keyframe = numberValue("ThumbnailKeyframe")
			curveTime = numberValue("ThumbnailTime")
		}

		const clip = await AssetCache.loadAnimation(animId)
		if (!clip) {
			return null
		}

		// Roblox samples a curve animation at its ThumbnailTime, or halfway through.
		if (clip.isCurveAnimation) {
			const time = curveTime !== null && curveTime >= 0 && curveTime <= clip.length ? curveTime : null
			return { clip, time: time ?? clip.length / 2 }
		}

		// Roblox picks the keyframe by number, or the middle one.
		const times = [
			...new Set(Object.values(clip.keyframes).flatMap((keys) => keys.map((x) => x.time))),
		].toSorted((a, b) => a - b)
		const index =
			keyframe && keyframe > 0 && keyframe <= times.length
				? keyframe - 1
				: Math.ceil(times.length / 2) - 1

		return { clip, time: times[index] ?? 0 }
	}

	const BodyPartEnum = [null, "Torso", "Left Arm", "Right Arm", "Left Leg", "Right Leg"]
	const R15FolderPriority = ["R15ArtistIntent", "R15", "R15Fixed"]
	/** Files today's client no longer has, by rbxasset:// path, as Roblox published them. The rest load from the client's CDN. */
	const ClientAssets: Record<string, string> = {
		"rbxasset://fonts/sword.mesh": "rbxassetid://12221720",
		"rbxasset://textures/SwordTexture.png": "rbxassetid://12224218",
	}

	const clientAssets = new Map(Object.entries(ClientAssets).map(([path, url]) => [path.toLowerCase(), url]))
	// Content paths ignore case, and old models may use backslashes.
	const clientAsset = (url: string) =>
		clientAssets.get(url.trim().toLowerCase().replaceAll("\\", "/")) ?? url

	const BodyAssetTypeIds: readonly number[] = [
		AssetType.DynamicHead,
		AssetType.Head,
		AssetType.Torso,
		AssetType.RightArm,
		AssetType.LeftArm,
		AssetType.LeftLeg,
		AssetType.RightLeg,
	]

	interface MetaVector {
		X?: number
		Y?: number
		Z?: number
	}

	/** Roblox's per asset avatar meta: the adjusted position, rotation and scale, layering order and more. */
	interface AssetMeta {
		position?: MetaVector
		rotation?: MetaVector
		scale?: MetaVector
		order?: number
		version?: number
		readonly [key: string]: unknown
	}

	interface AssetState {
		playerType: PlayerType | undefined
		request: { format?: string }

		loaded: boolean
		loading: boolean
		failed?: boolean
		loadPromise: DeferredPromise<unknown>

		accessories: Accessory[]
		bodyparts: AssetBodyPart[]
		clothing: Clothing[]
	}

	class AvatarAsset extends EventEmitter {
		declare id: number
		declare assetTypeId: number
		declare meta: AssetMeta | null
		declare active: boolean
		declare enabled: boolean
		declare priority: number
		declare states: Record<string, AssetState>
		/** Where it was in the avatar's list, for a stable sort. */
		declare lastIndex: number
		/** Only while a model is read: what it waits for before counting as loaded. */
		declare loaders?: Promise<unknown>[]
		declare meshLoaders?: Promise<unknown>[]

		constructor(assetId: number, assetTypeId: number | null, meta: AssetMeta | null) {
			assert(assetTypeId !== null && Number.isSafeInteger(assetTypeId), "no assetTypeId")
			super()

			this.id = assetId
			this.assetTypeId = assetTypeId
			this.meta = meta

			this.active = true
			this.enabled = true
			this.priority = 1

			this.states = {}
		}

		isEmpty() {
			for (const state of Object.values(this.states)) {
				if (state.accessories.length || state.bodyparts.length || state.clothing.length) {
					return false
				}
			}

			return true
		}

		get(requestedPlayerType?: string | null) {
			let playerType: PlayerType | undefined

			const request: { format?: string } = {}

			if (
				BodyAssetTypeIds.includes(this.assetTypeId) ||
				AccessoryAssetTypeIds.includes(this.assetTypeId)
			) {
				playerType = requestedPlayerType !== "R6" ? "R15" : "R6"

				if (this.assetTypeId === AssetType.Head || this.assetTypeId === AssetType.DynamicHead) {
					request.format = "avatar_meshpart_head"
				} else if (AccessoryAssetTypeIds.includes(this.assetTypeId)) {
					request.format = "avatar_meshpart_accessory"
				}
			}

			const requestKey = `${playerType ?? ""}/${request.format ?? ""}`
			let state = this.states[requestKey]

			if (!state) {
				state = this.states[requestKey] = {
					playerType: playerType,
					request: request,

					loaded: false,
					loading: false,
					loadPromise: deferredPromise<unknown>(),

					accessories: [],
					bodyparts: [],
					clothing: [],
				}
			}

			return state
		}

		load(playerType?: string | null) {
			const state = this.get(playerType)

			if (state.loaded || state.loading) {
				return state
			}
			state.loading = true

			const finish = (success: boolean) => {
				state.loading = false
				state.loaded = true
				state.failed = !success

				if (this.active) {
					this.trigger("update")

					if (!success) {
						this.trigger("loadFailed")
					}
				}
				state.loadPromise.$resolve(undefined)
			}

			AssetCache.loadModel(this.id, state.request, (result: readonly object[] | null) => {
				if (!this.active) {
					return
				}
				if (!result) {
					return finish(false)
				}

				const model = asModel(result)
				const root = () => must(model[0], "model root")
				const loaders: Promise<unknown>[] = (this.loaders = [])
				const meshes: Promise<unknown>[] = (this.meshLoaders = [])

				switch (this.assetTypeId) {
					case AssetType.TShirt:
						state.clothing.push({
							asset: this,
							target: "tshirt",
							texId: this.validateAndPreload("Image", root().Graphic),
						})
						break
					case AssetType.Shirt:
						state.clothing.push({
							asset: this,
							target: "shirt",
							texId: this.validateAndPreload("Image", root().ShirtTemplate),
						})
						break
					case AssetType.Pants:
						state.clothing.push({
							asset: this,
							target: "pants",
							texId: this.validateAndPreload("Image", root().PantsTemplate),
						})
						break
					case AssetType.Face:
						state.clothing.push({
							asset: this,
							target: "face",
							texId: this.validateAndPreload("Image", root().Texture),
						})
						break

					case AssetType.DynamicHead:
					case AssetType.Head:
					case AssetType.Torso:
					case AssetType.RightArm:
					case AssetType.LeftArm:
					case AssetType.LeftLeg:
					case AssetType.RightLeg: {
						const R15Folders: ModelInst[] = []
						const isHead =
							this.assetTypeId === AssetType.Head || this.assetTypeId === AssetType.DynamicHead

						for (const child of model) {
							if (child.ClassName === "SpecialMesh" && state.playerType === "R6") {
								if (isHead) {
									this.loadHeadR6(state, child)
								}
							} else if (child.ClassName === "MeshPart") {
								// R6 renders keep a MeshPart head too. It sits at its own size where the classic head would, on R6's attachments.
								if (isHead) {
									this.loadBodyPartsR15(state, [child])
								}
							} else if (child.ClassName === "Folder") {
								if (child.Name === "R6" && state.playerType === "R6") {
									this.loadBodyPartsR6(state, child.Children)
								} else if (
									R15FolderPriority.includes(child.Name) &&
									state.playerType === "R15"
								) {
									R15Folders.push(child)
								}
							}
						}

						const [folder] = R15Folders.toSorted(
							(a, b) => R15FolderPriority.indexOf(a.Name) - R15FolderPriority.indexOf(b.Name),
						)

						if (folder) {
							this.loadBodyPartsR15(state, folder.Children)
						}

						break
					}

					case AssetType.Gear:
						this.loadGear(state, model)
						break

					default:
						if (AccessoryAssetTypeIds.includes(this.assetTypeId)) {
							this.loadAccessory(state, root())
						}
				}

				// A missing texture still shows the item. A missing mesh, which loads as null, does not.
				void Promise.allSettled(loaders)
					.then(() => Promise.all(meshes))
					.then((loaded) => finish(loaded.every((mesh: unknown) => mesh !== null)))
				delete this.loaders
				delete this.meshLoaders
			})

			return state
		}

		hasFailed(playerType?: string | null) {
			return !!this.get(playerType).failed
		}

		/** Forgets loads that failed, so the avatar asks for them again. */
		retry() {
			let retrying = false

			for (const [key, state] of Object.entries(this.states)) {
				if (state.failed) {
					delete this.states[key]
					retrying = true
				}
			}

			if (retrying && this.active) {
				this.trigger("update")
			}

			return retrying
		}

		setEnabled(enabled: boolean) {
			if (this.enabled !== !!enabled) {
				this.enabled = !!enabled
				if (this.active) {
					this.trigger("update")
				}
			}
		}

		setPriority(priority: number) {
			this.priority = priority
			if (this.active) {
				this.trigger("update")
			}
		}

		remove() {
			if (!this.active) {
				return
			}
			this.active = false
			this.trigger("remove")
		}

		validateAndPreload(assetType: "Mesh" | "Image", url: string | null | undefined) {
			const assetUrl = url && clientAsset(url)
			if (!assetUrl || !AssetCache.isValidAssetUrl(assetUrl) || !this.loaders) {
				return null
			}

			switch (assetType) {
				case "Mesh": {
					const loading = AssetCache.loadMesh(true, assetUrl)
					this.loaders.push(loading)
					this.meshLoaders?.push(loading)
					break
				}
				case "Image":
					this.loaders.push(AssetCache.loadImage(true, assetUrl))
					break
				default:
					throw new Error("Invalid assetType")
			}

			return assetUrl
		}

		loadSurface(target: SurfaceMaps, inst: ModelInst) {
			const surface = readSurface(inst)

			const apply = (from: Surface, preload: (url: string) => string | null) => {
				target.colorMapId = preload(from.colorMap)
				target.normalMapId = preload(from.normalMap)
				target.roughnessMapId = preload(from.roughnessMap)
				target.metalnessMapId = preload(from.metalnessMap)
			}

			target.pbrEnabled = true
			target.pbrAlphaMode = surface.alphaMode
			target.surfaceColor = surface.color
			target.emission = surface.emission
			target.emissionMaskId = surface.emission
				? this.validateAndPreload("Image", surface.emission.mask)
				: null

			apply(surface, (url) => this.validateAndPreload("Image", url))

			// Newer uploads may name their maps only through the pack.
			if (!surface.colorMap && surface.texturePack && AssetCache.isValidAssetUrl(surface.texturePack)) {
				this.loaders?.push(
					AssetCache.loadText(true, surface.texturePack).then((text) => {
						const pack = text ? parseTexturePack(text) : null
						if (!pack) {
							return
						}

						const images: Promise<unknown>[] = []
						apply(fillFromPack(surface, pack), (url) => {
							if (!url || !AssetCache.isValidAssetUrl(url)) {
								return null
							}

							images.push(AssetCache.loadImage(true, url))
							return url
						})

						return Promise.all(images)
					}),
				)
			}
		}

		loadHeadR6(state: AssetState, mesh: ModelInst) {
			const scaleType = scaleTypeOf(mesh)

			const bp: AssetBodyPart = {
				asset: this,
				attachments: [],
				target: "Head",

				meshId: this.validateAndPreload("Mesh", mesh.MeshId),
				texId: this.validateAndPreload("Image", mesh.TextureId),

				disableFace: mesh.Tags?.includes("NoFace") || false,

				scale: [...must(mesh.Scale, "Scale")],
				scaleType: scaleType,
			}

			for (const inst of mesh.Children) {
				if (inst.ClassName !== "Vector3Value" || !inst.Name.endsWith("Attachment")) {
					continue
				}

				bp.attachments.push({
					target: inst.Name,
					cframe: new THREE.Matrix4().setPosition(
						...must(isVector3Tuple(inst.Value) ? inst.Value : null, "Value"),
					),

					part: "Head",
					scaleType: scaleType,
				})
			}

			state.bodyparts.push(bp)
		}

		loadBodyPartsR6(state: AssetState, charmeshes: readonly ModelInst[]) {
			const assetUrl = (id: unknown) =>
				(typeof id === "number" || typeof id === "bigint") && id
					? AssetCache.toAssetUrl(Number(id))
					: null

			for (const charmesh of charmeshes) {
				const target = BodyPartEnum[charmesh.BodyPart ?? 0]
				if (!target) {
					continue
				}

				state.bodyparts.push({
					asset: this,
					attachments: [],
					target: target,

					meshId: this.validateAndPreload("Mesh", assetUrl(getUnknown(charmesh, "MeshId"))),
					texId: this.validateAndPreload("Image", assetUrl(charmesh.OverlayTextureId)),

					baseTexId: this.validateAndPreload("Image", assetUrl(charmesh.BaseTextureId)),
				})
			}
		}

		loadBodyPartsR15(state: AssetState, parts: readonly ModelInst[]) {
			for (const part of parts) {
				if (part.ClassName !== "MeshPart") {
					continue
				}

				const scaleType = scaleTypeOf(part)

				const size = must(part.Size || part.size, "Size")
				const initialSize = must(part.InitialSize, "InitialSize")

				const bp: AssetBodyPart = {
					asset: this,
					attachments: [],
					target: part.Name,

					meshId: this.validateAndPreload("Mesh", part.MeshID || part.MeshId),
					opacity: 1 - (part.Transparency || 0),

					scale: [size[0] / initialSize[0], size[1] / initialSize[1], size[2] / initialSize[2]],
					size: [...size],

					scaleType: scaleType,
				}

				if (this.assetTypeId === AssetType.Head || this.assetTypeId === AssetType.DynamicHead) {
					bp.disableFace = !part.Children.find(
						(x) => x.ClassName === "Decal" && x.Name.toLowerCase() === "face",
					)
				}

				const surfaceAppearance = part.Children.find((x) => x.ClassName === "SurfaceAppearance")

				if (surfaceAppearance) {
					this.loadSurface(bp, surfaceAppearance)
				} else {
					bp.texId = this.validateAndPreload("Image", part.TextureID || part.TextureId)
				}

				const wrapTarget = part.Children.find((x) => x.ClassName === "WrapTarget")

				if (wrapTarget) {
					bp.wrapTarget = {
						cageMeshId: wrapTarget.CageMeshId ?? "",
						cageOrigin: CFrameToMatrix4(...must(wrapTarget.CageOrigin, "CageOrigin")),
						importOrigin: originOf(wrapTarget.ImportOrigin),
						stiffness: wrapTarget.Stiffness ?? 0,
					}
				}

				// R15+ bodies keep the shoulder, neck and torso attachments under spine and clavicle Bones, at their rest CFrames.
				const addAttachments = (parent: ModelInst, frame: THREE.Matrix4 | null) => {
					for (const inst of parent.Children) {
						if (inst.ClassName !== "Attachment" && inst.ClassName !== "Bone") {
							continue
						}

						const cframe = CFrameToMatrix4(...must(inst.CFrame, "CFrame"))

						if (frame) {
							cframe.premultiply(frame)
						}

						if (inst.ClassName === "Bone") {
							addAttachments(inst, cframe)
							continue
						}

						if (frame) {
							bp.attachmentBones ??= {}
							bp.attachmentBones[inst.Name] = frame
						}

						bp.attachments.push({
							target: inst.Name,
							cframe: cframe,

							part: part.Name,
							scaleType: scaleType,
						})
					}
				}

				addAttachments(part, null)
				state.bodyparts.push(bp)
			}
		}

		loadAccessory(state: AssetState, accInst: ModelInst) {
			const hanInst = accInst.Children.find((x) => x.Name === "Handle")
			const acc = hanInst ? this.readPart(hanInst) : null
			if (!hanInst || !acc) {
				return
			}

			if (accInst.AttachmentPoint) {
				acc.legacyHatCFrame = CFrameToMatrix4(...accInst.AttachmentPoint).invert()
			}

			for (const att of hanInst.Children) {
				if (att.ClassName === "Attachment") {
					acc.attachments.push({
						name: att.Name,
						cframe: CFrameToMatrix4(...must(att.CFrame, "CFrame")).invert(),
					})
				}
			}

			state.accessories.push(acc)
		}

		/** A tool's meshes, placed from its Handle as the right hand holds it by the tool's Grip. */
		loadGear(state: AssetState, model: readonly ModelInst[]) {
			const tool = model.find((x) => x.ClassName === "Tool")
			const handle = tool?.Children.find((x) => x.Name === "Handle")
			if (!tool || !handle?.CFrame) {
				return
			}

			const fromHandle = CFrameToMatrix4(...handle.CFrame).invert()
			const fromGrip = (
				tool.Grip ? CFrameToMatrix4(...tool.Grip).invert() : new THREE.Matrix4()
			).multiply(fromHandle)

			const gripAttachment = handle.Children.find(
				(x) => x.ClassName === "Attachment" && x.Name === "RightGripAttachment",
			)?.CFrame
			const fromAttachment = gripAttachment
				? CFrameToMatrix4(...gripAttachment)
						.invert()
						.multiply(fromHandle)
				: null

			const thumbnailPose = tool.Children.find(
				(x) => x.ClassName === "Keyframe" && x.Name === "ThumbnailPose",
			)
			const thumbnailClip = thumbnailPose ? keyframeClip(thumbnailPose) : null

			const held = jointedTo(handle, tool)

			const addParts = (inst: ModelInst) => {
				for (const child of inst.Children) {
					if (PartClassNames.has(child.ClassName) && child.CFrame) {
						const acc = this.readPart(child, child === handle ? looseEffects(tool) : [])

						if (acc?.meshId || acc?.primitive !== undefined || acc?.effects.length) {
							const cframe = CFrameToMatrix4(...child.CFrame)
							acc.thumbnailPose = thumbnailClip

							if (held.has(child)) {
								acc.grip = fromGrip.clone().multiply(cframe)
								acc.attachmentGrip = fromAttachment?.clone().multiply(cframe)
							} else {
								acc.saved = {
									cframe: cframe,
									size: [...(child.Size ?? child.size ?? [0, 0, 0])],
								}
							}

							state.accessories.push(acc)
						}
					}

					addParts(child)
				}
			}

			addParts(tool)
		}

		/** The part's Decals and Textures that show, their images loading. */
		readDecals(part: ModelInst): PartDecal[] {
			const decals: PartDecal[] = []

			for (const inst of part.Children) {
				const isTexture = inst.ClassName === "Texture"
				if (inst.ClassName !== "Decal" && !isTexture) {
					continue
				}

				const opacity = 1 - (inst.Transparency ?? 0)
				const texId = opacity > 0 ? this.validateAndPreload("Image", inst.Texture) : null
				if (!texId) {
					continue
				}

				decals.push({
					face: inst.Face ?? NormalId.Front,
					texId: texId,
					color: inst.Color3 ?? [1, 1, 1],
					opacity: opacity,
					zIndex: inst.ZIndex ?? 1,
					tiling: isTexture
						? {
								studs: [inst.StudsPerTileU ?? 2, inst.StudsPerTileV ?? 2],
								offset: [inst.OffsetStudsU ?? 0, inst.OffsetStudsV ?? 0],
							}
						: null,
				})
			}

			return decals.toSorted((a, b) => a.zIndex - b.zIndex)
		}

		/** A part's mesh or shape, look and effects, including loose effects moved into it. Null for a part with nothing to show. */
		readPart(part: ModelInst, loose: readonly object[] = []): Accessory | null {
			let baseColor: Vector3Tuple | undefined = part.Color || part.Color3uint8
			if (!baseColor) {
				const brickColor = must(BrickColor[part.BrickColor ?? -1] || BrickColor[194], "brick color")
				const [r, g, b] = brickColor.color
				baseColor = [r / 255, g / 255, b / 255]
			}

			const partSize = part.Size || part.size
			const acc: Accessory = {
				asset: this,
				attachments: [],

				baseColor: [...baseColor],
				opacity: 1 - (part.Transparency || 0),

				effects: collectEffects(part, loose),
				neon: part.Material === Material.Neon,

				legacyHatCFrame: new THREE.Matrix4(),
				size: partSize ? [...partSize] : null,
				scaleType: scaleTypeOf(part),
				bakedCFrame: new THREE.Matrix4(),
			}

			if (part.ClassName === "MeshPart") {
				const size = must(part.Size || part.size, "Size")
				const initialSize = must(part.InitialSize, "InitialSize")

				acc.scale = [size[0] / initialSize[0], size[1] / initialSize[1], size[2] / initialSize[2]]
				acc.meshId = this.validateAndPreload("Mesh", part.MeshID || part.MeshId)

				const surfaceAppearance = part.Children.find((x) => x.ClassName === "SurfaceAppearance")
				if (surfaceAppearance) {
					this.loadSurface(acc, surfaceAppearance)
				} else {
					acc.texId = this.validateAndPreload("Image", part.TextureID || part.TextureId)

					if (!acc.texId) {
						acc.material = part.Material ?? Material.Plastic
					}
				}

				const wrapLayer = part.Children.find((x) => x.ClassName === "WrapLayer")
				if (wrapLayer && wrapLayer.Enabled !== false) {
					// Enabled defaults to true
					acc.wrapLayer = {
						cageMeshId: wrapLayer.CageMeshId ?? "",
						cageOrigin: CFrameToMatrix4(...must(wrapLayer.CageOrigin, "CageOrigin")),
						importOrigin: originOf(wrapLayer.ImportOrigin),
						refMeshId: wrapLayer.ReferenceMeshId ?? "",
						refOrigin: CFrameToMatrix4(...must(wrapLayer.ReferenceOrigin, "ReferenceOrigin")),
						puffiness: wrapLayer.Puffiness ?? 0,
						order: wrapLayer.Order ?? 0,
						autoSkin: wrapLayer.AutoSkin ?? 0,
					}
				}
			} else {
				const size = part.Size || part.size
				const meshInst = part.Children.find((x) => MeshClassNames.has(x.ClassName))
				const primitive = !size
					? null
					: meshInst
						? meshPrimitive(meshInst.ClassName, meshInst.MeshType, size, meshInst.Scale)
						: partPrimitive(part.ClassName, part.Shape ?? part.shape, size)

				if (primitive) {
					// Decals still show on a see-through part.
					const decals = this.readDecals(part)

					if (acc.opacity <= 0 && !decals.length) {
						return acc.effects.length ? acc : null
					}

					acc.primitive = primitive.shape
					acc.scale = [...primitive.scale]
					acc.offset = meshInst?.Offset ? [...meshInst.Offset] : null
					acc.decals = decals

					if (!meshInst?.TextureId) {
						acc.material = part.Material ?? Material.Plastic
					}

					return acc
				}

				if (meshInst?.ClassName !== "SpecialMesh") {
					return acc.effects.length ? acc : null
				}

				acc.meshId = this.validateAndPreload("Mesh", meshInst.MeshId)
				acc.texId = this.validateAndPreload("Image", meshInst.TextureId)

				acc.vertexColor = meshInst.VertexColor ? [...meshInst.VertexColor] : null
				acc.offset = meshInst.Offset ? [...meshInst.Offset] : null
				acc.scale = meshInst.Scale ? [...meshInst.Scale] : null
			}

			return acc
		}
	}

	const R6BodyPartNames = ["Torso", "Left Arm", "Right Arm", "Left Leg", "Right Leg"]
	const R15BodyPartNames = [
		"LeftFoot",
		"LeftHand",
		"LeftLowerArm",
		"LeftLowerLeg",
		"LeftUpperArm",
		"LeftUpperLeg",
		"LowerTorso",
		"RightFoot",
		"RightHand",
		"RightLowerArm",
		"RightLowerLeg",
		"RightUpperArm",
		"RightUpperLeg",
		"UpperTorso",
	]

	const ScaleMods: Record<"Default" | "Rthro" | "Proportion", Record<string, THREE.Vector3>> = {
		Default: {
			LeftFoot: new THREE.Vector3(1.0789999961853027, 1.2669999599456787, 1.128999948501587),
			LeftHand: new THREE.Vector3(1.065999984741211, 1.1740000247955322, 1.2309999465942383),
			LeftLowerArm: new THREE.Vector3(1.128999948501587, 1.3420000076293945, 1.1319999694824219),
			LeftLowerLeg: new THREE.Vector3(1.0230000019073486, 1.50600004196167, 1.0230000019073486),
			LeftUpperArm: new THREE.Vector3(1.128999948501587, 1.3420000076293945, 1.1319999694824219),
			LeftUpperLeg: new THREE.Vector3(1.0230000019073486, 1.50600004196167, 1.0230000019073486),
			LowerTorso: new THREE.Vector3(1.0329999923706055, 1.309000015258789, 1.1399999856948853),
			RightFoot: new THREE.Vector3(1.0789999961853027, 1.2669999599456787, 1.128999948501587),
			RightHand: new THREE.Vector3(1.065999984741211, 1.1740000247955322, 1.2309999465942383),
			RightLowerArm: new THREE.Vector3(1.128999948501587, 1.3420000076293945, 1.1319999694824219),
			RightLowerLeg: new THREE.Vector3(1.0230000019073486, 1.50600004196167, 1.0230000019073486),
			RightUpperArm: new THREE.Vector3(1.128999948501587, 1.3420000076293945, 1.1319999694824219),
			RightUpperLeg: new THREE.Vector3(1.0230000019073486, 1.50600004196167, 1.0230000019073486),
			UpperTorso: new THREE.Vector3(1.0329999923706055, 1.309000015258789, 1.1399999856948853),
			Head: new THREE.Vector3(0.9419999718666077, 0.9419999718666077, 0.9419999718666077),
		},
		Rthro: {
			LeftFoot: new THREE.Vector3(1.4040000438690186, 0.953000009059906, 0.9309999942779541),
			LeftHand: new THREE.Vector3(1.3899999856948853, 0.9670000076293945, 1.2009999752044678),
			LeftLowerArm: new THREE.Vector3(1.121000051498413, 0.6809999942779541, 0.968000054359436),
			LeftLowerLeg: new THREE.Vector3(0.9779999852180481, 0.8140000104904175, 1.055999994277954),
			LeftUpperArm: new THREE.Vector3(1.121000051498413, 0.6809999942779541, 0.968000054359436),
			LeftUpperLeg: new THREE.Vector3(0.9779999852180481, 0.8140000104904175, 1.055999994277954),
			LowerTorso: new THREE.Vector3(1.0140000581741333, 0.8140000104904175, 0.9240000247955322),
			RightFoot: new THREE.Vector3(1.4040000438690186, 0.953000009059906, 0.9309999942779541),
			RightHand: new THREE.Vector3(1.3899999856948853, 0.9670000076293945, 1.2009999752044678),
			RightLowerArm: new THREE.Vector3(1.121000051498413, 0.6809999942779541, 0.968000054359436),
			RightLowerLeg: new THREE.Vector3(0.9779999852180481, 0.8140000104904175, 1.055999994277954),
			RightUpperArm: new THREE.Vector3(1.121000051498413, 0.6809999942779541, 0.968000054359436),
			RightUpperLeg: new THREE.Vector3(0.9779999852180481, 0.8140000104904175, 1.055999994277954),
			UpperTorso: new THREE.Vector3(1.0140000581741333, 0.8140000104904175, 0.9240000247955322),
			Head: new THREE.Vector3(1.600000023841858, 1.600000023841858, 1.600000023841858),
		},
		Proportion: {
			LeftFoot: new THREE.Vector3(0.9541984796524048, 0.8944543600082397, 0.8888888955116272),
			LeftHand: new THREE.Vector3(0.8888888359069824, 1, 0.8888888955116272),
			LeftLowerArm: new THREE.Vector3(0.8888888359069824, 0.9000899791717529, 0.8888888955116272),
			LeftLowerLeg: new THREE.Vector3(0.9541985392570496, 0.8635578751564026, 0.8888888955116272),
			LeftUpperArm: new THREE.Vector3(0.8888888359069824, 0.9000899791717529, 0.8888888955116272),
			LeftUpperLeg: new THREE.Vector3(0.9541985392570496, 0.9302325248718262, 0.8888888955116272),
			LowerTorso: new THREE.Vector3(0.9541985392570496, 0.7674597501754761, 0.8888888955116272),
			RightFoot: new THREE.Vector3(0.9541984796524048, 0.8944543600082397, 0.8888888955116272),
			RightHand: new THREE.Vector3(0.8888888359069824, 1, 0.8888888955116272),
			RightLowerArm: new THREE.Vector3(0.8888888359069824, 0.9000899791717529, 0.8888888955116272),
			RightLowerLeg: new THREE.Vector3(0.9541985392570496, 0.8635578751564026, 0.8888888955116272),
			RightUpperArm: new THREE.Vector3(0.8888888359069824, 0.9000899791717529, 0.8888888955116272),
			RightUpperLeg: new THREE.Vector3(0.9541985392570496, 0.9302325248718262, 0.8888888955116272),
			UpperTorso: new THREE.Vector3(0.8764241933822632, 0.9199632406234741, 0.8888888955116272),
			Head: new THREE.Vector3(0.9514747858047485, 1, 0.9514747858047485),
		},
	}

	const tempMatrix = new THREE.Matrix4()
	const tempVector = new THREE.Vector3()
	const tempEuler = new THREE.Euler()

	let compositeRenderer: THREE.WebGLRenderer | undefined
	let compositeGeneration = 0

	// Browsers drop the oldest context once a page holds too many.
	const getCompositeRenderer = () => {
		if (!compositeRenderer || compositeRenderer.getContext().isContextLost()) {
			compositeRenderer?.dispose()
			compositeRenderer = new THREE.WebGLRenderer({ alpha: true })
			// Bakes body textures, so it writes in the space the previewer reads.
			compositeRenderer.outputColorSpace = THREE.LinearSRGBColorSpace
			compositeRenderer.debug.checkShaderErrors = IS_DEV_MODE
			compositeGeneration++
		}

		return compositeRenderer
	}

	const invalidRenderMetaAssetIds: Record<number, boolean> = {}
	const invalidLayeredAssetIds: Record<number, boolean> = {}

	/** Notes the assets a refused render names. True if any is new. */
	const noteRenderErrors = (errors: readonly RenderError[]) => {
		let learned = false

		for (const error of errors) {
			if (error.code !== 2) {
				continue
			}

			const field = error.field
			const assetId = parseInt(field?.match(/AssetId: (\d+)/)?.[1] ?? "", 10)
			if (!Number.isSafeInteger(assetId)) {
				continue
			}

			const list = field?.startsWith("InvalidAsset ")
				? invalidLayeredAssetIds
				: field?.startsWith("InvalidMeta ")
					? invalidRenderMetaAssetIds
					: null

			if (list && !list[assetId]) {
				list[assetId] = true
				learned = true
			}
		}

		return learned
	}

	const skinnedWorld = new THREE.Matrix4()
	const handleMatrix = new THREE.Matrix4()
	const offsetMatrix = new THREE.Matrix4()
	const bodyCentre = new THREE.Vector3()

	const objCache = new ByteLru<string>(16 * 1024 * 1024)

	const Limbs = ["head", "torso", "leftArm", "rightArm", "leftLeg", "rightLeg"] as const

	type Limb = (typeof Limbs)[number]

	const isLimb = (name: string): name is Limb => Limbs.some((limb) => limb === name)

	/** The body colour and R15 composite a part takes: LeftLowerArm is leftArm. */
	const limbOf = (name: string) => {
		const limb = name
			.replace(/\s|Lower|Upper/g, "")
			.replace(/Hand|Foot/, (x) => (x === "Hand" ? "Arm" : "Leg"))
			.replace(/^./, (x) => x.toLowerCase())

		return must(isLimb(limb) ? limb : null, `limb of ${name}`)
	}

	type BodyColors = Record<Limb, string>

	interface Scales {
		width: number
		height: number
		depth: number
		head: number
		proportion: number
		bodyType: number
	}

	const ScaleNames = [
		"width",
		"height",
		"depth",
		"head",
		"proportion",
		"bodyType",
	] as const satisfies readonly (keyof Scales)[]

	interface AvatarSources {
		pants: MergeSource
		shirt: MergeSource
		tshirt: MergeSource
		face: MergeSource
		bodyColors: Record<"R6" | Limb, MergeSource>
		pbr: Record<string, MergeSource>
		base: Record<string, MergeSource>
		/** One per body part, by name. */
		parts: Record<string, MergeSource>
	}

	const createComposites = (sources: AvatarSources) => ({
		r6: new RBXComposites.R6Composite(sources),
		torso: new RBXComposites.R15TorsoComposite(sources),
		leftArm: new RBXComposites.R15LeftArmComposite(sources),
		leftLeg: new RBXComposites.R15LeftLegComposite(sources),
		rightArm: new RBXComposites.R15RightArmComposite(sources),
		rightLeg: new RBXComposites.R15RightLegComposite(sources),
	})

	interface LayeredAsset {
		id: number
		meta?: AssetMeta | null | undefined
	}

	interface LayeredRequest {
		scales: Scales
		accessories: LayeredAsset[]
		bodyparts: LayeredAsset[]
		hash: string
		failedToResolveAllAccessories?: boolean
	}

	/** How a fit ended. "retry" is for a rig that changed under it, which a moment fixes. */
	type LayeredOutcome =
		| { kind: "done" }
		| { kind: "failed"; reason: FitFailure }
		| { kind: "retry" }
		| { kind: "invalidAssets" }
		| { kind: "stale" }

	/** One g group of the render's obj file. */
	interface ObjGroup {
		name: string
		vertices: number[]
		uvs: number[]
		faces: number[]
		normals: number[]
		vertexStartIndex: number
	}

	/** The texture id each slot of a part last asked for, so a late load for an older one is dropped. */
	const shownTexIds = new WeakMap<object, Map<string, string | null | undefined>>()

	const shownTexIdsOf = (target: object) => {
		let ids = shownTexIds.get(target)

		if (!ids) {
			ids = new Map()
			shownTexIds.set(target, ids)
		}

		return ids
	}

	type MaterialMap = "normalMap" | "roughnessMap" | "metalnessMap" | "emissiveMap"

	/** Clears the slot, then shows texId's image once it loads, unless the slot moved on. */
	const showTexture = (
		target: object,
		slot: string,
		texId: string | null | undefined,
		setImage: (img: HTMLImageElement | null) => void,
	) => {
		const shown = shownTexIdsOf(target)

		if (shown.get(slot) === texId) {
			return
		}

		shown.set(slot, texId)
		setImage(null)

		if (texId) {
			AssetCache.loadImage(true, texId, (img: HTMLImageElement | null) => {
				if (img && shown.get(slot) === texId) {
					setImage(img)
				}
			})
		}
	}

	class Avatar extends EventEmitter {
		// declare, as ES2022 fields would reset what the constructor and init set.
		declare root: THREE.Group
		declare animator: InstanceType<typeof RBXAnimator>
		/** Plays only the tool hold and still pose. These stay on while animations are disabled, as in Roblox's still pictures. */
		declare poseAnimator: InstanceType<typeof RBXAnimator>
		declare toolHold: {
			key: string
			pose: PoseClip | null
			loading: Promise<unknown>
			tracks: ReturnType<InstanceType<typeof RBXAnimator>["play"]>[]
		} | null
		declare face: AvatarFace
		declare assets: AvatarAsset[]
		declare baseLoadedPromise: DeferredPromise<unknown>
		declare baseFailed?: boolean
		declare activeMaterials: THREE.MeshStandardMaterial[]
		declare parts: Record<string, RigPart>
		declare joints: Record<string, RigJoint>
		declare attachments: Record<string, RigAttachment>
		declare sortedJointsArray: RigJoint[]
		declare accessories: WornAccessory[]
		declare playerType: string | null
		declare hipHeight: number
		/** How far below the feet a tool's parts left at their saved place reach, where the ground goes instead. */
		declare groundDepth: number
		declare offset: THREE.Vector3
		declare offsetRot: THREE.Euler
		declare scales: Scales
		declare bodyColors: BodyColors
		declare hasInit?: boolean
		/** Set by init. */
		declare sources: AvatarSources
		declare textures: {
			pbr: Record<string, MergeTexture>
			parts: Record<string, MergeTexture>
			projectedHead: MergeTexture
		}
		declare faceDecal: ProjectedDecal
		declare composites: ReturnType<typeof createComposites>
		declare compositeGeneration: number
		declare shouldRefreshRig?: boolean
		declare shouldRefreshBodyParts?: boolean
		declare shouldRefreshLayeredClothing?: boolean
		declare layeredCurrentRequest?: LayeredRequest | null
		declare layeredFinishedRequest?: LayeredRequest | null
		declare layeredFailedRequest?: LayeredRequest | null
		/** Why Roblox's renderer gave up on the fit. Layered clothing shows unfitted until a retry. */
		declare layeredFitFailed?: FitFailure | null
		declare hasInvalidLayeredClothing?: boolean | undefined
		declare hasInvalidAutoSkinnedAccessories?: boolean
		/** Set by the previewer. */
		declare animationsDisabled?: boolean
		/** Posed as in Roblox's 2D pictures, which stand R15 in an idle pose. */
		declare thumbnailPosing?: boolean
		/** The outfit's idle animation, whose pose Roblox's 2D pictures stand in. Set by the previewer. */
		declare idleAnimation?: number | null
		/** Roblox's default shirt and pants, worn when its rule asks. Set by the previewer. */
		declare defaultClothing?: { rule: DefaultClothing; shirt: AvatarAsset; pants: AvatarAsset } | null

		constructor() {
			super()
			this.root = new THREE.Group()
			this.animator = new RBXAnimator()
			this.poseAnimator = new RBXAnimator()
			this.toolHold = null
			this.face = new AvatarFace()
			this.assets = []

			this.baseLoadedPromise = deferredPromise<unknown>()

			this.activeMaterials = []
			this.sortedJointsArray = []
			this.accessories = []
			this.attachments = {}
			this.joints = {}
			this.parts = {}

			this.playerType = null
			this.hipHeight = 2
			this.groundDepth = 0

			this.offset = new THREE.Vector3()
			this.offsetRot = new THREE.Euler()

			this.scales = {
				width: 1,
				height: 1,
				depth: 1,
				head: 1,
				proportion: 0,
				bodyType: 0,
			}

			this.bodyColors = {
				head: "#A3A2A5",
				torso: "#A3A2A5",
				leftArm: "#A3A2A5",
				rightArm: "#A3A2A5",
				leftLeg: "#A3A2A5",
				rightLeg: "#A3A2A5",
			}
		}

		init() {
			if (this.hasInit) {
				throw new Error("Avatar has already been initialized")
			}
			this.hasInit = true

			const sources: AvatarSources = (this.sources = {
				pants: new MergeSource(),
				shirt: new MergeSource(),
				tshirt: new MergeSource(),
				face: new MergeSource(),

				bodyColors: {
					R6: new MergeSource((ctx: CanvasRenderingContext2D) => {
						ctx.fillStyle = this.bodyColors.torso
						ctx.fillRect(0, 0, 192, 448)
						ctx.fillRect(194, 322, 272, 76)
						ctx.fillRect(272, 401, 148, 104)

						ctx.fillStyle = this.bodyColors.rightArm
						ctx.fillRect(200, 0, 192, 320)
						ctx.fillRect(420, 400, 148, 104)
						ctx.fillRect(758, 322, 76, 76)
						ctx.fillRect(898, 322, 76, 76)

						ctx.fillStyle = this.bodyColors.leftArm
						ctx.fillRect(400, 0, 192, 320)
						ctx.fillRect(568, 400, 148, 104)
						ctx.fillRect(828, 322, 76, 76)
						ctx.fillRect(194, 394, 76, 76)

						ctx.fillStyle = this.bodyColors.rightLeg
						ctx.fillRect(600, 0, 192, 320)
						ctx.fillRect(716, 400, 148, 104)
						ctx.fillRect(466, 322, 76, 76)
						ctx.fillRect(610, 322, 76, 76)

						ctx.fillStyle = this.bodyColors.leftLeg
						ctx.fillRect(800, 0, 192, 320)
						ctx.fillRect(864, 400, 148, 104)
						ctx.fillRect(542, 322, 76, 76)
						ctx.fillRect(684, 322, 76, 76)
					}),

					head: MergeSource.fromHex("#A3A2A5"),
					torso: MergeSource.fromHex("#A3A2A5"),
					leftArm: MergeSource.fromHex("#A3A2A5"),
					leftLeg: MergeSource.fromHex("#A3A2A5"),
					rightArm: MergeSource.fromHex("#A3A2A5"),
					rightLeg: MergeSource.fromHex("#A3A2A5"),
				},

				pbr: {},
				base: {},
				parts: {},
			})

			sources.face.defaultImage = LocalAssets[`res/previewer/face.png`]

			const headBase = (sources.base["Head"] = new MergeSource())
			const headSource = (sources.parts["Head"] = new MergeSource())
			const faceDecal = (this.faceDecal = new ProjectedDecal(sources.face))
			const headTexture = (size: number, face: MergeLayer) =>
				new MergeTexture(size, size, sources.bodyColors.head, headBase, headSource, face)

			this.textures = {
				pbr: {},
				parts: { Head: headTexture(256, sources.face) },
				// Finer, as a dynamic head's uvs give its front less of the texture.
				projectedHead: headTexture(512, faceDecal),
			}

			const textures = this.textures

			const composites = (this.composites = createComposites(sources))

			for (const name of R6BodyPartNames) {
				const base = (sources.base[name] = new MergeSource())
				const source = (sources.parts[name] = new MergeSource())

				textures.parts[name] = new MergeTexture(
					1024,
					512,
					sources.bodyColors.R6,
					base,
					composites.r6,
					source,
				)
			}

			for (const name of R15BodyPartNames) {
				const limb = limbOf(name)
				if (limb === "head") {
					continue
				}

				const composite = composites[limb]
				const source = (sources.parts[name] = new MergeSource())

				textures.parts[name] = new MergeTexture(
					composite.canvas.width,
					composite.canvas.height,
					sources.bodyColors[limb],
					composite,
					source,
				)
			}

			for (const name of ["Head", ...R6BodyPartNames, ...R15BodyPartNames]) {
				sources.pbr[name] = new MergeSource()
			}

			if (this.bodyColors) {
				this.setBodyColors(this.bodyColors)
			}

			this.loadBase()
		}

		pbrTexture(name: string) {
			const source = this.sources.pbr[name]
			let texture = this.textures.pbr[name]

			if (!texture && source) {
				texture = new MergeTexture(1024, 1024, this.sources.bodyColors[limbOf(name)], source)
				this.textures.pbr[name] = texture
			}

			return texture
		}

		/** The rigs everything hangs on. Without them nothing can show, so a failure is reported. */
		loadBase() {
			this.baseFailed = false

			const composites = Object.values(this.composites).flatMap((x) => x.loaders)

			void RBXAvatarRigs.load()
				.then(() => {
					this.shouldRefreshRig = true
					return Promise.all(composites)
				})
				.then(
					() => this.baseLoadedPromise.$resolve(undefined),
					() => {
						this.baseFailed = true
						this.trigger("loadFailed")
					},
				)
		}

		retryBase() {
			if (this.baseFailed) {
				this.loadBase()
			}
		}

		retryLayered() {
			if (this.layeredFitFailed) {
				this.layeredFitFailed = null
				this.layeredFailedRequest = null
				this.shouldRefreshLayeredClothing = true
			}
		}

		dispose() {
			this.disposeEffects()
			disposeObject(this.root)

			for (const asset of this.assets) {
				for (const state of Object.values(asset.states)) {
					for (const acc of state.accessories) {
						if (acc.obj) {
							disposeObject(acc.obj)
						}
					}
				}
			}

			if (!this.hasInit) {
				return
			}

			const { pbr, parts, projectedHead } = this.textures
			for (const texture of [...Object.values(pbr), ...Object.values(parts), projectedHead]) {
				texture.dispose()
			}

			this.faceDecal.dispose()

			for (const composite of Object.values(this.composites)) {
				composite.dispose()
			}
		}

		/** Stops the effects, which also hold a share of the particle budget. */
		disposeEffects() {
			for (const acc of this.accessories) {
				acc.effectsRuntime?.dispose()
				acc.effectsRuntime = null
			}
		}

		/** At the next update, every effect's particles start over and run `frames` frames of 1/60 s. */
		fastForwardEffects(frames: number) {
			for (const acc of this.accessories) {
				acc.effectsRuntime?.fastForward(frames)
			}
		}

		async waitForAppearance() {
			await this.baseLoadedPromise
			let finalCheck = false

			while (true) {
				const pending: Promise<unknown>[] = []

				for (const asset of this.assets) {
					if (!asset.enabled) {
						continue
					}

					const state = asset.load(this.playerType)

					if (!state.loaded) {
						pending.push(state.loadPromise)
					}
				}

				if (!pending.length) {
					if (!finalCheck) {
						finalCheck = true
						this.update()
						continue
					}

					break
				}

				finalCheck = false
				// A removed asset's load never settles, and the list can change meanwhile.
				await Promise.race([Promise.all(pending), delay(APPEARANCE_RECHECK)])
			}

			await this.toolHold?.loading
		}

		startLoadingAssets() {
			for (const asset of this.assets) {
				asset.load()
			}
		}

		addAsset(assetId: number, assetTypeId: number | null, meta: AssetMeta | null = null) {
			const asset = new AvatarAsset(assetId, assetTypeId, meta)
			this.assets.push(asset)

			asset.on("update", () => {
				this.shouldRefreshBodyParts = true
			})

			asset.once("remove", () => {
				this.assets.splice(this.assets.indexOf(asset), 1)
				this.shouldRefreshBodyParts = true
			})

			this.shouldRefreshBodyParts = true
			return asset
		}

		updateBones(obj: RigMesh, parent?: RigPart, attachedAt?: THREE.Matrix4) {
			const isLayeredAccessory = obj.rbxLayered?.wrapLayer

			for (const joint of this.sortedJointsArray) {
				if (isLayeredAccessory) {
					joint.skinnedPoseMatrix.multiplyMatrices(joint.part0.skinnedPoseMatrix, joint.bakedC0)
					joint.part1.skinnedPoseMatrix.multiplyMatrices(
						joint.skinnedPoseMatrix,
						joint.bakedC1Inverse,
					)
				} else {
					if (obj.rbxBodypart) {
						joint.skinnedPoseMatrix.multiplyMatrices(joint.part0.skinnedPoseMatrix, joint.C0)
						joint.part1.skinnedPoseMatrix.multiplyMatrices(
							joint.skinnedPoseMatrix,
							joint.C1Inverse,
						)
					}

					joint.skinnedNoScale
						.multiplyMatrices(
							joint.part0.skinnedNoScale,
							scalePosition(tempMatrix.copy(joint.C0), obj.rbxScaleMod),
						)
						.multiply(joint.transform)

					joint.part1.skinnedNoScale.multiplyMatrices(
						joint.skinnedNoScale,
						scalePosition(tempMatrix.copy(joint.C1Inverse), obj.rbxScaleMod),
					)
				}
			}

			if (parent && attachedAt) {
				obj.skinnedPoseMatrix.multiplyMatrices(parent.skinnedPoseMatrix, attachedAt)
				obj.skinnedNoScale.multiplyMatrices(parent.skinnedNoScale, attachedAt)
			}

			if (!isLayeredAccessory) {
				skinnedWorld
					.copy(obj.matrix)
					.invert()
					.multiply(obj.matrixNoScale)
					.multiply(tempMatrix.copy(obj.skinnedNoScale).invert())
			}

			for (const bone of obj.rbxBones ?? []) {
				const joint = this.joints[bone.name ?? ""]

				if (!joint || bone.weightCount === 0) {
					bone.matrixWorld.identity()
					bone.inverse.identity()
					continue
				}

				if (isLayeredAccessory) {
					bone.matrixWorld.copy(obj.matrix).invert().multiply(joint.matrixNoScale)
					bone.inverse
						.copy(obj.skinnedPoseMatrix)
						.invert()
						.multiply(joint.skinnedPoseMatrix)
						.invert()

					// Follows the parent's scale, which looks better while scales change.
					const initialScale = obj.rbxLayered?.initialScale

					if (initialScale && parent) {
						bone.inverse.scale(tempVector.copy(parent.rbxScaleMod).divide(initialScale))
					}
				} else if (obj.rbxBodypart) {
					bone.matrixWorld.multiplyMatrices(skinnedWorld, joint.skinnedNoScale)
					bone.inverse
						.copy(obj.skinnedPoseMatrix)
						.invert()
						.multiply(joint.skinnedPoseMatrix)
						.invert()

					scalePosition(bone.inverse, obj.rbxScaleMod).scale(obj.scale)
				} else {
					bone.matrixWorld.multiplyMatrices(skinnedWorld, joint.skinnedNoScale)
					bone.inverse.copy(bone.cframe).invert()

					scalePosition(bone.inverse, obj.rbxScaleMod).scale(obj.scale)
				}
			}

			if (obj.rbxBodypart && obj.rbxBones) {
				faceRigOf(obj.rbxMesh)?.pose(this.face.read, obj.rbxBones, (name) => name in this.joints)
			}
		}

		/** After the head's bones this frame: a layered accessory on it moves with the face. */
		followFace(acc: WornAccessory, head: RigPart) {
			const headMesh = head.rbxMesh
			const mesh = acc.obj.rbxMesh
			// Every head with this mesh shares the rig. It only holds this head's pose right after this head set it.
			const rig = acc.wrapLayer && head.rbxBones ? faceRigOf(headMesh) : null

			if (
				rig &&
				head instanceof PartMesh &&
				headMesh &&
				mesh &&
				!acc.obj.rbxBones &&
				acc.wrapLayer?.autoSkin &&
				isFaceMakeup(acc)
			) {
				this.autoSkinFace(acc, head, headMesh, rig)
				return
			}

			if (acc.faceAutoSkin) {
				acc.faceAutoSkin = null
				acc.obj.skinned = !!acc.obj.rbxBones
			}

			if (!rig || !(head instanceof PartMesh) || !headMesh || !mesh || !acc.obj.rbxBones) {
				acc.faceFollower = null
				return
			}

			let follower = acc.faceFollower
			if (follower?.rig !== rig || follower.head !== headMesh || follower.mesh !== mesh) {
				follower = acc.faceFollower = new FaceFollower(headMesh, mesh, rig, isFaceMakeup(acc))
			}

			follower.pose(acc.obj.rbxBones, head, acc.obj, (name) => name in this.joints)
		}

		/** A rigid AutoSkin brow or lash, skinned to the head's face only while the face moves. */
		autoSkinFace(acc: WornAccessory, head: PartMesh, headMesh: Mesh, rig: FaceRig) {
			const obj = acc.obj
			let autoSkin = acc.faceAutoSkin

			if (autoSkin?.rig !== rig || autoSkin.head !== headMesh) {
				autoSkin = acc.faceAutoSkin = new FaceAutoSkin(
					headMesh,
					rig,
					acc.asset.assetTypeId === AssetType.EyelashAccessory,
				)
			}

			if (!autoSkin.pose(head, obj)) {
				obj.skinned = false
				return
			}

			if (obj.skeleton?.bones[0] !== autoSkin.bones[0]) {
				obj.bindBones(autoSkin.bones)
			}

			obj.skinned = true
			obj.skeleton?.apply()
		}

		update() {
			if (this.shouldRefreshRig) {
				this._refreshRig()
			}

			if (this.shouldRefreshBodyParts) {
				this._refreshBodyParts()
			}

			if (this.shouldRefreshLayeredClothing) {
				this._refreshLayeredClothing()
			}

			let hasInvalidLayeredClothing = this.layeredFinishedRequest?.failedToResolveAllAccessories

			this.animator.update()
			this.face.update(this.animator)

			const animator = this.animationsDisabled ? this.poseAnimator : this.animator
			if (this.animationsDisabled) {
				animator.update()
			}

			this.root.position.copy(this.offset)

			const rootPart = this.parts["HumanoidRootPart"]
			bodyCentre.set(0, this.hipHeight + (rootPart?.rbxSize[1] ?? 0) / 2, 0)
			rootPart?.matrixNoScale.makeRotationFromEuler(this.offsetRot).setPosition(bodyCentre)

			for (const joint of this.sortedJointsArray) {
				const transform = animator.getJointTransform(joint.part0.name, joint.part1.name)

				if (transform) {
					joint.transform.compose(transform.position, transform.quaternion, tempVector.set(1, 1, 1))
				} else {
					joint.transform.identity()
				}

				if (this.playerType === "R15" && joint.part1.name === "LowerTorso") {
					scalePosition(joint.transform, tempVector.setScalar(this.hipHeight / 2))
				}

				joint.matrixNoScale
					.multiplyMatrices(joint.part0.matrixNoScale, joint.bakedC0)
					.multiply(joint.transform)
				joint.part1.matrixNoScale.multiplyMatrices(joint.matrixNoScale, joint.bakedC1Inverse)
			}

			for (const part of Object.values(this.parts)) {
				part.matrix.copy(part.matrixNoScale).scale(part.scale)
				part.matrixWorldNeedsUpdate = true
			}

			this.hasInvalidAutoSkinnedAccessories = false
			// The tool hold only plays with clothing it leaves whole, so only other animations break it.
			const holdTracks = this.toolHold?.tracks ?? []
			const animating = this.animator.animations.some((x) => !holdTracks.includes(x))

			for (const acc of this.accessories) {
				if (!acc.parent) {
					continue
				}

				acc.obj.matrixNoScale.multiplyMatrices(acc.parent.matrixNoScale, acc.bakedCFrame)

				let scale = acc.obj.scale

				if (acc.wrapLayer?.autoSkin && !acc.ownSkin) {
					const initialScale = acc.obj.rbxLayered?.initialScale

					if (initialScale) {
						scale = tempVector.copy(acc.parent.rbxScaleMod).divide(initialScale)
					}
				}

				if (takesBodySkin(acc)) {
					// Rigid until the fit skins it, and for good when no fit can.
					const hidden = animating && breaksWhenAnimated(acc)

					if (hidden && this.staysRigid(acc)) {
						this.hasInvalidAutoSkinnedAccessories = true
						hasInvalidLayeredClothing = true
					}

					if (acc.obj.visible === hidden) {
						acc.obj.visible = !hidden
						this.shouldRefreshLayeredClothing = true
					}
				}

				acc.obj.matrix.copy(acc.obj.matrixNoScale).scale(scale)
				acc.obj.matrixWorldNeedsUpdate = true

				if (acc.effects?.length) {
					acc.effectsRuntime ??= new AccessoryEffects(acc.effects, this.root)
					handleMatrix.copy(acc.obj.matrixNoScale)

					if (acc.offset) {
						handleMatrix.multiply(
							offsetMatrix.makeTranslation(-acc.offset[0], -acc.offset[1], -acc.offset[2]),
						)
					}

					const mod = acc.obj.rbxScaleMod
					acc.effectsRuntime.update(
						handleMatrix,
						(mod.x + mod.y + mod.z) / 3,
						acc.obj.visible,
						bodyCentre,
					)
				}
			}

			for (const part of Object.values(this.parts)) {
				if (part.rbxBones) {
					this.updateBones(part)
					part.skeleton?.apply()
				}
			}

			for (const acc of this.accessories) {
				if (acc.parent && acc.obj.rbxBones) {
					this.updateBones(acc.obj, acc.parent, acc.bakedCFrame)
					this.followFace(acc, acc.parent)
					acc.obj.skeleton?.apply()
				} else if (acc.parent && acc.obj.rbxMesh && isFaceMakeup(acc)) {
					this.followFace(acc, acc.parent)
				}
			}

			const activeComposites =
				this.playerType === "R6"
					? [this.composites.r6]
					: [
							this.composites.torso,
							this.composites.leftArm,
							this.composites.rightArm,
							this.composites.leftLeg,
							this.composites.rightLeg,
						]

			const stale = this.compositeGeneration !== compositeGeneration

			if (stale || activeComposites.some((comp) => comp.needsUpdate)) {
				const renderer = getCompositeRenderer()

				// Composites drawn by a lost renderer may be blank.
				if (this.compositeGeneration !== compositeGeneration) {
					this.compositeGeneration = compositeGeneration

					for (const comp of Object.values(this.composites)) {
						comp.requestUpdate()
					}
					this.faceDecal.update()
				}

				for (const comp of activeComposites) {
					if (comp.needsUpdate) {
						comp.update(renderer)
					}
				}
			}

			for (const material of this.activeMaterials) {
				if (!material) {
					continue
				}

				for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap"] as const) {
					const texture = material[key]

					if (texture instanceof MergeTexture) {
						if (texture.btrNeedsUpdate) {
							texture.update()
						}
					}
				}
			}

			if (!!this.hasInvalidLayeredClothing !== !!hasInvalidLayeredClothing) {
				this.hasInvalidLayeredClothing = hasInvalidLayeredClothing
				this.trigger("hasInvalidLayeredClothingChanged", hasInvalidLayeredClothing)
			}
		}

		resetScales() {
			this.setScales({
				width: 1,
				height: 1,
				depth: 1,
				head: 1,
				proportion: 0,
				bodyType: 0,
			})
		}

		setScales(scales: Partial<Scales>) {
			for (const name of ScaleNames) {
				const value = scales[name]

				if (value !== undefined) {
					this.scales[name] = value
				}
			}

			this.shouldRefreshBodyParts = true
			this.shouldRefreshLayeredClothing = true
		}

		/** Puts Roblox's default shirt and pants on whenever its rule asks for them, or never with null. */
		setDefaultClothing(rule: DefaultClothing | null) {
			const current = this.defaultClothing

			if (current?.rule.shirt === rule?.shirt && current?.rule.pants === rule?.pants) {
				if (current && rule) {
					current.rule = rule
					this.shouldRefreshBodyParts = true
				}
				return
			}

			current?.shirt.remove()
			current?.pants.remove()
			this.defaultClothing = null

			if (rule) {
				const shirt = this.addAsset(rule.shirt, AssetType.Shirt)
				const pants = this.addAsset(rule.pants, AssetType.Pants)
				shirt.priority = pants.priority = 0
				shirt.enabled = pants.enabled = false
				this.defaultClothing = { rule, shirt, pants }
			}
		}

		_updateDefaultClothing() {
			const defaults = this.defaultClothing

			if (!defaults) {
				return
			}

			const wears = (type: number) =>
				this.assets.some(
					(x) =>
						x.enabled && x.assetTypeId === type && x !== defaults.shirt && x !== defaults.pants,
				)

			const needed = neededDefaultClothing(
				this.bodyColors,
				defaults.rule.minDifference,
				wears(AssetType.Shirt),
				wears(AssetType.Pants),
			)

			defaults.shirt.enabled = needed.shirt
			defaults.pants.enabled = needed.pants
		}

		setBodyColors(bodyColors: BodyColors) {
			this.bodyColors = bodyColors

			if (this.defaultClothing) {
				this.shouldRefreshBodyParts = true
			}

			this.sources?.bodyColors.R6.update()

			for (const [key, value] of Object.entries(this.bodyColors)) {
				if (isLimb(key)) {
					this.sources?.bodyColors[key].setHex(value)
				}
			}
		}

		setPlayerType(playerType: string) {
			if (this.playerType === playerType) {
				return
			}
			this.playerType = playerType
			this.shouldRefreshRig = true
		}

		getScaleMod(
			partName: string,
			scaleType?: string | null,
			partScaleType?: string | null,
			out?: THREE.Vector3,
		) {
			// partScaleType is only for accessories.
			const result = out || new THREE.Vector3()

			if (this.playerType !== "R15") {
				return result.set(1, 1, 1)
			}

			if (partName === "Head") {
				result.setScalar(this.scales.head)
			} else {
				result.set(this.scales.width, this.scales.height, this.scales.depth)
			}

			const defaultMod = ScaleMods.Default[partName]
			const rthroMod = ScaleMods.Rthro[partName]
			const propMod = ScaleMods.Proportion[partName]

			if (!defaultMod || !rthroMod || !propMod) {
				return result
			}

			const startScale = new THREE.Vector3()
			const endScale = new THREE.Vector3()

			if (scaleType === "ProportionsNormal") {
				startScale.copy(rthroMod)
				endScale.set(1, 1, 1).lerp(propMod, this.scales.proportion)

				if (
					partScaleType &&
					partScaleType !== "ProportionsNormal" &&
					partScaleType !== "ProportionsSlender"
				) {
					endScale.multiply(tempVector.copy(rthroMod).multiply(defaultMod))
				}
			} else if (scaleType === "ProportionsSlender") {
				startScale.copy(rthroMod).multiply(tempVector.set(1, 1, 1).divide(propMod))
				endScale
					.set(1, 1, 1)
					.divide(propMod)
					.lerp(tempVector.set(1, 1, 1), this.scales.proportion)

				if (
					partScaleType &&
					partScaleType !== "ProportionsNormal" &&
					partScaleType !== "ProportionsSlender"
				) {
					endScale.multiply(tempVector.copy(rthroMod).multiply(defaultMod))
				}
			} else {
				startScale.set(1, 1, 1)
				endScale
					.copy(defaultMod)
					.multiply(tempVector.set(1, 1, 1).lerp(propMod, this.scales.proportion))

				if (
					partScaleType &&
					(partScaleType === "ProportionsNormal" || partScaleType === "ProportionsSlender")
				) {
					endScale.divide(tempVector.copy(rthroMod).multiply(defaultMod))
				}
			}

			result.multiply(startScale.lerp(endScale, this.scales.bodyType))

			return result
		}

		_refreshRig() {
			if (!RBXAvatarRigs.loaded) {
				return
			}
			this.shouldRefreshRig = false

			const recDispose = (tar: THREE.Object3D) => {
				if (isMesh(tar)) {
					tar.geometry?.dispose()

					if (tar.material instanceof THREE.Material) {
						tar.material.dispose()
					}
				}

				for (const child of tar.children) {
					recDispose(child)
				}
			}

			for (let i = this.root.children.length; i--;) {
				const child = this.root.children[i]
				if (!child) {
					continue
				}

				recDispose(child)
				this.root.remove(child)
			}

			this.sortedJointsArray = []

			const attachments: Record<string, RigAttachment> = (this.attachments = {})
			const joints: Record<string, RigJoint> = (this.joints = {})
			const parts: Record<string, RigPart> = (this.parts = {})

			const createPart = (tree: RigTree) => {
				const obj =
					tree.name !== "HumanoidRootPart"
						? new PartMesh(
								new THREE.MeshStandardMaterial({
									map: this.textures.parts[tree.name] ?? null,
									transparent: false,
								}),
							)
						: new RootPart()

				obj.name = tree.name

				obj.rbxDefaultBodypart = {
					meshId: tree.meshId,
					projectedFace: tree.projectedFace,
					wrapTarget: tree.wrapTarget,
				}

				obj.rbxBodypart = obj.rbxDefaultBodypart
				obj.rbxOrigSize = tree.origSize

				this.root.add(obj)
				parts[tree.name] = obj

				for (const [name, cframe] of Object.entries(tree.attachments)) {
					attachments[name] = {
						origCFrame: cframe,
						cframe: cframe.clone(),
						bakedCFrame: cframe.clone(),
						parent: obj,
						name: name,
					}
				}

				return obj
			}

			const createJoints = (tree: RigTree, obj: RigPart, parentJoint?: RigJoint) => {
				for (const child of tree.children) {
					const { C0, C1 } = child
					const childObj = createPart(child)

					const joint: RigJoint = (joints[child.name] = {
						origC0: C0,
						origC1: C1,

						C0: C0.clone(),
						C1Inverse: C1.clone().invert(),

						bakedC0: C0.clone(),
						bakedC1Inverse: C1.clone().invert(),

						transform: new THREE.Matrix4(),

						layeredMatrix: new THREE.Matrix4(),
						matrixNoScale: new THREE.Matrix4(),
						skinnedNoScale: new THREE.Matrix4(),
						skinnedPoseMatrix: new THREE.Matrix4(),

						parent: parentJoint,
						name: child.JointName,
						part0: obj,
						part1: childObj,
					})

					createJoints(child, childObj, joint)
					this.sortedJointsArray.push(joint)
				}
			}

			const tree: RigTree | null =
				this.playerType === "R6"
					? RBXAvatarRigs.R6Tree
					: this.playerType === "R15"
						? RBXAvatarRigs.R15Tree
						: null

			if (tree) {
				createJoints(tree, createPart(tree))
			}

			this.sortedJointsArray.reverse()
			this._refreshBodyParts()
		}

		_refreshBodyParts() {
			if (!RBXAvatarRigs.loaded) {
				return
			}

			this.shouldRefreshBodyParts = false
			this.activeMaterials = []
			this._updateDefaultClothing()

			const attachmentOverride: Record<string, Record<string, PartAttachment>> = {}
			const clothingOverride: Record<string, string | null> = {}
			const bodypartOverride: Record<string, AssetBodyPart> = {}
			// A tool brings one per part.
			const accessories = new Map<number, Accessory[]>()
			const assets: AvatarAsset[] = []

			for (const asset of this.assets) {
				if (!asset.enabled) {
					continue
				}

				const state = asset.load(this.playerType)

				if (state.loaded) {
					asset.lastIndex = assets.length
					assets.push(asset)
				}
			}

			assets.sort((a, b) =>
				a.priority === b.priority ? a.lastIndex - b.lastIndex : a.priority - b.priority,
			)

			for (const asset of assets) {
				const state = asset.get(this.playerType)

				for (const bodypart of state.bodyparts) {
					bodypartOverride[bodypart.target] = bodypart
				}

				if (state.accessories.length) {
					accessories.set(asset.id, state.accessories)
				}

				for (const cloth of state.clothing) {
					clothingOverride[cloth.target] = cloth.texId
				}
			}

			for (const name of ["shirt", "pants", "tshirt", "face"] as const) {
				const source = this.sources[name]
				let texId = clothingOverride[name] || source.defaultImage || ""

				if (name === "face" && bodypartOverride["Head"]?.disableFace) {
					texId = ""
				}

				if (source.rbxTexId !== texId) {
					source.rbxTexId = texId
					source.setImage(null)

					if (texId) {
						AssetCache.loadImage(true, texId, (img: HTMLImageElement | null) => {
							if (!img) {
								return
							}

							if (source.rbxTexId === texId) {
								source.setImage(img)
							}
						})
					}
				}
			}

			if (this.playerType === "R15") {
				for (const bodypart of Object.values(bodypartOverride)) {
					for (const att of bodypart.attachments) {
						const override = (attachmentOverride[att.part] = attachmentOverride[att.part] || {})
						override[att.target] = att
					}
				}
			}

			for (const [attName, att] of Object.entries(this.attachments)) {
				const override = attachmentOverride[att.parent.name]?.[attName]
				att.cframe.copy(override?.cframe || att.origCFrame)
			}

			for (const joint of this.sortedJointsArray) {
				const overrideC0 = attachmentOverride[joint.part0.name]?.[`${joint.name}RigAttachment`]
				const overrideC1 = attachmentOverride[joint.part1.name]?.[`${joint.name}RigAttachment`]

				joint.C0.copy(overrideC0?.cframe || joint.origC0)
				joint.C1Inverse.copy(overrideC1?.cframe || joint.origC1).invert()
			}

			for (const part of Object.values(this.parts)) {
				const bodypart: BodyPart = bodypartOverride[part.name] || part.rbxDefaultBodypart

				if (part.rbxBodypart !== bodypart) {
					this.shouldRefreshLayeredClothing = true
					part.rbxBodypart = bodypart
				}

				if (this.playerType === "R15") {
					part.rbxScaleType = bodypart?.scaleType
					this.getScaleMod(part.name, part.rbxScaleType, null, part.rbxScaleMod)
				}

				if (!part.isMesh) {
					continue
				}

				const material = part.material
				const opacity = bodypart.opacity ?? 1

				if (material.opacity !== opacity) {
					material.opacity = opacity
					material.transparent = opacity < 1
					material.needsUpdate = true
				}

				const meshId = bodypart.meshId

				if (part.rbxMeshId !== meshId) {
					part.rbxMeshId = meshId
					delete part.rbxMeshLoading
					delete part.rbxMesh

					clearGeometry(part)

					if (part.name === "Head") {
						this.faceDecal.setMesh(null)
					}

					if (meshId) {
						part.rbxMeshLoading = meshId

						AssetCache.loadMesh(true, meshId, (mesh: Mesh | null) => {
							if (part.rbxMeshLoading === meshId) {
								delete part.rbxMeshLoading

								// A mesh that failed to parse is null. One bad asset can't take the preview down.
								if (!mesh) {
									return
								}

								const lod = (part.rbxMesh = getFirstLod(mesh))

								applyMesh(part, lod)

								if (part.name === "Head" && bodypart.projectedFace) {
									this.faceDecal.setMesh(lod)
								}
							}
						})
					}
				}

				// One part per body part decides the MeshPart.TextureId.
				let textureId = bodypart.texId

				switch (part.name) {
					case "LowerTorso":
						textureId = bodypartOverride["UpperTorso"]?.texId
						break
					case "LeftLowerArm":
					case "LeftHand":
						textureId = bodypartOverride["LeftUpperArm"]?.texId
						break
					case "RightLowerArm":
					case "RightHand":
						textureId = bodypartOverride["RightUpperArm"]?.texId
						break
					case "LeftLowerLeg":
					case "LeftFoot":
						textureId = bodypartOverride["LeftUpperLeg"]?.texId
						break
					case "RightLowerLeg":
					case "RightFoot":
						textureId = bodypartOverride["RightUpperLeg"]?.texId
						break
				}

				const sourceSlots: [MergeSource | undefined, string | null | undefined][] = [
					[this.sources.base[part.name], bodypart.baseTexId],
					[this.sources.parts[part.name], textureId],
					[this.sources.pbr[part.name], bodypart.colorMapId],
				]

				const mapSlots: [MaterialMap, string | null | undefined][] = [
					["normalMap", bodypart.normalMapId],
					["roughnessMap", bodypart.roughnessMapId],
					["metalnessMap", bodypart.metalnessMapId],
					["emissiveMap", bodypart.pbrEnabled ? bodypart.emissionMaskId : null],
				]

				useSurfaceEmission(material)

				srgb((bodypart.pbrEnabled && bodypart.surfaceColor) || [1, 1, 1], material.color)

				if (bodypart.pbrEnabled) {
					const pbrMap = this.pbrTexture(part.name)
					material.map = pbrMap ?? null
					material.needsUpdate = true

					// Body colour only shows under AlphaMode 0.
					pbrMap?.setSourceEnabled(0, bodypart.pbrAlphaMode === 0)

					if (bodypart.pbrAlphaMode === 1) {
						// AlphaMode.Transparent
						material.transparent = true
					}
				} else {
					material.map = bodypart.projectedFace
						? this.textures.projectedHead
						: (this.textures.parts[part.name] ?? null)
					material.needsUpdate = true
				}

				for (const [source, texId] of sourceSlots) {
					if (source) {
						showTexture(source, "texId", texId, (img) => source.setImage(img))
					}
				}

				for (const [prop, texId] of mapSlots) {
					showTexture(material, prop, texId, (img) => {
						material[prop]?.dispose()
						material[prop] = null

						if (img) {
							material[prop] = createTexture(img)
						}

						// Not before the mask, as a maskless emissive lights the whole mesh.
						if (prop === "emissiveMap") {
							emissiveColor(img ? (bodypart.emission ?? null) : null, material.emissive)
						}

						material.needsUpdate = true
					})
				}

				this.activeMaterials.push(material)
			}

			const jointNamed = (name: string) => must(this.joints[name], name)
			const partNamed = (name: string) => must(this.parts[name], name)

			const updateSizes = () => {
				for (const part of Object.values(this.parts)) {
					const scaleMod = part.rbxScaleMod

					part.rbxSize = part.rbxBodypart.size || part.rbxOrigSize
					part.rbxScale = part.rbxBodypart.scale || [1, 1, 1]

					if (this.playerType === "R15") {
						part.rbxSize = [
							part.rbxSize[0] * scaleMod.x,
							part.rbxSize[1] * scaleMod.y,
							part.rbxSize[2] * scaleMod.z,
						]

						part.rbxScale = [
							part.rbxScale[0] * scaleMod.x,
							part.rbxScale[1] * scaleMod.y,
							part.rbxScale[2] * scaleMod.z,
						]
					}

					if (part.isMesh) {
						part.scale.set(...part.rbxScale)
					}
				}

				for (const joint of Object.values(this.joints)) {
					scalePosition(joint.bakedC0.copy(joint.C0), joint.part0.rbxScaleMod)
					scalePosition(joint.bakedC1Inverse.copy(joint.C1Inverse), joint.part1.rbxScaleMod)
				}

				for (const att of Object.values(this.attachments)) {
					scalePosition(att.bakedCFrame.copy(att.cframe), att.parent.rbxScaleMod)
				}

				// Scales the root joint so the lowest hip lines up with the bottom of the root part.
				if (this.playerType === "R15") {
					const rootJoint = jointNamed("LowerTorso")
					const rightHip = jointNamed("RightUpperLeg")
					const leftHip = jointNamed("LeftUpperLeg")

					rootJoint.bakedC0.elements[13] =
						-rootJoint.bakedC1Inverse.elements[13] -
						Math.min(rightHip.bakedC0.elements[13], leftHip.bakedC0.elements[13]) -
						Math.max(0.05, rootJoint.part0.rbxSize[1]) / 2
				}
			}

			updateSizes()

			if (this.playerType === "R15") {
				let leftLegSize =
					-jointNamed("LeftUpperLeg").bakedC1Inverse.elements[13] -
					jointNamed("LeftLowerLeg").bakedC0.elements[13] -
					jointNamed("LeftLowerLeg").bakedC1Inverse.elements[13] -
					jointNamed("LeftFoot").bakedC0.elements[13] -
					jointNamed("LeftFoot").bakedC1Inverse.elements[13] +
					Math.max(0.05, partNamed("LeftFoot").rbxSize[1]) / 2

				let rightLegSize =
					-jointNamed("RightUpperLeg").bakedC1Inverse.elements[13] -
					jointNamed("RightLowerLeg").bakedC0.elements[13] -
					jointNamed("RightLowerLeg").bakedC1Inverse.elements[13] -
					jointNamed("RightFoot").bakedC0.elements[13] -
					jointNamed("RightFoot").bakedC1Inverse.elements[13] +
					Math.max(0.05, partNamed("RightFoot").rbxSize[1]) / 2

				if (leftLegSize >= 0.1 && rightLegSize >= 0.1) {
					const scale = rightLegSize / leftLegSize

					if (scale > 1) {
						partNamed("LeftUpperLeg").rbxScaleMod.y *= scale
						partNamed("LeftLowerLeg").rbxScaleMod.y *= scale
						partNamed("LeftFoot").rbxScaleMod.y *= scale
						leftLegSize = rightLegSize
					} else if (scale < 1) {
						partNamed("RightUpperLeg").rbxScaleMod.y /= scale
						partNamed("RightLowerLeg").rbxScaleMod.y /= scale
						partNamed("RightFoot").rbxScaleMod.y /= scale
						rightLegSize = leftLegSize
					}

					updateSizes()
				}

				const rootHeight =
					-jointNamed("LowerTorso").bakedC0.elements[13] -
					jointNamed("LowerTorso").bakedC1Inverse.elements[13] -
					Math.max(0.05, partNamed("HumanoidRootPart").rbxSize[1]) / 2

				let min = rootHeight - jointNamed("LeftUpperLeg").bakedC0.elements[13] + leftLegSize
				let max = rootHeight - jointNamed("RightUpperLeg").bakedC0.elements[13] + rightLegSize
				if (min < max) {
					;[min, max] = [max, min]
				}

				this.hipHeight = min >= max * 0.95 ? min : max
			} else {
				this.hipHeight = 2
			}

			for (const acc of this.accessories.splice(0, this.accessories.length)) {
				if (!accessories.get(acc.asset.id)?.includes(acc)) {
					acc.attachment = null
					acc.parent = null
					acc.effectsRuntime?.dispose()
					acc.effectsRuntime = null

					if (acc.obj.parent) {
						acc.obj.parent.remove(acc.obj)
					}

					// Still worn, as after a switch to R6 and back.
					if (!this.assets.includes(acc.asset)) {
						disposeObject(acc.obj)
					}

					if (acc.wrapLayer) {
						this.shouldRefreshLayeredClothing = true
					}
				}
			}

			// Roblox stands everything on the ground, so a tool's parts left below the feet take the ground down with them.
			const rootHeight = this.hipHeight + (this.parts["HumanoidRootPart"]?.rbxSize[1] ?? 0) / 2
			let groundDepth = 0

			for (const acc of Array.from(accessories.values()).flat()) {
				const meta = acc.asset.meta

				if (acc.wrapLayer) {
					if (!SETTINGS.get("general.previewLayeredClothing")) {
						continue
					}

					if (this.playerType !== "R15") {
						continue
					}
				}

				const attCFrame = new THREE.Matrix4()
				let attachment: RigAttachment | undefined
				let parent: RigPart | undefined

				if (acc.grip) {
					attachment =
						this.playerType === "R15" ? this.attachments["RightGripAttachment"] : undefined
					parent = attachment ? attachment.parent : this.parts["Right Arm"]
				} else if (acc.saved) {
					parent = this.parts["HumanoidRootPart"]
				} else {
					for (const att of acc.attachments) {
						const found = this.attachments[att.name]

						if (found) {
							attachment = found
							attCFrame.copy(att.cframe)
							break
						}
					}

					parent = attachment ? attachment.parent : this.parts["Head"]
				}

				if (!parent) {
					acc.attachment = null
					acc.parent = null
					acc.effectsRuntime?.dispose()
					acc.effectsRuntime = null

					if (acc.obj?.parent) {
						acc.obj.parent.remove(acc.obj)
					}

					continue
				}

				if (!acc.obj) {
					acc.obj = this.createAccessoryMesh(acc)
				}

				if (!isWorn(acc)) {
					continue
				}

				if (isToolPart(acc)) {
					// Tools keep their own size on any body.
					acc.obj.rbxScaleMod.set(1, 1, 1)
				} else {
					this.getScaleMod(parent.name, acc.scaleType, parent.rbxScaleType, acc.obj.rbxScaleMod)
				}

				// First: an adjusted position follows the body's scale, not the accessory's own.
				const offsetX = (meta?.position?.X ?? 0) * acc.obj.rbxScaleMod.x
				const offsetY = (meta?.position?.Y ?? 0) * acc.obj.rbxScaleMod.y
				const offsetZ = (meta?.position?.Z ?? 0) * acc.obj.rbxScaleMod.z

				if (meta?.scale) {
					acc.obj.rbxScaleMod.x *= meta.scale.X ?? 1
					acc.obj.rbxScaleMod.y *= meta.scale.Y ?? 1
					acc.obj.rbxScaleMod.z *= meta.scale.Z ?? 1
				}

				acc.obj.scale.set(...(acc.scale || [1, 1, 1])).multiply(acc.obj.rbxScaleMod)

				if (acc.grip) {
					const grip = this.playerType === "R15" ? (acc.attachmentGrip ?? acc.grip) : acc.grip
					acc.bakedCFrame.copy(attachment?.bakedCFrame ?? R6GripCFrame).multiply(grip)
				} else if (acc.saved) {
					acc.bakedCFrame
						.copy(this.playerType === "R6" ? R6RootFromSaved : tempMatrix.identity())
						.multiply(acc.saved.cframe)

					const e = acc.bakedCFrame.elements
					const [x, y, z] = acc.saved.size
					const bottom = e[13] - (Math.abs(e[1]) * x + Math.abs(e[5]) * y + Math.abs(e[9]) * z) / 2
					groundDepth = Math.max(groundDepth, -bottom - rootHeight)
				} else if (attachment) {
					acc.bakedCFrame
						.copy(attachment.bakedCFrame)
						.multiply(scalePosition(tempMatrix.copy(attCFrame), acc.obj.rbxScaleMod))
				} else {
					// A legacy hat's position is not scaled.
					acc.bakedCFrame.makeTranslation(0, 0.5, 0)

					if (acc.legacyHatCFrame) {
						acc.bakedCFrame.multiply(acc.legacyHatCFrame)
					}
				}

				acc.bakedCFrame.elements[12] += offsetX
				acc.bakedCFrame.elements[13] += offsetY
				acc.bakedCFrame.elements[14] += offsetZ

				if (meta?.rotation) {
					tempVector.setFromMatrixPosition(acc.bakedCFrame)
					acc.bakedCFrame.setPosition(0, 0, 0)

					acc.bakedCFrame.premultiply(
						tempMatrix.makeRotationFromEuler(
							tempEuler.set(
								((meta.rotation.X ?? 0) / 180) * Math.PI,
								((meta.rotation.Y ?? 0) / 180) * Math.PI,
								((meta.rotation.Z ?? 0) / 180) * Math.PI,
								"YXZ",
							),
						),
					)

					acc.bakedCFrame.setPosition(tempVector)
				}

				// The mesh offset is not scaled.
				if (acc.offset) {
					acc.bakedCFrame.multiply(tempMatrix.makeTranslation(...acc.offset))
				}

				acc.attachment = attachment
				acc.parent = parent

				if (!acc.obj.parent) {
					this.root.add(acc.obj)
				}

				this.accessories.push(acc)
				this.activeMaterials.push(acc.obj.material)
			}

			this.groundDepth = groundDepth
			this.updateToolHold()
		}

		/** AutoSkin clothing still rigid that no layered fit will skin. */
		staysRigid(acc: Accessory) {
			return (
				breaksWhenAnimated(acc) &&
				(this.playerType !== "R15" ||
					!SETTINGS.get("general.previewLayeredClothing") ||
					!!invalidLayeredAssetIds[acc.asset.id] ||
					!!this.layeredFitFailed)
			)
		}

		/** The body as the fit left it, skinned to the rig's joints. R15+ parts keep their own skin. Other parts are each one bone. */
		_bodySkinSources(): BodySkinSources {
			const names: string[] = []
			const indexOf = (name: string) => {
				let index = names.indexOf(name)
				if (index === -1) {
					index = names.length
					names.push(name)
				}
				return index
			}

			const sources: SkinSource[] = []
			const point = new THREE.Vector3()
			const scale = new THREE.Vector3()

			for (const part of Object.values(this.parts)) {
				const mesh = part.rbxMesh
				if (!mesh || !(part.name in this.joints)) {
					continue
				}

				const count = mesh.vertices.length / 3
				const positions = new Float32Array(count * 3)
				scale.fromArray(part.rbxScale)

				for (let i = 0; i < count; i++) {
					point
						.fromArray(mesh.vertices, i * 3)
						.multiply(scale)
						.applyMatrix4(part.layeredMatrix)
						.toArray(positions, i * 3)
				}

				const own = indexOf(part.name)
				let skinIndices: Uint16Array
				let skinWeights: Float32Array

				if (mesh.bones?.length && mesh.skinIndices && mesh.skinWeights) {
					// A bone without a joint, as R15+ spines and faces have, moves with the nearest jointed one above it.
					const boneIndex = mesh.bones.map((bone) => {
						let at: MeshBone | undefined = bone
						while (at && !(at.name && at.name in this.joints)) {
							at = at.parent
						}
						return at?.name ? indexOf(at.name) : own
					})

					skinIndices = Uint16Array.from(mesh.skinIndices, (index) => boneIndex[index] ?? own)
					skinWeights = mesh.skinWeights
				} else {
					skinIndices = new Uint16Array(count * 4).fill(own)
					skinWeights = new Float32Array(count * 4)

					for (let i = 0; i < count; i++) {
						skinWeights[i * 4] = 1
					}
				}

				sources.push({ positions, faces: mesh.faces, skinIndices, skinWeights })
			}

			return { names, surface: sampleSurface(sources, names.length) }
		}

		/**
		 * Raises the right arm while a tool is held, unless clothing on that arm can't follow it.
		 * Posed as in Roblox's 2D pictures, R15 also stands in its idle pose. A tool's ThumbnailPose then replaces the hold.
		 */
		updateToolHold() {
			const holding =
				this.accessories.some(isToolPart) &&
				!this.accessories.some((acc) => coversRightArm(acc) && this.staysRigid(acc))
			const posing =
				!!this.thumbnailPosing &&
				this.playerType === "R15" &&
				!this.accessories.some((acc) => this.staysRigid(acc))
			const pose =
				(holding && posing && this.accessories.find((acc) => acc.thumbnailPose)?.thumbnailPose) ||
				null
			const holdId =
				!holding || pose ? null : this.playerType === "R6" ? ToolHoldAnims.R6 : ToolHoldAnims.R15
			// Roblox's fallback idle pose gives way to a plain tool hold. An equipped idle's pose doesn't.
			const idleAsset = !posing ? null : (this.idleAnimation ?? (holdId ? null : 0))
			const key = `${holdId}/${idleAsset}`

			if (key === this.toolHold?.key && pose === this.toolHold.pose) {
				return
			}

			for (const track of this.toolHold?.tracks ?? []) {
				this.animator.stop(track)
				this.poseAnimator.stop(track)
			}

			if (!holdId && !pose && idleAsset === null) {
				this.toolHold = null
				return
			}

			const hold: NonNullable<Avatar["toolHold"]> = {
				key: key,
				pose: pose,
				tracks: [],
				loading: Promise.all([
					holdId && AssetCache.loadAnimation(holdId),
					idleAsset !== null && loadIdlePose(idleAsset),
				]).then(([holdAnim, idlePose]) => {
					if (this.toolHold !== hold) {
						return
					}

					for (const animator of [this.animator, this.poseAnimator]) {
						if (pose) {
							hold.tracks.push(animator.play(pose, { priority: 9, speed: 0 }))
						}

						if (holdAnim) {
							hold.tracks.push(animator.play(holdAnim))
						}

						if (idlePose) {
							// The mood is applied over the pose's face.
							const track = animator.play(
								{ ...idlePose.clip, faceControls: {} },
								{ priority: -1, speed: 0 },
							)
							track.timePosition = idlePose.time
							hold.tracks.push(track)
						}
					}
				}),
			}

			this.toolHold = hold
		}

		/**
		 * Grows box by every part's own box, as Roblox measures a model's extents: part sizes, not meshes.
		 * `only` limits it to the parts and accessories it picks. Accessories are picked by the part they hang from.
		 * `layered` false leaves out layered clothing, whose part box can be far bigger than what it wraps.
		 */
		expandByPartBoxes(
			box: THREE.Box3,
			{
				only,
				layered = true,
			}: { only?: (partName: string, accessory: boolean) => boolean; layered?: boolean } = {},
		) {
			const partMatrix = new THREE.Matrix4()
			const partSize = new THREE.Vector3()
			this.root.updateWorldMatrix(true, false)

			// Roblox leaves out see-through parts. That includes the HumanoidRootPart, which stays standing in a lying pose.
			for (const part of Object.values(this.parts)) {
				if (
					(part.rbxBodypart.opacity ?? 1) <= 0 ||
					part.name === "HumanoidRootPart" ||
					(only && !only(part.name, false))
				) {
					continue
				}

				partMatrix.multiplyMatrices(this.root.matrixWorld, part.matrixNoScale)
				// R6 parts keep the rig's size whatever mesh they wear.
				expandByPartBox(box, partMatrix, this.playerType === "R6" ? part.rbxOrigSize : part.rbxSize)
			}

			for (const acc of this.accessories) {
				if (
					!acc.parent ||
					!acc.size ||
					acc.opacity <= 0 ||
					(only && !only(acc.parent.name, true)) ||
					(!layered && acc.wrapLayer)
				) {
					continue
				}

				const limb = acc.parent
				const target = limb.rbxBodypart.wrapTarget

				// Roblox leaves a layered accessory's part at its own size, with its import origin on its body part's. Its attachment doesn't move it.
				if (this.playerType === "R15" && acc.wrapLayer && target) {
					placeLayeredPart(
						partMatrix,
						tempMatrix.multiplyMatrices(this.root.matrixWorld, limb.matrixNoScale),
						acc.attachment && limb.rbxBodypart.attachmentBones?.[acc.attachment.name],
						limb.rbxScaleMod,
						target,
						acc.wrapLayer,
					)

					expandByPartBox(box, partMatrix, acc.size)
					continue
				}

				partMatrix
					.multiplyMatrices(this.root.matrixWorld, acc.parent.matrixNoScale)
					.multiply(acc.bakedCFrame)

				// The mesh's offset moves the mesh, not the part.
				if (acc.offset) {
					partMatrix.multiply(
						tempMatrix.makeTranslation(-acc.offset[0], -acc.offset[1], -acc.offset[2]),
					)
				}

				expandByPartBox(
					box,
					partMatrix,
					partSize.fromArray(acc.size).multiply(acc.obj.rbxScaleMod).toArray(),
				)
			}

			return box
		}

		/** The accessory's mesh and material, its textures and mesh loading in. */
		createAccessoryMesh(acc: Accessory) {
			const opacity = acc.opacity ?? 1
			const surface = acc.material !== undefined ? materialSurface(acc.material) : null
			let material: THREE.MeshStandardMaterial

			if (acc.pbrEnabled) {
				const background = new MergeSource()
				const texture = new MergeSource()

				if (acc.pbrAlphaMode === 0) {
					background.setRGB(...acc.baseColor)
				}

				const pbrMaterial = new THREE.MeshStandardMaterial({
					transparent: opacity < 1 || acc.pbrAlphaMode === 1,
					opacity: opacity,
					map: new MergeTexture(16, 16, background, texture),
				})
				material = pbrMaterial

				srgb(acc.surfaceColor ?? [1, 1, 1], material.color)

				if (acc.emissionMaskId) {
					useSurfaceEmission(material)

					// Not before the mask, as a maskless emissive lights the whole mesh.
					AssetCache.loadImage(true, acc.emissionMaskId, (img: HTMLImageElement | null) => {
						if (!img) {
							return
						}

						emissiveColor(acc.emission ?? null, pbrMaterial.emissive)
						pbrMaterial.emissiveMap = createTexture(img)
						pbrMaterial.needsUpdate = true
					})
				}

				if (acc.colorMapId) {
					AssetCache.loadImage(true, acc.colorMapId, (img: HTMLImageElement | null) => {
						if (!img) {
							return
						}

						const size = textureSize(img)
						pbrMaterial.map?.dispose()
						pbrMaterial.map = new MergeTexture(size, size, background, texture)
						texture.setImage(img)
					})
				}

				if (acc.normalMapId) {
					AssetCache.loadImage(true, acc.normalMapId, (img: HTMLImageElement | null) => {
						if (!img) {
							return
						}

						pbrMaterial.normalMap = createTexture(img)
						pbrMaterial.needsUpdate = true
					})
				}

				if (acc.metalnessMapId) {
					AssetCache.loadImage(true, acc.metalnessMapId, (img: HTMLImageElement | null) => {
						if (!img) {
							return
						}

						pbrMaterial.metalnessMap = createTexture(img)
						pbrMaterial.needsUpdate = true
					})
				}

				if (acc.roughnessMapId) {
					AssetCache.loadImage(true, acc.roughnessMapId, (img: HTMLImageElement | null) => {
						if (!img) {
							return
						}

						pbrMaterial.roughnessMap = createTexture(img)
						pbrMaterial.needsUpdate = true
					})
				}
			} else if (surface) {
				material = new THREE.MeshStandardMaterial({
					transparent: opacity < 1,
					opacity: opacity,
					color: srgb(acc.baseColor),
					map: surface.map,
					normalMap: surface.normalMap,
					roughness: surface.roughness,
				})
			} else {
				const plainMaterial = new THREE.MeshStandardMaterial({
					transparent: opacity < 1,
					opacity: opacity,
					color: srgb(acc.baseColor),
				})
				material = plainMaterial

				if (acc.neon) {
					srgb(acc.baseColor, material.emissive)
				}

				if (acc.texId) {
					AssetCache.loadImage(true, acc.texId, (img: HTMLImageElement | null) => {
						if (!img) {
							return
						}

						// Roblox shows the part's colour where the texture is see-through.
						const size = textureSize(img)
						plainMaterial.map = new MergeTexture(
							size,
							size,
							MergeSource.fromRGB(...acc.baseColor),
							img,
						)
						srgb(acc.vertexColor ?? [1, 1, 1], plainMaterial.color)

						if (acc.neon) {
							plainMaterial.emissive.setRGB(1, 1, 1)
							plainMaterial.emissiveMap = plainMaterial.map
						}

						plainMaterial.needsUpdate = true
					})

					if (acc.vertexColor) {
						material.color.multiply(srgb(acc.vertexColor))
					}
				}
			}

			const obj = new RigMesh(material)
			// Shown once its mesh loads. A part with only effects has none to wait for.
			obj.visible = !acc.meshId && acc.effects.length > 0

			if (acc.meshId) {
				obj.rbxMeshLoading = acc.meshId

				AssetCache.loadMesh(true, acc.meshId, (loaded: Mesh | null) => {
					delete obj.rbxMeshLoading

					if (!loaded) {
						return
					}

					let lod = getFirstLod(loaded)
					acc.ownSkin = keepsOwnSkin(acc, lod)

					if (acc.wrapLayer?.autoSkin && !acc.ownSkin) {
						const { bones: _bones, skinIndices: _indices, skinWeights: _weights, ...rigid } = lod
						lod = rigid
					}

					obj.rbxMesh = lod
					applyMesh(obj, lod)
					hideUnfittedFace(acc, obj)

					if (acc.ownSkin) {
						this.updateToolHold()
					}
				})
			} else if (acc.primitive !== undefined) {
				const shape = primitiveMesh(acc.primitive)
				obj.rbxMesh = surface?.studs
					? materialUvs(shape, acc.scale ?? [1, 1, 1], surface.studs)
					: shape
				applyMesh(obj, obj.rbxMesh)
				// A see-through part is only there for its decals.
				material.visible = opacity > 0

				for (const decal of acc.decals ?? []) {
					obj.add(createDecal(shape, acc.scale ?? [1, 1, 1], decal))
				}
			}

			if (acc.wrapLayer) {
				this.shouldRefreshLayeredClothing = true
			}

			return obj
		}

		getLayeredRequest(): LayeredRequest | false | null {
			if (!SETTINGS.get("general.previewLayeredClothing")) {
				return false
			}
			if (this.playerType !== "R15") {
				return false
			}

			for (const asset of this.assets) {
				if (!asset.enabled) {
					continue
				}

				const state = asset.load(this.playerType)

				if (!state.loaded) {
					return false
				}
			}

			const accessories: LayeredAsset[] = []

			for (const acc of this.accessories) {
				if (acc.wrapLayer) {
					if (invalidLayeredAssetIds[acc.asset.id]) {
						continue
					}

					if (acc.obj.rbxMeshLoading) {
						return false
					}

					if (accessories.length >= 10) {
						// Full, so the first one of lower or equal priority goes.
						const index = accessories.findIndex(
							(x) =>
								!this.accessories.find(
									(acc2) =>
										acc2.asset.id === x.id && acc2.asset.priority > acc.asset.priority,
								),
						)

						if (index === -1) {
							continue
						}

						accessories.splice(index, 1)
					}

					accessories.push({
						id: acc.asset.id,
						meta: !invalidRenderMetaAssetIds[acc.asset.id] ? acc.asset.meta : undefined,
					})
				}
			}

			if (accessories.length === 0) {
				return null
			}

			const bodyparts: LayeredAsset[] = []

			for (const part of Object.values(this.parts)) {
				const asset = part.rbxBodypart.asset

				if (asset) {
					if (invalidLayeredAssetIds[asset.id]) {
						continue
					}

					if (part.rbxMeshLoading) {
						return false
					}

					if (!bodyparts.find((x) => x.id === asset.id)) {
						// Multiple parts can share the same asset
						bodyparts.push({ id: asset.id })
					}
				}
			}

			const scales = { ...this.scales }

			// Sorted so the same assets hash the same.
			accessories.sort((a, b) => b.id - a.id)
			bodyparts.sort((a, b) => b.id - a.id)

			const hashed = { scales, accessories, bodyparts }

			return { ...hashed, hash: hashString(JSON.stringify(hashed)) }
		}

		_refreshLayeredClothing() {
			this.shouldRefreshLayeredClothing = false

			const request = this.getLayeredRequest()

			if (request === false) {
				this.shouldRefreshLayeredClothing = true
			}

			if (!request) {
				// Nothing layered is worn any more. One still loading keeps its failure.
				if (request === null && this.layeredFitFailed) {
					this.layeredFitFailed = null
					this.layeredFailedRequest = null
				}

				if (this.layeredCurrentRequest || this.layeredFinishedRequest) {
					this.layeredFailedRequest = null
					this.layeredFinishedRequest = null
					this.layeredCurrentRequest = null

					this._showUnfitted()
					this.trigger("layeredRequestStateChanged", null)
				}
				return
			}

			if (request.hash === this.layeredCurrentRequest?.hash) {
				return
			}
			if (request.hash === this.layeredFailedRequest?.hash) {
				return
			}

			this.layeredFailedRequest = null
			this.layeredFinishedRequest = null
			this.layeredCurrentRequest = request
			this.layeredFitFailed = null

			for (const part of Object.values(this.parts)) {
				if (part.rbxLayered && part.rbxMesh) {
					applyMesh(part, part.rbxMesh)
				}
			}

			this.trigger("layeredRequestStateChanged", "fetching")

			void this._fetchLayeredClothing(request)
				.catch((err: unknown): LayeredOutcome => {
					if (IS_DEV_MODE) {
						console.error("Layered fit failed", err)
					}
					return { kind: "failed", reason: "badAnswer" }
				})
				.then((outcome) => {
					if (this.layeredCurrentRequest !== request || outcome.kind === "stale") {
						return
					}
					this.layeredCurrentRequest = null

					if (outcome.kind === "done") {
						this.layeredFinishedRequest = request
					} else if (outcome.kind === "invalidAssets") {
						// The next request leaves out what Roblox refused.
						this.shouldRefreshLayeredClothing = true
					} else if (outcome.kind === "retry") {
						this.layeredFailedRequest = request

						setTimeout(() => {
							if (this.layeredFailedRequest === request) {
								this.layeredFailedRequest = null
								this.shouldRefreshLayeredClothing = true
							}
						}, 2000)
					} else {
						if (IS_DEV_MODE) {
							console.log(`Layered fit failed: ${outcome.reason}`)
						}

						this.layeredFailedRequest = request
						this.layeredFitFailed = outcome.reason
						this._showUnfitted()
						this.trigger("loadFailed")
					}

					// Without a fit, AutoSkin clothing stays rigid and the poses it would break are dropped.
					this.updateToolHold()
					this.trigger("layeredRequestStateChanged", null)
				})
		}

		/** Layered clothing and the body back to their own meshes, as without a fit. */
		_showUnfitted() {
			for (const part of Object.values(this.parts)) {
				if (part.rbxLayered && part.rbxMesh) {
					applyMesh(part, part.rbxMesh)
				}
			}

			for (const acc of this.accessories) {
				if (acc.obj.rbxLayered && acc.obj.rbxMesh) {
					applyMesh(acc.obj, acc.obj.rbxMesh)
					hideUnfittedFace(acc, acc.obj)
				}
			}
		}

		async _fetchLayeredClothing(request: LayeredRequest): Promise<LayeredOutcome> {
			const cacheKey = `btrLayeredCache-${request.hash}` as const
			const cachedHash = btrLocalStorage.getItem(cacheKey)
			let objFile = cachedHash ? objCache.get(cachedHash) : undefined

			if (!objFile) {
				const body = {
					avatarDefinition: {
						assets: [
							{ id: 11187668197 }, // anchor
							...request.accessories,
							...request.bodyparts,
						],
						bodyColors: {
							headColor: "FFFFFF",
							leftArmColor: "FFFFFF",
							leftLegColor: "FFFFFF",
							rightArmColor: "FFFFFF",
							rightLegColor: "FFFFFF",
							torsoColor: "FFFFFF",
						},
						scales: request.scales,
						playerAvatarType: {
							playerAvatarType: "R15",
						},
					},
					thumbnailConfig: {
						thumbnailId: 3,
						thumbnailType: "3d",
						size: "420x420",
					},
				}

				// Sorted in case Roblox's cache cares about the order.
				body.avatarDefinition.assets.sort((a, b) => b.id - a.id)

				if (!cachedHash) {
					await delay(200)
					if (this.layeredCurrentRequest !== request) {
						return { kind: "stale" }
					}
				}

				const fit = await fitLayered({
					render: (variant) => {
						// The fit doesn't use colours, and another one makes Roblox render afresh.
						const headColor = `FFFF${(0xff - variant).toString(16).toUpperCase()}`
						const payload = { ...body, avatarDefinition: { ...body.avatarDefinition } }
						payload.avatarDefinition.bodyColors = {
							...body.avatarDefinition.bodyColors,
							headColor,
						}

						return api.avatar.render(
							{ request: payload },
							{ timeout: FIT_REQUEST_TIMEOUT, paced: true },
						)
					},
					fetchFile: (url) => fetchFile(url, { signal: AbortSignal.timeout(FIT_REQUEST_TIMEOUT) }),
					objUrl: (hash) => AssetCache.getHashUrl(hash, "t"),
					wait: (ms) => delay(ms),
					now: () => Date.now(),
					isCurrent: () => this.layeredCurrentRequest === request,
					noteErrors: noteRenderErrors,
					cachedHash,
				})

				if (fit.kind !== "done") {
					if (fit.kind === "failed") {
						btrLocalStorage.removeItem(cacheKey)
					}
					return fit
				}

				btrLocalStorage.setItem(cacheKey, fit.hash, { expires: Date.now() + LAYERED_FIT_KEPT_FOR })
				objCache.set(fit.hash, fit.obj, fit.obj.length * 2)
				objFile = fit.obj
			}

			const lines = objFile.split("\n")
			const groups: ObjGroup[] = []

			let vertexCounter = 1
			let group: ObjGroup | undefined

			for (const line of lines) {
				if (line.startsWith("g ")) {
					const name = line.slice(2)

					group = {
						name: name,
						vertices: [],
						uvs: [],
						faces: [],
						normals: [],
						vertexStartIndex: vertexCounter,
					}
					groups.push(group)
				} else if (!group) {
					continue
				} else if (line.startsWith("f ")) {
					const a = line.slice(2).trim().split(/ |\//g)

					group.faces.push(
						Number(a[0]) - group.vertexStartIndex,
						Number(a[3]) - group.vertexStartIndex,
						Number(a[6]) - group.vertexStartIndex,
					)
				} else if (line.startsWith("v ")) {
					const pieces = line.split(" ")
					group.vertices.push(Number(pieces[1]), Number(pieces[2]), Number(pieces[3]))
					vertexCounter += 1
				} else if (line.startsWith("vt ")) {
					const pieces = line.split(" ")
					group.uvs.push(Number(pieces[1]), Number(pieces[2]))
				} else if (line.startsWith("vn ")) {
					const pieces = line.split(" ")
					group.normals.push(Number(pieces[1]), Number(pieces[2]), Number(pieces[3]))
				}
			}

			const rootPart = must(this.parts["HumanoidRootPart"], "HumanoidRootPart")
			rootPart.layeredMatrix.copy(rootPart.matrixNoScale)

			for (const joint of this.sortedJointsArray) {
				joint.layeredMatrix.multiplyMatrices(joint.part0.layeredMatrix, joint.bakedC0)
				joint.part1.layeredMatrix.multiplyMatrices(joint.layeredMatrix, joint.bakedC1Inverse)
			}

			const anchor = groups.find(
				(x) =>
					x.name.startsWith("Handle") &&
					x.faces.length === 36 &&
					hashString(JSON.stringify([x.faces, x.uvs])) === "4734F03A",
			)
			if (!anchor) {
				if (IS_DEV_MODE) {
					console.log("Found no anchor")
				}

				btrLocalStorage.removeItem(cacheKey)
				return { kind: "failed", reason: "badAnswer" }
			}

			groups.splice(groups.indexOf(anchor), 1)

			const attachment = this.attachments["HatAttachment"]
			// The rig may not be built yet, or rebuilt since the request went out.
			if (!attachment?.parent) {
				return { kind: "retry" }
			}

			const scaleMod = this.getScaleMod(
				attachment.parent.name,
				"Classic",
				attachment.parent.rbxScaleType,
			)
			const bakedCFrame = scalePosition(
				new THREE.Matrix4().makeTranslation(
					-0.01328277587890625,
					-0.5544552803039551,
					-0.65679931640625,
				),
				scaleMod,
			)

			// The render turns the anchor by its attachment too, while the body there stays upright.
			const anchorMatrix = attachment.parent.layeredMatrix
				.clone()
				.multiply(attachment.bakedCFrame)
				.multiply(bakedCFrame)
				.multiply(tempMatrix.extractRotation(attachment.bakedCFrame).invert())

			const min: Vec3 = [Infinity, Infinity, Infinity]
			const max: Vec3 = [-Infinity, -Infinity, -Infinity]

			for (let i = 0; i < anchor.vertices.length; i += 3) {
				const x = anchor.vertices[i] ?? NaN
				const y = anchor.vertices[i + 1] ?? NaN
				const z = anchor.vertices[i + 2] ?? NaN

				min[0] = Math.min(min[0], x)
				min[1] = Math.min(min[1], y)
				min[2] = Math.min(min[2], z)

				max[0] = Math.max(max[0], x)
				max[1] = Math.max(max[1], y)
				max[2] = Math.max(max[2], z)
			}

			const inverseRenderMatrix = new THREE.Matrix4()
				.makeTranslation((max[0] + min[0]) / 2, (max[1] + min[1]) / 2, (max[2] + min[2]) / 2)
				.invert()
				.premultiply(anchorMatrix)

			// The character seems to sit at (0, 100.01 + AABB.Size.Y / 2, 0). The anchor may not be needed.

			const transform = new THREE.Matrix4()
			const vertex = new THREE.Matrix4()
			const position = new THREE.Vector3()

			const fullBox: UVBox = [0, 0, 1, 1]
			const uvBoxes: Record<string, UVBox> = {
				torso: [0 / 916, 296 / 568, 388 / 916, 272 / 568],
				head: [132 / 916, 0 / 568, 256 / 916, 296 / 568],
				leftarm: [388 / 916, 284 / 568, 264 / 916, 284 / 568],
				rightarm: [652 / 916, 284 / 568, 264 / 916, 284 / 568],
				leftleg: [388 / 916, 0 / 568, 264 / 916, 284 / 568],
				rightleg: [652 / 916, 0 / 568, 264 / 916, 284 / 568],
			}

			const getGroupMatch = (mesh: Mesh, group: ObjGroup, box: UVBox) => {
				if (group.uvs.length !== mesh.uvs.length) {
					return null
				}

				const [x0, y0, width, height] = box

				for (let i = 0, len = group.uvs.length; i < len; i += 2) {
					const u = ((group.uvs[i] ?? NaN) - x0) / width
					const v = ((group.uvs[i + 1] ?? NaN) - y0) / height

					const u2 = mesh.uvs[i] ?? NaN
					const v2 = mesh.uvs[i + 1] ?? NaN

					if (Math.abs(u2 - u) > 0.01 || Math.abs(v2 - v) > 0.01) {
						return null
					}
				}

				return true
			}

			const getGroupMatchPartial = (mesh: Mesh, group: ObjGroup, box: UVBox) => {
				if (group.uvs.length > mesh.uvs.length) {
					return null
				}

				const [x0, y0, width, height] = box
				const mapping: number[] = []

				let search = 0

				outer: for (let i = 0, len = group.uvs.length; i < len; i += 2) {
					const u = ((group.uvs[i] ?? NaN) - x0) / width
					const v = ((group.uvs[i + 1] ?? NaN) - y0) / height

					while (search < mesh.uvs.length) {
						const u2 = mesh.uvs[search] ?? NaN
						const v2 = mesh.uvs[search + 1] ?? NaN

						search += 2

						if (Math.abs(u2 - u) < 0.01 && Math.abs(v2 - v) < 0.01) {
							mapping.push(search / 2 - 1)
							continue outer
						}
					}

					return null
				}

				return mapping
			}

			/** The group's centre, from up to about 50 of its vertices. */
			const centreOf = (group: ObjGroup, out: THREE.Vector3) => {
				const step = Math.max(1, Math.floor(group.vertices.length / 3 / 50)) * 3
				let x = 0,
					y = 0,
					z = 0,
					count = 0

				for (let i = 0; i < group.vertices.length; i += step) {
					x += group.vertices[i] ?? NaN
					y += group.vertices[i + 1] ?? NaN
					z += group.vertices[i + 2] ?? NaN
					count += 1
				}

				return out.set(x / count, y / count, z / count)
			}

			const distanceTo = (group: ObjGroup, matrix: THREE.Matrix4) =>
				centreOf(group, tempVector).distanceToSquared(position.setFromMatrixPosition(matrix))

			/** Whether the group sits inside the part, which makes it the part as a mesh not loaded here. */
			const isWithin = (group: ObjGroup, part: RigPart) => {
				transform.copy(part.layeredMatrix).invert().multiply(inverseRenderMatrix)
				const local = centreOf(group, tempVector).applyMatrix4(transform)

				return part.rbxSize.every((size, axis) => Math.abs(local.getComponent(axis)) <= size / 2)
			}

			const playerGroups = groups.filter((x) => x.name.startsWith("Player"))
			const unmatchedParts: PartMesh[] = []
			let numEmptyPartsAccepted = 15 - playerGroups.length

			for (const part of Object.values(this.parts)) {
				const mesh = part.rbxMesh
				if (!mesh || !(part instanceof PartMesh)) {
					continue
				}

				const partBox =
					uvBoxes[
						part.name
							.replace(/Upper|Lower/g, "")
							.replace(/Hand/g, "Arm")
							.replace(/Foot/g, "Leg")
							.toLowerCase()
					]
				const matches: { group: ObjGroup; mapping: number[] }[] = []

				for (const group of playerGroups) {
					const mapping =
						(partBox && getGroupMatchPartial(mesh, group, partBox)) ||
						getGroupMatchPartial(mesh, group, fullBox)

					if (mapping) {
						matches.push({ group, mapping })
					}
				}

				if (matches.length >= 2) {
					// Several match: pick the one closest to where the part should be.
					let closestDistance = Infinity
					let closest: (typeof matches)[number] | undefined

					for (const match of matches) {
						const distance = distanceTo(match.group, part.layeredMatrix)

						if (distance < closestDistance) {
							closestDistance = distance
							closest = match
						}
					}

					matches.splice(0, matches.length, must(closest, "closest group"))
				}

				const match = matches[0]

				if (match) {
					const { group, mapping } = match
					playerGroups.splice(playerGroups.indexOf(group), 1) // only match each group once

					transform.copy(part.layeredMatrix).invert().multiply(inverseRenderMatrix)

					// Vertex order matters for skinning, so vertices are updated in place.
					const vertices = mesh.vertices.slice()
					const normals = mesh.normals.slice()

					for (let index = 0; index < group.vertices.length; index += 3) {
						const mapped = mapping[index / 3]
						if (mapped === undefined) {
							continue
						}

						const mappedIndex = mapped * 3

						vertex
							.makeTranslation(
								group.vertices[index + 0] ?? NaN,
								group.vertices[index + 1] ?? NaN,
								group.vertices[index + 2] ?? NaN,
							)
							.premultiply(transform)

						vertices[mappedIndex + 0] = vertex.elements[12] / part.rbxScale[0]
						vertices[mappedIndex + 1] = vertex.elements[13] / part.rbxScale[1]
						vertices[mappedIndex + 2] = vertex.elements[14] / part.rbxScale[2]

						const normal = tempVector
							.set(
								group.normals[index + 0] ?? NaN,
								group.normals[index + 1] ?? NaN,
								group.normals[index + 2] ?? NaN,
							)
							.transformDirection(transform)

						normals[mappedIndex + 0] = normal.x
						normals[mappedIndex + 1] = normal.y
						normals[mappedIndex + 2] = normal.z
					}

					// Face order doesn't seem to matter, so the group's faces are used with mapped indices.
					const faces = Uint32Array.from(group.faces)

					for (let i = 0; i < faces.length; i++) {
						faces[i] = mapping[faces[i] ?? 0] ?? 0
					}

					part.geometry.setAttribute("position", new THREE.BufferAttribute(vertices, 3))
					part.geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3))
					part.geometry.setIndex(new THREE.BufferAttribute(faces, 1))
				} else {
					unmatchedParts.push(part)
				}

				part.rbxLayered = {
					wrapTarget: part.rbxBodypart.wrapTarget || part.rbxDefaultBodypart.wrapTarget,
				}
			}

			for (const part of unmatchedParts) {
				// The render's default head is another mesh than ours, so that part keeps its own.
				const group = playerGroups.find((x) => isWithin(x, part))

				if (group) {
					playerGroups.splice(playerGroups.indexOf(group), 1)
					continue
				}

				// A part that HSR hides entirely is left out of the render.
				if (numEmptyPartsAccepted > 0) {
					numEmptyPartsAccepted -= 1
				} else {
					if (IS_DEV_MODE) {
						const left = playerGroups.map((x) => `${x.name} (${x.uvs.length / 2})`).join(", ")
						console.log(
							`Failed to find match for bodypart ${part.name} in render ${request.hash}: its mesh has ${(part.rbxMesh?.uvs.length ?? 0) / 2} vertices, unmatched groups: ${left || "none"}`,
						)
					}

					request.failedToResolveAllAccessories = true
				}

				part.geometry.deleteAttribute("position")
				part.geometry.deleteAttribute("normal")
				part.geometry.deleteAttribute("uv")
				part.geometry.setIndex(null)
			}

			const handleGroups = groups.filter((x) => x.name.startsWith("Handle"))
			let bodySkin: BodySkinSources | undefined
			let numEmptyAccessoriesAccepted = request.accessories.length - handleGroups.length

			for (const acc of this.accessories) {
				const obj = acc.obj
				const mesh = obj.rbxMesh

				if (!mesh || !request.accessories.find((x) => x.id === acc.asset.id)) {
					continue
				}

				// mapping: the mesh vertex of each group vertex, or null when they are the same.
				const matches: { group: ObjGroup; mapping: number[] | null }[] = []

				for (const group of handleGroups) {
					if (getGroupMatch(mesh, group, fullBox)) {
						matches.push({ group, mapping: null })
					}
				}

				// Some meshes come back with fewer vertices, the rest still in order.
				if (matches.length === 0) {
					for (const group of handleGroups) {
						// A small group could match a big mesh's uvs by chance.
						const mapping =
							group.uvs.length * 2 >= mesh.uvs.length &&
							getGroupMatchPartial(mesh, group, fullBox)

						if (mapping) {
							matches.push({ group, mapping })
						}
					}
				}

				// Autoskinned meshes sometimes come back with their uvs reordered.
				const doAutoSkinHack = matches.length === 0 && !!acc.wrapLayer?.autoSkin

				if (doAutoSkinHack) {
					for (const group of handleGroups) {
						if (group.uvs.length === mesh.uvs.length) {
							matches.push({ group, mapping: null })
						}
					}
				}

				// The render can split a skinned mesh into pieces. Shared vertices are copied and every face is kept.
				if (matches.length === 0) {
					obj.layeredMatrix.multiplyMatrices(
						must(acc.parent, "parent").layeredMatrix,
						acc.bakedCFrame,
					)
					transform.copy(obj.layeredMatrix).invert().multiply(inverseRenderMatrix)

					for (const group of handleGroups) {
						if (group.faces.length !== mesh.faces.length || group.uvs.length <= mesh.uvs.length) {
							continue
						}

						const local = new Float32Array(group.vertices.length)
						for (let i = 0; i < group.vertices.length; i += 3) {
							tempVector.fromArray(group.vertices, i).applyMatrix4(transform).toArray(local, i)
						}

						const mapping = matchVerticesByUv(mesh.uvs, mesh.vertices, group.uvs, local)
						if (mapping) {
							matches.push({ group, mapping })
						}
					}
				}

				const ownGroup =
					matches.length === 0 &&
					(acc.asset.assetTypeId === AssetType.EyebrowAccessory ||
						acc.asset.assetTypeId === AssetType.EyelashAccessory)
						? handleGroups.find(
								(x) =>
									x.faces.length === mesh.faces.length && x.uvs.length >= mesh.uvs.length,
							)
						: undefined

				if (ownGroup) {
					// Untextured brows and lashes come back with other uvs, so the render's own vertices are kept.
					handleGroups.splice(handleGroups.indexOf(ownGroup), 1)

					obj.layeredMatrix.multiplyMatrices(
						must(acc.parent, "parent").layeredMatrix,
						acc.bakedCFrame,
					)
					transform.copy(obj.layeredMatrix).invert().multiply(inverseRenderMatrix)
					applyRenderedShape(obj, mesh, ownGroup, transform)

					obj.rbxLayered = {
						wrapLayer: acc.wrapLayer,
						initialScale: acc.parent?.rbxScaleMod?.clone(),
					}
					continue
				}

				if (matches.length === 0) {
					if (numEmptyAccessoriesAccepted > 0) {
						numEmptyAccessoriesAccepted -= 1
					} else {
						if (IS_DEV_MODE) {
							const left = handleGroups.map((x) => `${x.name} (${x.uvs.length / 2})`).join(", ")
							console.log(
								`Could not resolve asset ${acc.asset.id} in render ${request.hash}: its mesh has ${mesh.uvs.length / 2} vertices, unmatched groups: ${left || "none"}`,
							)
						}

						request.failedToResolveAllAccessories = true
					}
				}

				if (matches.length >= 2) {
					// Several match: pick the one closest to where the part should be.
					let closestDistance = Infinity
					let closest: (typeof matches)[number] | undefined

					for (const match of matches) {
						const distance = distanceTo(match.group, obj.layeredMatrix)

						if (distance < closestDistance) {
							closestDistance = distance
							closest = match
						}
					}

					matches.splice(0, matches.length, must(closest, "closest group"))
				}

				const match = matches[0]

				if (match) {
					const { group, mapping } = match
					handleGroups.splice(handleGroups.indexOf(group), 1) // only match each group once

					const vertices = mesh.vertices.slice()
					const normals = mesh.normals.slice()

					obj.layeredMatrix.multiplyMatrices(
						must(acc.parent, "parent").layeredMatrix,
						acc.bakedCFrame,
					)
					transform.copy(obj.layeredMatrix).invert().multiply(inverseRenderMatrix)

					for (let i = 0; i < group.vertices.length; i += 3) {
						const j = mapping ? (mapping[i / 3] ?? 0) * 3 : i

						vertex
							.makeTranslation(
								group.vertices[i + 0] ?? NaN,
								group.vertices[i + 1] ?? NaN,
								group.vertices[i + 2] ?? NaN,
							)
							.premultiply(transform)

						vertices[j + 0] = vertex.elements[12]
						vertices[j + 1] = vertex.elements[13]
						vertices[j + 2] = vertex.elements[14]

						const normal = tempVector
							.set(
								group.normals[i + 0] ?? NaN,
								group.normals[i + 1] ?? NaN,
								group.normals[i + 2] ?? NaN,
							)
							.transformDirection(transform)

						normals[j + 0] = normal.x
						normals[j + 1] = normal.y
						normals[j + 2] = normal.z
					}

					obj.geometry.setAttribute("position", new THREE.BufferAttribute(vertices, 3))
					obj.geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3))

					if (doAutoSkinHack) {
						// The render may have scrambled the uvs.
						obj.geometry.setAttribute(
							"uv",
							new THREE.BufferAttribute(Float32Array.from(group.uvs), 2),
						)

						if (obj.skinned && mesh.skinIndices && mesh.skinWeights) {
							reorderSkin(obj, mesh, group.uvs)
						}
					}

					// Hidden faces are dropped. Face order doesn't matter.
					const faces = Uint32Array.from(group.faces)

					if (mapping) {
						for (let i = 0; i < faces.length; i++) {
							faces[i] = mapping[faces[i] ?? 0] ?? 0
						}
					}

					obj.geometry.setIndex(new THREE.BufferAttribute(faces, 1))

					if (takesBodySkin(acc)) {
						bodySkin ??= this._bodySkinSources()
						applyBodySkin(obj, bodySkin)
					}

					if (isFaceMakeup(acc)) {
						obj.visible = true
					}
				} else {
					// Its skin goes too: three reads the vertex count of a skinned mesh even when it's empty.
					clearGeometry(obj)
				}

				obj.rbxLayered = {
					wrapLayer: acc.wrapLayer,
					initialScale: acc.parent?.rbxScaleMod?.clone(),
				}
			}

			return { kind: "done" }
		}
	}

	return {
		Avatar,

		LocalAssets,
		R6BodyPartNames,
		R15BodyPartNames,

		CFrameToMatrix4,
		applyMesh,
	}
})()
