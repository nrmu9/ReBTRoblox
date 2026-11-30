import { loggedInUserPromise } from "@/runtime/user"
import { AssetType } from "@/engine/Constants"
import { RobloxApi } from "@/api/RobloxApi"

const canDownloadAssetCache: Record<string, any> = {}
export const canDownloadAsset = (assetId: number, assetTypeId: number) =>
	(canDownloadAssetCache[assetId] =
		canDownloadAssetCache[assetId] ||
		(async () => {
			// Roblox refuses every asset to anyone signed out, so these buttons would only fail.
			if ((await loggedInUserPromise) <= 0) {
				return false
			}

			// Assumes the item's page is open; pages for models you can't access are hidden.

			if (
				/*assetTypeId === AssetType.Model ||*/ assetTypeId === AssetType.Plugin ||
				assetTypeId === AssetType.Audio
			) {
				const json = await RobloxApi.assetdelivery.requestAssetV2(String(assetId), {
					browserAssetRequest: true,
				})

				if (!json?.locations) {
					return false
				}
			}

			return true
		})())
