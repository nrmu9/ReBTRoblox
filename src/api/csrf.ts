// Roblox's CSRF token, one per world: read from the page when there is one, else handed out on a 403.

// Written as Roblox's own client writes it.
export const CSRF_HEADER = "X-CSRF-TOKEN"

export interface CsrfStore {
	get(): string
	/** A token Roblox handed back, replacing the one it refused. */
	set(token: string): void
	/** A token from elsewhere (the page or another world), taken only if we have none. */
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

/** This world's token. */
export const CSRF = csrfStore()
