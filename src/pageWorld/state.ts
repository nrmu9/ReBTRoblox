import type { CashOption } from "@/platform/messages"
import type { PageSettings, SettingPath, StoredValue } from "@/platform/settings/types"
import { isRecord } from "@/platform/pageInput"
import { navigationFlags } from "@/features/navigation/earlyItems"
import { heldSpace } from "@/dom/holdSpace"
import { formatCash } from "@/features/robux/cashFormat"
import { SITE_PREFIX } from "@/platform/siteLocalStorage"
import { getUnknown } from "@/util/unknown"

// Hooks run before settings arrive. The cached copy keeps disabled features unhooked.
const SETTINGS_CACHE_KEY = `${SITE_PREFIX}pageSettings`

/** Only its shape is checked: readers compare or parse each value before using it. */
const readCachedSettings = (): PageSettings | null => {
	try {
		const data: unknown = JSON.parse(localStorage.getItem(SETTINGS_CACHE_KEY) ?? "null")
		return isRecord(data) && Object.values(data).every(isRecord) ? (data as PageSettings) : null
	} catch {
		return null
	}
}

export const writeCachedSettings = (value: PageSettings) => {
	try {
		const json = JSON.stringify(value)

		if (localStorage.getItem(SETTINGS_CACHE_KEY) !== json) {
			localStorage.setItem(SETTINGS_CACHE_KEY, json)
		}
	} catch {}
}

export let pageSettings: PageSettings = readCachedSettings() ?? {}

/** One stored value. Undefined for a private setting or one missing from an old cached copy. */
export const settingValue = <P extends SettingPath>(path: P): StoredValue<P> | undefined => {
	const [group = "", name = ""] = path.split(".")
	const groups: Partial<Record<string, Partial<Record<string, unknown>>>> = pageSettings
	// Each path's value type is in the settings table, which a lookup by name can't reach.
	return groups[group]?.[name] as StoredValue<P> | undefined
}

// css/early.css and gamedetails.css style these pages before first paint.
const EARLY_PAGES: Array<[name: string, path: RegExp, setting: SettingPath]> = [
	["profile", /^(?:\/[a-z]{2}(?:-[a-z]{2,3})?)?\/users\/\d+\/profile/i, "profile.enabled"],
	["gamedetails", /^(?:\/[a-z]{2}(?:-[a-z]{2,3})?)?\/games\/\d+\//i, "gamedetails.enabled"],
]

// css/early.css styles these from first paint, while their setting is on.
const EARLY_FLAGS: Array<[name: string, setting: SettingPath]> = [
	["hide-message-count", "navigation.hideMessageCount"],
	["hide-request-count", "navigation.hideRequestCount"],
	["streamer", "general.streamerMode"],
]

export const markEarlyPages = () => {
	const pages = EARLY_PAGES.filter(
		([, path, setting]) => path.test(location.pathname) && settingValue(setting) !== false,
	).map(([name]) => name)

	const flags = EARLY_FLAGS.filter(([, setting]) => settingValue(setting) === true).map(([name]) => name)

	if (settingValue("navigation.enabled") !== false && location.host !== "create.roblox.com") {
		flags.push(...navigationFlags(settingValue("navigation.elements")))
	}

	const feedSpace = heldSpace("blogfeed")
	if (feedSpace) {
		// With the list's gap, less the feed's own margin.
		document.documentElement.style.setProperty("--btr-blogfeed-space", `${feedSpace + 5}px`)
	}

	if (pages.length || flags.length) {
		document.documentElement.dataset["btrEarly"] = [...pages, ...flags].join(" ")
	} else {
		delete document.documentElement.dataset["btrEarly"]
	}
}

export let IS_DEV_MODE = false
export let selectedRobuxToCashOption: CashOption | null = null

export const setPageSettings = (value: PageSettings) => {
	pageSettings = value
}

export const setDevMode = (value: boolean) => {
	IS_DEV_MODE = value
}

export const setSelectedRobuxToCashOption = (value: CashOption | null) => {
	selectedRobuxToCashOption = value
}

// A proxy, so readers see pageSettings after init replaces it.
export const settings = new Proxy<PageSettings>(
	{},
	{
		get: (_t, key) => (pageSettings ? getUnknown(pageSettings, key) : undefined),
	},
)

export const RobuxToCash = {
	getSelectedOption() {
		return selectedRobuxToCashOption
	},
	isEnabled() {
		const option = this.getSelectedOption()
		return !!option && option.name !== "none" && option.cash > 0
	},
	/** Only when isEnabled(). */
	convert(robux: number) {
		const option = this.getSelectedOption()

		if (!option) {
			throw new TypeError("no robux to cash option")
		}

		const cash = Math.round((robux * option.cash) / option.robux + 0.4999) / 100
		return formatCash(cash, option.currency)
	},
}
