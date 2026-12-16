import { downloadBlob } from "@/dom/download"
import { defineFeature } from "@/runtime/define"
import { AssetCache } from "@/engine/AssetCache"
import { findAll, req } from "@/dom/query"

/** Extra options in an asset's menu on the Creator Dashboard. Added in the page world. */
export const createAssetOptionsFeature = defineFeature({
	id: "createAssetOptions",
	pages: "create_dashboard",
	page: { name: "createAssetOptions", eager: true },
})

const DOWNLOAD_BUTTON = ".btr-download-version"

let downloading = false

/** From the breadcrumbs, as the title sometimes stays "Creator Dashboard". The last one is this page. */
const assetName = () =>
	findAll(document, ".MuiBreadcrumbs-ol > li:not([aria-hidden])").at(-2)?.textContent.trim() ||
	document.title.match(/^(.*) \/ Version History$/)?.[1] ||
	"place"

const download = (button: HTMLElement) => {
	const assetId = parseInt(button.getAttribute("btrAssetId") ?? "", 10)
	const assetVersionNumber = parseInt(button.getAttribute("btrVersion") ?? "", 10)

	if (!Number.isSafeInteger(assetId) || !Number.isSafeInteger(assetVersionNumber) || downloading) {
		return
	}

	downloading = true

	req(button, ".btr-mui-circular-progress-root").style.display = ""
	req(button, ".btr-download-icon").style.opacity = "0"

	const placeName = assetName()
		.replace(/\W+/g, "-")
		.replace(/^-+|-+$/g, "")

	const fileExt = document.location.href.includes("/creations/experiences/") ? "rbxl" : "rbxm"
	const fileName = `${placeName || "place"}-${assetVersionNumber}.${fileExt}`

	AssetCache.loadBuffer({ id: assetId, version: assetVersionNumber }, { cache: false }, (buffer) => {
		// Without this check a failed load saved a file containing "null".
		if (buffer) {
			downloadBlob(new Blob([buffer], { type: "application/octet-stream" }), fileName)
		}

		downloading = false
		req(button, ".btr-mui-circular-progress-root").style.display = "none"
		req(button, ".btr-download-icon").style.opacity = ""
	})
}

/** A download button on each version in a place's or model's version history. */
export const createDownloadVersionFeature = defineFeature({
	id: "createDownloadVersion",
	pages: "create_dashboard",
	page: { name: "createDownloadVersion", eager: true },
	live: false,
	run(ctx) {
		// The page world draws the buttons. Their clicks are caught here.
		ctx.on(document, "click", (ev) => {
			const button =
				ev.target instanceof Element ? ev.target.closest<HTMLElement>(DOWNLOAD_BUTTON) : null

			if (button) {
				download(button)
			}
		})
	},
})
