// Firefox-only extension APIs that @types/chrome leaves out. Chrome has neither.

declare namespace chrome {
	export const menus:
		| {
				onShown: { addListener(listener: (info: unknown, tab?: chrome.tabs.Tab) => void): void }
				refresh(): void
		  }
		| undefined

	export const contentScripts:
		{ register(details: Record<string, unknown>): Promise<{ unregister(): void }> } | undefined
}
