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

	// Waits for the page Roblox swapped away end with it.
	for (const stop of stops) {
		stop()
	}
}

const stops = new Set<() => void>()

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

export interface ComponentWait {
	/** Ms to wait before settling with null. */
	timeout?: number
	signal?: AbortSignal
}

/** Resolves once the page has sent this component of the profile; null past the timeout, an abort or the page. */
export const waitForComponent = (
	profileId: string,
	component: string,
	{ timeout, signal }: ComponentWait = {},
): Promise<ProfileJson | null> => {
	listen()

	return new Promise((resolve) => {
		let timer: ReturnType<typeof setTimeout> | undefined

		const done = (json: ProfileJson | null) => {
			waiters.delete(check)
			stops.delete(stop)
			clearTimeout(timer)
			signal?.removeEventListener("abort", stop)
			resolve(json)
		}

		const check = () => {
			const json = sent[profileId]

			if (json && componentOf(json, component)) {
				done(json)
				return true
			}

			return false
		}

		const stop = () => done(null)

		if (check() || signal?.aborted) {
			if (signal?.aborted) {
				stop()
			}

			return
		}

		waiters.add(check)
		stops.add(stop)
		signal?.addEventListener("abort", stop, { once: true })

		if (timeout !== undefined) {
			// Looked at once more, in case the answer is queued behind the timer after a tab freeze.
			timer = setTimeout(() => setTimeout(() => check() || stop()), timeout)
		}
	})
}

/** The answers may already have come and gone before anything listened. */
export const requestProfileData = (profileId: string): void => {
	listen()
	injectScript.send("requestProfileData", profileId)
}
