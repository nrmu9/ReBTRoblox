import { isInt, isRecord } from "@/api/check"
import { isOneOf } from "@/platform/pageInput"
import { assertNever } from "@/util/never"
import { toUserId, type UserId } from "@/api/ids"

// Events as the activity database keeps them. The log is the only record of what happened, so
// values of another shape are read into the closest member, and a change this version doesn't
// know reads as an OtherChange. Only what no version could show is skipped: a kind not listed
// here, a person event without the other account's id, or a count of a kind no chart draws.

export const PEOPLE_KINDS = [
	"friendAdded",
	"friendRemoved",
	/** Still friends, but Roblox lists them as "Unavailable" now, or no longer does. */
	"friendHidden",
	"friendShown",
	"followerAdded",
	"followerRemoved",
	"followingAdded",
	"followingRemoved",
	"requestReceived",
	"requestSent",
	"requestDeclined",
] as const

export type PeopleKind = (typeof PEOPLE_KINDS)[number]

export const EVENT_KINDS = [
	...PEOPLE_KINDS,
	"profileChanged",
	"sample",
	"gameUpdated",
	"shoutChanged",
	"groupGameAdded",
] as const

export type EventKind = (typeof EVENT_KINDS)[number]

/**
 * Who started or ended it, or why someone left a list.
 * "them", "byYou" and "byThem" on an ended request were guessed from its direction.
 * "unsure" is a friend who left or became "Unavailable", or the other way round.
 */
export const PEOPLE_REASONS = [
	"you",
	"them",
	"canceled",
	"ended",
	"byYou",
	"byThem",
	"blockedYou",
	"blockedByYou",
	"banned",
	"deleted",
	"unsure",
] as const

export type PeopleReason = (typeof PEOPLE_REASONS)[number]

/** Counts logged as changes. Friends only when their list can't show who came or went. */
export const COUNT_FIELDS = ["friends", "followers", "followings"] as const

export type CountField = (typeof COUNT_FIELDS)[number]

/** Tracked games' and communities' counts. */
export const SAMPLE_FIELDS = ["players", "visits", "favorites", "likes", "dislikes", "members"] as const

export type SampleField = (typeof SAMPLE_FIELDS)[number]

export interface AvatarItem {
	id: number
	name: string
}

export interface WornItems {
	added: AvatarItem[]
	removed: AvatarItem[]
}

export interface GroupRef {
	id: number
	name: string
}

export interface GroupRole extends GroupRef {
	role: string
	rank: number
}

export interface EarnedBadge {
	id: number
	name: string
	placeId?: number
	gameName?: string | undefined
}

export interface Favorite {
	kind: "game" | "item"
	id: number
	name: string
	placeId?: number
}

export interface Shout {
	body: string
	posterId?: number | undefined
	posterName?: string | undefined
}

export interface PublishedGame {
	id?: number | undefined
	name?: string | undefined
	placeId?: number | undefined
}

/** Users' profiles, and tracked games' and communities' names and descriptions. */
interface TextChange<F extends string> {
	field: F
	before: string
	after: string
}

export type ProfileChange =
	| TextChange<"name">
	| TextChange<"displayName">
	| TextChange<"description">
	| { field: "isBanned"; before: boolean; after: boolean }
	/** Roblox answers for the count but not the list. */
	| { field: "friendsHidden"; before: boolean; after: boolean }
	/** The avatar images' addresses. */
	| { field: "avatar"; before: string; after: string; items?: WornItems }
	| { field: "groupJoined"; after: GroupRef }
	| { field: "groupLeft"; before: GroupRef }
	| { field: "groupRole"; before: GroupRole; after: GroupRole }
	| { field: "badge"; after: EarnedBadge }
	| { field: "favoriteAdded"; after: Favorite }
	| { field: "favoriteRemoved"; before: Favorite }
	/** `named` once the people behind it are in the log themselves. */
	| { field: CountField; before: number; after: number; named?: true }

/** A field this version doesn't know, or one whose values fit no member. Shown by its stored name. */
export interface OtherChange {
	field: "other"
	storedField: string | undefined
	before?: unknown
	after?: unknown
}

export type StoredChange = ProfileChange | OtherChange

export type ProfileField = StoredChange["field"]

interface EventBase {
	id?: number
	/** Whose friends list or profile it is. Games and communities have ids of their own, see subjects.ts. */
	userId: number
	at: number
	/** Seen as it happened, rather than found by comparing lists later. */
	exact?: boolean
	/** The earliest it could have been, when that is long before or not known better. */
	from?: number
}

export interface PeopleEvent extends EventBase {
	kind: PeopleKind
	/** The friend or follower added or removed, and their names at the time. */
	otherId: UserId
	name?: string
	displayName?: string
	/** Roblox no longer has the other account. */
	gone?: true
	field?: PeopleReason
	/** Named only later, once their list or someone else's log told who it was. */
	workedOut?: true
}

