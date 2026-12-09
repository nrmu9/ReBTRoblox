import { getUnknown, typed } from "@/util/unknown"
import type { InjectEvents, PageEvents } from "@/platform/messages"

type Listener = (...args: unknown[]) => void

export const contentScript = {
	messageListeners: typed<Record<string, Listener[]>>({}),

	send<K extends keyof PageEvents>(action: K, ...args: PageEvents[K]) {
		document.dispatchEvent(new CustomEvent(`btroblox/content/${action}`, { detail: args }))
	},

	/** Page scripts can send these too, but only into the page world, so args go unchecked. */
	listen<K extends keyof InjectEvents>(action: K, callback: (...args: InjectEvents[K]) => void) {
		let listeners = this.messageListeners[action]

		if (!listeners) {
			const all: Listener[] = (listeners = this.messageListeners[action] = [])

			document.addEventListener(`btroblox/inject/${action}`, (ev) => {
				const detail = getUnknown(ev, "detail")
				const args = Array.isArray(detail) ? detail : []

				for (let i = all.length; i--;) {
					try {
						all[i]?.(...args)
					} catch (ex) {
						console.error(ex)
					}
				}
			})
		}

		listeners.push(callback as Listener)
	},
}
