import { arrayOf, asRecord, bool, isId, isInt, isRecord, num, str } from "@/api/check"
import {
	id,
	ids,
	PAGE_READERS,
	recordOf,
	strings,
	type PageValues,
	type Reader,
} from "@/platform/pageLocalValues"
import type { ServerAddress } from "@/platform/messages"
import type { RegionPlace } from "@/features/servers/regions"
import type { KnownName } from "@/features/hiding/names"
import type { HiddenGame } from "@/features/hiddenGames/lists"
import type { SentAmounts } from "@/features/robux/transfer"
import type { PassPlace } from "@/features/privateGames/passPlaces"
import type { RecentEntries } from "@/util/recent"
import { asUserId, asUserIds, type UserId } from "@/api/ids"

// Every value btrLocalStorage keeps, and how each is read back.
// Like src/api/check.ts, the readers verify the shape the code relies on. Features may check more.

export interface PlayedGame {
	name: string
	rootPlaceId: number
	icon: string
}

export interface OwnedAssetCache {
	lastUserId: UserId | null
	types: Record<string, { list: number[]; lastPopulate: number }>
}

/** A rich link's name, icon and when it was seen. */
export type KeptLink = [name: string, icon: string, at: number]

/** Keys with one value each. The page world's share is in src/platform/pageLocalValues.ts. */
export interface FixedValues extends PageValues {
	searchHistory: object[]
	/** Friends' names for quick search, in either of its two forms. */
	fastsearchCache: object
	serverRegionsSeen: RegionPlace[]
	hiddenNames: Record<string, KnownName>
	homeRows: Record<string, { title: string; subtitle: unknown }>
	homeSections: Record<string, { example?: string }>
	/** Roblox's answer as sent. */
	spendingPrices: Record<string, unknown>
	spendingSide: string
	spendingInsightsRange: object
	memberCounts: RecentEntries<number>
	subplaceNames: RecentEntries<[rootPlaceId: number, name: string]>
	"privateGames.lastGameClick": number
	"privateGames.passPlaces": RecentEntries<PassPlace>
	richLinks: Record<string, KeptLink>
	experimentPages: Record<string, string>
	ownerAssetCache: OwnedAssetCache
	/** The source viewer's options. */
	svSettings: Record<string, unknown>
}

/** Keys made from a prefix and an id. */
export interface TemplateValues {
	[key: `friendIds-${number}`]: UserId[]
	[key: `mutualFriends-${number}-${number}`]: UserId[]
	[key: `serverDetailsV4-${string}`]: ServerAddress
	[key: `hasPlus-${number}`]: boolean
	[key: `robloxPlus-${number}`]: boolean
	[key: `ownCommunities-${number}`]: number[]
	[key: `robuxSent-${number}`]: SentAmounts
	[key: `groupCreated-${number}`]: number
	[key: `groupVisits-${number}`]: number
	[key: `playedTogether-${number}`]: PlayedGame | false
	[key: `hiddenGames:${string}`]: HiddenGame[]
	[key: `privateGames.styles.${string}`]: string[]
	[key: `btrLayeredCache-${string}`]: string
}

export interface LocalValues extends FixedValues, TemplateValues {}

export type LocalKey = keyof LocalValues

/**
 * Values are grouped into one chrome.storage key per record, so a write rewrites only its group.
 * `delay` batches a busy cache's writes.
 */
export const LOCAL_RECORDS = {
	search: {},
	friendNames: {},
	friends: {},
	servers: { delay: 1000 },
	serverRegions: {},
	hiding: {},
	hiddenNames: {},
	home: {},
	bookmarkStats: {},
	account: {},
	spending: {},
	groups: {},
	games: {},
	richLinks: {},
	experimentPages: {},
	ownedAssets: {},
	chat: {},
	viewer: {},
	avatar: {},
} satisfies Record<string, { delay?: number }>

export type LocalRecord = keyof typeof LOCAL_RECORDS

export interface LocalDef<T = unknown> {
	read: Reader<T>
	record: LocalRecord
}

const def = <K extends LocalKey>(
	read: Reader<LocalValues[K]>,
	record: LocalRecord,
): LocalDef<LocalValues[K]> => ({
	read,
	record,
})

