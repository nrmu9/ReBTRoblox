import { btrLocalStorage } from "@/platform/localStorage"
import { isId, isRecord, isText } from "@/platform/pageInput"
import { api } from "@/api"
import { ownFriends, presence, thumbnails, users, type ThumbType as AnyThumbType } from "@/api/cache"
import { robloxRequest } from "@/api/request"
import { AnswerCache, type CatalogPrice, type Friend } from "@/features/search/match"

const CACHED_QUERIES = 50

const fetchJson = (url: string, signal: AbortSignal): Promise<unknown> => robloxRequest({ url, signal })

const listOf = (value: unknown, key: string): unknown[] => {
	const list = isRecord(value) ? value[key] : null
	return Array.isArray(list) ? list : []
}

const numberOr = (value: unknown, fallback: number) =>
	typeof value === "number" && Number.isFinite(value) ? value : fallback

const optionalNumber = (value: unknown) =>
	typeof value === "number" && Number.isFinite(value) ? value : null

// Typing back over a word asks nothing again; asks for the same text at once share one request.
const shared = <T>(
	answers: AnswerCache<T>,
	asks: Map<string, Promise<T>>,
	key: string,
	ask: () => Promise<T>,
): Promise<T> => {
	const known = answers.get(key)

	if (known !== undefined) {
		return Promise.resolve(known)
	}

	let promise = asks.get(key)

	if (!promise) {
		const started = ask()
		promise = started
		asks.set(key, started)

		void started.then(
			(value) => {
				answers.set(key, value)
				asks.delete(key)
			},
			() => {
				if (asks.get(key) === started) {
					asks.delete(key)
				}
			},
		)
	}

	return promise
}

export interface FoundUser {
	id: number
	name: string
	displayName: string
	verified: boolean
	/** The name typed was one this user had before. */
	formerName?: string
}

const userAnswers = new AnswerCache<FoundUser | null>(CACHED_QUERIES)
const userAsks = new Map<string, Promise<FoundUser | null>>()

/** The user with exactly this name, current or past. */
export const findUsername = (username: string, signal: AbortSignal): Promise<FoundUser | null> =>
	shared(userAnswers, userAsks, username.toLowerCase(), async () => {
		const [user] = await api.users.byUsernames(
			{ usernames: [username], excludeBannedUsers: false },
			{ signal },
		)

		if (!user || !isText(user.name, 50) || !user.name) {
			return null
		}

		const found: FoundUser = {
			id: user.id,
			name: user.name,
			displayName: isText(user.displayName, 100) ? user.displayName : user.name,
			verified: user.hasVerifiedBadge,
		}

		if (user.name.toLowerCase() !== username.toLowerCase()) {
			found.formerName = username
		}

		return found
	})

export interface FoundGame {
	universeId: number
	placeId: number
	name: string
	url: string
	playing: number
	upVotes: number
	downVotes: number
}

