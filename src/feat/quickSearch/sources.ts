import { btrLocalStorage } from "@/core/storage"
import { isId, isRecord, isText } from "@/core/pageInput"
import { getOwnFriendIds } from "@/feat/profile/social"
import { BATCH, chunks, getUsers, postJson } from "@/rbx/requests"
import { RobloxApi } from "@/rbx/RobloxApi"
import { AnswerCache, type CatalogPrice, type Friend } from "@/feat/quickSearch/match"

const CACHED_QUERIES = 50

const fetchJson = async (url: string, signal: AbortSignal, init?: RequestInit): Promise<unknown> => {
	const res = await fetch(url, { credentials: "include", signal, ...init })

	if (!res.ok) {
		throw new Error(`${res.status} from ${url}`)
	}

	return res.json()
}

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

		started.then(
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
		const json = await fetchJson("https://users.roblox.com/v1/usernames/users", signal, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ usernames: [username], excludeBannedUsers: false }),
		})

		const user = listOf(json, "data")[0]

		if (!isRecord(user) || !isId(user.id) || !isText(user.name, 50) || !user.name) {
			return null
		}

		const found: FoundUser = {
			id: user.id,
			name: user.name,
			displayName: isText(user.displayName, 100) && user.displayName ? user.displayName : user.name,
			verified: user.hasVerifiedBadge === true,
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
			if (!isRecord(group) || group.contentGroupType !== "Game") {
				continue
			}

			for (const game of listOf(group, "contents")) {
				if (
					!isRecord(game) ||
					game.isSponsored === true ||
					!isId(game.universeId) ||
					!isId(game.rootPlaceId) ||
					!isText(game.name, 200) ||
					games.some((x) => x.universeId === game.universeId)
				) {
					continue
				}

				const path = typeof game.canonicalUrlPath === "string" ? game.canonicalUrlPath : ""

				games.push({
					universeId: game.universeId,
					placeId: game.rootPlaceId,
					name: game.name,
					url: `https://www.roblox.com${GAME_PATH.test(path) ? path : `/games/${game.rootPlaceId}/`}`,
					playing: numberOr(game.playerCount, 0),
					upVotes: numberOr(game.totalUpVotes, 0),
					downVotes: numberOr(game.totalDownVotes, 0),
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
			if (!isRecord(item) || !isId(item.id) || !isText(item.name, 200) || !item.name) {
				continue
			}

			const bundle = item.itemType === "Bundle"

			items.push({
				id: item.id,
				bundle,
				name: item.name,
				url: `https://www.roblox.com/${bundle ? "bundles" : "catalog"}/${item.id}/`,
				creator: isText(item.creatorName, 100) ? item.creatorName : "",
				price: optionalNumber(item.price),
				lowestPrice: optionalNumber(item.lowestPrice),
				lowestResalePrice: optionalNumber(item.lowestResalePrice),
				hasResellers: item.hasResellers === true,
				isOffSale: item.isOffSale === true,
				priceStatus: typeof item.priceStatus === "string" ? item.priceStatus : undefined,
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
	isId(value.id) &&
	isText(value.name, 50) &&
	!!value.name &&
	isText(value.displayName, 100)

// Fast User Search kept names by id; at 0 they are asked again on the first update.
const fromOldCache = (value: Record<string, unknown>): StoredFriends => ({
	at: 0,
	friends: Object.entries(value).flatMap(([id, entry]) => {
		const friend = isRecord(entry)
			? { id: Number(id), name: entry.name, displayName: entry.displayName ?? entry.name }
			: null
		return isFriend(friend) ? [{ ...friend, verified: isRecord(entry) && entry.verified === true }] : []
	}),
})

const readStoredFriends = (): StoredFriends | null => {
	try {
		const value = btrLocalStorage.getItem(FRIENDS_KEY)

		if (isRecord(value) && typeof value.at === "number" && Array.isArray(value.friends)) {
			return { at: value.at, friends: value.friends.filter(isFriend) }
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
		const ids = await getOwnFriendIds(me)

		if (!ids) {
			throw new Error("friends list failed")
		}

		const known = knownFriends()
		const at = storedFriends?.at ?? 0
		const fresh = Date.now() - at < NAMES_FRESH_FOR
		const byId = new Map(fresh ? known.map((friend) => [friend.id, friend]) : [])

		for (const user of await getUsers(ids.filter((id) => !byId.has(id)))) {
			const verified = (user as { hasVerifiedBadge?: unknown }).hasVerifiedBadge === true
			byId.set(user.id, {
				id: user.id,
				name: user.name,
				displayName: user.displayName || user.name,
				verified,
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

export type ThumbType = "AvatarHeadShot" | "GameIcon" | "Asset" | "BundleThumbnail" | "Outfit"

interface ThumbJob {
	type: ThumbType
	id: number
	done: (url: string | null) => void
}

const thumbs = new Map<string, Promise<string | null>>()
const queued = new Map<string, ThumbJob>()
let flushQueued = false
// A thumbnail Roblox is still making is asked for once more after this.
const PENDING_RETRY = 1500

const thumbKey = (job: { type: ThumbType; id: number }) => `${job.type}:${job.id}`

const askThumbs = async (jobs: readonly ThumbJob[]) => {
	const json = await postJson(
		"https://thumbnails.roblox.com/v1/batch",
		jobs.map((job) => ({
			requestId: thumbKey(job),
			type: job.type,
			targetId: job.id,
			size: "150x150",
			format: "Webp",
			isCircular: false,
		})),
	)

	const results = new Map<string, { state: string; url: string | null }>()

	for (const entry of listOf(json, "data")) {
		if (isRecord(entry) && typeof entry.requestId === "string") {
			const url = typeof entry.imageUrl === "string" && entry.imageUrl ? entry.imageUrl : null
			results.set(entry.requestId, { state: String(entry.state), url })
		}
	}

	return results
}

const flushThumbs = async () => {
	const jobs = [...queued.values()]
	queued.clear()
	flushQueued = false

	for (const batch of chunks(jobs, BATCH.thumbnails)) {
		const results = await askThumbs(batch)
		const pending = batch.filter((job) => results.get(thumbKey(job))?.state === "Pending")

		for (const job of batch) {
			if (!pending.includes(job)) {
				job.done(results.get(thumbKey(job))?.url ?? null)
			}
		}

		if (pending.length) {
			setTimeout(async () => {
				const again = await askThumbs(pending)

				for (const job of pending) {
					job.done(again.get(thumbKey(job))?.url ?? null)
				}
			}, PENDING_RETRY)
		}
	}
}

/** Every thumbnail asked for in the same moment goes in one request. */
export const getThumb = (type: ThumbType, id: number): Promise<string | null> => {
	const key = thumbKey({ type, id })
	let promise = thumbs.get(key)

	if (!promise) {
		promise = new Promise((resolve) => queued.set(key, { type, id, done: resolve }))
		thumbs.set(key, promise)

		void promise.then((url) => {
			if (!url) {
				thumbs.delete(key)
			}
		})

		if (!flushQueued) {
			flushQueued = true
			setTimeout(flushThumbs, 0)
		}
	}

	return promise
}

export interface Presence {
	type: number
	place: string
	placeId: number | null
}

// Kept briefly: someone joining a game should show on the next search.
const PRESENCE_TTL = 30e3
const presences = new Map<number, { at: number; promise: Promise<Presence | null> }>()

export const getPresences = (userIds: readonly number[]): Map<number, Promise<Presence | null>> => {
	const now = Date.now()
	const stale = userIds.filter((id) => now - (presences.get(id)?.at ?? 0) > PRESENCE_TTL)

	for (const batch of chunks(stale, BATCH.presence)) {
		const answer = (RobloxApi.presence.getPresence(batch) as Promise<unknown>).then(
			(json) => {
				const byId = new Map<number, Presence>()

				for (const info of listOf(json, "userPresences")) {
					if (isRecord(info) && isId(info.userId)) {
						byId.set(info.userId, {
							type: numberOr(info.userPresenceType, 0),
							place: isText(info.lastLocation, 200) ? info.lastLocation : "",
							placeId: isId(info.placeId) ? info.placeId : null,
						})
					}
				}

				return byId
			},
			() => {
				for (const id of batch) {
					presences.delete(id)
				}
				return new Map<number, Presence>()
			},
		)

		for (const id of batch) {
			presences.set(id, { at: now, promise: answer.then((byId) => byId.get(id) ?? null) })
		}
	}

	const result = new Map<number, Promise<Presence | null>>()

	for (const id of userIds) {
		const known = presences.get(id)
		if (known) {
			result.set(id, known.promise)
		}
	}

	return result
}
