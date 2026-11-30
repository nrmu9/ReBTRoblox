import type PAGES from "@/core/pages.json"
import type { InjectedFunctions } from "@/entries/inject/functions"
import { eagerHookSettings, type EagerHookName } from "@/entries/inject/eagerHooks"
import type { SettingPath, SettingValue } from "@/feat/settings"
import type { ElementOf, WaitOptions, WatchOptions } from "@/core/watch"
import type { EventFor, EventName } from "@/core/events"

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

export type FeatureWatchOptions = Omit<WatchOptions, "signal">
export type FeatureWaitOptions = Omit<WaitOptions, "signal">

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
		get<P extends SettingPath>(path: P): SettingValue<P>
		isOn(path: SettingPath): boolean
	}
	/** @/core/watch watch, stopped with the signal. */
	watch<S extends string>(
		selector: S,
		fn: (element: ElementOf<S>) => void,
		options?: FeatureWatchOptions,
	): void
	watch<E extends Element>(selector: string, fn: (element: E) => void, options?: FeatureWatchOptions): void
	/** @/core/watch waitFor, null once the signal aborts. */
	waitFor<S extends string>(selector: S, options?: FeatureWaitOptions): Promise<ElementOf<S> | null>
	waitFor<E extends Element>(selector: string, options?: FeatureWaitOptions): Promise<E | null>
	/** A MutationObserver, disconnected with the signal. */
	observe(target: Node, options: MutationObserverInit, fn: (records: MutationRecord[]) => void): void
	/** addEventListener, removed with the signal. */
	on<T extends EventTarget, K extends EventName<T>>(
		target: T,
		type: K,
		fn: (event: EventFor<T, K>) => void,
		options?: Omit<AddEventListenerOptions, "signal">,
	): void
	/** SETTINGS.onChange, removed with the signal. */
	onSettingChange<P extends SettingPath>(path: P, fn: (value: SettingValue<P>) => void): void
}

/** Page world functions that take no arguments, which is every hook. */
export type PageHookName = {
	[K in keyof InjectedFunctions]: Parameters<InjectedFunctions[K]> extends [] ? K : never
}[keyof InjectedFunctions]

export type PageHook =
	| { name: PageHookName; eager?: false }
	/** Installed at document_start, as listed in src/entries/inject/eagerHooks.ts. */
	| { name: EagerHookName & PageHookName; eager: true }

interface FeatureBase<Id extends string, Scope extends FeatureScope> {
	id: Id
	pages: Scope | readonly Scope[]
	run?(ctx: FeatureContext): void | Promise<void>
	/** False when the feature cannot stop cleanly, so a setting change waits for the next page load. */
	live?: boolean
}

// page: a page world function called before each run; the page world installs it only once.
type Gates =
	| {
			/** Every one must be on. */
			settings?: SettingPath | readonly SettingPath[]
			page?: Extract<PageHook, { eager?: false }>
	  }
	| {
			/** An eager hook's settings are the ones EAGER_HOOKS gates it on, so the two never disagree. */
			settings?: never
			page: Extract<PageHook, { eager: true }>
	  }

export type FeatureDefinition<
	Id extends string = string,
	Scope extends FeatureScope = FeatureScope,
> = FeatureBase<Id, Scope> & Gates

export interface Feature<Id extends string = string, Scope extends FeatureScope = FeatureScope> {
	readonly id: Id
	readonly settings: readonly SettingPath[]
	/** Typed, so a page's list (src/feat/pages) can only hold that page's features. */
	readonly pages: readonly Scope[]
	readonly siteWide: boolean
	readonly live: boolean
	readonly page: PageHook | null
	readonly run: ((ctx: FeatureContext) => void | Promise<void>) | null
}

const list = <T>(value: T | readonly T[] | undefined): readonly T[] =>
	value === undefined ? [] : Array.isArray(value) ? value : [value as T]

/** The id is kept as its literal, so the feature lists can name every id as a type. */
export const defineFeature = <const Id extends string, const Scope extends FeatureScope>(
	definition: FeatureDefinition<Id, Scope>,
): Feature<Id, Scope> => {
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
		settings: definition.page?.eager
			? eagerHookSettings(definition.page.name)
			: list(definition.settings),
		pages,
		siteWide,
		live: definition.live ?? true,
		page: definition.page ?? null,
		run: definition.run ?? null,
	}
}

/** Same rule as the page world's gates: "none" is how a choice says off. */
export const isOnValue = (value: unknown): boolean => value !== false && value !== "none"
