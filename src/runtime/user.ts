import { api, isApiError } from "@/api"
import { deferredPromise } from "@/util/deferred"
import { delay } from "@/util/delay"
import { isNewShell } from "@/dom/hydration"
import { injectScript } from "@/platform/messaging"
import { onFirstAuthEvent } from "@/platform/pageEvents"
import { ready } from "@/util"
import { waitFor } from "@/dom/watch"
import { MINUTE, SECOND } from "@/util/time"
import { HttpStatus } from "@/api/http"
import { toUserId, type UserId } from "@/api/ids"

const SIGNED_OUT = toUserId(-1)

/** -1 when signed out or not known yet. */
export let loggedInUser = SIGNED_OUT

/** Resolves once the signed-in user is known. -1 when signed out. */
export const loggedInUserPromise = deferredPromise<UserId>()

// The new shell takes at most this long to show the link to the user's own profile.
const SHELL_LINK_WAIT = 10 * SECOND

const settle = (userId: UserId): void => {
	loggedInUser = userId
	loggedInUserPromise.$resolve(userId)
}

/** For www. Reads Roblox's user-data meta, or the top bar's profile link in the new shell. */
export const watchSignedInUser = (): void => {
	void waitFor('head meta[name="user-data"]').then((meta) => {
		if (meta) {
			const userId = Number(meta.dataset["userid"])
			settle(Number.isSafeInteger(userId) ? toUserId(userId) : SIGNED_OUT)
		}
	})

	void waitFor('#header a[href^="/users/"][href$="/profile"]').then((link) => {
		const userId = Number(link?.getAttribute("href")?.split("/")[2])

		if (link && isNewShell() && Number.isSafeInteger(userId) && userId > 0) {
			settle(toUserId(userId))
		}
	})

	ready(() => {
		const body = document.body

		if (!body.classList.contains("logged-in")) {
			loggedInUserPromise.$resolve(SIGNED_OUT)
		} else if (isNewShell()) {
			setTimeout(() => loggedInUserPromise.$resolve(SIGNED_OUT), SHELL_LINK_WAIT)
		} else if (body.classList.contains("rbx-body") || document.querySelector('meta[name="user-data"]')) {
			loggedInUserPromise.$resolve(SIGNED_OUT)
		} else {
			// Some Next.js pages, such as gift cards, have neither the meta nor the shell's profile link.
			void api.users.authenticated().then(
				(user) => settle(user.id),
				() => loggedInUserPromise.$resolve(SIGNED_OUT),
			)
		}
	})
}

// The first wait is for Roblox's own answer after the page loads. The rest are gaps between retries.
const AUTH_WAITS = [3 * SECOND, 5 * SECOND, 15 * SECOND, MINUTE]

/** For create. Reads Roblox's own auth answer, or asks separately when that answer isn't seen. */
export const watchCreateSignedInUser = (wait: (ms: number) => Promise<void> = delay): Promise<void> => {
	injectScript.call("hijackAuth")

	let known = false

	const found = (userId: UserId) => {
		if (!known) {
			known = true
			settle(userId)
		}
	}

	// An error answer says nothing about who is signed in.
	injectScript.listen(onFirstAuthEvent, (userId) => {
		if (userId !== null) {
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
				if (isApiError(err) && err.status === HttpStatus.Unauthorized) {
					found(SIGNED_OUT)
				}
			}
		}
	}

	return new Promise((resolve) => ready(() => void ask().then(resolve)))
}
