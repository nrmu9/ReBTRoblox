import { defineFeature } from "@/runtime/define"
import { backgroundScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { friendIdsOf } from "@/api/helpers"
import { componentOf, waitForComponent } from "@/features/profile/profileData"
import { friendsViewer, profileViewer } from "@/features/profile/viewer"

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

/** Read only for the widest choice, as it takes a request for each page of friends. */
export const keepFriendsFeature = defineFeature({
	id: "keepFriends",
	settings: "profile.lastSeen",
	pages: "friends",
	live: false,
	async run(ctx) {
		const viewer = await friendsViewer(ctx)

		if (!viewer || viewer.own || SETTINGS.get("profile.keepHidden") !== "opened") {
			return
		}

		const ids = (await friendIdsOf(viewer.userId))?.filter((id) => id > 0)

		if (ids?.length && !ctx.signal.aborted) {
			backgroundScript.send("activityKeep", { userId: viewer.userId, friends: ids })
		}
	},
})
