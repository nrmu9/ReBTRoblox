import { defineFeature } from "@/core/features/define"
import { loadPreviewer } from "@/feat/assetTools/previewer"

const registered = new Set<string>()

// The listener is delegated from document and can't be removed, so each kind of card registers once.
const registerHoverPreview = (cards: string, thumbnail: string, warm = false) => {
	const key = `${cards} ${thumbnail}`

	if (registered.has(key)) {
		return
	}

	registered.add(key)
	void loadPreviewer().then(({ HoverPreview }) => HoverPreview.register(cards, thumbnail, warm))
}

/** Hovering an item card's thumbnail shows it on your avatar. */
export const itemHoverPreviewFeature = defineFeature({
	id: "itemHoverPreview",
	settings: "general.hoverPreview",
	pages: "itemdetails",
	live: false,
	run: () => registerHoverPreview(".item-card", ".item-card-thumb-container"),
})

export const catalogHoverPreviewFeature = defineFeature({
	id: "catalogHoverPreview",
	settings: "general.hoverPreview",
	pages: "catalog",
	live: false,
	run: () => registerHoverPreview(".catalog-item-container", ".item-card-thumb-container", true),
})

export const inventoryHoverPreviewFeature = defineFeature({
	id: "inventoryHoverPreview",
	settings: "general.hoverPreview",
	pages: "inventory",
	live: false,
	run: () => registerHoverPreview(".item-card", ".item-card-thumb-container"),
})
