interface TaskScheduler {
	yield?: () => Promise<void>
}

const holds = new Set<symbol>()
const waiting = new Set<() => void>()

/** Until the returned function is called, the engine works only while the page is idle. */
export const holdBack = (): (() => void) => {
	const hold = Symbol("hold")
	holds.add(hold)

	return () => {
		if (holds.delete(hold) && !holds.size) {
			for (const go of waiting) {
				go()
			}
		}
	}
}

export const isHeldBack = () => holds.size > 0

/** At once, or at the page's next idle moment while held back. */
export const untilIdle = (): Promise<void> => {
	if (!isHeldBack()) {
		return Promise.resolve()
	}

	return new Promise((resolve) => {
		const go = () => {
			waiting.delete(go)
			cancelIdleCallback(idle)
			resolve()
		}

		const idle = requestIdleCallback(go)
		waiting.add(go)
	})
}

// Unlike rAF, this keeps running in background tabs.
export const yieldToMain = (): Promise<void> => {
	if (isHeldBack()) {
		return untilIdle()
	}

	const scheduler: TaskScheduler | undefined = globalThis.scheduler

	if (typeof scheduler?.yield === "function") {
		return scheduler.yield()
	}

	return new Promise((resolve) => {
		const channel = new MessageChannel()
		channel.port1.onmessage = () => {
			channel.port1.close()
			resolve()
		}
		channel.port2.postMessage(null)
	})
}
