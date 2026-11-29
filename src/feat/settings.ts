import { deferredPromise } from "@/core/deferred"
import { IS_BACKGROUND_PAGE, STORAGE } from "@/core/env"
import { backgroundScript, contentScript } from "@/core/messaging"
import { SHARED_DATA } from "@/feat/sharedData"

/** Only settings that differ from their default are written, keyed by path. */
const STORAGE_KEY = "btrSettings"

/** Left in place as the only way back if a converted profile turns out wrong. */
const LEGACY_STORAGE_KEY = "settings"

const STORAGE_FORMAT = 3

const SAVE_DEBOUNCE_MS = 120

export const DEFAULT_SETTINGS = {
	loaded: undefined as boolean | undefined,
	firstLoad: undefined as boolean | undefined,
	loadError: undefined as unknown,
	_version: 2,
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
		enabled: { value: true, version: 2 },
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
}

for (const list of Object.values(DEFAULT_SETTINGS) as any[]) {
	if (list instanceof Object) {
		for (const setting of Object.values(list) as any[]) {
			setting.default = true
		}
	}
}

export const SETTINGS: Record<string, any> = {
	_onChangeListeners: [],
	_loadPromise: deferredPromise<unknown>(),

	firstLoad: false,
	loaded: false,

	loadedSettings: JSON.parse(
		JSON.stringify(DEFAULT_SETTINGS, (key, value) => (key === "validValues" ? undefined : value)),
	),

	_saveTimer: null as ReturnType<typeof setTimeout> | null,

	/** The sparse form actually written: path to value, defaults omitted. */
	_collectOverrides() {
		const values: Record<string, any> = {}

		for (const [groupName, group] of Object.entries(this.loadedSettings) as [string, any][]) {
			if (!(group instanceof Object)) {
				continue
			}

			for (const [settingName, setting] of Object.entries(group) as [string, any][]) {
				if (!(setting instanceof Object) || setting.default !== false) {
					continue
				}

				const settingPath = `${groupName}.${settingName}`
				const defaultSetting = this._getSetting(settingPath, DEFAULT_SETTINGS)

				values[settingPath] =
					defaultSetting?.version === undefined
						? { v: setting.value }
						: { v: setting.value, ver: defaultSetting.version }
			}
		}

		return values
	},

	_save() {
		if (!IS_BACKGROUND_PAGE || !this.loaded || this.loadError) {
			return
		}

		if (this._saveTimer) {
			return
		}

		this._saveTimer = setTimeout(() => {
			this._saveTimer = null
			this._flush()
		}, SAVE_DEBOUNCE_MS)
	},

	_flush(isRetry = false, onSaved?: () => void) {
		// When it was saved, so browser sync can tell which copy is newer.
		const payload = { format: STORAGE_FORMAT, values: this._collectOverrides(), savedAt: Date.now() }

		STORAGE.set({ [STORAGE_KEY]: payload }, () => {
			const error = chrome.runtime.lastError

			if (!error) {
				onSaved?.()
				return
			}

			console.warn("[btr] failed to save settings", error.message)

			// One retry covers a transient quota or a write racing shutdown.
			if (!isRetry) {
				setTimeout(() => this._flush(true, onSaved), 400)
			}
		})
	},

	_applyStored(stored: any) {
		if (!stored || stored.format !== STORAGE_FORMAT || !(stored.values instanceof Object)) {
			return false
		}

		for (const [settingPath, entry] of Object.entries(stored.values) as [string, any][]) {
			if (!(entry instanceof Object)) {
				continue
			}

			const defaultSetting = this._getSetting(settingPath, DEFAULT_SETTINGS)

			// Dropped since this was written, or bumped, so it falls back to default.
			if (!defaultSetting || defaultSetting.version !== entry.ver) {
				continue
			}

			if (!this._isValid(settingPath, entry.v)) {
				continue
			}

			this._set(settingPath, entry.v, false, false)
		}

		return true
	},

	/** Converts the pre v3 nested blob, which stored every setting including defaults. */
	_applyLegacy(data: any) {
		if (!data || data._version !== DEFAULT_SETTINGS._version) {
			return false
		}

		for (const [groupName, group] of Object.entries(data) as [string, any][]) {
			if (!(group instanceof Object)) {
				continue
			}

			for (const [settingName, loadedSetting] of Object.entries(group) as [string, any][]) {
				if (!(loadedSetting instanceof Object) || loadedSetting.default) {
					continue
				}

				const settingPath = `${groupName}.${settingName}`
				const defaultSetting = this._getSetting(settingPath, DEFAULT_SETTINGS)

				if (!defaultSetting || defaultSetting.version !== loadedSetting.version) {
					continue
				}

				if (!this._isValid(settingPath, loadedSetting.value)) {
					continue
				}

				this._set(settingPath, loadedSetting.value, false, false)
			}
		}

		return true
	},

	/** The nested snapshot handed to content scripts at document_start. */
	_applyShared(data: any) {
		for (const [groupName, group] of Object.entries(data) as [string, any][]) {
			if (!(group instanceof Object)) {
				continue
			}

			for (const [settingName, sharedSetting] of Object.entries(group) as [string, any][]) {
				if (!(sharedSetting instanceof Object) || sharedSetting.default) {
					continue
				}

				const settingPath = `${groupName}.${settingName}`

				if (!this._getSetting(settingPath, DEFAULT_SETTINGS)) {
					continue
				}

				this._set(settingPath, sharedSetting.value, false, false)
			}
		}

		this._markLoaded()
	},

	_markLoaded() {
		if (!this.loaded) {
			this.loaded = true
			this._loadPromise.$resolve(this.loadedSettings)
		}
	},

	load(fn: (...args: any[]) => void) {
		if (!this.firstLoad) {
			this.firstLoad = true

			if (IS_BACKGROUND_PAGE) {
				STORAGE.get([STORAGE_KEY, LEGACY_STORAGE_KEY], (data) => {
					this.loadError = chrome.runtime.lastError

					if (this.loadError) {
						console.warn("[btr] failed to read settings", this.loadError.message)
					} else if (!this._applyStored(data?.[STORAGE_KEY])) {
						// First run on the new format.
						if (this._applyLegacy(data?.[LEGACY_STORAGE_KEY])) {
							this._markLoaded()
							this._flush()
						}
					}

					this._markLoaded()
				})
			}
		}

		this._loadPromise.then(fn)
	},

	serialize() {
		if (!this.loaded) {
			throw new Error("Settings are not loaded")
		}

		const settings = JSON.parse(JSON.stringify(this.loadedSettings))
		delete settings._version

		for (const group of Object.values(settings) as any[]) {
			for (const [name, setting] of Object.entries(group) as [string, any][]) {
				group[name] = setting.value
			}
		}

		return settings
	},

	/** No private settings: the page side shares the page with every script running there. */
	serializeForPage() {
		const settings = this.serialize()

		for (const [groupName, group] of Object.entries(DEFAULT_SETTINGS) as [string, any][]) {
			for (const [name, setting] of Object.entries(group ?? {}) as [string, any][]) {
				if (setting?.private) {
					delete settings[groupName]?.[name]
				}
			}
		}

		return settings
	},

	_getSetting(path: string, root: any) {
		const index = path.indexOf(".")
		if (index === -1) {
			return
		}

		const groupName = path.slice(0, index)
		const settingName = path.slice(index + 1)

		const group = root[groupName]
		if (!(group instanceof Object)) {
			return
		}

		const setting = group[settingName]
		if (!(setting instanceof Object && "value" in setting)) {
			return
		}

		return setting
	},

	_isValid(settingPath: string, value: any) {
		const setting = this._getSetting(settingPath, this.loadedSettings)

		if (!setting) {
			return false
		}

		if (typeof value !== typeof setting.value) {
			return false
		}

		const defaultSetting = this._getSetting(settingPath, DEFAULT_SETTINGS)
		if (defaultSetting.validValues && !defaultSetting.validValues.includes(value)) {
			return false
		}

		return true
	},

	_set(settingPath: string, value: any, isDefault = false, shouldSave = false) {
		if (!this._isValid(settingPath, value)) {
			return false
		}

		const setting = this._getSetting(settingPath, this.loadedSettings)

		if (setting.value === value && !!isDefault === setting.default) {
			return false
		}

		setting.value = value
		setting.default = !!isDefault

		if (this.loaded) {
			if (shouldSave) {
				if (IS_BACKGROUND_PAGE) {
					this._save()
				} else {
					backgroundScript.send("setSetting", { path: settingPath, value, default: !!isDefault })
				}
			}

			const listeners = [
				...(this._onChangeListeners[settingPath] ?? []),
				...(this._onChangeListeners["*"] ?? []),
			]
			for (const fn of listeners) {
				try {
					fn(setting.value, setting.default, settingPath)
				} catch (ex) {
					console.error(ex)
				}
			}
		}

		return true
	},

	hasSetting(settingPath: string) {
		return !!this._getSetting(settingPath, this.loadedSettings)
	},

	get(settingPath: string) {
		if (!this.loaded) {
			throw new Error("Settings are not loaded")
		}

		const setting = this._getSetting(settingPath, this.loadedSettings)
		if (!setting) {
			throw new TypeError(`'${settingPath}' is not a valid setting`)
		}

		return setting.value
	},

	set(settingPath: string, value: any) {
		if (!this.loaded) {
			throw new Error("Settings are not loaded")
		}

		if (!this._isValid(settingPath, value)) {
			throw new Error(`Invalid value '${typeof value} ${String(value)}' to '${settingPath}'`)
		}

		const defaultSetting = this._getSetting(settingPath, DEFAULT_SETTINGS)

		this._set(settingPath, value, defaultSetting?.value === value, true)
	},

	getIsDefault(settingPath: string) {
		if (!this.loaded) {
			throw new Error("Settings are not loaded")
		}

		const setting = this._getSetting(settingPath, this.loadedSettings)
		if (!setting) {
			throw new TypeError(`'${settingPath}' is not a valid setting`)
		}

		return setting.default
	},

	reset(settingPath: string) {
		if (!this.loaded) {
			throw new Error("Settings are not loaded")
		}

		const defaultSetting = this._getSetting(settingPath, DEFAULT_SETTINGS)
		if (!defaultSetting) {
			throw new TypeError(`'${settingPath}' is not a valid setting`)
		}

		const value = defaultSetting.value
		if (!this._isValid(settingPath, value)) {
			throw new Error(`Invalid value '${typeof value} ${String(value)}' to '${settingPath}'`)
		}

		this._set(settingPath, value, true, true)
	},

	resetToDefault() {
		if (!this.loaded) {
			throw new Error("Settings are not loaded")
		}

		for (const [groupName, group] of Object.entries(DEFAULT_SETTINGS) as [string, any][]) {
			if (!(group instanceof Object)) {
				continue
			}

			for (const [settingName, setting] of Object.entries(group) as [string, any][]) {
				this._set(`${groupName}.${settingName}`, setting.value, true, true)
			}
		}

		if (IS_BACKGROUND_PAGE) {
			this.loadError = false
			this._save()
		}
	},

	onChange(settingPath: string | ((...args: any[]) => void), fn?: (...args: any[]) => void): () => void {
		if (typeof settingPath === "function") {
			fn = settingPath
			settingPath = "*"
		}

		const listeners = (this._onChangeListeners[settingPath] ??= [])
		listeners.push(fn)

		return () => {
			const index = listeners.indexOf(fn)
			if (index !== -1) {
				listeners.splice(index, 1)
			}
		}
	},
}

