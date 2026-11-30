import { defineFeature } from "@/runtime/define"
import { backgroundScript } from "@/platform/messaging"
import { btrLocalStorage } from "@/platform/localStorage"
import { SETTINGS } from "@/platform/settings"
import { gamePlaceId, privateGamePath } from "@/features/privateGames/status"
import { rememberPageStyles } from "@/features/privateGames/styles"
import { routePlaceId } from "@/features/game/dom"

// Roblox's error page has no place id, so the last game link clicked tells which game it was.

const UNAVAILABLE = "#game-details-unavailable-container"

/** A game link clicked this long ago is still the one its error page is for. */
const CLICK_TTL = 30e3
const CLICK_KEY = "privateGames.lastGameClick"

const goToPrivateGame = (placeId: number) => {
	location.replace(privateGamePath(placeId, location.pathname) + location.hash)
}

/** A game page Roblox says is unavailable goes to our private game page instead. */
export const unavailableGameFeature = defineFeature({
	id: "unavailableGame",
	settings: "gamedetails.privateGames",
	pages: "gamedetails",
	async run(ctx) {
		const placeId = routePlaceId(ctx)
		const unavailable = await ctx.waitFor(UNAVAILABLE)

		if (unavailable && gamePlaceId(location.pathname) === placeId) {
			// This page has every stylesheet a game page has, which ours reuses.
			rememberPageStyles("game")
			goToPrivateGame(placeId)
		}
	},
})

// Not sessionStorage, as a middle click opens a new tab with a session of its own.
const noteGameClick = (event: MouseEvent) => {
	if (event.type === "auxclick" && event.button !== 1) {
		return
	}

	const link = event.target instanceof Element ? event.target.closest("a[href]") : null
	const url = link instanceof HTMLAnchorElement ? new URL(link.href, location.href) : null
	const placeId = url && url.hostname === location.hostname ? gamePlaceId(url.pathname) : null

	if (placeId) {
		btrLocalStorage.setItem(CLICK_KEY, placeId, { expires: Date.now() + CLICK_TTL })
	}
}

const lastClickedGame = (): number | null => {
	const placeId = btrLocalStorage.getItem<unknown>(CLICK_KEY)
	btrLocalStorage.removeItem(CLICK_KEY)
	return typeof placeId === "number" && Number.isSafeInteger(placeId) ? placeId : null
}

const isErrorPage = () => /^(?:\/[a-z]{2}(?:-[a-z]{2,3})?)?\/request-error\/?$/i.test(location.pathname)

const wasRedirected = () => {
	const [navigation] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[]
	return (navigation?.redirectCount ?? 0) > 0
}

/** Roblox error page for a game you can see privately: goes to our page for it instead. */
export const privateGameRedirectFeature = defineFeature({
	id: "privateGameRedirect",
	settings: "gamedetails.privateGames",
	pages: "www",
	async run({ on, signal }) {
		on(document, "click", noteGameClick, { capture: true })
		on(document, "auxclick", noteGameClick, { capture: true })

		if (!isErrorPage()) {
			return
		}

		const clicked = lastClickedGame()
		const placeId =
			(clicked && wasRedirected() ? clicked : null) ??
			(SETTINGS.get("gamedetails.privateGamesRobust")
				? await backgroundScript.ask("privateGameRedirect")
				: null)

		if (placeId && !signal.aborted) {
			goToPrivateGame(placeId)
		}
	},
})
