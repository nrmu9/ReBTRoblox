// roblox.com's own localStorage, which Roblox's scripts can read and clear. Only what the page world
// needs before first paint stays here: the settings copy in src/pageWorld/state.ts and the heights in
// src/dom/holdSpace.ts. Everything else is in btrLocalStorage.

export const SITE_PREFIX = "ReBTRoblox:"

/** Set once this origin's older values have moved to btrLocalStorage. */
export const MOVED_KEY = `${SITE_PREFIX}moved`

/** Keys, without the prefix, that stay on the site. */
export const staysOnSite = (key: string): boolean =>
	key === "pageSettings" || key === "moved" || key.startsWith("heldSpace-")

export interface SiteValue {
	value: unknown
	expires?: number
}

/** An optional `expires=<ms>;` then JSON. Null when unreadable or expired. */
export const decodeSiteValue = (text: string | null, now = Date.now()): SiteValue | null => {
	if (text === null) {
		return null
	}

	let start = 0
	let expires: number | undefined

	if (text.startsWith("expires=")) {
		const match = /^expires=([^;]*);/.exec(text)
		const at = match ? Number.parseInt(match[1] ?? "", 10) : Number.NaN

		if (!match || !Number.isSafeInteger(at) || at <= now) {
			return null
		}

		expires = at
		start = match[0].length
	}

	try {
		const value: unknown = JSON.parse(text.slice(start))
		return expires === undefined ? { value } : { value, expires }
	} catch {
		return null
	}
}

export const readSiteValue = (key: string): unknown => {
	try {
		const name = SITE_PREFIX + key
		const text = localStorage.getItem(name)
		const found = decodeSiteValue(text)

		if (!found && text !== null) {
			localStorage.removeItem(name)
		}

		return found?.value ?? null
	} catch {
		return null
	}
}

export const writeSiteValue = (key: string, value: unknown, expires: number): void => {
	try {
		localStorage.setItem(SITE_PREFIX + key, `expires=${expires};${JSON.stringify(value)}`)
	} catch {}
}

/** Null where the browser blocks the site's storage, which throws on access. */
export const siteStorage = (): Storage | null => {
	try {
		return localStorage
	} catch {
		return null
	}
}
