import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { isId } from "@/platform/pageInput"
import { GAME, gameMeta } from "@/features/game/dom"
import { gameMenuList } from "@/features/game/moreMenu"
import { flipHidden } from "@/features/hiding/actions"
import type { HideEntry } from "@/features/hiding/rules"
import { isListedHidden, onListsChange } from "@/features/hiding/store"
import { req } from "@/dom/query"

const CREATOR_LINK = ".game-creator a[href]"

const creatorOf = (link: HTMLAnchorElement): HideEntry | null => {
	const match = /\/(users|groups|communities)\/(\d+)/.exec(new URL(link.href, location.href).pathname)
	const id = Number(match?.[2])

	return match && isId(id) ? { kind: match[1] === "users" ? "user" : "group", id } : null
}

/** Hide this game, or everything by its creator, from the game's ... menu. */
export const gameHideMenuFeature = defineFeature({
	id: "gameHideMenu",
	settings: "general.hiding",
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const meta = await gameMeta(ctx)
		const universeId = Number(meta?.dataset["universeId"])
		const rootPlaceId = Number(meta?.dataset["rootPlaceId"])

		if (!meta || !isId(universeId)) {
			return
		}

		const game: HideEntry = { kind: "game", id: universeId }
		const gameName = () => (meta.dataset["placeName"] ?? "").trim() || "This game"
		const gameItem = html`<li class="btr-hide-menu-item"><a href="#"></a></li>`
		const creatorItem = html`<li class="btr-hide-creator-menu-item" hidden><a href="#"></a></li>`
		let creator: HideEntry | null = null
		let creatorName = ""

		const update = () => {
			req(gameItem, "a").textContent = isListedHidden(game) ? "Unhide this game" : "Hide this game"
			req(creatorItem, "a").textContent =
				creator && isListedHidden(creator) ? "Unhide this creator" : "Hide this creator"
		}

		ctx.watch<HTMLElement>(
			GAME.callsToAction,
			(actions) => gameMenuList(actions).append(gameItem, creatorItem),
			{ once: true },
		)

		ctx.watch<HTMLAnchorElement>(
			CREATOR_LINK,
			(link) => {
				creator = creatorOf(link)
				creatorName = link.textContent?.trim().replace(/^@/, "") || "this creator"
				creatorItem.hidden = !creator
				update()
			},
			{ once: true },
		)

		const stop = onListsChange(update)
		ctx.signal.addEventListener("abort", stop, { once: true })
		update()

		// The open menu is a copy of its list, so clicks are caught here.
		ctx.on(document, "click", (ev) => {
			const target = ev.target instanceof Element ? ev.target : null
			const onGame = target?.closest(".btr-hide-menu-item a")
			const onCreator = target?.closest(".btr-hide-creator-menu-item a")

			if (!onGame && !onCreator) {
				return
			}

			ev.preventDefault()
			injectScript.call("gamedetailsCloseMenu")

			if (onGame) {
				flipHidden(game, gameName(), isId(rootPlaceId) ? rootPlaceId : undefined)
			} else if (creator) {
				flipHidden(creator, creatorName)
			}
		})
	},
})
