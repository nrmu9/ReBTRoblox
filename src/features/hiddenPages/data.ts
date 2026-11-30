import { getJson } from "@/util"
import { field, listOf } from "@/api/check"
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

const creatorName = async (creator: HiddenItemInfo["creator"]) => {
	if (!creator || creator.name) {
		return creator
	}

	const json =
		creator.type === "Group"
			? await getJson<{ name?: unknown; hasVerifiedBadge?: unknown }>(
					`https://groups.roblox.com/v1/groups/${creator.id}`,
				)
			: await users.get(creator.id)

	return {
		...creator,
		name: typeof json?.name === "string" ? json.name : "",
		hasVerifiedBadge: json?.hasVerifiedBadge === true,
	}
}

// Economy forgets a moderated asset, which the older develop API still describes.
const getAsset = async (assetId: number): Promise<HiddenItemInfo | null> =>
	parseAssetDetails(await getJson(`https://economy.roblox.com/v2/assets/${assetId}/details`)) ??
	parseDevelopAsset(await getJson(`https://develop.roblox.com/v1/assets?assetIds=${assetId}`))

// No API describes a hidden bundle, but its page still has the name and picture for link previews.
const getBundle = async (bundleId: number): Promise<HiddenItemInfo | null> => {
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
			? { type: "User", id: user.id, name: user.name, hasVerifiedBadge: user.hasVerifiedBadge }
			: null,
	}
}

export const getHiddenItem = async (item: ItemRef): Promise<HiddenItemInfo | null> => {
	const info = item.type === "Bundle" ? await getBundle(item.id) : await getAsset(item.id)
	return info && { ...info, creator: await creatorName(info.creator) }
}

export const getItemThumbnail = async (item: ItemRef): Promise<{ url: string; blocked: boolean } | null> => {
	const kind = item.type === "Bundle" ? "bundles/thumbnails?bundleIds" : "assets?assetIds"
	const json = await getJson(`https://thumbnails.roblox.com/v1/${kind}=${item.id}&size=420x420&format=Png`)
	const thumb = listOf(json, "data", (entry) => entry)?.[0]
	const url = field(thumb, "imageUrl")

	return typeof url === "string" && url ? { url, blocked: field(thumb, "state") === "Blocked" } : null
}

export const ownsItem = async (item: ItemRef): Promise<boolean> => {
	const userId = await loggedInUserPromise
	return (
		userId > 0 &&
		(await getJson(
			`https://inventory.roblox.com/v1/users/${userId}/items/${item.type}/${item.id}/is-owned`,
		)) === true
	)
}
