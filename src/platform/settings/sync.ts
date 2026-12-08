import type { StorageKey } from "@/platform/extensionStorage"
import { SETTINGS } from "@/platform/settings"
import { asRecord } from "@/api/check"

// Only the background writes and the newest save wins. Activity stays on this device.

const LOCAL_KEY = "btrSettings" satisfies StorageKey
const HEADER = "btrSync"
const CHUNK = "btrSync:"
// Quotas count the key plus the value's JSON in bytes: 8192 per item, 102400 in total.
const ITEM_BYTES = 8000
const TOTAL_BYTES = 100_000
const PUSH_DELAY = 3000
// Kept per device so turning sync off on one computer doesn't turn it off on all of them.
const OWN = "general.syncSettings"

interface Header {
	format: number
	savedAt: number
	chunks: number
}

interface LocalPayload {
	format: number
	values: Record<string, unknown>
	savedAt?: number
}

const area = () => (chrome.storage as typeof chrome.storage | undefined)?.sync ?? null

/** Null when it failed or sync is not there. */
const call = <T>(run: (done: (value: T) => void) => void) =>
	new Promise<T | null>((resolve) => {
		try {
			run((value) => resolve(chrome.runtime.lastError ? null : value))
		} catch {
			resolve(null)
		}
	})

const act = (run: (done: () => void) => void) =>
	new Promise<boolean>((resolve) => {
		try {
			run(() => resolve(!chrome.runtime.lastError))
		} catch {
			resolve(false)
		}
	})

const attempt = (run: (done: () => void) => void) =>
	new Promise<string | null>((resolve) => {
		try {
			run(() =>
				resolve(chrome.runtime.lastError ? (chrome.runtime.lastError.message ?? "failed") : null),
			)
		} catch (err) {
			resolve(String(err))
		}
	})

const enabled = () => SETTINGS.get(OWN) !== false

const withoutOwn = (values: Record<string, unknown>) => {
	const { [OWN]: _own, ...rest } = values
	return rest
}

// Chrome also escapes < and the line separators.
const jsonBytes = (code: number): number =>
	code === 0x3c || code === 0x2028 || code === 0x2029 || (code >= 0xd800 && code <= 0xdfff)
		? 6
		: code < 0x80
			? 1
			: code < 0x800
				? 2
				: code < 0x10000
					? 3
					: 4

const escapedBytes = (code: number): number =>
	code === 0x22 ||
	code === 0x5c ||
	code === 0x08 ||
	code === 0x09 ||
	code === 0x0a ||
	code === 0x0c ||
	code === 0x0d
		? 2
		: code < 0x20
			? 6
			: jsonBytes(code)

export const itemBytes = (key: string, value: unknown): number => {
	let bytes = 0

	for (const char of key + (JSON.stringify(value) ?? "")) {
		bytes += jsonBytes(char.codePointAt(0) ?? 0)
	}

	return bytes
}

export const toChunks = (text: string, maxBytes = ITEM_BYTES): string[] => {
	// The quotes and the longest key.
	const budget = maxBytes - 2 - `${CHUNK}999`.length
	const pieces: string[] = []
	let start = 0
	let bytes = 0
	let index = 0

	for (const char of text) {
		const size = escapedBytes(char.codePointAt(0) ?? 0)

		if (bytes + size > budget && index > start) {
			pieces.push(text.slice(start, index))
			start = index
			bytes = 0
		}

		bytes += size
		index += char.length
	}

	pieces.push(text.slice(start))
	return pieces
}

export const syncBytes = (items: Record<string, unknown>): number =>
	Object.entries(items).reduce((total, [key, value]) => total + itemBytes(key, value), 0)

export const fromChunks = (data: Record<string, unknown>, count: number): string | null => {
	let text = ""

	for (let i = 0; i < count; i++) {
		const chunk = data[CHUNK + i]

		if (typeof chunk !== "string") {
			return null
		}

		text += chunk
	}

	return text
}

/** Always true on a device's first sync. After that only when saved later, and never across formats. */
export const takesSynced = (
	local: { format: number; savedAt?: number } | null,
	synced: { format: number; savedAt: number },
	joined: boolean,
): boolean => {
	if (local && local.format !== synced.format) {
		return false
	}

	return !local || !joined || (local.savedAt ?? 0) < synced.savedAt
}

/** This device's own sync switch replaces any that came with them. */
export const mergeSynced = (
	synced: Record<string, unknown>,
	local: Record<string, unknown> | undefined,
): Record<string, unknown> => {
	const values = withoutOwn(synced)

	if (local?.[OWN] !== undefined) {
		values[OWN] = local[OWN]
	}

	return values
}

