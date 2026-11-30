export interface Discount {
	price: number
	original: number
	percent: number
	/** Roblox's own wording for the sale, when it gives one. */
	label: string
}

export interface StorePass {
	id: number
	name: string
	price: number | null
	forSale: boolean
	iconId: number
	discount: Discount | null
}

export interface ShopCategory {
	name: string
	productIds: Set<number>
	passIds: Set<number>
}

export interface ShopOffer {
	title: string
	body: string
	expires: number | null
}

export type SaleFilter = "all" | "forSale" | "offSale" | "discounted" | `shop:${number}`

export const SALE_FILTERS = {
	all: "All",
	forSale: "For sale",
	offSale: "Off sale",
	discounted: "Discounted",
} as const

const robux = (value: unknown): number | null =>
	typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null

const positiveId = (value: unknown): number | null =>
	typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

// Developer products spell these in PascalCase, game passes in camelCase.
export const readDiscount = (entry: any): Discount | null => {
	const price = robux(entry?.PriceInRobux ?? entry?.price ?? entry?.priceInRobux)
	const base = robux(entry?.UserBasePriceInRobux ?? entry?.userBasePriceInRobux)
	const details: unknown = entry?.PriceDiscountDetails ?? entry?.priceDiscountDetails

	if (price === null || !Array.isArray(details) || !details.length) {
		return null
	}

	const amount = details.reduce(
		(sum: number, detail: any) => sum + (robux(detail?.AmountInRobux ?? detail?.amountInRobux) ?? 0),
		0,
	)
	const original = base !== null && base > price ? base : price + amount

	if (original <= price) {
		return null
	}

	const label =
		details
			.map((detail: any) => text(detail?.localizedDiscountAttribution))
			.find((wording: string) => wording) ?? ""

	// Roblox shows the percents it gives, which can differ from the rounded prices.
	const given = details.map((detail: any) => detail?.Percent ?? detail?.percent)
	const percent = given.every((value: unknown) => typeof value === "number" && value > 0)
		? given.reduce((sum: number, value: number) => sum + value, 0)
		: Math.round(((original - price) / original) * 100)

	return { price, original, percent, label }
}

export const discountsById = (list: unknown, idKey: string): Map<number, Discount> => {
	const found = new Map<number, Discount>()

	for (const entry of Array.isArray(list) ? list : []) {
		const id = positiveId(entry?.[idKey])
		const discount = id ? readDiscount(entry) : null

		if (id && discount) {
			found.set(id, discount)
		}
	}

	return found
}

export const parsePasses = (list: unknown): StorePass[] =>
	(Array.isArray(list) ? list : []).flatMap((entry: any): StorePass[] => {
		const id = positiveId(entry?.id)

		if (!id) {
			return []
		}

		const price = robux(entry.price)

		return [
			{
				id,
				name: text(entry.displayName) || text(entry.name),
				price,
				forSale: entry.isForSale === true && price !== null,
				iconId: positiveId(entry.displayIconImageAssetId) ?? 0,
				discount: readDiscount(entry),
			},
		]
	})

/** Robux packs are Roblox's own, so only the game's products and passes are kept. */
export const parseShopCategories = (json: any): ShopCategory[] =>
	(Array.isArray(json?.categories) ? json.categories : []).flatMap((category: any): ShopCategory[] => {
		const productIds = new Set<number>()
		const passIds = new Set<number>()

		for (const item of Array.isArray(category?.items) ? category.items : []) {
			const id = positiveId(item?.id)

			if (id && item.type === "Product") {
				productIds.add(id)
			} else if (id && item.type === "GamePass") {
				passIds.add(id)
			}
		}

		const name = text(category?.name)
		return name && (productIds.size || passIds.size) ? [{ name, productIds, passIds }] : []
	})

export const parseShopOffers = (json: any, now: number): ShopOffer[] =>
	(Array.isArray(json?.offers) ? json.offers : []).flatMap((offer: any): ShopOffer[] => {
		const shown = (type: string) =>
			Array.isArray(offer?.presentationData)
				? offer.presentationData.find((data: any) => data?.type === type)
				: undefined

		const banner = shown("BANNER")?.banner
		const title = text(banner?.title) || text(shown("MENU_BADGE")?.menuBadge?.title)
		const expires = offer?.expirationTimeInUTC ? Date.parse(offer.expirationTimeInUTC) : null

		if (offer?.offerStatus !== "AVAILABLE" || !title || (expires !== null && !(expires > now))) {
			return []
		}

		return [{ title, body: text(banner?.modal?.body), expires }]
	})

interface Sellable {
	id: number
	price: number | null
	forSale: boolean
}

export const matchesSaleFilter = (
	item: Sellable,
	filter: SaleFilter,
	discounts: ReadonlyMap<number, Discount>,
	shopIds?: ReadonlyMap<string, ReadonlySet<number>>,
): boolean => {
	const forSale = item.forSale && item.price !== null

	switch (filter) {
		case "all":
			return true
		case "forSale":
			return forSale
		case "offSale":
			return !forSale
		case "discounted":
			return forSale && discounts.has(item.id)
		default:
			return !!shopIds?.get(filter)?.has(item.id)
	}
}
