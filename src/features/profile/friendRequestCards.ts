import { defineFeature } from "@/runtime/define"
import { observe, watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { friendsViewer } from "@/features/profile/viewer"
import { clockFormat } from "@/util/clock"
import { findRequest, listenForRequests } from "@/features/profile/friendRequests"
import { requestOriginText, sentText, type FriendRequest } from "@/features/profile/friendRequestFacts"
import { dateFormat } from "@/util/date"

const LABELS = ".btr-request-info"

const isMutuals = (footer: Element) => !!footer.querySelector(".mutual-friends-tooltip-label")

/** Roblox names the experience a request came from itself; that beats ours. */
const hasOwnFooter = (caption: Element) => {
	let found = false

	// forEach, as Firefox content scripts can't iterate the page's lists.
	caption.querySelectorAll(":scope > .avatar-card-footer").forEach((footer) => {
		found ||= !isMutuals(footer) && !!footer.textContent?.trim()
	})

	return found
}

/** Our lines go after Roblox's own, never inside them, so its re-renders don't trip over them. */
export const labelRequestCard = (card: Element, request: FriendRequest, now = Date.now()): void => {
	const caption = card.querySelector(".avatar-card-caption")
	const lines = caption?.querySelector(":scope > span")

	if (!caption || !lines) {
		return
	}

	caption.querySelectorAll(LABELS).forEach((label) => label.remove())

	const origin = hasOwnFooter(caption) ? null : requestOriginText(request.origin)
	const parts = [request.sentAt === null ? null : sentText(request.sentAt, now), origin].filter(
		(part) => part !== null,
	)
	const title = [
		request.sentAt === null
			? null
			: dateFormat(new Date(request.sentAt), `MMM D, YYYY, ${clockFormat()}`),
		origin,
	]
		.filter((part) => part !== null)
		.join(" · ")

	// One line fits beside a footer and two without, so the card keeps Roblox's height.
	const roomy = !caption.querySelector(":scope > .avatar-card-footer")

	for (const text of roomy ? parts : [parts.join(" · ")]) {
		if (text) {
			lines.append(
				html`<div class="avatar-card-label text-overflow btr-request-info" title="${title}">
					${text}
				</div>`,
			)
		}
	}
}

/** Only the Requests tab has Ignore all in its header; the other tabs share the same cards. */
const onRequestsTab = (card: Element) =>
	!!card.closest(".friends-content")?.querySelector(".request-tab-header")

export const initRequestCards = (signal: AbortSignal): void => {
	listenForRequests()

	watch(
		"#friends-web-app .friends-content li.avatar-card:not(.btr-request-card)",
		async (card) => {
			const userId = Number(card.id)

			if (!Number.isSafeInteger(userId) || userId <= 0 || !onRequestsTab(card)) {
				return
			}

			const request = await findRequest(userId)
			const caption = card.querySelector(".avatar-card-caption")

			if (!request || !caption || !card.isConnected || Number(card.id) !== userId) {
				return
			}

			labelRequestCard(card, request)

			// Roblox adds the experience a request came from once it has its name.
			const stop = observe(
				caption,
				{ childList: true },
				() => {
					if (Number(card.id) === userId && card.isConnected) {
						labelRequestCard(card, request)
					} else {
						stop()
					}
				},
				{ signal },
			)
		},
		{ signal },
	)
}

export const friendRequestCardsFeature = defineFeature({
	id: "friendRequestCards",
	settings: "profile.friendRequestDetails",
	pages: "friends",
	live: false,
	async run(ctx) {
		if ((await friendsViewer(ctx))?.own) {
			initRequestCards(ctx.signal)
		}
	},
})
