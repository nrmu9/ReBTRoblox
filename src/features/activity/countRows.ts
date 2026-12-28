import {
	isCountChange,
	isPeopleEvent,
	type ActivityEvent,
	type CountChangeEvent,
} from "@/features/activity/events"

// Follower counts move at nearly every check, so the logs show a day's changes as one row.
// Only the rows are joined. Stored events stay, as the charts draw them.

/** Older versions stamped the people a little after the count. */
const SAME_CHECK = 60e3

const KINDS = {
	followers: ["followerAdded", "followerRemoved"],
	followings: ["followingAdded", "followingRemoved"],
} as const

type FollowCount = CountChangeEvent & { field: keyof typeof KINDS }

const isFollowCount = (event: ActivityEvent): event is FollowCount =>
	isCountChange(event) && event.field !== "friends"

/** Whether the people from the same check already say all of it. */
const saidByPeople = (count: FollowCount, people: readonly ActivityEvent[]) => {
	const [added, removed] = KINDS[count.field]
	let net = 0
	let any = false

	for (const event of people) {
		if (
			event.userId === count.userId &&
			(event.kind === added || event.kind === removed) &&
			!event.workedOut &&
			event.at >= count.at &&
			event.at - count.at <= SAME_CHECK
		) {
			net += event.kind === added ? 1 : -1
			any = true
		}
	}

	return any && net === count.after - count.before
}

/** Takes `events` newest first. Can be run again on its own result with older events added. */
export const joinCounts = <E extends ActivityEvent>(
	events: readonly E[],
	dayOf: (at: number) => number,
): E[] => {
	const people = events.filter(isPeopleEvent)
	const rows = new Map<string, number>()
	const joined: E[] = []

	for (const event of events) {
		if (!isFollowCount(event)) {
			joined.push(event)
			continue
		}

		if (saidByPeople(event, people)) {
			continue
		}

		const key = `${event.userId}:${event.field}:${dayOf(event.at)}`
		const at = rows.get(key)
		const newer = at === undefined ? undefined : joined[at]

		if (at === undefined || !newer || !isFollowCount(newer)) {
			rows.set(key, joined.push(event) - 1)
		} else {
			joined[at] = { ...newer, before: event.before, from: event.from ?? event.at }
		}
	}

	// Up and back down again within the day.
	return joined.filter((event) => !isFollowCount(event) || event.before !== event.after)
}
