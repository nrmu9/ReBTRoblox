import type { InjectedTable } from "@/pageWorld/functions"
import { settings } from "@/pageWorld/state"
import { isObjectLike, onSet, hijackFunction } from "@/pageWorld/hooks"
import { reactHook } from "@/pageWorld/react"
import { contentScript } from "@/pageWorld/messaging"
import { shareChatRequests } from "@/pageWorld/chatRequests"
import { pageValue, setPageValue } from "@/pageWorld/localValues"
import { fiberOf, fields, type Fiber } from "@/pageWorld/types"
import { toArray } from "@/dom/query"
import { MINUTE, SECOND } from "@/util/time"
import { getUnknown } from "@/util/unknown"
import { parseRetryAfter } from "@/api/http"
import { shapeChanged } from "@/pageWorld/shape"

interface LoadingList {
	onLoadMore: () => unknown
	hasNextPage?: unknown
}

const isLoadingList = (
	props: Record<string, unknown> | null | undefined,
): props is Record<string, unknown> & LoadingList => typeof props?.["onLoadMore"] === "function"

interface RobuxProps {
	isGetCurrencyCallDone: unknown
	isExperimentCallDone: unknown
	robuxAmount: unknown
}

/** A chat conversation as the chat's components hold it. */
interface Conversation {
	id: string
	preview?: unknown
}

/** The chat's react-query client and queries, as far as these read them. */
interface ChatQuery {
	queryKey: unknown
	state: {
		data?: { messages?: unknown; next_cursor?: unknown }
		status: string
		fetchStatus: string
		error: unknown
		dataUpdatedAt: number
	}
}

interface QueryClient {
	invalidateQueries(filters: { predicate: (query: ChatQuery) => boolean }, options: object): unknown
	isMutating?(): number
	getQueryCache?(): { findAll(filters: { predicate: (query: ChatQuery) => boolean }): ChatQuery[] }
}

/** Observes the chat's root once it exists. The whole page only until then. */
const observeChat = (init: MutationObserverInit, onChange: (root: Element) => void) => {
	let watched: Element | null = null

	const inner = new MutationObserver(() => {
		if (watched && !watched.isConnected) {
			inner.disconnect()
			watched = null
			outer.observe(document, { childList: true, subtree: true })
			return
		}

		if (watched) {
			onChange(watched)
		}
	})

	const find = () => {
		const root = document.querySelector(".react-chat-root")

		if (!root || root === watched) {
			return
		}

		watched = root
		outer.disconnect()
		inner.observe(root, init)
		onChange(root)
	}

	const outer = new MutationObserver(find)
	outer.observe(document, { childList: true, subtree: true })
	find()
}

