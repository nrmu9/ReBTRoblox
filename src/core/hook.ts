import { watch as watchElements, waitFor as waitForElement, type WaitOptions } from "@/core/watch"

export type { WatchOptions } from "@/core/watch"

/** @deprecated use watch from @/core/watch */
export const watch = watchElements

/** @deprecated use waitFor from @/core/watch, which gives null instead of rejecting */
export const waitFor = async (selector: string, options: WaitOptions = {}): Promise<Element> => {
	const element = await waitForElement(selector, { timeout: Infinity, ...options })

	if (element) {
		return element
	}

	throw new Error(options.signal?.aborted ? "aborted" : `timed out waiting for "${selector}"`)
}
