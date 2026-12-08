import { arrayOf, bool, isId, isRecord, num, str } from "@/api/check"
import type { CreatorGames } from "@/features/hiding/rules"
import type { GameStats } from "@/features/bookmarks/homeSorts"

// The btrLocalStorage values the page world reads, with their readers. Apart from
// src/platform/localValues.ts so inject.js carries only these.

export type Reader<T> = (value: unknown) => T | null

export const id: Reader<number> = (value) => (isId(value) ? value : null)
export const ids: Reader<number[]> = (value) => arrayOf(value, id)
export const strings: Reader<string[]> = (value) => arrayOf(value, str)
export const count: Reader<number> = (value) =>
	Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : null

/** A record of `read` values. Entries that fail are left out. */
export const recordOf =
	<T>(read: Reader<T>): Reader<Record<string, T>> =>
	(value) => {
		if (!isRecord(value)) {
			return null
		}

		const out: Record<string, T> = {}

		for (const [key, entry] of Object.entries(value)) {
			const item = read(entry)

			if (item !== null) {
				out[key] = item
			}
		}

		return out
	}

const readCreatorGame: Reader<CreatorGames[string]> = (value) => {
	const at = Array.isArray(value) ? num(value[0]) : null
	const games = Array.isArray(value) ? ids(value[1]) : null
	return at !== null && games ? [at, games] : null
}

const readGameStats: Reader<GameStats> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	const playerCount = count(value["playerCount"])
	const totalUpVotes = count(value["totalUpVotes"])
	const totalDownVotes = count(value["totalDownVotes"])
	const name = value["name"]

	return playerCount !== null && totalUpVotes !== null && totalDownVotes !== null
		? { ...(typeof name === "string" ? { name } : {}), playerCount, totalUpVotes, totalDownVotes }
		: null
}

export interface PageValues {
	hiddenCreatorGames: CreatorGames
	dislikedPlaces: string[]
	/** The user whose Home friends row Roblox didn't show. */
	homeNoFriends: number
	homeFriendsIsTwoLines: boolean
	bookmarkStats: Record<string, GameStats>
	cachedRobux: number
	shortChats: Record<string, string>
	chatBlockedUntil: number
}

export const PAGE_READERS: { [K in keyof PageValues]: Reader<PageValues[K]> } = {
	hiddenCreatorGames: recordOf(readCreatorGame),
	dislikedPlaces: strings,
	homeNoFriends: id,
	homeFriendsIsTwoLines: bool,
	bookmarkStats: recordOf(readGameStats),
	cachedRobux: count,
	shortChats: recordOf(str),
	chatBlockedUntil: num,
}

/** Of those, the ones the page world may also write. */
export const PAGE_WRITES = [
	"homeNoFriends",
	"homeFriendsIsTwoLines",
	"bookmarkStats",
	"cachedRobux",
	"shortChats",
	"chatBlockedUntil",
] as const

export type PageReadableKey = keyof PageValues
export type PageWritableKey = (typeof PAGE_WRITES)[number]

export const isPageReadable = (key: unknown): key is PageReadableKey =>
	typeof key === "string" && Object.hasOwn(PAGE_READERS, key)

export const isPageWritable = (key: unknown): key is PageWritableKey =>
	PAGE_WRITES.some((name) => name === key)

export const readPageValue = <K extends PageReadableKey>(key: K, value: unknown): PageValues[K] | null => {
	const read: Reader<PageValues[K]> = PAGE_READERS[key]
	return read(value)
}
