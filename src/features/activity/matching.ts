import {
	isCountChange,
	type ActivityEvent,
	type CountChangeEvent,
	type CountField,
	type PeopleEvent,
} from "@/features/activity/events"
import { friendDiff } from "@/features/activity/diff"

// Works out who came or went from a list that couldn't be read for a while. Kept apart from the
// fetching and storing so it can be tested.
//
// Roblox lists some friends as -1, "Unavailable". It doesn't say why, and they still count as friends.
// So a friend who drops out of the list has only left if no new -1 took their place.

const without = <K>(ids: readonly K[], drop: readonly K[]): K[] => {
	const dropped = new Set(drop)
	return ids.filter((id) => !dropped.has(id))
}

export interface FriendChanges<K> {
	joined: K[]
	left: K[]
	/** Still friends, but listed as -1 now. */
	hid: K[]
	/** Listed as -1 before. */
	shown: K[]
	/** Each could have joined or been -1 before. */
	unsureJoined: K[]
	/** Each could have left or be -1 now. */
	unsureLeft: K[]
	/** Everyone known to be behind a -1 now. Empty when that isn't certain. */
	hidden: K[]
	/** Every change is accounted for, so counts can be matched against it. */
	settled: boolean
}

export interface FriendLists<K> {
	was: K[]
	now: K[]
	blanksWas: number
	blanksNow: number
	/** Friends known to have been behind a -1 before. */
	hidden: readonly K[]
	/** Accounts Roblox no longer has. */
	isGone: (id: K) => boolean
	/** Asked only when the numbers don't say which of these are the ones listed as -1 now. */
	likelyHidden: (ids: K[]) => Promise<K[]>
}

/** All of them, none of them, or null when only some fit. */
const pick = <K>(ids: K[], room: number): K[] | null => (room <= 0 ? [] : ids.length <= room ? ids : null)

export const sortFriends = async <K extends number>(lists: FriendLists<K>): Promise<FriendChanges<K>> => {
	const { added, removed } = friendDiff(lists.was, lists.now)
	const back = added.filter((id) => lists.hidden.includes(id))
	const fresh = without(added, back)
	const newBlanks = lists.blanksNow - lists.blanksWas + back.length

	const whoHid = async (): Promise<K[] | null> => {
		const all = pick(removed, newBlanks)

		if (all) {
			return all
		}

		const gone = removed.filter(lists.isGone)
		const rest = without(removed, gone)

		if (gone.length >= newBlanks) {
			return gone.length === newBlanks ? gone : null
		}

		const likely = await lists.likelyHidden(rest)
		return likely.length === newBlanks - gone.length ? [...gone, ...likely] : null
	}

	const hid = await whoHid()
	const freshShown = pick(fresh, -newBlanks)
	const shown = [...back, ...(freshShown ?? [])]
	const left = hid ? without(removed, hid) : []
	const joined = freshShown ? without(fresh, freshShown) : []

	// Friends already behind a -1 can come and go too.
	let unexplained = newBlanks - (hid?.length ?? 0) + (freshShown?.length ?? 0)
	let stillHidden = without(lists.hidden, back)

	// Every -1 there was is gone, and each of them is known.
	if (
		hid &&
		freshShown &&
		unexplained < 0 &&
		stillHidden.length === -unexplained &&
		stillHidden.length === lists.blanksWas - shown.length
	) {
		left.push(...stillHidden)
		stillHidden = []
		unexplained = 0
	}

	const settled = !!hid && !!freshShown && unexplained === 0

	return {
		joined,
		left,
		hid: hid ?? [],
		shown,
		unsureJoined: freshShown ? [] : fresh,
		unsureLeft: hid ? [] : removed,
		hidden: settled ? [...stillHidden, ...(hid ?? [])] : [],
		settled,
	}
}

/** A logged change of a count. One seen in this same check has no id yet. */
export interface CountStep {
	id?: number | undefined
	at: number
	before: number
	after: number
	/** The earliest it could have been, when nobody looked for long. */
	from?: number
}

/** When a list was last read, and the count it had. */
export interface ListRead {
	at: number
	count: number
}

export interface Placed {
	at: number
	/** Somewhere from here to `at`, when several changes could be theirs. */
	from?: number
	/** The count changed before anyone could be named. */
	workedOut?: true
}

const placeOf = (steps: CountStep[]): Placed => {
	const first = steps[0]
	const last = steps.at(-1)

	if (!first || !last) {
		return { at: Date.now() }
	}

	const from = first.from ?? (first === last ? undefined : first.at)

	return {
		at: last.at,
		...(from === undefined ? {} : { from }),
		...(first.id === undefined ? {} : { workedOut: true }),
	}
}

