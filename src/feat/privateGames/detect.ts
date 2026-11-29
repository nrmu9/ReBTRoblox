import { backgroundScript } from "@/core/messaging"
import { btrLocalStorage } from "@/core/storage"
import { SETTINGS } from "@/feat/settings"
import { gamePlaceId, privateGamePath } from "@/feat/privateGames/status"
import { rememberPageStyles } from "@/feat/privateGames/styles"
import { waitFor } from "@/core/watch"

// Roblox's error page has no place id, so the last game link clicked tells which game it was.

const UNAVAILABLE = "#game-details-unavailable-container"

/** A game link clicked this long ago is still the one its error page is for. */
const CLICK_TTL = 30e3
const CLICK_KEY = "privateGames.lastGameClick"

const goToPrivateGame = (placeId: number) => {
	location.replace(privateGamePath(placeId, location.pathname) + location.hash)
}

export const watchUnavailableGame = (placeId: number, signal: AbortSignal) => {
	if (!SETTINGS.get("gamedetails.privateGames")) {
		return
	}

	void waitFor(UNAVAILABLE, { signal }).then((unavailable) => {
		if (unavailable && gamePlaceId(location.pathname) === placeId) {
			// This page has every stylesheet a game page has, which ours reuses.
			rememberPageStyles("game")
			goToPrivateGame(placeId)
		}
	})
}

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

export const watchGameErrorPage = async () => {
	if (!SETTINGS.get("gamedetails.privateGames")) {
		return
	}

	document.addEventListener("click", noteGameClick, true)
	document.addEventListener("auxclick", noteGameClick, true)

	if (!isErrorPage()) {
		return
	}

	const clicked = lastClickedGame()
	const placeId =
		(clicked && wasRedirected() ? clicked : null) ??
		(SETTINGS.get("gamedetails.privateGamesRobust")
			? await backgroundScript.ask("privateGameRedirect")
			: null)

	if (placeId) {
		goToPrivateGame(placeId)
	}
}
