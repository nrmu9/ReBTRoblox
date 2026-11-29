import type { SettingDef, SettingPath, SettingsSchema } from "@/feat/settings/types"

/** Each group's settings and their defaults; a setting's path is "group.name". */
export const DEFAULT_SETTINGS = {
	general: {
		theme: { value: "default", validValues: ["default", "simblk", "sky", "red"], hidden: true },
		themeHotReload: { value: false, hidden: true },

		hideSponsored: { value: false },
		hideChat: { value: false },
		smallChatButton: { value: true },
		whatsNew: { value: true },
		rateLimitNotice: { value: true },
		syncSettings: { value: true },
		quickRemove: { value: true },
		fixChatMessages: { value: true },
		chatSearch: { value: true },
		fastSearch: { value: true },
		fastSearchGames: { value: true },
		fastSearchItems: { value: true },
		fastSearchHistory: { value: true },
		voiceChatStatus: { value: true },
		// Only does anything for Roblox Plus subscribers, so it is on for everyone.
		sendRobux: { value: true },
		sendRobuxOpenInApp: { value: false },
		privacyToggles: { value: true },

		robuxToUSDRate: { value: "none", hidden: true },
		// The amount 1,000 Robux is worth on the Custom rate, in the chosen currency
		robuxToCashCustom: { value: "", hidden: true },

		hoverPreview: { value: true },
		hoverPreviewMode: { value: "always", validValues: ["always", "never"] },
		previewLayeredClothing: { value: true },

		cacheRobuxAmount: { value: true },
		higherRobuxPrecision: { value: true },
		twelveHourClock: { value: false },
		enableContextMenus: { value: true },

		experiments: { value: "", hidden: true },

		quickPlay: { value: true },
		quickPlayServers: { value: true },
		bookmarks: { value: true },
		// JSON list of [universeId, rootPlaceId, name], newest first; not private, Home reads it early.
		bookmarkedGames: { value: "", hidden: true },
		richLinks: { value: true },
		bulkUnblock: { value: true },
	},
	create: {
		enabled: { value: true },
		assetOptions: { value: false },
		downloadVersion: { value: true },
	},
	home: {
		friendsShowUsername: { value: false },
		friendsSecondRow: { value: false },
		friendPresenceLinks: { value: true },
		favoritesAtTop: { value: false },
		hideFriendActivity: { value: false },
		instantGameHoverAction: { value: false },
		// JSON list of the Home row topic ids to hide, managed in the Home page
		hiddenRows: { value: "", hidden: true },
		// JSON list of the Home row topic ids in the order to show them
		rowOrder: { value: "", hidden: true },
		hiddenSections: { value: "", hidden: true },
		hideDisliked: { value: false },
		showRecommendationPlayerCount: { value: true },
		accurateContinue: { value: true },
		accurateContinueRefresh: { value: false },
	},
	messages: {
		enabled: { value: true },
		markAllAsRead: { value: true },
		pageJump: { value: true },
	},
	navigation: {
		enabled: { value: true },
		noHamburger: { value: true },
		activityMenu: { value: true },
		elements: { value: "", hidden: true },
		order: { value: "", hidden: true },
		hiddenItems: { value: "", hidden: true },
		// Off by default: it hides parts of Roblox's own pages.
		lessPlus: { value: false },
	},
	avatar: {
		enabled: { value: true },
		removeAccessoryLimits: { value: true },
		removeLayeredLimits: { value: true },
		fullRangeBodyColors: { value: true },
		adjustAccessories: { value: true },
		ignoreR6Warning: { value: false },
		inventorySearch: { value: true },
		stickyPreview: { value: true },
		quickOutfits: { value: true },
	},
	catalog: {
		enabled: { value: true },
		showOwnedAssets: { value: false },
		robuxAfterPurchase: { value: true },
		buyWithoutReload: { value: true },
	},
	itemdetails: {
		enabled: { value: true },
		itemPreviewer: { value: true },
		itemPreviewerMode: { value: "always", validValues: ["always", "animations", "never"] },

		explorerButton: { value: true },
		downloadButton: { value: true },
		contentButton: { value: true },

		showSales: { value: true },
		showCreatedAndUpdated: { value: true },
		exactCounts: { value: true },
		privateGamePasses: { value: true },
		partOfBundle: { value: true },
		previousPrice: { value: true },
		ownedSince: { value: true },
		lastEquipped: { value: true },
		friendsOwn: { value: true },
		hiddenItems: { value: true },
	},
	gamedetails: {
		enabled: { value: true },
		showBadgeOwned: { value: true },
		addServerPager: { value: true },
		showServerRegion: { value: "none", validValues: ["none", "ping", "region", "both", "combined"] },
		previewVideos: { value: "paused", validValues: ["paused", "autoplay", "hidden"] },
		serverTools: { value: true },
		compactBadgeStats: { value: true },
		exactCounts: { value: true },
		liveStats: { value: true },
		yourPlaytime: { value: true },
		totalSpent: { value: true },
		serverList: { value: true },
		privateServerGrid: { value: false },
		pinPrivateServers: { value: true },
		serverUptime: { value: true },
		serverVersion: { value: true },
		fullServerId: { value: true },
		fullServerIndicators: { value: true },
		serverPerformance: { value: true },
		miscIndicators: { value: true },
		serverAddress: { value: false },
		// Private server ids pinned to the top of the list, as a JSON list.
		pinnedPrivateServers: { value: "", hidden: true },
		whatAmIJoining: { value: true },
		joiningAlwaysLookUp: { value: true },
		joiningCloseOnBackground: { value: true },
		privateGames: { value: true },
		// Off by default: the background notes which game a tab left for an error page.
		privateGamesRobust: { value: false },
		devProducts: { value: true },
		subplaces: { value: true },
		subplacesSort: { value: true },
		placeVersion: { value: true },
		regionPlay: { value: true },
		// What Play in a Region looks for: "" for none, a country code, or "US/Los Angeles".
		preferredRegion: { value: "", hidden: true },
		serverFilters: { value: true },
		badgeSort: { value: true },
		// The badge order and layout last picked on a game page.
		badgeSortBy: { value: "default", hidden: true },
		badgeGrid: { value: false, hidden: true },
		storeSales: { value: true },
		exactDates: { value: true },
		gameEvents: { value: true },
		privateServerTools: { value: true },
		// Off by default: it changes a server's settings on Roblox without a click.
		autoFriendsAllowed: { value: false },
		hidePrivateServers: { value: false },
		// Private server ids hidden from the list, as a JSON list.
		hiddenPrivateServers: { value: "", hidden: true },
	},
	transactions: {
		totalSpent: { value: true },
		spendingBreakdown: { value: true },
		totalEarned: { value: true },
		revenueBreakdown: { value: true },
		pendingSoon: { value: true },
	},
	groups: {
		enabled: { value: true },
		modifyLayout: { value: true },
		exactCounts: { value: true },
		hiddenGames: { value: true },
		communityStats: { value: true },
		pendingTab: { value: true },
		bulkLeave: { value: true },
	},
	inventory: {
		enabled: { value: true },
		inventoryTools: { value: true },
	},
	profile: {
		enabled: { value: true },
		classicLayout: { value: true },
		classicHeader: { value: false },
		embedInventoryEnabled: { value: true },
		exactCounts: { value: true },
		fullFriends: { value: true },
		lastSeen: { value: true },
		liveTracking: { value: true },
		friendLog: { value: true },
		// Private settings never reach the page, where any script could read them.
		watchedUsers: { value: "", hidden: true, private: true },
		// JSON lists of the universe and community ids being tracked
		trackedGames: { value: "", hidden: true, private: true },
		trackedGroups: { value: "", hidden: true, private: true },
		checkSpeed: {
			value: "normal",
			validValues: ["slowest", "slow", "normal", "fast", "faster", "fastest"],
		},
		// JSON map of `${kind}:${id}` to a speed, for anything not at checkSpeed.
		checkSpeeds: { value: "", hidden: true, private: true },
		activityLimit: { value: "250", validValues: ["100", "250", "500", "1000", "2000", "0"] },
		mutualCommunities: { value: true },
		instantJoin: { value: true },
		instantJoinDeeplink: { value: true },
		followsYou: { value: true },
		mutualFriends: { value: true },
		friendedFrom: { value: true },
		ageCheckBadge: { value: true },
		idVerifiedBadge: { value: true },
		hiddenGames: { value: true },
		unfriendAlert: { value: true },
		friendRequestDetails: { value: true },
		friendRequestFilters: { value: true },
		pinnedFriends: { value: true },
		// JSON list of the friends pinned first, in the order they were pinned
		pinnedFriendIds: { value: "", hidden: true, private: true },
		profileNotes: { value: true },
		bannedProfiles: { value: true },
		wearingGroups: { value: true },
		avatarDownload: { value: true },
		outfitsViewer: { value: true },
		currentSubplace: { value: true },
		playedTogether: { value: true },
		communityTools: { value: true },
		bulkUnfriend: { value: true },
	},
} as const satisfies SettingsSchema

const DEFS = new Map<string, SettingDef>(
	Object.entries(DEFAULT_SETTINGS).flatMap(([group, defs]) =>
		Object.entries(defs).map(([name, def]): [string, SettingDef] => [`${group}.${name}`, def]),
	),
)

export const getSettingDef = (path: string): SettingDef | undefined => DEFS.get(path)

export const SETTING_PATHS = [...DEFS.keys()] as SettingPath[]
