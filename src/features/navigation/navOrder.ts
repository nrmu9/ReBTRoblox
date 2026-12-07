import { watch } from "@/dom/watch"
import { expectFound } from "@/dev/health"
import { SETTINGS } from "@/platform/settings"
import { findAll, toArray } from "@/dom/query"

// React renders these lists, so its nodes stay put and only their CSS order changes.

export const NAV_LISTS = [
	{ name: "links", label: "Top bar links", selector: "ul.rbx-navbar" },
	{ name: "icons", label: "Top bar icons", selector: "ul.navbar-right" },
	{ name: "sidebar", label: "Sidebar", selector: ".left-nav nav ul" },
] as const

export type NavListName = (typeof NAV_LISTS)[number]["name"]

export const linkKey = (href: string) => {
	try {
		const url = new URL(href, location.href)
		// Ids in a path, like your own user id, differ between people and pages.
		const path = url.pathname
			.toLowerCase()
			.split("/")
			.filter((part) => part && !/^\d+$/.test(part))
			.join("/")

		// The sidebar's featured game changes from time to time, so any game link is one item.
		const slot = path.startsWith("games/") ? "games" : path
		// The Plus referral banner links to the same page as Roblox Plus itself.
		const query = url.searchParams.has("referrals") ? "?referrals" : ""

		return `${url.hostname === "www.roblox.com" ? "" : url.hostname}/${slot}${query}`
	} catch {
		return null
	}
}

/** The same across renders: our marker, its link, its id, or its class. */
const keyOf = (item: Element): string => {
	const marker = toArray(item.classList).find((name) => name.startsWith("btr-nav-node-"))

	if (marker) {
		return `btr:${marker.slice(13)}`
	}

	const anchor = expectFound("a bar item's link", item.querySelector("a[href]"))
	const href = anchor?.getAttribute("href")
	const link = href && !href.startsWith("#") ? linkKey(href) : null

	// The Subscribe card links to /plus too, but is an item of its own, without a label.
	if (link === "/plus" && !anchor?.querySelector(":scope > .text-truncate-end")) {
		return "link:/plus?card"
	}

	if (link) {
		return `link:${link}`
	}

	if (item.id) {
		return `id:${item.id}`
	}

	const name = toArray(item.classList).find((name) => !name.startsWith("btr-"))
	return name ? `class:${name}` : `text:${(item.textContent ?? "").trim().toLowerCase().slice(0, 40)}`
}

/** Each item with its key, repeats numbered. */
const keysOf = (items: HTMLElement[]) => {
	const seen = new Map<string, number>()

	return items.map((item) => {
		const key = keyOf(item)
		const count = seen.get(key) ?? 0
		seen.set(key, count + 1)
		return { item, key: count ? `${key}#${count}` : key }
	})
}

export const readOrder = (): Partial<Record<NavListName, string[]>> => {
	try {
		const order = JSON.parse(SETTINGS.get("navigation.order") || "{}")
		return order instanceof Object && !Array.isArray(order) ? order : {}
	} catch {
		return {}
	}
}

export const saveOrder = (list: NavListName, keys: string[] | null) => {
	const order = readOrder()

	if (keys) {
		order[list] = keys
	} else {
		delete order[list]
	}

	SETTINGS.set("navigation.order", Object.keys(order).length ? JSON.stringify(order) : "")
}

/** Some items already carry an order of their own, like our Home link, which goes first. */
const naturalKeys = (keyed: Array<{ item: HTMLElement; key: string }>) =>
	keyed
		.map(({ item, key }, i) => ({
			key,
			i,
			order: Number(item.dataset["btrOrigOrder"] ?? item.style.order) || 0,
		}))
		.toSorted((a, b) => a.order - b.order || a.i - b.i)
		.map(({ key }) => key)

/** Unknown keys go after the item they follow on the page, or first if none does. */
export const mergeOrder = (saved: string[], keys: string[]) => {
	const result = saved.filter((key) => keys.includes(key))

	keys.forEach((key, i) => {
		if (result.includes(key)) {
			return
		}

		const before = keys.slice(0, i).findLast((other) => result.includes(other))
		result.splice(before === undefined ? 0 : result.indexOf(before) + 1, 0, key)
	})

	return result
}

