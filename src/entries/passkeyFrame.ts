import {
	CREATOR_HUB_ORIGIN,
	parseGetOptions,
	PORT_MESSAGE,
	toCredential,
	toErrorName,
	type FrameMessage,
} from "@/features/creatorHubPasskeys/protocol"
import { isId, isRecord } from "@/platform/pageInput"

// The page world of www.roblox.com's 2-step frame (Firefox only): its roblox.com passkey requests
// go to the create.roblox.com page around it, once that page hands this frame a port.

const arm = (port: MessagePort) => {
	const credentials = navigator.credentials
	// Read now, after a password manager's shim has replaced it.
	const previous = credentials.get
	const waiting = new Map<number, { resolve(credential: Credential): void; reject(error: unknown): void }>()
	let lastId = 0

	port.onmessage = ({ data }: MessageEvent<unknown>) => {
		const message = isRecord(data) ? data : {}
		const id = message["id"]
		const request = isId(id) ? waiting.get(id) : undefined

		if (!isId(id) || !request) {
			return
		}

		waiting.delete(id)
		const credential = message["kind"] === "result" ? toCredential(message["credential"]) : null

		if (credential) {
			request.resolve(credential)
		} else {
			request.reject(
				new DOMException("The passkey request was not allowed.", toErrorName(message["name"])),
			)
		}
	}

	credentials.get = function get(options) {
		const publicKey = parseGetOptions(options)

		if (!publicKey) {
			return previous.call(credentials, options)
		}

		const message: FrameMessage = { kind: "get", id: ++lastId, publicKey }

		return new Promise((resolve, reject) => {
			waiting.set(message.id, { resolve, reject })
			port.postMessage(message)
		})
	}
}

if (window.parent !== window && window.parent === window.top) {
	let armed = false

	window.addEventListener("message", (ev) => {
		const port = ev.ports[0]

		if (
			armed ||
			ev.source !== window.parent ||
			ev.origin !== CREATOR_HUB_ORIGIN ||
			!isRecord(ev.data) ||
			ev.data["type"] !== PORT_MESSAGE ||
			ev.ports.length !== 1 ||
			!port
		) {
			return
		}

		armed = true
		ev.stopImmediatePropagation()
		arm(port)
	})
}
