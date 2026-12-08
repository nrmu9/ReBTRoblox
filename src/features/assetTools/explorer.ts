import { html } from "@/dom/html"
import { canDownloadAsset } from "@/features/assetTools/canDownload"
import { loadOptionalFeature } from "@/engine/loadFeature"
import { SETTINGS } from "@/platform/settings"
import { AssetCache } from "@/engine/AssetCache"
import { AccessoryAssetTypeIds, InvalidExplorableAssetTypeIds } from "@/engine/assetTypes"
import { AssetType } from "@/engine/Constants"
import { bundleDetails } from "@/api/cache"
import { on } from "@/dom/events"
import { nodeOf, req } from "@/dom/query"
import { must } from "@/util"
import { toolButton } from "@/features/assetTools/toolButton"
import { onEscape } from "@/ui/layers"
import type { ToolItem } from "@/features/assetTools/item"

export const initExplorer = async (item: ToolItem) => {
	if (
		!SETTINGS.get("itemdetails.explorerButton") ||
		(item.kind === "Asset" && InvalidExplorableAssetTypeIds.includes(item.assetTypeId))
	) {
		return
	}

	if (item.kind === "Asset" && !(await canDownloadAsset(item.id, item.assetTypeId))) {
		return
	}

	const btnCont = html` <div class="btr-explorer-button-container btr-temp-fixed">
		<div class="btr-explorer-popover">
			<div class="btr-explorer-parent"></div>
		</div>
	</div>`
	btnCont.prepend(toolButton({ glyph: "explorer", label: "Explorer", className: "btr-explorer-button" }))

	let toggle: (() => void) | null = null
	let loading: Promise<void> | null = null
	let openWhenLoaded = false

	const load = () =>
		loadOptionalFeature("explorer").then((mod) => {
			const explorer = new mod.Explorer()
			let explorerInitialized = false

			const popover = req(btnCont, ".btr-explorer-popover")
			req(popover, ".btr-explorer-parent").replaceWith(explorer.element)

			let stopEscape: (() => void) | null = null

			const hide = () => {
				popover.classList.remove("visible")
				explorer.setActive(false)
				stopEscape?.()
				stopEscape = null
			}

			toggle = () => {
				if (popover.classList.contains("visible")) {
					hide()
					return
				}

				popover.classList.add("visible")
				stopEscape = onEscape(() => {
					if (explorer.clearFilterOnEscape()) {
						return
					}

					const hadFocus = popover.contains(document.activeElement)
					hide()

					if (hadFocus) {
						req(btnCont, ".btr-explorer-button").focus()
					}
				})
				popover.style.left = `calc(50% - ${popover.clientWidth / 2}px)`

				if (!explorerInitialized) {
					explorerInitialized = true

					const updateLoadingText = (perc: number) =>
						explorer.setLoadingText(`Loading… ${Math.floor(perc * 100 + 0.5)}%`)
					explorer.setLoadingText(`Downloading…`)

					if (item.kind === "Bundle") {
						let first = true
						void bundleDetails.get(item.id).then((json) => {
							for (const part of must(json, "bundle details").items) {
								if (part.type === "Asset") {
									AssetCache.loadModel(
										part.id,
										{ async: true, onProgress: first && updateLoadingText },
										(model) => explorer.addModel(part.name, model),
									)
									first = false
								}
							}
						})
					} else {
						const { id: assetId, assetTypeId } = item

						if (assetTypeId === AssetType.Head || assetTypeId === AssetType.DynamicHead) {
							AssetCache.loadModel(
								assetId,
								{
									async: true,
									onProgress: updateLoadingText,
									format: "avatar_meshpart_head",
								},
								(model) => {
									AssetCache.loadModel(assetId, { async: true }, (model) =>
										explorer.addModel("SpecialMesh", model),
									)
									explorer.addModel("MeshPart", model)
								},
							)
						} else if (AccessoryAssetTypeIds.includes(assetTypeId)) {
							AssetCache.loadModel(
								assetId,
								{
									async: true,
									onProgress: updateLoadingText,
									format: "avatar_meshpart_accessory",
								},
								(model) => {
									if (assetTypeId <= AssetType.WaistAccessory) {
										// Layered clothing has no SpecialMesh.
										AssetCache.loadModel(assetId, { async: true }, (model) =>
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
								(model) =>
									explorer.addModel("Default", model, {
										open: assetTypeId !== AssetType.Place,
									}),
							)
						}
					}
				}

				explorer.select([])
				explorer.setActive(true)

				// The properties panel's width and the gap before it, from css/main.css.
				const popLeft =
					explorer.element.getBoundingClientRect().right + 348 >=
					document.documentElement.clientWidth
				req(explorer.element, ".btr-properties").classList.toggle("left", popLeft)
			}

			on(document.body, "mousedown", (ev) => {
				const target = nodeOf(ev.target)

				if (
					popover.classList.contains("visible") &&
					!btnCont.contains(target) &&
					!explorer.getRootElement().contains(target) &&
					!(
						target instanceof Element &&
						target.closest(".btr-explorer-model-menu, .btr-explorer-row-menu")
					)
				) {
					hide()
				}
			})
		})

	on(btnCont, "click", ".btr-explorer-button", () => {
		if (toggle) {
			toggle()
			return
		}

		openWhenLoaded = !openWhenLoaded

		loading ??= load().then(
			() => {
				if (openWhenLoaded) {
					toggle?.()
				}
			},
			() => {
				loading = null
				openWhenLoaded = false
			},
		)
	})

	return btnCont
}
