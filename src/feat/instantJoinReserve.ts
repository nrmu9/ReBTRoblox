import { IS_BACKGROUND_PAGE } from "@/core/env"
import { contentScript } from "@/core/messaging"
import { asRobloxClient, CLIENT_USER_AGENT } from "@/core/netRules"
import { delay } from "@/core/util"

// The background half of Instant Join (src/feat/instantJoin.ts): asking
// Roblox's join service to play with someone, as its client does when you join
// them, which keeps a place for you in their server while the client starts.

/** How many times, a second apart, the join service is asked to keep a place. */
const RESERVATIONS = 10
const RESERVATION_GAP = 1000

const PLAY_WITH_USER = "https://gamejoin.roblox.com/v2/play-with-user"

// Only the client's user agent gets an answer, so they are made here, where a
// rule can set it in Chrome.

if (IS_BACKGROUND_PAGE) {
	const reserve = async (userId: number) => {
		let token = ""

		const ask = () =>
			fetch(PLAY_WITH_USER, {
				method: "POST",
				credentials: "include",
				headers: {
					"Content-Type": "application/json",
					"User-Agent": CLIENT_USER_AGENT,
					...(token ? { "X-CSRF-TOKEN": token } : {}),
				},
				body: JSON.stringify({ userIdToFollow: userId }),
			})

		await asRobloxClient(async () => {
			for (let i = 0; i < RESERVATIONS; i++) {
				const res = await ask().catch(() => null)

				// The first answer hands out the token the rest need.
				if (res?.status === 403 && res.headers.get("x-csrf-token")) {
					token = res.headers.get("x-csrf-token") ?? ""
					await ask().catch(() => null)
				}

				if (i < RESERVATIONS - 1) {
					await delay(RESERVATION_GAP)
				}
			}
		})
	}

	contentScript.listen("instantJoinReserve", (userId) => {
		if (Number.isSafeInteger(userId) && userId > 0) {
			void reserve(userId)
		}
	})
}
