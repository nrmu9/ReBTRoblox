import type PAGES from "@/core/pages.json"
import type { InjectedFunctions } from "@/entries/inject/functions"

/** Site-wide scopes: a feature listing one runs once per document on that host. */
export const SITES = ["www", "create"] as const

export type SiteName = (typeof SITES)[number]
export type PageName = keyof typeof PAGES
export type FeatureScope = SiteName | PageName

export interface FeatureLog {
	/** Goes to the error log, tagged with the feature id. */
	error(...args: unknown[]): void
	warn(...args: unknown[]): void
}

export interface FeatureContext {
	readonly id: string
	/** The page id from pages.json, or the site for a site-wide feature. */
	readonly pageName: FeatureScope
	/** The page's route captures, such as the user id on a profile. */
	readonly params: readonly string[]
	/** Aborted when the page resets, the tab navigates away, or the feature is turned off. */
	readonly signal: AbortSignal
	readonly log: FeatureLog
	readonly settings: {
		get(path: string): unknown
		isOn(path: string): boolean
	}
	/** hook.ts watch, stopped with the signal. */
	watch(selector: string, fn: (element: Element) => void, options?: { once?: boolean }): void
	/** addEventListener, removed with the signal. */
	on<E extends Event = Event>(
		target: EventTarget,
		type: string,
		fn: (event: E) => void,
		options?: AddEventListenerOptions,
	): void
	/** SETTINGS.onChange, removed with the signal. */
	onSettingChange(path: string, fn: (value: unknown) => void): void
}

/** Page world functions that take no arguments, which is every hook. */
export type PageHookName = {
	[K in keyof InjectedFunctions]: Parameters<InjectedFunctions[K]> extends [] ? K : never
}[keyof InjectedFunctions]

export interface PageHook {
	name: PageHookName
	/** Installed at document_start by src/entries/inject/eagerHooks.ts, which must list it with the same settings. */
	eager?: boolean
}

export interface FeatureDefinition {
	id: string
	/** Every one must be on. */
	settings?: string | readonly string[]
	pages: FeatureScope | readonly FeatureScope[]
	run?(ctx: FeatureContext): void | Promise<void>
	/** A page world function called before run; a second call is a no-op on that side. */
	page?: PageHook
	/** False when the feature cannot stop cleanly, so a setting change waits for the next page load. */
	live?: boolean
}

export interface Feature {
	readonly id: string
	readonly settings: readonly string[]
	readonly pages: readonly FeatureScope[]
	readonly siteWide: boolean
	readonly live: boolean
	readonly page: PageHook | null
	readonly run: ((ctx: FeatureContext) => void | Promise<void>) | null
}

const list = <T>(value: T | readonly T[] | undefined): readonly T[] =>
	value === undefined ? [] : Array.isArray(value) ? value : [value as T]

export const defineFeature = (definition: FeatureDefinition): Feature => {
	const pages = list(definition.pages)

	if (!definition.id || !pages.length) {
		throw new Error(`Feature "${definition.id}" needs an id and at least one page`)
	}

	const siteWide = pages.some((page) => (SITES as readonly string[]).includes(page))

	if (siteWide && pages.length > 1) {
		throw new Error(`Feature "${definition.id}" mixes a site-wide scope with pages`)
	}

	return {
		id: definition.id,
		settings: list(definition.settings),
		pages,
		siteWide,
		live: definition.live ?? true,
		page: definition.page ?? null,
		run: definition.run ?? null,
	}
}

/** Same rule as the page world's gates: "none" is how a choice says off. */
export const isOnValue = (value: unknown): boolean => value !== false && value !== "none"
