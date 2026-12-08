import { PANEL_PAGES, type SettingsPageName } from "@/features/settingsPanel/layout"
import { isOneOf } from "@/platform/pageInput"

export type { SettingsPageName }

export const SETTINGS_PAGES = Object.keys(PANEL_PAGES) as readonly SettingsPageName[]

export const isSettingsPage = (name: unknown): name is SettingsPageName => isOneOf(name, SETTINGS_PAGES)
