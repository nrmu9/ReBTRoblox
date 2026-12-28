import { field, isId, isRecord, list, num, str } from "@/api/check"
import { count, ids, recordOf, type Reader } from "@/platform/pageLocalValues"
import { openDb } from "@/features/activity/store"
import type { GroupEntry, ProfileSnapshot } from "@/features/activity/diff"
import type { ListRead } from "@/features/activity/matching"
import type { RequestDirection } from "@/features/activity/requestStep"
import type { Point } from "@/features/activity/samples"
import { CHECK_KINDS, type UserChecks, type WatchChecks } from "@/features/activity/schedule"
import { asBadgeIds, asUserId, asUserIds, type BadgeId, type UserId } from "@/api/ids"

// The activity database's snapshots and check times, by key, each with the reader its value
// goes through. Older versions' values read as before: a reader only drops what nothing wrote.

export interface BadgeSnapshot {
	ids: BadgeId[]
	checkedAt: number
}

export interface FavoriteEntry {
	name: string
	placeId?: number
}

export interface FavoritesSnapshot {
	games: Record<string, FavoriteEntry>
	/** By catalog type, then asset id. */
	items: Record<string, Record<string, FavoriteEntry>>
	/** Lists too long to be read whole, as "games" or a catalog type. */
	cut?: string[]
	/** Lists that last came back empty while the entries from before are kept. */
	empty?: string[]
	/** When each list was last read, as the item types take turns. */
	readAt?: Record<string, number>
	/** The item type the next check starts from. */
	next?: number
}

export interface FollowsSnapshot {
	followersCount: number
	followingsCount: number
	/** The whole list, or null when it is too long to read each time. */
	followers: UserId[] | null
	/** The newest followers, which a long list is checked against. */
	recentFollowers: UserId[]
	followings: UserId[] | null
	/** When each whole list was last read. */
	followersRead?: ListRead
	followingsRead?: ListRead
}

/** What a saved friend list alone doesn't tell. */
export interface FriendsRead {
	at: number
	/** The friend count then, when it was read too. */
	count?: number
	/** How many friends were listed as -1. */
	blanks: number
	/** Friends known to be behind one of those. */
	hidden: UserId[]
	/** Friends logged as added less those lost, since the count was last read. */
	live?: number
}

export interface Requests {
	/** Requests seen, by the other person, and which way each went. */
	pending: Record<string, RequestDirection>
}

export interface GameState {
	name: string
	placeId: number
	updated: string
	saved?: Record<string, Point>
}

/** What Roblox lets people hide, as last seen. Each part has when it was last seen. */
export interface KeptProfile {
	bio?: { text: string; at: number }
	/** Every past username seen, newest first. */
	names?: { list: string[]; at: number }
	/** The username last seen, so a rename adds the old one to names. */
	username?: { name: string; at: number }
	friends?: { ids: UserId[]; at: number }
}

/** A round through the user's friends, saving one profile at a time. */
export interface KeptPass {
	/** Whose friends, as the signed-in account can change. */
	owner: UserId
	friends: UserId[]
	next: number
	/** When the friend list was read. */
	at: number
}

export interface GroupState {
	name: string
	description: string
	shout: string | null
	shoutAt: string | null
	games?: number[]
	/** When `games` was read, and whether there were more. */
	gamesAt?: number
	gamesCut?: boolean
}

export type TrackCheckKey = `game:${number}` | `group:${number}` | `groupGames:${number}`

/** When each tracked game and community check last ran. */
export type TrackChecks = Partial<Record<TrackCheckKey, number>>

export interface WatchTimes {
	/** When presence was last asked for, and last answered. */
	presence?: number
	answered?: number
	quick?: number
}

export interface OwnUser {
	id: UserId
	at: number
}

/** Keys with one value each. */
export interface FixedState {
	trackChecks: TrackChecks
	/** When each watch check last ran, which paces them. */
	watchChecks: WatchChecks
	/** When each watch check last got an answer. */
	watchChecksAnswered: WatchChecks
	watchTimes: WatchTimes
	/** Who is signed in, and when that was asked. */
	watchOwnUser: OwnUser
	/** Presence history has moved out of extension storage. */
	presenceMoved: true
	/** Shared by every account signed in before each had its own. Only ever read, then removed. */
	requests: Requests
	keptPass: KeptPass
	/** Friend changes logged before they could be worked out have been gone through. */
	pastFriendsNamed: true
}

