// Hooks run before settings arrive; the cached copy keeps disabled features unhooked.
const SETTINGS_CACHE_KEY = "ReBTRoblox:pageSettings"

const readCachedSettings = () => {
	try {
		const json = localStorage.getItem(SETTINGS_CACHE_KEY)
		return json ? JSON.parse(json) : null
	} catch {
		return null
	}
}

export const writeCachedSettings = (value: any) => {
	try {
		localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(value))
	} catch {}
}

export let pageSettings: any = readCachedSettings() ?? {}

// css/early.css hides the sections these pages replace before first paint.
const EARLY_PAGES: Array<[name: string, path: RegExp, group: string]> = [
	["profile", /^(?:\/[a-z]{2}(?:-[a-z]{2,3})?)?\/users\/\d+\/profile/i, "profile"],
]

export const markEarlyPages = () => {
	const pages = EARLY_PAGES.filter(
		([, path, group]) => path.test(location.pathname) && pageSettings?.[group]?.enabled !== false,
	).map(([name]) => name)

	if (pages.length) {
		document.documentElement.dataset.btrEarly = pages.join(" ")
	} else {
		delete document.documentElement.dataset.btrEarly
	}
}

export let IS_DEV_MODE = false
export let selectedRobuxToCashOption: any = null

export const setPageSettings = (value: any) => {
	pageSettings = value
}

export const setDevMode = (value: boolean) => {
	IS_DEV_MODE = value
}

export const setSelectedRobuxToCashOption = (value: any) => {
	selectedRobuxToCashOption = value
}

// A proxy, so readers see pageSettings after init replaces it.
export const settings = new Proxy({} as any, {
	get: (_t, key) => pageSettings?.[key],
})

const formatNumber = (num: number | string) => String(num).replace(/(\d\d*?)(?=(?:\d{3})+(?:\.|$))/gy, "$1,") // Intl.NumberFormat().format(num)

export const RobuxToCash = {
	selectedRobuxToCashOption: selectedRobuxToCashOption,

	getSelectedOption() {
		return this.selectedRobuxToCashOption
	},
	isEnabled() {
		const option = this.getSelectedOption()
		return !!option && option.name !== "none" && option.cash > 0
	},
	convert(robux: number) {
		const option = this.getSelectedOption()

		const cash = Math.round((robux * option.cash) / option.robux + 0.4999) / 100
		const cashString = formatNumber(cash.toFixed(option.currency.numFractions))

		return `${option.currency.symbol}${cashString}`
	},
}
