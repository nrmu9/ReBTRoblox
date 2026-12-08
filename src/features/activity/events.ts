import { isInt, isRecord } from "@/api/check"
import { isOneOf } from "@/platform/pageInput"
import { optionals } from "@/platform/idb"
import { assertNever } from "@/util/never"

// Events as the activity database keeps them. Old records read as they always did.
// One that fits no member below is skipped.

export const PEOPLE_KINDS = [
	"friendAdded",
	"friendRemoved",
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
	/** The avatar images' addresses. */
	| { field: "avatar"; before: string; after: string; items?: WornItems }
	| { field: "groupJoined"; after: GroupRef }
	| { field: "groupLeft"; before: GroupRef }
	| { field: "groupRole"; before: GroupRole; after: GroupRole }
	| { field: "badge"; after: EarnedBadge }
	| { field: "favoriteAdded"; after: Favorite }
	| { field: "favoriteRemoved"; before: Favorite }
	| { field: CountField; before: number; after: number }

export type ProfileField = ProfileChange["field"]

interface EventBase {
	id?: number
	/** Whose friends list or profile it is. Games and communities have ids of their own, see subjects.ts. */
	userId: number
	at: number
	/** Seen as it happened, rather than found by comparing lists later. */
	exact?: boolean
}

export interface PeopleEvent extends EventBase {
	kind: PeopleKind
	/** The friend or follower added or removed, and their names at the time. */
	otherId: number
	name?: string
	displayName?: string
	/** Roblox no longer has the other account. */
	gone?: true
	field?: PeopleReason
}

export type ProfileChangeEvent = EventBase & { kind: "profileChanged" } & ProfileChange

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

export const isCountChange = (event: ProfileChangeEvent): event is CountChangeEvent =>
	isCountField(event.field)

/** The events of these kinds. */
export const ofKinds = <K extends EventKind>(events: readonly ActivityEvent[], kinds: readonly K[]) =>
	events.filter((event): event is EventOfKind<K> => kinds.some((kind) => kind === event.kind))

const isString = (value: unknown): value is string => typeof value === "string"

const isNumber = (value: unknown): value is number => typeof value === "number"

const isBoolean = (value: unknown): value is boolean => typeof value === "boolean"

const isTrue = (value: unknown): value is true => value === true

const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)

/** Missing, undefined or passing `test`. Some writers left keys holding undefined. */
const maybe =
	<T>(test: (value: unknown) => value is T) =>
	(value: unknown): value is T | undefined =>
		value === undefined || test(value)

const isAvatarItem = (value: unknown): value is AvatarItem =>
	isRecord(value) && isInt(value["id"]) && isString(value["name"])

const isItems = (value: unknown): value is WornItems =>
	isRecord(value) &&
	Array.isArray(value["added"]) &&
	Array.isArray(value["removed"]) &&
	value["added"].every(isAvatarItem) &&
	value["removed"].every(isAvatarItem)

const isGroupRef = (value: unknown): value is GroupRef =>
	isRecord(value) && isInt(value["id"]) && isString(value["name"])

const isGroupRole = (value: unknown): value is GroupRole =>
	isRecord(value) && isGroupRef(value) && isString(value["role"]) && isNumber(value["rank"])

const isBadge = (value: unknown): value is EarnedBadge =>
	isRecord(value) &&
	isInt(value["id"]) &&
	isString(value["name"]) &&
	maybe(isInt)(value["placeId"]) &&
	maybe(isString)(value["gameName"])

const isFavorite = (value: unknown): value is Favorite =>
	isRecord(value) &&
	isOneOf(value["kind"], ["game", "item"]) &&
	isInt(value["id"]) &&
	isString(value["name"]) &&
	maybe(isInt)(value["placeId"])

const isGameUpdate = (value: unknown): value is GameUpdatedEvent["after"] =>
	isRecord(value) && isString(value["name"])

const isShout = (value: unknown): value is Shout =>
	isRecord(value) &&
	isString(value["body"]) &&
	maybe(isInt)(value["posterId"]) &&
	maybe(isString)(value["posterName"])

