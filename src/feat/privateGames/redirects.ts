import { IS_BACKGROUND_PAGE } from "@/core/env"
import { contentScript } from "@/core/messaging"
import { SETTINGS } from "@/feat/settings"
import { gamePlaceId } from "@/feat/privateGames/status"

// The background half of Robust Private Game Detection. Roblox can answer a
// game's address by sending the tab on to an error page, which has no place id
// left in its address. This notes, per tab, which game a tab was sent away
// from, so the error page can still tell what you were opening.

/** How long a noted redirect stays good: the error page asks as soon as it loads. */
const REDIRECT_TTL = 60e3

const redirects = new Map<number, { placeId: number; at: number }>()

const pathOf = (url: string): string => {
	try {
		return new URL(url).pathname
	} catch {
		return ""
	}
}

const noteRedirect = (details: chrome.webRequest.OnBeforeRedirectDetails) => {
	// A service worker just woken by this redirect hasn't read the settings yet,
	// so until it has, it notes the redirect anyway: it's kept in memory, briefly.
	if (SETTINGS.loaded && !SETTINGS.get("gamedetails.privateGamesRobust")) {
		return
	}

	const placeId = gamePlaceId(pathOf(details.url))

	// A game's address sent on to another game address is only Roblox adding
	// the name or dropping a locale, not the game being unavailable.
	if (placeId && details.tabId >= 0 && gamePlaceId(pathOf(details.redirectUrl)) === null) {
		redirects.set(details.tabId, { placeId, at: Date.now() })
	}
}

if (IS_BACKGROUND_PAGE && chrome.webRequest) {
	// Registered at startup, as a service worker only wakes for listeners
	// added then. It only reads the addresses of tabs opening a game page.
	chrome.webRequest.onBeforeRedirect.addListener(noteRedirect, {
		urls: ["*://www.roblox.com/games/*", "*://www.roblox.com/*/games/*"],
		types: ["main_frame"],
	})

	contentScript.listen("privateGameRedirect", (_, respond, port) => {
		const tabId = port.sender?.tab?.id
		const noted = tabId === undefined ? undefined : redirects.get(tabId)

		if (tabId !== undefined) {
			redirects.delete(tabId)
		}

		respond(noted && Date.now() - noted.at < REDIRECT_TTL ? noted.placeId : null)
	})
}
