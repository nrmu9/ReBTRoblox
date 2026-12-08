import type { FeatureContext } from "@/runtime/define"
import { html } from "@/dom/html"
import { isOneOf } from "@/platform/pageInput"
import type { ToolItem } from "@/features/assetTools/item"
import {
	type AssetId,
	type BadgeId,
	type BundleId,
	type GamePassId,
	toAssetId,
	toBadgeId,
	toBundleId,
	toGamePassId,
} from "@/api/ids"

export const ITEM = {
	content: "#content",
	// The React page shows catalog items and bundles. The older one shows badges and passes.
	container: ">#item-details-container, >#item-container",
	reactContainer: "item-details-container",
	typeField: "#type-content, .item-type-field-container .field-content",
	buttons: ".btr-buttons",
	favoriteCount: ".favoriteCount",
	configure: "#configure-item",
	robuxPrice: ".text-robux-lg",
	thumbnail: ".item-thumbnail-container, #item-thumbnail-container-frontend",
} as const

export const ITEM_CATEGORIES = ["catalog", "library", "game-pass", "badges", "bundles"] as const

export type ItemCategory = (typeof ITEM_CATEGORIES)[number]

export type ItemRoute =
	| { category: "catalog" | "library"; id: AssetId }
	| { category: "bundles"; id: BundleId }
	| { category: "game-pass"; id: GamePassId }
	| { category: "badges"; id: BadgeId }

/** The kind and id from the address, or null for one the page doesn't know. */
export const itemRoute = ({ params }: FeatureContext): ItemRoute | null => {
	const category = params[0]?.toLowerCase()
	const id = Number.parseInt(params[1] ?? "", 10)

	if (!isOneOf(category, ITEM_CATEGORIES) || !Number.isSafeInteger(id)) {
		return null
	}

	switch (category) {
		case "catalog":
		case "library":
			return { category, id: toAssetId(id) }
		case "bundles":
			return { category, id: toBundleId(id) }
		case "badges":
			return { category, id: toBadgeId(id) }
		case "game-pass":
			return { category, id: toGamePassId(id) }
	}
}

/** Waits for the details container of the React or the older page. */
export const itemContainer = async (ctx: FeatureContext): Promise<HTMLElement | null> => {
	const content = await ctx.waitFor<HTMLElement>(ITEM.content)
	return content && ctx.waitFor<HTMLElement>(ITEM.container, { root: content })
}

export const isReactItemPage = (container: HTMLElement): boolean => container.id === ITEM.reactContainer

export interface ItemButtons {
	/** Our slot in the header, which the page world's itemdetails hook adds. */
	element: HTMLElement
	item: ToolItem
}

/** The React page's button slot and the item it is for. Null on the older page. */
export const itemButtons = async (ctx: FeatureContext): Promise<ItemButtons | null> => {
	const container = await itemContainer(ctx)

	if (!container || !isReactItemPage(container)) {
		return null
	}

	const element = await ctx.waitFor<HTMLElement>(ITEM.buttons, { root: container })

	if (!element) {
		return null
	}

	const id = Number(element.dataset["btrAssetId"])

	return {
		element,
		item:
			element.dataset["btrItemType"] === "Bundle"
				? { kind: "Bundle", id: toBundleId(id) }
				: {
						kind: "Asset",
						id: toAssetId(id),
						assetTypeId: Number(element.dataset["btrAssetTypeId"]),
					},
	}
}

export interface ItemField {
	/** The type row's value, which new rows go after. */
	type: HTMLElement
	row: (label: string) => HTMLElement
}

/** The type row and a maker for rows in its style. New rows start hidden. */
export const itemTypeField = async (
	ctx: FeatureContext,
	container: HTMLElement,
): Promise<ItemField | null> => {
	const type = await ctx.waitFor<HTMLElement>(ITEM.typeField, { root: container })

	if (!type) {
		return null
	}

	const isReact = isReactItemPage(container)
	const isNewStyle = !type.classList.contains("field-content")

	const row = (label: string) =>
		isReact
			? html` <div class="clearfix item-info-row-container" style="display:none">
					<div class="font-header-1 text-subheader text-label text-overflow row-label">
						${label}
					</div>
					<span class="btr-row-value font-body text"></span>
				</div>`
			: isNewStyle
				? html` <div class="clearfix item-field-container" style="display:none">
						<div class="font-header-1 text-subheader text-label text-overflow field-label">
							${label}
						</div>
						<span class="btr-row-value font-body text"></span>
					</div>`
				: html` <div class="clearfix item-field-container" style="display:none">
						<div class="text-label text-overflow field-label">${label}</div>
						<span class="btr-row-value field-content"></span>
					</div>`

	return { type, row }
}
