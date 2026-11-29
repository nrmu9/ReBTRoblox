/** Matches a manifest path and query the way browsers do: case sensitive. */
export const pathPatternMatches = (pattern: string, url: string): boolean => {
	const escaped = pattern
		.split("*")
		.map((part) => part.replace(/[.+?^${}()|[\]\\]/g, (char) => `\\${char}`))
	return new RegExp(`^${escaped.join(".*")}$`).test(url)
}

export const manifestCovers = (page: { paths?: string[]; excludePaths?: string[] }, url: string): boolean =>
	!!page.paths?.some((pattern) => pathPatternMatches(pattern, url)) &&
	!page.excludePaths?.some((pattern) => pathPatternMatches(pattern, url))
