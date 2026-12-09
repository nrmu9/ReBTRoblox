import { PANEL_PAGES, type SettingsPageName } from "@/features/settingsPanel/layout"
import { isOneOf } from "@/platform/pageInput"
import { keysOf } from "@/util"

export type { SettingsPageName }

export const SETTINGS_PAGES: readonly SettingsPageName[] = keysOf(PANEL_PAGES)

export const isSettingsPage = (name: unknown): name is SettingsPageName => isOneOf(name, SETTINGS_PAGES)
