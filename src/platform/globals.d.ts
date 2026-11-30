/** Folded to a literal at build time, so dev-only code is tree shaken. */
declare const __DEV__: boolean
/** Build-time IS_MANIFEST_V3. */
declare const __MV3__: boolean
/** Release builds: the manifest injects the stylesheets; dev builds reload them. */
declare const __MANIFEST_CSS__: boolean

// Page world, from Roblox. $ is Roblox's jQuery.
declare const Roblox: any
declare const SHARED_DATA_PAYLOAD: any
declare const $: any
declare const React: any
declare const angular: any

interface Window {
	next?: any
	explorer?: any
	preview?: any
	ReBTRoblox?: any
	scene?: any
	Roblox?: any
	jQuery?: any
	angular?: any
}
