import { defineFeature } from "@/core/features/define"
import { waitForComponent } from "@/feat/profile/profileData"
import { formatNumber } from "@/core/util"
import { loggedInUserPromise } from "@/core/user"

// The most friends Roblox allows; at that, no request to or from them can be accepted.
const FRIEND_LIMIT = 1000

export const fullFriendsFeature = defineFeature({
	id: "fullFriends",
	settings: ["profile.enabled", "profile.fullFriends"],
	pages: "profile",
	live: false,
	async run(ctx) {
		const profileId = ctx.params[0] ?? ""
		const json = await waitForComponent(profileId, "UserProfileHeader")
		const header = json?.components?.UserProfileHeader
		const count = header?.counts?.friendsCount

		if (!Number.isSafeInteger(count) || count < FRIEND_LIMIT) {
			return
		}

		const own = (await loggedInUserPromise) === Number(profileId)
		const name = header?.names?.displayName || header?.names?.username || "This user"
		const title = own
			? `You have ${formatNumber(FRIEND_LIMIT)} friends, which is Roblox's limit. Remove a friend to accept new requests`
			: `${name} has ${formatNumber(FRIEND_LIMIT)} friends, which is Roblox's limit. They can't accept new friend requests`

		// Found by where it leads, as its text is in the viewer's language.
		ctx.watch<HTMLElement>('.user-profile-header a[href*="#!/friends"]', (link) => {
			// Setting even the same value is a change the watch sees, and it would run forever.
			if (!link.classList.contains("btr-friends-full")) {
				link.classList.add("btr-friends-full")
			}
			if (link.title !== title) {
				link.title = title
			}
		})
	},
})
