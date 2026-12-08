import { api, orNull } from "@/api"
import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { button, setButtonLabel } from "@/ui/button"
import { textInput } from "@/ui/input"
import { upgradeSelect } from "@/ui/upgradeSelect"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { avatarSearchClickFailedEvent, avatarSearchWornEvent } from "@/features/avatar/pageEvents"
import { isId } from "@/platform/pageInput"
import { arrayOf, field, num } from "@/api/check"
import { delay, formatNumber, formatUrlName } from "@/util"
import {
	filterItems,
	groupOfItem,
	isFiltering,
	needsFacts,
	parseInventoryItem,
	parseItemFacts,
	readCachedFacts,
	readCachedItem,
	SHOW_LABELS,
	SORT_LABELS,
	sortItems,
	typeChoices,
	wornFirst,
	type InventoryItem,
	type InventoryQuery,
	type InventorySort,
	type ItemFacts,
} from "@/features/avatar/inventory"
import { ASSET_TYPES, GROUP_LABELS, GROUP_ORDER } from "@/features/avatar/itemTypes"
import { toast } from "@/ui/toast"
import { getThumb } from "@/features/search/sources"
import { BATCH, chunks } from "@/api/helpers"
import { loggedInUserPromise } from "@/runtime/user"
import { on } from "@/dom/events"
import { findAll, req } from "@/dom/query"
import { addOptions, selectValue } from "@/dom/select"
import { MINUTE } from "@/util/time"

type ListSort = Exclude<InventorySort, "name">

interface InventoryList {
	items: InventoryItem[]
	done: boolean
	failed: boolean
}

// The most avatar-inventory gives per page. It rejects 200.
const PAGE_LIMIT = 120
// Delay between pages, matching how RoValra paces the same scan.
const PAGE_GAP = 150
const CACHE_FOR = 15 * MINUTE
const CARDS_PER_STEP = 60
const RENDER_DEBOUNCE = 80

const cacheKey = (userId: number, what: string) => `btr-avatarInventory:${userId}:${what}`

const readCache = <T>(key: string, read: (item: unknown) => T | null): T[] | null => {
	try {
		const cached: unknown = JSON.parse(sessionStorage.getItem(key) ?? "null")
		const at = num(field(cached, "at"))
		return at !== null && Date.now() - at < CACHE_FOR ? arrayOf(field(cached, "value"), read) : null
	} catch {
		return null
	}
}

const writeCache = (key: string, value: unknown) => {
	try {
		sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), value }))
	} catch {
		// Full storage only costs the next page load a refetch.
	}
}

const loadList = async (userId: number, sort: ListSort, list: InventoryList, onPage: () => void) => {
	const cached = readCache(cacheKey(userId, sort), readCachedItem)

	if (cached) {
		list.items = cached
		list.done = true
		onPage()
		return
	}

	const seen = new Set<string>()
	let token = ""

	for (;;) {
		const page = await orNull(api.avatar.inventory({ sort, pageLimit: PAGE_LIMIT, cursor: token }))

		if (!page) {
			list.failed = list.done = true
			onPage()
			return
		}

		for (const entry of page.items) {
			const item = parseInventoryItem(entry)

			if (item && !seen.has(`${item.kind}:${item.id}`)) {
				seen.add(`${item.kind}:${item.id}`)
				list.items.push(item)
			}
		}

		token = page.next
		list.done = !token
		onPage()

		if (!token) {
			break
		}

		await delay(PAGE_GAP)
	}

	writeCache(cacheKey(userId, sort), list.items)
}

const askFacts = async (ids: number[]): Promise<[number, ItemFacts][]> => {
	const items = await orNull(
		api.catalog.itemDetails({ items: ids.map((id) => ({ itemType: "Asset", id })) }),
	)
	return (items ?? []).map(parseItemFacts)
}

const itemLink = (item: InventoryItem) =>
	item.kind === "Asset" ? `https://www.roblox.com/catalog/${item.id}/${formatUrlName(item.name)}` : null

