import { getJson } from "@/core/util"
import { postJson } from "@/rbx/requests"
import { loggedInUserPromise } from "@/pages/common"
import type { ItemRef } from "@/feat/hiddenPages/paths"
import {
	type HiddenItemInfo,
	parseAssetDetails,
	parseBundleMeta,
	parseDevelopAsset,
} from "@/feat/hiddenPages/parse"

const creatorName = async (creator: HiddenItemInfo["creator"]) => {
	if (!creator || creator.name) {
		return creator
	}

	const json = await getJson<{ name?: unknown; hasVerifiedBadge?: unknown }>(
		creator.type === "Group"
			? `https://groups.roblox.com/v1/groups/${creator.id}`
			: `https://users.roblox.com/v1/users/${creator.id}`,
	)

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
	const text = await fetch(new URL(`/bundles/${bundleId}`, location.origin).href, {
		credentials: "omit",
		headers: { Accept: "text/html" },
	})
		.then((res) => (res.ok ? res.text() : null))
		.catch(() => null)

	const info = text ? parseBundleMeta(new DOMParser().parseFromString(text, "text/html")) : null

	if (!info?.creatorName) {
		return info?.item ?? null
	}

	const json = await postJson<{ data?: { id?: unknown; name?: unknown; hasVerifiedBadge?: unknown }[] }>(
		"https://users.roblox.com/v1/usernames/users",
		{ usernames: [info.creatorName], excludeBannedUsers: false },
	)
	const user = json?.data?.[0]

	return {
		...info.item,
		creator:
			typeof user?.id === "number"
				? {
						type: "User",
						id: user.id,
						name: typeof user.name === "string" ? user.name : info.creatorName,
						hasVerifiedBadge: user.hasVerifiedBadge === true,
					}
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
	const thumb = json?.data?.[0]

	return typeof thumb?.imageUrl === "string" && thumb.imageUrl
		? { url: thumb.imageUrl, blocked: thumb.state === "Blocked" }
		: null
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