const gameAnswers = new AnswerCache<FoundGame[]>(CACHED_QUERIES)
const gameAsks = new Map<string, Promise<FoundGame[]>>()
const SESSION_ID = crypto.randomUUID()
const GAME_PATH = /^\/games\/\d+\/[^/?#]*$/

/** Roblox's own experience search, sponsored results left out. */
export const searchGames = (query: string, limit: number, signal: AbortSignal): Promise<FoundGame[]> =>
	shared(gameAnswers, gameAsks, query.toLowerCase(), async () => {
		const json = await fetchJson(
			`https://apis.roblox.com/search-api/omni-search?searchQuery=${encodeURIComponent(query)}&sessionId=${SESSION_ID}&pageType=Game`,
			signal,
		)

		const games: FoundGame[] = []

		for (const group of listOf(json, "searchResults")) {
			if (!isRecord(group) || group["contentGroupType"] !== "Game") {
				continue
			}

			for (const game of listOf(group, "contents")) {
				if (
					!isRecord(game) ||
					game["isSponsored"] === true ||
					!isId(game["universeId"]) ||
					!isId(game["rootPlaceId"]) ||
					!isText(game["name"], 200) ||
					games.some((x) => x.universeId === game["universeId"])
				) {
					continue
				}

				const path = typeof game["canonicalUrlPath"] === "string" ? game["canonicalUrlPath"] : ""

				games.push({
					universeId: game["universeId"],
					placeId: game["rootPlaceId"],
					name: game["name"],
					url: `https://www.roblox.com${GAME_PATH.test(path) ? path : `/games/${game["rootPlaceId"]}/`}`,
					playing: numberOr(game["playerCount"], 0),
					upVotes: numberOr(game["totalUpVotes"], 0),
					downVotes: numberOr(game["totalDownVotes"], 0),
				})
			}
		}

		return games.slice(0, limit)
	})

export interface FoundItem extends CatalogPrice {
	id: number
	bundle: boolean
	name: string
	url: string
	creator: string
}

const itemAnswers = new AnswerCache<FoundItem[]>(CACHED_QUERIES)
const itemAsks = new Map<string, Promise<FoundItem[]>>()
// The catalog only takes a few page sizes, 10 being the smallest.
const CATALOG_PAGE = 10

export const searchItems = (query: string, limit: number, signal: AbortSignal): Promise<FoundItem[]> =>
	shared(itemAnswers, itemAsks, query.toLowerCase(), async () => {
		const json = await fetchJson(
			`https://catalog.roblox.com/v2/search/items/details?Keyword=${encodeURIComponent(query)}&Limit=${CATALOG_PAGE}`,
			signal,
		)

		const items: FoundItem[] = []

		for (const item of listOf(json, "data")) {
			if (!isRecord(item) || !isId(item["id"]) || !isText(item["name"], 200) || !item["name"]) {
				continue
			}

			const bundle = item["itemType"] === "Bundle"

			items.push({
				id: item["id"],
				bundle,
				name: item["name"],
				url: `https://www.roblox.com/${bundle ? "bundles" : "catalog"}/${item["id"]}/`,
				creator: isText(item["creatorName"], 100) ? item["creatorName"] : "",
				price: optionalNumber(item["price"]),
				lowestPrice: optionalNumber(item["lowestPrice"]),
				lowestResalePrice: optionalNumber(item["lowestResalePrice"]),
				hasResellers: item["hasResellers"] === true,
				isOffSale: item["isOffSale"] === true,
				priceStatus: typeof item["priceStatus"] === "string" ? item["priceStatus"] : undefined,
			})
		}

		return items.slice(0, limit)
	})

const FRIENDS_KEY = "fastsearchCache"
const NAMES_FRESH_FOR = 24 * 60 * 60e3

interface StoredFriends {
	at: number
	friends: Friend[]
}

const isFriend = (value: unknown): value is Friend =>
	isRecord(value) &&
	isId(value["id"]) &&
	isText(value["name"], 50) &&
	!!value["name"] &&
	isText(value["displayName"], 100)

// Fast User Search kept names by id; at 0 they are asked again on the first update.
const fromOldCache = (value: Record<string, unknown>): StoredFriends => ({
	at: 0,
	friends: Object.entries(value).flatMap(([id, entry]) => {
		const friend = isRecord(entry)
			? { id: Number(id), name: entry["name"], displayName: entry["displayName"] ?? entry["name"] }
			: null
		return isFriend(friend)
			? [{ ...friend, verified: isRecord(entry) && entry["verified"] === true }]
			: []
	}),
})

const readStoredFriends = (): StoredFriends | null => {
	try {
		const value = btrLocalStorage.getItem(FRIENDS_KEY)

		if (isRecord(value) && typeof value["at"] === "number" && Array.isArray(value["friends"])) {
			return { at: value["at"], friends: value["friends"].filter(isFriend) }
		}

		if (isRecord(value)) {
			return fromOldCache(value)
		}
	} catch {}

	return null
}

let storedFriends: StoredFriends | null | undefined
let friendsUpdate: Promise<Friend[]> | null = null

/** Last known friends, at once; empty before the first load. */
export const knownFriends = (): Friend[] => {
	storedFriends ??= readStoredFriends()
	return storedFriends?.friends ?? []
}

/** Brings the list up to date, only asking names for friends it hasn't seen. */
export const updateFriends = (me: number): Promise<Friend[]> => {
	friendsUpdate ??= (async () => {
		const ids = await ownFriends.ids(me)

		if (!ids) {
			throw new Error("friends list failed")
		}

		const known = knownFriends()
		const at = storedFriends?.at ?? 0
		const fresh = Date.now() - at < NAMES_FRESH_FOR
		const byId = new Map(fresh ? known.map((friend) => [friend.id, friend]) : [])

		for (const user of await users.list(ids.filter((id) => !byId.has(id)))) {
			byId.set(user.id, {
				id: user.id,
				name: user.name,
				displayName: user.displayName || user.name,
				verified: user.hasVerifiedBadge,
			})
		}

		const friends = ids.flatMap((id) => byId.get(id) ?? [])
		storedFriends = { at: fresh ? at : Date.now(), friends }
		btrLocalStorage.setItem(FRIENDS_KEY, storedFriends)
		return friends
	})()

	friendsUpdate.catch(() => {
		friendsUpdate = null
	})

	return friendsUpdate
}

export type ThumbType = Extract<
	AnyThumbType,
	"AvatarHeadShot" | "GameIcon" | "Asset" | "BundleThumbnail" | "Outfit"
>

/** Every thumbnail asked for in the same moment goes in one request. */
export const getThumb = (type: ThumbType, id: number): Promise<string | null> =>
	thumbnails.get({ type, id, size: "150x150", format: "Webp" })

export interface Presence {
	type: number
	place: string
	placeId: number | null
}

export const getPresences = (userIds: readonly number[]): Map<number, Promise<Presence | null>> => {
	const found = presence.getMany(userIds)

	return new Map(
		userIds.map((id) => [
			id,
			found.then((byId) => {
				const info = byId.get(id)
				return info
					? {
							type: info.userPresenceType,
							place: isText(info.lastLocation, 200) ? info.lastLocation : "",
							placeId: isId(info.placeId) ? info.placeId : null,
						}
					: null
			}),
		]),
	)
}
