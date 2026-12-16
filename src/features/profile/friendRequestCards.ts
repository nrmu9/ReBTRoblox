import { defineFeature } from "@/runtime/define"
import { observe, watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { friendsViewer } from "@/features/profile/viewer"
import { clockFormat } from "@/util/clock"
import { findRequest, listenForRequests } from "@/features/profile/friendRequests"
import { requestOriginText, sentText, type FriendRequest } from "@/features/profile/friendRequestFacts"
import { dateFormat } from "@/util/date"
import { toUserId } from "@/api/ids"

const LABELS = ".btr-request-info"

const isMutuals = (footer: Element) => !!footer.querySelector(".mutual-friends-tooltip-label")

/** Roblox names the experience a request came from itself. That beats ours. */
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

	// A line each, so neither is cut short. The card has room for both beside a footer.
	for (const text of parts) {
		if (text) {
			lines.append(
				html`<div class="avatar-card-label text-overflow btr-request-info" title="${title}">
					${text}
				</div>`,
			)
		}
	}
}

/** Only the Requests tab has Ignore all in its header. The other tabs share the same cards. */
const onRequestsTab = (card: Element) =>
	!!card.closest(".friends-content")?.querySelector(".request-tab-header")

/** Drops the lines a recycled card had and labels it for whoever it shows now. */
const label = async (card: Element) => {
	card.querySelector(".avatar-card-caption")
		?.querySelectorAll(LABELS)
		.forEach((line) => line.remove())

	const userId = toUserId(Number(card.id))

	if (!Number.isSafeInteger(userId) || userId <= 0) {
		return
	}

	const request = await findRequest(userId)

	if (request && card.isConnected && Number(card.id) === userId) {
		labelRequestCard(card, request)
	}
}

export const initRequestCards = (signal: AbortSignal): void => {
	listenForRequests()

	watch(
		"#friends-web-app .friends-content li.avatar-card:not(.btr-request-card)",
		(card) => {
			if (!onRequestsTab(card)) {
				return
			}

			void label(card)

			// Roblox keeps its cards from page to page and only changes whose they are.
			const stopId = observe(
				card,
				{ attributes: true, attributeFilter: ["id"] },
				() => (card.isConnected ? void label(card) : stopId()),
				{ signal },
			)

			// Roblox adds the experience a request came from once it has its name.
			const caption = card.querySelector(".avatar-card-caption")
			if (caption) {
				const stop = observe(
					caption,
					{ childList: true },
					() => (card.isConnected ? void label(card) : stop()),
					{ signal },
				)
			}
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
