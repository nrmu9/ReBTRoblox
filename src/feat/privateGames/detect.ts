import { backgroundScript } from "@/core/messaging"
import { btrLocalStorage } from "@/core/storage"
import { SETTINGS } from "@/feat/settings"
import { gamePlaceId, privateGamePath } from "@/feat/privateGames/status"
import { rememberPageStyles } from "@/feat/privateGames/styles"

// Finding out you're opening a game Roblox won't show, and sending you to our
// page for it instead, /private-games/<placeId>.
//
// Roblox draws a private or moderated game's address as its game page with
// only "Content not accessible" in it, so that page is the usual way in. Some
// addresses Roblox sends on to its error page instead, which has no place id
// left: the last game link you clicked tells which game it was, and Robust
// Detection asks the background, which saw where the tab was sent from.

const UNAVAILABLE = "#game-details-unavailable-container"

/** A game link clicked this long ago is still the one its error page is for. */
const CLICK_TTL = 30e3
const CLICK_KEY = "privateGames.lastGameClick"

const goToPrivateGame = (placeId: number) => {
	location.replace(privateGamePath(placeId, location.pathname) + location.hash)
}

/** On a game page: if Roblox says the game isn't available, shows ours instead. */
export const watchUnavailableGame = (placeId: number) => {
	if (!SETTINGS.get("gamedetails.privateGames")) {
		return
	}

	document.$watch(UNAVAILABLE, () => {
		if (gamePlaceId(location.pathname) === placeId) {
			// This page has every stylesheet a game page has, which ours reuses.
			rememberPageStyles("game")
			goToPrivateGame(placeId)
		}
	})
}

// Kept in localStorage, not sessionStorage, as a middle click opens the game in
// a new tab, which starts with a session of its own.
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

/** Whether Roblox sent the tab here from another address, as it does from a game it won't show. */
const wasRedirected = () => {
	const [navigation] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[]
	return (navigation?.redirectCount ?? 0) > 0
}

/**
 * On every page: notes game links you click, and on Roblox's error page sends
 * you to the private game page of the game you were opening, if it can tell.
 */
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