export type ProfileChangeEvent = EventBase & { kind: "profileChanged" } & StoredChange

export interface SampleEvent extends EventBase {
	kind: "sample"
	field: SampleField
	after: number
}

export interface GameUpdatedEvent extends EventBase {
	kind: "gameUpdated"
	after: { name: string }
}

export interface ShoutEvent extends EventBase {
	kind: "shoutChanged"
	after: Shout
}

export interface GroupGameEvent extends EventBase {
	kind: "groupGameAdded"
	after: PublishedGame
}

export type ActivityEvent =
	PeopleEvent | ProfileChangeEvent | SampleEvent | GameUpdatedEvent | ShoutEvent | GroupGameEvent

/** Every kind but tracked counts, which the recent activity list leaves out. */
export type RecentEvent = Exclude<ActivityEvent, SampleEvent>

export type EventOfKind<K extends EventKind> = Extract<ActivityEvent, { kind: K }>

export const isPeopleKind = (kind: EventKind): kind is PeopleKind => isOneOf(kind, PEOPLE_KINDS)

export const isPeopleEvent = (event: ActivityEvent): event is PeopleEvent => isPeopleKind(event.kind)

export type CountChangeEvent = Extract<ProfileChangeEvent, { field: CountField }>

export const isCountField = (field: ProfileField): field is CountField => isOneOf(field, COUNT_FIELDS)

export const isCountChange = (event: ActivityEvent): event is CountChangeEvent =>
	event.kind === "profileChanged" && isCountField(event.field)

/** A count change whose people are in the log themselves. */
export const isNamedCount = (event: ActivityEvent): boolean => isCountChange(event) && event.named === true
const isString = (value: unknown): value is string => typeof value === "string"

const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)

/** As the log always wrote text out, so a missing value is blank. */
const textOf = (value: unknown): string => (typeof value === "string" ? value : String(value ?? ""))

const optionalText = (value: unknown): string | undefined =>
	value === undefined || value === null ? undefined : textOf(value)

/** As the log always read numbers, so a missing one is NaN and null is 0. */
const numberOf = (value: unknown): number => Number(value)

const optionalNumber = (value: unknown): number | undefined =>
	typeof value === "number" && Number.isFinite(value) ? value : undefined

const isAvatarItem = (value: unknown): value is AvatarItem =>
	isRecord(value) && isInt(value["id"]) && isString(value["name"])

const isItems = (value: unknown): value is WornItems =>
	isRecord(value) &&
	Array.isArray(value["added"]) &&
	Array.isArray(value["removed"]) &&
	value["added"].every(isAvatarItem) &&
	value["removed"].every(isAvatarItem)

/** A community as joined or left. Builds from before 2026-10-21 could store a role entry as the name. */
const readGroup = (value: unknown): GroupRef | null => {
	if (!isRecord(value)) {
		return null
	}

	const name = value["name"]
	return { id: numberOf(value["id"]), name: textOf(isRecord(name) ? name["name"] : name) }
}

const readRole = (value: unknown): GroupRole | null => {
	const group = readGroup(value)
	return group && isRecord(value)
		? { ...group, role: textOf(value["role"]), rank: numberOf(value["rank"] ?? 0) }
		: null
}

const readBadge = (value: unknown): EarnedBadge | null => {
	if (!isRecord(value)) {
		return null
	}

	const placeId = optionalNumber(value["placeId"])
	const gameName = optionalText(value["gameName"])

	return {
		id: numberOf(value["id"]),
		name: textOf(value["name"]),
		...(placeId !== undefined ? { placeId } : {}),
		...(gameName !== undefined ? { gameName } : {}),
	}
}

/** Anything but a game showed as a catalog item. */
const readFavorite = (value: unknown): Favorite | null => {
	if (!isRecord(value)) {
		return null
	}

	const placeId = optionalNumber(value["placeId"])

	return {
		kind: value["kind"] === "game" ? "game" : "item",
		id: numberOf(value["id"]),
		name: textOf(value["name"]),
		...(placeId !== undefined ? { placeId } : {}),
	}
}

const readShout = (value: unknown): Shout => {
	const shout = isRecord(value) ? value : {}
	const posterId = optionalNumber(shout["posterId"])
	const posterName = optionalText(shout["posterName"])

	return {
		body: textOf(shout["body"]),
		...(posterId !== undefined ? { posterId } : {}),
		...(posterName !== undefined ? { posterName } : {}),
	}
}

const readPublishedGame = (value: unknown): PublishedGame => {
	const game = isRecord(value) ? value : {}
	const id = optionalNumber(game["id"])
	const name = optionalText(game["name"])
	const placeId = optionalNumber(game["placeId"])

	return {
		...(id !== undefined ? { id } : {}),
		...(name !== undefined ? { name } : {}),
		...(placeId !== undefined ? { placeId } : {}),
	}
}

