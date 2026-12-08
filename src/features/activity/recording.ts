import { presence as presenceCache } from "@/api/cache"
import { listOf } from "@/api/check"
import { readPresence } from "@/api/endpoints/presence"
import { defineFeature } from "@/runtime/define"
import { FRIEND_ACTIONS } from "@/platform/messages"
import { backgroundScript, injectScript } from "@/platform/messaging"
import { isId, isOneOf, isRecord } from "@/platform/pageInput"
import { recordPresences } from "@/features/activity/presence"
import { onRobloxResponse } from "@/api/robloxResponses"

// Settings are read per event, so turning one on needs no reload.

const FRIENDSHIP_TYPES = [
	"FriendshipCreated",
	"FriendshipDestroyed",
	"FriendshipRequested",
	"FriendshipDeclined",
]

// A page script can send anything, so a push this long is not Roblox's.
const MAX_PRESENCES = 1000
const MAX_NOTIFICATIONS = 50

/** Presence Roblox's own page fetches or is pushed, for Last seen. */
export const presenceRecordingFeature = defineFeature({
	id: "presenceRecording",
	pages: "www",
	run({ settings }) {
		// Every presence Roblox's page or a feature asks for feeds the profile's last seen.
		const recordSeen = (presences: unknown[]) => {
			if (settings.get("profile.lastSeen")) {
				recordPresences(presences)
			}
		}

		onRobloxResponse(
			(url) => url.includes("presence.roblox.com/v1/presence/users"),
			(json) => {
				const presences = listOf(json, "userPresences", readPresence) ?? []
				presenceCache.remember(presences)
				recordSeen(presences)
			},
		)
		presenceCache.onFetched(recordSeen)

		injectScript.listen("robloxPresenceLive", (presences, starts) => {
			// Each presence is checked field by field where it is recorded.
			if (
				Array.isArray(presences) &&
				presences.length <= MAX_PRESENCES &&
				(starts === undefined || isRecord(starts)) &&
				settings.get("profile.lastSeen")
			) {
				recordPresences(presences, starts)
			}
		})
	},
})

/** Your own friend actions and Roblox's friendship pushes, for the friend log. */
export const friendLogRecordingFeature = defineFeature({
	id: "friendLogRecording",
	pages: "www",
	run({ settings }) {
		// Declining every request at once has no other person, so otherId is 0.
		injectScript.listen("ownFriendAction", (otherId, action) => {
			if (
				(isId(otherId) || otherId === 0) &&
				isOneOf(action, FRIEND_ACTIONS) &&
				settings.get("profile.friendLog")
			) {
				backgroundScript.send("ownFriendAction", { otherId, action })
			}
		})

		injectScript.listen("robloxFriendshipLive", (notifications: unknown) => {
			if (
				!Array.isArray(notifications) ||
				notifications.length > MAX_NOTIFICATIONS ||
				!settings.get("profile.friendLog")
			) {
				return
			}

			// Keeps only the fields the friend log reads, each validated.
			const valid = notifications.flatMap((notification) => {
				const type = isRecord(notification) ? notification["Type"] : null
				const args = isRecord(notification) ? notification["EventArgs"] : null
				const users = isRecord(args) ? [args["UserId1"], args["UserId2"]] : []
				const [UserId1, UserId2] = users

				return typeof type === "string" &&
					FRIENDSHIP_TYPES.includes(type) &&
					isId(UserId1) &&
					isId(UserId2)
					? [{ Type: type, EventArgs: { UserId1, UserId2 } }]
					: []
			})

			if (valid.length) {
				backgroundScript.send("friendshipLive", valid)
			}
		})
	},
})
