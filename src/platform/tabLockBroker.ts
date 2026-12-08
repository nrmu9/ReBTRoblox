import { contentScript } from "@/platform/messaging"
import type { Responder } from "@/platform/messages"

// Firefox content scripts can't use Web Locks, so the background holds their locks. A tab's port closes
// when it navigates or closes, which frees whatever it held.

interface Waiter {
	port: chrome.runtime.Port
	respond: Responder<boolean>
}

/** The first waiter of each holds the lock. */
const queues = new Map<string, Waiter[]>()
const watched = new WeakSet<chrome.runtime.Port>()

const grantNext = (name: string, queue: Waiter[]) => {
	const next = queue[0]

	if (next) {
		next.respond(true, true)
	} else {
		queues.delete(name)
	}
}

const dropPort = (port: chrome.runtime.Port) => {
	for (const [name, queue] of queues) {
		const held = queue[0]?.port === port
		const rest = queue.filter((waiter) => waiter.port !== port)

		queue.splice(0, queue.length, ...rest)

		if (held) {
			grantNext(name, queue)
		} else if (!queue.length) {
			queues.delete(name)
		}
	}
}

export const startTabLocks = () => {
	contentScript.listenAll({
		tabLock({ name, ifAvailable }, respond, port) {
			const queue = queues.get(name) ?? []

			if (queue.length && ifAvailable) {
				respond(false)
				return
			}

			if (!watched.has(port)) {
				watched.add(port)
				port.onDisconnect.addListener(() => dropPort(port))
			}

			queue.push({ port, respond })
			queues.set(name, queue)

			if (queue.length === 1) {
				grantNext(name, queue)
			}
		},

		tabUnlock({ name }, _respond, port) {
			const queue = queues.get(name)
			const holder = queue?.[0]

			if (queue && holder?.port === port) {
				queue.shift()
				holder.respond(false)
				grantNext(name, queue)
			}
		},
	})
}
