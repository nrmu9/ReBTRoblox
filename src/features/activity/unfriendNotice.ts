import { UNFRIEND_ALERTS_KEY } from "@/features/activity/unfriendAlert"
import { on } from "@/dom/events"
import { storage } from "@/platform/extensionStorage"
import { backgroundScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { defineFeature } from "@/runtime/define"
import { loggedInUserPromise } from "@/runtime/user"
import type { UserId } from "@/api/ids"

// Taken out of storage as shown, and only by a visible tab, so no other tab shows it again.

const showAlerts = async (ownUserId: UserId) => {
	const waiting = (await storage.get(UNFRIEND_ALERTS_KEY))[UNFRIEND_ALERTS_KEY]?.[ownUserId]

	if (!waiting?.length) {
		return
	}

	// Loaded first, as alerts taken without it would be lost.
	const { showUnfriendToast } = await import("@/features/activity/unfriendToast")

	// The background hands them out, so two tabs can't both show them.
	const taken = await backgroundScript.ask("unfriendAlertsTake", ownUserId)

	if (Array.isArray(taken)) {
		showUnfriendToast(taken, ownUserId)
	}
}

/** A notice on the next page opened about friends lost without removing them on the site. Roblox doesn't say who ended it. */
export const unfriendAlertsFeature = defineFeature({
	id: "unfriendAlerts",
	pages: "www",
	run({ watch, signal }) {
		let checking = false

		const check = async () => {
			if (
				checking ||
				document.hidden ||
				!SETTINGS.get("profile.friendLog") ||
				!SETTINGS.get("profile.unfriendAlert")
			) {
				return
			}

			checking = true

			try {
				const userId = await loggedInUserPromise

				if (userId > 0) {
					await showAlerts(userId)
				}
			} finally {
				checking = false
			}
		}

		storage.onChanged(
			UNFRIEND_ALERTS_KEY,
			(changes) => {
				if (changes[UNFRIEND_ALERTS_KEY]?.newValue) {
					void check()
				}
			},
			{ signal },
		)

		on(document, "visibilitychange", () => void check(), { signal })
		watch("body", () => void check(), { once: true })
	},
})
