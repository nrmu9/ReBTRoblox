import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { friendsViewer } from "@/features/profile/viewer"
import { html } from "@/dom/html"
import type { ProfileFact } from "@/features/profile/profileFacts"
import { ownFriends } from "@/api/cache"
import { getFriendInsights } from "@/features/profile/social"
import { friendOrigin, type FriendInsight } from "@/features/profile/socialFacts"
import { clockFormat } from "@/util/clock"
import { dateFormat } from "@/util/date"

/** Cards that turn up together are asked about together, one request a page. */
const GATHER_FOR = 50

const sinceTitle = (insight: FriendInsight) =>
	insight.since
		? `Friends since ${dateFormat(new Date(insight.since), `MMM D, YYYY, ${clockFormat()}`)}`
		: ""

export const friendedFromFact = async (me: number, userId: number): Promise<ProfileFact | null> => {
	if (!(await ownFriends.ids(me))?.includes(userId)) {
		return null
	}

	const insight = await getFriendInsights([userId]).get(userId)
	const origin = friendOrigin(insight?.origin ?? null)

	return insight && origin ? { icon: origin.icon, text: origin.text, title: sinceTitle(insight) } : null
}

export const initFriendedFromCards = async (me: number, signal: AbortSignal): Promise<void> => {
	const friends = new Set(await ownFriends.ids(me))

	if (!friends.size || signal.aborted) {
		return
	}

	let waiting = new Map<number, Element>()
	let timer: ReturnType<typeof setTimeout> | undefined

	const label = async (cards: Map<number, Element>) => {
		const insights = getFriendInsights([...cards.keys()])

		for (const [userId, card] of cards) {
			const insight = await insights.get(userId)
			const origin = friendOrigin(insight?.origin ?? null)
			const caption = card.querySelector(".avatar-card-caption > span")

			if (!insight || !origin || !caption || caption.querySelector(".btr-friended-from")) {
				continue
			}

			caption.append(
				html`<div
					class="avatar-card-label text-overflow btr-friended-from"
					title="${sinceTitle(insight)}"
				>
					${origin.text}
				</div>`,
			)
		}
	}

	// Each card is its friend's: Roblox gives it their id.
	watch(
		"#friends-web-app li.avatar-card",
		(card) => {
			const userId = Number(card.id)

			if (!friends.has(userId)) {
				return
			}

			waiting.set(userId, card)
			clearTimeout(timer)
			timer = setTimeout(() => {
				const cards = waiting
				waiting = new Map()
				void label(cards)
			}, GATHER_FOR)
		},
		{ signal },
	)

	signal.addEventListener("abort", () => clearTimeout(timer), { once: true })
}

export const friendedFromCardsFeature = defineFeature({
	id: "friendedFromCards",
	settings: "profile.friendedFrom",
	pages: "friends",
	live: false,
	async run(ctx) {
		const viewer = await friendsViewer(ctx)

		if (viewer?.own) {
			await initFriendedFromCards(viewer.me, ctx.signal)
		}
	},
})
