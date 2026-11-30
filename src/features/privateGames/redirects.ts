import { IS_BACKGROUND_PAGE } from "@/platform/env"
import { contentScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { gamePlaceId } from "@/features/privateGames/status"

// Roblox can redirect a game's address to an error page with no place id, so it's noted per tab.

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
	// A service worker just woken by this redirect hasn't read the settings yet, so notes it anyway.
	if (SETTINGS.loaded && !SETTINGS.get("gamedetails.privateGamesRobust")) {
		return
	}

	const placeId = gamePlaceId(pathOf(details.url))

	// A redirect to another game address is only Roblox adding the name or dropping a locale.
	if (placeId && details.tabId >= 0 && gamePlaceId(pathOf(details.redirectUrl)) === null) {
		redirects.set(details.tabId, { placeId, at: Date.now() })
	}
}

if (IS_BACKGROUND_PAGE && chrome.webRequest) {
	// Registered at startup, as a service worker only wakes for listeners added then.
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
