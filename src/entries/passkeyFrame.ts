import {
	parseAnswer,
	parseGetOptions,
	parseWireRequest,
	PASSKEY_EVENTS,
	popupToken,
	readDetail,
	toCredential,
	toErrorName,
	toPlainCredential,
	toRequestOptions,
	toWireCredential,
	toWireRequest,
	type GetMessage,
	type PasskeyErrorName,
	type PopupMessage,
} from "@/features/creatorHubPasskeys/protocol"
import { isRecord } from "@/platform/pageInput"

// Runs in the page world of www.roblox.com's challenge page, Firefox only.
// In the Creator Hub's 2-step frame, roblox.com passkey requests go to passkeyRelay.ts.
// The relay only takes them in a Creator Hub tab.
// In the extension's popup, the request it hands over is signed with the page's own credentials.get.

const refusal = (name: PasskeyErrorName) => new DOMException("The passkey request was not allowed.", name)

const proxyFrame = () => {
	const credentials = navigator.credentials
	// Read now, after a password manager's shim has replaced it.
	const previous = credentials.get
	const waiting = new Map<number, { resolve(credential: Credential): void; reject(error: unknown): void }>()
	let lastId = 0

	document.addEventListener(PASSKEY_EVENTS.answer, (ev) => {
		const answer = parseAnswer(readDetail(ev))
		const request = answer && waiting.get(answer.id)

		if (!answer || !request) {
			return
		}

		waiting.delete(answer.id)
		const credential = "credential" in answer ? toCredential(answer.credential) : null

		if (credential) {
			request.resolve(credential)
		} else {
			request.reject(refusal("name" in answer ? answer.name : "NotAllowedError"))
		}
	})

	credentials.get = function get(options) {
		const publicKey = parseGetOptions(options)

		if (!publicKey) {
			return previous.call(credentials, options)
		}

		const message: GetMessage = { kind: "get", id: ++lastId, request: toWireRequest(publicKey) }
		const event = new CustomEvent(PASSKEY_EVENTS.get, {
			detail: JSON.stringify(message),
			cancelable: true,
		})

		// The relay cancels the event when it takes the request. It takes one at a time and only in a Creator Hub tab.
		if (document.dispatchEvent(event)) {
			return previous.call(credentials, options)
		}

		return new Promise((resolve, reject) => waiting.set(message.id, { resolve, reject }))
	}
}

const signInPopup = () => {
	let signing = false

	const reply = (message: PopupMessage) =>
		document.dispatchEvent(new CustomEvent(PASSKEY_EVENTS.signed, { detail: JSON.stringify(message) }))

	document.addEventListener(PASSKEY_EVENTS.sign, (ev) => {
		const detail = readDetail(ev)
		const request = isRecord(detail) ? parseWireRequest(detail["request"]) : null

		if (signing || !request) {
			return
		}

		signing = true

		// A password manager's shim works here because the page is top level.
		navigator.credentials
			.get({ publicKey: toRequestOptions(request) })
			.then((credential) => {
				const plain = toPlainCredential(credential)
				reply(
					plain
						? { kind: "result", credential: toWireCredential(plain) }
						: { kind: "error", name: "NotAllowedError" },
				)
			})
			.catch((ex: unknown) => reply({ kind: "error", name: toErrorName(ex) }))
			// One at a time. The popup's Try again button asks again.
			.finally(() => (signing = false))
	})
}

if (window.parent !== window && window.parent === window.top) {
	// Bitwarden adds its shim to a frame once the frame's DOM is in. This goes on top of it.
	if (document.readyState === "complete") {
		proxyFrame()
	} else {
		window.addEventListener("load", proxyFrame, { once: true })
	}
} else if (window.top === window && popupToken(location.href)) {
	signInPopup()
}
