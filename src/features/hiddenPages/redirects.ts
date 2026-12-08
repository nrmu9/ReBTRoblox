import { contentScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { type HiddenTarget, redirectTarget } from "@/features/hiddenPages/paths"
import { MINUTE } from "@/util/time"

// A banned profile or hidden item redirects to a page with no id. The target is noted per tab.

/** The page redirected to asks as soon as it loads. */
const REDIRECT_TTL = MINUTE

const redirects = new Map<number, { target: HiddenTarget; at: number }>()

const pathOf = (url: string): string => {
	try {
		return new URL(url).pathname
	} catch {
		return ""
	}
}

const wanted = (target: HiddenTarget): boolean =>
	// A service worker woken by this redirect hasn't loaded the settings yet. It notes the redirect anyway.
	!SETTINGS.loaded ||
	SETTINGS.get(target.kind === "user" ? "profile.bannedProfiles" : "itemdetails.hiddenItems")

const noteRedirect = (details: chrome.webRequest.OnBeforeRedirectDetails) => {
	const target =
		details.tabId >= 0 ? redirectTarget(pathOf(details.url), pathOf(details.redirectUrl)) : null

	if (target && wanted(target)) {
		redirects.set(details.tabId, { target, at: Date.now() })
	}
}

if (__BACKGROUND__ && chrome.webRequest) {
	const hosts = ["www.roblox.com", "web.roblox.com"]
	const paths = ["/users/*", "/*/users/*", "/catalog/*", "/*/catalog/*", "/bundles/*", "/*/bundles/*"]

	// Registered at startup because a service worker only wakes for listeners added then.
	chrome.webRequest.onBeforeRedirect.addListener(noteRedirect, {
		urls: hosts.flatMap((host) => paths.map((path) => `*://${host}${path}`)),
		types: ["main_frame"],
	})

	contentScript.listen("hiddenPageRedirect", (_, respond, port) => {
		const tabId = port.sender?.tab?.id
		const noted = tabId === undefined ? undefined : redirects.get(tabId)

		if (tabId !== undefined) {
			redirects.delete(tabId)
		}

		respond(noted && Date.now() - noted.at < REDIRECT_TTL ? noted.target : null)
	})
}
