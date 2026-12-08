import { injectScript } from "@/platform/messaging"
import { localGetEvent, localSetEvent } from "@/platform/pageEvents"
import { btrLocalStorage } from "@/platform/localStorage"
import { isPageReadable, isPageWritable, readPageValue } from "@/platform/pageLocalValues"

// The page world's few values, served from btrLocalStorage. Any page script can send these events,
// so only the page world's keys answer, and writes must pass their reader.

const MAX_PAGE_WRITE = 64 * 1024

export const servePageValues = (): void => {
	// Answered within the page's own dispatch, so its read is synchronous.
	injectScript.listen(localGetEvent, (key) => {
		if (isPageReadable(key)) {
			injectScript.send("localValue", key, btrLocalStorage.getItem(key))
		}
	})

	injectScript.listen(localSetEvent, (key, value) => {
		if (!isPageWritable(key)) {
			return
		}

		if (value === null) {
			btrLocalStorage.removeItem(key)
			return
		}

		const read = readPageValue(key, value)

		if (read !== null && JSON.stringify(read).length <= MAX_PAGE_WRITE) {
			btrLocalStorage.setItem(key, read)
		}
	})
}
