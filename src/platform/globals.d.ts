/** Folded to a literal at build time, so dev-only code is tree shaken. */
declare const __DEV__: boolean
/** Build-time IS_MANIFEST_V3. */
declare const __MV3__: boolean
// Globals rather than exports because esbuild folds defines but not constants imported from another file.
/** The Chrome (MV3) build. */
declare const IS_CHROME: boolean
/** The Firefox (MV2) build. */
declare const IS_FIREFOX: boolean
declare const IS_MANIFEST_V3: boolean
/** The background script, whose code the other scripts then leave out. */
declare const __BACKGROUND__: boolean
/** True in release builds, where the manifest injects the stylesheets. Dev builds reload them. */
declare const __MANIFEST_CSS__: boolean
/** Firefox builds and Chrome dev builds made with --passkey-proxy. See src/features/creatorHubPasskeys. */
declare const __PASSKEY_PROXY__: boolean

// Roblox's page world globals. Only the parts in use, unchecked.

interface RobloxRealTimeClient {
	Subscribe(name: string, callback: (notifications: unknown) => void): void
	SubscribeToGapEvent?(name: string, callback: () => void): void
	SubscribeToConnectionEvents?(
		onConnected: () => void,
		onReconnected: () => void,
		onDisconnected: () => void,
		name: string | undefined,
	): void
	IsConnected?(): boolean
}

interface RobloxGlobal {
	GameLauncher: {
		joinGameInstance(placeId: number, jobId: string): void
		joinMultiplayerGame(placeId: number, isPlayTogetherGame: boolean): void
		joinPrivateGame(placeId: number, accessCode: string, linkCode: string | null): void
		followPlayerIntoGame(userId: number): void
		editGameInStudio(placeId: number, universeId: number): void
	}
	BootstrapWidgets: {
		SetupPopover(a: null, b: null, selector: string): void
		ToggleSystemMessage(target: unknown, delay: number, duration: number, message: string): void
	}
	RealTime?: { Factory?: { GetClient?(): RobloxRealTimeClient | undefined } }
	ExperimentationService?: unknown
}

/** $ is Roblox's jQuery. Its plugins are only on the pages that load them. */
interface RobloxJQuery {
	linkify?(): unknown
	popover?(action: string): unknown
}

interface AngularModule {
	name: string
	/** [provider, method, [name, factory or [...injected names, factory]]] */
	_invokeQueue: [unknown, string, unknown[]][]
	/** [provider, method, [[...injected names, config fn]]] */
	_configBlocks: [unknown, string, [unknown[]]][]
	config(block: unknown[]): AngularModule
}

interface AngularGlobal {
	module(name: string, requires?: string[]): AngularModule
}

declare const Roblox: RobloxGlobal
declare const $: (target: string | ArrayLike<Element>) => RobloxJQuery
declare const React: import("@/pageWorld/types").ReactLike
declare const angular: AngularGlobal

// On globalThis: dev hook counts, the content script's start flag and Next.js's chunk list.
declare var __btrHealth: Record<string, number> | undefined
declare var __btrStart: boolean | undefined
declare var __btrInjectErrors: string[] | undefined
/** A made up spending history, set from the service worker's console in dev builds. */
declare var __btrFakeSpending:
	{ records: import("@/features/spending/data").SpendRecord[]; balance: number } | undefined
declare var TURBOPACK: unknown

// js/inject-pages/<group>.js and js/pages/<group>.js register their code here rather than running it, so they
// may load before or after the script that runs it. dev/build.js writes the same names.
declare var __btrInjectCode:
	Partial<Record<string, () => { functions: import("@/pageWorld/functions").InjectedTable }>> | undefined
declare var __btrInjectArrived: (() => void) | undefined
declare var __btrPageCode:
	Partial<Record<string, () => import("@/runtime/pageFeatures").GroupExports>> | undefined
declare var __btrPageArrived: ((group: string) => void) | undefined

/** What the content entry publishes for the background's chrome.scripting.executeScript. */
interface PublishedBtr {
	SETTINGS?: { load(callback: () => void): void }
	SettingsModal?: { enabled?: boolean; toggle(open: boolean): void }
}

interface Window {
	next?: { router?: { push(url: string): unknown } }
	ReBTRoblox?: Record<string, unknown> & PublishedBtr
	Roblox?: RobloxGlobal
	jQuery?: (target: string | ArrayLike<Element>) => RobloxJQuery
	angular?: AngularGlobal
	/** Roblox's http client on its older pages. */
	CoreUtilities?: { httpService?: unknown }
}
