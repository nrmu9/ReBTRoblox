import type { RowKind, RowMark, SettingGroup, SettingsDecl } from "@/platform/settings/declare"
import type { SettingPath } from "@/platform/settings/types"
import type { MasterPlacement, RowPlacement } from "@/features/settingsPanel/layout"

// What the settings panel shows for each row. Only the panel imports these tables, so they stay out of main.js.

/** The setting a row follows (greyed while it is off, or while on with "!"), or "none". */
export type Requirement = SettingPath | `!${SettingPath}` | "none"

interface RowText {
	readonly label: string
	readonly desc?: string
	/** Extra words search finds the row by. */
	readonly search?: string
	/** Left out: the group's master switch (`<group>.enabled`), when it has one. */
	readonly requires?: Requirement
}

export interface ToggleText extends RowText {
	readonly panel: RowPlacement | MasterPlacement
	/** The switch is on while the setting is false. */
	readonly inverted?: boolean
	/** A choice setting the switch also sets, to "always" or "never". */
	readonly mode?: SettingPath
}

export interface ChoiceText<V extends string = string> extends RowText {
	readonly panel: RowPlacement
	/** Each value's label; the setting's own list gives the order. */
	readonly options: Readonly<Record<V, string>>
}

export interface ToggleRow extends ToggleText {
	readonly kind: "toggle"
}

export interface ChoiceRow extends Omit<ChoiceText, "options"> {
	readonly kind: "choice"
	/** Value and label, in the order shown. */
	readonly options: readonly (readonly [string, string])[]
}

export type SettingRow = ToggleRow | ChoiceRow

type TextOf<D> =
	D extends RowMark<"toggle">
		? ToggleText
		: D extends RowMark<"choice"> & { readonly validValues: readonly (infer V extends string)[] }
			? ChoiceText<V>
			: never

/** The text of each setting in D that has a row, and of no other. */
export type SettingsText<D> = {
	readonly [K in keyof D as D[K] extends RowMark<RowKind> ? K : never]: TextOf<D[K]>
}

export interface SettingsTextDecl<
	G extends SettingGroup = SettingGroup,
	T extends Readonly<Record<string, ToggleText | ChoiceText>> = Readonly<
		Record<string, ToggleText | ChoiceText>
	>,
> {
	readonly group: G
	readonly rows: T
}

/** The panel text for a declaration's rows; tsc fails if a row has none or text names no row. */
export const defineSettingsText = <const G extends SettingGroup, D extends SettingsDecl["settings"]>(
	decl: SettingsDecl<G, D>,
	rows: SettingsText<D>,
): SettingsTextDecl<G, SettingsText<D>> => ({ group: decl.group, rows })

/** A choice's labels from a list of value and label pairs. */
export const optionLabels = <const V extends string>(
	options: readonly (readonly [V, string])[],
): Readonly<Record<V, string>> => Object.fromEntries(options) as Record<V, string>
