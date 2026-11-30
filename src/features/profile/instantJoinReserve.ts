import { api, orNull } from "@/api"
import { IS_BACKGROUND_PAGE } from "@/platform/env"
import { contentScript } from "@/platform/messaging"
import { delay } from "@/util"

// Asking to play with someone keeps a place in their server while the client starts.

/** How many times, a second apart, the join service is asked to keep a place. */
const RESERVATIONS = 10
const RESERVATION_GAP = 1000

if (IS_BACKGROUND_PAGE) {
	const reserve = async (userId: number) => {
		// Sent as the browser, as RoValra does.
		for (let i = 0; i < RESERVATIONS; i++) {
			void orNull(api.gamejoin.reserve({ userId }))

			if (i < RESERVATIONS - 1) {
				await delay(RESERVATION_GAP)
			}
		}
	}

	contentScript.listen("instantJoinReserve", (userId) => {
		if (Number.isSafeInteger(userId) && userId > 0) {
			void reserve(userId)
		}
	})
}
