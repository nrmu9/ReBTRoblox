import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { users } from "@/api/cache"
import { isKey } from "@/platform/pageInput"
import { field, isRecord, listOf, str } from "@/api/check"
import { robloxFetch } from "@/api/request"
import { delay } from "@/util"
import { html } from "@/dom/html"
import { clockFormat } from "@/util/clock"
import { injectScript } from "@/platform/messaging"
import { on } from "@/dom/events"
import { req, find } from "@/dom/query"
import { dateFormat } from "@/util/date"

interface ChatMessage {
	id: string
	content: string | null
	sender_user_id: number
	created_at: string
	type: string
	is_deleted?: boolean
}

const readMessage = (item: unknown): ChatMessage | null =>
	isRecord(item)
		? {
				id: String(item["id"]),
				content: typeof item["content"] === "string" ? item["content"] : null,
				sender_user_id: Number(item["sender_user_id"]),
				created_at: String(item["created_at"]),
				type: String(item["type"]),
				is_deleted: item["is_deleted"] === true,
			}
		: null

interface History {
	messages: ChatMessage[]
	cursor: string | null
	done: boolean
	loading: Promise<void> | null
	/** Messages the running load reads up to; a later search can raise it. */
	want: number
	/** Told of each page read: the newest search, so a reopened panel follows along. */
	notify: (() => void) | null
}

const API = "https://apis.roblox.com/platform-chat-api/v1/get-conversation-messages"

// How many messages one search reads before asking to go further.
const BATCH = 1000

const histories = new Map<string, History>()

const historyOf = (conversationId: string): History => {
	let history = histories.get(conversationId)

	if (!history) {
		history = { messages: [], cursor: null, done: false, loading: null, want: 0, notify: null }
		histories.set(conversationId, history)
	}

	return history
}

const loadMore = (conversationId: string, upTo: number, onPage: () => void): Promise<void> => {
	const history = historyOf(conversationId)

	history.want = Math.max(history.want, upTo)
	history.notify = onPage

	history.loading ??= (async () => {
		while (!history.done && history.messages.length < history.want) {
			const url = `${API}?conversation_id=${encodeURIComponent(conversationId)}${
				history.cursor ? `&cursor=${encodeURIComponent(history.cursor)}` : ""
			}`
			const ask = () => robloxFetch({ url, credentials: "include", retries: 0 }).catch(() => null)
			let res = await ask()

			// Roblox's own requests share the limit, so a refusal waits a little.
			if (res?.status === 429) {
				await delay(2000)
				res = await ask()
			}

			const json: unknown = res?.ok ? await res.json().catch(() => null) : null
			const messages = listOf(json, "messages", readMessage)

			if (!messages) {
				break
			}

			history.messages.push(...messages)
			history.cursor = str(field(json, "next_cursor")) || null
			history.done = !history.cursor || !messages.length
			history.notify?.()
		}
	})().finally(() => {
		history.loading = null
	})

	return history.loading
}

const names = new Map<number, string>()

const loadNames = async (userIds: number[]) => {
	for (const user of await users.list(userIds.filter((id) => !names.has(id)))) {
		names.set(user.id, user.displayName || user.name)
	}
}

const whenSent = (iso: string) => {
	const date = new Date(iso)
	const now = new Date()

	if (date.toDateString() === now.toDateString()) {
		return dateFormat(date, clockFormat())
	}

	return dateFormat(date, date.getFullYear() === now.getFullYear() ? "MMM D" : "MMM D, YYYY")
}

/** Built as nodes so nothing in the text is read as markup. */
const highlighted = (text: string, query: string) => {
	const fragment = document.createDocumentFragment()
	const lower = text.toLowerCase()
	let from = 0

	if (!query) {
		fragment.append(text)
		return fragment
	}

	for (let at = lower.indexOf(query); at !== -1; at = lower.indexOf(query, from)) {
		fragment.append(text.slice(from, at))
		const mark = document.createElement("mark")
		mark.className = "btr-chat-search-match"
		mark.textContent = text.slice(at, at + query.length)
		fragment.append(mark)
		from = at + query.length
	}

	fragment.append(text.slice(from))
	return fragment
}

type Searchable = ChatMessage & { content: string }

const searchable = (message: ChatMessage): message is Searchable =>
	message.type === "user" && !message.is_deleted && typeof message.content === "string"