/** Keys made from a prefix and an id. */
export interface TemplateState {
	[key: `friends:${number}`]: UserId[]
	[key: `requests:${number}`]: Requests
	[key: `friendsCount:${number}`]: number
	[key: `profile:${number}`]: ProfileSnapshot
	[key: `badges:${number}`]: BadgeSnapshot
	[key: `favorites:${number}`]: FavoritesSnapshot
	[key: `follows:${number}`]: FollowsSnapshot
	[key: `game:${number}`]: GameState
	[key: `group:${number}`]: GroupState
	[key: `kept:${number}`]: KeptProfile
	[key: `friendsHidden:${number}`]: true
	[key: `friendsRead:${number}`]: FriendsRead
}

export interface ActivityState extends FixedState, TemplateState {}

export type StateKey = keyof ActivityState

const isString = (value: unknown): value is string => typeof value === "string"

const optional = <T>(value: unknown, read: Reader<T>): T | undefined | null =>
	value === undefined ? undefined : read(value)

const nullable = <T>(value: unknown, read: Reader<T>): T | null | undefined =>
	value === null ? null : (read(value) ?? undefined)

const isTrackCheckKey = (key: string): key is TrackCheckKey => /^(?:game|group|groupGames):\d+$/.test(key)

const readTrackChecks: Reader<TrackChecks> = (value) => {
	const all = recordOf(num)(value)

	if (!all) {
		return null
	}

	const checks: TrackChecks = {}

	for (const [key, at] of Object.entries(all)) {
		if (isTrackCheckKey(key)) {
			checks[key] = at
		}
	}

	return checks
}

const readUserChecks: Reader<UserChecks> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	const checks: UserChecks = {}

	for (const kind of CHECK_KINDS) {
		const at = num(value[kind])

		if (at !== null) {
			checks[kind] = at
		}
	}

	return checks
}

const readWatchTimes: Reader<WatchTimes> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	const times: WatchTimes = {}

	for (const key of ["presence", "answered", "quick"] as const) {
		const at = num(value[key])

		if (at !== null) {
			times[key] = at
		}
	}

	return times
}

const readOwnUser: Reader<OwnUser> = (value) => {
	const id = asUserId(field(value, "id"))
	const at = num(field(value, "at"))
	return id !== null && at !== null ? { id, at } : null
}

const readRequests: Reader<Requests> = (value) => {
	const pending = isRecord(value)
		? recordOf<RequestDirection>((way) => (way === "received" || way === "sent" ? way : null))(
				value["pending"],
			)
		: null

	return pending ? { pending } : null
}

const readGroupEntry: Reader<GroupEntry | string> = (value) => {
	if (isString(value)) {
		return value
	}

	const name = str(field(value, "name"))
	const role = str(field(value, "role"))
	const rank = num(field(value, "rank"))
	return name !== null && role !== null && rank !== null ? { name, role, rank } : null
}

const readProfile: Reader<ProfileSnapshot> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	const { name, displayName, description, isBanned } = value
	const avatar = nullable(value["avatar"], str)
	const groups = recordOf(readGroupEntry)(value["groups"])
	const wearing = optional(value["wearing"], ids)

	if (
		!isString(name) ||
		!isString(displayName) ||
		!isString(description) ||
		typeof isBanned !== "boolean" ||
		avatar === undefined ||
		!groups ||
		wearing === null
	) {
		return null
	}

	return {
		name,
		displayName,
		description,
		isBanned,
		avatar,
		groups,
		...(wearing ? { wearing } : {}),
		...(value["bioUnread"] === true ? { bioUnread: true } : {}),
		...(value["groupsEmpty"] === true ? { groupsEmpty: true } : {}),
	}
}

const readBadges: Reader<BadgeSnapshot> = (value) => {
	const list = isRecord(value) ? asBadgeIds(value["ids"]) : null
	const checkedAt = isRecord(value) ? num(value["checkedAt"]) : null
	return list && checkedAt !== null ? { ids: list, checkedAt } : null
}

