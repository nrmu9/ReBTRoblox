import { watch } from "@/dom/watch"
import { expectFound } from "@/dev/health"
import { SETTINGS } from "@/platform/settings"
import { findAll, toArray } from "@/dom/query"
import { onlyLabel, originalTextContent, setItemName } from "@/features/navigation/navNames"

// React renders these lists, so its nodes stay put and only their CSS order changes.

export const NAV_LISTS = [
	{ name: "links", label: "Top bar links", selector: "ul.rbx-navbar" },
	{ name: "icons", label: "Top bar icons", selector: "ul.navbar-right" },
	{ name: "sidebar", label: "Sidebar", selector: ".left-nav nav ul" },
] as const

export type NavListName = (typeof NAV_LISTS)[number]["name"]

/** Marks the nodes of one of our navigation elements. The element's name follows it. */
export const NODE_CLASS = "btr-nav-node-"

/** An item key starts with what it was found by. Repeats of a key on the page end in #1, #2 and so on. */
export type NavItemKey = `${"btr" | "link" | "id" | "class" | "text"}:${string}`

const OWN_KEY = "btr:"

/** The name of the element whose marker class this node has. */
export const markedName = (node: Element): string | null => {
	const marker = toArray(node.classList).find((name) => name.startsWith(NODE_CLASS))
	return marker ? marker.slice(NODE_CLASS.length) : null
}

/** The element name in a key of one of our own items. */
export const ownName = (key: string): string | null =>
	key.startsWith(OWN_KEY) ? key.slice(OWN_KEY.length).replace(/#\d+$/, "") : null

export const linkKey = (href: string) => {
	try {
		const url = new URL(href, location.href)
		// Ids in a path differ between people and pages.
		const path = url.pathname
			.toLowerCase()
			.split("/")
			.filter((part) => part && !/^\d+$/.test(part))
			.join("/")

		// The sidebar's featured game changes over time, so any game link counts as one item.
		const slot = path.startsWith("games/") ? "games" : path
		// The Plus referral banner links to the same page as Roblox Plus itself.
		const query = url.searchParams.has("referrals") ? "?referrals" : ""

		return `${url.hostname === "www.roblox.com" ? "" : url.hostname}/${slot}${query}`
	} catch {
		return null
	}
}

/** Stays the same across React renders. */
const keyOf = (item: Element): NavItemKey => {
	const marked = markedName(item)

	if (marked) {
		return `${OWN_KEY}${marked}`
	}

	const anchor = expectFound("a bar item's link", item.querySelector("a[href]"))
	const href = anchor?.getAttribute("href")
	const link = href && !href.startsWith("#") ? linkKey(href) : null

	// The Subscribe card also links to /plus but is a separate item without a label.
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
	return name ? `class:${name}` : `text:${originalTextContent(item).trim().toLowerCase().slice(0, 40)}`
}

const keysOf = (items: HTMLElement[]) => {
	const seen = new Map<string, number>()

	return items.map((item) => {
		const key = keyOf(item)
		const count = seen.get(key) ?? 0
		seen.set(key, count + 1)
		return { item, key: count ? `${key}#${count}` : key }
	})
}

/** Item keys by list, as navigation.order and navigation.hiddenItems hold them. */
export type NavLists = Partial<Record<NavListName, readonly string[]>>

const currentOrder = (): NavLists => SETTINGS.get("navigation.order")
const currentHidden = (): NavLists => SETTINGS.get("navigation.hiddenItems")

export const readOrder = (): NavLists => ({ ...currentOrder() })

export const saveOrder = (list: NavListName, keys: string[] | null) => {
	const order = readOrder()

	if (keys) {
		order[list] = keys
	} else {
		delete order[list]
	}

	SETTINGS.set("navigation.order", order)
}

/** Some items carry their own order. The added Home link goes first. */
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
export const mergeOrder = (saved: readonly string[], keys: string[]) => {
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
	// The top bar has a copy for each screen width. This picks the visible one.
	const found = selector ? findAll(document, selector) : []
	const container = found.find((element) => element.offsetParent !== null) ?? found[0]

	if (!container) {
		return null
	}

	const keyed = keysOf(findAll(container, "> *"))
	const order = mergeOrder(readOrder()[list] ?? [], naturalKeys(keyed))

	return order.flatMap((key) => keyed.filter((entry) => entry.key === key).slice(0, 1))
}

export const readHidden = (): NavLists => ({ ...currentHidden() })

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

	SETTINGS.set("navigation.hiddenItems", hidden)
}

