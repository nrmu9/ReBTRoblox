import type { EndpointName } from "@/api"
import type { StorageKey } from "@/platform/extensionStorage"
// The write guard is a test switch that stops every write to Roblox before it is sent.
// Turn it on for every world with chrome.storage.local `blockWrites: true`.
// `globalThis.BTR_BLOCK_WRITES = true` turns it on in one world.

export const BLOCK_WRITES_KEY = "blockWrites" satisfies StorageKey

/** The content script sets this on <html> so the page world sees the stored switch. */
const ATTRIBUTE = "data-btr-block-writes"

declare global {
	var BTR_BLOCK_WRITES: boolean | undefined
}

/** Kept for tests to read back. */
export interface BlockedWrite {
	/** Null for a write outside the endpoint registry. */
	endpoint: EndpointName | null
	what: string
	url: string
	at: number
}

export const blockedWrites: BlockedWrite[] = []

let stored = false
let loading: Promise<void> | null = null

const storageArea = (): chrome.storage.StorageArea | undefined => globalThis.chrome?.storage?.local

const root = (): HTMLElement | null => (typeof document === "undefined" ? null : document.documentElement)

const apply = (value: unknown) => {
	stored = value === true
	// Only extension worlds set the attribute. The page world only reads it.
	root()?.toggleAttribute(ATTRIBUTE, stored)
}

/** Safe to call from any world. */
export const loadWriteGuard = (): Promise<void> => {
	loading ??= new Promise<void>((resolve) => {
		const area = storageArea()

		if (!area) {
			resolve()
			return
		}

		try {
			area.get(BLOCK_WRITES_KEY, (data) => {
				apply(data?.[BLOCK_WRITES_KEY])
				resolve()
			})
			chrome.storage.onChanged.addListener((changes, name) => {
				if (name === "local" && changes[BLOCK_WRITES_KEY]) {
					apply(changes[BLOCK_WRITES_KEY].newValue)
				}
			})
		} catch {
			resolve()
		}
	})

	return loading
}

/** Works before the stored value has loaded. */
export const writesBlockedNow = (): boolean =>
	globalThis.BTR_BLOCK_WRITES === true || stored || !!root()?.hasAttribute(ATTRIBUTE)

export const writesBlocked = async (): Promise<boolean> => {
	await loadWriteGuard()
	return writesBlockedNow()
}

export const noteBlocked = (endpoint: EndpointName | null, what: string, url: string): void => {
	blockedWrites.push({ endpoint, what, url, at: Date.now() })
	console.warn(`[btr] write blocked before sending: ${endpoint ?? "unregistered"} (${what}) ${url}`)
}

// Lets the fetch wrapper tell the client's requests from raw writes.
const ownRequests = new WeakSet<RequestInit>()

export const markOwn = (init: RequestInit): RequestInit => {
	ownRequests.add(init)
	return init
}

export const isOwn = (init: RequestInit | undefined): boolean => !!init && ownRequests.has(init)

// A paced request's 429 goes straight back to its caller and holds nothing else.
const pacedRequests = new WeakSet<RequestInit>()

export const markPaced = (init: RequestInit): RequestInit => {
	pacedRequests.add(init)
	return init
}

export const isPaced = (init: RequestInit | undefined): boolean => !!init && pacedRequests.has(init)

export const isReadMethod = (method: string): boolean => {
	const upper = method.toUpperCase()
	return upper === "GET" || upper === "HEAD" || upper === "OPTIONS"
}

export const isRobloxHost = (host: string): boolean => host === "roblox.com" || host.endsWith(".roblox.com")
