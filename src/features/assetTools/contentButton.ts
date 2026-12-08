import { html } from "@/dom/html"
import { canDownloadAsset } from "@/features/assetTools/canDownload"
import { SETTINGS } from "@/platform/settings"
import type { ToolItem } from "@/features/assetTools/item"
import { AssetCache } from "@/engine/AssetCache"
import { AssetType } from "@/engine/Constants"
import type { RBXInstanceArray, RBXValue } from "@/engine/Parser/ModelParser"
import { toolButton } from "@/features/assetTools/toolButton"

type ContentOf = (model: RBXInstanceArray) => RBXValue | undefined

const ContainerAssetTypeIds: Partial<Record<number, ContentOf>> = {
	[AssetType.EmoteAnimation]: (x) => x.findFirstChildOfClass("Animation")?.getProperty("AnimationId"),
	[AssetType.MeshPart]: (x) => x.findFirstChildOfClass("MeshPart")?.getProperty("MeshID", true),
	[AssetType.TShirt]: (x) => x.findFirstChildOfClass("ShirtGraphic")?.getProperty("Graphic"),
	[AssetType.Shirt]: (x) => x.findFirstChildOfClass("Shirt")?.getProperty("ShirtTemplate"),
	[AssetType.Pants]: (x) => x.findFirstChildOfClass("Pants")?.getProperty("PantsTemplate"),
	[AssetType.Decal]: (x) => x.findFirstChildOfClass("Decal")?.getProperty("Texture"),
	[AssetType.Face]: (x) => x.findFirstChildOfClass("Decal")?.getProperty("Texture"),
}

export const initContentButton = async (item: ToolItem) => {
	if (!SETTINGS.get("itemdetails.contentButton") || item.kind !== "Asset") {
		return
	}

	const { id: assetId, assetTypeId } = item
	const getAssetUrl = ContainerAssetTypeIds[assetTypeId]
	if (!getAssetUrl) {
		return
	}

	const canDownload = await canDownloadAsset(assetId, assetTypeId)
	if (!canDownload) {
		return
	}

	const btnCont = html`<div class="btr-content-button-container"></div>`
	const button = toolButton({
		glyph: "content",
		label: "Open content",
		className: "btr-content-button",
		link: true,
	})
	button.classList.add("disabled")
	button.setAttribute("aria-disabled", "true")
	btnCont.append(button)

	AssetCache.loadModel(assetId, (model) => {
		const contentUrl = model ? getAssetUrl(model) : undefined
		const contentId = typeof contentUrl === "string" ? AssetCache.getAssetIdFromUrl(contentUrl) : null

		if (contentId) {
			button.href = `https://www.roblox.com/library/${contentId}/` // The Marketplace needs the full domain.
			button.classList.remove("disabled")
			button.removeAttribute("aria-disabled")
		}
	})

	return btnCont
}
