import { defineFeature } from "@/core/features/define"
import { loadPreviewer } from "@/feat/assetTools/previewer"

// The previewer listens on the whole document, so it is registered once.
let registered = false

/** The community store's items show on an avatar when hovered. */
export const groupHoverPreviewFeature = defineFeature({
	id: "groupHoverPreview",
	settings: "general.hoverPreview",
	pages: "groups",
	live: false,
	async run() {
		if (registered) {
			return
		}

		registered = true
		const { HoverPreview } = await loadPreviewer()
		HoverPreview.register(".item-card", ".item-card-thumb-container")
	},
})
