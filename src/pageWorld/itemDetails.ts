import type { InjectedTable } from "@/pageWorld/functions"
import { reactHook } from "@/pageWorld/react"
import { shapeChanged } from "@/pageWorld/shape"
import { fields, isElement, str } from "@/pageWorld/types"

interface ItemDetailsProps {
	itemDetails?: unknown
}

export const itemDetailsFunctions = {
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
