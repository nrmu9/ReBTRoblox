import { storage } from "@/platform/extensionStorage"
import { isId, isInt, isRecord } from "@/platform/pageInput"
import { backgroundScript } from "@/platform/messaging"
import type { PresenceRecord } from "@/features/activity/store"
import { changeFor, type UserChange } from "@/features/activity/changes"
import { toUserId, type UserId } from "@/api/ids"

// Roblox no longer reports last online. Only the background writes, in src/features/activity/presenceDb.ts.

export type PresenceSegment = Omit<PresenceRecord, "id" | "userId">

export interface Observation {
	userId: UserId
	type: number
	location?: string
	placeId?: number
	subplaceId?: number
	gameId?: string
	seen: number
	start?: number
	/** Asked for by the watcher, which keeps offline too, as some people never show online. */
	checked?: boolean
}

// Pages hand what they see to the background, which writes it in order.
let record = (observations: Observation[]) => backgroundScript.send("recordPresences", observations)

/** For the background, which writes them itself. */
export const recordWith = (write: (observations: Observation[]) => void): void => {
	record = write
}

/** `starts` holds the exact start times Roblox's realtime connection gives, by user id. */
export const recordPresences = (
	presences: unknown[],
	starts?: Record<string, unknown>,
	checked = false,
): void => {
	const seen = Date.now()
	const observations: Observation[] = []

	for (const presence of presences) {
		if (!isRecord(presence)) {
			continue
		}

		const { userId, userPresenceType: type, lastLocation, gameId } = presence
		const placeId = presence["rootPlaceId"] || presence["placeId"]

		// Invisible and anything newer are not states to show.
		if (!isInt(userId) || typeof type !== "number" || !(type >= 0 && type <= 3)) {
			continue
		}

		const start = starts?.[userId]

		observations.push({
			userId: toUserId(userId),
			type,
			seen,
			// Website and Studio are all Roblox says when it has nothing more.
			...(type >= 2 && typeof lastLocation === "string" && !/^(Website|Studio)?$/.test(lastLocation)
				? { location: lastLocation.slice(0, 200) }
				: {}),
			...(type === 2 && isId(placeId) ? { placeId } : {}),
			...(type === 2 && isId(presence["placeId"]) && presence["placeId"] !== placeId
				? { subplaceId: presence["placeId"] }
				: {}),
			...(type === 2 && typeof gameId === "string" && gameId && gameId.length <= 64 ? { gameId } : {}),
			// A start in the future or long gone is not one to trust.
			...(typeof start === "number" && start > 0 && start <= seen && seen - start < 24 * 60 * 60e3
				? { start }
				: {}),
			...(checked ? { checked } : {}),
		})
	}

	if (observations.length) {
		record(observations)
	}
}

export const getPresenceHistory = async (userId: UserId): Promise<PresenceSegment[]> =>
	(await backgroundScript.ask("getPresenceHistory", userId)) ?? []

export type PlayedTogether = Record<number, Array<{ userId: UserId; from: number; to: number }>>

/** Who shared a server with the user, by the start of each of their sessions. */
export const getPlayedTogether = async (userId: UserId): Promise<PlayedTogether> =>
	(await backgroundScript.ask("getPlayedTogether", userId)) ?? {}

/** When each was last seen online on this device, for those ever seen. */
export const getLastOnline = async (userIds: readonly number[]): Promise<Map<number, number>> => {
	const found = (await backgroundScript.ask("getLastOnline", [...userIds])) ?? {}
	return new Map(Object.entries(found).map(([userId, at]) => [Number(userId), at]))
}

/** `change` is what changed for the first of them that did. */
export const onActivityChange = (
	userIds: number[],
	callback: (change: UserChange, at: number) => void,
): (() => void) => {
	return storage.onChanged("activityChanged", (changes) => {
		const change = changes.activityChanged?.newValue
		const found = change && userIds.map((id) => changeFor(change, id)).find((found) => !!found)

		if (change && found) {
			callback(found, change.at)
		}
	})
}

export const onPresenceHistoryChange = (
	userId: UserId,
	callback: (segments: PresenceSegment[]) => void,
): (() => void) =>
	onActivityChange([userId], (change) => {
		if (change.presence !== "none") {
			void getPresenceHistory(userId).then(callback)
		}
	})
