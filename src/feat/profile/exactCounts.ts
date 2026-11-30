import { orNull } from "@/api"
import { defineFeature, type FeatureContext } from "@/core/features/define"
import { expectFound } from "@/core/health"
import { delay, formatNumber } from "@/core/util"
import { profileSent, waitForComponent } from "@/feat/profile/profileData"
import { RobloxApi } from "@/rbx/RobloxApi"

const ROUNDED_COUNT = /^[\d.,]+[KMB]\+?\s+(Friends|Followers|Following)$/

const COUNT_FIELDS = {
	Friends: ["friendsCount", "getFriendCount"],
	Followers: ["followersCount", "getFollowerCount"],
	Following: ["followingsCount", "getFollowingCount"],
} as const

/** How long the header the page sends usually takes at most; after that, the counts are asked for. */
const HEADER_WAIT = 5000

// Exact text no longer matches the pattern, so only a React re-render asks for it again.
const showExactCounts = (ctx: FeatureContext, userId: number, getCounts: () => Promise<any>) => {
	ctx.watch<HTMLElement>(".user-profile-header a span", (span) => {
		const update = async () => {
			const label = ROUNDED_COUNT.exec(span.textContent ?? "")?.[1] as
				keyof typeof COUNT_FIELDS | undefined

			if (!label) {
				return
			}

			const [field, fetchCount] = COUNT_FIELDS[label]
			const counts = await getCounts()
			let count = counts?.[field]

			if (!Number.isSafeInteger(count)) {
				// A failed lookup leaves Roblox's rounded count.
				count = ((await orNull(RobloxApi.friends[fetchCount](userId))) as { count?: number } | null)
					?.count
			}

			if (!Number.isSafeInteger(count)) {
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
		const profileId = ctx.params[0]
		const userId = Number.parseInt(profileId, 10)

		if (!Number.isSafeInteger(userId)) {
			return
		}

		// Usually in long before the counts are drawn.
		const counts = Promise.race([
			waitForComponent(profileId, "UserProfileHeader").then(
				(json) => json?.components?.UserProfileHeader?.counts,
			),
			delay(HEADER_WAIT).then(() => {
				if (!ctx.signal.aborted) {
					expectFound(
						"the profile header sent by the page",
						profileSent(profileId)?.components?.UserProfileHeader,
					)
				}
				return null
			}),
		])

		showExactCounts(ctx, userId, () => counts)
	},
})