/** The user's names by list and item key. */
export type NavNames = Partial<Record<NavListName, Readonly<Record<string, string>>>>

export const readNames = (): NavNames => SETTINGS.get("navigation.names")

export const saveName = (list: NavListName, key: string, name: string | null) => {
	const names: NavNames = { ...readNames() }
	const { [key]: _old, ...rest } = names[list] ?? {}
	const kept = name ? { ...rest, [key]: name } : rest

	if (Object.keys(kept).length) {
		names[list] = kept
	} else {
		delete names[list]
	}

	SETTINGS.set("navigation.names", names)
}

/** The icons have no text, and the featured game's is a different game each time. */
export const canRename = (list: NavListName, key: string, item: Element): boolean =>
	list !== "icons" &&
	!key.startsWith("link:/games") &&
	ownName(key) !== "sidebar_blogfeed" &&
	onlyLabel(item) !== null

/** Lists that had a name at some point, so clearing the last one puts Roblox's back. */
const everNamed = new WeakSet<Element>()

const applyNames = (list: NavListName, container: Element) => {
	const names = readNames()[list]

	if (!names && !everNamed.has(container)) {
		return
	}

	everNamed.add(container)

	for (const { item, key } of keysOf(findAll(container, "> *"))) {
		if (canRename(list, key, item)) {
			setItemName(item, names?.[key] ?? null, () => applyNames(list, container))
		}
	}
}

const MARKED = ":scope > .btr-nav-item-hidden, :scope > [data-btr-orig-order]"

const apply = (list: NavListName, container: Element) => {
	const saved = currentOrder()[list]
	const hidden = currentHidden()[list] ?? []

	if (!saved?.length && !hidden.length && !container.querySelector(MARKED)) {
		return
	}

	const keyed = keysOf(findAll(container, "> *"))

	for (const { item, key } of keyed) {
		item.classList.toggle("btr-nav-item-hidden", hidden.includes(key))
	}

	if (!saved?.length) {
		// Restores each item's earlier order, including one the extension set before this ran.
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

export const homeName = (): string | undefined => readNames().links?.[`${OWN_KEY}header_home`]

/** css/early.css draws our Home link until it is added. */
const drawHomeName = () => {
	const name = homeName()
	const { style } = document.documentElement

	if (name) {
		style.setProperty("--btr-home-name", JSON.stringify(name))
	} else {
		style.removeProperty("--btr-home-name")
	}
}

export const initNavOrder = () => {
	// The top bar has one copy for wide screens and one for narrow.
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
		drawHomeName()

		for (const [container, { list }] of containers) {
			apply(list, container)
			applyNames(list, container)
		}
	}

	drawHomeName()

	for (const { name, selector } of NAV_LISTS) {
		watch<Element>(
			selector,
			(container) => {
				prune()
				apply(name, container)
				applyNames(name, container)

				if (containers.has(container)) {
					return
				}

				// React adds, swaps and relinks items later. Style is left out because apply writes it.
				const observer = new MutationObserver(() => {
					apply(name, container)
					applyNames(name, container)
				})
				observer.observe(container, {
					childList: true,
					subtree: true,
					characterData: true,
					attributes: true,
					attributeFilter: ["href", "class"],
				})
				containers.set(container, { list: name, observer })
			},
			// Top bar keys need the btr-nav-node markers, which are added later.
			{ early: name === "sidebar" },
		)
	}

	// Links keep their key without the markers, so their names don't wait for them.
	watch<Element>("ul.rbx-navbar", (container) => applyNames("links", container), { early: true })

	SETTINGS.onChange("navigation.names", applyAll)
	SETTINGS.onChange("navigation.order", applyAll)
	SETTINGS.onChange("navigation.hiddenItems", applyAll)
}
