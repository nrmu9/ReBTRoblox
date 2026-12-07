import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { GAME } from "@/features/game/dom"
import { req } from "@/dom/query"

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

/** The list of the game's ... menu, made if the game has none. */
export const gameMenuList = (actions: HTMLElement): HTMLElement =>
	req(contextMenu(actions), ".rbx-popover-content .dropdown-menu")
