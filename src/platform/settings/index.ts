import { deferredPromise } from "@/util/deferred"
import { backgroundScript, contentScript } from "@/platform/messaging"
import { decodeJson, encodeJson } from "@/platform/settings/json"
import { DEFAULT_SETTINGS, getSettingDef, SETTING_PATHS } from "@/features/settings"
import {
	LEGACY_STORAGE_KEY,
	makePayload,
	readLegacy,
	readPayload,
	STORAGE_KEY,
} from "@/platform/settings/store"
import type {
	LoadedSetting,
	LoadedSettings,
	PageSettings,
	SettingListener,
	SettingPath,
	SettingValue,
	StoredValue,
	StoredValues,
} from "@/platform/settings/types"
import { SHARED_DATA } from "@/platform/sharedData"

export { DEFAULT_SETTINGS, getSettingDef, SETTING_PATHS }
export type {
	LoadedSettings,
	PageSettings,
	SettingListener,
	SettingPath,
	SettingValue,
	StoredValue,
	StoredValues,
}

const SAVE_DEBOUNCE_MS = 120
const SAVE_RETRY_MS = 400

const ANY = "*"

const entries = new Map<string, LoadedSetting>()
const loadedSettings = {} as Record<string, Record<string, LoadedSetting>>

for (const [group, defs] of Object.entries(DEFAULT_SETTINGS)) {
	const loadedGroup: Record<string, LoadedSetting> = (loadedSettings[group] = {})

	for (const [name, def] of Object.entries(defs)) {
		const entry: LoadedSetting = { value: def.value, default: true }
		loadedGroup[name] = entry
		entries.set(`${group}.${name}`, entry)
	}
}

/** Each JSON setting's value, read again only when its text changes. */
const parsed = new Map<string, { text: unknown; value: unknown }>()

/** What get hands out: the stored value, or a JSON setting's value. */
const valueOf = (path: string, entry: LoadedSetting): unknown => {
	const codec = getSettingDef(path)?.json

	if (!codec) {
		return entry.value
	}

	let cached = parsed.get(path)

	if (cached?.text !== entry.value) {
		cached = { text: entry.value, value: decodeJson(codec, entry.value) }
		parsed.set(path, cached)
	}

	return cached.value
}

/** What set stores: a JSON setting's text, else the value as given. */
const storedOf = (path: string, value: unknown): unknown => {
	const codec = getSettingDef(path)?.json
	return codec ? encodeJson(codec, value) : value
}

const listeners = new Map<string, SettingListener[]>()
const loadPromise = deferredPromise()

let firstLoad = false
let loaded = false
/** Content scripts read private settings after the shared snapshot. */
let privateLoaded = __BACKGROUND__
let loadError: chrome.runtime.LastError | false | undefined
let saveTimer: ReturnType<typeof setTimeout> | null = null

const isValid = (path: string, value: unknown) => {
	const def = getSettingDef(path)

	return (
		!!def &&
		typeof value === typeof def.value &&
		(!def.validValues || def.validValues.includes(value as string))
	)
}

const requireLoaded = () => {
	if (!loaded) {
		throw new Error("Settings are not loaded")
	}
}

const requireEntry = (path: string) => {
	const entry = entries.get(path)

	if (!entry) {
		throw new TypeError(`'${path}' is not a valid setting`)
	}

	return entry
}

const requireValid = (path: string, value: unknown) => {
	if (!isValid(path, value)) {
		throw new Error(`Invalid value '${typeof value} ${String(value)}' to '${path}'`)
	}
}

// A write built from the default would wipe the stored value.
const requireWritable = (path: string) => {
	if (!privateLoaded && getSettingDef(path)?.private) {
		throw new Error(`'${path}' has not loaded yet`)
	}
}

const flush = (isRetry = false) => {
	const overrides = [...entries]
		.filter(([, entry]) => !entry.default)
		.map(([path, entry]): [string, unknown] => [path, entry.value])
	const payload = makePayload(overrides, Date.now())

	chrome.storage.local.set({ [STORAGE_KEY]: payload }, () => {
		const error = chrome.runtime.lastError

		if (!error) {
			return
		}

		console.warn("[btr] failed to save settings", error.message)

		// One retry covers a transient quota or a write racing shutdown.
		if (!isRetry) {
			setTimeout(() => flush(true), SAVE_RETRY_MS)
		}
	})
}

const scheduleSave = () => {
	if (!__BACKGROUND__ || !loaded || loadError || saveTimer) {
		return
	}

	saveTimer = setTimeout(() => {
		saveTimer = null
		flush()
	}, SAVE_DEBOUNCE_MS)
}

