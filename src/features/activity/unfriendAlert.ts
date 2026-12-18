import { storage, type StorageKey } from "@/platform/extensionStorage"
import { api, isApiError, orNull } from "@/api"
import { SETTINGS } from "@/platform/settings"
import { contentScript } from "@/platform/messaging"
import { HttpStatus } from "@/api/http"
import type { PeopleReason } from "@/features/activity/events"
import type { UserId } from "@/api/ids"

// The background half. The next Roblox page shows these once, in unfriendNotice.ts.

export const UNFRIEND_ALERTS_KEY = "unfriendAlerts" satisfies StorageKey

export interface UnfriendAlert {
	userId: UserId
	name: string
	displayName: string
	/** They blocked you, which also ends a friendship. */
	blocked?: boolean
	at: number
}

/** By the id of the account they are for. */
export type UnfriendAlerts = Record<string, UnfriendAlert[]>

/** More than any page shows, so a flood of lost friends stays small. */
const MOST_WAITING = 20

/** Roblox doesn't say who ended a friendship. Any end not seen here is alerted, worded without saying who. */
export const endedByThem = (field: PeopleReason | null | undefined): boolean =>
	field !== "you" && field !== "blockedByYou"

const signedInId = async () => (await orNull(api.users.authenticated()))?.id

// Only the background changes them, one change at a time.
let changes: Promise<unknown> = Promise.resolve()

const change = <T>(edit: (all: UnfriendAlerts) => T): Promise<T> => {
	const run = changes.then(async () => {
		const all = (await storage.get(UNFRIEND_ALERTS_KEY))[UNFRIEND_ALERTS_KEY] ?? {}
		const result = edit(all)
		await storage.set(UNFRIEND_ALERTS_KEY, all)
		return result
	})

	changes = run.catch(() => {})
	return run
}

const addWaiting = (userId: UserId, alerts: UnfriendAlert[]) =>
	change((all) => {
		const waiting = (all[userId] ?? []).filter(
			(alert) => !alerts.some((added) => added.userId === alert.userId),
		)

		all[userId] = [...waiting, ...alerts].slice(-MOST_WAITING)
	})

const takeWaiting = (userId: UserId): Promise<UnfriendAlert[]> =>
	change((all) => {
		const waiting = all[userId]
		delete all[userId]
		return Array.isArray(waiting) ? waiting : []
	})

if (__BACKGROUND__) {
	contentScript.listen("unfriendAlertsTake", async (userId, respond) => {
		respond(Number.isSafeInteger(userId) ? await takeWaiting(userId).catch(() => []) : [])
	})
}

export const queueUnfriendAlerts = async (
	userId: UserId,
	removed: readonly UserId[],
	field: PeopleReason | null | undefined,
): Promise<void> => {
	if (!removed.length || !SETTINGS.get("profile.unfriendAlert") || !endedByThem(field)) {
		return
	}

	// The log also covers people you watch.
	if ((await signedInId()) !== userId) {
		return
	}

	const alerts: UnfriendAlert[] = []

	for (const otherId of removed.slice(0, MOST_WAITING)) {
		// Roblox answers 400 for an account it no longer has.
		const user = await api.users
			.byId({ userId: otherId })
			.catch((err: unknown) =>
				isApiError(err) && err.status === HttpStatus.BadRequest ? "gone" : null,
			)

		// A banned or deleted account leaves every friends list, which isn't them unfriending you.
		if (user === "gone" || user?.isBanned) {
			continue
		}

		const name = user?.name ?? ""

		alerts.push({
			userId: otherId,
			name,
			displayName: user?.displayName ?? name,
			...(field === "blockedYou" ? { blocked: true } : {}),
			at: Date.now(),
		})
	}

	if (alerts.length) {
		await addWaiting(userId, alerts)
	}
}
