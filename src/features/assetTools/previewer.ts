import { deferredPromise } from "@/util/deferred"
import { find } from "@/dom/query"
import { loggedInUserPromise } from "@/runtime/user"
import { delay, onceFn, ready } from "@/util"
import { loadOptionalFeature, type Feature } from "@/engine/loadFeature"
import { SETTINGS } from "@/platform/settings"
import { AssetCache } from "@/engine/AssetCache"
import { AnimationPreviewAssetTypeIds, WearableAssetTypeIds } from "@/engine/assetTypes"
import { AssetType } from "@/engine/Constants"
import type { ItemPreviewer } from "@/engine/Preview"
import { RobloxApi } from "@/api/RobloxApi"
import { on } from "@/dom/events"

/** Roblox refuses every asset to anyone signed out, so for them it never loads. */
export const loadPreviewer = async (): Promise<Feature<"previewer">> => {
	if ((await loggedInUserPromise) <= 0) {
		return new Promise(() => {})
	}

	return loadOptionalFeature("previewer")
}

const BUNDLE_RETRY_WAIT = 1500

export const initPreview = async (assetId: number, assetTypeId: number | null, isBundle: boolean) => {
	if (!SETTINGS.get("itemdetails.itemPreviewer") || (await loggedInUserPromise) <= 0) {
		return
	}

	const isPreviewable =
		assetTypeId !== null &&
		(AnimationPreviewAssetTypeIds.includes(assetTypeId) || WearableAssetTypeIds.includes(assetTypeId))
	if (!isBundle && !isPreviewable) {
		return
	}

	const previewerMode = SETTINGS.get("itemdetails.itemPreviewerMode")
	let autoLoading = false

	const assetPromises: any[] = []
	let currentOutfitId: any
	let playedAnimation: any
	let bundleType: string | undefined
	let preview: any

	let previewPromise = deferredPromise<ItemPreviewer | null>()

	const setOutfit = (outfitId: any) => {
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
		const { ItemPreviewer } = await loadOptionalFeature("previewer")
		preview = new ItemPreviewer()

		if (currentOutfitId) {
			setOutfit(currentOutfitId)
		}

		const disabledTypes = [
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
			(assetTypeId === null || !disabledTypes.includes(assetTypeId)) &&
			bundleType !== "AvatarAnimations"
		) {
			const defaultAnimsR15 = {
				run: [913376220],
				walk: [913402848],
				swim: [913384386],
				swimidle: [913389285],
				jump: [507765000],
				idle: [507766388, 507766666],
				fall: [507767968],
				climb: [507765644],
			}

			const defaultAnimsR6 = {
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
				const anims = preview.playerType === "R6" ? defaultAnimsR6 : defaultAnimsR15

				for (const [category, assetIds] of Object.entries(anims) as [string, any][]) {
					preview.removeBundleAnimations(category)

					for (const assetId of assetIds) {
						preview.addBundleAnimation(assetId, category, "")
					}
				}

				preview.playAnimation(anims.idle[0])
				preview.canStopAnimationIfAutoSkin = true
			}

			preview.on("playerTypeChanged", applyAnimation)
			applyAnimation()
		}

		previewPromise.$resolve(preview)
	})

	const addAsset = async (assetId: number, assetTypeId: number | null, assetName: string, meta: any) => {
		if (assetTypeId !== null && AnimationPreviewAssetTypeIds.includes(assetTypeId)) {
			await loadPreview()
			preview.setVisible(true)
			preview.previewsAnimations = true

			if (!autoLoading && (previewerMode === "always" || previewerMode === "animations")) {
				autoLoading = true
				ready(() => preview.setEnabled(true))
			}

			if (assetTypeId === 24) {
				// Animation asset, no need to process
				preview.addAnimation(assetId, assetName)

				if (!playedAnimation) {
					playedAnimation = true
					preview.initPlayerTypeFromPlayingAnimation = true
					preview.playAnimation(assetId)
				}
			} else if (assetTypeId === 61) {
				// Emote asset, contains an Animation
				const model = await AssetCache.loadModel(assetId)
				const animation = model.find((x: any) => x.ClassName === "Animation")
				const animationId = AssetCache.getAssetIdFromUrl(animation.AnimationId)

				preview.addAnimation(animationId, assetName)

				if (!playedAnimation) {
					playedAnimation = true
					preview.initPlayerTypeFromPlayingAnimation = true
					preview.playAnimation(animationId)
				}
			} else {
				// Avatar animation
				const model = await AssetCache.loadModel(assetId)
				const folder = model.find((x: any) => x.Name === "R15Anim")

				for (const value of folder.Children) {
					if (value.ClassName !== "StringValue") {
						continue
					}

					preview.removeBundleAnimations(value.Name)

					for (const animation of value.Children) {
						if (animation.ClassName !== "Animation") {
							continue
						}

						const animationId = AssetCache.getAssetIdFromUrl(animation.AnimationId)

						preview.addBundleAnimation(animationId, value.Name, assetName)

						if (!playedAnimation && (!isBundle || value.Name === "idle")) {
							playedAnimation = true
							preview.initPlayerTypeFromPlayingAnimation = true
							preview.playAnimation(animationId)
						}
					}
				}
			}
		} else if (assetTypeId !== null && WearableAssetTypeIds.includes(assetTypeId)) {
			await loadPreview()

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

	if (isBundle) {
		assetPromises.push(
			RobloxApi.catalog.getBundleDetails(assetId).then(async (details: any) => {
				bundleType = details.bundleType

				const outfitPromise = new Promise((resolve) => {
					const promises: any[] = []

					for (const item of details.items) {
						if (item.type === "UserOutfit") {
							promises.push(
								RobloxApi.avatar
									.getOutfitDetails(item.id)
									.catch(() =>
										delay(BUNDLE_RETRY_WAIT).then(() =>
											RobloxApi.avatar.getOutfitDetails(item.id),
										),
									)
									.then((details) => {
										if (details?.outfitType === "Avatar") {
											resolve(details)
										}
									}),
							)
						}
					}

					// Settled, not all: one failed lookup left every bundle item waiting forever.
					Promise.allSettled(promises).then(() => resolve(null))
				})

				const bundlePromises: any[] = []

				bundlePromises.push(
					outfitPromise.then((outfit: any) => {
						if (outfit) {
							setOutfit(outfit.id)
						}
					}),
				)

				for (const item of details.items) {
					if (item.type === "Asset") {
						bundlePromises.push(
							AssetCache.resolveAsset(item.id)
								.catch(() =>
									delay(BUNDLE_RETRY_WAIT).then(() => AssetCache.resolveAsset(item.id)),
								)
								.then(async (assetRequest: any) => {
									const outfit = await outfitPromise
									return addAsset(
										item.id,
										assetRequest.assetTypeId,
										item.name,
										(outfit as any)?.assets.find((x: any) => x.id === item.id)?.meta,
									)
								}),
						)
					}
				}

				return Promise.all(bundlePromises)
			}),
		)
	} else {
		assetPromises.push(
			addAsset(
				assetId,
				assetTypeId,
				find<HTMLElement>(document, "#item-container")?.dataset.itemName || "Asset",
				undefined,
			),
		)
	}

	Promise.all(assetPromises)
		.then(async () => {
			if (!preview) {
				return null
			}

			await preview.waitForAppearance()

			let gotAnything = false

			for (const asset of preview.previewAssets.values()) {
				if (!asset.isEmpty()) {
					gotAnything = true
					break
				}
			}

			// A failed load shows its Retry; only an item with nothing to show is hidden.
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
