import { html } from "@/core/html"
import { btrLocalStorage } from "@/core/storage"
import { formatNumber, getJson } from "@/core/util"
import { formatUrlName } from "@/pages/common"
import { type PlaceInfo, getIcons } from "@/feat/privateGames/data"

// The private game page's Store tab: the game's subscriptions, passes and
// developer products, from the APIs Roblox's own store tab uses, drawn in its
// markup. Nothing here buys anything: there are no Buy buttons.

/** Pages of passes or products read at most, fifty or so each. */
const MAX_PAGES = 10

interface Pass {
	id: number
	name: string
	price: number | null
	isOwned: boolean
}

interface Product {
	productId: number
	name: string
	price: number | null
	iconId: number | null
}

interface Subscription {
	name: string
	description: string
	price: string
	period: string
	iconId: number | null
}

const num = (value: unknown): number | null =>
	typeof value === "number" && Number.isFinite(value) ? value : null
const text = (value: unknown): string => (typeof value === "string" ? value : "")

const getPasses = async (universeId: number): Promise<Pass[]> => {
	const passes: Pass[] = []
	let token = ""

	for (let page = 0; page < MAX_PAGES; page++) {
		const json: any = await getJson(
			`https://apis.roblox.com/game-passes/v1/universes/${universeId}/game-passes?pageSize=50&passView=Full${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`,
		)

		for (const pass of Array.isArray(json?.gamePasses) ? json.gamePasses : []) {
			if (num(pass?.id)) {
				passes.push({
					id: pass.id,
					name: text(pass.displayName) || text(pass.name),
					price: pass.isForSale ? num(pass.price) : null,
					isOwned: pass.isOwned === true,
				})
			}
		}

		token = text(json?.nextPageToken)
		if (!token) {
			break
		}
	}

	// The ones on sale first, as Roblox's store only lists those.
	return passes.toSorted((a, b) => Number(a.price === null) - Number(b.price === null))
}

const getProducts = async (universeId: number): Promise<Product[]> => {
	const products: Product[] = []
	let cursor = ""

	for (let page = 0; page < MAX_PAGES; page++) {
		const json: any = await getJson(
			`https://apis.roblox.com/experience-store/v1/universes/${universeId}/store?cursor=${encodeURIComponent(cursor)}&limit=200`,
		)

		for (const product of Array.isArray(json?.developerProducts) ? json.developerProducts : []) {
			if (num(product?.ProductId)) {
				products.push({
					productId: product.ProductId,
					name: text(product.displayName) || text(product.Name),
					price: num(product.PriceInRobux),
					iconId: num(product.displayIcon) ?? num(product.IconImageAssetId),
				})
			}
		}

		cursor = text(json?.nextPageCursor)
		if (!cursor) {
			break
		}
	}

	return products
}

const getSubscriptions = async (universeId: number): Promise<Subscription[]> => {
	const json: any = await getJson(
		`https://apis.roblox.com/v1/subscriptions/active-subscription-products?subscriptionProductType=1&subscriptionProviderId=${universeId}`,
	)

	return (Array.isArray(json?.subscriptionProductsInfo) ? json.subscriptionProductsInfo : [])
		.filter((sub: any) => sub?.isForSale !== false)
		.map((sub: any) => ({
			name: text(sub.name),
			description: text(sub.description),
			price: text(sub.displayPrice) || String(num(sub.priceInRobux) ?? ""),
			period: text(sub.subscriptionPeriod).toLowerCase() || "month",
			iconId: num(sub.iconImageAssetId),
		}))
}

const PASS_PLACES_KEY = "privateGames.passPlaces"
/** Passes remembered at most, newest kept. */
const MAX_PASS_PLACES = 500

export interface PassPlace {
	placeId: number
	universeId: number
	name: string
}

/**
 * Remembers which game each pass belongs to, as nothing about a pass says so,
 * for the pass's own page: its "Use this Pass in" line.
 */
const rememberPassPlaces = (passes: Pass[], place: PlaceInfo) => {
	const known = btrLocalStorage.getItem<Record<string, PassPlace>>(PASS_PLACES_KEY)
	const entries = Object.entries(known && typeof known === "object" ? known : {}).filter(
		([id]) => !passes.some((pass) => String(pass.id) === id),
	)

	for (const pass of passes) {
		entries.push([
			String(pass.id),
			{ placeId: place.placeId, universeId: place.universeId, name: place.name },
		])
	}

	btrLocalStorage.setItem(PASS_PLACES_KEY, Object.fromEntries(entries.slice(-MAX_PASS_PLACES)))
}

/** The game a pass belongs to, if its private game page was opened on this browser. */
export const passPlace = (passId: number): PassPlace | null => {
	const entry: any = btrLocalStorage.getItem<Record<string, PassPlace>>(PASS_PLACES_KEY)?.[passId]
	return entry && num(entry.placeId) && num(entry.universeId) ? { ...entry, name: text(entry.name) } : null
}

const price = (robux: number | null) =>
	robux === null
		? html`<div class="store-card-price"><span class="text-label">Off Sale</span></div>`
		: html`<div class="store-card-price">
				<span class="icon-robux-16x16"></span><span class="text-robux">${formatNumber(robux)}</span>
			</div>`