export const currentItems = (list: NavListName) => {
	const selector = NAV_LISTS.find((entry) => entry.name === list)?.selector
	// The copy on screen, where the top bar has one for each screen width.
	const found = selector ? findAll<HTMLElement>(document, selector) : []
	const container = found.find((element) => element.offsetParent !== null) ?? found[0]

	if (!container) {
		return null
	}

	const keyed = keysOf(toArray(container.children) as HTMLElement[])
	const order = mergeOrder(readOrder()[list] ?? [], naturalKeys(keyed))

	return order.flatMap((key) => keyed.filter((entry) => entry.key === key).slice(0, 1))
}

export const readHidden = (): Partial<Record<NavListName, string[]>> => {
	try {
		const hidden = JSON.parse(SETTINGS.get("navigation.hiddenItems") || "{}")
		return hidden instanceof Object && !Array.isArray(hidden) ? hidden : {}
	} catch {
		return {}
	}
}

export const setHidden = (list: NavListName, key: string, hide: boolean) => {
	const hidden = readHidden()
	const keys = new Set(hidden[list] ?? [])

	if (hide) {
		keys.add(key)
	} else {
		keys.delete(key)
	}

	if (keys.size) {
		hidden[list] = [...keys]
	} else {
		delete hidden[list]
	}

	SETTINGS.set("navigation.hiddenItems", Object.keys(hidden).length ? JSON.stringify(hidden) : "")
}

/** Parsed again only when the setting's text changed; read only. */
const memoized = <T>(read: () => T, raw: () => string) => {
	let lastRaw: string | null = null
	let value: T | null = null

	return (): T => {
		const now = raw()

		if (value === null || now !== lastRaw) {
			lastRaw = now
			value = read()
		}

		return value
	}
}

const currentOrder = memoized(readOrder, () => SETTINGS.get("navigation.order"))
const currentHidden = memoized(readHidden, () => SETTINGS.get("navigation.hiddenItems"))

const MARKED = ":scope > .btr-nav-item-hidden, :scope > [data-btr-orig-order]"

const apply = (list: NavListName, container: Element) => {
	const saved = currentOrder()[list]
	const hidden = currentHidden()[list] ?? []

	if (!saved?.length && !hidden.length && !container.querySelector(MARKED)) {
		return
	}

	const keyed = keysOf(toArray(container.children) as HTMLElement[])

	for (const { item, key } of keyed) {
		item.classList.toggle("btr-nav-item-hidden", hidden.includes(key))
	}

	if (!saved?.length) {
		// Back to how it was, including an order we had set before this did.
		for (const { item } of keyed) {
			if ("btrOrigOrder" in item.dataset) {
				item.style.order = item.dataset["btrOrigOrder"] ?? ""
				delete item.dataset["btrOrigOrder"]
			}
		}

		return
	}

	const order = mergeOrder(saved, naturalKeys(keyed))

	for (const { item, key } of keyed) {
		if (!("btrOrigOrder" in item.dataset)) {
			item.dataset["btrOrigOrder"] = item.style.order
		}

		item.style.order = String(order.indexOf(key))
	}
}

export const initNavOrder = () => {
	// Every copy of a list: the top bar has one for wide screens and one for narrow.
	const containers = new Map<Element, { list: NavListName; observer: MutationObserver }>()

	const prune = () => {
		for (const [container, { observer }] of containers) {
			if (!container.isConnected) {
				observer.disconnect()
				containers.delete(container)
			}
		}
	}

	const applyAll = () => {
		prune()

		for (const [container, { list }] of containers) {
			apply(list, container)
		}
	}

	for (const { name, selector } of NAV_LISTS) {
		watch<Element>(
			selector,
			(container) => {
				prune()
				apply(name, container)

				if (containers.has(container)) {
					return
				}

				// React adds, swaps and relinks items after they go in; our own writes are to style.
				const observer = new MutationObserver(() => apply(name, container))
				observer.observe(container, {
					childList: true,
					subtree: true,
					attributes: true,
					attributeFilter: ["href", "class"],
				})
				containers.set(container, { list: name, observer })
			},
			// The top bar's keys need our markers, which come later.
			{ early: name === "sidebar" },
		)
	}

	SETTINGS.onChange("navigation.order", applyAll)
	SETTINGS.onChange("navigation.hiddenItems", applyAll)
}
