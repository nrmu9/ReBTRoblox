// For the unit test that checks this policy against the endpoint registry.

export type RequestKind = "pass" | "preflight" | "read" | "sink" | "write"

export const classify: (method: string, url: string) => RequestKind
export const isRoblox: (url: string) => boolean
export const normalizeUrl: (url: string) => string
export const bareUrl: (url: string) => string
