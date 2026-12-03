import { api, isApiError } from "@/api"
import { deferredPromise } from "@/util/deferred"
import { delay } from "@/util/delay"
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

// How long after the page loads Roblox's own answer is waited for, then the waits between our own asks.
const AUTH_WAITS = [3e3, 5e3, 15e3, 60e3]

/** create: the answer of Roblox's own auth request says who is signed in, or ours when that isn't seen. */
export const watchCreateSignedInUser = (wait: (ms: number) => Promise<void> = delay): Promise<void> => {
	injectScript.call("hijackAuth")

	let known = false

	const found = (userId: number) => {
		if (!known) {
			known = true
			settle(userId)
		}
	}

	injectScript.listen("onFirstAuth", (json) => {
		const userId = isRecord(json) ? json["id"] : null

		// An error says nothing about who is signed in.
		if (isId(userId)) {
			found(userId)
		}
	})

	const ask = async () => {
		for (const ms of AUTH_WAITS) {
			await wait(ms)

			if (known) {
				return
			}

			try {
				found((await api.users.authenticated()).id)
			} catch (err) {
				if (isApiError(err) && err.status === 401) {
					found(-1)
				}
			}
		}
	}

	return new Promise((resolve) => ready(() => void ask().then(resolve)))
}
