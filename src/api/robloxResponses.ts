import { injectScript } from "@/platform/messaging"
import { isRobloxUrl } from "@/platform/pageInput"

// Reused from the page hook, as every request counts against Roblox's shared rate limits.

interface Response {
	url: string
	json: unknown
}

const received: Response[] = []
const waiters = new Set<(response: Response) => void>()

// What Roblox answered is only read by the callbacks, each checking what it uses.
injectScript.listen("robloxResponse", (url, json: unknown) => {
	if (!isRobloxUrl(url)) {
		return
	}

	const response = { url, json }

	received.push(response)
	if (received.length > 40) {
		received.shift()
	}

	for (const waiter of waiters) {
		waiter(response)
	}
})

// The page hook keeps what it saw before this was listening.
injectScript.send("replayRobloxResponses")

/** Null once the wait is over, in which case the caller asks for itself. */
export const waitForRobloxResponse = (
	test: (url: string, json: unknown) => boolean,
	timeout = 6000,
): Promise<unknown> =>
	new Promise((resolve) => {
		const earlier = received.find((response) => test(response.url, response.json))

		if (earlier) {
			resolve(earlier.json)
			return
		}

		const waiter = (response: Response) => {
			if (test(response.url, response.json)) {
				done(response.json)
			}
		}

		const timer = setTimeout(() => {
			// In dev, a sign that Roblox stopped making the request this waits for.
			if (__DEV__) {
				console.warn("[btr] no Roblox response to reuse, asking instead", String(test))
			}

			done(null)
		}, timeout)

		const done = (json: unknown) => {
			clearTimeout(timer)
			waiters.delete(waiter)
			resolve(json)
		}

		waiters.add(waiter)
	})

/** Every response Roblox gets that passes the test, now and later. */
export const onRobloxResponse = (
	test: (url: string) => boolean,
	handler: (json: unknown) => void,
	{ signal }: { signal?: AbortSignal | undefined } = {},
): (() => void) => {
	if (signal?.aborted) {
		return () => {}
	}

	for (const response of received) {
		if (test(response.url)) {
			handler(response.json)
		}
	}

	const waiter = (response: Response) => {
		if (test(response.url)) {
			handler(response.json)
		}
	}

	waiters.add(waiter)

	const stop = () => {
		waiters.delete(waiter)
		signal?.removeEventListener("abort", stop)
	}

	signal?.addEventListener("abort", stop, { once: true })
	return stop
}
