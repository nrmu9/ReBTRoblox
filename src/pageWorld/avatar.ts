import type { InjectedTable } from "@/pageWorld/functions"
import { settings } from "@/pageWorld/state"
import { onSet, hijackFunction, hijackXHR } from "@/pageWorld/hooks"
import { contentScript } from "@/pageWorld/messaging"
import { reactHook } from "@/pageWorld/react"
import { fields, isElement, type PageFn } from "@/pageWorld/types"
import type { Meta, Worn } from "@/features/avatar/adjustAccessories"
import { AccessoryAssetTypeIds, LayeredClothingAssetTypeIds } from "@/engine/assetTypes"
import { AssetType } from "@/api/enums"
import { shapeChanged } from "@/pageWorld/shape"
import { isFunction } from "@/util/unknown"

interface EditorAsset {
	id: number
	name: string
	assetType: { id: number; name: string }
	meta?: Meta | null
}

/** The editor's React contexts that adjustAccessories reads. */
interface WornContext {
	currentlyWornAssetsList: EditorAsset[]
}

interface WearingActions {
	setWearingAssets(assets: EditorAsset[]): unknown
}

type Callback = () => unknown

type Context = Record<string, unknown>

const isWearingActions = (context: Context): context is Context & WearingActions =>
	isFunction(context["setWearingAssets"])

const isWornContext = (context: Context): context is Context & WornContext =>
	Array.isArray(context["currentlyWornAssetsList"])

/** A callback prop the editor passes down, or null until it is a function. */
const callbackProp = (feature: string, name: string, value: unknown): Callback | null => {
	if (isFunction(value)) {
		return value
	}

	if (value != null) {
		shapeChanged(feature, name)
	}

	return null
}

const hasType = (list: readonly number[], assetTypeId: unknown) =>
	typeof assetTypeId === "number" && list.includes(assetTypeId)

const AVATAR_EDITOR = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?my\/avatar(?:\/|$)/i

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

