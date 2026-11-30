import { PANEL_PAGES, type SettingsPageName } from "@/features/settingsPanel/layout"

export type { SettingsPageName }

/** The settings panel's pages, in tab order. */
export const SETTINGS_PAGES = Object.keys(PANEL_PAGES) as readonly SettingsPageName[]

export const isSettingsPage = (name: unknown): name is SettingsPageName =>
	(SETTINGS_PAGES as readonly unknown[]).includes(name)
