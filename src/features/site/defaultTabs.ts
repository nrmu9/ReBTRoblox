// No imports: the page world runs this at document_start, before the page reads its address.

/** "none" keeps Roblox's own first tab. */
export const ROBLOX_DEFAULT = ["none", "Roblox's default"] as const

/** The inventory's top-level categories, by their hash route. */
export const INVENTORY_TABS = [
	ROBLOX_DEFAULT,
	["accessories", "Accessories"],
	["animations", "Animations"],
	["audio", "Audio"],
	["avatar-animations", "Avatar Animations"],
	["backgrounds", "Backgrounds"],
	["badges", "Badges"],
	["bottoms", "Bottoms"],
	["bundles", "Bundles"],
	["classic-clothing", "Classic Clothing"],
	["decals", "Decals"],
	["emote-animations", "Emotes"],
	["hair-accessories", "Hair"],
	["dynamic-heads", "Heads"],
	["makeup", "Makeup"],
	["meshparts", "Meshes"],
	["models", "Models & Packages"],
	["game-passes", "Passes"],
	["places", "Places"],
	["plugins", "Plugins"],
	["shoes", "Shoes"],
	["tops", "Tops"],
	["video", "Video"],
] as const

export const FRIENDS_TABS = [
	ROBLOX_DEFAULT,
	["friends", "Friends"],
	["following", "Following"],
	["followers", "Followers"],
	["friend-requests", "Requests"],
] as const

export const MESSAGES_TABS = [
	ROBLOX_DEFAULT,
	["inbox", "Inbox"],
	["sent", "Sent"],
	["news", "News"],
	["archive", "Archive"],
] as const

export type TabPage = "inventory" | "friends" | "messages"

export interface TabPageMatch {
	readonly page: TabPage
	/** The user in the address, or null for the viewer's own page without one. */
	readonly userId: number | null
}

const LOCALE = "(?:/[a-z]{2}(?:-[a-z]{2,3})?)?"

const PATHS: Array<[TabPage, RegExp]> = [
	["inventory", new RegExp(`^${LOCALE}/users/(?:(\\d+)/)?inventory/?$`, "i")],
	["friends", new RegExp(`^${LOCALE}/users/(?:(\\d+)/)?friends/?$`, "i")],
	["messages", new RegExp(`^${LOCALE}/my/messages/?$`, "i")],
]

export const tabPageOf = (pathname: string): TabPageMatch | null => {
	for (const [page, path] of PATHS) {
		const match = path.exec(pathname)

		if (match) {
			return { page, userId: match[1] ? Number(match[1]) : null }
		}
	}

	return null
}

/** True when the hash already names a tab, as a link that picks one does. */
export const namesTab = (hash: string): boolean => !/^(?:#!?\/?)?$/.test(hash)

/**
 * The hash to open the page on, or null to leave it. Requests only opens on the viewer's own friends page.
 * isOwn is null until that is known.
 */
export const defaultTabHash = (
	match: TabPageMatch,
	hash: string,
	choice: unknown,
	isOwn: boolean | null,
): string | null => {
	if (namesTab(hash) || typeof choice !== "string" || choice === "none") {
		return null
	}

	const options: readonly (readonly [string, string])[] =
		match.page === "inventory" ? INVENTORY_TABS : match.page === "friends" ? FRIENDS_TABS : MESSAGES_TABS

	if (!options.some(([value]) => value === choice)) {
		return null
	}

	if (match.page === "friends" && choice === "friend-requests" && match.userId !== null && isOwn !== true) {
		return null
	}

	return `#!/${choice}`
}
