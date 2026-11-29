import { watch } from "@/core/watch"
import { isId, isRecord } from "@/core/pageInput"
import { onRobloxResponse } from "@/feat/robloxResponses"
import { appendSubplace, subplaceLabel, subplaceName } from "@/feat/social/subplaceName"
import { getPresences, type RobloxPresence } from "@/rbx/requests"

// What Roblox's own pages asked about anyone, read as it arrives.
const seen = new Map<number, RobloxPresence>()
let listening = false

const listenForPresences = () => {
	if (listening) {
		return
	}

	listening = true
	onRobloxResponse(
		(url) => url.startsWith("https://presence.roblox.com/v1/presence/users"),
		(json) => {
			const list = isRecord(json) && Array.isArray(json.userPresences) ? json.userPresences : []

			for (const presence of list) {
				if (isRecord(presence) && isId(presence.userId)) {
					seen.set(presence.userId, presence as unknown as RobloxPresence)
				}
			}

			for (const [userId, resolvers] of waiting) {
				const presence = seen.get(userId)

				if (presence) {
					waiting.delete(userId)
					resolvers.forEach((resolve) => resolve(presence))
				}
			}
		},
	)
}

// Roblox asks soon after it draws someone, so a short wait saves a request of its own.
const REUSE_WAIT = 2500

const waiting = new Map<number, Array<(presence: RobloxPresence | null) => void>>()
let askTimer: ReturnType<typeof setTimeout> | null = null

// Whoever Roblox didn't ask about is asked for together.
const askForRest = async () => {
	askTimer = null
	const asked = new Map(waiting)
	waiting.clear()

	const found = new Map(
		(await getPresences([...asked.keys()])).map((presence) => [presence.userId, presence]),
	)

	for (const [userId, resolvers] of asked) {
		const presence = found.get(userId) ?? null

		if (presence) {
			seen.set(userId, presence)
		}

		resolvers.forEach((resolve) => resolve(presence))
	}
}

const presenceOf = (userId: number): Promise<RobloxPresence | null> => {
	listenForPresences()

	const now = seen.get(userId)

	if (now) {
		return Promise.resolve(now)
	}

	return new Promise((resolve) => {
		waiting.set(userId, [...(waiting.get(userId) ?? []), resolve])
		askTimer ??= setTimeout(askForRest, REUSE_WAIT)
	})
}

const IN_GAME = 2

/** The card under someone's name on their profile, in either layout. */
export const showProfileSubplace = (userId: number, signal: AbortSignal): void => {
	watch(
		"a.currently-playing-card",
		async (card) => {
			const presence = await presenceOf(userId)
			const column = card.querySelector(":scope > .flex-col")

			if (signal.aborted || !column || presence?.userPresenceType !== IN_GAME) {
				return
			}

			const name = await subplaceName(presence.placeId, presence.rootPlaceId)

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
export const showFriendCardSubplaces = (): void => {
	listenForPresences()

	watch("#friends-web-app li.avatar-card .avatar-status .game", (icon) => {
		const card = icon.closest<HTMLElement>("li.avatar-card")
		const userId = Number(card?.id)
		const labels = card?.querySelectorAll(".avatar-card-caption .avatar-card-label")
		const game = labels?.[labels.length - 1]

		if (!isId(userId) || !game) {
			return
		}

		void presenceOf(userId).then((presence) => {
			if (presence?.userPresenceType === IN_GAME) {
				void appendSubplace(game, presence.placeId, presence.rootPlaceId)
			}
		})
	})
}