const isPublishedGame = (value: unknown): value is PublishedGame =>
	isRecord(value) &&
	maybe(isInt)(value["id"]) &&
	maybe(isString)(value["name"]) &&
	maybe(isInt)(value["placeId"])

const readChange = (json: Record<string, unknown>): ProfileChange | null => {
	const { field, before, after } = json

	if (!isString(field)) {
		return null
	}

	switch (field) {
		case "name":
		case "displayName":
		case "description":
			return isString(before) && isString(after) ? { field, before, after } : null
		case "isBanned":
			return isBoolean(before) && isBoolean(after) ? { field, before, after } : null
		case "avatar": {
			const items = json["items"]

			if (!isString(before) || !isString(after)) {
				return null
			}

			return items === undefined
				? { field, before, after }
				: isItems(items)
					? { field, before, after, items }
					: null
		}
		case "groupJoined":
			return isGroupRef(after) ? { field, after } : null
		case "groupLeft":
			return isGroupRef(before) ? { field, before } : null
		case "groupRole":
			return isGroupRole(before) && isGroupRole(after) ? { field, before, after } : null
		case "badge":
			return isBadge(after) ? { field, after } : null
		case "favoriteAdded":
			return isFavorite(after) ? { field, after } : null
		case "favoriteRemoved":
			return isFavorite(before) ? { field, before } : null
		case "friends":
		case "followers":
		case "followings":
			return isNumber(before) && isNumber(after) ? { field, before, after } : null
		default:
			return null
	}
}

/** Keys any event may have, checked on every event as they always were. */
interface Optionals {
	id: number
	exact: boolean
	otherId: number
	name: string
	displayName: string
	gone: true
	field: string
	items: WornItems
}

const readPeople = (json: Record<string, unknown>, base: EventBase, kind: PeopleKind): PeopleEvent | null => {
	const { otherId } = json
	const rest = optionals<Omit<PeopleEvent, keyof EventBase | "kind" | "otherId">>(json, {
		name: isString,
		displayName: isString,
		gone: isTrue,
		field: (field): field is PeopleReason => isOneOf(field, PEOPLE_REASONS),
	})

	return rest && isInt(otherId) ? { ...base, kind, otherId, ...rest } : null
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
		case "followerAdded":
		case "followerRemoved":
		case "followingAdded":
		case "followingRemoved":
		case "requestReceived":
		case "requestSent":
		case "requestDeclined":
			return readPeople(json, base, kind)
		case "profileChanged": {
			const change = readChange(json)
			return change && { ...base, kind, ...change }
		}
		case "sample":
			return isOneOf(field, SAMPLE_FIELDS) && isNumber(after) ? { ...base, kind, field, after } : null
		case "gameUpdated":
			return isGameUpdate(after) ? { ...base, kind, after } : null
		case "shoutChanged":
			return isShout(after) ? { ...base, kind, after } : null
		case "groupGameAdded":
			return isPublishedGame(after) ? { ...base, kind, after } : null
		default:
			return assertNever(kind, "event kind")
	}
}

/** An event as the database keeps it, or null for one that fits no kind. */
export const readEvent = (json: unknown): ActivityEvent | null => {
	if (!isRecord(json)) {
		return null
	}

	const { userId, at, kind } = json
	const rest = optionals<Optionals>(json, {
		id: isInt,
		exact: isBoolean,
		otherId: isInt,
		name: isString,
		displayName: isString,
		gone: isTrue,
		field: isString,
		items: isItems,
	})

	if (!rest || !isInt(userId) || !isTime(at) || !isOneOf(kind, EVENT_KINDS)) {
		return null
	}

	const base: EventBase = {
		...(rest.id !== undefined ? { id: rest.id } : {}),
		userId,
		at,
		...(rest.exact !== undefined ? { exact: rest.exact } : {}),
	}

	return readOfKind(json, base, kind)
}

/** The kind's own detail: a profile change's field, a count's name or why someone came or went. */
export const fieldOf = (event: ActivityEvent): ProfileField | SampleField | PeopleReason | undefined =>
	"field" in event ? event.field : undefined