const notify = (path: string, entry: LoadedSetting) => {
	const called = [...(listeners.get(path) ?? []), ...(listeners.get(ANY) ?? [])]
	const value = valueOf(path, entry) as SettingValue

	for (const fn of called) {
		try {
			fn(value, entry.default, path as SettingPath)
		} catch (ex) {
			console.error(ex)
		}
	}
}

/** False when the value is invalid or nothing changed; listeners only hear about it once loaded. */
const apply = (path: string, value: unknown, isDefault: boolean, save: boolean) => {
	const entry = entries.get(path)

	if (!entry || !isValid(path, value) || (entry.value === value && entry.default === isDefault)) {
		return false
	}

	entry.value = value as boolean | string
	entry.default = isDefault

	if (loaded) {
		if (save) {
			if (__BACKGROUND__) {
				scheduleSave()
			} else {
				backgroundScript.send("setSetting", { path, value, default: isDefault })
			}
		}

		notify(path, entry)
	}

	return true
}

const applyStored = (values: Map<string, unknown>) => {
	for (const [path, value] of values) {
		apply(path, value, false, false)
	}
}

/** The nested snapshot handed to content scripts at document_start. */
const applyShared = (data: unknown) => {
	if (!(data instanceof Object)) {
		return
	}

	for (const [group, settings] of Object.entries(data)) {
		if (!(settings instanceof Object)) {
			continue
		}

		for (const [name, shared] of Object.entries(settings) as [string, unknown][]) {
			if (shared instanceof Object && !(shared as LoadedSetting).default) {
				apply(`${group}.${name}`, (shared as LoadedSetting).value, false, false)
			}
		}
	}
}

const markLoaded = () => {
	if (!loaded) {
		loaded = true
		loadPromise.$resolve()
	}
}

const loadLegacy = (done: () => void) => {
	chrome.storage.local.get(LEGACY_STORAGE_KEY, (data) => {
		const legacy = chrome.runtime.lastError ? null : readLegacy(data?.[LEGACY_STORAGE_KEY])

		if (legacy) {
			applyStored(legacy)
			markLoaded()
			flush()
		}

		done()
	})
}

const loadFromStorage = () => {
	chrome.storage.local.get(STORAGE_KEY, (data) => {
		loadError = chrome.runtime.lastError

		if (loadError) {
			console.warn("[btr] failed to read settings", loadError.message)
		} else {
			const stored = readPayload(data?.[STORAGE_KEY])

			if (stored) {
				applyStored(stored)
			} else {
				loadLegacy(markLoaded)
				return
			}
		}

		markLoaded()
	})
}

const groupValues = (skipPrivate: boolean) => {
	const values: Record<string, Record<string, boolean | string>> = {}

	for (const [group, settings] of Object.entries(loadedSettings)) {
		const groupValues: Record<string, boolean | string> = (values[group] = {})

		for (const [name, entry] of Object.entries(settings)) {
			if (!(skipPrivate && getSettingDef(`${group}.${name}`)?.private)) {
				groupValues[name] = entry.value
			}
		}
	}

	return values
}

/** What content scripts load from; page scripts can request it too, so private settings stay out. */
const sharedSnapshot = () => {
	const snapshot: Record<string, Record<string, LoadedSetting>> = {}

	for (const [group, settings] of Object.entries(loadedSettings)) {
		const sharedGroup: Record<string, LoadedSetting> = (snapshot[group] = {})

		for (const [name, entry] of Object.entries(settings)) {
			if (!getSettingDef(`${group}.${name}`)?.private) {
				sharedGroup[name] = { value: entry.value, default: entry.default }
			}
		}
	}

	return snapshot
}

/** For a path or value only known at runtime; throws unless both are valid. */
const setDynamic = (path: string, value: unknown) => {
	requireLoaded()
	requireValid(path, value)
	requireWritable(path)
	apply(path, value, getSettingDef(path)?.value === value, true)
}

function onChange<P extends SettingPath>(path: P, fn: SettingListener<P>): () => void
function onChange(fn: SettingListener): () => void
function onChange(pathOrFn: string | SettingListener, maybeFn?: SettingListener): () => void {
	const path = typeof pathOrFn === "function" ? ANY : pathOrFn
	const fn = (typeof pathOrFn === "function" ? pathOrFn : maybeFn) as SettingListener

	let list = listeners.get(path)
	if (!list) {
		listeners.set(path, (list = []))
	}

	list.push(fn)

	return () => {
		const index = list.indexOf(fn)
		if (index !== -1) {
			list.splice(index, 1)
		}
	}
}