/** src/util/recent.ts's pairs. The older object form is read as pairs too. */
const recentOf =
	<T>(read: Reader<T>): Reader<RecentEntries<T>> =>
	(value) => {
		const pairs: unknown[] | null = Array.isArray(value)
			? value
			: isRecord(value)
				? Object.entries(value)
				: null

		return pairs
			? pairs.flatMap((pair): RecentEntries<T> => {
					if (!Array.isArray(pair) || pair.length !== 2) {
						return []
					}

					const item = read(pair[1])
					return item === null ? [] : [[String(pair[0]), item]]
				})
			: null
	}

const readServerAddress: Reader<ServerAddress> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	if (value["success"] === true) {
		return typeof value["address"] === "string" &&
			(value["location"] === null || isRecord(value["location"])) &&
			(value["info"] === undefined || isRecord(value["info"]))
			? (value as ServerAddress)
			: null
	}

	return value["success"] === false && (value["status"] === null || typeof value["status"] === "number")
		? (value as ServerAddress)
		: null
}

const readRegionPlace: Reader<RegionPlace> = (value) =>
	isRecord(value) &&
	typeof value["code"] === "string" &&
	typeof value["country"] === "string" &&
	typeof value["city"] === "string" &&
	(value["state"] === null || typeof value["state"] === "string")
		? { code: value["code"], country: value["country"], city: value["city"], state: value["state"] }
		: null

const readKnownName: Reader<KnownName> = (value) => {
	const name = Array.isArray(value) ? str(value[0]) : null

	if (name === null || !Array.isArray(value)) {
		return null
	}

	return isId(value[1]) ? [name, value[1]] : [name]
}

const readRow: Reader<{ title: string; subtitle: unknown }> = (value) =>
	isRecord(value) && typeof value["title"] === "string"
		? { title: value["title"], subtitle: value["subtitle"] }
		: null

const readSection: Reader<{ example?: string }> = (value) =>
	isRecord(value) ? (typeof value["example"] === "string" ? { example: value["example"] } : {}) : null

const readSent: Reader<SentAmounts> = (value) =>
	isRecord(value) && Number.isSafeInteger(value["day"]) && Number.isSafeInteger(value["month"])
		? { day: value["day"] as number, month: value["month"] as number }
		: null

const readPlayedGame: Reader<PlayedGame | false> = (value) =>
	value === false
		? false
		: isRecord(value) &&
			  typeof value["name"] === "string" &&
			  isId(value["rootPlaceId"]) &&
			  typeof value["icon"] === "string"
			? { name: value["name"], rootPlaceId: value["rootPlaceId"], icon: value["icon"] }
			: null

const readHiddenGame: Reader<HiddenGame> = (value) =>
	isRecord(value) &&
	isId(value["universeId"]) &&
	isId(value["rootPlaceId"]) &&
	typeof value["name"] === "string"
		? { universeId: value["universeId"], rootPlaceId: value["rootPlaceId"], name: value["name"] }
		: null

const readSubplace: Reader<[number, string]> = (value) =>
	Array.isArray(value) && typeof value[0] === "number" && typeof value[1] === "string"
		? [value[0], value[1]]
		: null

const readPassPlace: Reader<PassPlace> = (value) =>
	isRecord(value) && isId(value["placeId"]) && isId(value["universeId"])
		? {
				placeId: value["placeId"],
				universeId: value["universeId"],
				name: typeof value["name"] === "string" ? value["name"] : "",
			}
		: null

const readKeptLink: Reader<KeptLink> = (value) =>
	Array.isArray(value) &&
	typeof value[0] === "string" &&
	typeof value[1] === "string" &&
	typeof value[2] === "number"
		? [value[0], value[1], value[2]]
		: null

const readOwnedAssets: Reader<OwnedAssetCache> = (value) => {
	if (!isRecord(value)) {
		return null
	}

	const types = recordOf((entry) =>
		isRecord(entry)
			? { list: ids(entry["list"]) ?? [], lastPopulate: num(entry["lastPopulate"]) ?? 0 }
			: null,
	)(value["types"])

	return { lastUserId: asUserId(value["lastUserId"]), types: types ?? {} }
}

