import type { SettingPath } from "@/platform/settings/types"
import type { RowPlacement } from "@/features/settingsPanel/layout"

export interface CustomRowDecl {
	readonly panel: RowPlacement
	/** Settings it shows and edits, which then need no row of their own. */
	readonly owns?: readonly SettingPath[]
}

/** Panel rows built by code rather than from a setting. custom.ts renders each one. */
export const CUSTOM_ROWS = {
	robuxToCash: {
		panel: { page: "general", section: "robuxToCash", order: 10 },
		owns: ["general.robuxToUSDRate", "general.robuxToCashCustom"],
	},
	hiddenList: { panel: { page: "general", section: "hidden", order: 10 }, owns: ["general.hiddenThings"] },
	hiddenKeywords: {
		panel: { page: "general", section: "hiddenKeywords", order: 10 },
		owns: ["general.hiddenKeywords"],
	},
	alwaysShown: {
		panel: { page: "general", section: "hiddenKeywords", order: 20 },
		owns: ["general.alwaysShown"],
	},
	cardButtons: {
		panel: { page: "general", section: "gameTiles", order: 20 },
		owns: ["general.quickPlayServers", "general.quickPlayOrder", "general.quickPlayHidden"],
	},
	bookmarkLists: {
		panel: { page: "general", section: "gameTiles", order: 40 },
		owns: ["general.bookmarkedGames"],
	},
	navEditor: {
		panel: { page: "navigation", order: 40 },
		owns: ["navigation.elements", "navigation.order", "navigation.hiddenItems", "navigation.names"],
	},
	homeSections: { panel: { page: "home", section: "sections", order: 10 }, owns: ["home.hiddenSections"] },
	homeRows: {
		panel: { page: "home", section: "rows", order: 10 },
		owns: ["home.hiddenRows", "home.rowOrder"],
	},

	friendLabels: {
		panel: { page: "profile", section: "labels", order: 10 },
		owns: ["profile.friendLabelData"],
	},

	friendLog: { panel: { page: "activity", order: 50 } },
	activityPanel: { panel: { page: "activity", order: 60 } },
	checkSpeed: {
		panel: { page: "activity", section: "checking", order: 10 },
		owns: ["profile.checkSpeed", "profile.checkSpeeds"],
	},
	watched: { panel: { page: "activity", section: "watched", order: 10 }, owns: ["profile.watchedUsers"] },
	tracked: {
		panel: { page: "activity", section: "tracked", order: 10 },
		owns: ["profile.trackedGames", "profile.trackedGroups"],
	},
	activityUsage: { panel: { page: "activity", section: "stored", order: 20 } },
	activityClearOld: { panel: { page: "activity", section: "stored", order: 30 } },
	activityExport: { panel: { page: "activity", section: "stored", order: 40 } },
	activityImport: { panel: { page: "activity", section: "stored", order: 50 } },
	keptDetails: { panel: { page: "activity", section: "stored", order: 55 } },
	activityClearAll: { panel: { page: "activity", section: "stored", order: 60 } },

	errorLog: { panel: { page: "advanced", section: "errors", order: 10 } },
	unlisted: { panel: { page: "advanced", section: "unlisted", order: 10 } },
	experiments: {
		panel: { page: "advanced", section: "experiments", order: 10 },
		owns: ["general.experiments"],
	},

	backups: { panel: { page: "backup", section: "backups", order: 10 } },
	resetAll: { panel: { page: "backup", section: "reset", order: 10 } },
} as const satisfies Record<string, CustomRowDecl>

export type CustomRowId = keyof typeof CUSTOM_ROWS
