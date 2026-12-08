import { api, orNull } from "@/api"
import { contentScript } from "@/platform/messaging"
import { delay } from "@/util"
import type { UserId } from "@/api/ids"

// Asking to play with someone keeps a place in their server while the client starts.

/** How many times the join service is asked to keep a place, a second apart. */
const RESERVATIONS = 10
const RESERVATION_GAP = 1000

if (__BACKGROUND__) {
	const reserve = async (userId: UserId) => {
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
