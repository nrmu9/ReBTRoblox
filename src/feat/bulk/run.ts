import { delay } from "@/core/util"
import { xsrfFetch } from "@/rbx/RobloxApi"

/** Why a run ended before the last item, if it did. */
export type StopReason = "rateLimit" | "challenge" | "cancelled"

export interface WriteAnswer {
	ok: boolean
	/** Set when Roblox wants no more writes for now. */
	stop: Exclude<StopReason, "cancelled"> | null
}

// Roblox asks for a captcha or 2-step check by naming a challenge in these headers.
const CHALLENGE_HEADERS = ["rblx-challenge-id", "rblx-challenge-type"]

export const readAnswer = (status: number, header: (name: string) => string | null): WriteAnswer => {
	if (status === 429) {
		return { ok: false, stop: "rateLimit" }
	}

	if (CHALLENGE_HEADERS.some((name) => header(name))) {
		return { ok: false, stop: "challenge" }
	}

	return { ok: status >= 200 && status < 300, stop: null }
}

/** One write with Roblox's CSRF token; a network error is a failed item, not a stop. */
export const sendWrite = async (url: string, method: "POST" | "DELETE"): Promise<WriteAnswer> => {
	try {
		const res = await xsrfFetch(url, { method, credentials: "include", xsrf: true })
		const answer = readAnswer(res.status, (name) => res.headers.get(name))

		// In case the challenge headers aren't readable here, Roblox also says so in the answer.
		if (res.status === 403 && !answer.stop && /challenge/i.test(await res.text().catch(() => ""))) {
			return { ok: false, stop: "challenge" }
		}

		return answer
	} catch {
		return { ok: false, stop: null }
	}
}

export interface RunOptions<T> {
	/** Pause between writes, so a long list never looks like a burst. */
	gap: number
	onStart?: (item: T, index: number) => void
	onResult?: (item: T, index: number, ok: boolean) => void
	cancelled?: () => boolean
	wait?: (ms: number) => Promise<unknown>
}

export interface RunResult {
	done: number
	failed: number
	/** How many were never tried. */
	left: number
	stoppedBy: StopReason | null
}

export const runPaced = async <T>(
	items: readonly T[],
	write: (item: T) => Promise<WriteAnswer>,
	{ gap, onStart, onResult, cancelled, wait = delay }: RunOptions<T>,
): Promise<RunResult> => {
	const result: RunResult = { done: 0, failed: 0, left: items.length, stoppedBy: null }

	for (const [index, item] of items.entries()) {
		if (index > 0) {
			await wait(gap)
		}

		if (cancelled?.()) {
			result.stoppedBy = "cancelled"
			break
		}

		onStart?.(item, index)
		const answer = await write(item)
		result.left--

		if (answer.ok) {
			result.done++
		} else {
			result.failed++
		}

		onResult?.(item, index, answer.ok)

		if (answer.stop) {
			result.stoppedBy = answer.stop
			break
		}
	}

	return result
}
