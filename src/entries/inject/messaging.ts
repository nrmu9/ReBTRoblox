// The page side of the btroblox/* CustomEvent bridge to the content script.
// What each event carries is in src/core/messages.ts.

import type { InjectEvents, PageEvents } from "@/core/messages"

type Listener = (...args: any[]) => void

export const contentScript = {
	messageListeners: {} as Record<string, Listener[]>,

	send<K extends keyof PageEvents>(action: K, ...args: PageEvents[K]) {
		document.dispatchEvent(new CustomEvent(`btroblox/content/${action}`, { detail: args }))
	},

	/**
	 * Calls `callback` with each event the content script sends by this name.
	 * Anything on the page can send one too, which can only reach the page
	 * world, so its arguments are taken as they come.
	 */
	listen<K extends keyof InjectEvents>(action: K, callback: (...args: InjectEvents[K]) => void) {
		let listeners = this.messageListeners[action]

		if (!listeners) {
			const all: Listener[] = (listeners = this.messageListeners[action] = [])

			document.addEventListener(`btroblox/inject/${action}`, (ev) => {
				const detail: unknown = (ev as CustomEvent).detail
				const args = Array.isArray(detail) ? detail : []

				for (let i = all.length; i--;) {
					try {
						all[i](...args)
					} catch (ex) {
						console.error(ex)
					}
				}
			})
		}

		listeners.push(callback as Listener)
	},
}
