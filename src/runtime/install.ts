import { observe, waitFor, watch } from "@/dom/watch"
import { injectScript } from "@/platform/messaging"
import { EAGER_HOOKS } from "@/pageWorld/eagerHooks"
import { SETTINGS } from "@/platform/settings"
import type { Feature } from "@/runtime/define"
import { eagerHookProblems } from "@/runtime/eager"
import { createFeatureRuntime, type FeatureRuntime } from "@/runtime/featureRuntime"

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
		callPageHook: (name) => injectScript.send("hook", name),
		watch: (selector, fn, options) => void watch(selector, fn, options),
		waitFor: (selector, options) => waitFor(selector, options),
		observe: (target, options, fn, scope) => void observe(target, options, fn, scope),
		// The error log reads console.error, so this both prints and records it.
		report: (error) => console.error(error),
		warn: (...args) => console.warn(...args),
	})
}
