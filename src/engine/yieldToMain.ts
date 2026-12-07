interface TaskScheduler {
	yield?: () => Promise<void>
}

// Unlike rAF, this keeps running in background tabs.
export const yieldToMain = (): Promise<void> => {
	const scheduler = (globalThis as { scheduler?: TaskScheduler }).scheduler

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
