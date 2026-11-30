import { deferredPromise } from "@/util/deferred"
import { isNewShell } from "@/dom/hydration"
import { injectScript } from "@/platform/messaging"
import { isId, isRecord } from "@/platform/pageInput"
import { ready } from "@/util"
import { waitFor } from "@/dom/watch"

/** The signed-in user's id, -1 when signed out or not known yet. */
export let loggedInUser = -1

/** Resolves once it is known who is signed in: their id, or -1. */
export const loggedInUserPromise = deferredPromise<number>()

// The new shell takes this long at most to show the link to your own profile.
const SHELL_LINK_WAIT = 10e3

export const setLoggedInUser = (userId: number): void => {
	loggedInUser = userId
}

const settle = (userId: number): void => {
	loggedInUser = userId
	loggedInUserPromise.$resolve(userId)
}

/** www: Roblox's user-data meta, or in the new shell the top bar's link to your own profile. */
export const watchSignedInUser = (): void => {
	void waitFor<HTMLMetaElement>('head meta[name="user-data"]').then((meta) => {
		if (meta) {
			const userId = Number(meta.dataset["userid"])
			settle(Number.isSafeInteger(userId) ? userId : -1)
		}
	})

	void waitFor<HTMLAnchorElement>('#header a[href^="/users/"][href$="/profile"]').then((link) => {
		const userId = Number(link?.getAttribute("href")?.split("/")[2])

		if (link && isNewShell() && Number.isSafeInteger(userId) && userId > 0) {
			settle(userId)
		}
	})

	ready(() => {
		if (!isNewShell() || !document.body.classList.contains("logged-in")) {
			loggedInUserPromise.$resolve(-1)
		} else {
			// Signed out after all, if the link never shows.
			setTimeout(() => loggedInUserPromise.$resolve(-1), SHELL_LINK_WAIT)
		}
	})
}

/** create: the first answer of Roblox's own auth request says who is signed in. */
export const watchCreateSignedInUser = (): void => {
	injectScript.call("hijackAuth")

	let authed = false

	injectScript.listen("onFirstAuth", (json) => {
		if (authed) {
			return
		}

		authed = true
		const userId = isRecord(json) ? json["id"] : -1
		settle(isId(userId) ? userId : -1)
	})
}
