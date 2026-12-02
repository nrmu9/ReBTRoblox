import { api, isApiError } from "@/api"
import { users } from "@/api/cache"
import { BATCH, chunks } from "@/api/batches"
import type { RobloxUser } from "@/api/endpoints/users"
import { retryDelay } from "@/platform/rateLimit"
import { delay } from "@/util/delay"
import { backgroundScript } from "@/platform/messaging"
import type { ActivityEvent, FoundName } from "@/features/activity/store"
import { must } from "@/util"
// Banned users included, so a log can show who someone was even after they are gone.

export type UserName = { name: string; displayName: string }

/** A name, or null for an account Roblox no longer has; ids that couldn't be asked about are left out. */
export type UserNames = Map<number, UserName | null>

/** Roblox's own friend cards' name for an account it no longer has. */
export const UNAVAILABLE = "Unavailable"

const TRIES = 4
// A longer wait gives up for now; the log asks again when it is shown.
const LONGEST_WAIT = 30e3
const GONE_TTL = 10 * 60e3

const gone = new Map<number, number>()

/** One batch, asked again after a 429, a server error or no connection; null once it gives up. */
const askBatch = async (userIds: number[], wait: (ms: number) => Promise<void>) => {
	for (let attempt = 0; ; attempt++) {
		try {
			return await api.users.byIds({ userIds })
		} catch (err) {
			if (!isApiError(err) || attempt >= TRIES - 1) {
				return null
			}

			const limited = err.status === 429
			const transient = err.kind === "network" || err.kind === "timeout" || err.status >= 500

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

export const userNames = async (userIds: readonly number[], wait = delay): Promise<UserNames> => {
	const names: UserNames = new Map()
	const now = Date.now()
	const missing: number[] = []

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

	return names
}

/** Their display name, "Unavailable" when Roblox no longer has them, or their id when they couldn't be asked about. */
export const displayNameOf = (names: UserNames, id: number): string => {
	const name = names.get(id)
	return name ? name.displayName : name === null ? UNAVAILABLE : `User ${id}`
}

export const usernameOf = (names: UserNames, id: number): string => {
	const name = names.get(id)
	return name ? `@${name.name}` : ""
}

/** Roblox links nobody it no longer has. */
export const profileLink = (names: UserNames, id: number): string | undefined =>
	names.get(id) === null ? undefined : `/users/${id}/profile`

/** Looks up people events logged without names, puts the names on them and stores them for next time. */
export const nameEvents = async (events: readonly ActivityEvent[]): Promise<UserNames> => {
	const unnamed = events.filter((event) => event.otherId && !event.name)

	if (!unnamed.length) {
		return new Map()
	}

	const names = await userNames(unnamed.map((event) => must(event.otherId, "other id")))
	const found: FoundName[] = []

	for (const event of unnamed) {
		const name = names.get(must(event.otherId, "other id"))

		if (name) {
			Object.assign(event, name)

			if (event.id !== undefined) {
				found.push({ id: event.id, ...name })
			}
		}
	}

	if (found.length) {
		void backgroundScript.ask("activityFillNames", found)
	}

	return names
}
