import { localePrefix } from "@/features/privateGames/status"
import { type AssetId, asUserId, type BundleId, toAssetId, toBundleId, type UserId } from "@/api/ids"

// Roblox puts a locale in front of some addresses: /de/catalog/1, /pt-br/users/1/profile.
const LOCALE = String.raw`(?:/[a-z]{2}(?:-[a-z]{2,3})?)?`

export type ItemType = "Asset" | "Bundle"

export type ItemRef = { type: "Asset"; id: AssetId } | { type: "Bundle"; id: BundleId }

/** The id from an address, typed by the kind the address names. */
export const itemRef = (type: ItemType, id: number): ItemRef =>
	type === "Bundle" ? { type, id: toBundleId(id) } : { type, id: toAssetId(id) }

export type HiddenTarget = { kind: "user"; id: UserId } | { kind: "item"; item: ItemRef }

const toId = (value: string | undefined): number | null => {
	const id = Number(value)
	return Number.isSafeInteger(id) && id > 0 ? id : null
}

const PROFILE_PATH = new RegExp(`^${LOCALE}/users/(\\d+)/profile(?:/|$)`, "i")
const ITEM_PATH = new RegExp(`^${LOCALE}/(catalog|bundles)/(\\d+)(?:/|$)`, "i")
const HIDDEN_ITEM_PATH = new RegExp(`^${LOCALE}/hidden-(catalog|bundles)/(\\d+)(?:/|$)`, "i")
const MARKETPLACE_ROOT = new RegExp(`^${LOCALE}/catalog/?$`, "i")
const ERROR_PAGE = new RegExp(`^${LOCALE}/request-error/?$`, "i")

export const profileUserId = (path: string): UserId | null => asUserId(Number(PROFILE_PATH.exec(path)?.[1]))

const itemFrom = (pattern: RegExp, path: string): ItemRef | null => {
	const match = pattern.exec(path)
	const id = toId(match?.[2])
	return match && id ? itemRef(match[1]?.toLowerCase() === "bundles" ? "Bundle" : "Asset", id) : null
}

export const catalogItem = (path: string): ItemRef | null => itemFrom(ITEM_PATH, path)

export const hiddenItem = (path: string): ItemRef | null => itemFrom(HIDDEN_ITEM_PATH, path)

export const isMarketplaceRoot = (path: string): boolean => MARKETPLACE_ROOT.test(path)

export const isErrorPage = (path: string): boolean => ERROR_PAGE.test(path)

export const bannedProfilePath = (userId: number, currentPath = ""): string =>
	`${localePrefix(currentPath)}/banned-users/${userId}/profile`

export const hiddenItemPath = (item: ItemRef, currentPath = ""): string =>
	`${localePrefix(currentPath)}/hidden-${item.type === "Bundle" ? "bundles" : "catalog"}/${item.id}`

export const itemPath = (item: ItemRef): string =>
	`/${item.type === "Bundle" ? "bundles" : "catalog"}/${item.id}`

/** Roblox sends a banned profile to its error page and a hidden item to the Marketplace. */
export const redirectTarget = (fromPath: string, toPath: string): HiddenTarget | null => {
	const userId = profileUserId(fromPath)

	if (userId) {
		return isErrorPage(toPath) ? { kind: "user", id: userId } : null
	}

	const item = catalogItem(fromPath)
	return item && isMarketplaceRoot(toPath) ? { kind: "item", item } : null
}