const itemCard = (item: InventoryItem): HTMLElement => {
	const card = html`<li class="list-item item-card seven-column btr-inventory-card">
		<div></div>
		<div class="item-card-container remove-panel">
			<div class="item-card-link">
				<a class="item-card-thumb-container" data-item-name="${item.name}">
					<div class="item-card-thumb">
						<span class="thumbnail-2d-container float-left overflow-hidden"
							><img class="size-full" alt=""
						/></span>
					</div>
				</a>
			</div>
			<div class="item-card-caption">
				<div class="item-card-equipped" data-item-status="equipped" hidden>
					<span
						class="icon icon-filled-circle-check size-[var(--icon-size-medium)] item-card-equipped-icon"
					></span>
				</div>
				<a class="item-card-name-link"
					><div class="item-card-name" title="${item.name}">${item.name}</div></a
				>
			</div>
		</div>
	</li>`

	const link = itemLink(item)

	if (link) {
		for (const anchor of findAll(card, "a")) {
			anchor.href = link
		}
	} else {
		req(card, ".item-card-container").classList.add("outfit-card")
	}

	void getThumb(item.kind === "Asset" ? "Asset" : "Outfit", item.id).then((url) => {
		if (url) {
			req(card, "img").src = url
		}
	})

	return card
}

const buildBar = () => {
	const text = textInput({
		label: "Search your items",
		placeholder: "Search your items",
		icon: "regular-magnifying-glass",
		maxLength: 100,
		className: "btr-inventory-input",
	})
	const creator = textInput({
		label: "Creator",
		placeholder: "Creator",
		maxLength: 50,
		className: "btr-inventory-creator",
	})
	const toggle = button({ label: "Filters", className: "btr-inventory-filters-toggle" })
	toggle.setAttribute("aria-expanded", "false")

	const bar = html`<div class="btr-inventory-search">
		<div class="btr-inventory-bar">
			<select class="btr-inventory-sort" aria-label="Sort items"></select>
		</div>
		<div class="btr-inventory-filters" hidden>
			<select class="btr-inventory-type" aria-label="Item type">
				<option value="">All types</option>
			</select>
			<select class="btr-inventory-show" aria-label="Show"></select>
		</div>
	</div>`

	const row = req(bar, ".btr-inventory-bar")
	row.prepend(text.element)
	row.append(toggle)
	req(bar, ".btr-inventory-filters").append(creator.element)

	return { bar, text: text.input, creator: creator.input, toggle }
}

const buildResults = () =>
	html`<div class="btr-inventory-results" hidden>
		<div class="btr-inventory-status">
			<span class="text-body-medium content-muted btr-inventory-count"></span>
			<button
				type="button"
				class="foundation-web-link bg-none stroke-none padding-none btr-inventory-clear"
			>
				Clear
			</button>
		</div>
		<div class="items-list avatar-item-list">
			<ul class="hlist item-cards-stackable btr-inventory-list"></ul>
		</div>
		<p class="section-content-off btr-inventory-empty" hidden></p>
		<div class="btr-inventory-more" aria-hidden="true"></div>
	</div>`

const fillTypeChoices = (select: HTMLSelectElement, items: readonly InventoryItem[]) => {
	const current = select.value
	const choices = typeChoices(items)
	const options: HTMLElement[] = [html`<option value="">All types</option>`]

	for (const group of GROUP_ORDER) {
		const types = choices.get(group)

		if (!types?.length) {
			continue
		}

		const optgroup = html`<optgroup label="${GROUP_LABELS[group]}"></optgroup>`
		if (types.length > 1) {
			optgroup.append(
				html`<option value="group:${group}">All ${GROUP_LABELS[group].toLowerCase()}</option>`,
			)
		}

		for (const type of types) {
			optgroup.append(html`<option value="type:${type}">${ASSET_TYPES[type]?.label ?? ""}</option>`)
		}

		options.push(optgroup)
	}

	if (items.some((item) => groupOfItem(item) === "bundles")) {
		options.push(html`<option value="bundles">Characters and bundles</option>`)
	}

	select.replaceChildren(...options)
	select.value = current

	if (select.selectedIndex < 0) {
		select.value = ""
	}
}

let hooked = false

/** A search bar over every item you own, with filters and sorts, above the editor's tabs. */
export const inventorySearchFeature = defineFeature({
	id: "inventorySearch",
	settings: ["avatar.enabled", "avatar.inventorySearch"],
	pages: "avatar",
	// Its page world listeners can't be taken back.
	live: false,
	run({ signal }) {
		// Not an eager hook, so the page world would install it again on a second call.
		if (!hooked) {
			hooked = true
			injectScript.call("avatarSearch")
		}

		initInventorySearch(signal)
	},
})

