import { test } from "node:test"
import assert from "node:assert/strict"
import PAGES from "@/core/pages.json"
import { manifestCovers, pathPatternMatches } from "@/core/pathPattern"

// The page code routes by each page's regular expressions, the manifest puts its
// stylesheets in by its match pattern paths. The two have to agree, or a page gets
// another page's styles before the page code knows where it is.
const pages = PAGES as Record<
	string,
	{ matches: string[]; paths?: string[]; excludePaths?: string[]; css: string[] }
>

const routeOf = (path: string) =>
	Object.entries(pages).find(([, page]) =>
		page.matches.some((pattern) => new RegExp(pattern, "i").test(path)),
	)?.[0] ?? null

const SAMPLES = [
	"/home",
	"/my/avatar",
	"/catalog",
	"/catalog?Category=11",
	"/catalog/1374269/Kitty-Ears",
	"/games/920587237/Adopt-Me",
	"/private-games/458486/Martian-Invasion",
	"/games",
	"/discover",
	"/communities/7/Roblox",
	"/groups/7/Roblox",
	"/communities/configure?id=7",
	"/users/1/inventory",
	"/users/inventory",
	"/users/1/profile",
	"/users/1/friends",
	"/my/messages",
	"/bundles/123/Name",
	"/game-pass/123/Name",
	"/game-pass/123",
	"/transactions",
]

test("every page with stylesheets says where the manifest puts them", () => {
	for (const [name, page] of Object.entries(pages)) {
		if (page.css.length) {
			assert.ok(page.paths?.length, `${name} has stylesheets but no paths`)
		}
	}
})

test("the manifest covers exactly the addresses the routing sends to each page", () => {
	for (const sample of SAMPLES) {
		const [path] = sample.split("?")
		const routed = routeOf(path)

		for (const [name, page] of Object.entries(pages)) {
			if (!page.paths) {
				continue
			}

			assert.equal(
				manifestCovers(page, sample),
				routed === name,
				`${sample}: routed to ${routed}, manifest ${manifestCovers(page, sample) ? "covers" : "misses"} ${name}`,
			)
		}
	}
})

test("match pattern paths match like the browser's", () => {
	assert.equal(pathPatternMatches("/users/*/profile*", "/users/1/profile"), true)
	assert.equal(pathPatternMatches("/users/*/profile*", "/users/1/inventory"), false)
	assert.equal(pathPatternMatches("/catalog", "/catalog/"), false)
	assert.equal(pathPatternMatches("/catalog?*", "/catalog?Category=11"), true)
	assert.equal(pathPatternMatches("/home*", "/Home"), false, "case sensitive")
})
