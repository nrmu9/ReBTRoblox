import type { GroupExports } from "@/runtime/pageFeatures"
import { getCurrentPage } from "@/runtime/page"
import { manifestCovers } from "@/runtime/pathPattern"
import { PAGE_GROUPS, PAGE_WORLD_GROUPS, type PageGroup } from "@/features/pageGroups"

// js/pages/<group>.js registers its code here rather than running it, so it doesn't matter whether
// the manifest adds it before or after main.js (dev/build.js writes the same names).
interface PageScriptScope {
	__btrPageCode?: Partial<Record<string, () => GroupExports>>
	__btrPageArrived?: (group: string) => void
}

const scope = globalThis as typeof globalThis & PageScriptScope
const code = (scope.__btrPageCode ??= {})
const waiting = new Set<() => void>()

scope.__btrPageArrived = () => {
	for (const check of waiting) {
		check()
	}
}

const pageAtStart = getCurrentPage()

/** The manifest adds this group to the document it loads, as it does the page's stylesheet. */
const manifestGroup: PageGroup | null =
	pageAtStart && manifestCovers(pageAtStart, location.pathname + location.search)
		? ((PAGE_GROUPS as Partial<Record<string, PageGroup>>)[pageAtStart.name] ?? null)
		: null

/** All document_start scripts are in by the time the document stops loading. */
const fromManifest = (group: PageGroup): Promise<(() => GroupExports) | null> => {
	const run = code[group]

	if (run || group !== manifestGroup || document.readyState !== "loading") {
		return Promise.resolve(run ?? null)
	}

	return new Promise((resolve) => {
		const done = () => {
			waiting.delete(check)
			document.removeEventListener("readystatechange", done)
			resolve(code[group] ?? null)
		}

		const check = () => {
			if (code[group]) {
				done()
			}
		}

		waiting.add(check)
		document.addEventListener("readystatechange", done)
	})
}

/** The page world half the manifest would have added; inject.js holds calls to it until it runs. */
const addPageWorldCode = (group: PageGroup) => {
	if (!(PAGE_WORLD_GROUPS as readonly PageGroup[]).includes(group)) {
		return
	}

	const script = document.createElement("script")
	script.src = chrome.runtime.getURL(`js/inject-pages/${group}.js`)
	script.addEventListener("load", () => script.remove(), { once: true })
	;(document.head ?? document.documentElement).append(script)
}

/** Runs a group's code: the copy the manifest added, or for a page reached without a reload, its file. */
export const loadPageGroup = async (group: PageGroup): Promise<GroupExports> => {
	let run = await fromManifest(group)

	if (!run) {
		addPageWorldCode(group)
		await import(chrome.runtime.getURL(`js/pages/${group}.js`))
		run = code[group] ?? null
	}

	if (!run) {
		throw new Error(`js/pages/${group}.js did not register its code`)
	}

	return run()
}
