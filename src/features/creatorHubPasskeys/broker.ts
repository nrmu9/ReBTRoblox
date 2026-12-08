import {
	DEFAULT_TIMEOUT,
	frameTheme,
	isAssertionFor,
	isFrameSender,
	MAX_TIMEOUT,
	parseFocusMessage,
	parseGetMessage,
	parseWireCredential,
	popupUrl,
	toErrorName,
	toWireCredential,
	toWireRequest,
	type Answer,
	type FrameReply,
	type PasskeyErrorName,
	type PasskeyRequest,
	type PopupReply,
	type Theme,
} from "@/features/creatorHubPasskeys/protocol"
import { isRecord } from "@/platform/pageInput"

// The background side takes one request at a time from Roblox's 2-step frame in a Creator Hub tab.
// It signs each one in a popup window that it opens on a one-time URL and closes again.

export interface Opener {
	readonly id?: number | undefined
	readonly url?: string | undefined
	readonly windowId?: number | undefined
	readonly incognito?: boolean | undefined
}

/** What the broker uses of a runtime.Port. */
export interface BrokerPort {
	readonly sender?:
		| {
				readonly frameId?: number | undefined
				readonly url?: string | undefined
				readonly tab?: Opener | undefined
		  }
		| undefined
	postMessage(message: unknown): void
	disconnect(): void
	readonly onMessage: { addListener(listener: (message: unknown) => void): void }
	readonly onDisconnect: { addListener(listener: () => void): void }
}

export interface Popup {
	readonly windowId: number
	readonly tabId: number
}

export interface BrokerHost {
	/** The Creator Hub's master switch and create.fixPasskeys. */
	isOn(): Promise<boolean>
	/** Asks the tab's top page whether Roblox's 2-step frame is showing. */
	isFrameShowing(tabId: number): Promise<boolean>
	openPopup(url: string, opener: Opener): Promise<Popup | null>
	closePopup(windowId: number): void
	focusPopup(windowId: number): void
	/** setTimeout that returns its clear function. */
	after(ms: number, run: () => void): () => void
}

interface Session {
	readonly frame: BrokerPort
	readonly id: number
	readonly request: PasskeyRequest
	readonly token: string
	readonly url: string
	readonly opened: Promise<Popup | null>
	popup: Popup | null
	popupPort: BrokerPort | null
	clearTimer: (() => void) | null
	done: boolean
}

/** How long the popup shows its check mark before it closes. */
export const SIGNED_CLOSE_DELAY = 800

const newToken = (): string =>
	Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join(
		"",
	)

/** Posting to a port that just closed throws. */
const post = (port: BrokerPort, message: FrameReply | PopupReply) => {
	try {
		port.postMessage(message)
	} catch {
		// Already gone. Its disconnect listener cleans up.
	}
}

export const createBroker = (host: BrokerHost) => {
	let active: Session | null = null

	const finish = (session: Session, answer: Answer | null, closeDelay = 0) => {
		if (session.done) {
			return
		}

		session.done = true
		session.clearTimer?.()

		if (active === session) {
			active = null
		}

		if (answer) {
			post(session.frame, answer)
		}

		const { popup } = session

		if (popup && closeDelay > 0) {
			host.after(closeDelay, () => host.closePopup(popup.windowId))
		} else if (popup) {
			host.closePopup(popup.windowId)
		}
	}

	const refuse = (session: Session, name: PasskeyErrorName = "NotAllowedError") =>
		finish(session, { kind: "error", id: session.id, name })

	const start = async (
		frame: BrokerPort,
		opener: Opener,
		id: number,
		request: PasskeyRequest,
		theme: Theme | null,
	) => {
		if (active || opener.id === undefined) {
			post(frame, { kind: "error", id, name: "NotAllowedError" })
			return
		}

		const token = newToken()
		let opened!: (popup: Popup | null) => void
		const session: Session = {
			frame,
			id,
			request,
			token,
			url: popupUrl(token, theme),
			opened: new Promise((resolve) => (opened = resolve)),
			popup: null,
			popupPort: null,
			clearTimer: null,
			done: false,
		}
		active = session

		if (!(await host.isOn()) || !(await host.isFrameShowing(opener.id))) {
			opened(null)
			refuse(session)
			return
		}

		if (session.done) {
			opened(null)
			return
		}

		session.clearTimer = host.after(Math.min(request.timeout ?? DEFAULT_TIMEOUT, MAX_TIMEOUT), () =>
			refuse(session),
		)

		const popup = await host.openPopup(session.url, opener).catch(() => null)
		session.popup = popup
		opened(popup)

		if (!popup) {
			refuse(session)
		} else if (session.done) {
			host.closePopup(popup.windowId)
		} else {
			post(frame, { kind: "opened", id })
		}
	}

	return {
		/** A content script in a challenge frame, once per frame document. */
		onFramePort(port: BrokerPort) {
			const { sender } = port
			const opener = sender?.tab

			if (!isFrameSender(sender) || !opener) {
				port.disconnect()
				return
			}

			let connected = true

			port.onDisconnect.addListener(() => {
				connected = false

				if (active?.frame === port) {
					finish(active, null)
				}
			})

			port.onMessage.addListener((message) => {
				const get = parseGetMessage(message)

				if (get) {
					void start(port, opener, get.id, get.request, frameTheme(sender?.url))
					return
				}

				// Only the frame that asked can raise its popup.
				const focus = parseFocusMessage(message)
				const session = active

				if (focus !== null && session?.frame === port && session.id === focus && session.popup) {
					host.focusPopup(session.popup.windowId)
				}
			})

			void host.isOn().then((on) => {
				if (!connected) {
					return
				}

				if (on) {
					post(port, { kind: "armed" })
				} else {
					port.disconnect()
				}
			})
		},

		/** The popup's content script, which must be in the window opened for the current request. */
		onPopupPort(port: BrokerPort) {
			const session = active
			const sender = port.sender

			if (!session || sender?.frameId !== 0 || sender.url !== session.url) {
				port.disconnect()
				return
			}

			port.onDisconnect.addListener(() => {
				if (session.popupPort === port) {
					refuse(session)
				}
			})

			port.onMessage.addListener(async (message) => {
				if (session.done || !isRecord(message)) {
					return
				}

				if (message["kind"] === "ready") {
					const popup = await session.opened

					if (
						session.done ||
						session.popupPort ||
						!popup ||
						popup.tabId !== sender.tab?.id ||
						message["token"] !== session.token
					) {
						port.disconnect()
						return
					}

					session.popupPort = port
					post(port, { kind: "sign", request: toWireRequest(session.request) })
					return
				}

				if (session.popupPort !== port) {
					return
				}

				if (message["kind"] === "result") {
					const credential = parseWireCredential(message["credential"])

					if (credential && isAssertionFor(credential, session.request)) {
						finish(
							session,
							{ kind: "result", id: session.id, credential: toWireCredential(credential) },
							SIGNED_CLOSE_DELAY,
						)
					} else {
						refuse(session)
					}
				} else if (message["kind"] === "error") {
					refuse(session, toErrorName(message["name"]))
				}
			})
		},

		/** The user closed the popup. The frame gets NotAllowedError, so Roblox offers to try again. */
		onWindowRemoved(windowId: number) {
			if (active?.popup?.windowId === windowId) {
				refuse(active)
			}
		},
	}
}

export type PasskeyBroker = ReturnType<typeof createBroker>
