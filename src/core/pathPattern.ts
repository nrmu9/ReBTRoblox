// Match pattern paths, as manifest content scripts use them, matched the way the
// browser does, so the page code knows which stylesheets the manifest put in.

/**
 * Whether a match pattern path (* for anything) matches a path and query, the
 * way the browser matches a manifest entry's. Case sensitive, as browsers are.
 */
export const pathPatternMatches = (pattern: string, url: string): boolean => {
	const escaped = pattern
		.split("*")
		.map((part) => part.replace(/[.+?^${}()|[\]\\]/g, (char) => `\\${char}`))
	return new RegExp(`^${escaped.join(".*")}$`).test(url)
}

/** Whether the manifest put a page's stylesheets in for this address. */
export const manifestCovers = (page: { paths?: string[]; excludePaths?: string[] }, url: string): boolean =>
	!!page.paths?.some((pattern) => pathPatternMatches(pattern, url)) &&
	!page.excludePaths?.some((pattern) => pathPatternMatches(pattern, url))
