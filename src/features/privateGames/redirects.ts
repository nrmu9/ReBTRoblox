import { contentScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { gamePlaceId } from "@/features/privateGames/status"
import { MINUTE } from "@/util/time"

// Roblox can redirect a game's address to an error page with no place id. The place id is noted per tab.

/** Short because the error page asks as soon as it loads. */
const REDIRECT_TTL = MINUTE

const redirects = new Map<number, { placeId: number; at: number }>()

const pathOf = (url: string): string => {
	try {
		return new URL(url).pathname
	} catch {
		return ""
	}
}

const noteRedirect = (details: chrome.webRequest.OnBeforeRedirectDetails) => {
	// A service worker woken by this redirect hasn't loaded the settings yet. It notes the redirect anyway.
	if (SETTINGS.loaded && !SETTINGS.get("gamedetails.privateGamesRobust")) {
		return
	}

	const placeId = gamePlaceId(pathOf(details.url))

	// A redirect to another game address is only Roblox adding the name or dropping a locale.
	if (placeId && details.tabId >= 0 && gamePlaceId(pathOf(details.redirectUrl)) === null) {
		redirects.set(details.tabId, { placeId, at: Date.now() })
	}
}

if (__BACKGROUND__ && chrome.webRequest) {
	// Registered at startup because a service worker only wakes for listeners added then.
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
