import type { UniverseId } from "@/api/ids"
import { html } from "@/dom/html"
import { api, orNull, pages } from "@/api"
import type { GamePassEntry } from "@/api/endpoints/store"
import { loadGamePasses } from "@/features/game/storeData"
import { rememberPassPlaces } from "@/features/privateGames/passPlaces"
import { formatNumber, formatUrlName } from "@/util"
import { type PlaceInfo, getIcons } from "@/features/privateGames/data"
import { req } from "@/dom/query"

// The store is view only, with no Buy buttons.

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

const readPass = (pass: GamePassEntry): Pass => ({
	id: pass.id,
	name: pass.displayName || pass.name,
	price: pass.isForSale ? pass.price : null,
	isOwned: pass.isOwned,
})

const getPasses = async (universeId: UniverseId): Promise<Pass[] | null> => {
	const passes = (await loadGamePasses(universeId))?.map(readPass)

	// On-sale passes first, as Roblox's store lists only those.
	return passes?.toSorted((a, b) => Number(a.price === null) - Number(b.price === null)) ?? null
}

const getProducts = async (universeId: UniverseId): Promise<Product[] | null> => {
	const products = await pages(api.store.storeProducts, { universeId }, { maxPages: MAX_PAGES })

	return (
		products?.map((product) => ({
			productId: product.ProductId,
			name: product.displayName || product.Name,
			price: product.PriceInRobux,
			iconId: product.displayIcon ?? product.IconImageAssetId,
		})) ?? null
	)
}

const getSubscriptions = async (universeId: UniverseId): Promise<Subscription[] | null> => {
	const subscriptions = await orNull(api.store.subscriptions({ universeId }))

	if (!subscriptions) {
		return null
	}

	return subscriptions
		.filter((sub) => sub.isForSale)
		.map((sub) => ({
			name: sub.name,
			description: sub.description,
			price: sub.displayPrice || String(sub.priceInRobux ?? ""),
			period: sub.subscriptionPeriod.toLowerCase() || "month",
			iconId: sub.iconImageAssetId,
		}))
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

const productCard = (product: Product, universeId: UniverseId, src: string | undefined) => {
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

export const loadStore = async (pane: HTMLElement, universeId: UniverseId, place: PlaceInfo) => {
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
		rememberPassPlaces(
			passes.map((pass) => pass.id),
			{ placeId: place.placeId, universeId: place.universeId, name: place.name },
		)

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
