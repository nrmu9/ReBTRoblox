import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { backgroundScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { users } from "@/api/cache"
import { friendIdsOf, friendListHidden } from "@/api/helpers"
import { formatNumber } from "@/util"
import { componentOf, waitForComponent } from "@/features/profile/profileData"
import { friendsViewer, profileViewer } from "@/features/profile/viewer"
import { keptOf, savedOn } from "@/features/activity/keptView"
import { openActivity } from "@/features/activity/open"
import type { UserId } from "@/api/ids"

// What an opened profile shows, sent to be kept. The background keeps only the people the user chose.

export const keepProfileFeature = defineFeature({
	id: "keepProfile",
	settings: "profile.lastSeen",
	pages: "profile",
	live: false,
	async run(ctx) {
		const viewer = await profileViewer(ctx)
		const json = viewer && !viewer.own && (await waitForComponent(String(viewer.userId), "About", ctx))
		const about = componentOf(json || null, "About")

		if (viewer && about) {
			backgroundScript.send("activityKeep", {
				userId: viewer.userId,
				bio: about.description,
				names: about.nameHistory,
			})
		}
	},
})

const onFriendsTab = () => !location.hash || /^#!\/friends(\/|$)/i.test(location.hash)

const hiddenNote = async (userId: UserId) => {
	const kept = await keptOf(userId)
	const saved = kept?.friends
	const note = html`<div class="btr-hidden-friends text-body-medium content-muted">
		<p>Their friend list is hidden, so Roblox shows it as empty.</p>
	</div>`

	if (saved) {
		const button = html`<button type="button" class="btn-control-md">
			Show the list saved ${savedOn(saved.at)} (${formatNumber(saved.ids.length)})
		</button>`

		on(button, "click", async () => {
			const user = await users.get(userId)
			void openActivity(userId, user?.displayName ?? `User ${userId}`, () => false, {
				tab: "friends",
				savedFriends: true,
			})
		})
		note.append(button)
	}

	return note
}

/** The list is read only for the widest choice, as it takes a request for each page of friends. */
export const friendsPageFeature = defineFeature({
	id: "hiddenFriends",
	pages: "friends",
	live: false,
	async run(ctx) {
		const viewer = await friendsViewer(ctx)

		if (!viewer || viewer.own) {
			return
		}

		const keepAll = SETTINGS.get("profile.lastSeen") && SETTINGS.get("profile.keepHidden") === "opened"
		const ids = keepAll ? await friendIdsOf(viewer.userId) : null

		if (!ids && (await friendListHidden(viewer.userId))) {
			const note = await hiddenNote(viewer.userId)

			let empty: HTMLElement | null = null
			const place = () => {
				const show = onFriendsTab()
				empty?.style.setProperty("display", show ? "none" : "")
				if (show) {
					empty?.after(note)
				} else {
					note.remove()
				}
			}

			// Roblox's "No results found." under a count of 0.
			ctx.watch("#friends-web-app .friends-content .section-content-off", (found) => {
				if (found instanceof HTMLElement && found !== empty && !found.closest(".btr-mutuals-pane")) {
					empty = found
					place()
				}
			})
			ctx.on(window, "hashchange", place)
			ctx.signal.addEventListener("abort", () => {
				empty?.style.removeProperty("display")
				note.remove()
			})
			return
		}

		const readable = ids?.filter((id) => id > 0)

		if (readable?.length && !ctx.signal.aborted) {
			backgroundScript.send("activityKeep", { userId: viewer.userId, friends: readable })
		}
	},
})
