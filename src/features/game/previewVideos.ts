import { defineFeature } from "@/runtime/define"
import { GAME } from "@/features/game/dom"

/** The carousel can't turn autoplay off, so a first play the user didn't start is paused. */
export const pausePreviewVideosFeature = defineFeature({
	id: "pausePreviewVideos",
	settings: ["gamedetails.enabled", "gamedetails.previewVideos"],
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		if (ctx.settings.get("gamedetails.previewVideos") !== "paused") {
			return
		}

		const page = await ctx.waitFor<HTMLElement>(GAME.page)
		const carousel = page && (await ctx.waitFor<HTMLElement>(GAME.carousel, { root: page }))

		if (!carousel) {
			return
		}

		let touched = false

		for (const type of ["pointerdown", "keydown"] as const) {
			ctx.on(carousel, type, () => (touched = true), { capture: true })
		}

		ctx.on(
			carousel,
			"play",
			(event) => {
				if (!touched && event.target instanceof HTMLVideoElement) {
					event.target.pause()
				}
			},
			{ capture: true, once: true },
		)
	},
})
