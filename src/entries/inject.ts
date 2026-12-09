import { closestTo } from "@/dom/query"
import { angularHook } from "@/pageWorld/angular"
import { contentScript } from "@/pageWorld/messaging"
import { reactHook } from "@/pageWorld/react"
import { ShapeError, setOwner, shapeChanged } from "@/pageWorld/shape"
import {
	markEarlyPages,
	setDevMode,
	setPageSettings,
	setSelectedRobuxToCashOption,
	settingValue,
	writeCachedSettings,
} from "@/pageWorld/state"
import { injectedFunctions, type InjectedTable } from "@/pageWorld/functions"
import type { CashOption, InitArgs, InjectedName, PageSettings } from "@/platform/messages"
import { leave } from "@/dom/leave"
import { EAGER_HOOKS } from "@/pageWorld/eagerHooks"
import type { SettingPath } from "@/platform/settings/types"
import { mark } from "@/dev/perf"
import { openDefaultTab } from "@/pageWorld/defaultTab"
import { repairThemeScript } from "@/pageWorld/themeScript"
import { watchHistory } from "@/pageWorld/history"

// Runs at document_start because the content bundle can land after Roblox renders, too late for hooks.

mark("inject")
markEarlyPages()
openDefaultTab()
repairThemeScript()
watchHistory()

let applySettings: ((...args: InitArgs) => void) | null = null

const MAX_WAITING = 100

// js/inject-pages/<group>.js registers its code here rather than running it, so it may load before or
// after this script. dev/build.js writes the same names.
interface InjectPageScope {
	__btrInjectCode?: Partial<Record<string, () => { functions: InjectedTable }>>
	__btrInjectArrived?: () => void
}

const scope = globalThis as typeof globalThis & InjectPageScope
const pageCode = (scope.__btrInjectCode ??= {})

const startInject = () => {
	const EAGER_HOOK_NAMES: readonly InjectedName[] = EAGER_HOOKS.map(([name]) => name)

	// "none" is how the robux conversion says off.
	const isSettingOn = (path: SettingPath) => {
		const value = settingValue(path)
		return value !== false && value !== "none"
	}

	// These read settings, so they wait for init.
	const SETTINGS_HOOKS: InjectedName[] = [
		"initReactFriends",
		"experiments",
		"pagedServers",
		"favoritesAtTop",
	]

	const registered = new Set<InjectedName>()

	const callInjected = (name: InjectedName, args: readonly unknown[] = []) => {
		// The content script names these, but anything on the page can send the event.
		if (!Object.hasOwn(injectedFunctions, name)) {
			return
		}

		const isRegistration = EAGER_HOOK_NAMES.includes(name) || SETTINGS_HOOKS.includes(name)

		if (isRegistration) {
			if (registered.has(name)) {
				return
			}
			registered.add(name)
		}

		setOwner(name)

		try {
			;(injectedFunctions[name] as (...args: readonly unknown[]) => unknown)(...args)
		} catch (ex) {
			if (ex instanceof ShapeError) {
				shapeChanged(ex.feature, ex.what)
				return
			}

			// The dev probe only hooks the content script's console. Failures are kept here for the bridge.
			if (__DEV__) {
				try {
					const errors = (globalThis.__btrInjectErrors ??= [])
					errors.push(name + ": " + ((ex as Error)?.stack || ex))
				} catch {}
			}

			console.error("[btr] injected function " + name + " failed", ex)

			// For the error log, which this side cannot reach itself.
			contentScript.send("injectError", name, String((ex as Error)?.stack || ex).slice(0, 2000))
		} finally {
			setOwner("")
		}
	}

	// A feature restarts on every page change and setting toggle. Its hook must not stack up.
	const hooked = new Set<InjectedName>()

	// Calls for a page's own code wait for js/inject-pages/<group>.js. Capped because the page can send them too.
	const waiting: [name: InjectedName, args: readonly unknown[], hook: boolean][] = []

	const run = (name: InjectedName, args: readonly unknown[], hook: boolean) => {
		if (!Object.hasOwn(injectedFunctions, name)) {
			if (waiting.length < MAX_WAITING) {
				waiting.push([name, args, hook])
			}
			return
		}

		if (hook) {
			if (hooked.has(name)) {
				return
			}
			hooked.add(name)
		}

		callInjected(name, args)
	}

	const groupsTaken = new Set<string>()

	const takePageCode = () => {
		for (const [group, load] of Object.entries(pageCode)) {
			if (groupsTaken.has(group) || typeof load !== "function") {
				continue
			}

			groupsTaken.add(group)

			for (const [name, fn] of Object.entries(load().functions)) {
				if (!Object.hasOwn(injectedFunctions, name)) {
					injectedFunctions[name] = fn
				}
			}
		}

		for (const [name, args, hook] of waiting.splice(0)) {
			run(name, args, hook)
		}
	}

	scope.__btrInjectArrived = takePageCode
	takePageCode()

	contentScript.listen("call", (name, args) => {
		run(name, Array.isArray(args) ? args : [], false)
	})

	contentScript.listen("hook", (name) => {
		run(name, [], true)
	})

	// This world outlives an extension reload. The content script that drew the notice doesn't.
	document.addEventListener("click", (ev) => {
		const close = closestTo(
			ev.target,
			".btr-whatsnew-close, .btr-whatsnew-done, .btr-activity-toast-dismiss, .btr-unfriend-close",
		)

		leave(close?.closest(".btr-whatsnew, .btr-activity-toast, .btr-unfriend-toast"))
	})

	if (__DEV__) {
		Object.assign(window, {
			btrWhatsNew: (since?: string) => contentScript.send("devWhatsNew", since ?? null),
			btrRateLimit: (seconds = 30) => contentScript.send("devRateLimit", seconds),
		})
	}

	for (const [name, ...gates] of EAGER_HOOKS) {
		if (gates.every(isSettingOn)) {
			run(name, [], false)
		}
	}

	applySettings = (newSettings, isDevMode, cashOption) => {
		setPageSettings(newSettings)
		writeCachedSettings(newSettings)
		markEarlyPages()
		setDevMode(isDevMode)
		setSelectedRobuxToCashOption(cashOption)

		for (const name of SETTINGS_HOOKS) {
			run(name, [], false)
		}
	}

	// init fires once. This keeps settings live without a reload.
	contentScript.listen("updateSettings", (newSettings: PageSettings, cashOption: CashOption) => {
		setPageSettings(newSettings)
		writeCachedSettings(newSettings)
		markEarlyPages()
		setSelectedRobuxToCashOption(cashOption)
	})

	reactHook["init"]()
	angularHook["init"]()
}

startInject()
mark("inject-ready")

document.addEventListener(
	"btroblox/init",
	(ev) => {
		const [newSettings, isDevMode, cashOption] = (ev as CustomEvent<InitArgs>).detail
		applySettings?.(newSettings, isDevMode, cashOption)
	},
	{ once: true },
)
