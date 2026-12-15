import { users } from "@/api/cache"
import { api, isApiError, orNull } from "@/api"
import type { ChatMessage, ChatPage } from "@/api/endpoints/chat"
import { delay } from "@/util"
import { html } from "@/dom/html"
import { clockFormat } from "@/util/clock"
import { injectScript } from "@/platform/messaging"
import { flag, key, pageEvent } from "@/platform/pageEvents"
import { on } from "@/dom/events"
import { req, find } from "@/dom/query"
import { observe } from "@/dom/watch"
import { dateFormat } from "@/util/date"
import { SECOND } from "@/util/time"
import { isRateLimited } from "@/api/http"
import type { UserId } from "@/api/ids"

interface History {
	messages: ChatMessage[]
	cursor: string | null
	done: boolean
	loading: Promise<void> | null
	/** How many messages the running load reads. A later search can raise it. */
	want: number
	/** The newest search's callback, run after each page so a reopened panel follows along. */
	notify: (() => void) | null
}

// Roblox's own chat shares the rate limit. A refusal waits this long before one retry.
const REFUSED_WAIT = 2000

const isRefused = (err: unknown) => isApiError(err) && isRateLimited(err.status)

const readPage = async (conversationId: string, cursor: string | null): Promise<ChatPage | null> => {
	const ask = () => api.chat.messages({ conversationId, cursor })
	const first = await ask().catch((err: unknown) => (isRefused(err) ? ("refused" as const) : null))

	if (first !== "refused") {
		return first
	}

	await delay(REFUSED_WAIT)
	return orNull(ask())
}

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
			const page = await readPage(conversationId, history.cursor)

			if (!page) {
				break
			}

			const { messages } = page
			history.messages.push(...messages)
			history.cursor = page.next || null
			history.done = !history.cursor || !messages.length
			history.notify?.()
		}
	})().finally(() => {
		history.loading = null
	})

	return history.loading
}

const names = new Map<number, string>()

const loadNames = async (userIds: UserId[]) => {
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

	if (row instanceof HTMLButtonElement) {
		row.type = "button"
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

const JUMP_TIMEOUT = 15 * SECOND
export const chatJumpDoneEvent = pageEvent("chatJumpDone", key(), key(), flag)
const jumps = new Map<string, (ok: boolean) => void>()
let listening = false

const jumpTo = (conversationId: string, messageId: string): Promise<boolean> =>
	new Promise((resolve) => {
		if (!listening) {
			listening = true
			injectScript.listen(chatJumpDoneEvent, (conversation, message, ok) => {
				jumps.get(`${conversation}:${message}`)?.(ok)
				jumps.delete(`${conversation}:${message}`)
			})
		}

		const key = `${conversationId}:${messageId}`
		const giveUp = setTimeout(() => {
			jumps.delete(key)
			resolve(false)
		}, JUMP_TIMEOUT)

		jumps.set(key, (ok) => {
			clearTimeout(giveUp)
			resolve(ok)
		})
		injectScript.call("chatJumpTo", conversationId, messageId)
	})

export const attachSearch = (shell: HTMLElement, button: HTMLButtonElement) => {
	const conversationId = () => shell.dataset["btrConversation"] ?? ""
	let panel: HTMLElement | null = null
	let headerWatch: AbortController | null = null

	// The panel slides out before it is removed. Opening again meanwhile makes a new panel.
	const close = () => {
		const closing = panel
		panel = null
		headerWatch?.abort()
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

		const header = find(shell, ".react-chat-dialog-header")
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

		const input = req(panel, "input")
		const clear = req(panel, "button.btr-chat-search-clear")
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
				? `Searching ${read} messages…`
				: `${found.length ? found.length.toLocaleString("en-US") : "No"} ${found.length === 1 ? "match" : "matches"}${reach ? ` · ${reach}` : ""}`

			const rows = found.slice(0, 200).map((message) => {
				const row = messageRow(message, query, "button")
				row.title = "Show in chat"
				on(row, "click", () => {
					close()
					void jumpTo(id, message.id).then((ok) => {
						if (!ok && button.isConnected) {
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
			panel.addEventListener(type, (ev) => {
				// Roblox's own shortcut for folding the chat.
				if (!(ev instanceof KeyboardEvent && ev.ctrlKey && ev.key === "/")) {
					ev.stopPropagation()
				}
			})
		}

		shell.append(panel)
		button.setAttribute("aria-pressed", "true")

		// The chat's details replace the header, and the panel would cover them.
		headerWatch = new AbortController()
		observe(shell, { childList: true }, () => !button.isConnected && close(), {
			signal: headerWatch.signal,
		})
		input.focus()
		render()

		// A jump that could not reach the message reopens here to show its context.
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
