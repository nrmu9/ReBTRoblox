import { isRecord } from "@/api/check"
import { storage, type StorageKey, type StorageValues } from "@/platform/extensionStorage"
import {
	isLocalKey,
	LOCAL_RECORDS,
	localDef,
	readLocal,
	type LocalKey,
	type LocalRecord,
	type LocalValues,
} from "@/platform/localValues"
import {
	decodeSiteValue,
	MOVED_KEY,
	SITE_PREFIX,
	siteStorage,
	staysOnSite,
} from "@/platform/siteLocalStorage"
import { DAY } from "@/util/time"

// Our values in chrome.storage.local, where Roblox's scripts can't reach them. Each tab loads them
// once and reads them from memory, so reads stay synchronous. Other tabs' writes arrive as changes.
// Private windows share chrome.storage.local with regular ones, so they keep using the site's
// localStorage, which the browser throws away when the private session ends.

export interface StoredEntry {
	value: unknown
	/** Epoch ms after which the entry is gone. */
	expires?: number
}

export type StoredRecord = Record<string, StoredEntry>

export interface StorageSetOptions {
	/** Epoch ms after which getItem finds nothing. */
	expires?: number
}

/** What the store needs of chrome.storage.local. */
export interface StoreArea {
	get(keys: StorageKey[]): Promise<Record<string, unknown>>
	set(items: Partial<StorageValues>): Promise<void>
	onChanged(
		keys: StorageKey[],
		fn: (changes: Record<string, { newValue?: unknown } | undefined>) => void,
	): void
}

export type SiteStorage = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">

const RECORD_PREFIX = "localValues."
export const SWEPT_AT_KEY = "localValuesSweptAt" satisfies StorageKey
const SWEEP_EVERY = DAY

const RECORDS = Object.keys(LOCAL_RECORDS) as LocalRecord[]
export const recordKey = (name: LocalRecord) => `${RECORD_PREFIX}${name}` as const

const isLive = (entry: StoredEntry, now: number) => entry.expires === undefined || entry.expires > now

const readEntry = (value: unknown): StoredEntry | null => {
	if (!isRecord(value) || !("value" in value)) {
		return null
	}

	const expires = value["expires"]
	return Number.isSafeInteger(expires)
		? { value: value["value"], expires: expires as number }
		: { value: value["value"] }
}

const readRecord = (value: unknown): StoredRecord => {
	const record: StoredRecord = {}

	for (const [key, entry] of Object.entries(isRecord(value) ? value : {})) {
		const read = readEntry(entry)

		if (read) {
			record[key] = read
		}
	}

	return record
}

/** True if any were dropped. */
const dropExpired = (record: StoredRecord, now: number): boolean => {
	let dropped = false

	for (const [key, entry] of Object.entries(record)) {
		if (!isLive(entry, now)) {
			delete record[key]
			dropped = true
		}
	}

	return dropped
}

const copy = (value: unknown): unknown =>
	value !== null && typeof value === "object" ? structuredClone(value) : value

interface OldValues {
	entries: Array<[LocalKey, StoredEntry]>
	/** Older still, kept only where nothing newer is. */
	legacy: Array<[LocalKey, StoredEntry]>
	remove: string[]
}

/** The values older versions kept in the site's localStorage. */
export const readOldValues = (site: SiteStorage, now: number): OldValues => {
	const old: OldValues = { entries: [], legacy: [], remove: [] }

	for (let i = site.length; i--;) {
		const name = site.key(i)

		if (name === null) {
			continue
		}

		if (
			name.startsWith("btrLayeredCache-") ||
			name.startsWith("btr-") ||
			name === `${SITE_PREFIX}homeShowSecondRow`
		) {
			if (name === "btr-sv-settings") {
				const found = decodeSiteValue(site.getItem(name), now)

				if (found && readLocal("svSettings", found.value)) {
					old.legacy.push(["svSettings", found])
				}
			}

			old.remove.push(name)
			continue
		}

		const key = name.slice(SITE_PREFIX.length)

		if (!name.startsWith(SITE_PREFIX) || staysOnSite(key)) {
			continue
		}

		old.remove.push(name)

		const found = isLocalKey(key) ? decodeSiteValue(site.getItem(name), now) : null

		if (found && isLocalKey(key) && readLocal(key, found.value) !== null) {
			old.entries.push([key, found])
		}
	}

	return old
}

export interface LocalStore {
	/** Resolves once the values are loaded. Reads before that find only this tab's writes. */
	readonly ready: Promise<void>
	readonly isReady: boolean
	/** Loads, keeps up with other tabs and moves over what older versions left in `site`. */
	start(options: { area: StoreArea; site?: SiteStorage | null }): Promise<void>
	getItem<K extends LocalKey>(key: K): LocalValues[K] | null
	/** Null or undefined removes it. The value is kept as JSON keeps it. */
	setItem<K extends LocalKey>(
		key: K,
		value: LocalValues[K] | null | undefined,
		options?: StorageSetOptions,
	): void
	removeItem(key: LocalKey): void
	/** The keys that start with `prefix` and hold a value. */
	keysOf(prefix: string): LocalKey[]
	/** Saves what is waiting now, such as when the page is closing. */
	flush(): Promise<void>
}

