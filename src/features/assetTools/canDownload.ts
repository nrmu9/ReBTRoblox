import { loggedInUserPromise } from "@/runtime/user"
import { AssetType } from "@/engine/Constants"
import { locateAsset } from "@/api/background"
import { orNull } from "@/api"

const canDownloadAssetCache: Record<string, Promise<boolean>> = {}
export const canDownloadAsset = (assetId: number, assetTypeId: number | null) =>
	(canDownloadAssetCache[assetId] =
		canDownloadAssetCache[assetId] ||
		(async () => {
			// Roblox refuses every asset to signed-out users, so these buttons would only fail.
			if ((await loggedInUserPromise) <= 0) {
				return false
			}

			// Assumes the item's page is open. Roblox hides pages for models the user can't access.

			if (
				/*assetTypeId === AssetType.Model ||*/ assetTypeId === AssetType.Plugin ||
				assetTypeId === AssetType.Audio
			) {
				const found = await orNull(locateAsset({ query: `id=${assetId}`, browserAssetRequest: true }))

				if (!found) {
					return false
				}
			}

			return true
		})())
