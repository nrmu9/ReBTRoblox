import { isRecord, isRobloxUrl, isText } from "@/platform/pageInput"

export interface Friend {
	id: number
	name: string
	displayName: string
	verified?: boolean
}

export interface FriendMatch {
	friend: Friend
	/** Where the typed text was found, to show it in bold. */
	field: "displayName" | "name"
	start: number
	/** The text is the whole name or its beginning. */
	leads: boolean
}

// 2 to 20 letters, digits and underscores; the oldest accounts have spaces and several underscores.
const USERNAME = /^(?=.{2,20}$)\w+(?: \w+)*$/

export interface PersonQuery {
	name: string
	/** Typed with an @, so only usernames are meant. */
	usernameOnly: boolean
	/** Roblox could have a user with this name. */
	isUsername: boolean
}

export const personQuery = (text: string): PersonQuery => {
	const usernameOnly = text.startsWith("@")
	const name = usernameOnly ? text.slice(1).trim() : text
	return { name, usernameOnly, isUsername: USERNAME.test(name) }
}

/** How many friends come before the user with exactly this name. */
export const friendsBefore = (matches: readonly FriendMatch[], query: PersonQuery): number =>
	query.usernameOnly ? 0 : matches.filter((match) => match.leads).length

const WORD_START = /[\s_.-]/

const rankOf = (text: string, index: number, query: string): number => {
	if (index === 0) {
		return text.length === query.length ? 0 : 1
	}

	return WORD_START.test(text.charAt(index - 1)) ? 2 : 3
}

/** Best first: the exact username, a whole display name, names that start with the text, then words that do. */
export const matchFriends = (
	friends: readonly Friend[],
	query: string,
	limit: number,
	usernameOnly = false,
): FriendMatch[] => {
	const q = query.trim().toLowerCase()

	if (!q) {
		return []
	}

	const scored: { match: FriendMatch; rank: number }[] = []

	for (const friend of friends) {
		const display = friend.displayName.toLowerCase()
		const name = friend.name.toLowerCase()
		const displayAt = usernameOnly ? -1 : display.indexOf(q)
		const nameAt = name.indexOf(q)

		if (displayAt === -1 && nameAt === -1) {
			continue
		}

		const displayRank = displayAt === -1 ? Infinity : rankOf(display, displayAt, q)
		const nameRank = nameAt === -1 ? Infinity : rankOf(name, nameAt, q)
		const byDisplay = displayRank <= nameRank
		const rank = name === q ? -1 : Math.min(displayRank, nameRank)

		scored.push({
			match: {
				friend,
				field: byDisplay ? "displayName" : "name",
				start: byDisplay ? displayAt : nameAt,
				leads: rank <= 1,
			},
			rank,
		})
	}

	return scored
		.toSorted(
			(a, b) =>
				a.rank - b.rank ||
				a.match.start - b.match.start ||
				a.match.friend.displayName.length - b.match.friend.displayName.length ||
				a.match.friend.displayName.localeCompare(b.match.friend.displayName),
		)
		.slice(0, limit)
		.map((x) => x.match)
}

/** The text before, at and after the first match, ignoring case. */
export const splitMatch = (text: string, query: string): [string, string, string] => {
	const q = query.trim().toLowerCase()
	const at = q ? text.toLowerCase().indexOf(q) : -1

	if (at === -1) {
		return [text, "", ""]
	}

	return [text.slice(0, at), text.slice(at, at + q.length), text.slice(at + q.length)]
}

export interface CatalogPrice {
	price?: number | null
	lowestPrice?: number | null
	lowestResalePrice?: number | null
	hasResellers?: boolean
	isOffSale?: boolean
	priceStatus?: string | undefined
}

/** Robux to show, "Free" or "Off sale", the way the Marketplace card does. */
export const itemPrice = (item: CatalogPrice): number | "Free" | "Off sale" => {
	if (item.hasResellers && item.lowestResalePrice) {
		return item.lowestResalePrice
	}

	if (item.isOffSale || item.priceStatus === "Off Sale") {
		return "Off sale"
	}

	const price = item.lowestPrice ?? item.price

	if (price === 0 || item.priceStatus === "Free") {
		return "Free"
	}

	return typeof price === "number" ? price : "Off sale"
}

export const HISTORY_KINDS = ["text", "user", "game", "item"] as const
export type HistoryKind = (typeof HISTORY_KINDS)[number]

export interface HistoryEntry {
	kind: HistoryKind
	label: string
	url: string
	/** A thumbnail for people, games and items; an icon class for text searches. */
	thumb?: string
	icon?: string | undefined
}

const sameEntry = (a: HistoryEntry, b: HistoryEntry) =>
	a.kind === b.kind && (a.kind === "text" ? a.url.toLowerCase() === b.url.toLowerCase() : a.url === b.url)

export const addToHistory = (
	list: readonly HistoryEntry[],
	entry: HistoryEntry,
	max: number,
): HistoryEntry[] => [entry, ...list.filter((other) => !sameEntry(other, entry)).slice(0, max - 1)]

const isThumbUrl = (value: unknown): value is string => {
	if (typeof value !== "string" || value.length > 1000) {
		return false
	}

	try {
		const url = new URL(value)
		return url.protocol === "https:" && url.hostname.endsWith(".rbxcdn.com")
	} catch {
		return false
	}
}

const ICON_CLASS = /^icon-[a-z-]+$/

/** The page can write to its own storage, so only well formed entries come back. */
export const parseHistory = (value: unknown, max: number): HistoryEntry[] => {
	if (!Array.isArray(value)) {
		return []
	}

	const entries: HistoryEntry[] = []

	for (const item of value) {
		if (
			!isRecord(item) ||
			!isRobloxUrl(item["url"]) ||
			!isText(item["label"], 200) ||
			!item["label"].trim()
		) {
			continue
		}

		const kind = HISTORY_KINDS.find((x) => x === item["kind"])

		if (!kind) {
			continue
		}

		const entry: HistoryEntry = { kind, label: item["label"], url: item["url"] }

		if (isThumbUrl(item["thumb"])) {
			entry.thumb = item["thumb"]
		}

		if (typeof item["icon"] === "string" && ICON_CLASS.test(item["icon"])) {
			entry.icon = item["icon"]
		}

		entries.push(entry)
	}

	return entries.slice(0, max)
}

export class AnswerCache<T> {
	private readonly entries = new Map<string, T>()

	constructor(private readonly size: number) {}

	get(key: string): T | undefined {
		const value = this.entries.get(key)

		if (value !== undefined) {
			this.entries.delete(key)
			this.entries.set(key, value)
		}

		return value
	}

	set(key: string, value: T): void {
		this.entries.delete(key)
		this.entries.set(key, value)

		for (const old of this.entries.keys()) {
			if (this.entries.size <= this.size) {
				break
			}
			this.entries.delete(old)
		}
	}
}
