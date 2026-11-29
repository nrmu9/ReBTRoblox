import { IS_BACKGROUND_PAGE, IS_FIREFOX } from "@/core/env"
import type {
	BackgroundMessage,
	FromPage,
	InitArgs,
	InjectEvents,
	InjectedName,
	MessageAnswer,
	MessageData,
	MessageHandler,
	PageEvents,
	Responder,
} from "@/core/messages"
import type { InjectedFunctions } from "@/entries/inject/functions"

// The content script's ends of its two channels: a port to the background,
// and CustomEvents to and from the page world. What each message carries is
// in src/core/messages.ts.

/** Firefox: copies a value into another scope, here the page's, for it to read. */
declare const cloneInto: <T>(
	value: T,
	scope: object,
	options?: { cloneFunctions?: boolean; wrapReflectors?: boolean },
) => T

/** Content script to background: a named call, with an id when a reply is wanted. */
interface PortRequest {
	name: string
	data?: unknown
	id?: number
}

/** Background back to the content script. Replies may stream, hence `final`. */
interface PortResponse {
	id: number
	data?: unknown
	final?: boolean
	cancel?: boolean
}

interface PendingRequest {
	request: PortRequest
	callback: (answer: unknown) => void
	answered: boolean
	resent: boolean
}

/** Called with each part of the answer, or once with undefined if none will come. */
type AnswerCallback<K extends BackgroundMessage> = (answer: MessageAnswer<K> | undefined) => void

/** A message's data, which is left out when it has none, then what to call with its answer. */
type SendArgs<K extends BackgroundMessage> = [MessageData<K>] extends [void]
	? [callback?: AnswerCallback<K>]
	: [data: MessageData<K>, callback?: AnswerCallback<K>]

type AskArgs<K extends BackgroundMessage> = [MessageData<K>] extends [void] ? [] : [data: MessageData<K>]

// The background stops when idle, and an unused port keeps it running, so it
// is let go after this long without a request waiting.
const PORT_IDLE = 10e3

export const backgroundScript = {
	port: null as chrome.runtime.Port | null,
	portTimeout: null as ReturnType<typeof setTimeout> | null,
	pending: {} as Record<number, PendingRequest>,
	responseCounter: 0,

	resetTimeout() {
		if (this.portTimeout) {
			clearTimeout(this.portTimeout)
			this.portTimeout = null
		}

		if (this.port && Object.keys(this.pending).length === 0) {
			this.portTimeout = setTimeout(() => this.disconnectPort(), PORT_IDLE)
		}
	},

	initPort() {
		// An extension reloaded under the page leaves no context to connect from.
		if (this.port || !chrome.runtime?.id) {
			return
		}

		const port = chrome.runtime.connect()
		this.port = port

		port.onMessage.addListener((msg: PortResponse) => this.onPortMessage(msg))
		port.onDisconnect.addListener(() => {
			void chrome.runtime.lastError // reading it is what clears it

			if (this.port === port) {
				this.port = null
				this.onPortLost()
			}
		})

		this.resetTimeout()
	},

	disconnectPort() {
		if (!this.port) {
			return
		}

		this.port.disconnect()
		this.port = null

		this.onPortLost()
	},

	/**
	 * The background stops when idle and takes its port along, with whatever it
	 * had not answered yet. Those are asked once more on a new port; the rest,
	 * and any whose reply had begun, end with no value rather than waiting for
	 * good.
	 */
	onPortLost() {
		const lost = Object.entries(this.pending)
		this.pending = {}

		for (const [id, entry] of lost) {
			if (!entry.answered && !entry.resent) {
				entry.resent = true
				this.pending[Number(id)] = entry
			}
		}

		if (Object.keys(this.pending).length > 0) {
			this.initPort()
		}

		for (const [id, entry] of lost) {
			if (this.port && this.pending[Number(id)] === entry) {
				this.port.postMessage(entry.request)
				continue
			}

			delete this.pending[Number(id)]
			entry.callback(undefined)
		}

		this.resetTimeout()
	},

	onPortMessage(msg: PortResponse) {
		const entry = this.pending[msg.id]

		if (!entry) {
			return
		}

		entry.answered = true

		if (msg.final) {
			delete this.pending[msg.id]
			this.resetTimeout()

			if (msg.cancel) {
				return
			}
		}

		entry.callback(msg.data)
	},

	/** Sends a message to the background, and calls `callback` with its answer. */
	send<K extends BackgroundMessage>(name: K, ...args: SendArgs<K>) {
		const callback = (typeof args[0] === "function" ? args[0] : args[1]) as
			((answer: unknown) => void) | undefined
		const data = typeof args[0] === "function" ? null : (args[0] ?? null)
		const info: PortRequest = { name, data }

		if (!this.port) {
			this.initPort()
		}

		if (callback) {
			// No port means the extension was reloaded under this page, and no
			// answer will ever come.
			if (!this.port) {
				queueMicrotask(() => callback(undefined))
				return
			}

			const id = (info.id = this.responseCounter++)
			this.pending[id] = { request: info, callback, answered: false, resent: false }
		}

		if (this.port) {
			this.port.postMessage(info)
			this.resetTimeout()
		}
	},

	/**
	 * Sends a message to the background, resolving with its first answer, or
	 * undefined when none will come.
	 */
	ask<K extends BackgroundMessage>(name: K, ...data: AskArgs<K>): Promise<MessageAnswer<K> | undefined> {
		return new Promise((resolve) => {
			const send = this.send as (name: string, ...args: unknown[]) => void
			send.call(this, name, ...data, resolve)
		})
	},
}

