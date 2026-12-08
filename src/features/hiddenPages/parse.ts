import { asRecord, field, isId, isRecord } from "@/api/check"
import { AssetType, CreatorType } from "@/api/enums"

export interface Creator {
	type: CreatorType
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

const records = (list: readonly unknown[]): Record<string, unknown>[] => list.filter(isRecord)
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
	if (!isRecord(json) || !isId(json["AssetId"])) {
		return null
	}

	const details = json
	const creator = details["Creator"]
	const creatorId = field(creator, "CreatorTargetId") ?? field(creator, "Id")
	const price = details["PriceInRobux"]
	const assetTypeId = details["AssetTypeId"]

	return {
		...base(),
		name: text(details["Name"]),
		description: text(details["Description"]),
		assetTypeId: isId(assetTypeId) ? assetTypeId : null,
		created: time(details["Created"]),
		updated: time(details["Updated"]),
		price: typeof price === "number" && Number.isFinite(price) ? price : null,
		forSale: details["IsForSale"] === true,
		limited: details["IsLimitedUnique"] ? "Limited U" : details["IsLimited"] ? "Limited" : null,
		creator: isId(creatorId)
			? {
					type:
						field(creator, "CreatorType") === CreatorType.Group
							? CreatorType.Group
							: CreatorType.User,
					id: creatorId,
					name: text(field(creator, "Name")),
					hasVerifiedBadge: field(creator, "HasVerifiedBadge") === true,
				}
			: null,
	}
}

export const parseDevelopAsset = (json: unknown): HiddenItemInfo | null => {
	const data = field(json, "data")
	const asset = records(Array.isArray(data) ? data : [])[0]

	if (!asset || !isId(asset["id"])) {
		return null
	}

	const typeId = asset["typeId"]
	const moderated = asset["isModerated"]
	const creatorId = field(asset, "creator", "targetId")

	return {
		...base(),
		name: text(asset["name"]),
		description: text(asset["description"]),
		assetTypeId: isId(typeId) ? typeId : null,
		created: time(asset["created"]),
		updated: time(asset["updated"]),
		moderated: typeof moderated === "boolean" ? moderated : null,
		creator: isId(creatorId)
			? {
					type:
						field(asset, "creator", "type") === CreatorType.Group
							? CreatorType.Group
							: CreatorType.User,
					id: creatorId,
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
			// Rendered pictures come from tr.rbxcdn.com. A moderated bundle gets a placeholder from elsewhere.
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
	const user = asRecord(json)

	if (!user || !isId(user["id"]) || !text(user["name"])) {
		return null
	}

	return {
		id: user["id"],
		name: text(user["name"]),
		displayName: text(user["displayName"]) || text(user["name"]),
		description: text(user["description"]),
		created: time(user["created"]),
		isBanned: user["isBanned"] === true,
	}
}

export interface ProfileCard {
	/** The id its icon is looked up by. */
	id: number
	name: string
	/** The link path, without the name part of the URL. */
	path: string
	lines: string[]
}

export const parseBadges = (list: readonly unknown[]): ProfileCard[] =>
	records(list).flatMap((badge) => {
		const id = badge["id"]
		const name = text(badge["name"])
		return isId(id) && name ? [{ id, name, path: `/badges/${id}`, lines: [] }] : []
	})

export const parseGroups = (list: readonly unknown[]): ProfileCard[] =>
	records(list).flatMap((entry) => {
		const id = field(entry, "group", "id")
		const name = text(field(entry, "group", "name"))
		const members = field(entry, "group", "memberCount")
		const role = text(field(entry, "role", "name"))

		return isId(id) && name
			? [
					{
						id,
						name,
						path: `/communities/${id}`,
						lines: [
							...(typeof members === "number"
								? [`${members.toLocaleString("en-US")} Members`]
								: []),
							...(role ? [role] : []),
						],
					},
				]
			: []
	})

export const parseGames = (list: readonly unknown[]): { card: ProfileCard; visits: number }[] =>
	records(list).flatMap((game) => {
		const id = game["id"]
		const placeId = field(game, "rootPlace", "id")
		const name = text(game["name"])

		if (!isId(id) || !isId(placeId) || !name) {
			return []
		}

		const placeVisits = game["placeVisits"]
		const visits = typeof placeVisits === "number" ? placeVisits : 0

		return [
			{
				card: {
					id,
					name,
					path: `/games/${placeId}`,
					lines: [`${visits.toLocaleString("en-US")} ${visits === 1 ? "Visit" : "Visits"}`],
				},
				visits,
			},
		]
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

/** Types sold in the Marketplace. Others belong on the Creator Store or a game page. */
const AVATAR_TYPES = new Set<number>([
	AssetType.TShirt,
	AssetType.Hat,
	AssetType.Shirt,
	AssetType.Pants,
	AssetType.Head,
	AssetType.Face,
	AssetType.Gear,
	AssetType.Animation,
	AssetType.Arms,
	AssetType.Legs,
	AssetType.Torso,
	AssetType.RightArm,
	AssetType.LeftArm,
	AssetType.LeftLeg,
	AssetType.RightLeg,
	AssetType.HairAccessory,
	AssetType.FaceAccessory,
	AssetType.NeckAccessory,
	AssetType.ShoulderAccessory,
	AssetType.FrontAccessory,
	AssetType.BackAccessory,
	AssetType.WaistAccessory,
	AssetType.ClimbAnimation,
	AssetType.DeathAnimation,
	AssetType.FallAnimation,
	AssetType.IdleAnimation,
	AssetType.JumpAnimation,
	AssetType.RunAnimation,
	AssetType.SwimAnimation,
	AssetType.WalkAnimation,
	AssetType.PoseAnimation,
	AssetType.EarAccessory,
	AssetType.EyeAccessory,
	AssetType.EmoteAnimation,
	AssetType.TShirtAccessory,
	AssetType.ShirtAccessory,
	AssetType.PantsAccessory,
	AssetType.JacketAccessory,
	AssetType.SweaterAccessory,
	AssetType.ShortsAccessory,
	AssetType.LeftShoeAccessory,
	AssetType.RightShoeAccessory,
	AssetType.DressSkirtAccessory,
	AssetType.EyebrowAccessory,
	AssetType.EyelashAccessory,
	AssetType.MoodAnimation,
	AssetType.DynamicHead,
	AssetType.FaceMakeup,
	AssetType.LipMakeup,
	AssetType.EyeMakeup,
	AssetType.AvatarBackground,
])

export const elsewhereUrl = (assetId: number, assetTypeId: number | null): string | null => {
	if (assetTypeId === null || AVATAR_TYPES.has(assetTypeId)) {
		return null
	}

	return assetTypeId === AssetType.Place
		? `https://www.roblox.com/games/${assetId}`
		: `https://create.roblox.com/store/asset/${assetId}`
}
