import type { EndpointName } from "@/api"

// Dev builds count endpoint calls per page in `__btrRequestCounts` to spot duplicate requests.

type Counts = Record<string, Record<string, number>>

declare global {
	var __btrRequestCounts: Counts | undefined
}

export const countRequest = (name: EndpointName): void => {
	const page = globalThis.location?.pathname ?? ""
	const counts = (globalThis.__btrRequestCounts ??= {})
	const forPage = (counts[page] ??= {})
	forPage[name] = (forPage[name] ?? 0) + 1
}
