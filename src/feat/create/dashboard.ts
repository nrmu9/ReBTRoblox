import { startDownload } from "@/core/download"
import { defineFeature } from "@/core/features/define"
import { AssetCache } from "@/rbx/AssetCache"

/** More options in an asset's menu on the Creator Dashboard, added in the page world. */
export const createAssetOptionsFeature = defineFeature({
	id: "createAssetOptions",
	settings: ["create.enabled", "create.assetOptions"],
	pages: "create_dashboard",
	page: { name: "createAssetOptions", eager: true },
})

const DOWNLOAD_BUTTON = ".btr-download-version"

let downloading = false

const download = (button: HTMLElement) => {
	const assetId = parseInt(button.getAttribute("btrAssetId") ?? "", 10)
	const assetVersionNumber = parseInt(button.getAttribute("btrVersion") ?? "", 10)

	if (!Number.isSafeInteger(assetId) || !Number.isSafeInteger(assetVersionNumber) || downloading) {
		return
	}

	downloading = true

	button.$req(".btr-mui-circular-progress-root").style.display = ""
	button.$req(".btr-download-icon").style.opacity = "0"

	const placeNameRaw = document.title.match(/^(.*) \/ Version History$/)?.[1] ?? "place"
	const placeName = placeNameRaw.replace(/\W+/g, "-").replace(/^-+|-+$/g, "")

	const fileExt = document.location.href.includes("/creations/experiences/") ? "rbxl" : "rbxm"
	const fileName = `${placeName}-${assetVersionNumber}.${fileExt}`

	AssetCache.loadBuffer({ id: assetId, version: assetVersionNumber }, (buffer) => {
		// A failed load used to save a file holding the word null.
		if (buffer) {
			const blobUrl = URL.createObjectURL(new Blob([buffer], { type: "application/octet-stream" }))
			startDownload(blobUrl, fileName)
			URL.revokeObjectURL(blobUrl)
		}

		downloading = false
		button.$req(".btr-mui-circular-progress-root").style.display = "none"
		button.$req(".btr-download-icon").style.opacity = ""
	})
}

/** A download button on each version in a place's or model's version history. */
export const createDownloadVersionFeature = defineFeature({
	id: "createDownloadVersion",
	settings: ["create.enabled", "create.downloadVersion"],
	pages: "create_dashboard",
	page: { name: "createDownloadVersion", eager: true },
	live: false,
	run(ctx) {
		// The page world draws the buttons, so their clicks are caught here.
		ctx.on(document, "click", (ev) => {
			const button =
				ev.target instanceof Element ? ev.target.closest<HTMLElement>(DOWNLOAD_BUTTON) : null

			if (button) {
				download(button)
			}
		})
	},
})
