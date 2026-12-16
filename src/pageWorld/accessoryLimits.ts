import type { InjectedTable } from "@/pageWorld/functions"
import { settings } from "@/pageWorld/state"
import { onSet, hijackFunction } from "@/pageWorld/hooks"
import { reactHook } from "@/pageWorld/react"
import { fields, type PageFn } from "@/pageWorld/types"
import { AccessoryAssetTypeIds, LayeredClothingAssetTypeIds } from "@/engine/assetTypes"
import { AssetType } from "@/api/enums"
import { shapeChanged } from "@/pageWorld/shape"
import { isFunction } from "@/util/unknown"

export const hasType = (list: readonly number[], assetTypeId: unknown) =>
	typeof assetTypeId === "number" && list.includes(assetTypeId)

// Item pages try outfits on through the same rules module.
const TRY_ON_PAGES = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:my\/avatar|catalog|bundles)(?:\/|$)/i

// Next.js pages can reach these pages without a reload.
const onPagesLike = (path: RegExp, install: () => void) => {
	if (path.test(location.pathname)) {
		install()
	} else {
		reactHook.whenTurbopack(install)
	}
}

// Not in the avatar group: Next.js runs the editor's rules module before the address changes.
export const accessoryLimitsFunctions = {
	removeAccessoryLimits: () => {
		const FEATURE = "removeAccessoryLimits"
		const layeredAssetTypeIds = LayeredClothingAssetTypeIds
		// Roblox doesn't count brows and lashes toward the accessory limit.
		const uncounted: readonly number[] = [AssetType.EyebrowAccessory, AssetType.EyelashAccessory]
		const accessoryAssetTypeIds = AccessoryAssetTypeIds.filter(
			(id) => !layeredAssetTypeIds.includes(id) && !uncounted.includes(id),
		)

		// The avatar bundle has its own rules module copy. Other pages still use the global one.
		const LIMIT_KEY = "getAdvancedAccessoryLimit"
		const LAYERED_KEY = "maxNumberOfLayeredClothingItems"
		const TYPE_KEY = "getAssetTypeById"
		const ADD_KEY = "addAssetToAvatar"

		// Raised rather than removed: the editor treats a missing maxNumber as 1.
		const RAISED_LIMIT = 100

		// Read per call: this installs at document_start, before init delivers settings.
		const bypassEnabled = () => settings.avatar?.removeAccessoryLimits !== false

		const isBypassed = (assetTypeId: unknown) =>
			bypassEnabled() &&
			(accessoryAssetTypeIds.includes(Number(assetTypeId)) ||
				layeredAssetTypeIds.includes(Number(assetTypeId)))

		/** Takes addAssetToAvatar's (asset, current assets) and its result. Puts back what the caps dropped. */
		const keptAssets = (result: unknown, args: unknown[]) => {
			const worn = args[1]

			if (!Array.isArray(result) || !Array.isArray(worn)) {
				shapeChanged(FEATURE, "addAssetToAvatar")
				return result
			}

			const assets = [args[0], ...worn]

			let accessoriesLeft = 10
			let layeredLeft = 10

			for (let i = 0; i < assets.length; i++) {
				const asset = assets[i]
				const assetTypeId = fields(fields(asset)?.["assetType"])?.["id"]

				const isAccessory = hasType(accessoryAssetTypeIds, assetTypeId)
				const isLayered =
					hasType(layeredAssetTypeIds, assetTypeId) || assetTypeId === AssetType.HairAccessory

				let valid = true

				if (isAccessory || isLayered) {
					if (isAccessory && accessoriesLeft <= 0) {
						valid = false
					}

					if (isLayered && layeredLeft <= 0) {
						valid = false
					}

					if (!settings.avatar?.removeLayeredLimits && hasType(layeredAssetTypeIds, assetTypeId)) {
						if (!result.includes(asset)) {
							valid = false
						}
					}
				} else {
					valid = result.includes(asset)
				}

				if (valid) {
					if (isAccessory) {
						accessoriesLeft--
					}
					if (isLayered) {
						layeredLeft--
					}
				} else {
					assets.splice(i--, 1)
				}
			}

			return assets
		}

		// Module-private category caps skip maxNumber. Tops and the like allow 1. This puts back what they dropped.
		const keepDroppedAssets = (original: PageFn) =>
			function (this: unknown, ...args: unknown[]) {
				const result = original.apply(this, args)

				if (!bypassEnabled()) {
					return result
				}

				return keptAssets(result, args)
			}

		const replaceValue = (key: string, original: unknown) => {
			if (key === LAYERED_KEY) {
				// A plain number the editor compares a running count against.
				return settings.avatar?.removeLayeredLimits ? RAISED_LIMIT : original
			}

			if (!isFunction(original)) {
				shapeChanged(FEATURE, key)
				return original
			}

			if (key === ADD_KEY) {
				return keepDroppedAssets(original)
			}

			if (key === TYPE_KEY) {
				// Mutated in place: the editor compares entry identity elsewhere.
				return (assetTypeId: unknown) => {
					const found = original(assetTypeId)
					const assetType = fields(found)

					if (assetType && isBypassed(assetType["id"] ?? assetTypeId)) {
						const max = assetType["maxNumber"]

						if (typeof max === "number" && max < RAISED_LIMIT) {
							assetType["maxNumber"] = RAISED_LIMIT
						}
					}

					return found
				}
			}

			return (assetTypeId: unknown) => (isBypassed(assetTypeId) ? undefined : original(assetTypeId))
		}

		onPagesLike(TRY_ON_PAGES, () =>
			hijackFunction(Object, "defineProperty", (target, thisArg, args) => {
				const key = args[1]
				const descriptor = fields(args[2])

				const isRulesKey =
					key === LIMIT_KEY || key === LAYERED_KEY || key === TYPE_KEY || key === ADD_KEY

				// Turbopack (Next.js site) defines exports as values. The old webpack build uses getters.
				const isValue =
					isRulesKey &&
					!!descriptor &&
					"value" in descriptor &&
					(key === LAYERED_KEY
						? typeof descriptor["value"] === "number"
						: typeof descriptor["value"] === "function")

				const getter = descriptor?.["get"]

				if (isRulesKey && descriptor && (isFunction(getter) || isValue)) {
					const readOriginal = isFunction(getter) && !isValue ? getter : () => descriptor["value"]
					let replacement: unknown
					let resolved = false

					const read = function (this: unknown) {
						if (!resolved) {
							resolved = true
							replacement = replaceValue(key, readOriginal.call(this))
						}

						return replacement
					}

					if (!isValue) {
						args[2] = { ...descriptor, get: read }
					} else if (key !== LAYERED_KEY) {
						// Kept a value, as the module seals the namespace right after.
						args[2] = { ...descriptor, value: read() }
					} else {
						// A getter so it reads settings after init, not at document_start.
						const { enumerable, configurable } = descriptor
						args[2] = { enumerable, configurable, get: read }
					}

					const result = target.apply(thisArg, args)

					if (key === TYPE_KEY) {
						// addAssetToAvatar skips this namespace but shares its entries. Deferred until they are bound.
						const namespace = args[0]

						setTimeout(() => {
							try {
								const getAssetType = fields(namespace)?.[TYPE_KEY]

								if (isFunction(getAssetType)) {
									for (const assetTypeId of [
										...accessoryAssetTypeIds,
										...layeredAssetTypeIds,
									]) {
										getAssetType(assetTypeId)
									}
								}
							} catch (ex) {
								console.error(ex)
							}
						}, 0)
					}

					return result
				}

				return target.apply(thisArg, args)
			}),
		)

		onSet(window, "Roblox", (Roblox) => {
			onSet(Roblox, "AvatarAccoutrementService", (AvatarAccoutrementService) => {
				hijackFunction(
					AvatarAccoutrementService,
					"getAdvancedAccessoryLimit",
					(target, thisArg, args) => {
						if (
							accessoryAssetTypeIds.includes(Number(args[0])) ||
							layeredAssetTypeIds.includes(Number(args[0]))
						) {
							return
						}

						return target.apply(thisArg, args)
					},
				)

				hijackFunction(AvatarAccoutrementService, "addAssetToAvatar", (target, thisArg, args) =>
					keptAssets(target.apply(thisArg, args), args),
				)
			})
		})
	},
} satisfies InjectedTable
