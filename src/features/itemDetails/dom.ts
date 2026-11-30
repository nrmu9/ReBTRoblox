import type { FeatureContext } from "@/runtime/define"
import { html } from "@/dom/html"
import { isOneOf } from "@/platform/pageInput"

/** Roblox's item page, as the item page features find it. */
export const ITEM = {
	content: "#content",
	// The React page (catalog items, bundles) or the older one (badges, passes).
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

export interface ItemRoute {
	category: ItemCategory
	id: number
}

/** The kind and id from the address, or null for one the page doesn't know. */
export const itemRoute = ({ params }: FeatureContext): ItemRoute | null => {
	const category = params[0]?.toLowerCase()
	const id = Number.parseInt(params[1] ?? "", 10)

	return isOneOf(category, ITEM_CATEGORIES) && Number.isSafeInteger(id) ? { category, id } : null
}

/** The item's details container, React's or the older page's, once it shows. */
export const itemContainer = async (ctx: FeatureContext): Promise<HTMLElement | null> => {
	const content = await ctx.waitFor<HTMLElement>(ITEM.content)
	return content && ctx.waitFor<HTMLElement>(ITEM.container, { root: content })
}

export const isReactItemPage = (container: HTMLElement): boolean => container.id === ITEM.reactContainer

export interface ItemButtons {
	/** Our slot in the header, which the page world's itemdetails hook adds. */
	element: HTMLElement
	assetId: number
	/** Null for a bundle. */
	assetTypeId: number | null
	isBundle: boolean
}

/** The React page's button slot and the item it is for; null on the older page. */
export const itemButtons = async (ctx: FeatureContext): Promise<ItemButtons | null> => {
	const container = await itemContainer(ctx)

	if (!container || !isReactItemPage(container)) {
		return null
	}

	const element = await ctx.waitFor<HTMLElement>(ITEM.buttons, { root: container })

	if (!element) {
		return null
	}

	const isBundle = element.dataset["btrItemType"] === "Bundle"

	return {
		element,
		assetId: Number(element.dataset["btrAssetId"]),
		assetTypeId: isBundle ? null : Number(element.dataset["btrAssetTypeId"]),
		isBundle,
	}
}

export interface ItemField {
	/** The type row's value, which new rows go after. */
	type: HTMLElement
	row: (label: string) => HTMLElement
}

/** The type row, and a maker for rows in the same style as it, hidden until shown. */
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
