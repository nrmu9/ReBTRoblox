import { contentScript } from "@/pageWorld/messaging"
import { getUnknown } from "@/util/unknown"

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

let owner = ""
const owners = new WeakMap<object, string>()
const crashed = new Set<string>()

/** Names the injected function now running. Hooks it adds are reported under its name. */
export const setOwner = (name: string): void => {
	owner = name
}

export const currentOwner = (): string => owner

/** Tags a hook callback with the injected function that adds it. */
export const own = <T extends object>(callback: T, name = owner): T => {
	if (name) {
		owners.set(callback, name)
	}
	return callback
}

export const ownerOf = (callback: object): string => owners.get(callback) ?? ""

/**
 * For a catch around our own code only, with Roblox's calls left outside the try. A ShapeError goes to the
 * error log as a shape change. Anything else goes to the page's console, and once per name and page load to
 * the error log as "<name> failed".
 */
export const logCaught = (ex: unknown, name: string, ...label: string[]): void => {
	if (ex instanceof ShapeError) {
		shapeChanged(ex.feature, ex.what)
	} else {
		console.error(...label, ex)
		name ||= "page hook"

		if (!crashed.has(name)) {
			crashed.add(name)
			const stack = typeof ex === "object" && ex !== null ? getUnknown(ex, "stack") : undefined
			contentScript.send("injectError", name, String(stack || ex).slice(0, 2000))
		}
	}
}

/** For an answer without the field a handler edits. Roblox's error answers never have it. */
export const answerChanged = (request: { status: number }, feature: string, what: string): void => {
	if (request.status >= 200 && request.status < 300) {
		shapeChanged(feature, what)
	}
}
