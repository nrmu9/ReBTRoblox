import { btrLocalStorage } from "@/platform/localStorage"
import { fetchFile } from "@/api/files"
import { delay } from "@/util"
import { DAY, SECOND } from "@/util/time"

// Roblox's error page lacks the game and item page stylesheets. They're borrowed from a real page.

export type PageKind = "game" | "item"

const STYLES_KEY = (kind: PageKind) => `privateGames.styles.${kind}` as const
const STYLES_TTL = DAY

const STYLES_WAIT = 3 * SECOND

/** Only Roblox's own stylesheets, as anything on the page could write the stored list. */
const ROBLOX_STYLESHEET = /^https:\/\/(?:css|static)\.rbxcdn\.com\/[^\s"'<>]+$/

const stylesheetsOf = (doc: Document): string[] => {
	const hrefs: string[] = []

	// Uses forEach because Firefox can't iterate a DOM list from content code.
	doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]').forEach((link) => {
		if (ROBLOX_STYLESHEET.test(link.href)) {
			hrefs.push(link.href)
		}
	})

	return hrefs
}

export const rememberPageStyles = (kind: PageKind, doc: Document = document): string[] => {
	const hrefs = stylesheetsOf(doc)

	if (hrefs.length) {
		btrLocalStorage.setItem(STYLES_KEY(kind), hrefs, { expires: Date.now() + STYLES_TTL })
	}

	return hrefs
}

const rememberedStyles = (kind: PageKind): string[] | null => {
	const hrefs = btrLocalStorage.getItem(STYLES_KEY(kind))

	return Array.isArray(hrefs) &&
		hrefs.length &&
		hrefs.every((x) => typeof x === "string" && ROBLOX_STYLESHEET.test(x))
		? hrefs
		: null
}

const fetchPageStyles = async (kind: PageKind, path: string | null): Promise<string[]> => {
	const text = path
		? // Firefox resolves a content script's relative URL against the extension.
			await fetchFile(new URL(path, location.origin).href, { credentials: "include" })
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

export const applyPageStyles = async (
	kind: PageKind,
	source: () => Promise<string | null>,
): Promise<HTMLLinkElement[]> => {
	const hrefs = rememberedStyles(kind) ?? (await fetchPageStyles(kind, await source()))
	const present = new Set(stylesheetsOf(document))

	const added = hrefs
		.filter((href) => !present.has(href))
		.map((href) => {
			const link = document.createElement("link")
			link.rel = "stylesheet"
			link.href = href
			document.head.append(link)
			return link
		})

	await Promise.race([Promise.all(added.map(loaded)), delay(STYLES_WAIT)])
	return added
}
