import { injectScript } from "@/platform/messaging"
import { pageSignal } from "@/runtime/page"
import { field, isRecord } from "@/api/check"

/** Roblox's profiles/get answer, merged per profile by the page world (src/pageWorld/profile.ts). */
export type ProfileJson = Record<string, unknown>

/** One of its components, as Roblox sent it. */
export const componentOf = (json: ProfileJson | null | undefined, name: string): unknown =>
	field(json, "components", name)

const sent: Record<string, ProfileJson> = {}
const waiters = new Set<() => void>()
let listening = false
let clearsWith: AbortSignal | null = null

const clear = () => {
	for (const key of Object.keys(sent)) {
		delete sent[key]
	}
}

// No timeout: after a tab freeze, an expired timer could run before the queued answer.
const listen = () => {
	const signal = pageSignal()

	if (signal !== clearsWith) {
		clearsWith = signal
		signal.addEventListener("abort", clear, { once: true })
	}

	if (listening) {
		return
	}

	listening = true

	injectScript.listen("profileData", (json: unknown) => {
		// A user id, as Roblox sends it as a string or a number.
		if (
			!isRecord(json) ||
			!/^\d{1,20}$/.test(String(json["profileId"])) ||
			!isRecord(json["components"] ?? {})
		) {
			return
		}

		sent[String(json["profileId"])] = json

		// A check removes itself, which a Set's iterator allows.
		for (const check of waiters) {
			check()
		}
	})
}

/** What the page has sent for this profile so far; cleared when Roblox swaps the page. */
export const profileSent = (profileId: string): ProfileJson | undefined => {
	listen()
	return sent[profileId]
}

/** Resolves once the page has sent this component of the profile. */
export const waitForComponent = (profileId: string, component: string): Promise<ProfileJson> => {
	listen()

	return new Promise((resolve) => {
		const check = () => {
			const json = sent[profileId]

			if (json && componentOf(json, component)) {
				waiters.delete(check)
				resolve(json)
			}
		}

		waiters.add(check)
		check()
	})
}

/** The answers may already have come and gone before anything listened. */
export const requestProfileData = (profileId: string): void => {
	listen()
	injectScript.send("requestProfileData", profileId)
}
