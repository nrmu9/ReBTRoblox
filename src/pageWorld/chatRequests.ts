import { settings } from "@/pageWorld/state"
import { hijackFunction } from "@/pageWorld/hooks"
import { fields } from "@/pageWorld/types"
import { pageValue, setPageValue } from "@/pageWorld/localValues"
import { MINUTE, SECOND } from "@/util/time"
import { readUnknown } from "@/util/unknown"
import { HttpStatus, isRateLimited, isSuccess, parseRetryAfter } from "@/api/http"

// Roblox's chat rate limit is shared by every tab, so tabs share chat answers to avoid 429s.

const API = "/platform-chat-api/v1/"
const MESSAGES = "get-conversation-messages"

/** Shareable endpoints, mapped to the query param naming their chat, if any. */
const SHARED: Record<string, string | null> = {
	[MESSAGES]: "conversation_id",
	"get-user-conversations": null,
	"get-conversation-metadata": null,
	metadata: null,
}

// The channels Roblox's chat subscribes its realtime client to.
const CHANNELS = [
	"ChatNotifications",
	"CommunicationChannels",
	"ChatMigration",
	"FriendshipNotifications",
	"UserSettingsChanged",
	"ChatModerationTypeEligibility",
	"UserTagChangeNotification",
]

/** How recently a request must have gone out to share it without the connection to vouch. */
const JOIN_WINDOW = 1000

/** How long a tab holds its turn after sharing an answer, for the answer to arrive first. */
const HANDOFF = 30

/** How long to give the other tabs to say what they have. */
const ASK_WAIT = 150

/** How long a tab holds the lock at most. */
const WAIT_LIMIT = 8000

/** How long a tab waits for another tab's lock before asking Roblox itself. */
const LOCK_WAIT = 2000

/** Max answer age: some changes are never announced, like a chat read on another device. */
const CEILING = 5 * MINUTE

/** How far apart tabs may hear the same change. */
const SKEW = 5000

/** Changes that only touch the list and details, never a chat's messages. */
const NOT_MESSAGES = /MarkedRead|MetadataUpdated|Typing/i

/** For a 429 without Retry-After. */
const DEFAULT_BLOCK = 5 * SECOND
const LONGEST_BLOCK = MINUTE

const EVERY = "*"

interface Answer {
	status: number
	statusText: string
	headers: string
	body: string
}

interface Entry {
	scope: string
	answer: Answer
	startedAt: number
	/** When a listening tab last said it was still current, or null if none could. */
	vouchedAt: number | null
	/** The changes its tab had heard as its request went out. */
	known: string[]
}

interface Change {
	/** Roblox's own id for it, the same in every tab. */
	id: string
	/** The chat it is about, or null for any. */
	scope: string | null
	messages: boolean
	at: number
}

type Message =
	| { type: "hello"; tab: string }
	| { type: "here"; tab: string }
	| { type: "bye"; tab: string }
	| { type: "answer"; key: string; entry: Entry }
	| { type: "ask"; tab: string; id: string; key: string }
	| { type: "offer"; id: string; key: string; entry: Entry }
	| { type: "changed"; at: number }
	| { type: "block"; until: number }

const enabled = () => settings.general?.fixChatMessages !== false

const describe = (method: string, url: string) => {
	if (method !== "GET" || !url.includes(API)) {
		return null
	}

	try {
		const parsed = new URL(url, location.href)
		const name = parsed.pathname.slice(parsed.pathname.indexOf(API) + API.length)

		if (!(name in SHARED)) {
			return null
		}

		const param = SHARED[name]
		return {
			key: parsed.href,
			scope: (param && parsed.searchParams.get(param)) || EVERY,
			// Not the list: the chat gives up on it for good after a few 429s in a row.
			waits: name === MESSAGES,
		}
	} catch {
		return null
	}
}

