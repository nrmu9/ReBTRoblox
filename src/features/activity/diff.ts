import type { ProfileChange } from "@/features/activity/events"
import type { KeptProfile } from "@/features/activity/state"
import type { UserId } from "@/api/ids"

// Kept apart from the fetching and storing so it can be tested.

export interface GroupEntry {
	name: string
	role: string
	rank: number
}

export interface ProfileSnapshot {
	name: string
	displayName: string
	description: string
	isBanned: boolean
	/** The avatar image's address, whose hash changes with the avatar. */
	avatar: string | null
	/** Older snapshots kept only the name. */
	groups: Record<string, GroupEntry | string>
	/** Asset ids worn, read when the avatar changes. */
	wearing?: number[]
	/** The bio has failed to load so far, so the first one read is not a change. */
	bioUnread?: true
	/** The last answer had no communities while `groups` keeps those from before. */
	groupsEmpty?: true
}

export const listDiff = <K extends number>(was: K[], now: K[]) => {
	const wasSet = new Set(was)
	const nowSet = new Set(now)

	return {
		added: now.filter((id) => !wasSet.has(id)),
		removed: was.filter((id) => !nowSet.has(id)),
	}
}

/** Friends Roblox lists as "Unavailable" come as -1. */
export const friendDiff = <K extends number>(was: K[], now: K[]) =>
	listDiff(
		was.filter((id) => id > 0),
		now.filter((id) => id > 0),
	)

/** Whoever is above the newest follower seen last time. If none of those is in sight, nothing is known. */
export const newAtTop = <K extends number>(recent: K[], top: K[]): K[] => {
	const known = new Set(recent)
	const firstKnown = top.findIndex((id) => known.has(id))
	return top.slice(0, firstKnown === -1 ? 0 : firstKnown)
}

/**
 * For lists sorted newest first. Below a list that was cut off last time are older entries,
 * which come into view once something above them goes.
 */
export const addedTo = <K>(was: Iterable<K>, now: readonly K[], wasCut: boolean): K[] => {
	const known = new Set(was)
	const end = wasCut ? now.findLastIndex((id) => known.has(id)) : now.length
	return now.slice(0, Math.max(0, end)).filter((id) => !known.has(id))
}

/** The next `size` of a list that is gone through over several checks, and where the one after starts. */
export const takeTurn = <T>(all: readonly T[], start: number, size: number): { turn: T[]; next: number } => {
	const from = start < all.length ? start : 0
	const next = from + size
	return { turn: all.slice(from, next), next: next < all.length ? next : 0 }
}

/** What fell out of a list that is cut off isn't known to be removed. */
export const favoriteDiff = (was: string[], now: string[], { wasCut = false, nowCut = false } = {}) => {
	const nowSet = new Set(now)
	return { added: addedTo(was, now, wasCut), removed: nowCut ? [] : was.filter((id) => !nowSet.has(id)) }
}

export const unwatchedSnapshot = (key: string, keep: Set<number>): boolean => {
	const match = key.match(
		/^(?:badges|favorites|follows|friends|friendsCount|friendsHidden|friendsRead|profile):(\d+)$/,
	)
	return !!match && !keep.has(Number(match[1]))
}

/** Accounts the user has signed in with. Only those have requests saved. */
export const ownAccounts = (keys: readonly string[]): number[] =>
	keys.flatMap((key) => {
		const match = key.match(/^requests:(\d+)$/)
		return match ? [Number(match[1])] : []
	})

export const avatarHash = (url: string | null) => url?.match(/-([0-9A-F]{32})-/i)?.[1] ?? url

const groupName = (entry: GroupEntry | string) => (typeof entry === "string" ? entry : entry.name)

export const wearingDiff = (before: ProfileSnapshot, after: ProfileSnapshot) =>
	before.avatar &&
	after.avatar &&
	avatarHash(before.avatar) !== avatarHash(after.avatar) &&
	before.wearing &&
	after.wearing
		? listDiff(before.wearing, after.wearing)
		: null