const initInventorySearch = (signal: AbortSignal): void => {
	watch(
		".tab-content.rbx-tab-content",
		(tabContent) => {
			if (tabContent.querySelector(".btr-inventory-search")) {
				return
			}

			void loggedInUserPromise.then((userId) => {
				if (
					isId(userId) &&
					!signal.aborted &&
					tabContent instanceof HTMLElement &&
					tabContent.isConnected
				) {
					mountSearch(tabContent, userId, signal)
				}
			})
		},
		{ signal },
	)
}

// injectScript listeners can't be removed, so they are added once.
let mounted: { onWorn: (ids: readonly number[]) => void } | null = null
let listening = false

const listenToPage = () => {
	if (listening) {
		return
	}

	listening = true
	injectScript.listen(avatarSearchWornEvent, (ids) => mounted?.onWorn(ids))
	injectScript.listen(avatarSearchClickFailedEvent, () => {
		if (mounted) {
			toast({ text: "The editor isn't ready for that yet. Try again in a moment." })
		}
	})
}

const mountSearch = (tabContent: HTMLElement, userId: number, signal: AbortSignal) => {
	const { bar, text, creator, toggle } = buildBar()
	const results = buildResults()

	const sortSelect = req(bar, "select.btr-inventory-sort")
	const filters = req(bar, ".btr-inventory-filters")
	const typeSelect = req(bar, "select.btr-inventory-type")
	const showSelect = req(bar, "select.btr-inventory-show")
	const list = req(results, ".btr-inventory-list")
	const count = req(results, ".btr-inventory-count")
	const empty = req(results, ".btr-inventory-empty")
	const more = req(results, ".btr-inventory-more")

	addOptions(sortSelect, SORT_LABELS)
	addOptions(showSelect, SHOW_LABELS)

	const pickers = [
		upgradeSelect(sortSelect, { label: "Sort items", className: "btr-inventory-sort-picker", signal }),
		upgradeSelect(typeSelect, { label: "Item type", signal }),
		upgradeSelect(showSelect, { label: "Show", signal }),
	]

	const lists: Partial<Record<ListSort, InventoryList>> = {}
	const facts = new Map<number, ItemFacts>(readCache(cacheKey(userId, "facts"), readCachedFacts) ?? [])
	const askedFacts = new Set<number>(facts.keys())
	const cards = new Map<number, HTMLElement>()
	let worn = new Set<number>()
	let matching: InventoryItem[] = []
	let shownCount = 0
	let factsLoading = false
	let renderTimer: ReturnType<typeof setTimeout> | undefined

	const query = (): InventoryQuery => ({
		text: text.value,
		type: typeSelect.value,
		show: selectValue(showSelect, SHOW_LABELS, "all"),
		creator: creator.value,
	})

	const listFor = (sort: ListSort): InventoryList => {
		let list = lists[sort]

		if (!list) {
			const created: InventoryList = { items: [], done: false, failed: false }
			list = lists[sort] = created
			void loadList(userId, sort, created, () => {
				if (sort === "recentAdded") {
					fillTypeChoices(typeSelect, created.items)
				}
				scheduleRender()
			})
		}

		return list
	}

	const loadFacts = async (items: readonly InventoryItem[]) => {
		const ids = items
			.filter((item) => item.kind === "Asset" && !askedFacts.has(item.id))
			.map((item) => item.id)

		if (factsLoading || !ids.length) {
			return
		}

		factsLoading = true

		for (const batch of chunks(ids, BATCH.catalogItems)) {
			if (signal.aborted) {
				break
			}

			batch.forEach((id) => askedFacts.add(id))

			for (const [id, itemFacts] of await askFacts(batch)) {
				facts.set(id, itemFacts)
			}

			scheduleRender()
			await delay(PAGE_GAP)
		}

		factsLoading = false
		writeCache(cacheKey(userId, "facts"), [...facts])
		scheduleRender()
	}

	const showWorn = (card: HTMLElement, id: number) => {
		req(card, ".item-card-equipped").hidden = !worn.has(id)
	}

	const cardFor = (item: InventoryItem): HTMLElement => {
		let card = cards.get(item.id)

		if (!card) {
			card = itemCard(item)
			cards.set(item.id, card)

			on(card, "click", "a", (ev: MouseEvent) => {
				// New tab clicks still open the item page.
				if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button !== 0) {
					return
				}

				ev.preventDefault()
				injectScript.call("avatarSearchClick", item)
			})
		}

		showWorn(card, item.id)
		return card
	}

	const layout = (wanted: number) => {
		shownCount = Math.min(wanted, matching.length)

		matching.slice(0, shownCount).forEach((item, i) => {
			const card = cardFor(item)
			const at = list.children[i] ?? null

			if (at !== card) {
				list.insertBefore(card, at)
			}
		})

		while (list.children.length > shownCount) {
			list.lastElementChild?.remove()
		}

		injectScript.call("avatarSearchShow", matching.slice(0, shownCount))
	}

	const showMore = () => layout(shownCount + CARDS_PER_STEP)

	const updateToggle = () => {
		const active = [typeSelect.value, showSelect.value !== "all", creator.value.trim()].filter(
			Boolean,
		).length
		const label = active ? `Filters (${active})` : "Filters"

		if (toggle.textContent?.trim() !== label) {
			setButtonLabel(toggle, label)
		}

		toggle.classList.toggle("btr-inventory-filters-on", active > 0)
	}

	const render = (fresh = true) => {
		const current = query()
		const active = isFiltering(current)

		updateToggle()
		tabContent.classList.toggle("btr-inventory-active", active)
		results.hidden = !active

		if (!active) {
			list.replaceChildren()
			cards.clear()
			matching = []
			shownCount = 0
			injectScript.call("avatarSearchShow", [])
			return
		}

		const sort = selectValue(sortSelect, SORT_LABELS, "recentAdded")
		const added = listFor("recentAdded")
		// Roblox's list for that sort only has worn items, so the rest follow after.
		const wornList = sort === "recentEquipped" ? listFor("recentEquipped") : null
		const items = wornList ? wornFirst(wornList.items, added.items) : added.items

		if (needsFacts(current)) {
			void loadFacts(items)
		}

		matching = sortItems(filterItems(items, current, facts), sort)

		const loading = !added.done || !(wornList?.done ?? true) || (needsFacts(current) && factsLoading)
		count.textContent = loading
			? `Searching ${formatNumber(items.length)} items…`
			: `${formatNumber(matching.length)} ${matching.length === 1 ? "item" : "items"}`

		empty.hidden = loading || matching.length > 0
		empty.textContent =
			added.failed || wornList?.failed
				? "Couldn't load your items. Try again later."
				: "No items match your search."

		layout(fresh ? CARDS_PER_STEP : Math.max(shownCount, CARDS_PER_STEP))
	}

	let freshPending = false
	const scheduleRender = (fresh = false) => {
		freshPending ||= fresh
		clearTimeout(renderTimer)
		renderTimer = setTimeout(() => {
			const wasFresh = freshPending
			freshPending = false
			render(wasFresh)
		}, RENDER_DEBOUNCE)
	}

	const clear = () => {
		text.value = ""
		creator.value = ""
		typeSelect.value = ""
		showSelect.value = "all"
		void Promise.all(pickers).then((shown) => shown.forEach((picker) => picker.sync()))
		render()
	}

	on(text, "input", () => scheduleRender(true))
	on(creator, "input", () => scheduleRender(true))
	on(sortSelect, "change", () => render())
	on(typeSelect, "change", () => render())
	on(showSelect, "change", () => render())
	on(req(results, ".btr-inventory-clear"), "click", clear)

	// The type list is built from what you own, so the first open loads it.
	on(toggle, "click", () => {
		filters.hidden = !filters.hidden
		toggle.setAttribute("aria-expanded", String(!filters.hidden))
		listFor("recentAdded")
	})
	on(text, "focus", () => listFor("recentAdded"), { once: true })

	// Picking one of Roblox's categories goes back to its grid.
	if (tabContent.parentElement) {
		on(tabContent.parentElement, "click", ".tab-wrapper", () => {
			if (isFiltering(query())) {
				clear()
			}
		})
	}

	const moreObserver = new IntersectionObserver((entries) => {
		if (entries.some((entry) => entry.isIntersecting) && shownCount < matching.length) {
			showMore()
		}
	})
	moreObserver.observe(more)

	const self = {
		onWorn(ids: readonly number[]) {
			worn = new Set(ids)

			for (const [id, card] of cards) {
				showWorn(card, id)
			}
		},
	}

	mounted = self
	listenToPage()

	tabContent.prepend(bar)
	tabContent.append(results)

	signal.addEventListener(
		"abort",
		() => {
			moreObserver.disconnect()
			clearTimeout(renderTimer)

			if (mounted === self) {
				mounted = null
			}

			tabContent.classList.remove("btr-inventory-active")
			bar.remove()
			results.remove()
		},
		{ once: true },
	)
}
