import {
	FRAME_PORT,
	parseAnswer,
	parseGetMessage,
	parseWireCredential,
	parseWireRequest,
	PASSKEY_EVENTS,
	POPUP_PORT,
	popupToken,
	readDetail,
	toErrorName,
	toWireCredential,
	toWireRequest,
	type Answer,
	type GetMessage,
	type PasskeyRequest,
	type PopupMessage,
} from "@/features/creatorHubPasskeys/protocol"
import { isRecord } from "@/platform/pageInput"

// The content script beside passkeyFrame.ts (Firefox only): it carries the frame's requests to the
// background, and in the popup the background opened, the request back to the page to sign.

const toPage = (type: string, message: Answer | Omit<GetMessage, "kind" | "id">) =>
	document.dispatchEvent(new CustomEvent(type, { detail: JSON.stringify(message) }))

const relayFrame = () => {
	const port = chrome.runtime.connect({ name: FRAME_PORT })
	// Only once the background has checked this is a 2-step frame in a Creator Hub tab.
	let armed = false
	let pending: number | null = null

	const answer = (message: Answer) => {
		if (message.id === pending) {
			pending = null
			toPage(PASSKEY_EVENTS.answer, message)
		}
	}

	port.onMessage.addListener((message: unknown) => {
		if (isRecord(message) && message["kind"] === "armed") {
			armed = true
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

const PROMPT_CSS = `
:host { all: initial; position: fixed; inset: 0; z-index: 2147483647; }
div { box-sizing: border-box; height: 100%; display: flex; flex-direction: column; justify-content: center;
	gap: 10px; padding: 24px; background: #fff; color: #1a1a1a; font: 15px/1.4 system-ui, sans-serif; text-align: center; }
strong { font-size: 17px; }
small { color: #5f6368; }
@media (prefers-color-scheme: dark) { div { background: #1f2023; color: #f2f2f2; } small { color: #a8abb0; } }
`

const showPrompt = () => {
	const host = document.createElement("div")
	const shadow = host.attachShadow({ mode: "closed" })
	const style = document.createElement("style")
	const box = document.createElement("div")
	const title = document.createElement("strong")
	const note = document.createElement("small")

	style.textContent = PROMPT_CSS
	title.textContent = "Confirm your passkey for Roblox's 2-step verification…"
	note.textContent = "ReBTRoblox opened this window for the Creator Hub. It closes by itself."
	box.append(title, note)
	shadow.append(style, box)
	document.documentElement.append(host)
	// The challenge page under it would otherwise show a scrollbar.
	document.documentElement.style.setProperty("overflow", "hidden", "important")
	document.title = "Confirm your passkey"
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

const relayPopup = (token: string) => {
	const port = chrome.runtime.connect({ name: POPUP_PORT })
	let request: PasskeyRequest | null = null
	let done = false

	const reply = (message: PopupMessage) => {
		if (!done) {
			done = true
			port.postMessage(message)
		}
	}

	port.onMessage.addListener((message: unknown) => {
		if (request || !isRecord(message) || message["kind"] !== "sign") {
			return
		}

		request = parseWireRequest(message["request"])

		if (!request) {
			reply({ kind: "error", name: "NotAllowedError" })
			return
		}

		const wire = toWireRequest(request)
		showPrompt()
		whenReady(() => toPage(PASSKEY_EVENTS.sign, { request: wire }))
	})

	port.onDisconnect.addListener(() => {
		void chrome.runtime.lastError
		done = true
	})

	document.addEventListener(PASSKEY_EVENTS.signed, (ev) => {
		const message = request ? readDetail(ev) : null

		if (!isRecord(message)) {
			return
		}

		const credential = message["kind"] === "result" ? parseWireCredential(message["credential"]) : null

		reply(
			credential
				? { kind: "result", credential: toWireCredential(credential) }
				: { kind: "error", name: toErrorName(message["name"]) },
		)
	})

	const ready: PopupMessage = { kind: "ready", token }
	port.postMessage(ready)
}

if (window.parent !== window && window.parent === window.top) {
	relayFrame()
} else if (window.top === window) {
	const token = popupToken(location.href)

	if (token) {
		relayPopup(token)
	}
}
