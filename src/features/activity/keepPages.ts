import { defineFeature } from "@/runtime/define"
import { backgroundScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { friendIdsOf, friendListHidden } from "@/api/helpers"
import { componentOf, waitForComponent } from "@/features/profile/profileData"
import { friendsViewer, onFriendsPageTab, profileViewer } from "@/features/profile/viewer"
import { hiddenFriendsNote } from "@/features/activity/keptView"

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
				name: about.name,
				bio: about.description,
				names: about.nameHistory,
			})
		}
	},
})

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
			const note = await hiddenFriendsNote(viewer.userId, "section-content-off")

			let empty: HTMLElement | null = null
			const place = () => {
				const show = onFriendsPageTab("friends")
				empty?.style.setProperty("display", show ? "none" : "")
				if (show) {
					empty?.after(note)
				} else {
					note.remove()
				}
			}

			// Roblox's "No results found." under a count of 0.
			const native = "#friends-web-app .friends-content .section-content-off:not(.btr-hidden-friends)"
			ctx.watch(native, (found) => {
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
