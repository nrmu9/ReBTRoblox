import { deferredPromise } from "@/util/deferred"
import { find } from "@/dom/query"
import { loggedInUserPromise } from "@/runtime/user"
import { delay, must, onceFn, ready } from "@/util"
import { loadOptionalFeature, type Feature } from "@/engine/loadFeature"
import { SETTINGS } from "@/platform/settings"
import { AssetCache } from "@/engine/AssetCache"
import { untilIdle } from "@/engine/pace"
import { AnimationPreviewAssetTypeIds, WearableAssetTypeIds } from "@/engine/assetTypes"
import { AssetType } from "@/engine/Constants"
import type { ItemPreviewer } from "@/engine/Preview"
import { api, orNull } from "@/api"
import { bundleDetails } from "@/api/cache"
import { on } from "@/dom/events"
import type { RBXInstance } from "@/engine/Parser/ModelParser"
import { readAvatarOutfit, type AvatarOutfit } from "@/features/assetTools/bundle"
import type { ToolItem } from "@/features/assetTools/item"

/** An animation's listed name. Only ReBTRoblox's own item pages carry it. Otherwise Roblox's API is asked. */
const itemName = async (assetId: number, assetTypeId: number | null): Promise<string> => {
	const onPage = find(document, "#item-container")?.dataset["itemName"]

	if (onPage || assetTypeId === null || !AnimationPreviewAssetTypeIds.includes(assetTypeId)) {
		return onPage || "Asset"
	}

	const name = (await orNull(api.catalog.item({ itemType: "Asset", id: assetId })))?.name
	return name || "Asset"
}

/** Never resolves when signed out because Roblox refuses every asset then. */
export const loadPreviewer = async (): Promise<Feature<"previewer">> => {
	if ((await loggedInUserPromise) <= 0) {
		return new Promise(() => {})
	}

	return loadOptionalFeature("previewer")
}

const BUNDLE_RETRY_WAIT = 1500

type AssetMeta = Parameters<ItemPreviewer["addAssetPreview"]>[2]

type AnimCategory = "run" | "walk" | "swim" | "swimidle" | "jump" | "fall" | "climb"
type DefaultAnims = Record<AnimCategory, number[]> & { idle: [number, ...number[]] }

const animationIdOf = (animation: RBXInstance) => {
	const url = animation["AnimationId"]
	return typeof url === "string" ? AssetCache.getAssetIdFromUrl(url) : null
}

