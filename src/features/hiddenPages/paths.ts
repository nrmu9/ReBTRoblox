import { localePrefix } from "@/features/privateGames/status"

// Roblox puts a locale in front of some addresses: /de/catalog/1, /pt-br/users/1/profile.
const LOCALE = String.raw`(?:/[a-z]{2}(?:-[a-z]{2,3})?)?`

export type ItemType = "Asset" | "Bundle"

export interface ItemRef {
	type: ItemType
	id: number
}

export type HiddenTarget = { kind: "user"; id: number } | { kind: "item"; item: ItemRef }

const toId = (value: string | undefined): number | null => {
	const id = Number(value)
	return Number.isSafeInteger(id) && id > 0 ? id : null
}

const PROFILE_PATH = new RegExp(`^${LOCALE}/users/(\\d+)/profile(?:/|$)`, "i")
const BANNED_PROFILE_PATH = new RegExp(`^${LOCALE}/banned-users/(\\d+)/profile(?:/|$)`, "i")
const ITEM_PATH = new RegExp(`^${LOCALE}/(catalog|bundles)/(\\d+)(?:/|$)`, "i")
const HIDDEN_ITEM_PATH = new RegExp(`^${LOCALE}/hidden-(catalog|bundles)/(\\d+)(?:/|$)`, "i")
const MARKETPLACE_ROOT = new RegExp(`^${LOCALE}/catalog/?$`, "i")
const ERROR_PAGE = new RegExp(`^${LOCALE}/request-error/?$`, "i")

export const profileUserId = (path: string): number | null => toId(PROFILE_PATH.exec(path)?.[1])

export const bannedProfileUserId = (path: string): number | null => toId(BANNED_PROFILE_PATH.exec(path)?.[1])

const itemFrom = (pattern: RegExp, path: string): ItemRef | null => {
	const match = pattern.exec(path)
	const id = toId(match?.[2])
	return match && id ? { type: match[1]?.toLowerCase() === "bundles" ? "Bundle" : "Asset", id } : null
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
