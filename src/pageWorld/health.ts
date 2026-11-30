// Dev only: hook match counts, read by dev/health.js to spot hooks Roblox broke.
export const health: Record<string, number> | null = __DEV__ ? (globalThis.__btrHealth = {}) : null
let healthOwner = ""

export const healthKey = (what: string): string => {
	if (!health) {
		return ""
	}

	const key = `${healthOwner || "?"}: ${what}`
	health[key] ??= 0
	return key
}

export const healthHit = (key: string | undefined): void => {
	if (health && key) {
		health[key] = (health[key] ?? 0) + 1
	}
}

export const setHealthOwner = (name: string) => {
	healthOwner = name
}
