import {
	isOnValue,
	type Feature,
	type FeatureContext,
	type FeatureWaitOptions,
	type FeatureWatchOptions,
	type FeatureScope,
	type PageHookName,
	type SiteName,
} from "@/runtime/define"
import type { SettingPath, SettingValue } from "@/platform/settings"
import { readUnknown } from "@/util/unknown"

/** Injected so the runtime runs without a DOM in tests. */
export interface RuntimeDeps {
	getSetting<P extends SettingPath>(path: P): SettingValue<P>
	onSettingChange<P extends SettingPath>(path: P, fn: (value: SettingValue<P>) => void): () => void
	callPageHook(name: PageHookName): void
	watch(
		selector: string,
		fn: (element: Element) => void,
		options: FeatureWatchOptions & { signal: AbortSignal },
	): void
	waitFor(selector: string, options: FeatureWaitOptions & { signal: AbortSignal }): Promise<Element | null>
	observe(
		target: Node,
		options: MutationObserverInit,
		fn: (records: MutationRecord[]) => void,
		scope: { signal: AbortSignal },
	): void
	report(error: Error): void
	warn(...args: unknown[]): void
}

export interface FeatureRuntime {
	/** Site-wide features start on the first call only. */
	load(site: SiteName, page: string | null, params: readonly string[]): void
	/** For features that arrive later, such as a page's lazily loaded code. Those for the open page start now. */
	add(features: readonly Feature[]): void
	/** Stops every page feature, as onPageReset does. */
	reset(): void
	isRunning(id: string): boolean
}

/** Keeps the original stack and puts the feature id in the message the error log groups by. */
export const featureError = (id: string, value: unknown): Error => {
	const source = value instanceof Error ? value : null
	let text = source?.message ?? ""

	if (!source) {
		try {
			text = typeof value === "string" ? value : (JSON.stringify(value) ?? String(value))
		} catch {
			text = String(value)
		}
	}

	const error = new Error(`[${id}] ${text}`)
	error.name = source?.name ?? "Error"

	if (source?.stack) {
		error.stack = source.stack
	}

	return error
}

const isAbort = (signal: AbortSignal, error: unknown): boolean =>
	signal.aborted &&
	(error === readUnknown(signal, "reason") ||
		(error instanceof Error && (error.name === "AbortError" || error.message === "aborted")))

export const createFeatureRuntime = (initial: readonly Feature[], deps: RuntimeDeps): FeatureRuntime => {
	const features: Feature[] = []
	const seen = new Set<string>()
	const running = new Map<string, AbortController>()
	let site: SiteName | null = null
	let page: { name: string; params: readonly string[] } | null = null

	const report = (id: string, error: unknown) => deps.report(featureError(id, error))

	// A bad path reads as off so one typo stops only its own feature.
	const isOn = (feature: Feature): boolean =>
		feature.settings.every((path) => {
			try {
				return isOnValue(deps.getSetting(path))
			} catch (error) {
				report(feature.id, error)
				return false
			}
		})

	const applies = (feature: Feature): boolean => {
		const pages: readonly string[] = feature.pages
		return feature.siteWide
			? site !== null && pages.includes(site)
			: page !== null && pages.includes(page.name)
	}

	const guard =
		<A extends unknown[]>(id: string, signal: AbortSignal, fn: (...args: A) => void) =>
		(...args: A) => {
			if (signal.aborted) {
				return
			}

			try {
				fn(...args)
			} catch (error) {
				report(id, error)
			}
		}

	const contextFor = (feature: Feature, signal: AbortSignal): FeatureContext => {
		const { id } = feature

		return {
			id,
			pageName: (feature.siteWide ? site : page?.name) as FeatureScope,
			params: feature.siteWide ? [] : (page?.params ?? []),
			signal,
			log: {
				error: (...args) => report(id, args.find((arg) => arg instanceof Error) ?? args.join(" ")),
				warn: (...args) => deps.warn(`[btr] ${id}:`, ...args),
			},
			settings: {
				get: (path) => deps.getSetting(path),
				isOn: (path) => isOnValue(deps.getSetting(path)),
			},
			watch: (selector: string, fn: (element: never) => void, options: FeatureWatchOptions = {}) =>
				deps.watch(selector, guard(id, signal, fn as (element: Element) => void), {
					...options,
					signal,
				}),
			waitFor: (selector: string, options: FeatureWaitOptions = {}) =>
				deps.waitFor(selector, { ...options, signal }) as Promise<never>,
			observe: (target, options, fn) =>
				deps.observe(target, options, guard(id, signal, fn), { signal }),
			on: (target, type, fn, options = {}) =>
				target.addEventListener(type, guard(id, signal, fn as unknown as (event: Event) => void), {
					...options,
					signal,
				}),
			onSettingChange: (path, fn) => {
				if (signal.aborted) {
					return
				}

				const stop = deps.onSettingChange(path, guard(id, signal, fn))
				signal.addEventListener("abort", stop, { once: true })
			},
		}
	}

	const start = (feature: Feature): void => {
		if (running.has(feature.id)) {
			return
		}

		const controller = new AbortController()
		const { signal } = controller
		running.set(feature.id, controller)

		try {
			if (feature.page) {
				deps.callPageHook(feature.page.name)
			}

			const result = feature.run?.(contextFor(feature, signal))

			if (result) {
				Promise.resolve(result).catch((error: unknown) => {
					if (!isAbort(signal, error)) {
						report(feature.id, error)
					}
				})
			}
		} catch (error) {
			report(feature.id, error)
		}
	}

	const stop = (feature: Feature): void => {
		const controller = running.get(feature.id)

		if (controller) {
			running.delete(feature.id)
			controller.abort()
		}
	}

	const update = (feature: Feature): void => {
		if (!feature.live) {
			return
		}

		if (!isOn(feature)) {
			stop(feature)
		} else if (applies(feature)) {
			start(feature)
		}
	}

	// One listener per path. Features added later join it.
	const watched = new Map<SettingPath, Feature[]>()

	const watchSettings = (feature: Feature) => {
		for (const path of feature.settings) {
			const users = watched.get(path)

			if (users) {
				users.push(feature)
				continue
			}

			const list = [feature]
			watched.set(path, list)

			try {
				deps.onSettingChange(path, () => {
					for (const user of list) {
						update(user)
					}
				})
			} catch (error) {
				report(feature.id, error)
			}
		}
	}

	const register = (list: readonly Feature[]) => {
		for (const feature of list) {
			if (seen.has(feature.id)) {
				throw new Error(`Feature "${feature.id}" is defined twice`)
			}
			seen.add(feature.id)
		}

		features.push(...list)
		list.forEach(watchSettings)
	}

	register(initial)

	return {
		load(newSite, pageName, params) {
			site = newSite
			page = pageName === null ? null : { name: pageName, params }

			for (const feature of features) {
				if (applies(feature) && isOn(feature)) {
					start(feature)
				}
			}
		},

		add(list) {
			register(list)

			for (const feature of list) {
				if (applies(feature) && isOn(feature)) {
					start(feature)
				}
			}
		},

		reset() {
			page = null

			for (const feature of features) {
				if (!feature.siteWide) {
					stop(feature)
				}
			}
		},

		isRunning: (id) => running.has(id),
	}
}