/**
 * Which count changes these people were, or null unless the numbers add up exactly.
 * `steps` are oldest first. Someone leaving as another joined between two checks shows in no count.
 */
export const placeOnSteps = (
	steps: CountStep[],
	joined: number,
	left: number,
): { joined: Placed; left: Placed } | null => {
	const inOrder = steps.every((step, i) => i === 0 || steps[i - 1]?.after === step.before)
	const ups = steps.filter((step) => step.after > step.before)
	const downs = steps.filter((step) => step.after < step.before)
	const total = (list: CountStep[]) =>
		list.reduce((sum, step) => sum + Math.abs(step.after - step.before), 0)

	return steps.length && inOrder && total(ups) === joined && total(downs) === left
		? { joined: placeOf(ups), left: placeOf(downs) }
		: null
}

const oldestFirst = <E extends { at: number; id?: number }>(events: readonly E[]): E[] =>
	events.toSorted((a, b) => a.at - b.at || (a.id ?? 0) - (b.id ?? 0))

const stepOf = ({ id, at, before, after, from }: CountChangeEvent): CountStep => ({
	id,
	at,
	before,
	after,
	...(from === undefined ? {} : { from }),
})

/** Those not named yet, oldest first. */
export const stepsOf = (events: readonly ActivityEvent[], field: CountField): CountStep[] =>
	oldestFirst(events.filter(isCountChange))
		.filter((event) => event.field === field && !event.named)
		.map(stepOf)

/** The count changes since a list was read. A change logged by that same check led up to its count. */
export const stepsAfter = (
	events: readonly ActivityEvent[],
	field: CountField,
	read: ListRead,
): CountStep[] => {
	const steps = stepsOf(events, field).filter((step) => step.at >= read.at)
	const start = steps.findIndex((step) => step.before === read.count)
	return start === -1 ? [] : steps.slice(start)
}

/** Who joined or left `userId`'s friends going by the logs of others, whose events about them these are. */
export const friendsFromOthers = (
	events: readonly ActivityEvent[],
	saved: readonly number[],
	since: number,
): { joined: number[]; left: number[] } => {
	const last = new Map<number, PeopleEvent>()

	for (const event of oldestFirst(events)) {
		if (event.at > since && (event.kind === "friendAdded" || event.kind === "friendRemoved")) {
			last.set(event.userId, event)
		}
	}

	const certain = [...last.values()].filter(
		(event) => event.field !== "unsure" && event.field !== "deleted",
	)
	const listed = new Set(saved)

	return {
		joined: certain
			.filter((event) => event.kind === "friendAdded" && !listed.has(event.userId))
			.map((event) => event.userId),
		left: certain
			.filter((event) => event.kind === "friendRemoved" && listed.has(event.userId))
			.map((event) => event.userId),
	}
}

export interface PastMatch {
	/** Count changes that now have names. */
	steps: number[]
	people: Array<{ id: number } & Placed>
}

const SAME_CHECK = 60e3

/** For lists that were hidden and shown again before this was worked out as it happened. */
export const pastMatches = (events: readonly ActivityEvent[]): PastMatch[] => {
	const ordered = oldestFirst(events)
	const matches: PastMatch[] = []
	let hiddenAt: number | null = null

	for (const event of ordered) {
		if (event.kind !== "profileChanged" || event.field !== "friendsHidden") {
			continue
		}

		if (event.after) {
			hiddenAt = event.at
			continue
		}

		const from = hiddenAt
		hiddenAt = null

		if (from === null) {
			continue
		}

		const steps = stepsOf(events, "friends").filter(
			(step) => step.at >= from && step.at <= event.at + SAME_CHECK,
		)
		// Named once the list was back, all in the check that saw it.
		const people = ordered.filter(
			(person): person is PeopleEvent =>
				(person.kind === "friendAdded" || person.kind === "friendRemoved") &&
				!person.exact &&
				!person.workedOut &&
				person.at <= event.at &&
				person.at >= event.at - SAME_CHECK,
		)
		const joined = people.filter((person) => person.kind === "friendAdded")
		const placed = placeOnSteps(steps, joined.length, people.length - joined.length)

		if (placed && people.every((person) => person.field !== "deleted")) {
			matches.push({
				steps: steps.flatMap((step) => step.id ?? []),
				people: people.flatMap((person) =>
					person.id === undefined
						? []
						: [
								{
									id: person.id,
									...(person.kind === "friendAdded" ? placed.joined : placed.left),
								},
							],
				),
			})
		}
	}

	return matches
}
