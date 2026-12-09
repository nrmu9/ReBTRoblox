import { getUnknown, readUnknown } from "@/util/unknown"

const describe = (value: unknown): string => {
	if (value instanceof Error) {
		return String(value.stack || value)
	}

	// DOMExceptions and page-side errors aren't this world's Error, and JSON makes them {}.
	if (value && typeof value === "object" && ("message" in value || "name" in value)) {
		const name = getUnknown(value, "name")
		const message = getUnknown(value, "message")
		return [`${String(name ?? "Error")}: ${String(message ?? "")}`, getUnknown(value, "stack")]
			.filter(Boolean)
			.join("\n")
	}

	if (value !== null && typeof value === "object") {
		try {
			return JSON.stringify(value)
		} catch (err) {
			return String(value)
		}
	}

	return String(value)
}

const send = (level: string, parts: string[]): void => {
	try {
		// The callback reads lastError. Otherwise a missing listener rejects and gets forwarded again.
		chrome.runtime.sendMessage(
			{ btrDevLog: { level, url: location.href, parts } },
			() => void chrome.runtime.lastError,
		)
	} catch (err) {
		/* background not ready */
	}
}

export const startDevProbe = (): void => {
	for (const level of ["error", "warn"] as const) {
		const original = console[level]

		// Firefox can make console's methods read-only in a content script.
		try {
			console[level] = function (...args: unknown[]) {
				send(level, args.map(describe))
				return original.apply(this, args)
			}
		} catch {
			/* errors still arrive through the listeners below */
		}
	}

	addEventListener("error", (event) =>
		send("error", [describe(readUnknown(event, "error") ?? event.message)]),
	)
	addEventListener("unhandledrejection", (event) => send("error", [describe(readUnknown(event, "reason"))]))
}
