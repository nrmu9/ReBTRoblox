import { isApiError } from "@/api"
import { delay } from "@/util"
import { isRateLimited } from "@/api/http"

/** Why a run ended before the last item, if it did. */
export type StopReason = "rateLimit" | "challenge" | "cancelled"

export interface WriteAnswer {
	ok: boolean
	/** Set when Roblox wants no more writes for now. */
	stop: Exclude<StopReason, "cancelled"> | null
}

/** A network error fails the item without stopping the run. */
export const sendWrite = async (write: () => Promise<unknown>): Promise<WriteAnswer> => {
	try {
		await write()
		return { ok: true, stop: null }
	} catch (err) {
		if (!isApiError(err)) {
			throw err
		}

		return isRateLimited(err.status)
			? { ok: false, stop: "rateLimit" }
			: { ok: false, stop: err.challenged ? "challenge" : null }
	}
}

export interface RunOptions<T> {
	/** Pause between writes so a long list never looks like a burst. */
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
		// Any other error fails the item so the run still returns a result.
		const answer = await write(item).catch((): WriteAnswer => ({ ok: false, stop: null }))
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
