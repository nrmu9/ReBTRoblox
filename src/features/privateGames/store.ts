import { html } from "@/dom/html"
import { field, isRecord } from "@/api/check"
import { btrLocalStorage } from "@/platform/localStorage"
import { formatNumber, formatUrlName, getJson } from "@/util"
import { type PlaceInfo, getIcons } from "@/features/privateGames/data"
import { req } from "@/dom/query"

// Nothing here buys anything: there are no Buy buttons.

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

const records = (value: unknown): Record<string, unknown>[] =>
	Array.isArray(value) ? value.filter(isRecord) : []

const getPasses = async (universeId: number): Promise<Pass[]> => {
	const passes: Pass[] = []
	let token = ""

	for (let page = 0; page < MAX_PAGES; page++) {
		const json = await getJson(
			`https://apis.roblox.com/game-passes/v1/universes/${universeId}/game-passes?pageSize=50&passView=Full${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`,
		)

		for (const pass of records(field(json, "gamePasses"))) {
			const id = num(pass["id"])

			if (id) {
				passes.push({
					id,
					name: text(pass["displayName"]) || text(pass["name"]),
					price: pass["isForSale"] ? num(pass["price"]) : null,
					isOwned: pass["isOwned"] === true,
				})
			}
		}

		token = text(field(json, "nextPageToken"))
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
		const json = await getJson(
			`https://apis.roblox.com/experience-store/v1/universes/${universeId}/store?cursor=${encodeURIComponent(cursor)}&limit=200`,
		)

		for (const product of records(field(json, "developerProducts"))) {
			const productId = num(product["ProductId"])

			if (productId) {
				products.push({
					productId,
					name: text(product["displayName"]) || text(product["Name"]),
					price: num(product["PriceInRobux"]),
					iconId: num(product["displayIcon"]) ?? num(product["IconImageAssetId"]),
				})
			}
		}

		cursor = text(field(json, "nextPageCursor"))
		if (!cursor) {
			break
		}
	}

	return products
}

const getSubscriptions = async (universeId: number): Promise<Subscription[]> => {
	const json = await getJson(
		`https://apis.roblox.com/v1/subscriptions/active-subscription-products?subscriptionProductType=1&subscriptionProviderId=${universeId}`,
	)

	return records(field(json, "subscriptionProductsInfo"))
		.filter((sub) => sub["isForSale"] !== false)
		.map((sub) => ({
			name: text(sub["name"]),
			description: text(sub["description"]),
			price: text(sub["displayPrice"]) || String(num(sub["priceInRobux"]) ?? ""),
			period: text(sub["subscriptionPeriod"]).toLowerCase() || "month",
			iconId: num(sub["iconImageAssetId"]),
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

/** Nothing about a pass says its game, which its page needs for "Use this Pass in". */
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

/** Only known if its private game page was opened on this browser. */
export const passPlace = (passId: number): PassPlace | null => {
	const entry: unknown = btrLocalStorage.getItem<Record<string, unknown>>(PASS_PLACES_KEY)?.[passId]
	const placeId = num(field(entry, "placeId"))
	const universeId = num(field(entry, "universeId"))
	return placeId && universeId ? { placeId, universeId, name: text(field(entry, "name")) } : null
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
		req(card, ".gear-passes-asset").append(image)
	}

	req(card, ".store-card-caption").append(price(pass.price))

	if (pass.isOwned) {
		req(card, ".store-card-caption").append(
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
		req(card, ".gear-passes-asset").append(image)
	}

	req(card, ".store-product-card-caption").append(price(product.price))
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
		req(card, ".subscription-thumbnail-container-class").append(
			html`<img class="subscription-thumbnail" src="${src}" alt="${sub.name}" />`,
		)
	}

	return card
}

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
			"GamePass",
			passes.map((pass) => pass.id),
		),
		getIcons("Asset", [...new Set(assetIds)]),
	])

	pane.replaceChildren()

	if (subscriptions.length) {
		const section = html`<div id="rbx-subscriptions-container">
			<div id="rbx-subscriptions-container-content">
				<div class="container-header"><h3>Subscriptions</h3></div>
				<div class="subscriptions-scroll-container" role="list"></div>
			</div>
		</div>`

		req(section, ".subscriptions-scroll-container").append(
			...subscriptions.map((sub) => subscriptionCard(sub, assetIcons.get(sub.iconId ?? 0))),
		)
		pane.append(section)
	}

	if (passes.length) {
		rememberPassPlaces(passes, place)

		const section = html`<div id="rbx-game-passes" class="container-list game-dev-store game-passes">
			<div class="container-header"><h3>Passes</h3></div>
			<ul id="rbx-passes-container" class="hlist store-cards gear-passes-container"></ul>
		</div>`

		req(section, "ul").append(...passes.map((pass) => passCard(pass, passIcons.get(pass.id))))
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

		req(section, "ul").append(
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