/** What was last sent, so a change that came from sync is not sent back. */
let lastSent: string | null = null
let sentChunks = 0

const readLocal = () =>
	call<Record<string, unknown>>((done) => chrome.storage.local.get(LOCAL_KEY, done)).then(
		(data) => (data?.[LOCAL_KEY] as LocalPayload | undefined) ?? null,
	)

const readSync = async () => {
	const sync = area()
	const data = sync ? await call<Record<string, unknown>>((done) => sync.get(null, done)) : null
	const header = data?.[HEADER] as Header | undefined

	if (!data || !header || !Number.isInteger(header.chunks)) {
		return null
	}

	sentChunks = Math.max(sentChunks, header.chunks)

	const text = fromChunks(data, header.chunks)

	if (text === null) {
		return null
	}

	try {
		const values = asRecord(JSON.parse(text))
		return values && { header, values, text }
	} catch {
		return null
	}
}

/** Only once joined, so a fresh device never sends its defaults first. */
const push = async (joining = false) => {
	const sync = area()
	const payload = await readLocal()

	if (!sync || !payload || !enabled() || !(joining || (await hasJoined()))) {
		return
	}

	const text = JSON.stringify(withoutOwn(payload.values ?? {}))

	if (text === lastSent) {
		return
	}

	// A restarted worker has forgotten what it sent, so it asks sync what it holds.
	if (lastSent === null) {
		const synced = await readSync()

		if (synced?.text === text && synced.header.format === payload.format) {
			lastSent = text
			return
		}
	}

	const pieces = toChunks(text)
	const chunks = pieces.length
	const items: Record<string, unknown> = Object.fromEntries(pieces.map((piece, i) => [CHUNK + i, piece]))

	items[HEADER] = {
		format: payload.format,
		savedAt: payload.savedAt ?? Date.now(),
		chunks,
	} satisfies Header

	const bytes = syncBytes(items)

	if (bytes > TOTAL_BYTES) {
		console.warn("[btr] settings are too large to sync")
		return
	}

	// Pieces left over from a longer write.
	const stale = Array.from({ length: Math.max(0, sentChunks - chunks) }, (_, i) => CHUNK + (chunks + i))
	// Stale pieces count against the quota until removed.
	const staleFirst = stale.length > 0 && bytes + stale.length * ITEM_BYTES > TOTAL_BYTES

	if (staleFirst) {
		await act((done) => sync.remove(stale, done))
	}

	const error = await attempt((done) => sync.set(items, done))

	if (error !== null) {
		console.warn("[btr] could not sync settings", error)
		return
	}

	if (stale.length && !staleFirst) {
		await act((done) => sync.remove(stale, done))
	}

	lastSent = text
	sentChunks = chunks
}

// Until set, sync wins. A fresh install's newer save would otherwise put near defaults over it.
const JOINED_KEY = "btrSyncJoined" satisfies StorageKey

const hasJoined = () =>
	call<Record<string, unknown>>((done) => chrome.storage.local.get(JOINED_KEY, done)).then(
		(data) => !!data?.[JOINED_KEY],
	)

const markJoined = () => act((done) => chrome.storage.local.set({ [JOINED_KEY]: true }, done))

const pull = async () => {
	const synced = await readSync()

	if (!synced || !enabled()) {
		return false
	}

	const local = await readLocal()

	if (!takesSynced(local, synced.header, await hasJoined())) {
		return false
	}

	const values = mergeSynced(synced.values, local?.values)

	lastSent = synced.text

	// Every context applies it from the change event, this one included.
	await act((done) =>
		chrome.storage.local.set(
			{ [LOCAL_KEY]: { format: synced.header.format, values, savedAt: synced.header.savedAt } },
			done,
		),
	)

	return true
}

let pushTimer: ReturnType<typeof setTimeout> | null = null

const schedulePush = () => {
	if (pushTimer) {
		clearTimeout(pushTimer)
	}

	pushTimer = setTimeout(() => {
		pushTimer = null
		void push()
	}, PUSH_DELAY)
}

const reconcile = async () => {
	if (!enabled()) {
		return
	}

	if (!(await pull())) {
		await push(true)
	}

	await markJoined()
}

export const startSettingsSync = (): void => {
	if (!area()) {
		return
	}

	chrome.storage.onChanged.addListener((changes, areaName) => {
		// Either can wake the worker before its settings are read.
		if (areaName === "local" && changes[LOCAL_KEY]) {
			SETTINGS.load(schedulePush)
		} else if (areaName === "sync" && changes[HEADER]) {
			SETTINGS.load(() => void pull())
		}
	})

	SETTINGS.load(() => {
		void reconcile()
		SETTINGS.onChange(OWN, () => void reconcile())
	})
}
