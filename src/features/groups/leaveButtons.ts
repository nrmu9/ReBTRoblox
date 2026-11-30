import { defineFeature } from "@/runtime/define"
import { loggedInUserPromise } from "@/runtime/user"
import { addLeaveButtons } from "@/features/social/quickRemove"

// Its watch lasts the whole document and skips rows that already have the button.
let started = false

/** A Leave button on each community in your list. */
export const groupLeaveButtonsFeature = defineFeature({
	id: "groupLeaveButtons",
	settings: "general.quickRemove",
	pages: "groups",
	live: false,
	async run() {
		if (started) {
			return
		}

		started = true
		const userId = await loggedInUserPromise

		if (userId > 0) {
			addLeaveButtons(userId)
		}
	},
})
