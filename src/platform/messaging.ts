import type {
	BackgroundMessage,
	InitArgs,
	InjectEvents,
	InjectedName,
	MessageAnswer,
	MessageData,
	MessageHandler,
	PageEvents,
	Responder,
} from "@/platform/messages"
import type { InjectedFunctions } from "@/pageWorld/functions"
import { PAGE_EVENT_READERS, type PageEventArgs } from "@/platform/pageEvents"
import { SECOND } from "@/util/time"

/** Firefox only. */
declare const cloneInto: <T>(
	value: T,
	scope: object,
	options?: { cloneFunctions?: boolean; wrapReflectors?: boolean },
) => T

/** Has an id only when a reply is wanted. */
interface PortRequest {
	name: string
	data?: unknown
	id?: number
}

/** Replies may stream, hence `final`. */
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

type SendArgs<K extends BackgroundMessage> = [MessageData<K>] extends [void]
	? [callback?: AnswerCallback<K>]
	: [data: MessageData<K>, callback?: AnswerCallback<K>]

type AskArgs<K extends BackgroundMessage> = [MessageData<K>] extends [void] ? [] : [data: MessageData<K>]

// An open port keeps the background alive, so idle ports are closed.
const PORT_IDLE = 10 * SECOND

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
			void chrome.runtime.lastError // Reading it clears the error.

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

	/** Unanswered requests are resent once on a new port. The rest end with undefined. */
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
			if (this.port && this.pending[Number(id)] === entry && this.post(entry.request)) {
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

	send<K extends BackgroundMessage>(name: K, ...args: SendArgs<K>) {
		const callback = (typeof args[0] === "function" ? args[0] : args[1]) as
			((answer: unknown) => void) | undefined
		const data = typeof args[0] === "function" ? null : (args[0] ?? null)
		const info: PortRequest = { name, data }

		if (!this.port) {
			this.initPort()
		}

		if (callback) {
			// No port means the extension was reloaded under this page.
			if (!this.port) {
				queueMicrotask(() => callback(undefined))
				return
			}

			const id = (info.id = this.responseCounter++)
			this.pending[id] = { request: info, callback, answered: false, resent: false }
		}

		if (this.port && !this.post(info)) {
			// onPortLost resends requests that have a callback.
			this.portDied()

			if (!callback) {
				this.initPort()
				this.post(info)
			}
		}

		if (this.port) {
			this.resetTimeout()
		}
	},

	/** False if the port died before onDisconnect fired. */
	post(message: PortRequest): boolean {
		if (!this.port) {
			return false
		}

		try {
			this.port.postMessage(message)
			return true
		} catch {
			return false
		}
	},

	portDied() {
		if (this.port) {
			this.port = null
			this.onPortLost()
		}
	},

	/** Resolves with the first answer only. */
	ask<K extends BackgroundMessage>(name: K, ...data: AskArgs<K>): Promise<MessageAnswer<K> | undefined> {
		return new Promise((resolve) => {
			const send = this.send as (name: string, ...args: unknown[]) => void
			send.call(this, name, ...data, resolve)
		})
	},
}

/** On Firefox page data is Xray-wrapped and can't be spread or iterated until cloned. */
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

/** On Firefox the page can't read content script objects unless they are cloned into its scope. */
const forPage = <T>(value: T): T =>
	IS_FIREFOX ? cloneInto(value, window, { cloneFunctions: true, wrapReflectors: true }) : value

type PageListener = (...args: unknown[]) => void

export const injectScript = {
	messageListeners: {} as Record<string, PageListener[]>,

	call<K extends InjectedName>(name: K, ...args: Parameters<InjectedFunctions[K]>) {
		const send = this.send as (action: "call", ...rest: unknown[]) => void
		send.call(this, "call", name, args)
	},

	send<K extends keyof InjectEvents>(action: K, ...args: InjectEvents[K]) {
		document.dispatchEvent(new CustomEvent(`btroblox/inject/${action}`, { detail: forPage(args) }))
	},

	/** Any page script can send these. Each is read by its reader in src/platform/pageEvents.ts first. */
	listen<K extends keyof PageEvents>(
		action: K,
		callback: (...args: PageEventArgs<K>) => void,
		{ signal }: { signal?: AbortSignal | undefined } = {},
	): () => void {
		if (signal?.aborted) {
			return () => {}
		}

		let listeners = this.messageListeners[action]

		if (!listeners) {
			const all: PageListener[] = (listeners = this.messageListeners[action] = [])

			document.addEventListener(`btroblox/content/${action}`, (ev: Event) => {
				const sent = pageArguments((ev as CustomEvent<unknown>).detail)
				const read: ((values: readonly unknown[]) => unknown[] | null) | undefined =
					PAGE_EVENT_READERS[action]
				const args = sent && read?.(sent)

				if (!args) {
					return
				}

				const current = all.slice()

				for (let i = current.length; i--;) {
					try {
						current[i]?.(...args)
					} catch (ex) {
						console.error(ex)
					}
				}
			})
		}

		const list = listeners
		const listener = callback as PageListener
		list.push(listener)

		const stop = () => {
			const index = list.indexOf(listener)

			if (index !== -1) {
				list.splice(index, 1)
			}

			signal?.removeEventListener("abort", stop)
		}

		signal?.addEventListener("abort", stop, { once: true })
		return stop
	},

	init(...args: InitArgs) {
		document.dispatchEvent(new CustomEvent("btroblox/init", { detail: forPage(args) }))
	},
}

type AnyHandler = (data: unknown, respond: Responder<unknown>, port: chrome.runtime.Port) => unknown
type Handlers = { [K in BackgroundMessage]?: MessageHandler<K> }

export const contentScript = {
	handlers: new Map<string, AnyHandler>(),
	ports: [] as chrome.runtime.Port[],
	/** Each handler runs through this. Settings set it to wait until they're read. */
	whenReady: (run: () => void): void => run(),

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

		// Posting to a closed port throws, and Firefox can close it between the check and the post.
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

		// A page from before an update can ask for a message this version no longer has.
		if (!handler) {
			console.warn(`[btr] no handler for the message ${msg.name}`)
			respond(undefined)
			return
		}

		const fail = (err: unknown) => {
			console.error(err)
			respond(undefined)
		}

		this.whenReady(() => {
			try {
				const result = handler(msg.data, respond, port)

				if (result instanceof Promise) {
					void result.then(() => {
						if (!final && msg.id !== undefined) {
							if (__DEV__) {
								console.warn(`[btr] ${msg.name} ended without answering`)
							}
							respond(undefined)
						}
					}, fail)
				}
			} catch (err) {
				fail(err)
			}
		})
	},

	listen<K extends BackgroundMessage>(name: K, handler: MessageHandler<K>): void {
		if (this.handlers.has(name)) {
			console.warn(`[btr] the message ${name} already has a handler`)
			return
		}

		this.handlers.set(name, handler as unknown as AnyHandler)
	},

	listenAll(handlers: Handlers): void {
		for (const [name, handler] of Object.entries(handlers)) {
			if (handler) {
				this.listen(name as BackgroundMessage, handler as MessageHandler<BackgroundMessage>)
			}
		}
	},
}

if (__BACKGROUND__) {
	// Named ports belong to features such as src/features/creatorHubPasskeys.
	chrome.runtime.onConnect.addListener((port) => !port.name && contentScript.onPortAdded(port))
}
