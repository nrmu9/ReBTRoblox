import {
	CHALLENGE_ORIGIN,
	isChallengeFrameUrl,
	parseFrameMessage,
	PORT_MESSAGE,
	toErrorName,
	toPlainCredential,
	toRequestOptions,
	type PasskeyErrorName,
	type TopMessage,
} from "@/features/creatorHubPasskeys/protocol"
import { settingValue } from "@/pageWorld/state"

const FRAME_ID = "challenge-frame"

const isOn = () =>
	settingValue("create", "enabled") !== false && settingValue("create", "fixPasskeys") !== false

/** Roblox's 2-step frame, a child of the body that loads from www.roblox.com. */
const isChallengeFrame = (node: Node): node is HTMLIFrameElement =>
	node instanceof HTMLIFrameElement &&
	node.id === FRAME_ID &&
	node.parentNode === document.body &&
	isChallengeFrameUrl(node.src)

/** Serves one frame's passkey requests over a port only that frame's document received. */
const serveFrame = (frame: HTMLIFrameElement) => {
	const target = frame.contentWindow

	if (!target || !isOn() || !isChallengeFrame(frame)) {
		return
	}

	const { port1, port2 } = new MessageChannel()
	let pending: AbortController | null = null

	const reply = (message: TopMessage) => port1.postMessage(message)
	const refuse = (id: number, name: PasskeyErrorName = "NotAllowedError") =>
		reply({ kind: "error", id, name })

	const stop = new MutationObserver(() => {
		if (!frame.isConnected) {
			pending?.abort()
			port1.close()
			stop.disconnect()
		}
	})
	stop.observe(document.body, { childList: true })

	port1.onmessage = async (ev) => {
		const message = parseFrameMessage(ev.data)

		if (!message) {
			return
		}

		// Roblox shows the frame once it loads and removes it when the challenge ends.
		const showing =
			isOn() &&
			isChallengeFrame(frame) &&
			frame.contentWindow === target &&
			getComputedStyle(frame).visibility === "visible"

		if (!showing || pending) {
			refuse(message.id)
			return
		}

		const controller = (pending = new AbortController())

		try {
			const credential = await navigator.credentials.get({
				publicKey: toRequestOptions(message.publicKey),
				signal: controller.signal,
			})
			const plain = toPlainCredential(credential)

			if (plain) {
				reply({ kind: "result", id: message.id, credential: plain })
			} else {
				refuse(message.id)
			}
		} catch (ex) {
			refuse(message.id, toErrorName(ex))
		} finally {
			pending = null
		}
	}

	// Only a www.roblox.com document in that frame can receive it.
	target.postMessage({ type: PORT_MESSAGE }, CHALLENGE_ORIGIN, [port2])
}

const installPasskeyProxy = () => {
	const watch = () => {
		new MutationObserver((records) => {
			for (const record of records) {
				for (let i = 0; i < record.addedNodes.length; i++) {
					const node = record.addedNodes[i]

					if (node && isChallengeFrame(node)) {
						node.addEventListener("load", () => serveFrame(node), { once: true })
					}
				}
			}
		}).observe(document.body, { childList: true })
	}

	if (document.body) {
		watch()
	} else {
		document.addEventListener("DOMContentLoaded", watch, { once: true })
	}
}

export const creatorHubPasskeyFunctions = {
	creatorHubPasskeys: __PASSKEY_PROXY__ ? installPasskeyProxy : () => {},
}