/** Fixed keys by name. */
const FIXED: { [K in keyof FixedValues]: LocalDef<FixedValues[K]> } = {
	searchHistory: def<"searchHistory">((value) => arrayOf(value, asRecord), "search"),
	fastsearchCache: def<"fastsearchCache">(asRecord, "friendNames"),
	serverRegionsSeen: def<"serverRegionsSeen">((value) => arrayOf(value, readRegionPlace), "serverRegions"),
	hiddenCreatorGames: def<"hiddenCreatorGames">(PAGE_READERS.hiddenCreatorGames, "hiding"),
	dislikedPlaces: def<"dislikedPlaces">(PAGE_READERS.dislikedPlaces, "hiding"),
	hiddenNames: def<"hiddenNames">(recordOf(readKnownName), "hiddenNames"),
	homeRows: def<"homeRows">(recordOf(readRow), "home"),
	homeSections: def<"homeSections">(recordOf(readSection), "home"),
	homeNoFriends: def<"homeNoFriends">(PAGE_READERS.homeNoFriends, "home"),
	homeFriendsIsTwoLines: def<"homeFriendsIsTwoLines">(PAGE_READERS.homeFriendsIsTwoLines, "home"),
	bookmarkStats: def<"bookmarkStats">(PAGE_READERS.bookmarkStats, "bookmarkStats"),
	cachedRobux: def<"cachedRobux">(PAGE_READERS.cachedRobux, "account"),
	spendingPrices: def<"spendingPrices">(asRecord, "spending"),
	spendingSide: def<"spendingSide">(str, "spending"),
	spendingInsightsRange: def<"spendingInsightsRange">(asRecord, "spending"),
	memberCounts: def<"memberCounts">(
		recentOf((value) => (isInt(value) ? value : null)),
		"groups",
	),
	subplaceNames: def<"subplaceNames">(recentOf(readSubplace), "games"),
	"privateGames.lastGameClick": def<"privateGames.lastGameClick">(id, "games"),
	"privateGames.passPlaces": def<"privateGames.passPlaces">(recentOf(readPassPlace), "games"),
	richLinks: def<"richLinks">(recordOf(readKeptLink), "richLinks"),
	experimentPages: def<"experimentPages">(recordOf(str), "experimentPages"),
	ownerAssetCache: def<"ownerAssetCache">(readOwnedAssets, "ownedAssets"),
	shortChats: def<"shortChats">(PAGE_READERS.shortChats, "chat"),
	chatBlockedUntil: def<"chatBlockedUntil">(PAGE_READERS.chatBlockedUntil, "chat"),
	svSettings: def<"svSettings">(asRecord, "viewer"),
}

/** Keys built from a prefix, by that prefix. No prefix may start another. */
const TEMPLATES: Array<[prefix: string, def: LocalDef]> = [
	["friendIds-", def<`friendIds-${number}`>(asUserIds, "friends")],
	["mutualFriends-", def<`mutualFriends-${number}-${number}`>(asUserIds, "friends")],
	["serverDetailsV4-", def<`serverDetailsV4-${string}`>(readServerAddress, "servers")],
	["hasPlus-", def<`hasPlus-${number}`>(bool, "account")],
	["robloxPlus-", def<`robloxPlus-${number}`>(bool, "account")],
	["ownCommunities-", def<`ownCommunities-${number}`>(ids, "account")],
	["robuxSent-", def<`robuxSent-${number}`>(readSent, "spending")],
	["groupCreated-", def<`groupCreated-${number}`>(num, "groups")],
	["groupVisits-", def<`groupVisits-${number}`>(num, "groups")],
	["playedTogether-", def<`playedTogether-${number}`>(readPlayedGame, "games")],
	["hiddenGames:", def<`hiddenGames:${string}`>((value) => arrayOf(value, readHiddenGame), "games")],
	["privateGames.styles.", def<`privateGames.styles.${string}`>(strings, "games")],
	["btrLayeredCache-", def<`btrLayeredCache-${string}`>(str, "avatar")],
]

/** Undefined for a key nothing keeps, such as one read from old storage. */
export const localDef = <K extends LocalKey>(key: K): LocalDef<LocalValues[K]> | undefined => {
	const fixed: Partial<Record<string, LocalDef>> = FIXED

	return (fixed[key] ?? TEMPLATES.find(([prefix]) => key.startsWith(prefix))?.[1]) as
		LocalDef<LocalValues[K]> | undefined
}

/** For keys from outside, such as old storage or a backup. */
export const isLocalKey = (key: unknown): key is LocalKey =>
	typeof key === "string" &&
	(Object.hasOwn(FIXED, key) ||
		TEMPLATES.some(([prefix]) => key.startsWith(prefix) && key.length > prefix.length))

export const readLocal = <K extends LocalKey>(key: K, value: unknown): LocalValues[K] | null => {
	const found = localDef(key)
	return found ? found.read(value) : null
}
