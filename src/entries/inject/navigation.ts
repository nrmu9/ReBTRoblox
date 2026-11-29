import type { InjectedTable } from "@/entries/inject/functions"
import { settings } from "@/entries/inject/state"
import { onSet, hijackFunction } from "@/entries/inject/hooks"
import { reactHook } from "@/entries/inject/react"
import { contentScript } from "@/entries/inject/messaging"
import { shareChatRequests } from "@/entries/inject/chatRequests"

export const navigationFunctions = {
	cacheRobuxAmount: () => {
		reactHook.hijackConstructor(
			(props: any) =>
				"isGetCurrencyCallDone" in props && "isExperimentCallDone" in props && "robuxAmount" in props,
			(target: any, thisArg: any, args: any[]) => {
				try {
					const props = args[0]

					if (props.isGetCurrencyCallDone && props.isExperimentCallDone) {
						if (Number.isSafeInteger(props.robuxAmount)) {
							localStorage.setItem("ReBTRoblox:cachedRobux", props.robuxAmount)
						}
					} else if (reactHook.canChangeProps()) {
						// Not on Next.js: the server sent the loading state; anything else breaks hydration.
						const cachedRobux = localStorage.getItem("ReBTRoblox:cachedRobux")

						if (cachedRobux) {
							props.isExperimentCallDone = true
							props.isGetCurrencyCallDone = true
							props.robuxAmount = +cachedRobux
						}
					}
				} catch {}

				return target.apply(thisArg, args)
			},
		)
	},
	higherRobuxPrecision: () => {
		onSet(window, "CoreUtilities", (CoreUtilities: any) => {
			hijackFunction(
				CoreUtilities.abbreviateNumber,
				"getTruncValue",
				(target: any, thisArg: any, args: any[]) => {
					// Only the robux badge passes a lone value. Settings may not have arrived yet.
					if (args.length === 1 && settings.general?.higherRobuxPrecision !== false) {
						try {
							return target.apply(thisArg, [args[0], 100_000, null, 2])
						} catch (ex) {
							console.error(ex)
						}
					}

					return target.apply(thisArg, args)
				},
			)
		})
	},
	fastsearchFollowPlayer: (userId: number) => {
		Roblox.GameLauncher.followPlayerIntoGame(userId)
	},
	fastsearch: () => {
		// React 19 rewrites the inner HTML whenever this is a new object, wiping the rows.
		const emptyHtml = { __html: "" }

		reactHook.inject("#navbar-universal-search, .navbar-search", (elem: any) => {
			elem.find("ul")?.prepend(
				reactHook.createElement("div", {
					id: "btr-fastsearch-container",
					dangerouslySetInnerHTML: emptyHtml,
				}),
			)
		})
	},
	voiceStatus: () => {
		reactHook.inject("ul.navbar-right", (elem: any) => {
			const placeholder = () =>
				reactHook.createElement("div", {
					id: "btr-placeholder-voice",
					style: { display: "none" },
					dangerouslySetInnerHTML: { __html: "" },
				})

			// Between search and the bell; falling back to robux only loses the placement.
			const search = elem.find((x: any) => "toggleUniverseSearch" in x.props)

			if (search) {
				search.after(placeholder())
			} else {
				elem.find((x: any) => "robuxAmount" in x.props)?.before(placeholder())
			}
		})
	},
	// Only react knows each chat window's conversation, so chat search needs it marked.
	chatConversationIds: () => {
		const fiberOf = (node: any) => {
			const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"))
			return key ? node[key] : null
		}

		const conversationOf = (node: any): string | null => {
			let fiber = fiberOf(node)

			for (let depth = 0; fiber && depth < 40; depth++) {
				const id = fiber.memoizedProps?.conversation?.id
				if (typeof id === "string") {
					return id
				}
				fiber = fiber.return
			}

			return null
		}

		let pending = false

		const mark = () => {
			pending = false

			for (const shell of document.querySelectorAll<HTMLElement>(
				".react-chat-dialog-shell:not([data-btr-conversation])",
			)) {
				const id = conversationOf(shell)
				if (id) {
					shell.dataset.btrConversation = id
				}
			}
		}

		new MutationObserver(() => {
			if (!pending) {
				pending = true
				queueMicrotask(mark)
			}
		}).observe(document.documentElement, { childList: true, subtree: true })
		mark()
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

		const fiberOf = (node: any) => {
			const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"))
			return key ? node[key] : null
		}

		const find = () =>
			[...shell.querySelectorAll<HTMLElement>(".react-chat-message-bubble")].find((bubble) => {
				let fiber = fiberOf(bubble)

				for (let depth = 0; fiber && depth < 10; depth++) {
					const id = fiber.memoizedProps?.message?.id
					if (id) {
						return id === messageId
					}
					fiber = fiber.return
				}

				return false
			})

		const count = () => shell.querySelectorAll(".react-chat-message-bubble").length

		// The fiber's alternate holds a stale loader too; the one not yet used is current.
		const used = new Set<() => void>()

		const list = () => {
			// Looked up each time, as loading can remount the list.
			let fiber = fiberOf(shell.querySelector(".react-chat-dialog-scroll") ?? scroll)

			while (fiber && !fiber.memoizedProps?.onLoadMore) {
				fiber = fiber.return
			}

			type ListProps = { onLoadMore: () => void; hasNextPage?: boolean }
			const copies: ListProps[] = [fiber?.memoizedProps, fiber?.alternate?.memoizedProps].filter(
				(props) => typeof props?.onLoadMore === "function",
			)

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

		const fiberOf = (node: any) => {
			const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"))
			return key ? node[key] : null
		}

		const propAbove = (node: any, name: string, test?: (value: any) => boolean) => {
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

		const conversationOf = (node: any) => propAbove(node, "conversation", (c) => !!c.id)

		// Previews put a message on one line; the conversation shows it as written.
		const flatten = (text: string) => text.replace(/\s+/g, " ").trim()

		const isSending = (shell: Element) =>
			[...shell.querySelectorAll(".react-chat-message-bubble")].some(
				(bubble) =>
					propAbove(bubble, "message", (m) => typeof m === "object" && "isSending" in m)?.isSending,
			)

		const isMessages = (conversationId: string) => (query: any) =>
			Array.isArray(query.queryKey) &&
			query.queryKey.includes("conversationMessages") &&
			query.queryKey.includes(conversationId)

		// A message landing before the history loads can become the whole history; refetch once.
		const refetched = new Set<string>()
		const SHORT = 2

		// Chats confirmed short, keyed to the message ids they held, shared across tabs.
		const SHORT_CHATS = "ReBTRoblox:shortChats"

		const shortChats = (): Record<string, string> => {
			try {
				const value = JSON.parse(localStorage.getItem(SHORT_CHATS) ?? "{}")
				return value && typeof value === "object" ? value : {}
			} catch {
				return {}
			}
		}

		const rememberShort = (conversationId: string, held: string) => {
			try {
				const chats = shortChats()
				delete chats[conversationId]
				chats[conversationId] = held

				// Objects keep insertion order, so the oldest go first.
				const ids = Object.keys(chats)
				for (const id of ids.slice(0, Math.max(0, ids.length - 100))) {
					delete chats[id]
				}

				localStorage.setItem(SHORT_CHATS, JSON.stringify(chats))
			} catch {}
		}

		// Roblox rate limits a chat asked for too often, on top of the page's own asks.
		const ASK_EVERY = 10e3
		const askedAt = new Map<string, number>()

		const askAgain = (conversationId: string, client: any) => {
			const wait = (askedAt.get(conversationId) ?? 0) + ASK_EVERY - Date.now()

			if (wait > 0) {
				return false
			}

			askedAt.set(conversationId, Date.now())
			client.invalidateQueries({ predicate: isMessages(conversationId) }, { cancelRefetch: false })
			return true
		}

		// Roblox's messages query never retries a failed history (usually a 429).
		const RETRY_AFTER = [3e3, 10e3, 30e3, 60e3]
		const retries = new Map<string, { tries: number; waiting: boolean }>()

		const askedToWait = (error: any) => {
			const header = error?.headers?.["retry-after"] ?? error?.response?.headers?.["retry-after"]
			const seconds = Number(header)
			const at = Number.isFinite(seconds) ? Date.now() + seconds * 1000 : Date.parse(header)
			return Number.isFinite(at) ? Math.min(5 * 60e3, Math.max(0, at - Date.now())) : 0
		}

		const retryLater = (conversationId: string, client: any, error: any) => {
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
					setTimeout(check, 5e3)
				},
				Math.max(RETRY_AFTER[entry.tries], askedToWait(error)),
			)
		}

		const checkHistories = () => {
			for (const shell of document.querySelectorAll(SHELL)) {
				const conversation = conversationOf(shell)
				const client = conversation && propAbove(shell, "client", (c) => !!c.invalidateQueries)

				if (!client || client.isMutating?.() || isSending(shell)) {
					continue
				}

				const query = client
					.getQueryCache?.()
					.findAll({ predicate: isMessages(conversation.id) })?.[0]
				const data = query?.state.data

				if (!data && query?.state.status === "error" && query.state.fetchStatus === "idle") {
					retryLater(conversation.id, client, query.state.error)
					continue
				}

				if (!data || query.state.fetchStatus === "fetching" || !Array.isArray(data.messages)) {
					continue
				}

				retries.delete(conversation.id)

				const { messages } = data

				if (messages.length > SHORT || data.next_cursor) {
					refetched.delete(conversation.id)
					continue
				}

				const held = messages.map((message: any) => message?.id).join(",")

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

			// The open chat doesn't re-render on new messages, so its props are stale; rows aren't.
			const sources = document.querySelectorAll(ROW).length
				? document.querySelectorAll(ROW)
				: document.querySelectorAll(SHELL)

			for (const row of sources) {
				try {
					const conversation = conversationOf(row)
					if (!conversation) {
						continue
					}

					const preview = flatten(String(conversation.preview?.text ?? conversation.preview ?? ""))
					if (!preview || seen.get(conversation.id) === preview) {
						continue
					}

					const shell = [...document.querySelectorAll(SHELL)].find(
						(s) => conversationOf(s)?.id === conversation.id,
					)

					if (!shell) {
						continue
					}

					const client = propAbove(shell, "client", (c) => !!c.invalidateQueries)
					if (!client) {
						continue
					}

					// Nothing rendered means still loading; invalidating would cancel the first fetch.
					const rendered = shell.querySelectorAll("li").length
					// A long message's preview is cut short with an ellipsis.
					const shown = preview.replace(/(\.\.\.|…)$/, "").trim()

					if (!rendered || flatten(shell.textContent ?? "").includes(shown)) {
						continue
					}

					// Refetching mid-send leaves the message stuck as sending; unrecorded, so rechecked.
					if (client.isMutating?.() || isSending(shell)) {
						continue
					}

					if (askAgain(conversation.id, client)) {
						// Recorded with the ask, so the refetch it causes cannot ask again.
						seen.set(conversation.id, preview)
					}
				} catch {}
			}
		}

		let watched: Element | null = null

		const inner = new MutationObserver(() => {
			if (watched && !watched.isConnected) {
				inner.disconnect()
				watched = null
				outer.observe(document, { childList: true, subtree: true })
				return
			}

			check()
		})

		// The busiest observer on the page, so it stops once the chat is found.
		const outer = new MutationObserver(() => {
			const root = document.querySelector(".react-chat-root")

			if (!root || root === watched) {
				return
			}

			watched = root
			outer.disconnect()
			inner.observe(root, { childList: true, subtree: true, characterData: true })
			check()
		})

		outer.observe(document, { childList: true, subtree: true })
	},
	navigation: () => {
		reactHook.inject("ul.navbar-right", (elem: any) => {
			const robux = elem.find((x: any) => "robuxAmount" in x.props)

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
