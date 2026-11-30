import { AssetCache } from "@/engine/AssetCache"
import type { CFrameTuple } from "@/engine/types"
import { RBXAvatar } from "@/engine/Avatar/Avatar"

export const RBXAvatarRigs = (() => {
	const RecurseTree = (model: any) => {
		const parts: Record<string, any> = {}

		const recursePart = (part: any) => {
			if (part.Name in parts) {
				return parts[part.Name]
			}

			const partData = <Record<string, any>>{
				name: part.Name,
				children: [],
				attachments: {},
				origSize: [...(part.size || part.Size)],
			}

			parts[part.Name] = partData

			for (const item of part.Children) {
				if (item.ClassName === "Attachment" && !item.Name.endsWith("RigAttachment")) {
					partData.attachments[item.Name] = RBXAvatar.CFrameToMatrix4(
						...(item.CFrame as CFrameTuple),
					)
				} else if (item.ClassName === "WrapTarget") {
					partData.wrapTarget = {
						cageMeshId: item.CageMeshId ?? "",
						cageOrigin: RBXAvatar.CFrameToMatrix4(...(item.CageOrigin as CFrameTuple)),
						stiffness: item.Stiffness ?? 0,
					}
				} else if (item.ClassName === "Motor6D") {
					const part0Data = recursePart(item.Part0)
					const part1Data = recursePart(item.Part1)

					part1Data.JointName = item.Name
					part1Data.C0 = RBXAvatar.CFrameToMatrix4(...(item.C0 as CFrameTuple))
					part1Data.C1 = RBXAvatar.CFrameToMatrix4(...(item.C1 as CFrameTuple))

					part0Data.children.push(part1Data)

					if (item.Name === "Root" || item.Name === "Neck") {
						part0Data.attachments[`${item.Name}RigAttachment`] = RBXAvatar.CFrameToMatrix4(
							...(item.C0 as CFrameTuple),
						)
					} else {
						part1Data.attachments[`${item.Name}RigAttachment`] = RBXAvatar.CFrameToMatrix4(
							...(item.C1 as CFrameTuple),
						)
					}
				}
			}

			if (part.ClassName === "MeshPart") {
				partData.meshId = part.MeshID ?? part.MeshId
			} else if (part.Name === "Head") {
				partData.meshId = RBXAvatar.LocalAssets[`res/previewer/heads/head.mesh`]
			} else if (RBXAvatar.R6BodyPartNames.indexOf(part.Name) !== -1) {
				const fname = part.Name.toLowerCase().replace(/\s/g, "")
				partData.meshId = RBXAvatar.LocalAssets[`res/previewer/meshes/${fname}.mesh`]
			}

			return partData
		}

		for (const item of model.Children) {
			if (item.ClassName === "Part" || item.ClassName === "MeshPart") {
				recursePart(item)
			}
		}

		return parts.HumanoidRootPart
	}

	return {
		R6Tree: null as any,
		R15Tree: null as any,

		loadPromise: null as any,
		loaded: false,

		/** Rejects when the rigs can't be had; a later call tries again. */
		load(): Promise<void> {
			if (this.loadPromise) {
				return this.loadPromise
			}

			const path = RBXAvatar.LocalAssets["res/previewer/characterModels.rbxm"]

			const promise = AssetCache.loadModel(true, path).then((model: any[] | null) => {
				const r6 = model?.find((x: any) => x.Name === "R6")
				const r15 = model?.find((x: any) => x.Name === "R15")

				if (!r6 || !r15) {
					throw new Error("Avatar rigs did not load")
				}

				this.R6Tree = RecurseTree(r6)
				this.R15Tree = RecurseTree(r15)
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
})()
