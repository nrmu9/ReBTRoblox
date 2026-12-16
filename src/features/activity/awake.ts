import { storage } from "@/platform/extensionStorage"
import { delay } from "@/util"

// Chrome stops a worker idle for about 30 seconds. Any extension call resets that.
const AWAKE_EVERY = 10e3

const stayAwake = () => storage.get("activityLevel")

/** For long work that makes no extension calls, such as database writes. */
export const keepAwake = async <T>(work: Promise<T>): Promise<T> => {
	const timer = setInterval(() => void stayAwake(), AWAKE_EVERY)

	try {
		return await work
	} finally {
		clearInterval(timer)
	}
}

export const awakeDelay = async (ms: number): Promise<void> => {
	const until = Date.now() + ms

	for (let left = ms; left > 0; left = until - Date.now()) {
		await delay(Math.min(left, AWAKE_EVERY))

		if (until - Date.now() > 0) {
			await stayAwake()
		}
	}
}
