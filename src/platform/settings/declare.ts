import type { JsonCodec } from "@/platform/settings/json"

/** Storage groups, in the order settings are listed and saved; a setting's path is "group.name". */
export const SETTING_GROUPS = [
	"general",
	"create",
	"home",
	"messages",
	"navigation",
	"avatar",
	"catalog",
	"itemdetails",
	"gamedetails",
	"transactions",
	"groups",
	"inventory",
	"profile",
] as const

export type SettingGroup = (typeof SETTING_GROUPS)[number]

/** One setting's default and what it accepts, as stored and checked. */
export interface SettingDef {
	readonly value: boolean | string
	readonly validValues?: readonly string[]
	/** Left out of the panel's list of settings it has no row for. */
	readonly hidden?: boolean
	/** Never handed to the page, where any script could read it. */
	readonly private?: boolean
	/** Stored as JSON text; the store hands out and takes the value it holds. */
	readonly json?: JsonCodec<unknown>
}

// Type only: it marks the settings with a panel row, whose text is in the feature's settingsText.ts.
declare const ROW: unique symbol

export type RowKind = "toggle" | "choice"

export type RowMark<K extends RowKind> = { readonly [P in typeof ROW]: K }

export type ToggleDef = { readonly value: boolean } & RowMark<"toggle">

export type ChoiceDef<V extends string> = {
	readonly value: string
	readonly validValues: readonly V[]
} & RowMark<"choice">

const withRow = <K extends RowKind, D extends SettingDef>(def: D) => def as D & RowMark<K>

/** A boolean setting with a switch in the panel. */
export const toggle = (value: boolean): ToggleDef => withRow<"toggle", { readonly value: boolean }>({ value })

/** One of a few strings, with a dropdown in the panel that lists them in this order. */
export const choice = <const V extends string>(values: readonly V[], value: NoInfer<V>): ChoiceDef<V> =>
	withRow<"choice", { readonly value: string; readonly validValues: readonly V[] }>({
		value,
		validValues: values,
	})

type Widen<T> = T extends boolean ? boolean : string

type PlainDef<T, V extends string> = [V] extends [never]
	? { readonly value: Widen<T> }
	: { readonly value: string; readonly validValues: readonly V[] }

/** A setting without a row of its own: a custom row or a switch's mode shows it, else Unlisted Settings does. */
export function setting<const V extends string>(options: {
	default: NoInfer<V>
	validValues: readonly V[]
}): PlainDef<string, V>
export function setting<const T extends boolean | string>(options: { default: T }): PlainDef<T, never>
export function setting(options: { default: boolean | string; validValues?: readonly string[] }): SettingDef {
	return options.validValues
		? { value: options.default, validValues: options.validValues }
		: { value: options.default }
}

/** Kept out of the panel's lists; `private` also keeps it from the page. */
export function hidden<const V extends string>(options: {
	default: NoInfer<V>
	validValues: readonly V[]
}): PlainDef<string, V> & { readonly hidden: true }
export function hidden<const T extends boolean | string>(options: {
	default: T
	private?: true
}): PlainDef<T, never> & { readonly hidden: true; readonly private?: true }
export function hidden(options: {
	default: boolean | string
	validValues?: readonly string[]
	private?: true
}): SettingDef {
	return {
		value: options.default,
		...(options.validValues ? { validValues: options.validValues } : {}),
		hidden: true,
		...(options.private ? { private: true } : {}),
	}
}

export interface JsonDef<T> {
	readonly value: ""
	readonly hidden: true
	readonly private?: true
	readonly json: JsonCodec<T>
}

/**
 * A value kept as JSON text, so sync and backups still see a string. Get and set use the value; text
 * that is empty, broken or that `read` refuses gives the default, and the default is stored as "".
 */
export const json = <T>({
	private: isPrivate,
	...codec
}: {
	readonly default: NoInfer<T>
	read(data: unknown): T | null
	write?(value: T): unknown
	readonly private?: true
}): JsonDef<T> => ({
	value: "",
	hidden: true,
	...(isPrivate ? { private: true } : {}),
	json: codec,
})

export interface SettingsDecl<
	G extends SettingGroup = SettingGroup,
	D extends Readonly<Record<string, SettingDef>> = Readonly<Record<string, SettingDef>>,
> {
	readonly group: G
	readonly settings: D
}

/** Some of a group's settings; a group may be declared in several files. */
export const defineSettings = <const G extends SettingGroup, D extends Readonly<Record<string, SettingDef>>>(
	group: G,
	settings: D,
): SettingsDecl<G, D> => ({ group, settings })

type UnionToIntersection<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void
	? I
	: never

type Flat<T> = { [K in keyof T]: T[K] }

/** Group to name to definition, from every declaration. */
export type SchemaOf<A extends SettingsDecl> = {
	[G in A["group"]]: Flat<UnionToIntersection<A extends SettingsDecl<G, infer D> ? D : never>>
}

/** Merges the declarations into one schema. */
export const assembleSchema = <const A extends readonly SettingsDecl[]>(...decls: A): SchemaOf<A[number]> => {
	const schema: Record<string, Record<string, SettingDef>> = {}

	for (const group of SETTING_GROUPS) {
		for (const decl of decls) {
			if (decl.group !== group) {
				continue
			}

			const defs = (schema[group] ??= {})

			for (const [name, def] of Object.entries(decl.settings)) {
				if (name in defs) {
					throw new Error(`${group}.${name} is declared twice`)
				}

				defs[name] = def
			}
		}
	}

	return schema as SchemaOf<A[number]>
}
