import type { DEFAULT_SETTINGS } from "@/feat/settings/defaults"

/** One setting's default and what it accepts. */
export interface SettingDef {
	readonly value: boolean | string
	readonly validValues?: readonly string[]
	/** Left out of the panel's list of settings it has no row for. */
	readonly hidden?: boolean
	/** Never handed to the page, where any script could read it. */
	readonly private?: boolean
}

/** Group name to setting name to its definition. */
export type SettingsSchema = Readonly<Record<string, Readonly<Record<string, SettingDef>>>>

/** Every "group.name" in a schema. */
export type PathOf<S extends SettingsSchema> = {
	[G in keyof S & string]: `${G}.${keyof S[G] & string}`
}[keyof S & string]

/** The values a definition accepts: its validValues, else any boolean or any string. */
export type DefValue<D> = D extends { validValues: readonly (infer U)[] }
	? U
	: D extends { value: boolean }
		? boolean
		: string

export type ValueOf<S extends SettingsSchema, P extends string> = P extends `${infer G}.${infer N}`
	? G extends keyof S
		? N extends keyof S[G]
			? DefValue<S[G][N]>
			: never
		: never
	: never

/** Each group's values, as handed to the page. */
export type ValuesOf<S extends SettingsSchema> = {
	[G in keyof S]: { [N in keyof S[G]]: DefValue<S[G][N]> }
}

type Defaults = typeof DEFAULT_SETTINGS

export type SettingPath = PathOf<Defaults>

export type SettingValue<P extends SettingPath = SettingPath> = ValueOf<Defaults, P>

export type SettingValues = ValuesOf<Defaults>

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
