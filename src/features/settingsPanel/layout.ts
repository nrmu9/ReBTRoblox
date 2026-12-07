/** A page of the settings panel: its tab and its sections, each under its heading (none for null). */
export interface PanelPageLayout {
	readonly label: string
	/** The tab's icon-regular-* name. */
	readonly icon: string
	readonly sections: Readonly<Record<string, string | null>>
}

/** The panel's pages and sections, in order. Settings and custom rows say where they go in it. */
export const PANEL_PAGES = {
	general: {
		label: "General",
		icon: "gear",
		sections: {
			main: null,
			chat: "Chat",
			robuxToCash: "Robux to Cash",
			gameTiles: "Game Tiles",
			hidden: "Hidden Games and Items",
			hiddenKeywords: "Hide by Keyword",
		},
	},
	navigation: { label: "Navigation", icon: "three-bars-horizontal", sections: { main: null } },
	home: { label: "Home", icon: "house", sections: { main: null, sections: "Sections", rows: "Rows" } },
	profile: { label: "Profile", icon: "person", sections: { main: null, labels: "Friend Labels" } },
	activity: {
		label: "Activity",
		icon: "clock",
		sections: {
			main: null,
			checking: "Checking",
			watched: "Watched People",
			tracked: "Tracked Games and Communities",
			stored: "Stored Activity",
		},
	},
	gamedetails: { label: "Game Pages", icon: "controller", sections: { main: null } },
	transactions: { label: "Transactions", icon: "robux", sections: { main: null } },
	itemdetails: { label: "Item Pages", icon: "tag", sections: { main: null, previewer: "Previewer" } },
	avatar: { label: "Avatar", icon: "person-standing", sections: { main: null } },
	inventory: { label: "Inventory", icon: "backpack", sections: { main: null } },
	catalog: { label: "Marketplace", icon: "shopping-basket", sections: { main: null } },
	messages: { label: "Messages", icon: "envelope", sections: { main: null } },
	groups: { label: "Communities", icon: "three-people", sections: { main: null } },
	create: { label: "Create", icon: "pencil-square", sections: { main: null } },
	advanced: {
		label: "Experiments",
		icon: "flag",
		sections: {
			errors: "Recent Errors",
			unlisted: "Unlisted Settings",
			experiments: "Roblox Experiments",
		},
	},
	backup: {
		label: "Backup",
		icon: "shield-check",
		sections: { main: null, backups: "Backups", reset: "Reset" },
	},
} as const satisfies Record<string, PanelPageLayout>

export type SettingsPageName = keyof typeof PANEL_PAGES

export type PanelSection<P extends SettingsPageName = SettingsPageName> = P extends SettingsPageName
	? keyof (typeof PANEL_PAGES)[P]["sections"] & string
	: never

/** Where a row goes: a page, one of its sections (the first one when left out), and its order there. */
export type RowPlacement = {
	[P in SettingsPageName]: { readonly page: P; readonly section?: PanelSection<P>; readonly order: number }
}[SettingsPageName]

/** The switch at the top of a page that turns the whole page's features on or off. */
export interface MasterPlacement {
	readonly page: SettingsPageName
	readonly master: true
}
