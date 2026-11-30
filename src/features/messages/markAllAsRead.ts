import { api, isApiError } from "@/api"
import { defineFeature } from "@/runtime/define"
import { find } from "@/dom/query"
import { delay } from "@/util"
import type { MessagePage } from "@/api/endpoints/messages"

const BUTTON = ".btr-markAllAsReadInbox"
const LABEL = "Mark All As Read"
/** More than this in one request errors. */
const PER_READ_REQUEST = 20
const THREADS = 5
const PAGE_GAP = 500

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

/** Asked again until it gets through; null when Roblox answered but not as expected. */
const untilAnswered = <T>(ask: () => Promise<T>): Promise<T | null> =>
	ask().catch((err: unknown) =>
		isApiError(err) && (err.kind === "status" || err.kind === "invalid") ? null : untilAnswered(ask),
	)

class MarkAllAsReadAction {
	unreadMessagesTotal = 0
	unreadMessagesLeft = 0
	unreadMessageIds: number[] = []
	pagesToCheck: number[] = []
	totalPages = 0

	setButtonText(text: string) {
		const elem = find<HTMLElement>(document, BUTTON)

		if (elem) {
			setButtonLabel(elem, text)
		}
	}

	markAsRead(messageIds: number[]): Promise<unknown> {
		if (!messageIds.length) {
			return Promise.resolve(null)
		}

		// A blocked write would come back at once, forever.
		const tryFetch = (): Promise<unknown> =>
			api.account
				.markMessagesRead({ messageIds })
				.catch((err: unknown) => (isApiError(err) && err.kind === "blocked" ? null : tryFetch()))
		return tryFetch()
	}

	async loadPage(pageNum: number): Promise<MessagePage> {
		const json = await untilAnswered(() => api.messages.page({ pageNumber: pageNum }))

		if (!json) {
			throw new TypeError("Could not read the messages page")
		}

		for (const msg of json.collection) {
			if (!msg.isRead) {
				this.unreadMessageIds.push(msg.id)
				this.unreadMessagesLeft--
			}
		}

		this.setButtonText(
			`${this.totalPages - this.pagesToCheck.length}/${this.totalPages} (${this.unreadMessagesTotal - this.unreadMessagesLeft}/${this.unreadMessagesTotal})`,
		)

		return json
	}

	async initThread() {
		while (this.unreadMessagesLeft > 0 && this.pagesToCheck.length) {
			const page = this.pagesToCheck.shift()

			if (page === undefined) {
				break
			}

			await this.loadPage(page)

			if (this.unreadMessageIds.length >= PER_READ_REQUEST) {
				await this.markAsRead(this.unreadMessageIds.splice(0, PER_READ_REQUEST))
			}

			await delay(PAGE_GAP)
		}
	}

	async execute() {
		this.setButtonText("Processing...")

		this.unreadMessagesTotal = (await untilAnswered(() => api.messages.unreadCount())) ?? 0
		this.unreadMessagesLeft = this.unreadMessagesTotal

		const threads: Promise<void>[] = []

		if (this.unreadMessagesLeft > 0) {
			const pageData = await this.loadPage(0)
			this.totalPages = pageData.totalPages

			if (this.unreadMessagesLeft > 0) {
				for (let i = 1; i <= this.totalPages; i++) {
					this.pagesToCheck.push(i)
				}

				for (let i = 0; i < THREADS; i++) {
					threads.push(this.initThread())
				}
			}
		}

		await Promise.all(threads)

		while (this.unreadMessageIds.length) {
			await this.markAsRead(this.unreadMessageIds.splice(0, PER_READ_REQUEST))
		}

		this.setButtonText(LABEL)
	}
}

// Outlives the feature, so a page reset mid-run can't start a second one.
let running = false

const markAllAsRead = async () => {
	if (running) {
		return
	}

	running = true
	await new MarkAllAsReadAction().execute()
	running = false

	// A reload is the only way to make React's list show the read state just written.
	location.reload()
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
