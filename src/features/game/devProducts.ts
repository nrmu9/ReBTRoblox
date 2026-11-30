import { defineFeature } from "@/runtime/define"
import { gameUniverseId } from "@/features/game/dom"
import { observe, watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { formatNumber } from "@/util"
import { loadIcons } from "@/features/game/icons"
import { loadDevProducts, loadShopWidget } from "@/features/game/storeData"
import {
	discountsById,
	hasSales,
	matchesSaleFilter,
	parseShopCategories,
	SALE_FILTERS,
	type Discount,
	type SaleFilter,
} from "@/features/game/sales"
import { saleSelect, showDiscount } from "@/features/game/storeSales"
import {
	matchesSearch,
	parseDevProducts,
	PRODUCT_SORTS,
	sortProducts,
	type DevProduct,
	type ProductSort,
} from "@/features/game/listSort"
import { on } from "@/dom/events"
import { req } from "@/dom/query"

/** Cards shown at first and added by each See More: five rows of six. */
const PAGE_SIZE = 30

interface SaleInfo {
	discounts: Map<number, Discount>
	shopIds: Map<string, Set<number>>
	shopNames: Map<string, string>
}

const productCard = (product: DevProduct, universeId: number, discount: Discount | undefined) => {
	const card = html`<li class="list-item btr-dev-product">
		<div class="store-card">
			<a
				class="gear-passes-asset"
				href="https://www.roblox.com/developer-product/${universeId}/product/${product.id}"
			>
				<img alt="${product.name}" />
			</a>
			<div class="store-card-caption">
				<div class="text-overflow store-card-name" title="${product.name}">${product.name}</div>
				<div class="store-card-price"></div>
			</div>
		</div>
	</li>`

	const price = req(card, ".store-card-price")

	if (product.forSale && product.price !== null) {
		price.append(
			html`<span class="icon-robux-16x16"></span>`,
			html`<span class="text-robux">${formatNumber(product.price)}</span>`,
		)

		if (discount) {
			showDiscount(price, discount)
		}
	} else {
		price.append(html`<span class="text-label">Off Sale</span>`)
	}

	return card
}

const buildSection = (
	products: DevProduct[],
	universeId: number,
	signal: AbortSignal,
	sales: SaleInfo | null,
) => {
	const section = html`<div class="container-list game-dev-store game-passes btr-dev-products">
		<div class="container-header btr-store-header">
			<h2>
				All Products <span class="btr-store-count text-label">${formatNumber(products.length)}</span>
			</h2>
			<div class="btr-store-controls">
				<input
					type="text"
					class="input-field form-control btr-store-search"
					placeholder="Search products"
					aria-label="Search products"
				/>
				<div class="rbx-select-group select-group">
					<select class="input-field rbx-select select-option" aria-label="Sort products"></select>
					<span class="icon-arrow icon-down-16x16"></span>
				</div>
			</div>
		</div>
		<ul class="hlist store-cards gear-passes-container"></ul>
		<p class="section-content-off btr-store-empty" hidden>No products match.</p>
		<button type="button" class="btn-control-md btn-full-width btr-store-more" hidden>See More</button>
	</div>`

	const search = req<HTMLInputElement>(section, ".btr-store-search")
	const select = req<HTMLSelectElement>(section, "select")
	const list = req(section, "ul")
	const empty = req(section, ".btr-store-empty")
	const more = req<HTMLButtonElement>(section, ".btr-store-more")
	const count = req(section, ".btr-store-count")

	for (const [value, label] of Object.entries(PRODUCT_SORTS)) {
		select.append(html`<option value="${value}">${label}</option>`)
	}

	const filter = sales
		? saleSelect(
				"Show products",
				Object.entries(SALE_FILTERS).filter(
					([value]) => value !== "discounted" || hasSales(sales.discounts),
				),
				sales.shopNames,
			)
		: null

	if (filter) {
		search.after(filter.wrap)
		on(filter.select, "change", () => update())
	}

	let matching: DevProduct[] = []
	let shown = 0

	const showMore = () => {
		const page = matching.slice(shown, shown + PAGE_SIZE)
		const images = new Map<number, HTMLImageElement[]>()

		for (const product of page) {
			const card = productCard(product, universeId, sales?.discounts.get(product.id))
			list.append(card)

			if (product.iconId) {
				images.set(product.iconId, [...(images.get(product.iconId) ?? []), req(card, "img")])
			}
		}

		shown += page.length
		more.hidden = shown >= matching.length

		void loadIcons(
			"asset",
			[...images.keys()],
			(iconId, url) => {
				for (const image of images.get(iconId) ?? []) {
					image.src = url
				}
			},
			signal,
		)
	}

	const update = () => {
		const picked = (filter?.select.value ?? "all") as SaleFilter

		matching = sortProducts(
			products.filter(
				(product) =>
					matchesSearch(product.name, search.value) &&
					(!sales || matchesSaleFilter(product, picked, sales.discounts, sales.shopIds)),
			),
			select.value as ProductSort,
		)
		shown = 0
		list.replaceChildren()
		empty.hidden = matching.length > 0
		count.textContent =
			matching.length === products.length
				? formatNumber(products.length)
				: `${formatNumber(matching.length)} of ${formatNumber(products.length)}`
		showMore()
	}

	on(search, "input", update)
	on(select, "change", update)
	on(more, "click", showMore)
	update()

	return section
}

const loadSaleInfo = async (universeId: number, raw: unknown): Promise<SaleInfo> => {
	const shopIds = new Map<string, Set<number>>()
	const shopNames = new Map<string, string>()

	parseShopCategories(await loadShopWidget(universeId)).forEach((category, index) => {
		if (category.productIds.size) {
			shopIds.set(`shop:${index}`, category.productIds)
			shopNames.set(`shop:${index}`, category.name)
		}
	})

	return { discounts: discountsById(raw, "ProductId"), shopIds, shopNames }
}

export const addDevProducts = (universeId: number, signal: AbortSignal, withSales: boolean) => {
	let started = false

	watch(
		"#store",
		(store) => {
			const load = async () => {
				if (started || !store.classList.contains("active")) {
					return
				}

				started = true
				stop()

				const raw = await loadDevProducts(universeId)
				const products = parseDevProducts(raw)
				const sales = withSales && products.length ? await loadSaleInfo(universeId, raw) : null

				// Games without any, or whose list Roblox wouldn't give, get nothing added.
				if (signal.aborted || !products.length) {
					return
				}

				store.append(buildSection(products, universeId, signal, sales))
			}

			// The Store tab's pane is marked active when it is opened.
			const stop = observe(store, { attributes: true, attributeFilter: ["class"] }, load, { signal })
			void load()
		},
		{ signal, once: true },
	)
}

export const devProductsFeature = defineFeature({
	id: "devProducts",
	settings: ["gamedetails.enabled", "gamedetails.devProducts"],
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const universeId = await gameUniverseId(ctx)

		if (universeId) {
			addDevProducts(universeId, ctx.signal, !!ctx.settings.get("gamedetails.storeSales"))
		}
	},
})
