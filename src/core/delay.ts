/** Rejects with the signal's reason if it aborts first. */
export const delay = (ms: number, signal?: AbortSignal | null): Promise<void> =>
	new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(signal.reason)
			return
		}

		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort)
			resolve()
		}, ms)

		const onAbort = () => {
			clearTimeout(timer)
			reject(signal!.reason)
		}

		signal?.addEventListener("abort", onAbort, { once: true })
	})