export const SETTINGS = {
	get loaded() {
		return loaded
	},

	get firstLoad() {
		return firstLoad
	},

	get loadError() {
		return loadError
	},

	/** Live: each entry follows the setting's current value. */
	get loadedSettings() {
		return loadedSettings as LoadedSettings
	},

	load(fn: () => void) {
		if (!firstLoad) {
			firstLoad = true

			if (__BACKGROUND__) {
				loadFromStorage()
			}
		}

		void loadPromise.then(fn)
	},

	/** Narrows a path only known at runtime, such as one read from markup. */
	hasSetting(path: string): path is SettingPath {
		return entries.has(path)
	},

	/** A JSON setting's value is shared by every caller, so it must not be changed in place. */
	get<P extends SettingPath>(path: P): SettingValue<P> {
		requireLoaded()
		return valueOf(path, requireEntry(path)) as SettingValue<P>
	},

	/** The stored value, for a path built at runtime that was not narrowed with hasSetting; throws if it is not a setting. */
	getDynamic(path: string): StoredValue {
		requireLoaded()
		return requireEntry(path).value as StoredValue
	},

	set<P extends SettingPath>(path: P, value: SettingValue<P>) {
		setDynamic(path, storedOf(path, value))
	},

	/** Takes the stored value, as getDynamic gives it. */
	setDynamic,

	getIsDefault(path: SettingPath): boolean {
		requireLoaded()
		return requireEntry(path).default
	},

	reset(path: SettingPath) {
		requireLoaded()

		const value = getSettingDef(path)?.value
		if (value === undefined) {
			throw new TypeError(`'${path}' is not a valid setting`)
		}

		requireValid(path, value)
		requireWritable(path)
		apply(path, value, true, true)
	},

	resetToDefault() {
		requireLoaded()

		for (const path of entries.keys()) {
			const def = getSettingDef(path)

			if (def) {
				apply(path, def.value, true, true)
			}
		}

		if (__BACKGROUND__) {
			loadError = false
			scheduleSave()
		}
	},

	onChange,

	/** Stored values, so JSON settings stay text. */
	serialize(): StoredValues {
		requireLoaded()
		return groupValues(false) as StoredValues
	},

	/** No private settings: the page side shares the page with every script running there. */
	serializeForPage(): PageSettings {
		requireLoaded()
		return groupValues(true) as PageSettings
	},
}

if (__BACKGROUND__) {
	// A message can wake the worker, so its handler would otherwise run before the settings are read.
	contentScript.whenReady = (run) => SETTINGS.load(run)

	contentScript.listenAll({
		setSetting(data, respond) {
			SETTINGS.load(() => {
				apply(data.path, data.value, !!data.default, true)
			})

			respond()
		},
	})

	// The snapshot makes settings readable synchronously at document_start, so it stays current.
	SETTINGS.load(() => SHARED_DATA.set("settings", sharedSnapshot()))
	let snapshotQueued = false
	SETTINGS.onChange(() => {
		if (!snapshotQueued) {
			snapshotQueued = true
			queueMicrotask(() => {
				snapshotQueued = false
				SHARED_DATA.set("settings", sharedSnapshot())
			})
		}
	})
} else {
	SHARED_DATA.load(() => {
		const shared = SHARED_DATA.get("settings")

		if (shared) {
			applyShared(shared)
			markLoaded()
		}

		// Private ones come from storage instead, a moment later; their listeners pick them up.
		chrome.storage.local.get(STORAGE_KEY, (data) => {
			const error = chrome.runtime.lastError
			const stored = error ? null : readPayload(data?.[STORAGE_KEY])

			if (stored) {
				applyStored(stored)
			}

			if (error) {
				console.warn("[btr] failed to read settings", error.message)
			} else {
				privateLoaded = true
			}

			// No snapshot comes from a service worker that has only just woken, so storage is all there is.
			markLoaded()
		})
	})
}

chrome.storage.onChanged.addListener((changes, areaName) => {
	if (areaName !== "local" || !changes[STORAGE_KEY] || !loaded) {
		return
	}

	const stored = readPayload(changes[STORAGE_KEY].newValue)

	if (!stored) {
		return
	}

	// Applied without saving, or every tab writes the change back and can undo a newer one.
	for (const [path, entry] of entries) {
		const def = getSettingDef(path)

		if (def && !entry.default && !stored.has(path)) {
			apply(path, def.value, true, false)
		}
	}

	// apply ignores a value that already matches, so our own write is a no op.
	applyStored(stored)
	privateLoaded = true
})
