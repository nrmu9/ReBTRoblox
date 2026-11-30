import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { openTracked } from "@/features/activity/open"
import { keepTrackLabel } from "@/features/activity/trackMenu"
import { GAME, gameUniverseId } from "@/features/game/dom"
import { req } from "@/dom/query"

const ITEM_LINK = ".btr-track-menu-item a"

// Only games you can edit come with a ... menu, so the rest get one made Roblox's way.
const contextMenu = (actions: HTMLElement): HTMLElement => {
	const existing = actions.querySelector<HTMLElement>(GAME.contextMenu)

	if (existing) {
		return existing
	}

	const menu = html`<div id="game-context-menu">
		<button
			class="rbx-menu-item btn-generic-more-sm"
			data-toggle="popover"
			data-bind="game-context-menu"
			data-viewport=".game-calls-to-action"
		>
			<span class="icon-more"></span>
		</button>
		<div class="rbx-popover-content" data-toggle="game-context-menu">
			<ul class="dropdown-menu" role="menu"></ul>
		</div>
	</div>`

	actions.prepend(menu)
	injectScript.call("gamedetailsSetupMenu")
	return menu
}

/** Keep track of this game in Activity, from the game's ... menu. */
export const gameTrackMenuFeature = defineFeature({
	id: "gameTrackMenu",
	settings: "gamedetails.enabled",
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const universeId = await gameUniverseId(ctx)

		if (!universeId) {
			return
		}

		const item = html`<li class="btr-track-menu-item"><a href="#"></a></li>`
		keepTrackLabel(req(item, "a"), "game", universeId)

		ctx.watch<HTMLElement>(
			GAME.callsToAction,
			(actions) => req(contextMenu(actions), ".rbx-popover-content .dropdown-menu").append(item),
			{ once: true },
		)

		// The open menu is a copy of its list, so the click is caught here.
		ctx.on(document, "click", (ev) => {
			if (!(ev.target instanceof Element) || !ev.target.closest(ITEM_LINK)) {
				return
			}

			ev.preventDefault()
			injectScript.call("gamedetailsCloseMenu")
			openTracked(
				"game",
				universeId,
				document.querySelector(".game-title-container h1")?.textContent?.trim() || "Game",
			)
		})
	},
})
