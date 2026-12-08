import { api, isApiError } from "@/api"
import { users } from "@/api/cache"
import { BATCH, chunks } from "@/api/batches"
import type { RobloxUser } from "@/api/endpoints/users"
import { retryDelay } from "@/platform/rateLimit"
import { delay } from "@/util/delay"
import { backgroundScript } from "@/platform/messaging"
import type { EventNames, FoundName } from "@/features/activity/store"
import {
	isPeopleEvent,
	type ActivityEvent,
	type PeopleEvent,
	type PeopleReason,
} from "@/features/activity/events"
import { isRateLimited, isServerError } from "@/api/http"
import type { UserId } from "@/api/ids"
// Banned users included, so a log can show who someone was even after they are gone.

/** `gone` for an account Roblox no longer has, named as this log last saw it. */
export type UserName = { name: string; displayName: string; gone?: true }

/** Null for an account Roblox no longer has and this log never named. Ids that couldn't be asked about are left out. */
export type UserNames = Map<UserId, UserName | null>

/** Roblox's own friend cards' name for an account it no longer has. */
export const UNAVAILABLE = "Unavailable"

const TRIES = 4
// A longer wait gives up for now. The log asks again when it is shown.
const LONGEST_WAIT = 30e3
const GONE_TTL = 10 * 60e3

const gone = new Map<UserId, number>()

type Remembered = (ids: UserId[]) => Promise<FoundName[] | null | undefined>

let remembered: Remembered = (ids) => backgroundScript.ask("activityKnownNames", ids)

/** The background reads its own log rather than messaging itself. */
export const rememberNamesWith = (read: Remembered): void => {
	remembered = read
}

/** One batch, retried after a 429, a server error or no connection. Null once it gives up. */
const askBatch = async (
	userIds: UserId[],
	wait: (ms: number) => Promise<void>,
	excludeBannedUsers = false,
) => {
	for (let attempt = 0; ; attempt++) {
		try {
			return await api.users.byIds({ userIds, excludeBannedUsers })
		} catch (err) {
			if (!isApiError(err) || attempt >= TRIES - 1) {
				return null
			}

			const limited = isRateLimited(err.status)
			const transient = err.kind === "network" || err.kind === "timeout" || isServerError(err.status)

			if (!limited && !transient) {
				return null
			}

			const ms = limited
				? retryDelay(
						err.headers?.get("retry-after") ?? null,
						err.headers?.get("x-ratelimit-reset") ?? null,
						Date.now(),
						attempt,
					)
				: 1000 * 2 ** attempt

			if (ms > LONGEST_WAIT) {
				return null
			}

			await wait(ms)
		}
	}
}

const nameOf = (user: RobloxUser): UserName => ({ name: user.name, displayName: user.displayName })

export const userNames = async (userIds: readonly UserId[], wait = delay): Promise<UserNames> => {
	const names: UserNames = new Map()
	const now = Date.now()
	const missing: UserId[] = []

	for (const id of new Set(userIds)) {
		const kept = users.peek(id)

		if (kept) {
			names.set(id, nameOf(kept))
		} else if (now - (gone.get(id) ?? -Infinity) < GONE_TTL) {
			names.set(id, null)
		} else if (Number.isSafeInteger(id) && id > 0) {
			missing.push(id)
		}
	}

	for (const batch of chunks(missing, BATCH.users)) {
		const found = await askBatch(batch, wait)

		if (!found) {
			continue
		}

		users.remember(found)
		const byId = new Map(found.map((user) => [user.id, user]))

		// Only accounts Roblox no longer has are left out of an answer.
		for (const id of batch) {
			const user = byId.get(id)
			names.set(id, user ? nameOf(user) : null)

			if (!user) {
				gone.set(id, Date.now())
			}
		}
	}

	const lost = [...names].filter(([, name]) => name === null).map(([id]) => id)

	if (lost.length) {
		for (const { id, name, displayName } of (await remembered(lost).catch(() => null)) ?? []) {
			names.set(id, { name, displayName, gone: true })
		}
	}

	return names
}

/** What to store on an event about them. */
export const namesFor = (
	names: UserNames,
	id: UserId,
): Pick<PeopleEvent, "name" | "displayName" | "gone"> => {
	const name = names.get(id)

	return {
		...(name ? { name: name.name, displayName: name.displayName } : {}),
		...(isGone(names, id) ? { gone: true as const } : {}),
	}
}

/** Of the named ids, those Roblox leaves out when banned users aren't asked for. */
export const bannedAmong = async (
	names: UserNames,
	ids: readonly UserId[],
	wait = delay,
): Promise<Set<UserId>> => {
	const banned = new Set<UserId>()
	const named = [...new Set(ids)].filter((id) => names.get(id) && !isGone(names, id))

	for (const batch of chunks(named, BATCH.users)) {
		const found = await askBatch(batch, wait, true)

		if (found) {
			const allowed = new Set(found.map((user) => user.id))
			batch.filter((id) => !allowed.has(id)).forEach((id) => banned.add(id))
		}
	}

	return banned
}

/** Why someone left a list when it was their account, not them: "banned" or "deleted". */
export const removedBecause = (
	names: UserNames,
	banned: Set<UserId>,
	id: UserId,
): Extract<PeopleReason, "banned" | "deleted"> | undefined =>
	banned.has(id) ? "banned" : isGone(names, id) ? "deleted" : undefined

/** True for an account Roblox no longer has, named or not. */
export const isGone = (names: UserNames, id: UserId): boolean => {
	const name = names.get(id)
	return name === null || !!name?.gone
}

/** "Unavailable" when Roblox no longer has them. Their id when they couldn't be asked about. */
export const displayNameOf = (names: UserNames, id: UserId): string => {
	const name = names.get(id)
	return name ? name.displayName : name === null ? UNAVAILABLE : `User ${id}`
}

export const usernameOf = (names: UserNames, id: UserId): string => {
	const name = names.get(id)
	return name ? `@${name.name}` : ""
}

/** Roblox doesn't link accounts it no longer has. */
export const profileLink = (names: UserNames, id: UserId): string | undefined =>
	isGone(names, id) ? undefined : `/users/${id}/profile`

/** Looks up people events logged without names, puts the names on them and stores them for next time. */
export const nameEvents = async (events: readonly ActivityEvent[]): Promise<UserNames> => {
	const people = events.filter(isPeopleEvent)
	const unnamed = people.filter((event) => event.otherId && !event.name)

	if (!unnamed.length) {
		return new Map()
	}

	const names = await userNames(unnamed.map((event) => event.otherId))
	const found: EventNames[] = []

	// Every event about someone gone is marked, not only the ones that needed a name.
	for (const event of people) {
		if (!event.otherId) {
			continue
		}

		const known = namesFor(names, event.otherId)
		const update = {
			...(!event.name && known.name ? { name: known.name, displayName: known.displayName } : {}),
			...(known.gone && !event.gone ? { gone: known.gone } : {}),
		}

		if (Object.keys(update).length) {
			Object.assign(event, update)

			if (event.id !== undefined) {
				found.push({ id: event.id, ...update })
			}
		}
	}

	if (found.length) {
		void backgroundScript.ask("activityFillNames", found)
	}

	return names
}
