import { ApiDump } from "@/engine/ApiDump"

/**
 * Whether an instance matches every word of an Explorer filter, as Studio's does: a plain word is part of
 * its name or class, `is:` takes inherited classes too, and `classname:` is one class exactly. Words are lowercase.
 */
export const filterMatches = (words: readonly string[], name: string, className: string): boolean => {
	const lowerName = name.toLowerCase()
	const lowerClass = className.toLowerCase()

	return words.every((word) => {
		if (word.startsWith("is:")) {
			const wanted = word.slice(3)
			return (
				!wanted ||
				lowerClass === wanted ||
				ApiDump.getSuperclasses(className).some((parent) => parent.toLowerCase() === wanted)
			)
		}

		if (word.startsWith("classname:")) {
			const wanted = word.slice(10)
			return !wanted || lowerClass === wanted
		}

		return lowerName.includes(word) || lowerClass.includes(word)
	})
}
