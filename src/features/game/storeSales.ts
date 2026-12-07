import { defineFeature } from "@/runtime/define"
import { gameUniverseId } from "@/features/game/dom"
import { observe, watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { formatNumber } from "@/util"
import { dateFormat } from "@/util/date"
import { clockFormat } from "@/util/clock"
import { loadIcons } from "@/features/game/icons"
import { loadDevProducts, loadGamePasses, loadShopOffers } from "@/features/game/storeData"
import {
	discountsById,
	hasSales,
	matchesSaleFilter,
	parsePasses,
	parseShopOffers,
	SALE_FILTERS,
	type Discount,
	type SaleFilter,
	type StorePass,
} from "@/features/game/sales"
import { req } from "@/dom/query"
import { on } from "@/dom/events"
import { textInput } from "@/ui/input"
import { upgradeSelect } from "@/ui/upgradeSelect"

const PASS_LIST = "#rbx-game-passes #rbx-passes-container"
const PASS_FILTERS: SaleFilter[] = ["forSale", "offSale", "all", "discounted"]

/** The old price each sale price shows, dropped whole when its card is too narrow for it. */
const oldPrices = new WeakMap<Element, HTMLElement>()
let priceSizes: ResizeObserver | null = null

const fitPrices = (entries: ResizeObserverEntry[]) => {
	const fitting: Array<[Element, HTMLElement]> = []

	for (const { target } of entries) {
		const old = oldPrices.get(target)

		// A card taken off the page reports a last size, and is let go.
		if (old && target.isConnected) {
			fitting.push([target, old])
		} else {
			priceSizes?.unobserve(target)
		}
	}

	// All the writes, then all the reads, so the layout is worked out once.
	for (const [, old] of fitting) {
		old.hidden = false
	}

	for (const [price, old] of fitting) {
		old.hidden = price.scrollWidth > price.clientWidth
	}
}

export const showDiscount = (price: HTMLElement, discount: Discount) => {
	// Roblox's own cards keep the number outside a .text-robux, so the price's whole text is read.
	const digits = (price.querySelector(".text-robux") ?? price).textContent?.replace(/\D/g, "") ?? ""
	const shown = digits ? Number(digits) : Number.NaN

	// A card already showing the full price isn't on sale for this account.
	if (price.querySelector(".btr-sale-off") || !(shown < discount.original)) {
		return
	}

	price.classList.add("btr-sale-price")
	const was = `${discount.percent}% off, was ${formatNumber(discount.original)}`
	const off = html`<span class="btr-sale-off">-${discount.percent}%</span>`

	if (discount.kind === "plus") {
		price.title = `Your Roblox Plus discount: ${was}`
		off.classList.add("btr-sale-plus")
		off.prepend(
			html`<span class="icon icon-regular-roblox-plus" role="img" aria-label="Roblox Plus"></span>`,
		)
	} else {
		price.title = `${was}${discount.label ? ` (${discount.label})` : ""}`
	}

	const old = html`<span class="btr-sale-was">${formatNumber(discount.original)}</span>`
	price.append(old, off)

	// Dropped whole, as it's still in the title, on a card too narrow for all of it.
	oldPrices.set(price, old)
	;(priceSizes ??= new ResizeObserver(fitPrices)).observe(price)
}

// Typing waits for a pause, as each search rebuilds the cards.
const SEARCH_WAIT = 150

/** Runs after typing in a search box pauses. */
export const onSearch = (input: HTMLInputElement, update: () => void) => {
	let timer: ReturnType<typeof setTimeout> | undefined

	on(input, "input", () => {
		clearTimeout(timer)
		timer = setTimeout(update, SEARCH_WAIT)
	})
}

/** The store headers' search box. */
export const storeSearch = (label: string) =>
	textInput({
		label,
		placeholder: label,
		size: "small",
		icon: "regular-magnifying-glass",
		className: "btr-store-search",
	})

/** A dropdown beside the store's search. */
export const saleSelect = (
	label: string,
	options: ReadonlyArray<readonly [string, string]>,
	shopNames?: ReadonlyMap<string, string>,
) => {
	const select = html<HTMLSelectElement>`<select class="btr-store-filter" aria-label="${label}"></select>`

	for (const [value, text] of options) {
		select.append(html`<option value="${value}">${text}</option>`)
	}

	if (shopNames?.size) {
		const group = html`<optgroup label="In-experience shop"></optgroup>`

		for (const [value, name] of shopNames) {
			group.append(html`<option value="${value}">${name}</option>`)
		}

		select.append(group)
	}

	const wrap = html`<div class="btr-store-filter-box"></div>`
	wrap.append(select)
	void upgradeSelect(select, { label, size: "small", className: "btr-store-sort" })

	return { wrap, select }
}

const passIdOf = (card: Element): number => {
	const match = card
		.querySelector("a[href*='/game-pass/']")
		?.getAttribute("href")
		?.match(/game-pass\/(\d+)/)
	return match ? Number(match[1]) : 0
}

const offSaleCard = (pass: StorePass) =>
	html`<li class="list-item real-game-pass btr-offsale-pass">
		<div class="store-card">
			<a href="/game-pass/${pass.id}/" class="gear-passes-asset"><img alt="${pass.name}" /></a>
			<div class="store-card-caption">
				<div class="text-overflow store-card-name" title="${pass.name}">${pass.name}</div>
				<div class="store-card-price"><span class="text-label">Off Sale</span></div>
			</div>
		</div>
	</li>`

const addPassFilter = (list: HTMLElement, passes: StorePass[], signal: AbortSignal) => {
	const header = list.parentElement?.querySelector(":scope > .container-header")
	const offSale = passes.filter((pass) => !pass.forSale)
	const discounts = new Map(passes.flatMap((pass) => (pass.discount ? [[pass.id, pass.discount]] : [])))
	const byId = new Map(passes.map((pass) => [pass.id, pass]))

	if (!header || header.querySelector(".btr-store-filter") || (!offSale.length && !hasSales(discounts))) {
		return
	}

	const { wrap, select } = saleSelect(
		"Show passes",
		PASS_FILTERS.filter((value) => value !== "discounted" || hasSales(discounts)).map(
			(value) => [value, SALE_FILTERS[value as keyof typeof SALE_FILTERS]] as const,
		),
	)

	header.classList.add("btr-store-header")
	const controls = html`<div class="btr-store-controls"></div>`
	header.append(controls)
	controls.append(wrap)

	const cards = offSale.map(offSaleCard)

	const apply = () => {
		const picked = select.value as SaleFilter

		for (let index = 0; index < list.children.length; index++) {
			const card = list.children[index] as HTMLElement
			const id = passIdOf(card)
			// Roblox lists the passes for sale; ones it lists that the API missed stay as they are.
			const pass = byId.get(id) ?? { id, price: 0, forSale: true }
			card.hidden = !matchesSaleFilter(pass, picked, discounts)
		}

		if (picked !== "forSale" && picked !== "discounted" && !cards[0]?.isConnected) {
			list.append(...cards)
			apply()
		}
	}

	on(select, "change", apply)

	void loadIcons(
		"asset",
		offSale.map((pass) => pass.iconId).filter(Boolean),
		(iconId, url) => {
			offSale.forEach((pass, index) => {
				const card = cards[index]

				if (pass.iconId === iconId && card) {
					req<HTMLImageElement>(card, "img").src = url
				}
			})
		},
		signal,
	)
}

const markPasses = async (universeId: number, signal: AbortSignal) => {
	const passes = parsePasses(await loadGamePasses(universeId))

	if (signal.aborted || !passes.length) {
		return
	}

	const discounts = new Map(passes.flatMap((pass) => (pass.discount ? [[pass.id, pass.discount]] : [])))

	watch(
		`${PASS_LIST} > li`,
		(card) => {
			const discount = discounts.get(passIdOf(card))
			const price = card.querySelector<HTMLElement>(".store-card-price")

			if (discount && price) {
				showDiscount(price, discount)
			}
		},
		{ signal },
	)

	watch(PASS_LIST, (list) => addPassFilter(list as HTMLElement, passes, signal), { signal, once: true })
}

const markProducts = (universeId: number, signal: AbortSignal) => {
	let discounts: Promise<Map<number, Discount>> | null = null

	// Asked for only once Roblox shows products of its own.
	watch(
		"#rbx-developer-products .developer-product-tile",
		(card) => {
			discounts ??= loadDevProducts(universeId).then((raw) => discountsById(raw, "ProductId"))

			void discounts.then((found) => {
				const id = Number(card.querySelector("[data-product-id]")?.getAttribute("data-product-id"))
				const discount = found.get(id)
				const price = card.querySelector<HTMLElement>(".store-card-price")

				if (discount && price && !signal.aborted) {
					showDiscount(price, discount)
				}
			})
		},
		{ signal },
	)
}

const showOffers = async (store: Element, signal: AbortSignal) => {
	const offers = parseShopOffers(await loadShopOffers(), Date.now())

	if (signal.aborted || !offers.length || store.querySelector(".btr-shop-offers")) {
		return
	}

	const box = html`<div class="btr-shop-offers"></div>`

	for (const offer of offers) {
		const row = html`<div class="btr-shop-offer" title="${offer.body}">
			<span class="icon-robux-16x16"></span>
			<span class="btr-shop-offer-title text-emphasis">${offer.title}</span>
			<span class="text-label">Roblox Shop offer, in experiences only</span>
		</div>`

		if (offer.expires) {
			const ends = new Date(offer.expires)
			row.append(
				html`<span
					class="text-label btr-shop-offer-ends"
					title="${dateFormat(ends, `DDDD, MMMM D, YYYY, ${clockFormat()}`)}"
					>Ends ${dateFormat(ends, `MMM D, ${clockFormat()}`)}</span
				>`,
			)
		}

		box.append(row)
	}

	store.prepend(box)
}

export const initStoreSales = (universeId: number, signal: AbortSignal) => {
	watch(
		"#store",
		(store) => {
			let started = false

			const load = () => {
				if (started || !store.classList.contains("active")) {
					return
				}

				started = true
				stop()
				void markPasses(universeId, signal)
				markProducts(universeId, signal)
				void showOffers(store, signal)
			}

			// Loaded once the Store tab is opened, like the rest of the store's extras.
			const stop = observe(store, { attributes: true, attributeFilter: ["class"] }, load, { signal })
			load()
		},
		{ signal, once: true },
	)
}

export const storeSalesFeature = defineFeature({
	id: "storeSales",
	settings: ["gamedetails.enabled", "gamedetails.storeSales"],
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const universeId = await gameUniverseId(ctx)

		if (universeId) {
			initStoreSales(universeId, ctx.signal)
		}
	},
})
