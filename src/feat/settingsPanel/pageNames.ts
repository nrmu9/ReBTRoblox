/** The settings panel's pages, by the name each <page> has in markup.ts (test/unit/settingsPages.test.ts). */
export const SETTINGS_PAGES = [
	"general",
	"navigation",
	"home",
	"profile",
	"activity",
	"gamedetails",
	"transactions",
	"itemdetails",
	"avatar",
	"inventory",
	"catalog",
	"messages",
	"groups",
	"create",
	"advanced",
	"backup",
] as const

export type SettingsPageName = (typeof SETTINGS_PAGES)[number]

export const isSettingsPage = (name: unknown): name is SettingsPageName =>
	(SETTINGS_PAGES as readonly unknown[]).includes(name)
