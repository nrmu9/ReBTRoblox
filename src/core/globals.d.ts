import type { Watcher, WatchProps } from "@/core/watch/chain"

declare global {
	/** Folded to a literal at build time, so dev-only code is tree shaken. */
	const __DEV__: boolean
	/** Build-time IS_MANIFEST_V3. */
	const __MV3__: boolean
	/** Release builds: the manifest injects the stylesheets; dev builds reload them. */
	const __MANIFEST_CSS__: boolean

	// Page world, from Roblox. $ is Roblox's jQuery.
	const Roblox: any
	const SHARED_DATA_PAYLOAD: any
	const $: any
	const React: any
	const angular: any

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

	// Installed at runtime by core/extend.ts.
	interface Element {
		$find<T extends Element = HTMLElement>(selector: string): T | null
		$req<T extends Element = HTMLElement>(selector: string): T
		$findAll<T extends Element = HTMLElement>(selector: string): NodeListOf<T>
		/** @deprecated use watch or waitFor from @/core/watch */
		$watch(selector: string | string[], filter?: any, callback?: any, props?: WatchProps): Watcher
		/** @deprecated use watch from @/core/watch */
		$watchAll<T extends Element = HTMLElement>(
			selector: string,
			callback: (element: T, stop: () => void) => void,
			props?: WatchProps,
		): Watcher
	}

	interface Document {
		$find<T extends Element = HTMLElement>(selector: string): T | null
		$req<T extends Element = HTMLElement>(selector: string): T
		$findAll<T extends Element = HTMLElement>(selector: string): NodeListOf<T>
		/** @deprecated use watch or waitFor from @/core/watch */
		$watch(selector: string | string[], filter?: any, callback?: any, props?: WatchProps): Watcher
		/** @deprecated use watch from @/core/watch */
		$watchAll<T extends Element = HTMLElement>(
			selector: string,
			callback: (element: T, stop: () => void) => void,
			props?: WatchProps,
		): Watcher
	}

	interface DocumentFragment {
		$find<T extends Element = HTMLElement>(selector: string): T | null
		$req<T extends Element = HTMLElement>(selector: string): T
		$findAll<T extends Element = HTMLElement>(selector: string): NodeListOf<T>
	}

	/** Delegated $on redefines currentTarget as the matched element. */
	type BtrEvent<E extends Event = Event> = E & { readonly currentTarget: HTMLElement }

	interface EventTarget {
		$on<E extends Event = Event>(
			eventType: string,
			callback: (ev: BtrEvent<E>) => void,
			options?: AddEventListenerOptions,
		): this
		$on<E extends Event = Event>(
			eventType: string,
			selector: string,
			callback: (ev: BtrEvent<E>) => void,
			options?: AddEventListenerOptions,
		): this
		$off(eventType: string, selector?: any, callback?: any, options?: any): this
	}

	interface Node {
		$onRemove(callback: () => void): any
	}

	interface Date {
		$format(format: string): string
		$since(relativeTo?: any, short?: boolean): string
	}
}
