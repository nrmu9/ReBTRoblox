// React re-renders server HTML that changed before it hydrates. The page script marks <html> once hydrated.

export const HYDRATED = "data-btr-hydrated"

/** The page script marks the page even when it gives up, so both sides share this deadline. */
export const HYDRATION_GIVE_UP = 10_000

// Only for when the page script never runs.
const GIVE_UP = HYDRATION_GIVE_UP + 5000

let released = false
let started = false
const waiting: Array<() => void> = []

const release = () => {
	if (released) {
		return
	}

	released = true

	for (const callback of waiting.splice(0)) {
		try {
			callback()
		} catch (err) {
			console.error("[btr] hydration callback failed", err)
		}
	}
}

/** Roblox's server-rendered page shell. */
export const isNewShell = (): boolean => {
	const body = document.body
	return (
		!!body &&
		!body.classList.contains("rbx-body") &&
		(body.classList.contains("nav-slots") || !!document.querySelector("main > #header"))
	)
}

const settled = (): boolean => {
	if (released) {
		return true
	}

	const body = document.body

	if (document.documentElement.hasAttribute(HYDRATED) || body?.classList.contains("rbx-body")) {
		release()
	}

	return released
}

const startWaiting = () => {
	if (started) {
		return
	}

	started = true
	setTimeout(release, GIVE_UP)

	new MutationObserver((_, observer) => {
		if (settled()) {
			observer.disconnect()
		}
	}).observe(document.documentElement, {
		attributes: true,
		attributeFilter: [HYDRATED],
		childList: true,
	})

	const notNewShell = () => {
		if (!isNewShell()) {
			release()
		}
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", notNewShell, { once: true })
	} else {
		notNewShell()
	}
}

export const mustWait = (element: Element): boolean => {
	if (settled()) {
		return false
	}

	const body = document.body

	// React doesn't check the head, body or root, and only their attributes change.
	if (!body || element === body || !body.contains(element) || !isNewShell()) {
		return false
	}

	startWaiting()
	return true
}

export const whenHydrated = (callback: () => void): void => {
	if (settled()) {
		callback()
		return
	}

	waiting.push(callback)
	startWaiting()
}
