import { defineFeature } from "@/core/features/define"
import { profileViewer } from "@/feat/profile/viewer"
import { watch } from "@/core/watch"
import { html } from "@/core/html"
import { followsYou } from "@/feat/profile/social"

export const initFollowsYou = async (userId: number, signal: AbortSignal): Promise<void> => {
	if (!(await followsYou(userId)) || signal.aborted) {
		return
	}

	// The username sits in a row of its own under the name, in both headers.
	watch(
		".user-profile-header .stylistic-alts-username",
		(username) => {
			const row = username.parentElement

			if (!row || row.querySelector(":scope > .btr-follows-you")) {
				return
			}

			row.classList.add("btr-username-row")
			row.append(
				html`<span class="btr-follows-you text-label-small content-default bg-shift-300 radius-small"
					>Follows you</span
				>`,
			)
		},
		{ signal },
	)
}

export const followsYouFeature = defineFeature({
	id: "followsYou",
	settings: "profile.followsYou",
	pages: "profile",
	live: false,
	async run(ctx) {
		const viewer = await profileViewer(ctx)

		if (viewer && !viewer.own) {
			await initFollowsYou(viewer.userId, ctx.signal)
		}
	},
})
