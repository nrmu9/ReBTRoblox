import { arrayOf, asCount, asId, dict, num, oneOf, present, shape, type Reader } from "@/api/check"
import { PURCHASE_KINDS } from "@/features/robux/purchaseResult"
import { FRIEND_ACTIONS, type PageEvents } from "@/platform/messages"
import { isCount, isId, isKey, isRecord, isRobloxUrl, isText } from "@/platform/pageInput"
import { asUserId, toUserId, type UserId } from "@/api/ids"

// Any page script can send these events, so a listener names the event with its reader and sees only
// what the reader kept. The events main.js listens to are here. A page's own are read beside its code.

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

/** An event and how its arguments are read, null when one is refused. */
export interface PageEvent<A extends unknown[]> {
	name: keyof PageEvents
	read: (values: readonly unknown[]) => A | null
}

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

export const pageEvent = <const A extends readonly Arg<unknown>[]>(
	name: keyof PageEvents,
	...specs: A
): PageEvent<ArgsOf<A>> => ({
	name,
	read: (values) => {
		const out: unknown[] = []

		for (const [index, spec] of specs.entries()) {
			const value = readArg(spec, values[index])

			if (value === REFUSED) {
				return null
			}

			out.push(value)
		}

		return out as ArgsOf<A>
	},
})

export const key =
	(max?: number): Reader<string> =>
	(value) =>
		isKey(value, max) ? value : null

export const text =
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
export const firstOf =
	<T>(max: number, read: Reader<T>): Reader<T[]> =>
	(value) =>
		Array.isArray(value) ? arrayOf(value.slice(0, max), read) : null

export const ids: Reader<number[]> = (value) => (Array.isArray(value) ? value.filter(isId) : null)

/** Never refuses, as true or false. */
export const flag = { map: (value: unknown) => value === true }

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

// A page script can send anything, so a push this long is not Roblox's.
const MAX_NOTIFICATIONS = 50

export const initTemplateEvent = pageEvent("initTemplate", key(), text(2_000_000))
// The other account, or 0 for declining every request at once.
const friendActionOther: Reader<UserId> = (value) => (isCount(value) ? toUserId(value) : null)

export const ownFriendActionEvent = pageEvent("ownFriendAction", friendActionOther, oneOf(FRIEND_ACTIONS))
export const robloxResponseEvent = pageEvent("robloxResponse", robloxUrl, { nullable: present })
// Each presence is checked field by field where it is read.
export const robloxPresenceLiveEvent = pageEvent(
	"robloxPresenceLive",
	(value) => (Array.isArray(value) ? value : null),
	{ optional: dict(num) },
)
export const robloxFriendshipLiveEvent = pageEvent(
	"robloxFriendshipLive",
	upTo(MAX_NOTIFICATIONS, readFriendship),
)
export const populateExperimentEvent = pageEvent("populateExperiment", key(), key(), {
	map: (value) => value,
})
export const onFirstAuthEvent = pageEvent("onFirstAuth", {
	map: (value) => (isRecord(value) ? asUserId(value["id"]) : null),
})
export const stateChangeEvent = pageEvent("stateChange")
export const injectErrorEvent = pageEvent("injectError", key(), text(2000))
export const shapeChangedEvent = pageEvent("shapeChanged", key(64), key(200))
export const purchaseClosedEvent = pageEvent("purchaseClosed", asId, oneOf(PURCHASE_KINDS), key(64), asCount)
export const localGetEvent = pageEvent("localGet", key())
export const localSetEvent = pageEvent("localSet", key(), { nullable: present })
