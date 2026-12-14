import { presence } from "@/api/cache"
import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { isId } from "@/platform/pageInput"
import { delay } from "@/util/delay"
import { friendsViewer, profileViewer } from "@/features/profile/viewer"
import { appendSubplace, subplaceLabel, subplaceName } from "@/features/social/subplaceName"
import type { RobloxPresence } from "@/api/helpers"
import { Presence } from "@/api/enums"
import { toUserId, type UserId } from "@/api/ids"

// Roblox fetches presence soon after drawing someone and fills the cache. A short wait saves a request.
const REUSE_WAIT = 2500
const REUSE_CHECK = 250

const presenceOf = async (userId: UserId): Promise<RobloxPresence | null> => {
	for (let waited = 0; waited < REUSE_WAIT; waited += REUSE_CHECK) {
		const seen = presence.peek(userId)

		if (seen) {
			return seen
		}

		await delay(REUSE_CHECK)
	}

	return presence.get(userId)
}

/** Works in both profile layouts. */
export const showProfileSubplace = (userId: UserId, signal: AbortSignal): void => {
	watch(
		"a.currently-playing-card",
		async (card) => {
			const found = await presenceOf(userId)
			const column = card.querySelector(":scope > .flex-col")

			if (signal.aborted || !column || found?.userPresenceType !== Presence.InGame) {
				return
			}

			const name = await subplaceName(found.placeId, found.rootPlaceId)

			if (name && !column.querySelector(".btr-subplace")) {
				column.append(
					subplaceLabel(
						name,
						"text-caption-medium content-muted text-truncate-end text-no-wrap btr-subplace-line",
					),
				)
			}
		},
		{ signal },
	)
}

/** The last caption label on a friend card names the game. Request cards name none. */
export const showFriendCardSubplaces = (signal: AbortSignal): void => {
	watch(
		"#friends-web-app li.avatar-card .avatar-status .game",
		(icon) => {
			const card = icon.closest<HTMLElement>("li.avatar-card")
			const userId = toUserId(Number(card?.id))
			const labels = card?.querySelectorAll(".avatar-card-caption .avatar-card-label")
			const game = labels?.[labels.length - 1]

			if (!isId(userId) || !game || card?.querySelector(".accept-friend")) {
				return
			}

			void presenceOf(userId).then((found) => {
				if (found?.userPresenceType === Presence.InGame && !signal.aborted) {
					void appendSubplace(game, found.placeId, found.rootPlaceId)
				}
			})
		},
		{ signal, late: true },
	)
}

export const profileSubplaceFeature = defineFeature({
	id: "profileSubplace",
	settings: "profile.currentSubplace",
	pages: "profile",
	live: false,
	async run(ctx) {
		const viewer = await profileViewer(ctx)

		if (viewer && !viewer.own) {
			showProfileSubplace(viewer.userId, ctx.signal)
		}
	},
})

// Runs on every friends list, not only the viewer's own.
export const friendCardSubplacesFeature = defineFeature({
	id: "friendCardSubplaces",
	settings: "profile.currentSubplace",
	pages: "friends",
	live: false,
	async run(ctx) {
		if (await friendsViewer(ctx)) {
			showFriendCardSubplaces(ctx.signal)
		}
	},
})
