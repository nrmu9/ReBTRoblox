// One CSRF token per world. It comes from the page's meta tag or from Roblox's 403 answer.

// Written as Roblox's own client writes it.
export const CSRF_HEADER = "X-CSRF-TOKEN"

export interface CsrfStore {
	get(): string
	/** A token Roblox sent back with a 403. */
	set(token: string): void
	/** A token from the page or another world. Taken only when there is no working token. */
	offer(token: string | null | undefined): void
}

const fromPage = (): string =>
	(typeof document === "undefined"
		? null
		: document.querySelector<HTMLMetaElement>("meta[name='csrf-token']")?.dataset["token"]) ?? ""

export const csrfStore = (initial: () => string = fromPage): CsrfStore => {
	let token: string | null = null
	const refused = new Set<string>()

	return {
		// Read again while empty, as the page's meta tag may not be parsed yet.
		get: () => (token ||= initial()),
		set(next) {
			if (token) {
				refused.add(token)
			}
			token = next
		},
		offer(next) {
			if (next && !refused.has(next) && (!token || refused.has(token))) {
				token = next
			}
		},
	}
}

export const CSRF = csrfStore()
