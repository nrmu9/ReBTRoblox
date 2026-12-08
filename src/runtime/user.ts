import { api, isApiError } from "@/api"
import { deferredPromise } from "@/util/deferred"
import { delay } from "@/util/delay"
import { isNewShell } from "@/dom/hydration"
import { injectScript } from "@/platform/messaging"
import { isId, isRecord } from "@/platform/pageInput"
import { ready } from "@/util"
import { waitFor } from "@/dom/watch"

/** -1 when signed out or not known yet. */
export let loggedInUser = -1

/** Resolves once the signed-in user is known. -1 when signed out. */
export const loggedInUserPromise = deferredPromise<number>()

// The new shell takes at most this long to show the link to the user's own profile.
const SHELL_LINK_WAIT = 10e3

const settle = (userId: number): void => {
	loggedInUser = userId
	loggedInUserPromise.$resolve(userId)
}

/** For www. Reads Roblox's user-data meta, or the top bar's profile link in the new shell. */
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
			// If the link never shows, the user is signed out.
			setTimeout(() => loggedInUserPromise.$resolve(-1), SHELL_LINK_WAIT)
		}
	})
}

// The first wait is for Roblox's own answer after the page loads. The rest are gaps between retries.
const AUTH_WAITS = [3e3, 5e3, 15e3, 60e3]

/** For create. Reads Roblox's own auth answer, or asks separately when that answer isn't seen. */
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
