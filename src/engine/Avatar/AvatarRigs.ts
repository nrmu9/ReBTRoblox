import * as THREE from "three"
import { AssetCache } from "@/engine/AssetCache"
import { isCFrameTuple, isVector3Tuple, type Vector3Tuple } from "@/engine/types"
import { RBXAvatar } from "@/engine/Avatar/Avatar"
import { RBXInstance } from "@/engine/Parser/ModelParser"
import { must } from "@/util"

export interface RigWrapTarget {
	cageMeshId: string
	cageOrigin: THREE.Matrix4
	importOrigin: THREE.Matrix4
	stiffness: number
}

/** A part of the default rig, as read from characterModels.rbxm. */
export interface RigTree {
	name: string
	children: RigTreeChild[]
	attachments: Record<string, THREE.Matrix4>
	origSize: Vector3Tuple
	wrapTarget?: RigWrapTarget
	meshId?: string | undefined
	/** Its face decal is projected onto its front, as its uvs are laid out for a dynamic head. */
	projectedFace?: boolean
}

/** A part joined to its parent by a Motor6D. */
export type RigJointFields = { JointName: string; C0: THREE.Matrix4; C1: THREE.Matrix4 }
export type RigTreeChild = RigTree & RigJointFields

/** Roblox's bare R15 head (characterR15DynamicHeadV2.rbxm), less the TextureID its 2D renders leave off under a classic face. */
const DefaultHeadR15 = {
	meshId: "rbxassetid://123480233606534",
	size: [1.196195125579834, 1.2029438018798828, 1.1979091167449951],
	neck: [0, -0.586, 0],
	attachments: {
		FaceCenterAttachment: [0, -0.094, 0],
		FaceFrontAttachment: [0, 0, -0.6],
		HairAttachment: [0, 0.6, 0],
		HatAttachment: [0, 0.6, 0],
	},
	cageMeshId: "rbxassetid://76523574292282",
	cageOrigin: [0, 0.0353240966796875, 0.012235403060913086],
	// Not known from the file. Roblox's renders put the frame it makes with cageOrigin on the mesh's Root bone.
	importOrigin: [0, -2.5723741, -0.0122254],
} as const satisfies {
	meshId: string
	size: Vector3Tuple
	neck: Vector3Tuple
	attachments: Record<string, Vector3Tuple>
	cageMeshId: string
	cageOrigin: Vector3Tuple
	importOrigin: Vector3Tuple
}

const findChild = (tree: RigTree, name: string): RigTreeChild | null => {
	for (const child of tree.children) {
		const found = child.name === name ? child : findChild(child, name)

		if (found) {
			return found
		}
	}

	return null
}

const useDefaultHead = (head: RigTreeChild) => {
	const at = (position: Vector3Tuple) => new THREE.Matrix4().makeTranslation(...position)

	head.meshId = DefaultHeadR15.meshId
	head.projectedFace = true
	head.origSize = [...DefaultHeadR15.size]
	head.C1 = at(DefaultHeadR15.neck)
	head.wrapTarget = {
		cageMeshId: DefaultHeadR15.cageMeshId,
		cageOrigin: at(DefaultHeadR15.cageOrigin),
		importOrigin: at(DefaultHeadR15.importOrigin),
		stiffness: 0,
	}

	for (const [name, position] of Object.entries(DefaultHeadR15.attachments)) {
		head.attachments[name] = at(position)
	}
}

// Instances keep their properties as own fields, named as in the file.
const field = (inst: RBXInstance, name: string): unknown => inst[name]

const textField = (inst: RBXInstance, name: string): string | undefined => {
	const value = field(inst, name)
	return typeof value === "string" ? value : undefined
}

const cframeField = (inst: RBXInstance, name: string) => {
	const value = field(inst, name)

	if (!isCFrameTuple(value)) {
		throw new TypeError(`${name} is not a CFrame`)
	}

	return value
}

const vector3Field = (inst: RBXInstance, name: string) => {
	const value = field(inst, name)

	if (!isVector3Tuple(value)) {
		throw new TypeError(`${name} is not a Vector3`)
	}

	return value
}

const instField = (inst: RBXInstance, name: string): RBXInstance => {
	const value = field(inst, name)

	if (!(value instanceof RBXInstance)) {
		throw new TypeError(`${name} is not an instance`)
	}

	return value
}

