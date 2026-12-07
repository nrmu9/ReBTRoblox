import type { CashOption } from "@/platform/messages"
import type { PageSettings, SettingPath, StoredValue } from "@/platform/settings/types"
import { isRecord } from "@/platform/pageInput"
import { navigationFlags } from "@/features/navigation/earlyItems"
import { heldSpace } from "@/dom/holdSpace"

// Hooks run before settings arrive; the cached copy keeps disabled features unhooked.
const SETTINGS_CACHE_KEY = "ReBTRoblox:pageSettings"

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

/** One stored value; undefined for a private setting or one missing from an old cached copy. */
export const settingValue = <P extends SettingPath>(path: P): StoredValue<P> | undefined => {
	const [group, name] = path.split(".") as [string, string]
	return (pageSettings as Partial<Record<string, Partial<Record<string, StoredValue<P>>>>>)[group]?.[name]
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

/** Sent by the content script as its setting values. */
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
export const settings = new Proxy({} as PageSettings, {
	get: (_t, key) => (pageSettings as Record<PropertyKey, unknown> | undefined)?.[key],
})

const formatters = new Map<number, Intl.NumberFormat>()

const formatNumber = (num: number, fractions: number) => {
	let formatter = formatters.get(fractions)

	if (!formatter) {
		formatter = new Intl.NumberFormat("en-US", {
			minimumFractionDigits: fractions,
			maximumFractionDigits: fractions,
		})
		formatters.set(fractions, formatter)
	}

	return formatter.format(num)
}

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
		const cashString = formatNumber(cash, option.currency.numFractions ?? 0)

		return `${option.currency.symbol}${cashString}`
	},
}