export const avatarFunctions = {
	avatar: () => {
		let openAdvancedAccessories: Callback | null = null

		reactHook.hijackConstructor<{ openAdvancedAccessories?: unknown }>(
			(props) => !openAdvancedAccessories && "openAdvancedAccessories" in props,
			(target, thisArg, args) => {
				openAdvancedAccessories = callbackProp(
					"avatar",
					"openAdvancedAccessories",
					args[0].openAdvancedAccessories,
				)
				return target.apply(thisArg, args)
			},
		)

		reactHook.inject(".redraw-avatar", (redraw) => {
			redraw.classList.add("btr-redraw-avatar")

			redraw.append(
				reactHook.createElement(
					"a",
					{
						className: "text-link btr-advanced-button",
						onClick: () =>
							openAdvancedAccessories
								? openAdvancedAccessories()
								: shapeChanged("avatar", "openAdvancedAccessories"),
					},
					"Advanced",
				),
			)
		})
	},
	fullRangeBodyColors: () => {
		let forceRefreshThumbnail: Callback | null = null

		reactHook.hijackConstructor<{ forceRefreshThumbnail?: unknown }>(
			(props) => !forceRefreshThumbnail && "forceRefreshThumbnail" in props,
			(target, thisArg, args) => {
				forceRefreshThumbnail = callbackProp(
					"fullRangeBodyColors",
					"forceRefreshThumbnail",
					args[0].forceRefreshThumbnail,
				)
				return target.apply(thisArg, args)
			},
		)

		contentScript.listen("forceRefreshThumbnail", () => {
			forceRefreshThumbnail?.()
		})

		contentScript.listen("skinColorError", () => {
			Roblox.BootstrapWidgets.ToggleSystemMessage(
				$(".alert-warning"),
				100,
				2000,
				"Couldn't update your skin tone.",
			)
		})

		hijackXHR((request) => {
			if (request.url.endsWith("/set-body-colors")) {
				request.onRead.push(() => {
					contentScript.send("updateBodyColors")
				})
			}
		})
	},
	// Uses the editor's own React context state and save, so its next save keeps the change.
	adjustAccessories: () => {
		// The types Roblox lets users move, turn and size, from avatar-rules accessoryRefinementTypes.
		const ADJUSTABLE = [8, 42, 43, 44, 45, 46]

		let actions: WearingActions | undefined
		let worn: WornContext | undefined
		let lastList: unknown
		let refreshThumbnail: Callback | null = null
		let pending: ReturnType<typeof setTimeout> | undefined

		const adjustable = (): Worn[] =>
			(worn?.currentlyWornAssetsList ?? [])
				.filter((asset) => hasType(ADJUSTABLE, asset?.assetType?.id))
				.map((asset) => ({
					id: asset.id,
					name: asset.name,
					assetTypeId: asset.assetType.id,
					assetTypeName: asset.assetType.name,
					meta: asset.meta ?? null,
				}))

		// Not a second trap on window.React: that broke Remove Accessory Limits (issue 8).
		onPagesLike(AVATAR_EDITOR, () =>
			reactHook.whenReady((React) => {
				hijackFunction(React, "useContext", (target, thisArg, args) => {
					const value = target.apply(thisArg, args)
					const context = fields(value)

					if (context) {
						if (isWearingActions(context)) {
							actions = context
						} else if (isWornContext(context)) {
							worn = context

							// Never during render: tell the panel once the list settles.
							if (worn.currentlyWornAssetsList !== lastList) {
								lastList = worn.currentlyWornAssetsList
								clearTimeout(pending)
								pending = setTimeout(() => contentScript.send("adjustWorn", adjustable()), 50)
							}
						}
					}

					return value
				})
			}),
		)

		reactHook.hijackConstructor<{ forceRefreshThumbnail?: unknown }>(
			(props) => !refreshThumbnail && "forceRefreshThumbnail" in props,
			(target, thisArg, args) => {
				refreshThumbnail = callbackProp(
					"adjustAccessories",
					"forceRefreshThumbnail",
					args[0].forceRefreshThumbnail,
				)
				return target.apply(thisArg, args)
			},
		)

		reactHook.inject(".redraw-avatar", (redraw) => {
			redraw.append(
				reactHook.createElement(
					"a",
					{
						className: "text-link btr-adjust-button",
						onClick: () => contentScript.send("adjustOpen", adjustable()),
					},
					"Adjust",
				),
			)
		})

		contentScript.listen("adjustAsset", (assetId, meta) => {
			const list = worn?.currentlyWornAssetsList
			const editor = actions

			if (!editor || !Array.isArray(list)) {
				shapeChanged("adjustAccessories", "editor contexts")
			}

			if (!editor || !Array.isArray(list) || !list.some((asset) => asset?.id === assetId)) {
				contentScript.send("adjustResult", assetId, false)
				return
			}

			// A copy of the changed entry: the editor's own objects stay as they are.
			const next = list.map((asset) =>
				asset.id === assetId ? Object.assign({}, asset, { meta }) : asset,
			)

			Promise.resolve(editor.setWearingAssets(next))
				.then(() => {
					// The editor puts the old list back when Roblox turns it down.
					const saved = (worn?.currentlyWornAssetsList ?? []).find((asset) => asset.id === assetId)
					const ok = JSON.stringify(saved?.meta) === JSON.stringify(meta)

					if (ok) {
						refreshThumbnail?.()
					}

					contentScript.send("adjustResult", assetId, ok)
				})
				.catch(() => contentScript.send("adjustResult", assetId, false))
		})
	},
	removeAccessoryLimits: () => {
		const FEATURE = "removeAccessoryLimits"
		const layeredAssetTypeIds = LayeredClothingAssetTypeIds
		const accessoryAssetTypeIds = AccessoryAssetTypeIds.filter((id) => !layeredAssetTypeIds.includes(id))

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
				const descriptor = args[2] as TypedPropertyDescriptor<unknown> | undefined

				const isRulesKey =
					key === LIMIT_KEY || key === LAYERED_KEY || key === TYPE_KEY || key === ADD_KEY

				// Turbopack (Next.js site) defines exports as values. The old webpack build uses getters.
				const isValue =
					isRulesKey &&
					!!descriptor &&
					"value" in descriptor &&
					(key === LAYERED_KEY
						? typeof descriptor.value === "number"
						: typeof descriptor.value === "function")

				const getter = descriptor?.get

				if (isRulesKey && descriptor && (typeof getter === "function" || isValue)) {
					const readOriginal = isValue ? () => descriptor.value : (getter as () => unknown)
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
	ignoreR6Warning: () => {
		let confirming = false

		reactHook.hijackConstructor<{ isOpen?: unknown }>(
			// Prop count matters: the outfit delete dialog shares the confirm button id.
			(props) => "closeDialog" in props && "isOpen" in props && Object.keys(props).length === 2,
			(target, thisArg, args) => {
				const result = target.apply(thisArg, args)

				if (confirming || !args[0]?.isOpen || !settings.avatar?.ignoreR6Warning) {
					return result
				}

				const action = reactHook.queryElement(
					result,
					(elem) =>
						elem.props?.["variant"] === "Emphasis" &&
						typeof elem.props?.["onClick"] === "function",
				)
				const onClick = isElement(action) ? action.props["onClick"] : null

				if (isFunction(onClick)) {
					confirming = true

					// Never during render: the click sets state.
					setTimeout(() => {
						try {
							onClick.call(action?.props)
						} catch (ex) {
							console.error(ex)
						} finally {
							confirming = false
						}
					}, 0)
				}

				return result
			},
		)
	},
} satisfies InjectedTable
