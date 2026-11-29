import { defineFeature } from "@/core/features/define"
import { btrLocalStorage } from "@/core/storage"
import { getJson } from "@/core/util"
import { loggedInUserPromise } from "@/pages/common"

// Subscribing or cancelling shows up within a day.
const MEMBERSHIP_KEPT_FOR = 24 * 60 * 60e3

const hasPlus = async (userId: number): Promise<boolean | null> => {
	const key = `hasPlus-${userId}`
	const cached = btrLocalStorage.getItem<boolean>(key)

	if (cached !== null) {
		return cached
	}

	const answer = await getJson(`https://premiumfeatures.roblox.com/v1/users/${userId}/validate-membership`)

	if (typeof answer !== "boolean") {
		return null
	}

	btrLocalStorage.setItem(key, answer, { expires: Date.now() + MEMBERSHIP_KEPT_FOR })
	return answer
}

/** Upsells are hidden by css under this class; a subscriber keeps everything Plus gives them. */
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
