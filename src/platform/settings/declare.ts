import type { MasterPlacement, RowPlacement } from "@/features/settingsPanel/layout"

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

/** A path in some group; checked against every declared path when the schema is assembled. */
export type SettingRef = `${SettingGroup}.${string}`

/** The setting a row follows (greyed while it is off, or while on with "!"), or "none". */
export type Requirement = SettingRef | `!${SettingRef}` | "none"

interface RowText<R extends Requirement> {
	readonly label: string
	readonly desc?: string
	/** Extra words search finds the row by. */
	readonly search?: string
	/** Left out: the group's master switch (`<group>.enabled`), when it has one. */
	readonly requires?: R
}

interface ToggleFields<R extends Requirement, M extends SettingRef> extends RowText<R> {
	readonly panel: RowPlacement | MasterPlacement
	/** The switch is on while the setting is false. */
	readonly inverted?: boolean
	/** A choice setting the switch also sets, to "always" or "never". */
	readonly mode?: M
}

export interface ToggleRow<
	R extends Requirement = Requirement,
	M extends SettingRef = SettingRef,
> extends ToggleFields<R, M> {
	readonly kind: "toggle"
}

interface ChoiceFields<V extends string, R extends Requirement> extends RowText<R> {
	readonly panel: RowPlacement
	/** Value and label, in the order shown. */
	readonly options: readonly (readonly [V, string])[]
}

export interface ChoiceRow<
	V extends string = string,
	R extends Requirement = Requirement,
> extends ChoiceFields<V, R> {
	readonly kind: "choice"
}

export type SettingRow = ToggleRow | ChoiceRow

/** One setting's default and what it accepts, as stored and checked. */
export interface SettingDef {
	readonly value: boolean | string
	readonly validValues?: readonly string[]
	/** Left out of the panel's list of settings it has no row for. */
	readonly hidden?: boolean
	/** Never handed to the page, where any script could read it. */
	readonly private?: boolean
	/** Its row in the settings panel. */
	readonly row?: SettingRow
}

interface ToggleOptions<R extends Requirement, M extends SettingRef> extends ToggleFields<R, M> {
	readonly default: boolean
}

/** A boolean setting with a switch in the panel. */
// NoInfer: inferring from defineSettings' context would widen the paths and hide typos from assembleSchema.
export const toggle = <const R extends Requirement = never, const M extends SettingRef = never>({
	default: value,
	...row
}: ToggleOptions<R, M>): { readonly value: boolean; readonly row: ToggleRow<NoInfer<R>, NoInfer<M>> } => ({
	value,
	row: { kind: "toggle", ...row },
})

interface ChoiceOptions<V extends string, R extends Requirement> extends ChoiceFields<V, R> {
	readonly default: NoInfer<V>
}

/** A setting that is one of a few strings, with a dropdown in the panel. */
export const choice = <const V extends string, const R extends Requirement = never>({
	default: value,
	...row
}: ChoiceOptions<V, R>): {
	readonly value: string
	readonly validValues: readonly V[]
	readonly row: ChoiceRow<NoInfer<V>, NoInfer<R>>
} => ({
	value,
	validValues: row.options.map(([option]) => option),
	row: { kind: "choice", ...row },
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

type RowRefs<D> = {
	[K in keyof D]: D[K] extends { row: infer Row }
		? (Row extends { requires?: infer R } ? R : never) | (Row extends { mode?: infer M } ? M : never)
		: never
}[keyof D]

type RefsOf<A> = A extends SettingsDecl<SettingGroup, infer D> ? RowRefs<D> : never

type Unbang<R> = R extends `!${infer P}` ? P : R

type PathsOf<A> = A extends SettingsDecl<infer G, infer D> ? `${G}.${keyof D & string}` : never

/** Every requires and mode that names no declared setting. */
export type UnknownRefs<A extends SettingsDecl> = Exclude<Unbang<RefsOf<A>>, PathsOf<A> | "none" | undefined>

type CheckRefs<A extends SettingsDecl> = [UnknownRefs<A>] extends [never]
	? unknown
	: { readonly "names a setting that is not declared": UnknownRefs<A> }

/** Merges the declarations into one schema; fails tsc if a row requires a setting that does not exist. */
export const assembleSchema = <const A extends readonly SettingsDecl[]>(
	...decls: A & CheckRefs<A[number]>
): SchemaOf<A[number]> => {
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
