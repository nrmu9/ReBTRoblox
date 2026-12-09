import { contentScript } from "@/pageWorld/messaging"

// A feature that finds Roblox's data in a shape it doesn't know leaves the page as Roblox drew it.

const reported = new Set<string>()

/** Sends one error log entry per feature and field per page load. */
export const shapeChanged = (feature: string, what: string): void => {
	const key = `${feature}|${what}`

	if (!reported.has(key)) {
		reported.add(key)
		contentScript.send("shapeChanged", feature, what)
	}
}

/** For a check deep inside a hook. The hook's catch reports it. */
export class ShapeError extends Error {
	constructor(
		readonly feature: string,
		readonly what: string,
	) {
		super(`${feature}: ${what}`)
	}
}

/** For a hook's catch: a ShapeError goes to the error log, anything else to the page's console. */
export const logCaught = (ex: unknown, ...label: string[]): void => {
	if (ex instanceof ShapeError) {
		shapeChanged(ex.feature, ex.what)
	} else {
		console.error(...label, ex)
	}
}

/** For an answer without the field a handler edits. Roblox's error answers never have it. */
export const answerChanged = (request: { status: number }, feature: string, what: string): void => {
	if (request.status >= 200 && request.status < 300) {
		shapeChanged(feature, what)
	}
}
