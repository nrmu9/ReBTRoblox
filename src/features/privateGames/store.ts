import { html } from "@/dom/html"
import { field } from "@/api/check"
import { btrLocalStorage } from "@/platform/localStorage"
import { api, orNull, pages } from "@/api"
import { loadGamePasses } from "@/features/game/storeData"
import { putRecent, readRecent } from "@/util/recent"
import { formatNumber, formatUrlName } from "@/util"
import { type PlaceInfo, getIcons } from "@/features/privateGames/data"
import { req } from "@/dom/query"

// Nothing here buys anything: there are no Buy buttons.

/** Pages of products read at most. */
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

const readPass = (pass: Record<string, unknown>): Pass[] => {
	const id = num(pass["id"])

	return id
		? [
				{
					id,
					name: text(pass["displayName"]) || text(pass["name"]),
					price: pass["isForSale"] ? num(pass["price"]) : null,
					isOwned: pass["isOwned"] === true,
				},
			]
		: []
}

/** Null when a page failed, rather than a list cut short. */
const getPasses = async (universeId: number): Promise<Pass[] | null> => {
	const passes = (await loadGamePasses(universeId))?.flatMap(readPass)

	// The ones on sale first, as Roblox's store only lists those.
	return passes?.toSorted((a, b) => Number(a.price === null) - Number(b.price === null)) ?? null
}

const getProducts = async (universeId: number): Promise<Product[] | null> => {
	const products = await pages(api.store.storeProducts, { universeId }, { maxPages: MAX_PAGES })

	return (
		products?.flatMap((product): Product[] => {
			const productId = num(product["ProductId"])

			return productId
				? [
						{
							productId,
							name: text(product["displayName"]) || text(product["Name"]),
							price: num(product["PriceInRobux"]),
							iconId: num(product["displayIcon"]) ?? num(product["IconImageAssetId"]),
						},
					]
				: []
		}) ?? null
	)
}

const getSubscriptions = async (universeId: number): Promise<Subscription[] | null> => {
	const subscriptions = await orNull(api.store.subscriptions({ universeId }))

	if (!subscriptions) {
		return null
	}

	return subscriptions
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

const isPassPlace = (value: unknown): value is PassPlace =>
	!!num(field(value, "placeId")) && !!num(field(value, "universeId"))

/** Nothing about a pass says its game, which its page needs for "Use this Pass in". */
const rememberPassPlaces = (passes: Pass[], place: PlaceInfo) => {
	const known = readRecent(btrLocalStorage.getItem(PASS_PLACES_KEY), isPassPlace)
	const kept = putRecent(
		known,
		passes.map((pass): [string, PassPlace] => [
			String(pass.id),
			{ placeId: place.placeId, universeId: place.universeId, name: place.name },
		]),
		MAX_PASS_PLACES,
	)

	btrLocalStorage.setItem(PASS_PLACES_KEY, kept)
}

/** Only known if its private game page was opened on this browser. */
export const passPlace = (passId: number): PassPlace | null => {
	const entry = readRecent(btrLocalStorage.getItem(PASS_PLACES_KEY), isPassPlace).get(String(passId))
	return entry ? { placeId: entry.placeId, universeId: entry.universeId, name: text(entry.name) } : null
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

	const found = await Promise.all([
		getSubscriptions(universeId),
		getPasses(universeId),
		getProducts(universeId),
	])
	const failed = found.includes(null)
	const [subscriptions, passes, products] = found.map((list) => list ?? []) as [
		Subscription[],
		Pass[],
		Product[],
	]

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

	if (failed) {
		pane.append(
			html`<div class="section-content-off">
				${pane.children.length ? "Some of this store couldn't be loaded." : "Couldn't load this store."}
			</div>`,
		)
	} else if (!pane.children.length) {
		pane.append(html`<div class="section-content-off">This experience has nothing in its store.</div>`)
	}
}
