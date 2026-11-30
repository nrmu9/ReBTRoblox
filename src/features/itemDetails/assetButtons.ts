import { defineFeature, type FeatureContext } from "@/runtime/define"
import { initContentButton } from "@/features/assetTools/contentButton"
import { initDownloadButton } from "@/features/assetTools/downloadButton"
import { initExplorer } from "@/features/assetTools/explorer"
import { itemButtons } from "@/features/itemDetails/dom"

type InitButton = (assetId: number, assetTypeId: number | null, isBundle: boolean) => Promise<unknown>

// Each init returns nothing for an item it doesn't apply to.
const attachButton = async (ctx: FeatureContext, init: InitButton) => {
	const buttons = await itemButtons(ctx)

	if (!buttons) {
		return
	}

	const button = await init(buttons.assetId, buttons.assetTypeId, buttons.isBundle)

	if (button instanceof HTMLElement && !ctx.signal.aborted) {
		buttons.element.append(button)
		ctx.signal.addEventListener("abort", () => button.remove(), { once: true })
	}
}

export const itemExplorerButtonFeature = defineFeature({
	id: "itemExplorerButton",
	settings: ["itemdetails.enabled", "itemdetails.explorerButton"],
	pages: "itemdetails",
	run: (ctx) => attachButton(ctx, initExplorer),
})

export const itemDownloadButtonFeature = defineFeature({
	id: "itemDownloadButton",
	settings: ["itemdetails.enabled", "itemdetails.downloadButton"],
	pages: "itemdetails",
	run: (ctx) => attachButton(ctx, initDownloadButton),
})

export const itemContentButtonFeature = defineFeature({
	id: "itemContentButton",
	settings: ["itemdetails.enabled", "itemdetails.contentButton"],
	pages: "itemdetails",
	run: (ctx) => attachButton(ctx, initContentButton),
})