const icon = (src: string | undefined, alt: string) => (src ? html`<img src="${src}" alt="${alt}" />` : null)

const passCard = (pass: Pass, src: string | undefined) => {
	const card = html`<li class="list-item real-game-pass">
		<div class="store-card">
			<a href="/game-pass/${pass.id}/${formatUrlName(pass.name)}" class="gear-passes-asset"></a>
			<div class="store-card-caption">
				<div class="text-overflow store-card-name" title="${pass.name}">${pass.name}</div>
			</div>
		</div>
	</li>`

	const image = icon(src, pass.name)
	if (image) {
		card.$req(".gear-passes-asset").append(image)
	}

	card.$req(".store-card-caption").append(price(pass.price))

	if (pass.isOwned) {
		card.$req(".store-card-caption").append(
			html`<div class="store-card-footer"><span class="text-label">Owned</span></div>`,
		)
	}

	return card
}

const productCard = (product: Product, universeId: number, src: string | undefined) => {
	const card = html`<li class="list-item developer-product-tile">
		<div class="store-card">
			<div class="store-product-card-thumbnail">
				<a href="https://www.roblox.com/developer-product/${universeId}/product/${product.productId}"
					><span class="thumbnail-2d-container gear-passes-asset"></span
				></a>
			</div>
			<div class="store-product-card-caption">
				<div class="store-product-card-name" title="${product.name}">${product.name}</div>
			</div>
		</div>
	</li>`

	const image = icon(src, product.name)
	if (image) {
		card.$req(".gear-passes-asset").append(image)
	}

	card.$req(".store-product-card-caption").append(price(product.price))
	return card
}

const subscriptionCard = (sub: Subscription, src: string | undefined) => {
	const card = html`<div class="subscription-card-item bg-shift-200">
		<div class="subscription-card-info">
			<div class="subscription-card-thumbnail">
				<span class="thumbnail-2d-container subscription-thumbnail-container-class"></span>
			</div>
			<div class="subscription-card-text">
				<span class="text-title-medium content-emphasis subscription-card-title">${sub.name}</span
				><span class="text-body-medium content-default subscription-card-description"
					>${sub.description}</span
				>
				<div class="subscription-card-price">
					<span class="icon icon-filled-robux size-[var(--icon-size-small)] content-default"></span
					><span class="text-body-medium content-default">${sub.price}/${sub.period}</span>
				</div>
			</div>
		</div>
	</div>`

	if (src) {
		card.$req(".subscription-thumbnail-container-class").append(
			html`<img class="subscription-thumbnail" src="${src}" alt="${sub.name}" />`,
		)
	}

	return card
}

/** Fills the Store tab, once, the first time it's opened. */
export const loadStore = async (pane: HTMLElement, universeId: number, place: PlaceInfo) => {
	pane.classList.add("section-content")
	pane.append(html`<div class="spinner spinner-default"></div>`)

	const [subscriptions, passes, products] = await Promise.all([
		getSubscriptions(universeId),
		getPasses(universeId),
		getProducts(universeId),
	])

	const assetIds = [...subscriptions, ...products]
		.map((x) => x.iconId)
		.filter((id): id is number => id !== null)
	const [passIcons, assetIcons] = await Promise.all([
		getIcons(
			"game-passes",
			"gamePassIds",
			passes.map((pass) => pass.id),
		),
		getIcons("assets", "assetIds", [...new Set(assetIds)]),
	])

	pane.replaceChildren()

	if (subscriptions.length) {
		const section = html`<div id="rbx-subscriptions-container">
			<div id="rbx-subscriptions-container-content">
				<div class="container-header"><h3>Subscriptions</h3></div>
				<div class="subscriptions-scroll-container" role="list"></div>
			</div>
		</div>`

		section
			.$req(".subscriptions-scroll-container")
			.append(...subscriptions.map((sub) => subscriptionCard(sub, assetIcons.get(sub.iconId ?? 0))))
		pane.append(section)
	}

	if (passes.length) {
		rememberPassPlaces(passes, place)

		const section = html`<div id="rbx-game-passes" class="container-list game-dev-store game-passes">
			<div class="container-header"><h3>Passes</h3></div>
			<ul id="rbx-passes-container" class="hlist store-cards gear-passes-container"></ul>
		</div>`

		section.$req("ul").append(...passes.map((pass) => passCard(pass, passIcons.get(pass.id))))
		pane.append(section)
	}

	if (products.length) {
		const section = html`<div
			id="rbx-developer-products"
			class="container-list game-dev-store game-passes"
		>
			<div class="container-header"><h2>Products</h2></div>
			<ul class="hlist store-cards store-developer-products-row"></ul>
		</div>`

		section
			.$req("ul")
			.append(
				...products.map((product) =>
					productCard(product, universeId, assetIcons.get(product.iconId ?? 0)),
				),
			)
		pane.append(section)
	}

	if (!pane.children.length) {
		pane.append(html`<div class="section-content-off">This experience has nothing in its store.</div>`)
	}
}
