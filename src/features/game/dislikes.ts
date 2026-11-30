import { defineFeature } from "@/runtime/define"
import { btrLocalStorage } from "@/platform/localStorage"
import { GAME } from "@/features/game/dom"

/** Read from the vote buttons, as there is no list of your votes to ask for. */
export const dislikeTrackingFeature = defineFeature({
	id: "dislikeTracking",
	pages: "gamedetails",
	run(ctx) {
		ctx.watch<HTMLElement>(
			GAME.voting,
			(section) => {
				const placeId = section.dataset["targetId"]

				if (!placeId) {
					return
				}

				const update = () => {
					// Read on every change, so it settles on the vote once it has loaded.
					const disliked = !!section.querySelector(".icon-dislike.selected")
					const list = new Set(btrLocalStorage.getItem<string[]>("dislikedPlaces") ?? [])

					if (disliked !== list.has(placeId)) {
						if (disliked) {
							list.add(placeId)
						} else {
							list.delete(placeId)
						}

						btrLocalStorage.setItem("dislikedPlaces", [...list])
					}
				}

				ctx.observe(section, { subtree: true, attributes: true, attributeFilter: ["class"] }, update)
				update()
			},
			{ once: true },
		)
	},
})