if (IS_BACKGROUND_PAGE) {
	contentScript.listenAll({
		setSetting(data, respond) {
			SETTINGS.load(() => {
				SETTINGS._set(data.path, data.value, data.default, true)
			})

			respond()
		},
	})

	// Page scripts can request the same payload, so private settings stay out of it.
	const withoutPrivate = () => {
		const loaded = JSON.parse(JSON.stringify(SETTINGS.loadedSettings))

		for (const [groupName, group] of Object.entries(DEFAULT_SETTINGS) as [string, any][]) {
			for (const [name, setting] of Object.entries(group ?? {}) as [string, any][]) {
				if (setting?.private) {
					delete loaded[groupName]?.[name]
				}
			}
		}

		return loaded
	}

	// The payload makes settings readable synchronously at document_start, so it stays current.
	SETTINGS.load(() => SHARED_DATA.set("settings", withoutPrivate()))
	SETTINGS.onChange(() => SHARED_DATA.set("settings", withoutPrivate()))
} else {
	SHARED_DATA.load(() => {
		const shared = SHARED_DATA.get("settings")

		if (shared) {
			SETTINGS._applyShared(shared)
		}

		// Private ones come from storage instead, a moment later; their listeners pick them up.
		STORAGE.get(STORAGE_KEY, (data) => {
			if (!chrome.runtime.lastError) {
				SETTINGS._applyStored(data?.[STORAGE_KEY])
			}
		})
	})
}

chrome.storage.onChanged.addListener((changes, areaName) => {
	if (areaName !== "local" || !changes[STORAGE_KEY] || !SETTINGS.loaded) {
		return
	}

	const stored = changes[STORAGE_KEY].newValue as
		{ format?: number; values?: Record<string, any> } | undefined

	if (!stored || stored.format !== STORAGE_FORMAT || !(stored.values instanceof Object)) {
		return
	}

	// Anything no longer present in the write has gone back to its default.
	for (const [groupName, group] of Object.entries(SETTINGS.loadedSettings) as [string, any][]) {
		if (!(group instanceof Object)) {
			continue
		}

		for (const [settingName, setting] of Object.entries(group) as [string, any][]) {
			if (!(setting instanceof Object) || setting.default !== false) {
				continue
			}

			// Applied without saving, or every tab writes the change back and can undo a newer one.
			if (!(`${groupName}.${settingName}` in stored.values)) {
				const path = `${groupName}.${settingName}`
				SETTINGS._set(path, SETTINGS._getSetting(path, DEFAULT_SETTINGS)?.value, true, false)
			}
		}
	}

	// _set ignores a value that already matches, so our own write is a no op.
	SETTINGS._applyStored(stored)
})
