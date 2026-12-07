import type { DEFAULT_SETTINGS } from "@/features/settings"
import type { SettingDef } from "@/platform/settings/declare"
import type { JsonCodec } from "@/platform/settings/json"

export type { SettingDef }

/** Group name to setting name to its definition. */
export type SettingsSchema = Readonly<Record<string, Readonly<Record<string, SettingDef>>>>

/** Every "group.name" in a schema. */
export type PathOf<S extends SettingsSchema> = {
	[G in keyof S & string]: `${G}.${keyof S[G] & string}`
}[keyof S & string]

/** The values a definition stores: its validValues, else any boolean or any string. */
export type DefValue<D> = D extends { validValues: readonly (infer U)[] }
	? U
	: D extends { value: boolean }
		? boolean
		: string

/** What get and set use: a JSON setting's value, else what it stores. */
export type DefParsed<D> = D extends { json: JsonCodec<infer T> } ? T : DefValue<D>

type DefAt<S extends SettingsSchema, P extends string> = P extends `${infer G}.${infer N}`
	? G extends keyof S
		? N extends keyof S[G]
			? S[G][N]
			: never
		: never
	: never

export type ValueOf<S extends SettingsSchema, P extends string> = DefParsed<DefAt<S, P>>

/** Each group's stored values, as backups and the page get them. */
export type ValuesOf<S extends SettingsSchema> = {
	[G in keyof S]: { [N in keyof S[G]]: DefValue<S[G][N]> }
}

type Defaults = typeof DEFAULT_SETTINGS

export type SettingPath = PathOf<Defaults>

/** The value get returns and set takes; for a JSON setting it is the parsed value. */
export type SettingValue<P extends SettingPath = SettingPath> = ValueOf<Defaults, P>

/** The value as stored: a JSON setting's text. */
export type StoredValue<P extends SettingPath = SettingPath> = DefValue<DefAt<Defaults, P>>

export type StoredValues = ValuesOf<Defaults>

/** The values the page world gets; a group or value can be missing from an old cached copy, private ones always are. */
export type PageSettings = { [G in keyof StoredValues]?: Partial<StoredValues[G]> }

export interface LoadedSetting<V = boolean | string> {
	value: V
	/** True while it has never been changed or was reset, so it follows the default. */
	default: boolean
}

export type LoadedSettings = {
	[G in keyof Defaults]: { [N in keyof Defaults[G]]: LoadedSetting<DefValue<Defaults[G][N]>> }
}

export type SettingListener<P extends SettingPath = SettingPath> = (
	value: SettingValue<P>,
	isDefault: boolean,
	path: P,
) => void
