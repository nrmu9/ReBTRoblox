import { watch } from "@/core/hook"
import { html } from "@/core/html"
import { formatNumber } from "@/core/util"
import { allPages, cursorParam } from "@/rbx/requests"
import { loadIcons } from "@/feat/game/icons"
import {
	matchesSearch,
	parseDevProducts,
	PRODUCT_SORTS,
	sortProducts,
	type DevProduct,
	type ProductSort,
} from "@/feat/game/listSort"

// View Developer Products: every developer product of the game in its Store
// tab, as cards like Roblox's own, to look at only. Roblox shows just the few
// the developer picked, if any. The list is asked for the first time the
// Store tab is opened, and the icons a page of cards at a time.

/** Cards shown at first and added by each See More: five rows of six. */
const PAGE_SIZE = 30

/** Roblox gives up to 400 products a page. */
const productsUrl = (universeId: number) => (cursor: string) =>
	`https://apis.roblox.com/developer-products/v2/universes/${universeId}/developerproducts?limit=400${cursorParam(cursor)}`

const productCard = (product: DevProduct, universeId: number) => {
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

	const price = card.$req(".store-card-price")

	if (product.forSale && product.price !== null) {
		price.append(
			html`<span class="icon-robux-16x16"></span>`,
			html`<span class="text-robux">${formatNumber(product.price)}</span>`,
		)
	} else {
		price.append(html`<span class="text-label">Off Sale</span>`)
	}

	return card
}

const buildSection = (products: DevProduct[], universeId: number, signal: AbortSignal) => {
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
				</div>
			</div>
		</div>
		<ul class="hlist store-cards gear-passes-container"></ul>
		<p class="section-content-off btr-store-empty" hidden>No products match your search.</p>
		<button type="button" class="btn-control-md btn-full-width btr-store-more" hidden>See More</button>
	</div>`

	const search = section.$req<HTMLInputElement>(".btr-store-search")
	const select = section.$req<HTMLSelectElement>("select")
	const list = section.$req("ul")
	const empty = section.$req(".btr-store-empty")
	const more = section.$req<HTMLButtonElement>(".btr-store-more")

	for (const [value, label] of Object.entries(PRODUCT_SORTS)) {
		select.append(html`<option value="${value}">${label}</option>`)
	}

	let matching: DevProduct[] = []
	let shown = 0

	const showMore = () => {
		const page = matching.slice(shown, shown + PAGE_SIZE)
		const images = new Map<number, HTMLImageElement[]>()

		for (const product of page) {
			const card = productCard(product, universeId)
			list.append(card)

			if (product.iconId) {
				images.set(product.iconId, [...(images.get(product.iconId) ?? []), card.$req("img")])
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
		matching = sortProducts(
			products.filter((product) => matchesSearch(product.name, search.value)),
			select.value as ProductSort,
		)
		shown = 0
		list.replaceChildren()
		empty.hidden = matching.length > 0
		showMore()
	}

	search.$on("input", update)
	select.$on("change", update)
	more.$on("click", showMore)
	update()

	return section
}

export const addDevProducts = (universeId: number, signal: AbortSignal) => {
	let started = false

	watch(
		"#store",
		(store) => {
			const load = async () => {
				if (started || !store.classList.contains("active")) {
					return
				}

				started = true
				observer.disconnect()

				const products = parseDevProducts(
					await allPages(productsUrl(universeId), { items: "developerProducts" }),
				)

				// Games without any, or whose list Roblox wouldn't give, get nothing added.
				if (signal.aborted || !products.length) {
					return
				}

				store.append(buildSection(products, universeId, signal))
			}

			// The Store tab's pane is marked active when it is opened.
			const observer = new MutationObserver(load)
			observer.observe(store, { attributes: true, attributeFilter: ["class"] })
			signal.addEventListener("abort", () => observer.disconnect(), { once: true })
			void load()
		},
		{ signal, once: true },
	)
}
