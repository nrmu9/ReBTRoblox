import { Presence } from "@/api/enums"
export const FRIEND_SORTS = ["default", "status", "name", "recent"] as const

export type FriendSort = (typeof FRIEND_SORTS)[number]

export interface FriendName {
	displayName: string
	name: string
}

export interface SortFacts {
	/** Roblox's userPresenceType. */
	presence?: ReadonlyMap<number, number>
	names?: ReadonlyMap<number, FriendName>
	/** When Activity last saw each one online. */
	lastOnline?: ReadonlyMap<number, number>
}

/** In a game, then online, then in Studio, then offline. */
export const statusRank = (type: number | undefined): number =>
	type === Presence.InGame ? 0 : type === Presence.Online ? 1 : type === Presence.InStudio ? 2 : 3

const byName = (a: FriendName | undefined, b: FriendName | undefined): number => {
	if (!a || !b) {
		return a ? -1 : b ? 1 : 0
	}

	const options = { sensitivity: "base", numeric: true } as const
	return (
		a.displayName.localeCompare(b.displayName, "en", options) ||
		a.name.localeCompare(b.name, "en", options)
	)
}

/**
 * Pinned first in the order they were pinned, then everyone else by the sort.
 * Ties and anyone missing what the sort needs keep the order they came in.
 */
export const orderFriends = (
	ids: readonly number[],
	sort: FriendSort,
	facts: SortFacts,
	pinned: readonly number[] = [],
): number[] => {
	const unique = [...new Set(ids)]
	const pinRank = new Map(pinned.map((id, index) => [id, index]))
	const first = unique
		.filter((id) => pinRank.has(id))
		.toSorted((a, b) => (pinRank.get(a) ?? 0) - (pinRank.get(b) ?? 0))
	const rest = unique.filter((id) => !pinRank.has(id))

	const status = (id: number) => statusRank(facts.presence?.get(id))

	const compare: ((a: number, b: number) => number) | null =
		sort === "status"
			? (a, b) => status(a) - status(b)
			: sort === "name"
				? (a, b) => byName(facts.names?.get(a), facts.names?.get(b))
				: sort === "recent"
					? (a, b) => {
							// Anyone on now has the newest last seen of all.
							const onA = status(a) < 3
							const onB = status(b) < 3

							if (onA || onB) {
								return onA && onB ? status(a) - status(b) : onA ? -1 : 1
							}

							return (facts.lastOnline?.get(b) ?? 0) - (facts.lastOnline?.get(a) ?? 0)
						}
					: null

	// Array sort is stable, so ties keep Roblox's order.
	return [...first, ...(compare ? rest.toSorted(compare) : rest)]
}