export const navigationFunctions = {
	cacheRobuxAmount: () => {
		reactHook.hijackConstructor<RobuxProps>(
			(props) =>
				"isGetCurrencyCallDone" in props && "isExperimentCallDone" in props && "robuxAmount" in props,
			(target, thisArg, args) => {
				try {
					const props = args[0]

					if (props.isGetCurrencyCallDone && props.isExperimentCallDone) {
						if (
							typeof props.robuxAmount === "number" &&
							Number.isSafeInteger(props.robuxAmount)
						) {
							setPageValue("cachedRobux", props.robuxAmount)
						}
					} else if (reactHook.canChangeProps()) {
						// Not on Next.js: the server sent the loading state. Anything else breaks hydration.
						const cachedRobux = pageValue("cachedRobux")

						if (cachedRobux !== null) {
							props.isExperimentCallDone = true
							props.isGetCurrencyCallDone = true
							props.robuxAmount = cachedRobux
						}
					}
				} catch {}

				return target.apply(thisArg, args)
			},
		)
	},
	higherRobuxPrecision: () => {
		onSet(window, "CoreUtilities", (CoreUtilities) => {
			const abbreviateNumber = getUnknown(CoreUtilities, "abbreviateNumber")

			if (!isObjectLike(abbreviateNumber)) {
				return
			}

			hijackFunction(abbreviateNumber, "getTruncValue", (target, thisArg, args) => {
				// Only the robux badge passes a lone value. Settings may not have arrived yet.
				if (args.length === 1 && settings.general?.higherRobuxPrecision !== false) {
					try {
						return target.apply(thisArg, [args[0], 100_000, null, 2])
					} catch (ex) {
						console.error(ex)
					}
				}

				return target.apply(thisArg, args)
			})
		})
	},
	fastsearchFollowPlayer: (userId: number) => {
		Roblox.GameLauncher.followPlayerIntoGame(userId)
	},
	fastsearch: () => {
		// React 19 rewrites the inner HTML whenever this is a new object, wiping the rows.
		const emptyHtml = { __html: "" }

		reactHook.inject("#navbar-universal-search, .navbar-search", (elem) => {
			elem.find("ul")?.prepend(
				reactHook.createElement("div", {
					id: "btr-fastsearch-container",
					dangerouslySetInnerHTML: emptyHtml,
				}),
			)
		})
	},
	voiceStatus: () => {
		reactHook.inject("ul.navbar-right", (elem) => {
			const placeholder = () =>
				reactHook.createElement("div", {
					id: "btr-placeholder-voice",
					style: { display: "none" },
					dangerouslySetInnerHTML: { __html: "" },
				})

			// Between search and the bell. Falling back to robux only loses the placement.
			const search = elem.find((x) => "toggleUniverseSearch" in x.props)

			if (search) {
				search.after(placeholder())
			} else {
				elem.find((x) => "robuxAmount" in x.props)?.before(placeholder())
			}
		})
	},
	// Only react knows each chat window's conversation, so chat search needs it marked.
	chatConversationIds: () => {
		const conversationOf = (node: Element): string | null => {
			let fiber = fiberOf(node)

			for (let depth = 0; fiber && depth < 40; depth++) {
				const id = fields(fiber.memoizedProps?.["conversation"])?.["id"]
				if (typeof id === "string") {
					return id
				}
				fiber = fiber.return
			}

			return null
		}

		observeChat({ childList: true, subtree: true }, (root) => {
			for (const shell of root.querySelectorAll<HTMLElement>(
				".react-chat-dialog-shell:not([data-btr-conversation])",
			)) {
				const id = conversationOf(shell)
				if (id) {
					shell.dataset["btrConversation"] = id
				}
			}
		})
	},
	chatJumpTo: (conversationId: string, messageId: string) => {
		const done = (ok: boolean) => contentScript.send("chatJumpDone", conversationId, messageId, ok)
		const shell = document.querySelector<HTMLElement>(
			`.react-chat-dialog-shell[data-btr-conversation="${CSS.escape(conversationId)}"]`,
		)
		const scroll = shell?.querySelector<HTMLElement>(".react-chat-dialog-scroll")

		if (!shell || !scroll) {
			done(false)
			return
		}

		const find = () =>
			toArray(shell.querySelectorAll<HTMLElement>(".react-chat-message-bubble")).find((bubble) => {
				let fiber = fiberOf(bubble)

				for (let depth = 0; fiber && depth < 10; depth++) {
					const id = fields(fiber.memoizedProps?.["message"])?.["id"]
					if (id) {
						return id === messageId
					}
					fiber = fiber.return
				}

				return false
			})

		const count = () => shell.querySelectorAll(".react-chat-message-bubble").length

		// The fiber's alternate holds a stale loader too. The one not yet used is current.
		const used = new Set<() => void>()

		const list = () => {
			// Looked up each time, as loading can remount the list.
			let fiber: Fiber | null = fiberOf(shell.querySelector(".react-chat-dialog-scroll") ?? scroll)

			while (fiber && !fiber.memoizedProps?.["onLoadMore"]) {
				fiber = fiber.return
			}

			const copies = [fiber?.memoizedProps, fiber?.alternate?.memoizedProps].filter(isLoadingList)

			return copies.find((props) => !used.has(props.onLoadMore))
		}

		// Not a timer: hidden tabs hold timers back for up to a minute.
		const nextTask = (fn: () => void) => {
			const channel = new MessageChannel()
			channel.port1.onmessage = () => fn()
			channel.port2.postMessage(null)
		}

		// Each load adds 20 older messages.
		let pagesLeft = 100

		const step = () => {
			const bubble = find()

			if (bubble) {
				// A hidden page draws no smooth scroll, so it goes straight there.
				bubble.scrollIntoView({
					block: "center",
					behavior: document.visibilityState === "visible" ? "smooth" : "auto",
				})
				bubble.animate(
					[
						{ boxShadow: "0 0 0 2px var(--color-system-emphasis, #335fff)" },
						{ boxShadow: "0 0 0 2px var(--color-system-emphasis, #335fff)", offset: 0.6 },
						{ boxShadow: "0 0 0 2px transparent" },
					],
					{ duration: 1800, easing: "ease-out" },
				)
				done(true)
				return
			}

			const props = list()

			if (pagesLeft-- <= 0 || !shell.isConnected || !props?.onLoadMore || !props.hasNextPage) {
				done(false)
				return
			}

			const before = count()

			// The chat only takes a new load request in the task after showing the last page.
			const observer = new MutationObserver(() => {
				if (count() > before) {
					observer.disconnect()
					clearTimeout(timer)
					nextTask(step)
				}
			})
			const timer = setTimeout(() => {
				observer.disconnect()
				done(false)
			}, 5000)

			observer.observe(shell, { childList: true, subtree: true })
			used.add(props.onLoadMore)
			props.onLoadMore()
		}

		step()
	},
	// Roblox never invalidates an open chat's messages query when a message arrives.
	fixChatMessages: () => {
		// Before the chat asks for anything, so its first asks are shared too.
		shareChatRequests()

		const SHELL = ".react-chat-dialog-shell"
		const ROW = "button.react-chat-row"
		const seen = new Map<string, string>()

		const propAbove = (node: Element, name: string, test?: (value: unknown) => boolean): unknown => {
			let fiber = fiberOf(node)

			for (let depth = 0; fiber && depth < 40; depth++) {
				const value = fiber.memoizedProps?.[name]

				if (value && (!test || test(value))) {
					return value
				}

				fiber = fiber.return
			}

			return null
		}

		const conversationOf = (node: Element) =>
			propAbove(node, "conversation", (c) => !!fields(c)?.["id"]) as Conversation | null

		const clientOf = (node: Element) =>
			propAbove(node, "client", (c) => !!fields(c)?.["invalidateQueries"]) as QueryClient | null

		// Previews put a message on one line. The conversation shows it as written.
		const flatten = (text: string) => text.replace(/\s+/g, " ").trim()

		const isSending = (shell: Element) =>
			toArray(shell.querySelectorAll(".react-chat-message-bubble")).some(
				(bubble) =>
					fields(
						propAbove(
							bubble,
							"message",
							(m) => typeof m === "object" && m !== null && "isSending" in m,
						),
					)?.["isSending"],
			)

		const isMessages = (conversationId: string) => (query: ChatQuery) =>
			Array.isArray(query.queryKey) &&
			query.queryKey.includes("conversationMessages") &&
			query.queryKey.includes(conversationId)

		// A message landing before the history loads can become the whole history. Such chats refetch once.
		const refetched = new Set<string>()
		const SHORT = 2

		// Chats confirmed short, keyed to the message ids they held, shared across tabs.
		const shortChats = (): Record<string, string> => pageValue("shortChats") ?? {}

		const rememberShort = (conversationId: string, held: string) => {
			const chats = shortChats()
			delete chats[conversationId]
			chats[conversationId] = held

			// Objects keep insertion order, so the oldest go first.
			const ids = Object.keys(chats)
			for (const id of ids.slice(0, Math.max(0, ids.length - 100))) {
				delete chats[id]
			}

			setPageValue("shortChats", chats)
		}

		// Roblox rate limits a chat asked for too often, on top of the page's own asks.
		const ASK_EVERY = 5 * SECOND
		const askedAt = new Map<string, number>()
		const later = new Set<string>()
		// Roblox's own refetch usually lands soon after the list updates.
		const behind = new Map<string, { preview: string; at: number }>()
		let soon: ReturnType<typeof setTimeout> | undefined
		const checkSoon = () => {
			clearTimeout(soon)
			soon = setTimeout(check, 1600)
		}

		const askAgain = (conversationId: string, client: QueryClient) => {
			const wait = (askedAt.get(conversationId) ?? 0) + ASK_EVERY - Date.now()

			if (wait > 0) {
				// Nothing may change on the page to set off another check.
				if (!later.has(conversationId)) {
					later.add(conversationId)
					setTimeout(() => {
						later.delete(conversationId)
						check()
					}, wait + 100)
				}
				return false
			}

			askedAt.set(conversationId, Date.now())
			client.invalidateQueries({ predicate: isMessages(conversationId) }, { cancelRefetch: false })
			return true
		}

		// Roblox's messages query never retries a failed history (usually a 429).
		const RETRY_AFTER = [3 * SECOND, 10 * SECOND, 30 * SECOND, MINUTE]
		const LONGEST_WAIT = 5 * MINUTE
		const retries = new Map<string, { tries: number; waiting: boolean }>()

		const askedToWait = (error: unknown) => {
			const header =
				fields(fields(error)?.["headers"])?.["retry-after"] ??
				fields(fields(fields(error)?.["response"])?.["headers"])?.["retry-after"]
			return Math.min(LONGEST_WAIT, Math.max(0, parseRetryAfter(header, Date.now()) ?? 0))
		}

		const retryLater = (conversationId: string, client: QueryClient, error: unknown) => {
			const entry = retries.get(conversationId) ?? { tries: 0, waiting: false }
			retries.set(conversationId, entry)

			if (entry.waiting || entry.tries >= RETRY_AFTER.length) {
				return
			}

			entry.waiting = true
			setTimeout(
				() => {
					entry.waiting = false
					entry.tries++
					askedAt.set(conversationId, Date.now())
					client.invalidateQueries(
						{ predicate: isMessages(conversationId) },
						{ cancelRefetch: false },
					)
					// A chat stuck like this may draw nothing new to set off a check.
					setTimeout(check, 5 * SECOND)
				},
				Math.max(RETRY_AFTER[entry.tries] ?? 0, askedToWait(error)),
			)
		}

		const checkHistories = () => {
			for (const shell of document.querySelectorAll(SHELL)) {
				const conversation = conversationOf(shell)
				const client = conversation && clientOf(shell)

				if (!conversation || !client || client.isMutating?.() || isSending(shell)) {
					continue
				}

				const query = client
					.getQueryCache?.()
					.findAll({ predicate: isMessages(conversation.id) })?.[0]

				if (query && !fields(query.state)) {
					shapeChanged("fixChatMessages", "chat query state")
					continue
				}

				const data = query?.state.data

				if (!data && query?.state.status === "error" && query.state.fetchStatus === "idle") {
					retryLater(conversation.id, client, query.state.error)
					continue
				}

				const messages = data?.messages

				if (!data || query.state.fetchStatus === "fetching" || !Array.isArray(messages)) {
					continue
				}

				retries.delete(conversation.id)

				if (messages.length > SHORT || data.next_cursor) {
					refetched.delete(conversation.id)
					continue
				}

				const held = messages.map((message: unknown) => fields(message)?.["id"]).join(",")

				if (refetched.has(conversation.id)) {
					if (query.state.dataUpdatedAt > (askedAt.get(conversation.id) ?? Infinity)) {
						rememberShort(conversation.id, held)
					}
				} else if (shortChats()[conversation.id] !== held && askAgain(conversation.id, client)) {
					refetched.add(conversation.id)
				}
			}
		}

		const check = () => {
			if (settings.general?.fixChatMessages === false) {
				return
			}

			try {
				checkHistories()
			} catch {}

			// The open chat doesn't re-render on new messages, so its props are stale.
			const sources = document.querySelectorAll(ROW).length
				? document.querySelectorAll(ROW)
				: document.querySelectorAll(SHELL)

			for (const row of sources) {
				try {
					const conversation = conversationOf(row)
					if (!conversation) {
						continue
					}

					// A row's props can lag its text by a message.
					const preview = flatten(
						row.querySelector(".react-chat-row-preview")?.textContent ??
							String(fields(conversation.preview)?.["text"] ?? conversation.preview ?? ""),
					)
					if (!preview || seen.get(conversation.id) === preview) {
						continue
					}

					const shell = toArray(document.querySelectorAll(SHELL)).find(
						(s) => conversationOf(s)?.id === conversation.id,
					)

					if (!shell) {
						continue
					}

					const client = clientOf(shell)
					if (!client) {
						continue
					}

					// Nothing rendered means still loading. Invalidating would cancel the first fetch.
					const rendered = shell.querySelectorAll("li").length
					// A long message's preview is cut short with an ellipsis.
					const shown = preview.replace(/(\.\.\.|…)$/, "").trim()

					if (!rendered || flatten(shell.textContent ?? "").includes(shown)) {
						continue
					}

					const fetching = client
						.getQueryCache?.()
						.findAll({ predicate: isMessages(conversation.id) })
						?.some((query) => query.state?.fetchStatus === "fetching")

					// Refetching mid-send leaves the message stuck as sending. Not recorded, so it is checked again.
					if (fetching || client.isMutating?.() || isSending(shell)) {
						checkSoon()
						continue
					}

					const since = behind.get(conversation.id)
					if (since?.preview !== preview) {
						behind.set(conversation.id, { preview, at: Date.now() })
						checkSoon()
						continue
					}

					if (Date.now() - since.at < 1500) {
						checkSoon()
						continue
					}

					if (askAgain(conversation.id, client)) {
						// Recorded with the ask, so the refetch it causes cannot ask again.
						seen.set(conversation.id, preview)
					}
				} catch {}
			}
		}

		observeChat({ childList: true, subtree: true, characterData: true }, check)
	},
	navigation: () => {
		reactHook.inject("ul.navbar-right", (elem) => {
			const robux = elem.find((x) => "robuxAmount" in x.props)

			if (robux) {
				robux.before(
					reactHook.createElement("div", {
						id: "btr-placeholder-friends",
						style: { display: "none" },
						dangerouslySetInnerHTML: { __html: "" },
					}),
					reactHook.createElement("div", {
						id: "btr-placeholder-messages",
						style: { display: "none" },
						dangerouslySetInnerHTML: { __html: "" },
					}),
				)
			}
		})
	},
} satisfies InjectedTable
