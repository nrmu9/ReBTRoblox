import { storage } from "@/platform/extensionStorage"
import { delay } from "@/util"

// Chrome stops a worker idle for about 30 seconds. Any extension call resets that.
const AWAKE_EVERY = 10e3

export const awakeDelay = async (ms: number): Promise<void> => {
	const until = Date.now() + ms

	for (let left = ms; left > 0; left = until - Date.now()) {
		await delay(Math.min(left, AWAKE_EVERY))

		if (until - Date.now() > 0) {
			await storage.get("activityLevel")
		}
	}
}
