import {
	arrayOf,
	asCount,
	asId,
	bool,
	dict,
	num,
	oneOf,
	opt,
	present,
	shape,
	str,
	type Reader,
} from "@/api/check"
import { readProfile } from "@/api/endpoints/profiles"
import { parseRecentGames } from "@/features/home/continueOrder"
import { PURCHASE_KINDS } from "@/features/robux/purchaseResult"
import { FRIEND_ACTIONS, type PageEvents } from "@/platform/messages"
import { isId, isKey, isRecord, isRobloxUrl, isText } from "@/platform/pageInput"

// Any page script can send these events, so each argument is read here before a listener sees it.

/** How one argument is read. A plain reader refuses null. */
type Arg<T> =
	| Reader<T>
	/** Null is allowed as is. */
	| { nullable: Reader<T> }
	/** Left out is allowed as undefined. */
	| { optional: Reader<T> }
	/** Never refuses. */
	| { map: (value: unknown) => T }

type ArgOf<A> = A extends { nullable: Reader<infer T> }
	? T | null
	: A extends { optional: Reader<infer T> }
		? T | undefined
		: A extends { map: (value: unknown) => infer T }
			? T
			: A extends Reader<infer T>
				? T
				: never

type ArgsOf<A extends readonly unknown[]> = { -readonly [I in keyof A]: ArgOf<A[I]> }

const REFUSED = Symbol("refused")

const readArg = (spec: Arg<unknown>, value: unknown): unknown => {
	if (typeof spec === "function") {
		return spec(value) ?? REFUSED
	}

	if ("map" in spec) {
		return spec.map(value)
	}

	if ("nullable" in spec) {
		return value === null ? null : (spec.nullable(value) ?? REFUSED)
	}

	return value === undefined ? undefined : (spec.optional(value) ?? REFUSED)
}

const args =
	<const A extends readonly Arg<unknown>[]>(...specs: A) =>
	(values: readonly unknown[]): ArgsOf<A> | null => {
		const out: unknown[] = []

		for (const [index, spec] of specs.entries()) {
			const value = readArg(spec, values[index])

			if (value === REFUSED) {
				return null
			}

			out.push(value)
		}

		return out as ArgsOf<A>
	}

const key =
	(max?: number): Reader<string> =>
	(value) =>
		isKey(value, max) ? value : null

const text =
	(max?: number): Reader<string> =>
	(value) =>
		isText(value, max) ? value : null

const robloxUrl: Reader<string> = (value) => (isRobloxUrl(value) ? value : null)

/** An array up to a length. Items the reader refuses are left out. */
const upTo =
	<T>(max: number, read: Reader<T>): Reader<T[]> =>
	(value) =>
		Array.isArray(value) && value.length <= max ? arrayOf(value, read) : null

/** Only the first items of a long array are read. */
const firstOf =
	<T>(max: number, read: Reader<T>): Reader<T[]> =>
	(value) =>
		Array.isArray(value) ? arrayOf(value.slice(0, max), read) : null

const ids: Reader<number[]> = (value) => (Array.isArray(value) ? value.filter(isId) : null)

const readVector = shape({ X: num, Y: num, Z: num })

const readWorn = shape({
	id: asId,
	name: text(),
	assetTypeId: asId,
	assetTypeName: text(),
	meta: opt(shape({ position: readVector, rotation: readVector, scale: readVector, version: num }), null),
})

// The pushes Roblox sends for friendships, as the friend log reads them.
const FRIENDSHIP_TYPES = [
	"FriendshipCreated",
	"FriendshipDestroyed",
	"FriendshipRequested",
	"FriendshipDeclined",
] as const

const readFriendship = shape({
	Type: oneOf(FRIENDSHIP_TYPES),
	EventArgs: shape({ UserId1: asId, UserId2: asId }),
})

const readHomeRow = shape({ id: key(), title: text(), subtitle: opt(text()) })

// A page script can send anything, so a push this long is not Roblox's.
const MAX_NOTIFICATIONS = 50

type PageEventReader = (values: readonly unknown[]) => unknown[] | null
type DevPageEvent = "devWhatsNew"

export const PAGE_EVENT_READERS = {
	initTemplate: args(key(), text(2_000_000)),
	updateBodyColors: args(),
	adjustOpen: args({ map: (value) => firstOf(100, readWorn)(value) ?? [] }),
	adjustWorn: args({ map: (value) => firstOf(100, readWorn)(value) ?? [] }),
	adjustResult: args(asId, bool),
	checkOwnedAsset: args(asId),
	ownFriendAction: args(asCount, oneOf(FRIEND_ACTIONS)),
	robloxResponse: args(robloxUrl, { nullable: present }),
	// Each presence is checked field by field where it is read.
	robloxPresenceLive: args((value) => (Array.isArray(value) ? value : null), { optional: dict(num) }),
	robloxFriendshipLive: args(upTo(MAX_NOTIFICATIONS, readFriendship)),
	populateExperiment: args(key(), key(), { map: (value) => value }),
	onFirstAuth: args({ map: (value) => (isRecord(value) && isId(value["id"]) ? value["id"] : null) }),
	stateChange: args(),
	homeRows: args({ map: (value) => firstOf(200, readHomeRow)(value) ?? [] }),
	chatJumpDone: args(key(), key(), { map: (value) => value === true }),
	profileData: args(readProfile),
	getServerRegion: args(asId, key(64)),
	injectError: args(key(), text(2000)),
	// Only dev builds name it, so a release build carries no trace of the dev hook.
	...(__DEV__ ? { devWhatsNew: args({ map: (value) => str(value) }) } : {}),
	devRateLimit: args((value) => (typeof value === "number" && value > 0 ? value : null)),
	continueOrder: args({ map: parseRecentGames }),
	robuxPostAnswer: args(text(100), num, text(100_000)),
	purchaseClosed: args(asId, oneOf(PURCHASE_KINDS), key(64), asCount),
	privateServerCreated: args(asId),
	avatarSearchWorn: args(ids),
	avatarSearchClickFailed: args({ map: (value) => (isId(value) ? value : null) }),
	inventoryList: args(str, { map: (value) => value === true }),
	inventoryBadgeDates: args(asId, ids),
	localGet: args(key()),
	localSet: args(key(), { nullable: present }),
} satisfies { [K in Exclude<keyof PageEvents, DevPageEvent>]: PageEventReader } & {
	[K in DevPageEvent]?: PageEventReader
}

/** What a listener of the event gets, once read. */
export type PageEventArgs<K extends keyof PageEvents> = NonNullable<
	ReturnType<NonNullable<(typeof PAGE_EVENT_READERS)[K]>>
>