export const profileChanges = (
	before: ProfileSnapshot,
	after: ProfileSnapshot,
	itemNames: Map<number, string> = new Map(),
): ProfileChange[] => {
	const changes: ProfileChange[] = []

	for (const field of ["name", "displayName", "description"] as const) {
		if (before[field] !== after[field]) {
			changes.push({ field, before: before[field], after: after[field] })
		}
	}

	if (before.isBanned !== after.isBanned) {
		changes.push({ field: "isBanned", before: before.isBanned, after: after.isBanned })
	}

	// A render that failed says nothing about the avatar.
	if (before.avatar && after.avatar && avatarHash(before.avatar) !== avatarHash(after.avatar)) {
		const worn = wearingDiff(before, after)
		const named = (ids: number[]) => ids.map((id) => ({ id, name: itemNames.get(id) ?? `Item ${id}` }))

		changes.push({
			field: "avatar",
			before: before.avatar,
			after: after.avatar,
			...(worn ? { items: { added: named(worn.added), removed: named(worn.removed) } } : {}),
		})
	}

	for (const [id, entry] of Object.entries(after.groups)) {
		const old = before.groups[id]

		if (!old) {
			changes.push({ field: "groupJoined", after: { id: Number(id), name: groupName(entry) } })
		} else if (
			typeof old !== "string" &&
			typeof entry !== "string" &&
			old.rank !== entry.rank &&
			// The same role with a new number is the owner renumbering ranks, not a promotion.
			old.role !== entry.role
		) {
			// A role from an older snapshot that kept only names is not known.
			changes.push({
				field: "groupRole",
				before: { id: Number(id), ...old },
				after: { id: Number(id), ...entry },
			})
		}
	}

	for (const [id, entry] of Object.entries(before.groups)) {
		if (!(id in after.groups)) {
			changes.push({ field: "groupLeft", before: { id: Number(id), name: groupName(entry) } })
		}
	}

	return changes
}

/** Also awarded after the last look, so one let back into the newest hundred is not new. */
export const earnedSince = <T extends { id: number }>(
	badges: T[],
	known: number[],
	awardedAt: Map<number, number>,
	checkedAt: number,
): T[] => {
	const seen = new Set(known)
	return badges.filter((badge) => !seen.has(badge.id) && (awardedAt.get(badge.id) ?? 0) > checkedAt)
}

/** A hidden list comes back empty while its count still shows, and must not read as everyone leaving. */
export const readableList = <K extends number>(list: K[] | null, count: number): K[] | null => {
	// Roblox lists some friends as -1.
	const ids = list?.filter((id) => id > 0) ?? null
	return ids && !ids.length && count > 0 ? null : ids
}

/** Whether a friend count changed by more than the list showed, as with hidden friends or a list that won't load. */
export const countNotShown = (before: unknown, after: number, shown: number | null): boolean =>
	typeof before === "number" && before !== after && shown !== after - before

export interface KeptUpdate {
	/** The current username. */
	name?: string | undefined
	bio?: string | undefined
	names?: readonly string[] | undefined
	friends?: readonly UserId[] | undefined
}

/** Hidden reads as empty, so an empty bio, name list or friend list never replaces a saved one. */
export const mergeKept = (before: KeptProfile | undefined, update: KeptUpdate, at: number): KeptProfile => {
	const kept: KeptProfile = { ...before }
	const was = before?.username?.name
	const renamed = update.name && was && was !== update.name ? [was] : []
	const names = [...new Set([...renamed, ...(update.names ?? [])])].filter((name) => name !== update.name)

	if (update.bio) {
		kept.bio = { text: update.bio, at }
	}

	if (update.name) {
		kept.username = { name: update.name, at }
	}

	if (names.length) {
		const older =
			before?.names?.list.filter((name) => !names.includes(name) && name !== update.name) ?? []
		kept.names = { list: [...names, ...older], at }
	}

	if (update.friends?.length) {
		kept.friends = { ids: [...update.friends], at }
	}

	return kept
}

const newer = <T extends { at: number }>(a: T | undefined, b: T | undefined) =>
	!a ? b : !b ? a : b.at > a.at ? b : a

/** For a restored backup. The newer of each part wins, and past usernames add up. */
export const joinKept = (current: KeptProfile | undefined, incoming: KeptProfile): KeptProfile => {
	const joined: KeptProfile = { ...current }
	const bio = newer(current?.bio, incoming.bio)
	const friends = newer(current?.friends, incoming.friends)
	const names = newer(current?.names, incoming.names)
	const username = newer(current?.username, incoming.username)
	const oldName = username === current?.username ? incoming.username?.name : current?.username?.name
	const renamed = oldName && oldName !== username?.name ? [oldName] : []

	if (bio) {
		joined.bio = bio
	}

	if (friends) {
		joined.friends = friends
	}

	if (username) {
		joined.username = username
	}

	if (names || renamed.length) {
		const other = names === current?.names ? incoming.names : current?.names
		const list = [...new Set([...renamed, ...(names?.list ?? []), ...(other?.list ?? [])])]
		joined.names = {
			list: list.filter((name) => name !== username?.name),
			at: names?.at ?? username?.at ?? 0,
		}
	}

	return joined
}
