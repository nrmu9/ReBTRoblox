import { showFrameNote } from "@/features/creatorHubPasskeys/frameNote"
import { showPopupView } from "@/features/creatorHubPasskeys/popupView"
import {
	FRAME_PORT,
	frameTheme,
	parseAnswer,
	parseGetMessage,
	parseWireCredential,
	parseWireRequest,
	PASSKEY_EVENTS,
	POPUP_PORT,
	popupTheme,
	popupToken,
	readDetail,
	toErrorName,
	toWireCredential,
	toWireRequest,
	type Answer,
	type FocusMessage,
	type GetMessage,
	type PasskeyErrorName,
	type PopupMessage,
	type Theme,
	type WireRequest,
} from "@/features/creatorHubPasskeys/protocol"
import { isRecord } from "@/platform/pageInput"

// The content script beside passkeyFrame.ts, Firefox only.
// It carries the frame's requests to the background.
// In the popup the background opened, it hands the request back to the page to sign.

const toPage = (type: string, message: Answer | Omit<GetMessage, "kind" | "id">) =>
	document.dispatchEvent(new CustomEvent(type, { detail: JSON.stringify(message) }))

const relayFrame = () => {
	const port = chrome.runtime.connect({ name: FRAME_PORT })
	// Only once the background has checked this is a 2-step frame in a Creator Hub tab.
	let armed = false
	let pending: number | null = null
	let removeNote: (() => void) | null = null

	const hideNote = () => {
		removeNote?.()
		removeNote = null
	}

	const answer = (message: Answer) => {
		if (message.id === pending) {
			pending = null
			hideNote()
			toPage(PASSKEY_EVENTS.answer, message)
		}
	}

	port.onMessage.addListener((message: unknown) => {
		if (isRecord(message) && message["kind"] === "armed") {
			armed = true
			return
		}

		if (isRecord(message) && message["kind"] === "opened") {
			if (pending !== null && message["id"] === pending && !removeNote) {
				const focus: FocusMessage = { kind: "focus", id: pending }
				removeNote = showFrameNote(frameTheme(location.href), () => port.postMessage(focus))
			}

			return
		}

		const parsed = parseAnswer(message)

		if (parsed) {
			answer(
				"credential" in parsed
					? { kind: "result", id: parsed.id, credential: toWireCredential(parsed.credential) }
					: { kind: "error", id: parsed.id, name: parsed.name },
			)
		} else if (pending !== null && isRecord(message) && message["id"] === pending) {
			answer({ kind: "error", id: pending, name: "NotAllowedError" })
		}
	})

	port.onDisconnect.addListener(() => {
		void chrome.runtime.lastError
		armed = false
		hideNote()

		if (pending !== null) {
			answer({ kind: "error", id: pending, name: "NotAllowedError" })
		}
	})

	document.addEventListener(PASSKEY_EVENTS.get, (ev) => {
		const message = armed && pending === null ? parseGetMessage(readDetail(ev)) : null

		if (!message) {
			return
		}

		ev.preventDefault()
		pending = message.id
		const get: GetMessage = { kind: "get", id: message.id, request: toWireRequest(message.request) }
		port.postMessage(get)
	})
}

/** WebAuthn needs the document focused, and the password manager's shim needs the page loaded. */
const whenReady = (run: () => void) => {
	const focused = () => {
		if (document.hasFocus()) {
			run()
		} else {
			window.addEventListener("focus", run, { once: true })
		}
	}

	if (document.readyState === "complete") {
		focused()
	} else {
		window.addEventListener("load", focused, { once: true })
	}
}

const relayPopup = (token: string, theme: Theme | null) => {
	const port = chrome.runtime.connect({ name: POPUP_PORT })
	let request: WireRequest | null = null
	let done = false
	let cancelled = false
	let signing = false
	let failure: PasskeyErrorName = "NotAllowedError"

	const reply = (message: PopupMessage) => {
		if (!done) {
			done = true
			port.postMessage(message)
		}
	}

	const sign = (wire: WireRequest) => {
		signing = true
		view.show({ kind: "waiting" })
		whenReady(() => toPage(PASSKEY_EVENTS.sign, { request: wire }))
	}

	const view = showPopupView(theme, {
		// Acts like closing the window. The background refuses the request and closes it.
		cancel() {
			if (!request) {
				cancelled = true
			} else {
				reply({ kind: "error", name: signing ? "NotAllowedError" : failure })
			}
		},
		retry() {
			if (request && !signing && !done) {
				sign(request)
			}
		},
	})

	view.show({ kind: "waiting" })

	port.onMessage.addListener((message: unknown) => {
		if (request || !isRecord(message) || message["kind"] !== "sign") {
			return
		}

		const parsed = parseWireRequest(message["request"])

		if (!parsed || cancelled) {
			reply({ kind: "error", name: "NotAllowedError" })
			return
		}

		request = toWireRequest(parsed)
		sign(request)
	})

	port.onDisconnect.addListener(() => {
		void chrome.runtime.lastError
		done = true

		// Not a window the background opened, so the page is left as it was.
		if (!request) {
			view.remove()
		}
	})

	document.addEventListener(PASSKEY_EVENTS.signed, (ev) => {
		const message = signing ? readDetail(ev) : null

		if (!isRecord(message)) {
			return
		}

		signing = false
		const credential = message["kind"] === "result" ? parseWireCredential(message["credential"]) : null

		if (credential) {
			view.show({ kind: "signed" })
			reply({ kind: "result", credential: toWireCredential(credential) })
		} else {
			failure = toErrorName(message["name"])
			view.show({ kind: "failed", name: failure })
		}
	})

	const ready: PopupMessage = { kind: "ready", token }
	port.postMessage(ready)
}

if (window.parent !== window && window.parent === window.top) {
	relayFrame()
} else if (window.top === window) {
	const token = popupToken(location.href)

	if (token) {
		relayPopup(token, popupTheme(location.href))
	}
}
