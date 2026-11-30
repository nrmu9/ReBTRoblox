import type { StorageKey } from "@/platform/extensionStorage"
import { SETTINGS } from "@/platform/settings"

// Only the background writes, the newest save wins, and activity stays on this device.

const LOCAL_KEY = "btrSettings" satisfies StorageKey
const HEADER = "btrSync"
const CHUNK = "btrSync:"
// Each item may hold 8 KB with its key, and all of sync about 100 KB.
const CHUNK_CHARS = 7000
const MAX_CHARS = 90_000
const PUSH_DELAY = 3000
// Kept per device: turning sync off on one computer should not turn it off on all of them.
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

const enabled = () => SETTINGS.get(OWN) !== false

const withoutOwn = (values: Record<string, unknown>) => {
	const { [OWN]: _own, ...rest } = values
	return rest
}

export const toChunks = (text: string, size = CHUNK_CHARS): string[] =>
	Array.from({ length: Math.max(1, Math.ceil(text.length / size)) }, (_, i) =>
		text.slice(i * size, (i + 1) * size),
	)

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

/** Always on a device's first sync, then when saved later, never across formats. */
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

	try {
		return text === null ? null : { header, values: JSON.parse(text) as Record<string, unknown>, text }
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

	if (text.length > MAX_CHARS) {
		console.warn("[btr] settings are too large to sync")
		return
	}

	const pieces = toChunks(text)
	const chunks = pieces.length
	const items: Record<string, unknown> = Object.fromEntries(pieces.map((piece, i) => [CHUNK + i, piece]))

	items[HEADER] = {
		format: payload.format,
		savedAt: payload.savedAt ?? Date.now(),
		chunks,
	} satisfies Header

	if (!(await act((done) => sync.set(items, done)))) {
		return
	}

	// Pieces left over from a longer write.
	const stale = Array.from({ length: Math.max(0, sentChunks - chunks) }, (_, i) => CHUNK + (chunks + i))

	if (stale.length) {
		await act((done) => sync.remove(stale, done))
	}

	lastSent = text
	sentChunks = chunks
}

// Until set, sync wins: a fresh install's newer save would put near defaults over it.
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

	// Every context, this one included, applies it from the change event.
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
