// For the unit test that checks this policy against the endpoint registry, and for policy.js itself.

export type RequestKind = "pass" | "preflight" | "read" | "sink" | "write"

/** Part of an address, a pattern, or a test of the address and method. */
export type Match = string | RegExp | ((url: string, method: string) => boolean)

export const classify: (method: string, url: string) => RequestKind
export const isRoblox: (url: string) => boolean
export const normalizeUrl: (url: string) => string
export const bareUrl: (url: string) => string
export const matchesRule: (
	rule: { match: Match; method?: string | undefined },
	method: string,
	url: string,
) => boolean
