import { presence } from "@/api/cache"
import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { isId } from "@/platform/pageInput"
import { delay } from "@/util/delay"
import { friendsViewer, profileViewer } from "@/features/profile/viewer"
import { appendSubplace, subplaceLabel, subplaceName } from "@/features/social/subplaceName"
import type { RobloxPresence } from "@/api/helpers"

// Roblox asks soon after it draws someone, and its answers fill the cache, so a short wait saves a request.
const REUSE_WAIT = 2500
const REUSE_CHECK = 250

const presenceOf = async (userId: number): Promise<RobloxPresence | null> => {
	for (let waited = 0; waited < REUSE_WAIT; waited += REUSE_CHECK) {
		const seen = presence.peek(userId)

		if (seen) {
			return seen
		}

		await delay(REUSE_CHECK)
	}

	return presence.get(userId)
}

const IN_GAME = 2

/** The card under someone's name on their profile, in either layout. */
export const showProfileSubplace = (userId: number, signal: AbortSignal): void => {
	watch(
		"a.currently-playing-card",
		async (card) => {
			const found = await presenceOf(userId)
			const column = card.querySelector(":scope > .flex-col")

			if (signal.aborted || !column || found?.userPresenceType !== IN_GAME) {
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

/** Friend cards on a friends list, whose second line names the game. */
export const showFriendCardSubplaces = (signal: AbortSignal): void => {
	watch(
		"#friends-web-app li.avatar-card .avatar-status .game",
		(icon) => {
			const card = icon.closest<HTMLElement>("li.avatar-card")
			const userId = Number(card?.id)
			const labels = card?.querySelectorAll(".avatar-card-caption .avatar-card-label")
			const game = labels?.[labels.length - 1]

			if (!isId(userId) || !game) {
				return
			}

			void presenceOf(userId).then((found) => {
				if (found?.userPresenceType === IN_GAME && !signal.aborted) {
					void appendSubplace(game, found.placeId, found.rootPlaceId)
				}
			})
		},
		{ signal },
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

// Every list, as the subplace is worth seeing on anyone's.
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
