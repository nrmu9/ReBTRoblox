import { defineFeature, type FeatureContext } from "@/runtime/define"
import { find } from "@/dom/query"
import { initPreview } from "@/features/assetTools/previewer"
import { ITEM, itemButtons } from "@/features/itemDetails/dom"
import type { ItemPreviewer } from "@/engine/Preview"

export interface PreviewedItem {
	assetId: number
	assetTypeId: number | null
	isBundle: boolean
}

/** The 3D previewer over the thumbnail in `parent`; its own setting hides it without a rebuild. */
export const mountItemPreviewer = (
	ctx: FeatureContext,
	item: PreviewedItem,
	parent: () => HTMLElement | null | undefined,
	isCurrent: () => boolean,
) => {
	// setVisible detaches and reattaches the previewer, so it's only built once.
	let previewer: ItemPreviewer | null = null
	let building = false

	// Stops drawing and frees its WebGL context once the page moves on.
	ctx.signal.addEventListener("abort", () => previewer?.destroy(), { once: true })

	const apply = () => {
		if (!ctx.settings.get("itemdetails.itemPreviewer")) {
			previewer?.setVisible(false)
			return
		}

		if (previewer) {
			previewer.setVisible(true)
			return
		}

		if (building) {
			return
		}

		building = true

		void initPreview(item.assetId, item.assetTypeId, item.isBundle).then((preview) => {
			building = false

			if (!preview) {
				return
			}

			const target = parent()

			if (
				ctx.signal.aborted ||
				!isCurrent() ||
				!ctx.settings.get("itemdetails.itemPreviewer") ||
				!target
			) {
				preview.destroy()
				return
			}

			previewer = preview
			preview.setParent(target)
		})
	}

	apply()
	ctx.onSettingChange("itemdetails.itemPreviewer", apply)
}

export const itemPreviewerFeature = defineFeature({
	id: "itemPreviewer",
	settings: "itemdetails.enabled",
	pages: "itemdetails",
	async run(ctx) {
		const buttons = await itemButtons(ctx)

		if (!buttons) {
			return
		}

		mountItemPreviewer(
			ctx,
			buttons,
			() => find(document, ITEM.thumbnail)?.parentElement,
			() => buttons.element.isConnected,
		)
	},
})
