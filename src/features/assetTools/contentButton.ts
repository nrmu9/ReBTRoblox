import { html } from "@/dom/html"
import { canDownloadAsset } from "@/features/assetTools/canDownload"
import { SETTINGS } from "@/platform/settings"
import { AssetCache } from "@/engine/AssetCache"
import { AssetType } from "@/engine/Constants"
import { req } from "@/dom/query"

const ContainerAssetTypeIds = {
	[AssetType.EmoteAnimation]: (x: any) => x.findFirstChildOfClass("Animation")?.getProperty("AnimationId"),
	[AssetType.MeshPart]: (x: any) => x.findFirstChildOfClass("MeshPart")?.getProperty("MeshID", true),
	[AssetType.TShirt]: (x: any) => x.findFirstChildOfClass("ShirtGraphic")?.getProperty("Graphic"),
	[AssetType.Shirt]: (x: any) => x.findFirstChildOfClass("Shirt")?.getProperty("ShirtTemplate"),
	[AssetType.Pants]: (x: any) => x.findFirstChildOfClass("Pants")?.getProperty("PantsTemplate"),
	[AssetType.Decal]: (x: any) => x.findFirstChildOfClass("Decal")?.getProperty("Texture"),
	[AssetType.Face]: (x: any) => x.findFirstChildOfClass("Decal")?.getProperty("Texture"),
}

export const initContentButton = async (assetId: any, assetTypeId: any, _isBundle?: any) => {
	if (!SETTINGS.get("itemdetails.contentButton")) {
		return
	}

	const getAssetUrl = ContainerAssetTypeIds[assetTypeId]
	if (!getAssetUrl) {
		return
	}

	const canDownload = await canDownloadAsset(assetId, assetTypeId)
	if (!canDownload) {
		return
	}

	const btnCont = html` <div class="btr-content-button-container">
		<a class="btr-content-button disabled" href="#">
			<span class="btr-icon-content"></span>
		</a>
	</div>`

	AssetCache.loadModel(assetId, (model: any) => {
		const contentUrl = getAssetUrl(model)
		const contentId = AssetCache.getAssetIdFromUrl(contentUrl)

		if (contentId) {
			req<HTMLAnchorElement>(btnCont, ">a").href = `https://www.roblox.com/library/${contentId}/` // marketplace needs full domain
			req(btnCont, ">a").classList.remove("disabled")
		}
	})

	return btnCont
}
