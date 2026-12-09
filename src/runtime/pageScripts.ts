import type { GroupExports } from "@/runtime/pageFeatures"
import { getCurrentPage } from "@/runtime/page"
import { manifestCovers } from "@/runtime/pathPattern"
import { isOneOf } from "@/platform/pageInput"
import { PAGE_GROUPS, PAGE_WORLD_GROUPS, PAGE_WORLD_HOSTS, type PageGroup } from "@/features/pageGroups"

// The manifest can add js/pages/<group>.js before or after main.js.
const code = (globalThis.__btrPageCode ??= {})
const waiting = new Set<() => void>()

globalThis.__btrPageArrived = () => {
	for (const check of waiting) {
		check()
	}
}

const pageAtStart = getCurrentPage()

const groupOf: Partial<Record<string, PageGroup>> = PAGE_GROUPS

/** The manifest adds this group to the document it loads, as it does the page's stylesheet. */
const manifestGroup: PageGroup | null =
	pageAtStart && manifestCovers(pageAtStart, location.pathname + location.search)
		? (groupOf[pageAtStart.name] ?? null)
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

/** Adds the page world half the manifest would have added. inject.js holds calls to it until it runs. */
const addPageWorldCode = (group: PageGroup) => {
	if (!isOneOf(group, PAGE_WORLD_GROUPS) || PAGE_WORLD_HOSTS[group] === location.hostname) {
		return
	}

	const script = document.createElement("script")
	script.src = chrome.runtime.getURL(`js/inject-pages/${group}.js`)
	script.addEventListener("load", () => script.remove(), { once: true })
	;(document.head ?? document.documentElement).append(script)
}

/** Uses the copy the manifest added, or imports the file for a page reached without a reload. */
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
