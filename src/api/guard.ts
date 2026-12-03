import type { StorageKey } from "@/platform/extensionStorage"
// The write guard: a test switch that stops every write to Roblox before it is sent, in every world.
// Turn it on with chrome.storage.local `blockWrites: true`, or `globalThis.BTR_BLOCK_WRITES = true` in one world.

export const BLOCK_WRITES_KEY = "blockWrites" satisfies StorageKey

/** Set on <html> by the content script, so the page world sees the stored switch too. */
const ATTRIBUTE = "data-btr-block-writes"

declare global {
	var BTR_BLOCK_WRITES: boolean | undefined
}

/** A write the guard stopped, for tests to read back. */
export interface BlockedWrite {
	/** The endpoint's name, or null for a write outside the registry. */
	endpoint: string | null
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
	// Only extension worlds own the attribute; the page world just reads it.
	root()?.toggleAttribute(ATTRIBUTE, stored)
}

/** Reads the stored switch once and follows its changes; safe to call from any world. */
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

/** What the switch says right now, before the stored value has loaded too. */
export const writesBlockedNow = (): boolean =>
	globalThis.BTR_BLOCK_WRITES === true || stored || !!root()?.hasAttribute(ATTRIBUTE)

export const writesBlocked = async (): Promise<boolean> => {
	await loadWriteGuard()
	return writesBlockedNow()
}

export const noteBlocked = (endpoint: string | null, what: string, url: string): void => {
	blockedWrites.push({ endpoint, what, url, at: Date.now() })
	console.warn(`[btr] write blocked before sending: ${endpoint ?? "unregistered"} (${what}) ${url}`)
}

// Requests the client sends, so the fetch wrapper can tell them from raw writes.
const ownRequests = new WeakSet<RequestInit>()

export const markOwn = (init: RequestInit): RequestInit => {
	ownRequests.add(init)
	return init
}

export const isOwn = (init: RequestInit | undefined): boolean => !!init && ownRequests.has(init)

// Requests whose caller slows itself down, so a 429 goes straight back to it and holds nothing else.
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
