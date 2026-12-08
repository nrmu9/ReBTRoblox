import { deferredPromise } from "@/util/deferred"
import { backgroundScript, contentScript } from "@/platform/messaging"
import { decodeJson, encodeJson } from "@/platform/settings/json"
import { DEFAULT_SETTINGS, getSettingDef, isSettingPath, SETTING_PATHS } from "@/features/settings"
import {
	LEGACY_STORAGE_KEY,
	makePayload,
	readLegacy,
	readPayload,
	STORAGE_KEY,
} from "@/platform/settings/store"
import type {
	LoadedSetting,
	PageSettings,
	SettableValue,
	SettingListener,
	SettingPath,
	SettingValue,
	StoredValue,
	StoredValues,
} from "@/platform/settings/types"
import { SHARED_DATA } from "@/platform/sharedData"
import type { SettingDef } from "@/platform/settings/declare"
import { storage } from "@/platform/extensionStorage"
import { isOneOf } from "@/platform/pageInput"
import { getUnknown } from "@/util/unknown"

export { DEFAULT_SETTINGS, getSettingDef, SETTING_PATHS }
export type { PageSettings, SettingListener, SettingPath, SettingValue, StoredValue, StoredValues }

const SAVE_DEBOUNCE_MS = 120
const SAVE_RETRY_MS = 400

const ANY = "*"

const entries = new Map<SettingPath, LoadedSetting>()
const loadedSettings: Record<string, Record<string, LoadedSetting>> = {}

for (const [group, defs] of Object.entries(DEFAULT_SETTINGS)) {
	const loadedGroup: Record<string, LoadedSetting> = (loadedSettings[group] = {})

	for (const [name, def] of Object.entries<SettingDef>(defs)) {
		const entry: LoadedSetting = { value: def.value, default: true }
		loadedGroup[name] = entry

		const path = `${group}.${name}`
		if (isSettingPath(path)) {
			entries.set(path, entry)
		}
	}
}

/** Each JSON setting's value, read again only when its text changes. */
const parsed = new Map<string, { text: unknown; value: unknown }>()

// Where a value takes its path's type. apply checked it against the definition, or the codec read it.
const valueOf = <P extends SettingPath>(path: P, entry: LoadedSetting): SettingValue<P> => {
	const codec = getSettingDef(path)?.json
	let value: unknown = entry.value

	if (codec) {
		let cached = parsed.get(path)

		if (cached?.text !== entry.value) {
			cached = { text: entry.value, value: decodeJson(codec, entry.value) }
			parsed.set(path, cached)
		}

		value = cached.value
	}

	return value as SettingValue<P>
}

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
let loadError: Error | false | undefined
let saveTimer: ReturnType<typeof setTimeout> | null = null

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const isValid = (path: string, value: unknown): value is boolean | string => {
	const def = getSettingDef(path)

	return !!def && typeof value === typeof def.value && (!def.validValues || isOneOf(value, def.validValues))
}

const requireLoaded = () => {
	if (!loaded) {
		throw new Error("Settings are not loaded")
	}
}

const requireEntry = (path: string) => {
	const entry = isSettingPath(path) ? entries.get(path) : undefined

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

	storage.setOrThrow(STORAGE_KEY, payload).catch((error: unknown) => {
		console.warn("[btr] failed to save settings", messageOf(error))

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

const notify = (path: SettingPath, entry: LoadedSetting) => {
	const called = [...(listeners.get(path) ?? []), ...(listeners.get(ANY) ?? [])]
	const value = valueOf(path, entry)

	for (const fn of called) {
		try {
			fn(value, entry.default, path)
		} catch (ex) {
			console.error(ex)
		}
	}
}

/** False when the value is invalid or nothing changed. Listeners only hear about it once loaded. */
const apply = (path: string, value: unknown, isDefault: boolean, save: boolean) => {
	if (!isSettingPath(path)) {
		return false
	}

	const entry = entries.get(path)

	if (!entry || !isValid(path, value) || (entry.value === value && entry.default === isDefault)) {
		return false
	}

	entry.value = value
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

		for (const name of Object.keys(settings)) {
			const shared = getUnknown(settings, name)

			if (shared instanceof Object && !getUnknown(shared, "default")) {
				apply(`${group}.${name}`, getUnknown(shared, "value"), false, false)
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
	void storage
		.getOrThrow(LEGACY_STORAGE_KEY)
		.then(
			(data) => readLegacy(data[LEGACY_STORAGE_KEY]),
			() => null,
		)
		.then((legacy) => {
			if (legacy) {
				applyStored(legacy)
				markLoaded()
				flush()
			}

			done()
		})
}

const loadFromStorage = () => {
	void storage.getOrThrow(STORAGE_KEY).then(
		(data) => {
			loadError = undefined
			const stored = readPayload(data[STORAGE_KEY])

			if (!stored) {
				loadLegacy(markLoaded)
				return
			}

			applyStored(stored)
			markLoaded()
		},
		(error: unknown) => {
			loadError = error instanceof Error ? error : new Error(messageOf(error))
			console.warn("[btr] failed to read settings", loadError.message)
			markLoaded()
		},
	)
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

/** What content scripts load from. Page scripts can request it too, so private settings stay out. */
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

/** For a path or value only known at runtime. Throws unless both are valid. */
const setDynamic = (path: string, value: unknown) => {
	requireLoaded()
	requireValid(path, value)
	requireWritable(path)
	apply(path, value, getSettingDef(path)?.value === value, true)
}

function onChange<P extends SettingPath>(path: P, fn: SettingListener<P>): () => void
function onChange(fn: SettingListener): () => void
function onChange(...args: [path: string, fn: SettingListener] | [fn: SettingListener]): () => void {
	const [path, fn]: [string, SettingListener] = args.length === 1 ? [ANY, args[0]] : args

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
	hasSetting: isSettingPath,

	/** A JSON setting's value is shared by every caller, so it must not be changed in place. */
	get<P extends SettingPath>(path: P): SettingValue<P> {
		requireLoaded()
		return valueOf(path, requireEntry(path))
	},

	/** For a runtime path not narrowed with hasSetting. Throws if it isn't a setting. */
	getDynamic(path: string): StoredValue {
		requireLoaded()
		return requireEntry(path).value
	},

	set<P extends SettingPath>(path: P, value: SettableValue<P>) {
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

	/** Leaves out private settings because every script on the page can read this. */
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

		// Private ones come from storage a moment later. Their listeners pick them up.
		// A freshly woken service worker has no snapshot, so storage is all there is.
		void storage.getOrThrow(STORAGE_KEY).then(
			(data) => {
				const stored = readPayload(data[STORAGE_KEY])

				if (stored) {
					applyStored(stored)
				}

				privateLoaded = true
				markLoaded()
			},
			(error: unknown) => {
				console.warn("[btr] failed to read settings", messageOf(error))
				markLoaded()
			},
		)
	})
}

storage.onChanged(STORAGE_KEY, (changes) => {
	if (!loaded) {
		return
	}

	const stored = readPayload(changes[STORAGE_KEY]?.newValue)

	if (!stored) {
		return
	}

	// Applied without saving. Otherwise every tab writes the change back and can undo a newer one.
	for (const [path, entry] of entries) {
		const def = getSettingDef(path)

		if (def && !entry.default && !stored.has(path)) {
			apply(path, def.value, true, false)
		}
	}

	// apply ignores a value that already matches, so this tab's own write is a no op.
	applyStored(stored)
	privateLoaded = true
})
