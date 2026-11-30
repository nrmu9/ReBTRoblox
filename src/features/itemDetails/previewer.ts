import { defineFeature } from "@/runtime/define"
import { find } from "@/dom/query"
import { initPreview } from "@/features/assetTools/previewer"
import { ITEM, itemButtons } from "@/features/itemDetails/dom"
import type { ItemPreviewer } from "@/engine/Preview"

/** The 3D previewer in place of the thumbnail; its own setting hides it without a rebuild. */
export const itemPreviewerFeature = defineFeature({
	id: "itemPreviewer",
	settings: "itemdetails.enabled",
	pages: "itemdetails",
	async run(ctx) {
		const buttons = await itemButtons(ctx)

		if (!buttons) {
			return
		}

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

			void initPreview(buttons.assetId, buttons.assetTypeId, buttons.isBundle).then((preview) => {
				building = false

				if (!preview) {
					return
				}

				const parent = find(document, ITEM.thumbnail)?.parentElement

				if (
					ctx.signal.aborted ||
					!buttons.element.isConnected ||
					!ctx.settings.get("itemdetails.itemPreviewer") ||
					!parent
				) {
					preview.destroy()
					return
				}

				previewer = preview
				preview.setParent(parent)
			})
		}

		apply()
		ctx.onSettingChange("itemdetails.itemPreviewer", apply)
	},
})
