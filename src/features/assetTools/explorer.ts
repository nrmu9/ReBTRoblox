import { html } from "@/dom/html"
import { canDownloadAsset } from "@/features/assetTools/canDownload"
import { loadOptionalFeature } from "@/engine/loadFeature"
import { SETTINGS } from "@/platform/settings"
import { AssetCache } from "@/engine/AssetCache"
import { AccessoryAssetTypeIds, InvalidExplorableAssetTypeIds } from "@/engine/assetTypes"
import { AssetType } from "@/engine/Constants"
import { RobloxApi } from "@/api/RobloxApi"
import { on } from "@/dom/events"
import { req } from "@/dom/query"

export const initExplorer = async (assetId: any, assetTypeId: any, isBundle?: any) => {
	if (
		!SETTINGS.get("itemdetails.explorerButton") ||
		(!isBundle && InvalidExplorableAssetTypeIds.includes(assetTypeId))
	) {
		return
	}

	if (!isBundle) {
		const canDownload = await canDownloadAsset(assetId, assetTypeId)
		if (!canDownload) {
			return
		}
	}

	const btnCont = html` <div class="btr-explorer-button-container btr-temp-fixed">
		<a class="btr-explorer-button">
			<span class="btr-icon-explorer"></span>
		</a>
		<div class="btr-explorer-popover">
			<div class="btr-explorer-parent"></div>
		</div>
	</div>`

	loadOptionalFeature("explorer").then((mod: any) => {
		const explorer = new mod.Explorer()
		let explorerInitialized = false

		const popover = req(btnCont, ".btr-explorer-popover")
		req(popover, ".btr-explorer-parent").replaceWith(explorer.element)

		on(btnCont, "click", ".btr-explorer-button", () => {
			if (popover.classList.contains("visible")) {
				popover.classList.remove("visible")
				explorer.setActive(false)
				return
			}

			popover.classList.add("visible")
			popover.style.left = `calc(50% - ${popover.clientWidth / 2}px)`

			if (!explorerInitialized) {
				explorerInitialized = true

				const updateLoadingText = (perc: number) =>
					explorer.setLoadingText(`Loading... ${Math.floor(perc * 100 + 0.5)}%`)
				explorer.setLoadingText(`Downloading...`)

				if (isBundle) {
					let first = true
					RobloxApi.catalog.getBundleDetails(assetId).then(async (details: any) => {
						for (const item of details.items) {
							if (item.type === "Asset") {
								AssetCache.loadModel(
									item.id,
									{ async: true, onProgress: first && updateLoadingText },
									(model: any) => explorer.addModel(item.name, model),
								)
								first = false
							}
						}
					})
				} else if (assetTypeId === AssetType.Head || assetTypeId === AssetType.DynamicHead) {
					AssetCache.loadModel(
						assetId,
						{ async: true, onProgress: updateLoadingText, format: "avatar_meshpart_head" },
						(model: any) => {
							AssetCache.loadModel(assetId, { async: true }, (model: any) =>
								explorer.addModel("SpecialMesh", model),
							)
							explorer.addModel("MeshPart", model)
						},
					)
				} else if (AccessoryAssetTypeIds.includes(assetTypeId)) {
					AssetCache.loadModel(
						assetId,
						{ async: true, onProgress: updateLoadingText, format: "avatar_meshpart_accessory" },
						(model: any) => {
							if (assetTypeId <= AssetType.WaistAccessory) {
								// is not layered clothing
								AssetCache.loadModel(assetId, { async: true }, (model: any) =>
									explorer.addModel("SpecialMesh", model),
								)
							}
							explorer.addModel("MeshPart", model)
						},
					)
				} else {
					AssetCache.loadModel(
						assetId,
						{ async: true, onProgress: updateLoadingText },
						(model: any) =>
							explorer.addModel("Default", model, { open: assetTypeId !== AssetType.Place }),
					)
				}
			}

			explorer.select([])
			explorer.setActive(true)

			const popLeft =
				explorer.element.getBoundingClientRect().right + 276 >= document.documentElement.clientWidth
			req(explorer.element, ".btr-properties").classList.toggle("left", popLeft)
		})

		on(document.body, "mousedown", (ev) => {
			if (
				popover.classList.contains("visible") &&
				!btnCont.contains(ev.target as Node) &&
				!explorer.getRootElement().contains(ev.target)
			) {
				popover.classList.remove("visible")
				explorer.setActive(false)
			}
		})
	})

	return btnCont
}
