import { AssetType } from "@/engine/Constants"

export interface Creator {
	type: "User" | "Group"
	id: number
	name: string
	hasVerifiedBadge: boolean
}

export interface HiddenItemInfo {
	name: string
	description: string
	assetTypeId: number | null
	created: number | null
	updated: number | null
	price: number | null
	forSale: boolean
	limited: "Limited" | "Limited U" | null
	moderated: boolean | null
	creator: Creator | null
	thumbnail: string | null
}

const text = (value: unknown): string => (typeof value === "string" ? value : "")
const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0
const time = (value: unknown): number | null => {
	const parsed = typeof value === "string" ? Date.parse(value) : Number.NaN
	return Number.isFinite(parsed) ? parsed : null
}

const base = (): HiddenItemInfo => ({
	name: "",
	description: "",
	assetTypeId: null,
	created: null,
	updated: null,
	price: null,
	forSale: false,
	limited: null,
	moderated: null,
	creator: null,
	thumbnail: null,
})

export const parseAssetDetails = (json: unknown): HiddenItemInfo | null => {
	const details = json as Record<string, any> | null

	if (!details || !isId(details.AssetId)) {
		return null
	}

	const creatorId = details.Creator?.CreatorTargetId ?? details.Creator?.Id
	const price = details.PriceInRobux

	return {
		...base(),
		name: text(details.Name),
		description: text(details.Description),
		assetTypeId: isId(details.AssetTypeId) ? details.AssetTypeId : null,
		created: time(details.Created),
		updated: time(details.Updated),
		price: typeof price === "number" && Number.isFinite(price) ? price : null,
		forSale: details.IsForSale === true,
		limited: details.IsLimitedUnique ? "Limited U" : details.IsLimited ? "Limited" : null,
		creator: isId(creatorId)
			? {
					type: details.Creator.CreatorType === "Group" ? "Group" : "User",
					id: creatorId,
					name: text(details.Creator.Name),
					hasVerifiedBadge: details.Creator.HasVerifiedBadge === true,
				}
			: null,
	}
}

export const parseDevelopAsset = (json: unknown): HiddenItemInfo | null => {
	const asset = (json as { data?: any[] } | null)?.data?.[0]

	if (!asset || !isId(asset.id)) {
		return null
	}

	return {
		...base(),
		name: text(asset.name),
		description: text(asset.description),
		assetTypeId: isId(asset.typeId) ? asset.typeId : null,
		created: time(asset.created),
		updated: time(asset.updated),
		moderated: typeof asset.isModerated === "boolean" ? asset.isModerated : null,
		creator: isId(asset.creator?.targetId)
			? {
					type: asset.creator.type === "Group" ? "Group" : "User",
					id: asset.creator.targetId,
					name: "",
					hasVerifiedBadge: false,
				}
			: null,
	}
}

const ROBLOX_IMAGE_HOST = /(?:^|\.)rbxcdn\.com$/

export const parseBundleMeta = (doc: Document): { item: HiddenItemInfo; creatorName: string } | null => {
	const meta = (key: string) =>
		doc.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.getAttribute("content")?.trim() ??
		""

	const name = meta("og:title") || meta("twitter:title")

	if (!name) {
		return null
	}

	let thumbnail: string | null = null
	let moderated: boolean | null = null

	try {
		const image = new URL(meta("og:image") || meta("twitter:image1"))

		if (image.protocol === "https:" && ROBLOX_IMAGE_HOST.test(image.hostname)) {
			thumbnail = image.href
			// Rendered pictures come from tr.rbxcdn.com; a moderated bundle gets a placeholder from elsewhere.
			moderated = image.hostname !== "tr.rbxcdn.com"
		}
	} catch {}

	return {
		item: { ...base(), name, thumbnail, moderated },
		creatorName: meta("twitter:creator").replace(/^@/, ""),
	}
}

export interface BannedUser {
	id: number
	name: string
	displayName: string
	description: string
	created: number | null
	isBanned: boolean
}

export const parseBannedUser = (json: unknown): BannedUser | null => {
	const user = json as Record<string, unknown> | null

	if (!user || !isId(user.id) || !text(user.name)) {
		return null
	}

	return {
		id: user.id,
		name: text(user.name),
		displayName: text(user.displayName) || text(user.name),
		description: text(user.description),
		created: time(user.created),
		isBanned: user.isBanned === true,
	}
}

export interface ProfileCard {
	/** The id its icon is looked up by. */
	id: number
	name: string
	/** Where it links, before the name in the address. */
	path: string
	lines: string[]
}

const listOf = (json: unknown): any[] => {
	const data = (json as { data?: unknown } | null)?.data
	return Array.isArray(data) ? data : []
}

export const parseBadges = (json: unknown): ProfileCard[] =>
	listOf(json)
		.filter((badge) => isId(badge?.id) && text(badge?.name))
		.map((badge) => ({ id: badge.id, name: badge.name, path: `/badges/${badge.id}`, lines: [] }))

export const parseGroups = (json: unknown): ProfileCard[] =>
	listOf(json)
		.filter((entry) => isId(entry?.group?.id) && text(entry?.group?.name))
		.map((entry) => ({
			id: entry.group.id,
			name: entry.group.name,
			path: `/communities/${entry.group.id}`,
			lines: [
				...(typeof entry.group.memberCount === "number"
					? [`${entry.group.memberCount.toLocaleString("en-US")} Members`]
					: []),
				...(text(entry.role?.name) ? [entry.role.name] : []),
			],
		}))

export const parseGames = (json: unknown): { card: ProfileCard; visits: number }[] =>
	listOf(json)
		.filter((game) => isId(game?.id) && isId(game?.rootPlace?.id) && text(game?.name))
		.map((game) => {
			const visits = typeof game.placeVisits === "number" ? game.placeVisits : 0
			return {
				card: {
					id: game.id,
					name: game.name,
					path: `/games/${game.rootPlace.id}`,
					lines: [`${visits.toLocaleString("en-US")} ${visits === 1 ? "Visit" : "Visits"}`],
				},
				visits,
			}
		})

const TYPE_NAMES: Record<number, string> = {
	[AssetType.TShirt]: "T-Shirt",
	[AssetType.TShirtAccessory]: "T-Shirt Accessory",
	[AssetType.DynamicHead]: "Head",
}

export const assetTypeName = (assetTypeId: number | null): string | null => {
	if (assetTypeId === null) {
		return null
	}

	const name = Object.entries(AssetType).find(([, id]) => id === assetTypeId)?.[0]
	return TYPE_NAMES[assetTypeId] ?? name?.replace(/([a-z])([A-Z])/g, "$1 $2") ?? null
}

/** Types sold in the Marketplace; others belong on the Creator Store or a game page. */
const AVATAR_TYPES = new Set<number>([
	2, 8, 11, 12, 17, 18, 19, 24, 25, 26, 27, 28, 29, 30, 31, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52,
	53, 54, 55, 56, 57, 58, 61, 64, 65, 66, 67, 68, 69, 70, 71, 72, 76, 77, 78, 79, 88, 89, 90, 92,
])

export const elsewhereUrl = (assetId: number, assetTypeId: number | null): string | null => {
	if (assetTypeId === null || AVATAR_TYPES.has(assetTypeId)) {
		return null
	}

	return assetTypeId === AssetType.Place
		? `https://www.roblox.com/games/${assetId}`
		: `https://create.roblox.com/store/asset/${assetId}`
}
