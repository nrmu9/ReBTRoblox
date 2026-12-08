import { AssetType } from "@/api/enums"
import { type AssetId, type BadgeId, toAssetId, toBadgeId } from "@/api/ids"

export type Removable = { id: AssetId; kind: "asset" } | { id: BadgeId; kind: "badge" }

export const removable = (id: number, kind: Removable["kind"]): Removable =>
	kind === "badge" ? { id: toBadgeId(id), kind } : { id: toAssetId(id), kind }

// Models, decals, meshes, audio, animations, classic clothing and badges: what Roblox lets you delete.
export const REMOVABLE_TYPES: ReadonlySet<number> = new Set([
	AssetType.TShirt,
	AssetType.Audio,
	AssetType.Model,
	AssetType.Shirt,
	AssetType.Pants,
	AssetType.Decal,
	AssetType.Animation,
	AssetType.MeshPart,
	AssetType.Badge,
])

export const isBadgeType = (assetTypeId: number): boolean => assetTypeId === AssetType.Badge

// Creator Store items link to create.roblox.com/store/asset, the rest to www.
const ITEM_LINK = /\/(catalog|library|badges|store\/asset)\/(\d+)(?:[/?#]|$)/

export const parseItemLink = (href: string): Removable | null => {
	const match = href.match(ITEM_LINK)
	const id = Number(match?.[2])

	if (!match || !Number.isSafeInteger(id) || id <= 0) {
		return null
	}

	return removable(id, match[1] === "badges" ? "badge" : "asset")
}

const ROBLOX_PROFILE = /\/users\/1\/profile(?:[/?#]|$)/

// Roblox's own items can't be deleted, so they never get a check mark.
export const madeByRoblox = (creatorHref: string): boolean => ROBLOX_PROFILE.test(creatorHref)

const INVENTORY_PATH = /^(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/users\/(?:(\d+)\/)?inventory\/?$/i

export const isOwnInventory = (pathname: string, me: number): boolean => {
	const match = pathname.match(INVENTORY_PATH)
	return !!match && (!match[1] || Number(match[1]) === me)
}
