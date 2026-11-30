// Dev only: dev/health.js lists lookups that never found anything on any page.
const counts: Record<string, number> | null = __DEV__
	? ((globalThis as { __btrHealth?: Record<string, number> }).__btrHealth ??= {})
	: null

export const expectFound = <T>(what: string, value: T): T => {
	if (counts) {
		const key = `expect ${what}`
		counts[key] = (counts[key] ?? 0) + (value ? 1 : 0)
	}

	return value
}