const messageRow = (message: Searchable, query: string, tag: "button" | "div") => {
	const row: HTMLElement = document.createElement(tag)
	row.className = "btr-chat-search-row"

	if (tag === "button") {
		;(row as HTMLButtonElement).type = "button"
	}

	row.append(
		html`<span class="btr-chat-search-meta">
			<span class="text-caption-medium content-emphasis text-truncate-end"></span>
			<span class="text-caption-medium content-muted">${whenSent(message.created_at)}</span>
		</span>`,
		html`<span class="btr-chat-search-text text-body-small content-default"></span>`,
	)

	req(row, ".content-emphasis").textContent = names.get(message.sender_user_id) ?? "Someone"
	req(row, ".btr-chat-search-text").append(highlighted(message.content, query))
	return row
}

const jumps = new Map<string, (ok: boolean) => void>()
let listening = false

const jumpTo = (conversationId: string, messageId: string): Promise<boolean> =>
	new Promise((resolve) => {
		if (!listening) {
			listening = true
			injectScript.listen("chatJumpDone", (conversation, message, ok) => {
				if (isKey(conversation) && isKey(message)) {
					jumps.get(`${conversation}:${message}`)?.(ok === true)
					jumps.delete(`${conversation}:${message}`)
				}
			})
		}

		jumps.set(`${conversationId}:${messageId}`, resolve)
		injectScript.call("chatJumpTo", conversationId, messageId)
	})