interface Op {
	entry: StoredEntry | null
	seq: number
}

export const createLocalStore = (): LocalStore => {
	const records = new Map<LocalRecord, StoredRecord>()
	/** Writes not yet confirmed saved, applied again over what another tab saved meanwhile. */
	const unsaved = new Map<LocalRecord, Map<string, Op>>()
	const dirty = new Set<LocalRecord>()
	/** Changes heard while loading. The load's copy may be older. */
	const changedEarly = new Set<LocalRecord>()

	let area: StoreArea | null = null
	let loaded = false
	/** Off when the load failed, as a write would replace values it never read. */
	let persist = true
	let seq = 0
	let timer: ReturnType<typeof setTimeout> | null = null
	let timerAt = Infinity
	let markReady = () => {}
	const ready = new Promise<void>((resolve) => (markReady = resolve))

	const recordOf = (name: LocalRecord): StoredRecord => {
		let record = records.get(name)

		if (!record) {
			record = {}
			records.set(name, record)
		}

		return record
	}

	const applyUnsaved = (name: LocalRecord, record: StoredRecord) => {
		for (const [key, op] of unsaved.get(name) ?? []) {
			if (op.entry) {
				record[key] = op.entry
			} else {
				delete record[key]
			}
		}
	}

	const flush = async (): Promise<void> => {
		if (timer) {
			clearTimeout(timer)
			timer = null
			timerAt = Infinity
		}

		if (!area || !loaded || !persist || !dirty.size) {
			return
		}

		const now = Date.now()
		const names = [...dirty]
		const items: Partial<StorageValues> = {}
		const savedUpTo = seq
		dirty.clear()

		for (const name of names) {
			const record = recordOf(name)
			dropExpired(record, now)
			items[recordKey(name)] = { ...record }
		}

		await area.set(items)

		for (const name of names) {
			const ops = unsaved.get(name)

			for (const [key, op] of ops ?? []) {
				if (op.seq <= savedUpTo) {
					ops?.delete(key)
				}
			}
		}
	}

	const schedule = (name: LocalRecord) => {
		dirty.add(name)

		if (!loaded || !area) {
			return
		}

		const options = LOCAL_RECORDS[name]
		const delay = "delay" in options ? options.delay : 0
		const at = Date.now() + delay

		if (timer && timerAt <= at) {
			return
		}

		if (timer) {
			clearTimeout(timer)
		}

		timerAt = at
		timer = setTimeout(() => void flush(), delay)
	}

	const onChanged = (changes: Record<string, { newValue?: unknown } | undefined>) => {
		for (const name of RECORDS) {
			const change = changes[recordKey(name)]

			if (!change) {
				continue
			}

			const record = readRecord(change.newValue)
			applyUnsaved(name, record)
			records.set(name, record)

			if (!loaded) {
				changedEarly.add(name)
			}
		}
	}

	const put = (name: LocalRecord, key: string, entry: StoredEntry | null) => {
		let ops = unsaved.get(name)

		if (!ops) {
			ops = new Map()
			unsaved.set(name, ops)
		}

		// Reinserted, so the newest write applies last.
		ops.delete(key)
		ops.set(key, { entry, seq: ++seq })

		const record = recordOf(name)

		if (entry) {
			record[key] = entry
		} else {
			delete record[key]
		}

		schedule(name)
	}

	/** Copies the older values in where nothing newer is, then clears them from the site. */
	const moveOld = async (site: SiteStorage, old: OldValues) => {
		for (const [key, entry] of [...old.entries, ...old.legacy]) {
			const name = localDef(key)?.record

			if (name && !(key in recordOf(name))) {
				put(name, key, entry)
			}
		}

		await flush()

		if (!persist) {
			return
		}

		try {
			for (const name of old.remove) {
				site.removeItem(name)
			}

			site.setItem(MOVED_KEY, "1")
		} catch {}
	}

	const store: LocalStore = {
		ready,

		get isReady() {
			return loaded
		},

		async start({
			area: from,
			site = null,
		}: {
			area: StoreArea
			site?: SiteStorage | null
		}): Promise<void> {
			if (area) {
				return ready
			}

			area = from
			const now = Date.now()
			let old: OldValues | null = null

			try {
				old = site && site.getItem(MOVED_KEY) === null ? readOldValues(site, now) : null
			} catch {}

			const keys = RECORDS.map(recordKey)
			let data: Record<string, unknown> = {}

			try {
				from.onChanged(keys, onChanged)
				data = await from.get([...keys, SWEPT_AT_KEY])
			} catch (err) {
				persist = false
				console.warn("[btr] could not load stored values", err)
			}

			for (const name of RECORDS) {
				if (!changedEarly.has(name)) {
					const record = readRecord(data[recordKey(name)])
					applyUnsaved(name, record)
					records.set(name, record)
				}
			}

			const sweptAt = data[SWEPT_AT_KEY]

			if (persist && (typeof sweptAt !== "number" || now - sweptAt >= SWEEP_EVERY || sweptAt > now)) {
				for (const name of RECORDS) {
					if (dropExpired(recordOf(name), now)) {
						dirty.add(name)
					}
				}

				void from.set({ [SWEPT_AT_KEY]: now })
			}

			loaded = true
			markReady()

			if (old && site) {
				await moveOld(site, old)
			} else if (dirty.size) {
				await flush()
			}
		},

		getItem<K extends LocalKey>(key: K): LocalValues[K] | null {
			const def = localDef(key)
			const entry = def && records.get(def.record)?.[key]

			if (!def || !entry || !isLive(entry, Date.now())) {
				return null
			}

			return def.read(copy(entry.value))
		},

		setItem<K extends LocalKey>(
			key: K,
			value: LocalValues[K] | null | undefined,
			options?: StorageSetOptions,
		) {
			const name = localDef(key)?.record

			if (!name) {
				return
			}

			const current = recordOf(name)[key]

			if (value === null || value === undefined) {
				if (current || !loaded) {
					put(name, key, null)
				}

				return
			}

			const json = JSON.stringify(value)
			const expires = options?.expires
			const entry: StoredEntry = Number.isSafeInteger(expires)
				? { value: JSON.parse(json), expires: expires as number }
				: { value: JSON.parse(json) }

			if (!current || current.expires !== entry.expires || JSON.stringify(current.value) !== json) {
				put(name, key, entry)
			}
		},

		removeItem(key: LocalKey) {
			store.setItem(key, null)
		},

		keysOf(prefix: string): LocalKey[] {
			const now = Date.now()
			const keys: LocalKey[] = []

			for (const record of records.values()) {
				for (const [key, entry] of Object.entries(record)) {
					if (key.startsWith(prefix) && isLive(entry, now) && isLocalKey(key)) {
						keys.push(key)
					}
				}
			}

			return keys
		},

		flush,
	}

	return store
}

