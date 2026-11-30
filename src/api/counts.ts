// Dev builds count each world's endpoint calls per page, to spot duplicate requests: `__btrRequestCounts`.

type Counts = Record<string, Record<string, number>>

declare global {
	var __btrRequestCounts: Counts | undefined
}

export const countRequest = (name: string): void => {
	const page = globalThis.location?.pathname ?? ""
	const counts = (globalThis.__btrRequestCounts ??= {})
	const forPage = (counts[page] ??= {})
	forPage[name] = (forPage[name] ?? 0) + 1
}