const matrixOf = (inst: RBXInstance, name: string) => RBXAvatar.CFrameToMatrix4(...cframeField(inst, name))

interface AvatarRigs {
	R6Tree: RigTree | null
	R15Tree: RigTree | null
	loadPromise: Promise<void> | null
	loaded: boolean
	load(): Promise<void>
}

export const RBXAvatarRigs = (() => {
	// Read when used: Avatar imports this module, so RBXAvatar is unset while it first runs.
	const localAsset = (name: string): string | undefined => RBXAvatar.LocalAssets[name]

	const RecurseTree = (model: RBXInstance) => {
		const parts: Record<string, RigTree> = {}

		const recursePart = (part: RBXInstance): RigTree => {
			const partName = textField(part, "Name") ?? ""
			const known = parts[partName]

			if (known) {
				return known
			}

			const partData: RigTree = {
				name: partName,
				children: [],
				attachments: {},
				origSize: [...vector3Field(part, field(part, "size") ? "size" : "Size")],
			}

			parts[partName] = partData

			for (const item of part.Children) {
				const className = textField(item, "ClassName")
				const itemName = textField(item, "Name") ?? ""

				if (className === "Attachment" && !itemName.endsWith("RigAttachment")) {
					partData.attachments[itemName] = matrixOf(item, "CFrame")
				} else if (className === "WrapTarget") {
					const stiffness = field(item, "Stiffness")

					partData.wrapTarget = {
						cageMeshId: textField(item, "CageMeshId") ?? "",
						cageOrigin: matrixOf(item, "CageOrigin"),
						importOrigin: field(item, "ImportOrigin")
							? matrixOf(item, "ImportOrigin")
							: new THREE.Matrix4(),
						stiffness: typeof stiffness === "number" ? stiffness : 0,
					}
				} else if (className === "Motor6D") {
					const part0Data = recursePart(instField(item, "Part0"))
					const part1Data = recursePart(instField(item, "Part1"))

					const joint: RigJointFields = {
						JointName: itemName,
						C0: matrixOf(item, "C0"),
						C1: matrixOf(item, "C1"),
					}

					part0Data.children.push(Object.assign(part1Data, joint))

					if (itemName === "Root" || itemName === "Neck") {
						part0Data.attachments[`${itemName}RigAttachment`] = matrixOf(item, "C0")
					} else {
						part1Data.attachments[`${itemName}RigAttachment`] = matrixOf(item, "C1")
					}
				}
			}

			if (textField(part, "ClassName") === "MeshPart") {
				partData.meshId = textField(part, "MeshID") ?? textField(part, "MeshId")
			} else if (partName === "Head") {
				partData.meshId = localAsset(`res/previewer/heads/head.mesh`)
			} else if (RBXAvatar.R6BodyPartNames.indexOf(partName) !== -1) {
				const fname = partName.toLowerCase().replace(/\s/g, "")
				partData.meshId = localAsset(`res/previewer/meshes/${fname}.mesh`)
			}

			return partData
		}

		for (const item of model.Children) {
			const className = textField(item, "ClassName")

			if (className === "Part" || className === "MeshPart") {
				recursePart(item)
			}
		}

		return parts["HumanoidRootPart"] ?? null
	}

	const rigs: AvatarRigs = {
		R6Tree: null,
		R15Tree: null,

		loadPromise: null,
		loaded: false,

		/** Rejects when the rigs can't be had. A later call tries again. */
		load(): Promise<void> {
			if (this.loadPromise) {
				return this.loadPromise
			}

			const path = must(localAsset("res/previewer/characterModels.rbxm"), "rig models")

			const promise = AssetCache.loadModel(true, path).then((model: readonly RBXInstance[] | null) => {
				const r6 = model?.find((x) => textField(x, "Name") === "R6")
				const r15 = model?.find((x) => textField(x, "Name") === "R15")

				if (!r6 || !r15) {
					throw new Error("Avatar rigs did not load")
				}

				this.R6Tree = RecurseTree(r6)
				this.R15Tree = RecurseTree(r15)

				const head = this.R15Tree && findChild(this.R15Tree, "Head")
				if (head) {
					useDefaultHead(head)
				}

				this.loaded = true
			})

			this.loadPromise = promise
			promise.catch(() => {
				if (this.loadPromise === promise) {
					this.loadPromise = null
				}
			})

			return promise
		},
	}

	return rigs
})()
