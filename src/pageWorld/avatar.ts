import type { InjectedTable } from "@/pageWorld/functions"
import { settings } from "@/pageWorld/state"
import { hijackFunction, hijackXHR } from "@/pageWorld/hooks"
import { contentScript } from "@/pageWorld/messaging"
import { reactHook } from "@/pageWorld/react"
import { fields, isElement } from "@/pageWorld/types"
import type { Meta, Worn } from "@/features/avatar/adjustAccessories"
import { hasType } from "@/pageWorld/accessoryLimits"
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
		})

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