export const shareChatRequests = () => {
	if (typeof BroadcastChannel !== "function") {
		return
	}

	const channel = new BroadcastChannel("btr-chat-requests")
	const post = (message: Message) => channel.postMessage(message)
	const tab = Math.random().toString(36).slice(2)

	const cache = new Map<string, Entry>()
	// Keys this tab has had an answer for. Once dropped here, the others dropped them too.
	const seen = new Set<string>()
	const others = new Set<string>()

	let listeningSince: number | null = null
	// Tabs hear each change moments apart, so changes are matched by Roblox's id, not time.
	const changes: Change[] = []
	// Before this, anything may have changed: a message sent here, or a gap.
	let everythingChangedAt = 0

	const knownChanges = (now = Date.now()) =>
		changes.filter((change) => change.at > now - SKEW).map((change) => change.id)

	const touches = (change: Change, scope: string) =>
		scope === EVERY || change.scope === null || (change.scope === scope && change.messages)

	const outdated = (entry: Entry) =>
		everythingChangedAt > entry.startedAt ||
		changes.some(
			(change) =>
				change.at > entry.startedAt - SKEW &&
				touches(change, entry.scope) &&
				!entry.known.includes(change.id),
		)

	const dropOutdated = () => {
		for (const [key, entry] of cache) {
			if (outdated(entry)) {
				cache.delete(key)
			}
		}
	}

	const heard = (change: Change) => {
		changes.push(change)

		// Now, so forgetting the change later changes nothing.
		dropOutdated()

		while ((changes[0]?.at ?? Infinity) < change.at - MINUTE) {
			changes.shift()
		}
	}

	const changedEverything = (at = Date.now()) => {
		everythingChangedAt = Math.max(everythingChangedAt, at)
		dropOutdated()
	}

	const current = (entry: Entry, now = Date.now()) =>
		listeningSince !== null &&
		entry.vouchedAt !== null &&
		listeningSince <= entry.vouchedAt &&
		now - entry.startedAt < CEILING &&
		!outdated(entry)

	const usable = (entry: Entry | undefined, requestedAt: number): entry is Entry => {
		if (!entry || outdated(entry)) {
			return false
		}

		const now = Date.now()

		return (
			current(entry, now) ||
			// Another tab just said it was current.
			(entry.vouchedAt !== null && now - entry.vouchedAt < JOIN_WINDOW) ||
			// Asked for so recently, nothing can have changed since.
			entry.startedAt >= requestedAt - JOIN_WINDOW
		)
	}

	const keep = (key: string, entry: Entry) => {
		const had = cache.get(key)

		if (!outdated(entry) && (!had || had.startedAt <= entry.startedAt)) {
			cache.set(key, entry)
			seen.add(key)
		}
	}

	// Also in storage, for tabs opened during a block that never heard it announced.
	let blockedAt = 0

	const blockedUntil = () => Math.max(blockedAt, pageValue("chatBlockedUntil") ?? 0)

	const block = (until: number) => {
		if (until > blockedUntil()) {
			setPageValue("chatBlockedUntil", until)
		}

		blockedAt = Math.max(blockedAt, until)
	}

	const retryAfter = (headers: string) => {
		const wait = parseRetryAfter(headers.match(/^retry-after:\s*(.+)$/im)?.[1]?.trim(), Date.now())
		return Date.now() + (wait === null ? DEFAULT_BLOCK : Math.min(wait, LONGEST_BLOCK))
	}

	const tooManyRequests = (): Answer => ({
		status: HttpStatus.TooManyRequests,
		statusText: "Too Many Requests",
		headers: `content-type: application/json\r\nretry-after: ${Math.max(1, Math.ceil((blockedUntil() - Date.now()) / SECOND))}\r\n`,
		body: JSON.stringify({ errors: [{ code: 0, message: "TooManyRequests" }] }),
	})

	const asking = new Map<string, (entry: Entry) => void>()

	const ask = (key: string) =>
		new Promise<Entry | null>((resolve) => {
			const id = `${tab}:${Math.random().toString(36).slice(2)}`
			const timer = setTimeout(() => {
				asking.delete(id)
				resolve(null)
			}, ASK_WAIT)

			asking.set(id, (entry) => {
				clearTimeout(timer)
				asking.delete(id)
				resolve(entry)
			})

			post({ type: "ask", tab, id, key })
		})

	channel.onmessage = (event: MessageEvent<Message>) => {
		const message = event.data

		switch (message?.type) {
			case "hello":
				others.add(message.tab)
				post({ type: "here", tab })
				break
			case "here":
				others.add(message.tab)
				break
			case "bye":
				others.delete(message.tab)
				break
			case "answer":
				keep(message.key, message.entry)
				break
			case "ask": {
				others.add(message.tab)
				const entry = cache.get(message.key)

				if (entry && current(entry)) {
					post({
						type: "offer",
						id: message.id,
						key: message.key,
						entry: { ...entry, vouchedAt: Date.now() },
					})
				}
				break
			}
			case "offer":
				asking.get(message.id)?.(message.entry)
				break
			case "changed":
				changedEverything(message.at)
				break
			case "block":
				block(message.until)
				break
		}
	}

	post({ type: "hello", tab })
	window.addEventListener("pagehide", () => post({ type: "bye", tab }))

	const listen = (client: RobloxRealTimeClient) => {
		let firstStart = true

		const startListening = () => {
			const now = Date.now()

			if (firstStart) {
				// The chat never re-asks once connected, so answers from before count as heard.
				firstStart = false
				listeningSince = Math.min(now, performance.timeOrigin)

				for (const entry of cache.values()) {
					if (entry.vouchedAt === null && entry.startedAt >= listeningSince) {
						entry.vouchedAt = now
					}
				}

				return
			}

			cache.clear()
			listeningSince = now
		}

		const stopListening = () => {
			listeningSince = null
		}

		const onChange = (name: string) => (notifications: unknown) => {
			for (const notification of Array.isArray(notifications) ? notifications : [notifications]) {
				const record = fields(notification) ?? {}
				const id =
					record["conversationId"] ??
					record["conversation_id"] ??
					record["ConversationId"] ??
					record["channelId"] ??
					record["channel_id"] ??
					record["ChannelId"]

				const type = String(record["Type"] ?? record["type"] ?? "")
				const identity = record["RealtimeMessageIdentifier"] ?? record["SequenceNumber"]

				heard({
					id: `${name}:${type}:${identity ?? JSON.stringify(record)}`,
					scope: id == null ? null : String(id),
					messages: !NOT_MESSAGES.test(type),
					at: Date.now(),
				})
			}
		}

		for (const name of CHANNELS) {
			client.Subscribe(name, onChange(name))
			client.SubscribeToGapEvent?.(name, startListening)
		}

		// Connection events miss listeners that subscribe before it connects, so it's polled until one fires.
		let connected = false

		const check = () => {
			const now = client.IsConnected?.() === true

			if (now && !connected) {
				startListening()
			} else if (!now && connected) {
				stopListening()
			}

			connected = now
		}

		const poll = setInterval(check, 500)

		const onEvent = (handler: () => void) => () => {
			clearInterval(poll)
			handler()
		}

		client.SubscribeToConnectionEvents?.(
			onEvent(startListening),
			onEvent(startListening),
			onEvent(stopListening),
			CHANNELS[0],
		)
		check()
	}

	let tries = 0

	const findClient = () => {
		const client = window.Roblox?.RealTime?.Factory?.GetClient?.()

		if (client?.Subscribe) {
			try {
				listen(client)
			} catch {}
		} else if (++tries < 100) {
			setTimeout(findClient, 200)
		}
	}

	findClient()

	/** Fakes the XHR completing with this answer, without sending it. */
	const answerWith = (xhr: XMLHttpRequest, url: string, answer: Answer) => {
		let response: unknown = answer.body

		if (xhr.responseType === "json") {
			try {
				response = JSON.parse(answer.body)
			} catch {
				response = null
			}
		}

		const values: Record<string, unknown> = {
			readyState: 4,
			status: answer.status,
			statusText: answer.statusText,
			responseURL: url,
			responseText: answer.body,
			response,
		}

		for (const [name, value] of Object.entries(values)) {
			Object.defineProperty(xhr, name, { configurable: true, get: () => value })
		}

		const headers = new Map<string, string>()

		for (const line of answer.headers.split(/\r?\n/)) {
			const colon = line.indexOf(":")
			if (colon > 0) {
				headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim())
			}
		}

		xhr.getAllResponseHeaders = () => answer.headers
		xhr.getResponseHeader = (name: string) => headers.get(String(name).toLowerCase()) ?? null

		// Async, as a real answer would be, once the page is done sending. Hidden tabs slow timers to a second.
		queueMicrotask(() => {
			xhr.dispatchEvent(new Event("readystatechange"))
			xhr.dispatchEvent(new ProgressEvent("load"))
			xhr.dispatchEvent(new ProgressEvent("loadend"))
		})
	}

	const sendToRoblox = (
		xhr: XMLHttpRequest,
		send: () => void,
		key: string,
		scope: string,
		waits: boolean,
	): Promise<void> =>
		new Promise((resolve) => {
			const startedAt = Date.now()
			const known = knownChanges(startedAt)
			const heardFrom = listeningSince !== null && listeningSince <= startedAt

			xhr.addEventListener("loadend", () => {
				try {
					const body =
						xhr.status <= 0
							? null
							: xhr.responseType === "json"
								? JSON.stringify(readUnknown(xhr, "response"))
								: xhr.responseType === "" || xhr.responseType === "text"
									? xhr.responseText
									: null

					const answer: Answer | null =
						body === null
							? null
							: {
									status: xhr.status,
									statusText: xhr.statusText,
									headers: xhr.getAllResponseHeaders(),
									body,
								}

					if (answer && isRateLimited(answer.status) && waits) {
						const until = retryAfter(answer.headers)
						block(until)
						post({ type: "block", until })
					}

					const entry: Entry | null =
						answer && isSuccess(answer.status)
							? {
									scope,
									answer,
									startedAt,
									vouchedAt: heardFrom && listeningSince !== null ? Date.now() : null,
									known,
								}
							: null

					if (entry && !outdated(entry)) {
						keep(key, entry)
						post({ type: "answer", key, entry })
					}
				} catch {}

				resolve()
			})

			send()
		})

	const opened = new WeakMap<XMLHttpRequest, { method: string; url: string }>()

	hijackFunction(XMLHttpRequest.prototype, "open", (target, xhr, args) => {
		if (xhr instanceof XMLHttpRequest) {
			opened.set(xhr, { method: String(args[0]).toUpperCase(), url: String(args[1]) })
		}

		return target.apply(xhr, args)
	})

	hijackFunction(XMLHttpRequest.prototype, "send", (target, xhr, args) => {
		// The native send refuses anything else.
		if (!(xhr instanceof XMLHttpRequest)) {
			return target.apply(xhr, args)
		}

		const request = opened.get(xhr)
		const send = () => target.apply(xhr, args)

		if (!request || !enabled() || !request.url.includes(API)) {
			return send()
		}

		// Reads are POSTs too, named get-. Read receipts and prompts change nothing shared.
		if (request.method !== "GET") {
			if (!/\/v\d+\/(get-|mark-|record-)|modal/.test(request.url)) {
				const at = Date.now()
				changedEverything(at)
				post({ type: "changed", at })
			}

			return send()
		}

		const shared = describe(request.method, request.url)

		if (!shared) {
			return send()
		}

		const requestedAt = Date.now()

		if (shared.waits && requestedAt < blockedUntil()) {
			answerWith(xhr, request.url, tooManyRequests())
			return undefined
		}

		const decide = async () => {
			// Another tab may have answered while this one waited for the lock.
			const now = cache.get(shared.key)

			if (usable(now, requestedAt)) {
				answerWith(xhr, request.url, now.answer)
				return
			}

			if (shared.waits && Date.now() < blockedUntil()) {
				answerWith(xhr, request.url, tooManyRequests())
				return
			}

			// A hidden tab's timers run a second late, which would hold every other tab up.
			if (others.size && !seen.has(shared.key) && !document.hidden) {
				const offered = await ask(shared.key)

				if (offered && !outdated(offered)) {
					keep(shared.key, offered)
					answerWith(xhr, request.url, offered.answer)
					return
				}
			}

			await sendToRoblox(xhr, send, shared.key, shared.scope, shared.waits)

			// Holds the lock briefly so the broadcast answer reaches the next waiting tab first.
			if (!document.hidden) {
				await new Promise((resolve) => setTimeout(resolve, HANDOFF))
			}
		}

		const start = () => {
			const kept = cache.get(shared.key)

			if (usable(kept, requestedAt)) {
				answerWith(xhr, request.url, kept.answer)
			} else {
				locked()
			}
		}

		const locked = () => {
			if (!navigator.locks?.request) {
				void decide()
				return
			}

			let done = false
			const release = new Promise<void>((resolve) => setTimeout(resolve, WAIT_LIMIT))

			navigator.locks
				.request(`btr-chat:${shared.key}`, { signal: AbortSignal.timeout(LOCK_WAIT) }, () =>
					Promise.race([
						decide().finally(() => {
							done = true
						}),
						release,
					]),
				)
				.catch(() => {
					if (!done) {
						void decide()
					}
				})
		}

		// The realtime client may tell the chat of a new message before telling this file.
		queueMicrotask(start)

		// Answered later, from the cache, another tab or Roblox.
		return undefined
	})
}
