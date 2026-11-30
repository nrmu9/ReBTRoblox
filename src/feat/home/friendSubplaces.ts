import { defineFeature } from "@/core/features/define"
import { showFriendTileSubplaces } from "@/feat/social/subplaceName"

// Its watch lasts the whole document and skips tiles that already name their subplace.
let started = false

/** A friend's tile on Home names the subplace they're in. */
export const friendTileSubplacesFeature = defineFeature({
	id: "friendTileSubplaces",
	settings: "profile.currentSubplace",
	pages: "home",
	live: false,
	run() {
		if (!started) {
			started = true
			showFriendTileSubplaces()
		}
	},
})
