import { isChallengeFrameUrl, SHOWING_QUERY } from "@/features/creatorHubPasskeys/protocol"
import { isRecord } from "@/platform/pageInput"
import { defineFeature, type FeatureContext } from "@/runtime/define"

/** Roblox's 2-step frame is a child of the body. Roblox shows it once loaded and removes it when the challenge ends. */
const isFrameShowing = (): boolean => {
	const frame = document.getElementById("challenge-frame")

	return (
		frame instanceof HTMLIFrameElement &&
		frame.parentNode === document.body &&
		isChallengeFrameUrl(frame.src) &&
		getComputedStyle(frame).visibility === "visible"
	)
}

/** Answers the background, which signs the frame's passkey request only while the frame shows. */
const answerShowing = (ctx: FeatureContext) => {
	const listener = (
		message: unknown,
		sender: chrome.runtime.MessageSender,
		respond: (answer: boolean) => void,
	) => {
		if (
			isRecord(message) &&
			message["type"] === SHOWING_QUERY &&
			sender.id === chrome.runtime.id &&
			!sender.tab
		) {
			respond(isFrameShowing())
		}
	}

	chrome.runtime.onMessage.addListener(listener)
	ctx.signal.addEventListener("abort", () => chrome.runtime.onMessage.removeListener(listener))
}

/** Password manager passkeys in the Creator Hub's 2-step frame on Firefox. See ./protocol.ts. */
export const creatorHubPasskeysFeature = defineFeature({
	id: "creatorHubPasskeys",
	pages: "create",
	settings: ["create.enabled", "create.fixPasskeys"],
	...(__PASSKEY_PROXY__ && { run: answerShowing }),
})
