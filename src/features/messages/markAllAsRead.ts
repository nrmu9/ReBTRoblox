import { api } from "@/api"
import { defineFeature } from "@/runtime/define"
import { find } from "@/dom/query"
import { toast } from "@/ui/toast"
import { markAllUnread } from "@/features/messages/markAll"

const BUTTON = ".btr-markAllAsReadInbox"
const LABEL = "Mark All As Read"

const STOPPED = {
	rateLimit: "Roblox asked to slow down.",
	challenge: "Roblox asked for a verification first.",
	cancelled: "Writes are blocked right now.",
} as const

/** The label is nested a couple of levels down, so write to the node holding the text. */
export const setButtonLabel = (button: HTMLElement, text: string) => {
	let target: HTMLElement = button

	while (target.children.length === 1) {
		const child = target.children[0]
		if (!(child instanceof HTMLElement) || !child.textContent?.trim()) {
			break
		}
		target = child
	}

	target.textContent = text
}

const setButtonText = (text: string) => {
	const elem = find<HTMLElement>(document, BUTTON)

	if (elem) {
		setButtonLabel(elem, text)
	}
}

// Outlives the feature, so a page reset mid-run can't start a second one.
let running = false

const markAllAsRead = async () => {
	if (running) {
		return
	}

	running = true
	setButtonText("Processing…")

	try {
		const result = await markAllUnread({
			unreadCount: () => api.messages.unreadCount(),
			page: (pageNumber) => api.messages.page({ pageNumber }),
			markRead: (messageIds) => api.account.markMessagesRead({ messageIds }),
			progress: setButtonText,
		})

		if (!result.stoppedBy && !result.failed) {
			// A reload is the only way to make React's list show the read state just written.
			location.reload()
			return
		}

		const why = result.stoppedBy ? ` ${STOPPED[result.stoppedBy]}` : ""
		toast({ text: `Some messages weren't marked as read.${why}`, tone: "alert" })
	} catch {
		toast({ text: "Couldn't read your messages. Try again in a moment.", tone: "alert" })
	} finally {
		running = false
		setButtonText(LABEL)
	}
}

/** Roblox only marks the current page as read; this marks every page. */
const addButton = (bar: HTMLElement) => {
	// The clone carries no React fiber, so the click handler below is its only listener.
	const native = find<HTMLButtonElement>(bar, "button")

	if (!native || find(bar, BUTTON)) {
		return
	}

	const button = native.cloneNode(true) as HTMLButtonElement
	button.classList.add(BUTTON.slice(1))
	button.removeAttribute("disabled")
	setButtonLabel(button, LABEL)

	bar.append(button)
}

export const markAllAsReadFeature = defineFeature({
	id: "markAllAsRead",
	settings: ["messages.enabled", "messages.markAllAsRead"],
	pages: "messages",
	run(ctx) {
		ctx.on(document, "click", (ev) => {
			if (ev.target instanceof Element && ev.target.closest(BUTTON)) {
				void markAllAsRead()
			}
		})

		ctx.watch<HTMLElement>(".private-message-action-buttons", addButton)
		ctx.signal.addEventListener(
			"abort",
			() => document.querySelectorAll(BUTTON).forEach((x) => x.remove()),
			{
				once: true,
			},
		)
	},
})