const readFavorite: Reader<FavoriteEntry> = (value) =>
	isRecord(value) && isString(value["name"])
		? isId(value["placeId"])
			? { name: value["name"], placeId: value["placeId"] }
			: { name: value["name"] }
		: null

const readFavorites: Reader<FavoritesSnapshot> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	const games = recordOf(readFavorite)(value["games"])
	const items = recordOf(recordOf(readFavorite))(value["items"])
	const cut = list(str)(value["cut"])
	const empty = list(str)(value["empty"])
	const readAt = recordOf(num)(value["readAt"])
	const next = count(value["next"])

	return games && items
		? {
				games,
				items,
				...(cut ? { cut } : {}),
				...(empty ? { empty } : {}),
				...(readAt ? { readAt } : {}),
				...(next !== null ? { next } : {}),
			}
		: null
}

const readListRead: Reader<ListRead> = (value) => {
	const at = num(field(value, "at"))
	const read = count(field(value, "count"))
	return at !== null && read !== null ? { at, count: read } : null
}

const readFriendsRead: Reader<FriendsRead> = (value) => {
	const at = num(field(value, "at"))
	const blanks = count(field(value, "blanks"))
	const hidden = asUserIds(field(value, "hidden"))
	const total = count(field(value, "count"))
	const live = num(field(value, "live"))

	return at !== null && blanks !== null && hidden
		? { at, blanks, hidden, ...(total === null ? {} : { count: total }), ...(live ? { live } : {}) }
		: null
}

const readFollows: Reader<FollowsSnapshot> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	const followersCount = count(value["followersCount"])
	const followingsCount = count(value["followingsCount"])
	const followers = nullable(value["followers"], asUserIds)
	const recentFollowers = asUserIds(value["recentFollowers"])
	const followings = nullable(value["followings"], asUserIds)
	const followersRead = readListRead(value["followersRead"])
	const followingsRead = readListRead(value["followingsRead"])

	return followersCount !== null &&
		followingsCount !== null &&
		followers !== undefined &&
		recentFollowers &&
		followings !== undefined
		? {
				followersCount,
				followingsCount,
				followers,
				recentFollowers,
				followings,
				...(followersRead ? { followersRead } : {}),
				...(followingsRead ? { followingsRead } : {}),
			}
		: null
}

const readPoint: Reader<Point> = (value) => {
	const at = num(field(value, "at"))
	const point = num(field(value, "value"))
	return at !== null && point !== null ? { at, value: point } : null
}

const readGame: Reader<GameState> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	const { name, updated } = value
	const placeId = num(value["placeId"])
	const saved = optional(value["saved"], recordOf(readPoint))

	return isString(name) && placeId !== null && isString(updated) && saved !== null
		? { name, placeId, updated, ...(saved ? { saved } : {}) }
		: null
}

const readGroup: Reader<GroupState> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	const { name, description } = value
	const shout = nullable(value["shout"], str)
	const shoutAt = nullable(value["shoutAt"], str)
	const games = optional(value["games"], ids)
	const gamesAt = num(value["gamesAt"])
	const gamesCut = value["gamesCut"]

	return isString(name) &&
		isString(description) &&
		shout !== undefined &&
		shoutAt !== undefined &&
		games !== null
		? {
				name,
				description,
				shout,
				shoutAt,
				...(games ? { games } : {}),
				...(gamesAt !== null ? { gamesAt } : {}),
				...(typeof gamesCut === "boolean" ? { gamesCut } : {}),
			}
		: null
}

const readKeptPass: Reader<KeptPass> = (value) => {
	const owner = asUserId(field(value, "owner"))
	const friends = asUserIds(field(value, "friends"))
	const next = num(field(value, "next"))
	const at = num(field(value, "at"))
	return owner !== null && friends && next !== null && at !== null ? { owner, friends, next, at } : null
}

