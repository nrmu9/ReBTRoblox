import type {
	DevProductEntry,
	DiscountDetail,
	GamePassEntry,
	ShopOffers,
	ShopWidgets,
} from "@/api/endpoints/store"

export interface Discount {
	price: number
	original: number
	percent: number
	/** Roblox's own wording for the sale, when it gives one. */
	label: string
	/** "plus" when all of it is the buyer's Roblox Plus perk, which every game gets, rather than a sale. */
	kind: "sale" | "plus"
}

const PLUS = "RobloxPlusSubscription"

export const isSale = (discount: Discount | undefined): boolean => discount?.kind === "sale"

export const hasSales = (discounts: ReadonlyMap<number, Discount>): boolean =>
	[...discounts.values()].some(isSale)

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

const SHOP_FILTER = /^shop:\d+$/

export const isSaleFilter = (value: string): value is SaleFilter =>
	Object.hasOwn(SALE_FILTERS, value) || SHOP_FILTER.test(value)

export const readDiscount = (
	price: number | null,
	base: number | null,
	details: readonly DiscountDetail[],
): Discount | null => {
	if (price === null || !details.length) {
		return null
	}

	const amount = details.reduce(
		(sum, detail) => sum + (detail.AmountInRobux ?? detail.amountInRobux ?? 0),
		0,
	)
	const original = base !== null && base > price ? base : price + amount

	if (original <= price) {
		return null
	}

	const label =
		details.map((detail) => detail.localizedDiscountAttribution.trim()).find((wording) => wording) ?? ""

	// Roblox shows the percents it gives, which can differ from the rounded prices.
	const given = details.map((detail) => detail.Percent ?? detail.percent)
	const percent = given.every((value): value is number => value !== undefined && value > 0)
		? given.reduce((sum, value) => sum + value, 0)
		: Math.round(((original - price) / original) * 100)

	const kind = details.every((detail) => (detail.Type ?? detail.type) === PLUS) ? "plus" : "sale"

	return { price, original, percent, label, kind }
}

/** Keyed by the id the cards link to. */
export const productDiscounts = (products: readonly DevProductEntry[] | null): Map<number, Discount> => {
	const found = new Map<number, Discount>()

	for (const product of products ?? []) {
		const discount = readDiscount(
			product.PriceInRobux,
			product.UserBasePriceInRobux,
			product.PriceDiscountDetails,
		)

		if (discount) {
			found.set(product.ProductId, discount)
		}
	}

	return found
}

export const parsePasses = (passes: readonly GamePassEntry[] | null): StorePass[] =>
	(passes ?? []).map((pass) => ({
		id: pass.id,
		name: pass.displayName.trim() || pass.name.trim(),
		price: pass.price,
		forSale: pass.isForSale && pass.price !== null,
		iconId: pass.displayIconImageAssetId ?? 0,
		discount: readDiscount(pass.price, pass.userBasePriceInRobux, pass.priceDiscountDetails),
	}))

/** Robux packs are Roblox's own, so only the game's products and passes are kept. */
export const parseShopCategories = (widgets: ShopWidgets | null): ShopCategory[] =>
	(widgets?.categories ?? []).flatMap((category): ShopCategory[] => {
		const productIds = new Set<number>()
		const passIds = new Set<number>()

		for (const item of category.items) {
			if (item.type === "Product") {
				productIds.add(item.id)
			} else if (item.type === "GamePass") {
				passIds.add(item.id)
			}
		}

		const name = category.name.trim()
		return name && (productIds.size || passIds.size) ? [{ name, productIds, passIds }] : []
	})

export const parseShopOffers = (answer: ShopOffers | null, now: number): ShopOffer[] =>
	(answer?.offers ?? []).flatMap((offer): ShopOffer[] => {
		const shown = (type: string) => offer.presentationData.find((data) => data.type === type)

		const banner = shown("BANNER")?.banner
		const title = banner?.title.trim() || shown("MENU_BADGE")?.menuBadge?.title.trim() || ""
		const expiry = offer.expirationTimeInUTC
		const expires = expiry ? Date.parse(expiry) : null

		if (offer.offerStatus !== "AVAILABLE" || !title || (expires !== null && !(expires > now))) {
			return []
		}

		return [{ title, body: banner?.modal?.body.trim() ?? "", expires }]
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
			return forSale && isSale(discounts.get(item.id))
		default:
			return !!shopIds?.get(filter)?.has(item.id)
	}
}
