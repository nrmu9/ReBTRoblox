import type { StorageKey } from "@/platform/extensionStorage"
import {
	MIGRATIONS,
	runMigrations,
	WRITTEN_VERSIONS,
	type Migration,
	type StoredValues,
} from "@/platform/settings/migrations"

/** Only settings that differ from their default are written, keyed by path. */
export const STORAGE_KEY = "btrSettings" satisfies StorageKey

/** Left in place as the only way back if a converted profile turns out wrong. */
export const LEGACY_STORAGE_KEY = "settings" satisfies StorageKey

export const STORAGE_FORMAT = 3

const LEGACY_VERSION = 2

/** Kept inside values so browser sync carries it with the values it describes. */
export const MIGRATIONS_KEY = "_migrations"

export interface StoredPayload {
	format: number
	values: Record<string, unknown>
	/** When it was saved, so browser sync can tell which copy is newer. */
	savedAt?: number
}

const isObject = (value: unknown): value is Record<string, unknown> => value instanceof Object

const appliedIn = (values: Record<string, unknown>): string[] => {
	const list = values[MIGRATIONS_KEY]
	return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : []
}

const migrated = (values: StoredValues, applied: readonly string[], migrations: readonly Migration[]) => {
	runMigrations(values, applied, migrations)
	return new Map(Object.entries(values).map(([path, entry]) => [path, entry.v]))
}

/**
 * Path to value from a stored payload, with pending migrations applied in memory.
 * They are recorded by the next save, which writes the migrated values with them.
 */
export const readPayload = (stored: unknown, migrations = MIGRATIONS): Map<string, unknown> | null => {
	if (!isObject(stored) || stored["format"] !== STORAGE_FORMAT || !isObject(stored["values"])) {
		return null
	}

	const values: StoredValues = {}

	for (const [path, entry] of Object.entries(stored["values"])) {
		if (path !== MIGRATIONS_KEY && isObject(entry)) {
			values[path] = { v: entry["v"], ver: entry["ver"] }
		}
	}

	return migrated(values, appliedIn(stored["values"]), migrations)
}

/** The pre v3 nested blob, which stored every setting including defaults. */
export const readLegacy = (data: unknown, migrations = MIGRATIONS): Map<string, unknown> | null => {
	if (!isObject(data) || data["_version"] !== LEGACY_VERSION) {
		return null
	}

	const values: StoredValues = {}

	for (const [group, settings] of Object.entries(data)) {
		if (!isObject(settings)) {
			continue
		}

		for (const [name, setting] of Object.entries(settings)) {
			if (isObject(setting) && !setting["default"]) {
				values[`${group}.${name}`] = { v: setting["value"], ver: setting["version"] }
			}
		}
	}

	return migrated(values, [], migrations)
}

export const makePayload = (
	overrides: Iterable<[path: string, value: unknown]>,
	savedAt: number,
	migrations = MIGRATIONS,
): StoredPayload => {
	const values: Record<string, unknown> = {}

	for (const [path, v] of overrides) {
		const ver = WRITTEN_VERSIONS.get(path)
		values[path] = ver === undefined ? { v } : { v, ver }
	}

	values[MIGRATIONS_KEY] = migrations.map((migration) => migration.id)

	return { format: STORAGE_FORMAT, values, savedAt }
}
