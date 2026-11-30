import { defineFeature, type FeatureContext } from "@/core/features/define"
import { initContentButton } from "@/feat/assetTools/contentButton"
import { initDownloadButton } from "@/feat/assetTools/downloadButton"
import { initExplorer } from "@/feat/assetTools/explorer"
import { itemButtons } from "@/feat/itemDetails/dom"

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
