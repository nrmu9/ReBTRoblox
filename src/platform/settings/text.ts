import type { RowKind, RowMark, SettingGroup, SettingsDecl } from "@/platform/settings/declare"
import type { SettingPath } from "@/platform/settings/types"
import type { MasterPlacement, RowPlacement } from "@/features/settingsPanel/layout"

// Only the settings panel imports these tables, which keeps them out of main.js.

/** The setting a row depends on, or "none". The row greys out while it is off, or while it is on with a "!" prefix. */
export type Requirement = SettingPath | `!${SettingPath}` | "none"

interface RowText {
	readonly label: string
	readonly desc?: string
	/** Extra terms that search matches the row on. */
	readonly search?: string
	/** Defaults to the group's `<group>.enabled` master switch when it has one. */
	readonly requires?: Requirement
}

export interface ToggleText extends RowText {
	readonly panel: RowPlacement | MasterPlacement
	/** The switch is on while the setting is false. */
	readonly inverted?: boolean
	/** A choice setting that the switch also sets to "always" or "never". */
	readonly mode?: SettingPath
}

export interface ChoiceText<V extends string = string> extends RowText {
	readonly panel: RowPlacement
	/** Labels by value. The setting's own value list gives the order. */
	readonly options: Readonly<Record<V, string>>
}

export interface ToggleRow extends ToggleText {
	readonly kind: "toggle"
}

export interface ChoiceRow extends Omit<ChoiceText, "options"> {
	readonly kind: "choice"
	readonly options: readonly (readonly [string, string])[]
}

export type SettingRow = ToggleRow | ChoiceRow

type TextOf<D> =
	D extends RowMark<"toggle">
		? ToggleText
		: D extends RowMark<"choice"> & { readonly validValues: readonly (infer V extends string)[] }
			? ChoiceText<V>
			: never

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

/** tsc fails if a row has no text or the text names a setting without a row. */
export const defineSettingsText = <const G extends SettingGroup, D extends SettingsDecl["settings"]>(
	decl: SettingsDecl<G, D>,
	rows: SettingsText<D>,
): SettingsTextDecl<G, SettingsText<D>> => ({ group: decl.group, rows })

export const optionLabels = <const V extends string>(
	options: readonly (readonly [V, string])[],
): Readonly<Record<V, string>> => Object.fromEntries(options) as Record<V, string>