const attachSearch = (shell: HTMLElement, button: HTMLButtonElement) => {
	const conversationId = () => shell.dataset["btrConversation"] ?? ""
	let panel: HTMLElement | null = null

	// Slides out, then goes; another open in the meantime gets a panel of its own.
	const close = () => {
		const closing = panel
		panel = null
		button.setAttribute("aria-pressed", "false")

		if (!closing) {
			return
		}

		// A hidden page draws no animation to wait for.
		if (document.visibilityState === "hidden") {
			closing.remove()
			return
		}

		closing.setAttribute("data-closing", "")
		const remove = () => closing.remove()
		closing.addEventListener("animationend", remove, { once: true })
		setTimeout(remove, 250)
	}

	const open = (shown?: { message: ChatMessage; query: string }) => {
		const id = conversationId()
		if (!id) {
			return
		}

		const header = find<HTMLElement>(shell, ".react-chat-dialog-header")
		shell.style.position = "relative"

		panel = html`<div class="btr-chat-search bg-surface-100" role="search">
			<div class="btr-chat-search-bar">
				<span class="icon icon-regular-magnifying-glass content-muted" aria-hidden="true"></span>
				<input
					type="search"
					class="foundation-web-input outline-none content-emphasis placeholder:content-muted bg-none stroke-standard stroke-contrast-alpha focus-within:stroke-system-emphasis text-body-small"
					placeholder="Search this chat"
					aria-label="Search this chat"
					spellcheck="false"
					autocomplete="off"
				/>
				<button type="button" class="btr-chat-search-clear content-muted" aria-label="Clear" hidden>
					<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
						<path
							d="M6 6l12 12M18 6L6 18"
							stroke="currentColor"
							stroke-width="2.5"
							stroke-linecap="round"
						/>
					</svg>
				</button>
			</div>
			<div class="btr-chat-search-status text-caption-medium content-muted" aria-live="polite"></div>
			<div class="btr-chat-search-results"></div>
		</div>`

		panel.style.top = `${header?.offsetHeight ?? 56}px`

		const input = req<HTMLInputElement>(panel, "input")
		const clear = req<HTMLButtonElement>(panel, ".btr-chat-search-clear")
		const status = req(panel, ".btr-chat-search-status")
		const results = req(panel, ".btr-chat-search-results")
		const history = historyOf(id)
		let limit = BATCH
		let timer: ReturnType<typeof setTimeout> | undefined

		const showContext = (message: ChatMessage, query: string) => {
			const index = history.messages.indexOf(message)
			// Newest first in the history, oldest first on screen.
			const around = history.messages.slice(Math.max(0, index - 4), index + 5).toReversed()

			const back = html<HTMLButtonElement>`<button
				type="button"
				class="btr-chat-search-back text-caption-medium"
			>
				Back to results
			</button>`
			on(back, "click", render)

			const list = html`<div class="btr-chat-search-context"></div>`

			for (const other of around.filter(searchable)) {
				const row = messageRow(other, other === message ? query : "", "div")
				row.classList.toggle("btr-chat-search-focus", other === message)
				list.append(row)
			}

			results.replaceChildren(back, list)
			back.focus()
		}

		const render = () => {
			const query = input.value.trim().toLowerCase()

			if (query.length < 2) {
				results.replaceChildren()
				status.textContent = history.messages.length
					? `${history.messages.length.toLocaleString("en-US")} messages ready to search`
					: "Type at least 2 letters"
				return
			}

			const found = history.messages.filter(
				(message): message is Searchable =>
					searchable(message) && message.content.toLowerCase().includes(query),
			)
			const oldest = history.messages.at(-1)
			const reach = history.done
				? "whole chat"
				: oldest
					? `back to ${dateFormat(new Date(oldest.created_at), "MMM YYYY")}`
					: ""
			const read = history.messages.length.toLocaleString("en-US")

			status.textContent = history.loading
				? `Searching ${read} messages...`
				: `${found.length ? found.length.toLocaleString("en-US") : "No"} ${found.length === 1 ? "match" : "matches"}${reach ? ` · ${reach}` : ""}`

			const rows = found.slice(0, 200).map((message) => {
				const row = messageRow(message, query, "button")
				row.title = "Show in chat"
				on(row, "click", () => {
					close()
					void jumpTo(id, message.id).then((ok) => {
						if (!ok) {
							open({ message, query })
						}
					})
				})
				return row
			})

			results.replaceChildren(...rows)

			if (!history.done && !history.loading) {
				const more = html<HTMLButtonElement>`<button
					type="button"
					class="btr-chat-search-more text-caption-medium"
				>
					Search older messages
				</button>`
				on(more, "click", () => {
					limit = history.messages.length + BATCH
					search()
				})
				results.append(more)
			}

			void loadNames(found.slice(0, 200).map((message) => message.sender_user_id)).then(() => {
				for (const [i, row] of rows.entries()) {
					const message = found[i]
					req(row, ".content-emphasis").textContent =
						(message && names.get(message.sender_user_id)) ?? "Someone"
				}
			})
		}

		const search = () => {
			render()

			if (input.value.trim().length >= 2) {
				void loadMore(id, limit, render).then(render)
			}
		}

		on(input, "input", () => {
			clearTimeout(timer)
			timer = setTimeout(search, 250)
			clear.hidden = !input.value
		})

		on(clear, "click", () => {
			input.value = ""
			clear.hidden = true
			render()
			input.focus()
		})

		on(input, "keydown", (ev: KeyboardEvent) => {
			if (ev.key === "Escape") {
				ev.preventDefault()
				close()
				button.focus()
			}
		})

		// Keys and clicks stay here rather than reaching the chat around it.
		for (const type of ["click", "pointerdown", "keydown", "keyup", "keypress"]) {
			panel.addEventListener(type, (ev) => ev.stopPropagation())
		}

		shell.append(panel)
		button.setAttribute("aria-pressed", "true")
		input.focus()
		render()

		// Back from a jump that could not reach the message: its context instead.
		if (shown) {
			input.value = shown.query
			clear.hidden = false
			showContext(shown.message, shown.query)
		}

		// The newest messages are read straight away, so a search starts with some.
		void loadMore(id, 100, render).then(render)
	}

	on(button, "click", (ev: MouseEvent) => {
		// The header itself folds the chat on a click.
		ev.preventDefault()
		ev.stopPropagation()

		if (panel) {
			close()
		} else {
			open()
		}
	})
}

export const startChatSearch = (): void => {
	watch<HTMLElement>(".react-chat-dialog-header-actions", (actions) => {
		const shell = actions.closest<HTMLElement>(".react-chat-dialog-shell")
		const template = find<HTMLButtonElement>(actions, "button")

		if (!shell || !template || find(actions, ".btr-chat-search-button")) {
			return
		}

		const button = html<HTMLButtonElement>`<button
			type="button"
			aria-label="Search messages"
			aria-pressed="false"
		>
			<div aria-hidden="true" data-testid="foundation-web-state-layer"></div>
			<span class="icon icon-regular-magnifying-glass size-500 content-emphasis"></span>
		</button>`

		button.className = `${template.className} btr-chat-search-button`
		button.title = "Search messages"
		req(button, "div").className = find(template, "div")?.className ?? ""

		actions.prepend(button)
		attachSearch(shell, button)
	})
}

export const chatSearchFeature = defineFeature({
	id: "chatSearch",
	settings: "general.chatSearch",
	pages: "www",
	live: false,
	run({ settings }) {
		if (!settings.get("general.hideChat")) {
			injectScript.call("chatConversationIds")
			startChatSearch()
		}
	},
})
