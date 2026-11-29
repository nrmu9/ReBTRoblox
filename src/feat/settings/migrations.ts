/** A stored setting: its value, and the version older builds stamped on a few of them. */
export interface StoredEntry {
	v: unknown
	ver?: unknown
}

/** Path to entry, as stored; a migration may rename, convert or drop entries. */
export type StoredValues = Record<string, StoredEntry>

export interface Migration {
	/** Recorded in storage once applied, so never change or reuse one. */
	id: string
	run(values: StoredValues): void
}

const dropUnlessVersion = (values: StoredValues, path: string, version: number) => {
	if (values[path] && values[path].ver !== version) {
		delete values[path]
	}
}

/** Applied in order, each once; append new ones at the end. */
export const MIGRATIONS: readonly Migration[] = [
	// 2023: Create turned on for everyone, so a choice saved before then went back to the default.
	{ id: "create.enabled@2", run: (values) => dropUnlessVersion(values, "create.enabled", 2) },
]

/** Older builds drop these entries unless they carry this exact ver, so it is still written. */
export const WRITTEN_VERSIONS: ReadonlyMap<string, number> = new Map([["create.enabled", 2]])

export const runMigrations = (
	values: StoredValues,
	applied: readonly string[],
	migrations: readonly Migration[] = MIGRATIONS,
) => {
	for (const migration of migrations) {
		if (!applied.includes(migration.id)) {
			migration.run(values)
		}
	}
}