/**
 * A page event's arguments, copied into this script's own scope. In Firefox
 * what the page sent stays the page's, read through a wrapper that hides
 * anything but plain data and breaks spreading and iterating it, so it is
 * copied first. Anything that won't copy, such as a function, drops the event.
 */
const pageArguments = (detail: unknown): unknown[] | null => {
	let args = detail

	if (IS_FIREFOX) {
		try {
			args = structuredClone(detail)
		} catch {
			return null
		}
	}

	return Array.isArray(args) ? args : null
}

/**
 * Copies what goes to the page world into its scope, which Firefox needs to
 * let it read it, functions and DOM objects included.
 */
const forPage = <T>(value: T): T =>
	IS_FIREFOX ? cloneInto(value, window, { cloneFunctions: true, wrapReflectors: true }) : value

type PageListener = (...args: unknown[]) => void

export const injectScript = {
	messageListeners: {} as Record<string, PageListener[]>,

	/** Runs the page world function of this name: see src/entries/inject/functions.ts. */
	call<K extends InjectedName>(name: K, ...args: Parameters<InjectedFunctions[K]>) {
		const send = this.send as (action: "call", ...rest: unknown[]) => void
		send.call(this, "call", name, args)
	},

	send<K extends keyof InjectEvents>(action: K, ...args: InjectEvents[K]) {
		document.dispatchEvent(new CustomEvent(`btroblox/inject/${action}`, { detail: forPage(args) }))
	},

	/**
	 * Calls `callback` with each event of this name from the page world. Any
	 * script on the page can send one, so every argument is unknown until
	 * checked (src/core/pageInput.ts).
	 */
	listen<K extends keyof PageEvents>(action: K, callback: (...args: FromPage<PageEvents[K]>) => void) {
		let listeners = this.messageListeners[action]

		if (!listeners) {
			const all: PageListener[] = (listeners = this.messageListeners[action] = [])

			document.addEventListener(`btroblox/content/${action}`, (ev: Event) => {
				const args = pageArguments((ev as CustomEvent).detail)

				if (!args) {
					return
				}

				for (let i = all.length; i--;) {
					try {
						all[i](...args)
					} catch (ex) {
						console.error(ex)
					}
				}
			})
		}

		listeners.push(callback as PageListener)
	},

	/** Hands the page world its settings, once, as btroblox/init. */
	init(...args: InitArgs) {
		document.dispatchEvent(new CustomEvent("btroblox/init", { detail: forPage(args) }))
	},
}

// Background side. Content scripts connect to this over a port.

type AnyHandler = (data: unknown, respond: Responder<unknown>, port: chrome.runtime.Port) => unknown
type Handlers = { [K in BackgroundMessage]?: MessageHandler<K> }

export const contentScript = {
	handlers: new Map<string, AnyHandler>(),
	ports: [] as chrome.runtime.Port[],

	onPortAdded(port: chrome.runtime.Port) {
		this.ports.push(port)

		port.onMessage.addListener((msg: PortRequest) => this.onPortMessage(port, msg))
		port.onDisconnect.addListener(() => this.onPortRemoved(port))
	},

	onPortRemoved(port: chrome.runtime.Port) {
		const index = this.ports.indexOf(port)

		if (index !== -1) {
			this.ports.splice(index, 1)
		}
	},

	onPortMessage(port: chrome.runtime.Port, msg: PortRequest) {
		const handler = this.handlers.get(msg.name)
		let final = false

		// A page closed while its answer was being worked out, such as a long
		// history or a server lookup: there is no one to answer, and posting to
		// the port throws. Firefox can close it after the check and before the
		// post, so a failed post is let go too.
		const post = (message: PortResponse) => {
			if (!this.ports.includes(port)) {
				return
			}

			try {
				port.postMessage(message)
			} catch {
				this.onPortRemoved(port)
			}
		}

		const respond = Object.assign(
			(answer: unknown, hasMore?: boolean) => {
				if (!final && msg.id !== undefined) {
					final = hasMore !== true
					post({ id: msg.id, data: answer, final })
				}
			},
			{
				cancel() {
					if (!final && msg.id !== undefined) {
						final = true
						post({ id: msg.id, final, cancel: true })
					}
				},
			},
		)

		// A page from before an update can ask for something this version no
		// longer has. It gets no answer rather than waiting for one.
		if (!handler) {
			console.warn(`[btr] no handler for the message ${msg.name}`)
			respond(undefined)
			return
		}

		// A handler that fails would otherwise leave the caller waiting for good.
		const fail = (err: unknown) => {
			console.error(err)
			respond(undefined)
		}

		try {
			const result = handler(msg.data, respond, port)

			if (result instanceof Promise) {
				result.then(undefined, fail)
			}
		} catch (err) {
			fail(err)
		}
	},

	/** Answers the message of this name from content scripts. One handler each. */
	listen<K extends BackgroundMessage>(name: K, handler: MessageHandler<K>): void {
		if (this.handlers.has(name)) {
			console.warn(`[btr] the message ${name} already has a handler`)
			return
		}

		this.handlers.set(name, handler as unknown as AnyHandler)
	},

	/** Answers each of these messages, by name. */
	listenAll(handlers: Handlers): void {
		for (const [name, handler] of Object.entries(handlers)) {
			if (handler) {
				this.listen(name as BackgroundMessage, handler as MessageHandler<BackgroundMessage>)
			}
		}
	},
}

if (IS_BACKGROUND_PAGE) {
	chrome.runtime.onConnect.addListener((port) => contentScript.onPortAdded(port))
}
