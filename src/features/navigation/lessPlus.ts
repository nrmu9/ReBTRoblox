import { defineFeature } from "@/runtime/define"
import { btrLocalStorage } from "@/platform/localStorage"
import { api, orNull } from "@/api"
import { loggedInUserPromise } from "@/runtime/user"
import { DAY } from "@/util/time"
import type { UserId } from "@/api/ids"

// Subscribing or cancelling shows up within a day.
const MEMBERSHIP_KEPT_FOR = DAY

const hasPlus = async (userId: UserId): Promise<boolean | null> => {
	const key = `hasPlus-${userId}` as const
	const cached = btrLocalStorage.getItem(key)

	if (cached !== null) {
		return cached
	}

	const answer = await orNull(api.premium.isMember({ userId }))

	if (answer === null) {
		return null
	}

	btrLocalStorage.setItem(key, answer, { expires: Date.now() + MEMBERSHIP_KEPT_FOR })
	return answer
}

/** CSS hides upsells under this class. Subscribers keep everything Plus gives them. */
export const lessPlusFeature = defineFeature({
	id: "lessPlus",
	settings: "navigation.lessPlus",
	pages: "www",
	async run({ signal }) {
		const userId = await loggedInUserPromise

		if (userId <= 0 || (await hasPlus(userId)) !== false || signal.aborted) {
			return
		}

		const root = document.documentElement
		root.classList.add("btr-less-plus")
		signal.addEventListener("abort", () => root.classList.remove("btr-less-plus"), { once: true })
	},
})