const otherChange = (json: Record<string, unknown>): OtherChange => ({
	field: "other",
	storedField: optionalText(json["field"]),
	...("before" in json ? { before: json["before"] } : {}),
	...("after" in json ? { after: json["after"] } : {}),
})

const readChange = (json: Record<string, unknown>): StoredChange => {
	const { field, before, after } = json

	switch (field) {
		case "name":
		case "displayName":
		case "description":
			return { field, before: textOf(before), after: textOf(after) }
		case "isBanned":
		case "friendsHidden":
			return { field, before: !!before, after: !!after }
		case "avatar": {
			const items = json["items"]
			return {
				field,
				before: textOf(before),
				after: textOf(after),
				...(isItems(items) ? { items } : {}),
			}
		}
		case "groupJoined": {
			const group = readGroup(after)
			return group ? { field, after: group } : otherChange(json)
		}
		case "groupLeft": {
			const group = readGroup(before)
			return group ? { field, before: group } : otherChange(json)
		}
		case "groupRole": {
			const was = readRole(before)
			const now = readRole(after)
			return was && now ? { field, before: was, after: now } : otherChange(json)
		}
		case "badge": {
			const badge = readBadge(after)
			return badge ? { field, after: badge } : otherChange(json)
		}
		case "favoriteAdded": {
			const favorite = readFavorite(after)
			return favorite ? { field, after: favorite } : otherChange(json)
		}
		case "favoriteRemoved": {
			const favorite = readFavorite(before)
			return favorite ? { field, before: favorite } : otherChange(json)
		}
		case "friends":
		case "followers":
		case "followings":
			return {
				field,
				before: numberOf(before),
				after: numberOf(after),
				...(json["named"] === true ? { named: true } : {}),
			}
		default:
			return otherChange(json)
	}
}

/** The other account must be known: the log always linked to it, and failed without it. */
const readPeople = (json: Record<string, unknown>, base: EventBase, kind: PeopleKind): PeopleEvent | null => {
	const { otherId, field } = json
	const name = optionalText(json["name"])
	const displayName = optionalText(json["displayName"])

	// A reason this version doesn't know reads as none, which the log always showed the same way.
	return isInt(otherId)
		? {
				...base,
				kind,
				otherId: toUserId(otherId),
				...(name !== undefined ? { name } : {}),
				...(displayName !== undefined ? { displayName } : {}),
				...(json["gone"] === true ? { gone: true } : {}),
				...(isOneOf(field, PEOPLE_REASONS) ? { field } : {}),
				...(json["workedOut"] === true ? { workedOut: true } : {}),
			}
		: null
}

const readOfKind = (
	json: Record<string, unknown>,
	base: EventBase,
	kind: EventKind,
): ActivityEvent | null => {
	const { field, after } = json

	switch (kind) {
		case "friendAdded":
		case "friendRemoved":
		case "friendHidden":
		case "friendShown":
		case "followerAdded":
		case "followerRemoved":
		case "followingAdded":
		case "followingRemoved":
		case "requestReceived":
		case "requestSent":
		case "requestDeclined":
			return readPeople(json, base, kind)
		case "profileChanged":
			return { ...base, kind, ...readChange(json) }
		case "sample":
			// The charts only ever drew these fields, each as a number.
			return isOneOf(field, SAMPLE_FIELDS) ? { ...base, kind, field, after: numberOf(after) } : null
		case "gameUpdated":
			return { ...base, kind, after: { name: textOf(isRecord(after) ? after["name"] : undefined) } }
		case "shoutChanged":
			return { ...base, kind, after: readShout(after) }
		case "groupGameAdded":
			return { ...base, kind, after: readPublishedGame(after) }
		default:
			return assertNever(kind, "event kind")
	}
}

/**
 * An event as the database keeps it, or null for one no version could show.
 * Every page of the log reads by user and time, or by kind, so the rest never appeared.
 */
export const readEvent = (json: unknown): ActivityEvent | null => {
	if (!isRecord(json)) {
		return null
	}

	const { id, userId, at, kind, exact } = json

	if (!isInt(userId) || !isTime(at) || !isOneOf(kind, EVENT_KINDS)) {
		return null
	}

	const base: EventBase = {
		...(isInt(id) ? { id } : {}),
		userId,
		at,
		...(typeof exact === "boolean" ? { exact } : {}),
		...(isTime(json["from"]) ? { from: json["from"] } : {}),
	}

	return readOfKind(json, base, kind)
}

/** The kind's own detail as stored: a profile change's field, a count's name or why someone came or went. */
export const fieldOf = (event: ActivityEvent): string | undefined =>
	event.kind === "profileChanged" && event.field === "other"
		? event.storedField
		: "field" in event
			? event.field
			: undefined
