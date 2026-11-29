import { angularHook } from "@/entries/inject/angular"
import { setHealthOwner } from "@/entries/inject/health"
import { contentScript } from "@/entries/inject/messaging"
import { reactHook } from "@/entries/inject/react"
import {
	markEarlyPages,
	pageSettings,
	RobuxToCash,
	setDevMode,
	setPageSettings,
	setSelectedRobuxToCashOption,
	writeCachedSettings,
} from "@/entries/inject/state"
import { injectedFunctions } from "@/entries/inject/functions"
import type { CashOption, InitArgs, InjectedName, PageSettings } from "@/core/messages"
import { leave } from "@/core/leave"

// Runs at document_start: the content bundle can land after Roblox renders, too late for hooks.

markEarlyPages()

let applySettings: ((...args: InitArgs) => void) | null = null

const startInject = () => {
	// Install-only hooks (DOM work here runs once on nothing); trailing names are setting gates.
	const EAGER_HOOKS: [InjectedName, ...string[]][] = [
		["avatar", "avatar.enabled"],
		["fullRangeBodyColors", "avatar.enabled", "avatar.fullRangeBodyColors"],
		["adjustAccessories", "avatar.enabled", "avatar.adjustAccessories"],
		["showOwnedAssets", "catalog.enabled", "catalog.showOwnedAssets"],
		["initReactRobuxToCash", "general.robuxToUSDRate"],
		["cacheRobuxAmount", "general.cacheRobuxAmount"],
		["higherRobuxPrecision", "general.higherRobuxPrecision"],
		["hideFriendActivity", "home.hideFriendActivity"],
		["homeRows"],
		["accurateContinue", "home.accurateContinue"],
		["robloxResponses"],
		["friendActions", "profile.friendLog"],
		["filterGames"],
		["ignoreR6Warning"],
		["hijackAuth"],
		["webpackHook", "create.enabled"],
		["removeAccessoryLimits", "avatar.removeAccessoryLimits"],
		["createAssetOptions", "create.enabled", "create.assetOptions"],
		["createDownloadVersion", "create.enabled", "create.downloadVersion"],
		["marketplacePageChanged", "create.enabled"],
		["gamedetails", "gamedetails.enabled"],
		["groupsModifyLayout", "groups.enabled", "groups.modifyLayout"],
		["showRecommendationPlayerCount", "home.showRecommendationPlayerCount"],
		["instantGameHoverAction", "home.instantGameHoverAction"],
		["inventoryTools", "inventory.enabled", "inventory.inventoryTools"],
		["itemdetails", "itemdetails.enabled"],
		["money", "general.robuxToUSDRate"],
		["profile", "profile.enabled"],
		["fastsearch", "general.fastSearch"],
		["fixChatMessages"],
		["markHydrated"],
		["navigation", "navigation.enabled"],
		["voiceStatus"],
		["buyWithoutReload", "catalog.buyWithoutReload"],
		["bookmarksRow", "general.bookmarks"],
	]

	const EAGER_HOOK_NAMES = EAGER_HOOKS.map(([name]) => name)

	// "none" is how the robux conversion says off.
	const isSettingOn = (path: string) => {
		const [group, key] = path.split(".")
		const value = pageSettings?.[group]?.[key]
		return value !== false && value !== "none"
	}

	// These read settings, so they wait for init.
	const SETTINGS_HOOKS: InjectedName[] = [
		"initReactFriends",
		"experiments",
		"pagedServers",
		"favoritesAtTop",
	]

	const registered = new Set<InjectedName>()

	const callInjected = (name: InjectedName, args: readonly unknown[] = []) => {
		// The content script names these, but anything on the page can send the event.
		if (!Object.hasOwn(injectedFunctions, name)) {
			return
		}

		const isRegistration = EAGER_HOOK_NAMES.includes(name) || SETTINGS_HOOKS.includes(name)

		if (isRegistration) {
			if (registered.has(name)) {
				return
			}
			registered.add(name)
		}

		setHealthOwner(name)

		try {
			;(injectedFunctions[name] as (...args: readonly unknown[]) => unknown)(...args)
		} catch (ex) {
			// The dev probe only hooks the content script's console; keep failures for the bridge.
			if (__DEV__) {
				try {
					const errors = ((globalThis as any).__btrInjectErrors ??= [])
					errors.push(name + ": " + ((ex as Error)?.stack || ex))
				} catch {}
			}

			console.error("[btr] injected function " + name + " failed", ex)

			// For the error log, which this side cannot reach itself.
			contentScript.send("injectError", name, String((ex as Error)?.stack || ex).slice(0, 2000))
		} finally {
			setHealthOwner("")
		}
	}

	contentScript.listen("call", (name, args) => {
		callInjected(name, Array.isArray(args) ? args : [])
	})

	// This world outlives an extension reload; the content script that drew the notice doesn't.
	document.addEventListener("click", (ev) => {
		const close = (ev.target as Element | null)?.closest?.(
			".btr-whatsnew-close, .btr-whatsnew-done, .btr-activity-toast-dismiss, .btr-unfriend-close",
		)

		leave(close?.closest(".btr-whatsnew, .btr-activity-toast, .btr-unfriend-toast"))
	})

	if (__DEV__) {
		;(window as any).btrWhatsNew = (since?: string) => contentScript.send("devWhatsNew", since ?? null)
		;(window as any).btrRateLimit = (seconds = 30) => contentScript.send("devRateLimit", seconds)
	}

	for (const [name, ...gates] of EAGER_HOOKS) {
		if (gates.every(isSettingOn)) {
			callInjected(name)
		}
	}

	applySettings = (newSettings, isDevMode, cashOption) => {
		setPageSettings(newSettings)
		writeCachedSettings(newSettings)
		markEarlyPages()
		setDevMode(isDevMode)
		setSelectedRobuxToCashOption(cashOption)
		RobuxToCash.selectedRobuxToCashOption = cashOption

		for (const name of SETTINGS_HOOKS) {
			callInjected(name)
		}
	}

	// init fires once; this keeps settings live without a reload.
	contentScript.listen("updateSettings", (newSettings: PageSettings, cashOption: CashOption) => {
		setPageSettings(newSettings)
		writeCachedSettings(newSettings)
		markEarlyPages()
		setSelectedRobuxToCashOption(cashOption)
		RobuxToCash.selectedRobuxToCashOption = cashOption
	})

	reactHook.init()
	angularHook.init()
}

startInject()

document.addEventListener(
	"btroblox/init",
	(ev) => {
		const [newSettings, isDevMode, cashOption] = (ev as CustomEvent<InitArgs>).detail
		applySettings?.(newSettings, isDevMode, cashOption)
	},
	{ once: true },
)
