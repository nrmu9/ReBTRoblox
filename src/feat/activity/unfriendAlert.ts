import { api, orNull } from "@/api"
import { STORAGE } from "@/core/env"
import { SETTINGS } from "@/feat/settings"

// The background half; the next Roblox page shows these once (src/feat/unfriendToast.ts).

export const UNFRIEND_ALERTS_KEY = "unfriendAlerts"

export interface UnfriendAlert {
	userId: number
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

/** Roblox doesn't say who ended it, so one ended while nothing was listening is theirs. */
export const endedByThem = (field: string | null | undefined): boolean =>
	field !== "you" && field !== "blockedByYou"

const signedInId = async () => (await orNull(api.users.authenticated()))?.id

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
		const user = await orNull(api.users.byId({ userId: otherId }))

		// A banned account leaves every friends list, which isn't them unfriending you.
		if (user?.isBanned) {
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
