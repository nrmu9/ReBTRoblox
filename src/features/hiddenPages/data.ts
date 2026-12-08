import { fetchFile } from "@/api/files"
import { api, orNull } from "@/api"
import { users } from "@/api/cache"
import type { ItemRef } from "@/features/hiddenPages/paths"
import {
	type HiddenItemInfo,
	parseAssetDetails,
	parseBundleMeta,
	parseDevelopAsset,
} from "@/features/hiddenPages/parse"
import { loggedInUserPromise } from "@/runtime/user"
import { CreatorType, ThumbnailState } from "@/api/enums"
import { type AssetId, type BundleId, toGroupId, toUserId } from "@/api/ids"

const creatorName = async (creator: HiddenItemInfo["creator"]) => {
	if (!creator || creator.name) {
		return creator
	}

	const found =
		creator.type === CreatorType.Group
			? await orNull(api.groups.details({ groupId: toGroupId(creator.id) }))
			: await users.get(toUserId(creator.id))

	return {
		...creator,
		name: found?.name ?? "",
		hasVerifiedBadge: found?.hasVerifiedBadge === true,
	}
}

// The economy API forgets a moderated asset. The older develop API still describes it.
const getAsset = async (assetId: AssetId): Promise<HiddenItemInfo | null> =>
	parseAssetDetails(await orNull(api.economy.assetDetails({ assetId }))) ??
	parseDevelopAsset(await orNull(api.develop.assets({ assetIds: [assetId] })))

// No API describes a hidden bundle. Its page still has the name and picture for link previews.
const getBundle = async (bundleId: BundleId): Promise<HiddenItemInfo | null> => {
	const text = await fetchFile(new URL(`/bundles/${bundleId}`, location.origin).href, {
		credentials: "omit",
		headers: { Accept: "text/html" },
	})
		.then((res) => (res.ok ? res.text() : null))
		.catch(() => null)

	const info = text ? parseBundleMeta(new DOMParser().parseFromString(text, "text/html")) : null

	if (!info?.creatorName) {
		return info?.item ?? null
	}

	const found = await orNull(
		api.users.byUsernames({ usernames: [info.creatorName], excludeBannedUsers: false }),
	)
	const user = found?.[0]

	return {
		...info.item,
		creator: user
			? {
					type: CreatorType.User,
					id: user.id,
					name: user.name,
					hasVerifiedBadge: user.hasVerifiedBadge,
				}
			: null,
	}
}

export const getHiddenItem = async (item: ItemRef): Promise<HiddenItemInfo | null> => {
	const info = item.type === "Bundle" ? await getBundle(item.id) : await getAsset(item.id)
	return info && { ...info, creator: await creatorName(info.creator) }
}

export const getItemThumbnail = async (item: ItemRef): Promise<{ url: string; blocked: boolean } | null> => {
	const kind = item.type === "Bundle" ? "bundles/thumbnails" : "assets"
	const found = await orNull(api.thumbnails.of({ kind, ids: [item.id], size: "420x420" }))
	const thumb = found?.[0]

	return thumb?.imageUrl ? { url: thumb.imageUrl, blocked: thumb.state === ThumbnailState.Blocked } : null
}

export const ownsItem = async (item: ItemRef): Promise<boolean> => {
	const userId = await loggedInUserPromise
	return (
		userId > 0 &&
		(await orNull(api.inventory.isOwned({ userId, itemType: item.type, id: item.id }))) === true
	)
}
