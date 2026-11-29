import { observe, waitFor, watch } from "@/core/watch"
import { injectScript } from "@/core/messaging"
import { EAGER_HOOKS } from "@/entries/inject/eagerHooks"
import { SETTINGS } from "@/feat/settings"
import type { Feature, PageHookName } from "@/core/features/define"
import { eagerHookProblems } from "@/core/features/eager"
import { createFeatureRuntime, type FeatureRuntime } from "@/core/features/runtime"

/** Call once settings have loaded. */
export const startFeatures = (features: readonly Feature[]): FeatureRuntime => {
	if (__DEV__) {
		for (const problem of eagerHookProblems(features, EAGER_HOOKS)) {
			console.error(`[btr] ${problem}`)
		}
	}

	return createFeatureRuntime(features, {
		getSetting: (path) => SETTINGS.get(path),
		onSettingChange: (path, fn) => SETTINGS.onChange(path, fn),
		callPageHook: (name) => (injectScript.call as (name: PageHookName) => void).call(injectScript, name),
		watch: (selector, fn, options) => void watch(selector, fn, options),
		waitFor: (selector, options) => waitFor(selector, options),
		observe: (target, options, fn, scope) => void observe(target, options, fn, scope),
		// The error log reads console.error, so this both prints and records it.
		report: (error) => console.error(error),
		warn: (...args) => console.warn(...args),
	})
}