/** The format older versions wrote: `ReBTRoblox:<key>` holding an optional `expires=<ms>;` then JSON. */
export const createSiteStore = (site: SiteStorage | null): LocalStore => {
	const store: LocalStore = {
		ready: Promise.resolve(),
		isReady: true,

		// No extension storage, no move and no sweep. Expired values go as they are read.
		start: async () => {},

		getItem<K extends LocalKey>(key: K): LocalValues[K] | null {
			try {
				const name = SITE_PREFIX + key
				const text = site?.getItem(name) ?? null
				const found = decodeSiteValue(text)

				if (!found && text !== null) {
					site?.removeItem(name)
				}

				return found ? readLocal(key, found.value) : null
			} catch {
				return null
			}
		},

		setItem<K extends LocalKey>(
			key: K,
			value: LocalValues[K] | null | undefined,
			options?: StorageSetOptions,
		) {
			const expires = options?.expires

			try {
				if (value === null || value === undefined) {
					site?.removeItem(SITE_PREFIX + key)
				} else {
					const prefix = Number.isSafeInteger(expires) ? `expires=${expires};` : ""
					site?.setItem(SITE_PREFIX + key, prefix + JSON.stringify(value))
				}
			} catch {}
		},

		removeItem(key: LocalKey) {
			store.setItem(key, null)
		},

		keysOf(prefix: string): LocalKey[] {
			const keys: LocalKey[] = []

			if (!site) {
				return keys
			}

			try {
				for (let i = 0; i < site.length; i++) {
					const name = site.key(i)

					if (name === null || !name.startsWith(SITE_PREFIX)) {
						continue
					}

					const key = name.slice(SITE_PREFIX.length)

					if (key.startsWith(prefix) && isLocalKey(key) && decodeSiteValue(site.getItem(name))) {
						keys.push(key)
					}
				}
			} catch {}

			return keys
		},

		flush: async () => {},
	}

	return store
}

/** Chrome's split incognito and Firefox's private windows. */
export const inPrivateWindow = (): boolean => {
	try {
		return chrome.extension?.inIncognitoContext === true
	} catch {
		return false
	}
}

export const chooseLocalStore = (
	isPrivate: boolean,
	site: () => SiteStorage | null = siteStorage,
): LocalStore => (isPrivate ? createSiteStore(site()) : createLocalStore())

export const btrLocalStorage = chooseLocalStore(inPrivateWindow())

export const extensionArea: StoreArea = {
	// Not storage.get, which finds nothing on a failed read.
	get: (keys) =>
		new Promise((resolve, reject) =>
			chrome.storage.local.get(keys, (data) => {
				const error = chrome.runtime.lastError
				return error ? reject(new Error(error.message)) : resolve(data ?? {})
			}),
		),
	set: (items) => storage.setMany(items),
	onChanged: (keys, fn) => void storage.onChanged(keys, fn),
}
