import { SETTINGS } from "@/platform/settings"
import PAGES from "@/runtime/pages.json"
import BASE_CSS from "@/runtime/baseCss.json"
import { manifestCovers } from "@/runtime/pathPattern"
import type { PageName } from "@/runtime/define"
import { fetchFile } from "@/api/files"

interface PageInfo {
	/** Regexes for routing. */
	matches: readonly string[]
	/** Manifest match patterns (dev/build.js). */
	paths?: readonly string[]
	excludePaths?: readonly string[]
	css: readonly string[]
	domainMatches?: readonly string[]
}

export interface CurrentPage extends Omit<PageInfo, "matches"> {
	name: PageName
	/** What the matching route captured from the path. */
	matches: string[]
}

export let currentPage: CurrentPage | null = null

export const setCurrentPage = (page: CurrentPage | null): void => {
	currentPage = page
}

let pageController = new AbortController()

/** Aborted when Roblox swaps the page; for code that the feature runtime doesn't run. */
export const pageSignal = (): AbortSignal => pageController.signal

export const resetPageSignal = (): void => {
	pageController.abort()
	pageController = new AbortController()
}

export const PAGE_INFO: Readonly<Record<PageName, PageInfo>> = PAGES

/** dev/build.js reads the same file. */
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
		} // extension context invalidated

		const newUrl = `${chrome.runtime.getURL(path)}?_=${Date.now()}`

		const res = await fetchFile(newUrl)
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

		// Firefox caches stylesheets by address across reloads and even updates.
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

/** Inserts a stylesheet and resolves once it has loaded or failed, or after `timeout` ms. */
export const loadCSS = (path: string, timeout: number): Promise<void> => {
	insertCSS(path)
	const link = activeStyleSheets[path]

	if (!link || link.sheet) {
		return Promise.resolve()
	}

	return new Promise((resolve) => {
		const done = () => resolve()
		link.addEventListener("load", done, { once: true })
		link.addEventListener("error", done, { once: true })
		setTimeout(done, timeout)
	})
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

// Injected by the manifest at load; those can't be removed, so they are never added again.
let manifestCSS: Set<string> | null = null

export const updatePageCSS = () => {
	const cssFiles = [...baseCSS(location.host), ...(currentPage?.css ?? [])]

	const theme = SETTINGS.get("general.theme")

	if (theme !== "default") {
		cssFiles.push(...cssFiles.map((path) => `${theme}/${path}`))
	}

	const manifest = (manifestCSS ??= new Set(
		__MANIFEST_CSS__
			? [
					...baseCSS(location.host),
					...(currentPage && manifestCovers(currentPage, location.pathname + location.search)
						? currentPage.css
						: []),
				]
			: [],
	))

	// Hot reload needs a <link> of our own to reload.
	const added = SETTINGS.get("general.themeHotReload")
		? cssFiles
		: cssFiles.filter((path) => !manifest.has(path))

	insertCSS(...added.map((path) => `css/${path}`))
	removeCSS(...currentPageCSS.filter((path) => !added.includes(path)).map((path) => `css/${path}`))

	currentPageCSS = added
}

export const getCurrentPage = (): CurrentPage | null => {
	for (const [name, page] of Object.entries(PAGE_INFO) as [PageName, PageInfo][]) {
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