export const initPreview = async (item: ToolItem) => {
	if (!SETTINGS.get("itemdetails.itemPreviewer") || (await loggedInUserPromise) <= 0) {
		return
	}

	if (
		item.kind === "Asset" &&
		!AnimationPreviewAssetTypeIds.includes(item.assetTypeId) &&
		!WearableAssetTypeIds.includes(item.assetTypeId)
	) {
		return
	}

	const previewerMode = SETTINGS.get("itemdetails.itemPreviewerMode")
	let autoLoading = false

	const assetPromises: Promise<unknown>[] = []
	let currentOutfitId: number | undefined
	let playedAnimation = false
	let bundleType: string | null | undefined
	let preview: ItemPreviewer | null = null

	let previewPromise = deferredPromise<ItemPreviewer | null>()

	const setOutfit = (outfitId: number | undefined) => {
		if (!preview) {
			currentOutfitId = outfitId
			return
		}

		preview.setBundleOutfit(outfitId)

		if (bundleType !== "AvatarAnimations") {
			preview.selectOutfit("bundle")
		}
	}

	const loadPreview = onceFn(async () => {
		await untilIdle()
		const { ItemPreviewer } = await loadOptionalFeature("previewer")
		await untilIdle()
		const created = new ItemPreviewer()
		preview = created

		if (currentOutfitId) {
			setOutfit(currentOutfitId)
		}

		const disabledTypes: readonly number[] = [
			AssetType.ClimbAnimation,
			AssetType.FallAnimation,
			AssetType.IdleAnimation,
			AssetType.JumpAnimation,
			AssetType.RunAnimation,
			AssetType.SwimAnimation,
			AssetType.WalkAnimation,
			AssetType.Animation,
			AssetType.EmoteAnimation,
		]

		if (
			(item.kind === "Bundle" || !disabledTypes.includes(item.assetTypeId)) &&
			bundleType !== "AvatarAnimations"
		) {
			const defaultAnimsR15: DefaultAnims = {
				run: [913376220],
				walk: [913402848],
				swim: [913384386],
				swimidle: [913389285],
				jump: [507765000],
				idle: [507766388, 507766666],
				fall: [507767968],
				climb: [507765644],
			}

			const defaultAnimsR6: DefaultAnims = {
				run: [180426354],
				walk: [],
				swim: [],
				swimidle: [],
				jump: [125750702],
				idle: [180435571, 180435792],
				fall: [180436148],
				climb: [180436334],
			}

			const applyAnimation = () => {
				const anims = created.playerType === "R6" ? defaultAnimsR6 : defaultAnimsR15

				for (const [category, assetIds] of Object.entries(anims)) {
					created.removeBundleAnimations(category)

					for (const assetId of assetIds) {
						created.addBundleAnimation(assetId, category, "")
					}
				}

				created.playAnimation(anims.idle[0])
				created.canStopAnimationIfAutoSkin = true
			}

			created.on("playerTypeChanged", applyAnimation)
			applyAnimation()
		}

		previewPromise.$resolve(created)
		return created
	})

	const addAsset = async (
		assetId: number,
		assetTypeId: number | null,
		assetName: string,
		meta: AssetMeta,
	) => {
		if (assetTypeId !== null && AnimationPreviewAssetTypeIds.includes(assetTypeId)) {
			const preview = await loadPreview()
			preview.setVisible(true)
			preview.previewsAnimations = true

			if (!autoLoading && (previewerMode === "always" || previewerMode === "animations")) {
				autoLoading = true
				ready(() => preview.setEnabled(true))
			}

			if (assetTypeId === AssetType.Animation) {
				preview.addAnimation(assetId, assetName)

				if (!playedAnimation) {
					playedAnimation = true
					preview.initPlayerTypeFromPlayingAnimation = true
					preview.playAnimation(assetId)
				}
			} else if (assetTypeId === AssetType.EmoteAnimation) {
				// It holds an Animation.
				const model = must(await AssetCache.loadModel(assetId), "emote model")
				const animation = must(
					model.find((x) => x.ClassName === "Animation"),
					"emote animation",
				)
				const animationId = animationIdOf(animation)

				if (animationId === null) {
					return
				}

				preview.addAnimation(animationId, assetName)

				if (!playedAnimation) {
					playedAnimation = true
					preview.initPlayerTypeFromPlayingAnimation = true
					preview.playAnimation(animationId)
				}
			} else {
				// Avatar animation
				const model = must(await AssetCache.loadModel(assetId), "animation model")
				const folder = must(
					model.find((x) => x.Name === "R15Anim"),
					"R15Anim folder",
				)

				for (const value of folder.Children) {
					if (value.ClassName !== "StringValue") {
						continue
					}

					preview.removeBundleAnimations(value.Name)

					for (const animation of value.Children) {
						if (animation.ClassName !== "Animation") {
							continue
						}

						const animationId = animationIdOf(animation)

						if (animationId === null) {
							continue
						}

						preview.addBundleAnimation(animationId, value.Name, assetName)

						if (!playedAnimation && (item.kind === "Asset" || value.Name === "idle")) {
							playedAnimation = true
							preview.initPlayerTypeFromPlayingAnimation = true
							preview.playAnimation(animationId)
						}
					}
				}
			}
		} else if (assetTypeId === AssetType.MoodAnimation) {
			// Only from bundles. A dynamic head's bundle includes the mood it shows with.
			const preview = await loadPreview()
			preview.avatar.face.setMood("preview", assetId)
		} else if (assetTypeId !== null && WearableAssetTypeIds.includes(assetTypeId)) {
			const preview = await loadPreview()

			const asset = preview.addAssetPreview(assetId, assetTypeId, meta)
			if (!asset) {
				return
			}

			preview.setVisible(true)

			if (!autoLoading && previewerMode === "always") {
				autoLoading = true
				ready(() => preview.setEnabled(true))
			}
		}
	}

	if (document.visibilityState === "hidden") {
		await new Promise<void>((resolve) =>
			on(document, "visibilitychange", () => resolve(), { once: true }),
		)
	}

	if (item.kind === "Bundle") {
		assetPromises.push(
			bundleDetails.get(item.id).then((json) => {
				const details = must(json, "bundle details")
				bundleType = details.bundleType

				const outfitPromise = new Promise<AvatarOutfit | null>((resolve) => {
					const promises: Promise<void>[] = []

					for (const part of details.items) {
						if (part.type === "UserOutfit") {
							promises.push(
								api.avatar
									.outfit({ outfitId: part.id })
									.catch(() =>
										delay(BUNDLE_RETRY_WAIT).then(() =>
											api.avatar.outfit({ outfitId: part.id }),
										),
									)
									.then((details) => {
										const outfit = readAvatarOutfit(details)

										if (outfit) {
											resolve(outfit)
										}
									}),
							)
						}
					}

					// allSettled because with Promise.all one failed lookup left every bundle item waiting forever.
					void Promise.allSettled(promises).then(() => resolve(null))
				})

				const bundlePromises: Promise<unknown>[] = []

				bundlePromises.push(
					outfitPromise.then((outfit) => {
						if (outfit) {
							setOutfit(outfit.id)
						}
					}),
				)

				for (const part of details.items) {
					if (part.type === "Asset") {
						bundlePromises.push(
							AssetCache.resolveAsset(part.id)
								.catch(() =>
									delay(BUNDLE_RETRY_WAIT).then(() => AssetCache.resolveAsset(part.id)),
								)
								.then(async (assetRequest) => {
									const outfit = await outfitPromise
									return addAsset(
										part.id,
										assetRequest.assetTypeId ?? null,
										part.name,
										outfit?.assets.find((x) => x.id === part.id)?.meta,
									)
								}),
						)
					}
				}

				return Promise.all(bundlePromises)
			}),
		)
	} else {
		const { id, assetTypeId } = item
		assetPromises.push(
			itemName(id, assetTypeId).then((name) => addAsset(id, assetTypeId, name, undefined)),
		)
	}

	void Promise.all(assetPromises)
		.then(async () => {
			if (!preview) {
				return
			}

			await preview.waitForAppearance()

			let gotAnything = false

			for (const asset of preview.previewAssets.values()) {
				if (!asset.isEmpty()) {
					gotAnything = true
					break
				}
			}

			// A failed load keeps its Retry button. Only an item with nothing to show is hidden.
			if (!gotAnything && !currentOutfitId && !playedAnimation && !preview.hasFailedLoads()) {
				preview.setEnabled(false)
				preview.setVisible(false)
			}
		})
		.finally(() => {
			if (!preview) {
				previewPromise.$resolve(null)
			}
		})

	return previewPromise
}
