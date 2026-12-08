import { contentScript } from "@/pageWorld/messaging"
import {
	readPageValue,
	type PageReadableKey,
	type PageValues,
	type PageWritableKey,
} from "@/platform/pageLocalValues"

// btrLocalStorage lives in the content script. It answers within the dispatch, so reads stay synchronous.
// Null until the content script has loaded its values.

let answer: { key: string; value: unknown } | null = null
let listening = false

const takeAnswer = () => {
	const found = answer
	answer = null
	return found
}

export const pageValue = <K extends PageReadableKey>(key: K): PageValues[K] | null => {
	if (!listening) {
		listening = true
		contentScript.listen("localValue", (from, value) => {
			answer = { key: from, value }
		})
	}

	answer = null
	contentScript.send("localGet", key)
	const found = takeAnswer()

	return found?.key === key ? readPageValue(key, found.value) : null
}

/** Null removes it. */
export const setPageValue = <K extends PageWritableKey>(key: K, value: PageValues[K] | null): void => {
	contentScript.send("localSet", key, value)
}
