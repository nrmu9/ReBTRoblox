import { defineFeature } from "@/core/features/define"
import { ContextMenu } from "@/feat/contextMenu"
import { GAME, gameMeta } from "@/feat/game/dom"
import { onMouseEnter } from "@/core/elements"

/** Right-click entries for the game's links and for each server's id. */
export const gameContextMenuFeature = defineFeature({
	id: "gameContextMenu",
	settings: "gamedetails.enabled",
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const page = await ctx.waitFor<HTMLElement>(GAME.page)

		if (!page) {
			return
		}

		ctx.watch<HTMLElement>(
			"#game-instances",
			(games) =>
				onMouseEnter(games, ".game-server-join-btn", (btn: HTMLElement) => {
					const instanceId = btn.dataset.btrInstanceId

					if (instanceId) {
						ContextMenu.setCustomContextMenu(btn, { instanceId })
					}
				}),
			{ root: page, once: true },
		)

		const meta = await gameMeta(ctx)

		if (meta) {
			ContextMenu.setCustomContextMenu(document.documentElement, {
				copyParent: true,
				placeLink: meta.dataset.placeId,
				universeLink: meta.dataset.universeId,
			})
		}
	},
})
