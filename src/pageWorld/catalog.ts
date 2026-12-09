import type { InjectedTable } from "@/pageWorld/functions"
import { contentScript } from "@/pageWorld/messaging"
import { reactHook, type GlobalState } from "@/pageWorld/react"
import { fields, isElement, str } from "@/pageWorld/types"
import { shapeChanged } from "@/pageWorld/shape"

interface ItemCardProps {
	type?: string
	id?: number
}

interface ItemDetailsProps {
	itemDetails?: unknown
}

export const catalogFunctions = {
	showOwnedAssets: () => {
		const ownedAssets: Record<number, GlobalState<boolean>> = {}

		contentScript.listen("updateOwnedAssets", (changes) => {
			for (const [assetId, isOwned] of Object.entries(changes)) {
				ownedAssets[+assetId]?.set(isOwned)
			}
		})

		reactHook.hijackConstructor<ItemCardProps>(
			// ItemCard
			(props) => "unitsAvailableForConsumption" in props && "id" in props,
			(target, thisArg, args) => {
				const props = args[0]
				const result = target.apply(thisArg, args)

				if (props.type === "Asset" && props.id) {
					let state = ownedAssets[props.id]

					if (!state) {
						state = reactHook.createGlobalState(false)
						ownedAssets[props.id] = state

						contentScript.send("checkOwnedAsset", props.id)
					}

					const owned = reactHook.useGlobalState(state)

					if (owned && isElement(result)) {
						result.props.className = `${String(result.props.className ?? "")} btr-owned`

						const parent = reactHook.queryElement(result, (x) =>
							str(x.props.className)?.includes("item-card-link"),
						)

						if (parent) {
							const current = parent.props.children
							const children = Array.isArray(current)
								? current
								: (parent.props.children = current ? [current] : [])

							children.unshift(
								reactHook.createElement("span", {
									className: "btr-item-owned",
									children: reactHook.createElement("span", {
										className: "icon-checkmark-white-bold",
										title: "You own this item",
									}),
								}),
							)
						}
					}
				}

				return result
			},
		)
	},
	itemdetails: () => {
		reactHook.hijackConstructor<ItemDetailsProps>(
			(props) => "itemDetails" in props,
			(target, thisArg, args) => {
				const result = target.apply(thisArg, args)

				if (
					!isElement(result) ||
					!str(result.props.className)?.includes("item-details-info-header")
				) {
					return result
				}

				const children = result.props.children
				const itemDetails = fields(args[0].itemDetails)

				if (!Array.isArray(children) || !itemDetails) {
					shapeChanged("itemdetails", "item-details-info-header")
					return result
				}

				children.splice(
					1,
					0,
					reactHook.createElement("div", {
						className: "btr-buttons",
						dangerouslySetInnerHTML: { __html: "" },

						"data-btr-asset-id": itemDetails["id"],
						"data-btr-asset-type-id": itemDetails["assetType"],
						"data-btr-item-type": itemDetails["itemType"],
					}),
				)

				return result
			},
		)
	},
} satisfies InjectedTable
