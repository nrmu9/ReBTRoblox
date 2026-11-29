import { SETTINGS } from "@/feat/settings"
import PAGES from "@/core/pages.json"
import BASE_CSS from "@/core/baseCss.json"
import { manifestCovers } from "@/core/pathPattern"

// Page registry and stylesheet management, split out of the legacy js/main.js.

export let currentPage: any = null

export const setCurrentPage = (page: any): void => {
	currentPage = page
}

// Populated by the page modules in src/pages.
export const pageInit: Record<string, (...args: any[]) => void> = {}
export const pageReset: Record<string, ((...args: any[]) => void)[]> = {}

/**
 * Each page: the paths it is on (matches, regular expressions against the path,
 * for routing) and its stylesheets. Release builds also put those in through
 * the manifest, on the pages its `paths` (match pattern paths) cover, so they
 * apply before the page first paints: dev/build.js reads the same file.
 */
export const PAGE_INFO: Record<string, any> = PAGES

/** The stylesheets every page on this site has, before its own. dev/build.js reads the same file. */
export const baseCSS = (host: string): string[] =>
	(BASE_CSS as Record<string, string[]>)[host] ?? BASE_CSS.default

const activeStyleSheets: Record<string, HTMLLinkElement> = {}
const reloadingStyleSheets: Record<string, number> = {}

export const startReloadingCSS = (path: string, skipFirst?: boolean) => {
	if (reloadingStyleSheets[path]) {
		return
	}

	const styleSheet = activeStyleSheets[path]
	if (!styleSheet) {
		return
	}

	const key = Date.now()
	reloadingStyleSheets[path] = key

	let lastCssText: string | undefined

	setInterval(async () => {
		if (reloadingStyleSheets[path] !== key) {
			return
		}
		if (document.visibilityState === "hidden") {
			return
		}
		if (!chrome.runtime?.id) {
			return
		} // Stop if extension context is invalidated

		const newUrl = `${chrome.runtime.getURL(path)}?_=${Date.now()}`

		const res = await fetch(newUrl)
		const cssText = await res.text()

		if (reloadingStyleSheets[path] !== key) {
			return
		}

		if (lastCssText !== cssText && (lastCssText || !skipFirst)) {
			styleSheet.href = newUrl
		}

		lastCssText = cssText
	}, 2000)
}

export const insertCSS = (...paths: string[]) => {
	for (const path of paths) {
		if (activeStyleSheets[path]) {
			continue
		}

		// Firefox keeps a stylesheet by its address through reloads and even
		// updates, which left new styles out. The address carries the version,
		// and in dev builds the time, so a change always loads.
		const styleSheet = document.createElement("link")
		styleSheet.href =
			__DEV__ || SETTINGS.get("general.themeHotReload")
				? `${chrome.runtime.getURL(path)}?_=${Date.now()}`
				: `${chrome.runtime.getURL(path)}?v=${chrome.runtime.getManifest().version}`
		styleSheet.rel = "stylesheet"

		const parent = document.head || document.documentElement
		parent.append(styleSheet)

		activeStyleSheets[path] = styleSheet

		if (SETTINGS.get("general.themeHotReload")) {
			startReloadingCSS(path, true)
		}
	}
}

export const removeCSS = (...paths: string[]) => {
	for (const path of paths) {
		const styleSheet = activeStyleSheets[path]
		if (!styleSheet) {
			continue
		}

		styleSheet.remove()
		delete activeStyleSheets[path]
		delete reloadingStyleSheets[path]
	}
}

let currentPageCSS: string[] = []

// What the manifest put in when the tab loaded, in a release build: the base
// stylesheets, and those of the page it loaded on if its paths cover the
// address. They are in before the first paint and can't be taken out, so they
// are never added again. Another page reached without a reload, or an address
// the manifest's paths don't cover, gets its own the old way.
let manifestCSS: Set<string> | null = null

export const updatePageCSS = () => {
	const cssFiles = [...baseCSS(location.host), ...(currentPage?.css ?? [])]

	const theme = SETTINGS.get("general.theme")

	if (theme !== "default") {
		cssFiles.push(...cssFiles.map((path) => `${theme}/${path}`))
	}

	manifestCSS ??= new Set(
		__MANIFEST_CSS__
			? [
					...baseCSS(location.host),
					...(currentPage && manifestCovers(currentPage, location.pathname + location.search)
						? currentPage.css
						: []),
				]
			: [],
	)

	// Reloading a stylesheet as it changes needs one of our own to reload.
	const added = SETTINGS.get("general.themeHotReload")
		? cssFiles
		: cssFiles.filter((path) => !manifestCSS!.has(path))

	insertCSS(...added.map((path) => `css/${path}`))
	removeCSS(...currentPageCSS.filter((path) => !added.includes(path)).map((path) => `css/${path}`))

	currentPageCSS = added
}

export const getCurrentPage = (): any => {
	for (const [name, page] of Object.entries(PAGE_INFO) as [string, any][]) {
		const domainMatches = page.domainMatches ?? ["www.roblox.com", "web.roblox.com"]

		if (!domainMatches.includes(location.hostname)) {
			continue
		}

		for (let pattern of page.matches) {
			// locale prefixed urls
			if (pattern.startsWith("^")) {
				pattern = `^(?:/\\w{2}|/\\w{2}-\\w{2,3})?${pattern.slice(1)}`
			}

			const matches = location.pathname.match(new RegExp(pattern, "i"))
			if (matches) {
				return { ...page, name, matches: matches.slice(1) }
			}
		}
	}

	return null
}
