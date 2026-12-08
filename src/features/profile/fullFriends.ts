import { defineFeature } from "@/runtime/define"
import { componentOf, waitForComponent } from "@/features/profile/profileData"
import { field } from "@/api/check"
import { formatNumber } from "@/util"
import { loggedInUserPromise } from "@/runtime/user"

// The most friends Roblox allows. At that count no request to or from them can be accepted.
const FRIEND_LIMIT = 1000

export const fullFriendsFeature = defineFeature({
	id: "fullFriends",
	settings: ["profile.enabled", "profile.fullFriends"],
	pages: "profile",
	live: false,
	async run(ctx) {
		const profileId = ctx.params[0] ?? ""
		const json = await waitForComponent(profileId, "UserProfileHeader", { signal: ctx.signal })
		const header = componentOf(json, "UserProfileHeader")
		const count = field(header, "counts", "friendsCount")

		if (!Number.isSafeInteger(count) || (count as number) < FRIEND_LIMIT) {
			return
		}

		const own = (await loggedInUserPromise) === Number(profileId)
		const name = String(
			field(header, "names", "displayName") || field(header, "names", "username") || "This user",
		)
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
