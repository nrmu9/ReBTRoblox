import type { ChoiceRow, ChoiceText, SettingRow, ToggleRow, ToggleText } from "@/platform/settings/text"
import { getSettingDef, SETTING_PATHS } from "@/features/settings"
import { SETTINGS_TEXT } from "@/features/settingsText"
import type { SettingPath } from "@/platform/settings/types"
import { CUSTOM_ROWS, type CustomRowId } from "@/features/settingsPanel/customRows"
import { PANEL_PAGES, type RowPlacement, type SettingsPageName } from "@/features/settingsPanel/layout"

/** The setting a row depends on. Inverted rows grey out while it is on. */
export interface Requires {
	readonly path: SettingPath
	readonly inverted: boolean
}

export type PanelEntry =
	| {
			readonly kind: "toggle"
			readonly path: SettingPath
			readonly row: ToggleRow
			readonly requires: Requires | null
	  }
	| {
			readonly kind: "choice"
			readonly path: SettingPath
			readonly row: ChoiceRow
			readonly requires: Requires | null
	  }
	| { readonly kind: "custom"; readonly id: CustomRowId }

export interface PanelSectionPlan {
	readonly name: string
	readonly heading: string | null
	readonly entries: readonly PanelEntry[]
}

export interface PanelPagePlan {
	readonly name: SettingsPageName
	readonly label: string
	readonly icon: string
	readonly master: { readonly path: SettingPath; readonly row: ToggleRow } | null
	readonly sections: readonly PanelSectionPlan[]
}

const resolveRequires = (path: SettingPath, row: SettingRow): Requires | null => {
	const requires = row.requires ?? `${path.split(".")[0]}.enabled`

	if (requires === "none") {
		return null
	}

	const target = requires.replace(/^!/, "")
	return getSettingDef(target) ? { path: target as SettingPath, inverted: requires.startsWith("!") } : null
}

/** A choice takes its values and their order from the setting, and their labels from the text. */
const rowOf = (path: string, text: ToggleText | ChoiceText): SettingRow => {
	const values = getSettingDef(path)?.validValues

	if (!values) {
		return { kind: "toggle", ...text }
	}

	const { options, ...rest } = text as ChoiceText
	return { kind: "choice", ...rest, options: values.map((value) => [value, options[value] ?? value]) }
}

const declaredRows = () =>
	SETTINGS_TEXT.flatMap(({ group, rows }) =>
		Object.entries(rows).map(([name, text]) => {
			const path = `${group}.${name}`
			return { path: path as SettingPath, row: rowOf(path, text) }
		}),
	)

const sectionOf = (panel: RowPlacement) => panel.section ?? Object.keys(PANEL_PAGES[panel.page].sections)[0]

/** Every page, section and row of the panel, in order. */
export const planPanel = (): PanelPagePlan[] => {
	const placed = new Map<string, { order: number; entry: PanelEntry }[]>()
	const masters = new Map<SettingsPageName, { path: SettingPath; row: ToggleRow }>()

	const place = (panel: RowPlacement, entry: PanelEntry) => {
		const key = `${panel.page}/${sectionOf(panel)}`
		let list = placed.get(key)
		if (!list) {
			placed.set(key, (list = []))
		}
		list.push({ order: panel.order, entry })
	}

	for (const { path, row } of declaredRows()) {
		if ("master" in row.panel) {
			masters.set(row.panel.page, { path, row: row as ToggleRow })
		} else if (row.kind === "toggle") {
			place(row.panel, { kind: "toggle", path, row, requires: resolveRequires(path, row) })
		} else {
			place(row.panel, { kind: "choice", path, row, requires: resolveRequires(path, row) })
		}
	}

	for (const [id, custom] of Object.entries(CUSTOM_ROWS)) {
		place(custom.panel, { kind: "custom", id: id as CustomRowId })
	}

	return (Object.keys(PANEL_PAGES) as SettingsPageName[]).map((name) => {
		const layout = PANEL_PAGES[name]

		return {
			name,
			label: layout.label,
			icon: layout.icon,
			master: masters.get(name) ?? null,
			sections: Object.entries(layout.sections).map(([section, heading]) => ({
				name: section,
				heading,
				entries: (placed.get(`${name}/${section}`) ?? [])
					.toSorted((a, b) => a.order - b.order)
					.map((item) => item.entry),
			})),
		}
	})
}

/** Each setting the panel shows, once per place it shows it, and how. */
export const shownSettings = (plan: readonly PanelPagePlan[]) => {
	const shown: { path: SettingPath; as: "row" | "master" | "mode" | "custom" }[] = []

	for (const page of plan) {
		if (page.master) {
			shown.push({ path: page.master.path, as: "master" })
		}

		for (const entry of page.sections.flatMap((section) => section.entries)) {
			if (entry.kind === "custom") {
				const owns: readonly SettingPath[] =
					(CUSTOM_ROWS[entry.id] as { owns?: readonly SettingPath[] }).owns ?? []
				shown.push(...owns.map((path) => ({ path, as: "custom" as const })))
				continue
			}

			shown.push({ path: entry.path, as: "row" })

			if (entry.kind === "toggle" && entry.row.mode) {
				shown.push({ path: entry.row.mode as SettingPath, as: "mode" })
			}
		}
	}

	return shown
}

/** Settings with no place in the panel and not hidden, listed under Unlisted Settings. */
export const unlistedSettings = (plan: readonly PanelPagePlan[]) => {
	const shown = new Set<string>(shownSettings(plan).map((item) => item.path))
	return SETTING_PATHS.filter((path) => !shown.has(path) && !getSettingDef(path)?.hidden)
}