/** Each part reads on its own, so one that doesn't still leaves the others. */
const readKept: Reader<KeptProfile> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	const kept: KeptProfile = {}
	const bio = value["bio"]
	const names = value["names"]
	const friends = value["friends"]
	const bioText = str(field(bio, "text"))
	const bioAt = num(field(bio, "at"))
	const nameList = field(names, "list")
	const namesAt = num(field(names, "at"))
	const friendIds = asUserIds(field(friends, "ids"))
	const friendsAt = num(field(friends, "at"))
	const username = str(field(value["username"], "name"))
	const usernameAt = num(field(value["username"], "at"))

	if (bioText && bioAt !== null) {
		kept.bio = { text: bioText, at: bioAt }
	}

	if (Array.isArray(nameList) && nameList.every(isString) && namesAt !== null) {
		kept.names = { list: nameList, at: namesAt }
	}

	if (friendIds && friendsAt !== null) {
		kept.friends = { ids: friendIds, at: friendsAt }
	}

	if (username && usernameAt !== null) {
		kept.username = { name: username, at: usernameAt }
	}

	return kept
}

const FIXED: { [K in keyof FixedState]: Reader<FixedState[K]> } = {
	trackChecks: readTrackChecks,
	watchChecks: recordOf(readUserChecks),
	watchChecksAnswered: recordOf(readUserChecks),
	watchTimes: readWatchTimes,
	watchOwnUser: readOwnUser,
	presenceMoved: (value) => (value === true ? true : null),
	requests: readRequests,
	keptPass: readKeptPass,
	pastFriendsNamed: (value) => (value === true ? true : null),
}

/** By prefix. No prefix may start another. */
const TEMPLATES: Array<[prefix: string, read: Reader<unknown>]> = [
	["friends:", asUserIds satisfies Reader<ActivityState[`friends:${number}`]>],
	["requests:", readRequests satisfies Reader<ActivityState[`requests:${number}`]>],
	["friendsCount:", count satisfies Reader<ActivityState[`friendsCount:${number}`]>],
	["profile:", readProfile satisfies Reader<ActivityState[`profile:${number}`]>],
	["badges:", readBadges satisfies Reader<ActivityState[`badges:${number}`]>],
	["favorites:", readFavorites satisfies Reader<ActivityState[`favorites:${number}`]>],
	["follows:", readFollows satisfies Reader<ActivityState[`follows:${number}`]>],
	["game:", readGame satisfies Reader<ActivityState[`game:${number}`]>],
	["group:", readGroup satisfies Reader<ActivityState[`group:${number}`]>],
	["kept:", readKept satisfies Reader<ActivityState[`kept:${number}`]>],
	["friendsHidden:", ((value) => (value === true ? true : null)) satisfies Reader<true>],
	["friendsRead:", readFriendsRead satisfies Reader<ActivityState[`friendsRead:${number}`]>],
]

const readerOf = <K extends StateKey>(key: K): Reader<ActivityState[K]> | undefined => {
	const fixed: Partial<Record<string, Reader<unknown>>> = FIXED

	return (fixed[key] ?? TEMPLATES.find(([prefix]) => key.startsWith(prefix))?.[1]) as
		Reader<ActivityState[K]> | undefined
}

/** Undefined for a value that doesn't read, as for one never saved. */
export const readState = <K extends StateKey>(key: K, value: unknown): ActivityState[K] | undefined =>
	value === undefined ? undefined : (readerOf(key)?.(value) ?? undefined)

export const getState = async <K extends StateKey>(key: K): Promise<ActivityState[K] | undefined> => {
	const db = await openDb()
	return readState(key, await db.transaction("state").store("state").get(key))
}

/** In one transaction, so none is saved without the others. */
export const setStates = async (values: Partial<ActivityState>): Promise<void> => {
	const db = await openDb()
	const tx = db.transaction("state", "readwrite")

	for (const [key, value] of Object.entries(values)) {
		tx.store("state").put(value, key)
	}

	await tx.committed()
}

/** One value to save along with others. Keeps the value checked against its key. */
export const stateOf = <K extends StateKey>(key: K, value: ActivityState[K]): Partial<ActivityState> => {
	const states: Partial<ActivityState> = {}
	states[key] = value
	return states
}

export const setState = async <K extends StateKey>(key: K, value: ActivityState[K]): Promise<void> => {
	const db = await openDb()
	const tx = db.transaction("state", "readwrite")
	tx.store("state").put(value, key)
	await tx.committed()
}

export const deleteState = async (key: StateKey): Promise<void> => {
	const db = await openDb()
	const tx = db.transaction("state", "readwrite")
	tx.store("state").delete(key)
	await tx.committed()
}
