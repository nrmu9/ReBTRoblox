import { defineFeature } from "@/runtime/define"
import { showFriendTileSubplaces } from "@/features/social/subplaceName"

// The watch lasts the whole document. It skips tiles that already name their subplace.
let started = false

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
