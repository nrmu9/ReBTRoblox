import { api, orNull } from "@/api"
import { defineFeature, type FeatureContext } from "@/runtime/define"
import { expectFound } from "@/dev/health"
import { formatNumber } from "@/util"
import { componentOf, waitForComponent } from "@/features/profile/profileData"
import type { HeaderCounts } from "@/api/endpoints/profiles"
import { toUserId, type UserId } from "@/api/ids"

const ROUNDED_COUNT = /^[\d.,]+[KMB]\+?\s+(Friends|Followers|Following)$/

const COUNT_FIELDS = {
	Friends: ["friendsCount", "friends"],
	Followers: ["followersCount", "followers"],
	Following: ["followingsCount", "followings"],
} as const

/** The longest the page usually takes to send the header. After that the counts are fetched. */
const HEADER_WAIT = 5000

// Exact text no longer matches the pattern, so only a React re-render asks for it again.
const showExactCounts = (
	ctx: FeatureContext,
	userId: UserId,
	getCounts: () => Promise<HeaderCounts | null | undefined>,
) => {
	ctx.watch(".user-profile-header a span", (span) => {
		const update = async () => {
			const label = ROUNDED_COUNT.exec(span.textContent ?? "")?.[1] as
				keyof typeof COUNT_FIELDS | undefined

			if (!label) {
				return
			}

			const [key, list] = COUNT_FIELDS[label]
			// A failed lookup leaves Roblox's rounded count.
			const count = (await getCounts())?.[key] ?? (await orNull(api.friends.count({ userId, list })))

			if (count === null) {
				return
			}

			span.textContent = `${formatNumber(count)} ${label}`
		}

		ctx.observe(span, { characterData: true, childList: true, subtree: true }, () => void update())

		void update()
	})
}

export const profileExactCountsFeature = defineFeature({
	id: "profileExactCounts",
	settings: ["profile.enabled", "profile.exactCounts"],
	pages: "profile",
	live: false,
	run(ctx) {
		const profileId = ctx.params[0] ?? ""
		const userId = toUserId(Number.parseInt(profileId, 10))

		if (!Number.isSafeInteger(userId)) {
			return
		}

		// Usually in long before the counts are drawn.
		const counts = waitForComponent(profileId, "UserProfileHeader", {
			timeout: HEADER_WAIT,
			signal: ctx.signal,
		}).then((json) => {
			if (!json && !ctx.signal.aborted) {
				expectFound("the profile header sent by the page", null)
			}

			return componentOf(json, "UserProfileHeader")?.counts
		})

		showExactCounts(ctx, userId, () => counts)
	},
})
