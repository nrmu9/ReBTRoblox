import { btrLocalStorage } from "@/core/storage"
import { delay } from "@/core/util"

// Our private game and pass pages are drawn where Roblox shows its error page,
// which has none of the stylesheets of a game page or an item page. Rather than
// copy those, the pages put Roblox's own in: read off a real page of that kind
// as you pass by one, or off one fetched, at most once a day. So they look the
// way Roblox's pages look today, in either theme.

/** The kinds of Roblox page whose stylesheets we borrow. */
export type PageKind = "game" | "item"

const STYLES_KEY = (kind: PageKind) => `privateGames.styles.${kind}`
const STYLES_TTL = 24 * 60 * 60e3

/** How long a page waits for the stylesheets before drawing anyway. */
const STYLES_WAIT = 3e3

/** Only Roblox's own stylesheets, as anything on the page could write the list. */
const ROBLOX_STYLESHEET = /^https:\/\/(?:css|static)\.rbxcdn\.com\/[^\s"'<>]+$/

const stylesheetsOf = (doc: Document): string[] => {
	const hrefs: string[] = []

	// forEach rather than Array.from: Firefox can't iterate a DOM list from content code.
	doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]').forEach((link) => {
		if (ROBLOX_STYLESHEET.test(link.href)) {
			hrefs.push(link.href)
		}
	})

	return hrefs
}

/** Keeps the stylesheets of a page of this kind, this one or one fetched. */
export const rememberPageStyles = (kind: PageKind, doc: Document = document): string[] => {
	const hrefs = stylesheetsOf(doc)

	if (hrefs.length) {
		btrLocalStorage.setItem(STYLES_KEY(kind), hrefs, { expires: Date.now() + STYLES_TTL })
	}

	return hrefs
}

const rememberedStyles = (kind: PageKind): string[] | null => {
	const hrefs = btrLocalStorage.getItem<unknown>(STYLES_KEY(kind))

	return Array.isArray(hrefs) &&
		hrefs.length &&
		hrefs.every((x) => typeof x === "string" && ROBLOX_STYLESHEET.test(x))
		? hrefs
		: null
}

const fetchPageStyles = async (kind: PageKind, path: string | null): Promise<string[]> => {
	const text = path
		? // Whole: Firefox reads a content script's relative address against the extension.
			await fetch(new URL(path, location.origin).href, { credentials: "include" })
				.then((res) => (res.ok ? res.text() : null))
				.catch(() => null)
		: null

	return text ? rememberPageStyles(kind, new DOMParser().parseFromString(text, "text/html")) : []
}

const loaded = (link: HTMLLinkElement) =>
	new Promise<void>((resolve) => {
		link.addEventListener("load", () => resolve(), { once: true })
		link.addEventListener("error", () => resolve(), { once: true })
	})

/**
 * Puts a kind of page's stylesheets on this page, and waits a little for them.
 * `source` names a page of that kind to read them off, if none are remembered.
 */
export const applyPageStyles = async (
	kind: PageKind,
	source: () => Promise<string | null>,
): Promise<void> => {
	const hrefs = rememberedStyles(kind) ?? (await fetchPageStyles(kind, await source()))
	const present = new Set(stylesheetsOf(document))

	const waiting = hrefs
		.filter((href) => !present.has(href))
		.map((href) => {
			const link = document.createElement("link")
			link.rel = "stylesheet"
			link.href = href
			document.head.append(link)
			return loaded(link)
		})

	await Promise.race([Promise.all(waiting), delay(STYLES_WAIT)])
}
