import { STORAGE } from "@/core/env"
import { getJson } from "@/core/util"
import { SETTINGS } from "@/feat/settings"

// Unfriend alerts, the background half: when the friend log finds that
// someone ended your friendship, they are put in storage for the next Roblox
// page you look at to show, once (src/feat/unfriendToast.ts).

export const UNFRIEND_ALERTS_KEY = "unfriendAlerts"

export interface UnfriendAlert {
	userId: number
	name: string
	displayName: string
	/** They blocked you, which also ends a friendship. */
	blocked?: boolean
	at: number
}

/** Alerts waiting to be shown, by the id of the account they are for. */
export type UnfriendAlerts = Record<string, UnfriendAlert[]>

/** More than any page shows, so a flood of lost friends stays small. */
const MOST_WAITING = 20

/**
 * Whether a friendship that ended this way was ended by the other person, as
 * far as the log knows: not by you here, and not by you blocking them. One
 * ended while nothing was listening is put down to them, as Roblox doesn't
 * say who ended it.
 */
export const endedByThem = (field: string | null | undefined): boolean =>
	field !== "you" && field !== "blockedByYou"

const signedInId = async () =>
	(await getJson<{ id?: unknown }>("https://users.roblox.com/v1/users/authenticated"))?.id

/** Adds `alerts` to those waiting for `userId`, each person once. */
const addWaiting = (userId: number, alerts: UnfriendAlert[]) =>
	new Promise<void>((resolve) => {
		STORAGE.get(UNFRIEND_ALERTS_KEY, (data) => {
			const all = (data[UNFRIEND_ALERTS_KEY] as UnfriendAlerts | undefined) ?? {}
			const waiting = (all[userId] ?? []).filter(
				(alert) => !alerts.some((added) => added.userId === alert.userId),
			)

			all[userId] = [...waiting, ...alerts].slice(-MOST_WAITING)
			STORAGE.set({ [UNFRIEND_ALERTS_KEY]: all }, () => resolve())
		})
	})

/**
 * Called for every friend the log finds gone from `userId`'s list. Only your
 * own list counts, and only friendships the other person ended.
 */
export const queueUnfriendAlerts = async (
	userId: number,
	removed: readonly number[],
	field: string | null | undefined,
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
		const user = await getJson<{ name?: unknown; displayName?: unknown; isBanned?: unknown }>(
			`https://users.roblox.com/v1/users/${otherId}`,
		)

		// A banned account leaves every friends list, which isn't them unfriending you.
		if (user?.isBanned === true) {
			continue
		}

		const name = typeof user?.name === "string" ? user.name : ""

		alerts.push({
			userId: otherId,
			name,
			displayName: typeof user?.displayName === "string" ? user.displayName : name,
			...(field === "blockedYou" ? { blocked: true } : {}),
			at: Date.now(),
		})
	}

	if (alerts.length) {
		await addWaiting(userId, alerts)
	}
}
