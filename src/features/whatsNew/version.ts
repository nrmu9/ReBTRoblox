const parts = (version: string) => version.split(".").map((part) => Number.parseInt(part, 10) || 0)

/** Negative if a is older than b, positive if newer. */
export const compareVersions = (a: string, b: string): number => {
	const [x, y] = [parts(a), parts(b)]

	for (let i = 0; i < Math.max(x.length, y.length); i++) {
		const diff = (x[i] ?? 0) - (y[i] ?? 0)
		if (diff) {
			return diff
		}
	}

	return 0
}
