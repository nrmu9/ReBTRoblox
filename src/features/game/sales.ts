import { field, isRecord } from "@/api/check"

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

const robux = (value: unknown): number | null =>
	typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null

const positiveId = (value: unknown): number | null =>
	typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

/** The first of these fields that is set, like `a ?? b ?? c`. */
const either = (entry: unknown, ...keys: string[]): unknown => {
	for (const key of keys) {
		const value = field(entry, key)

		if (value !== undefined && value !== null) {
			return value
		}
	}

	return undefined
}

const records = (list: unknown): Record<string, unknown>[] =>
	Array.isArray(list) ? list.filter((item): item is Record<string, unknown> => isRecord(item)) : []

// Developer products spell these in PascalCase, game passes in camelCase.
export const readDiscount = (entry: unknown): Discount | null => {
	const price = robux(either(entry, "PriceInRobux", "price", "priceInRobux"))
	const base = robux(either(entry, "UserBasePriceInRobux", "userBasePriceInRobux"))
	const details = either(entry, "PriceDiscountDetails", "priceDiscountDetails")

	if (price === null || !Array.isArray(details) || !details.length) {
		return null
	}

	const amount = details.reduce<number>(
		(sum, detail) => sum + (robux(either(detail, "AmountInRobux", "amountInRobux")) ?? 0),
		0,
	)
	const original = base !== null && base > price ? base : price + amount

	if (original <= price) {
		return null
	}

	const label =
		details
			.map((detail) => text(field(detail, "localizedDiscountAttribution")))
			.find((wording) => wording) ?? ""

	// Roblox shows the percents it gives, which can differ from the rounded prices.
	const given = details.map((detail) => either(detail, "Percent", "percent"))
	const percent = given.every((value) => typeof value === "number" && value > 0)
		? (given as number[]).reduce((sum, value) => sum + value, 0)
		: Math.round(((original - price) / original) * 100)

	const kind = details.every((detail) => either(detail, "Type", "type") === PLUS) ? "plus" : "sale"

	return { price, original, percent, label, kind }
}

export const discountsById = (list: unknown, idKey: string): Map<number, Discount> => {
	const found = new Map<number, Discount>()

	for (const entry of Array.isArray(list) ? list : []) {
		const id = positiveId(field(entry, idKey))
		const discount = id ? readDiscount(entry) : null

		if (id && discount) {
			found.set(id, discount)
		}
	}

	return found
}

export const parsePasses = (list: unknown): StorePass[] =>
	records(list).flatMap((entry): StorePass[] => {
		const id = positiveId(entry["id"])

		if (!id) {
			return []
		}

		const price = robux(entry["price"])

		return [
			{
				id,
				name: text(entry["displayName"]) || text(entry["name"]),
				price,
				forSale: entry["isForSale"] === true && price !== null,
				iconId: positiveId(entry["displayIconImageAssetId"]) ?? 0,
				discount: readDiscount(entry),
			},
		]
	})

/** Robux packs are Roblox's own, so only the game's products and passes are kept. */
export const parseShopCategories = (json: unknown): ShopCategory[] =>
	records(field(json, "categories")).flatMap((category): ShopCategory[] => {
		const productIds = new Set<number>()
		const passIds = new Set<number>()

		for (const item of records(category["items"])) {
			const id = positiveId(item["id"])

			if (id && item["type"] === "Product") {
				productIds.add(id)
			} else if (id && item["type"] === "GamePass") {
				passIds.add(id)
			}
		}

		const name = text(category["name"])
		return name && (productIds.size || passIds.size) ? [{ name, productIds, passIds }] : []
	})

export const parseShopOffers = (json: unknown, now: number): ShopOffer[] =>
	records(field(json, "offers")).flatMap((offer): ShopOffer[] => {
		const shown = (type: string) =>
			records(offer["presentationData"]).find((data) => data["type"] === type)

		const banner = field(shown("BANNER"), "banner")
		const title = text(field(banner, "title")) || text(field(shown("MENU_BADGE"), "menuBadge", "title"))
		const expiry = offer["expirationTimeInUTC"]
		const expires = expiry ? Date.parse(String(expiry)) : null

		if (offer["offerStatus"] !== "AVAILABLE" || !title || (expires !== null && !(expires > now))) {
			return []
		}

		return [{ title, body: text(field(banner, "modal", "body")), expires }]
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
