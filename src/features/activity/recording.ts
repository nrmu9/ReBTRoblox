import { presence as presenceCache } from "@/api/cache"
import { listOf } from "@/api/check"
import { readPresence } from "@/api/endpoints/presence"
import { defineFeature } from "@/runtime/define"
import { backgroundScript, injectScript } from "@/platform/messaging"
import {
	ownFriendActionEvent,
	robloxFriendshipLiveEvent,
	robloxPresenceLiveEvent,
} from "@/platform/pageEvents"
import { recordPresences } from "@/features/activity/presence"
import { onRobloxResponse } from "@/api/robloxResponses"

// Settings are read per event, so turning one on needs no reload.

// A page script can send anything, so a push this long is not Roblox's.
const MAX_PRESENCES = 1000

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

		injectScript.listen(robloxPresenceLiveEvent, (presences, starts) => {
			// Each presence is checked field by field where it is recorded.
			if (presences.length <= MAX_PRESENCES && settings.get("profile.lastSeen")) {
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
		injectScript.listen(ownFriendActionEvent, (otherId, action) => {
			if (settings.get("profile.friendLog")) {
				backgroundScript.send("ownFriendAction", { otherId, action })
			}
		})

		injectScript.listen(robloxFriendshipLiveEvent, (notifications) => {
			if (notifications.length && settings.get("profile.friendLog")) {
				backgroundScript.send("friendshipLive", notifications)
			}
		})
	},
})
