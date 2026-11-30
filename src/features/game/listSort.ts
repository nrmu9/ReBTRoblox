import { isRecord } from "@/api/check"

export interface DevProduct {
	/** The product id Roblox's own product links use. */
	id: number
	name: string
	/** Null when Roblox gives no price, which it shows as off sale. */
	price: number | null
	forSale: boolean
	/** The image asset, 0 when there is none. */
	iconId: number
	created: number
	updated: number
}

export interface UniversePlace {
	id: number
	name: string
	isRoot: boolean
	created: number
	updated: number
}

const time = (value: unknown): number => {
	const parsed = typeof value === "string" ? Date.parse(value) : NaN
	return Number.isFinite(parsed) ? parsed : 0
}

const id = (value: unknown): number | null =>
	typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null

export const parseDevProducts = (list: unknown): DevProduct[] => {
	if (!Array.isArray(list)) {
		return []
	}

	return list.filter(isRecord).flatMap((entry): DevProduct[] => {
		const productId = id(entry["ProductId"])

		if (!productId) {
			return []
		}

		const price = entry["PriceInRobux"]

		return [
			{
				id: productId,
				name: typeof entry["Name"] === "string" ? entry["Name"] : "",
				price: typeof price === "number" && Number.isSafeInteger(price) && price >= 0 ? price : null,
				forSale: entry["IsForSale"] !== false,
				iconId: id(entry["IconImageAssetId"]) ?? 0,
				created: time(entry["Created"]),
				updated: time(entry["Updated"]),
			},
		]
	})
}

export const parsePlaces = (list: unknown): UniversePlace[] => {
	if (!Array.isArray(list)) {
		return []
	}

	return list.filter(isRecord).flatMap((entry): UniversePlace[] => {
		const placeId = id(entry["id"])

		return placeId
			? [
					{
						id: placeId,
						name: typeof entry["name"] === "string" ? entry["name"] : "",
						isRoot: entry["isRootPlace"] === true,
						created: time(entry["created"]),
						updated: time(entry["updated"]),
					},
				]
			: []
	})
}

export const matchesSearch = (name: string, search: string): boolean => {
	const words = search.toLowerCase().split(/\s+/).filter(Boolean)
	const lower = name.toLowerCase()
	return words.every((word) => lower.includes(word))
}

export const PRODUCT_SORTS = {
	newest: "Newest",
	oldest: "Oldest",
	priceLow: "Price (Low to High)",
	priceHigh: "Price (High to Low)",
	updated: "Recently Updated",
	name: "Name",
} as const

export type ProductSort = keyof typeof PRODUCT_SORTS

const byName = (a: { name: string }, b: { name: string }) =>
	a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })

/** Ties keep Roblox's order; off sale products go last when sorting by price. */
export const sortProducts = (products: readonly DevProduct[], sort: ProductSort): DevProduct[] => {
	const price = (product: DevProduct) => (product.forSale ? product.price : null)

	const compare: Record<ProductSort, (a: DevProduct, b: DevProduct) => number> = {
		newest: (a, b) => b.created - a.created || b.id - a.id,
		oldest: (a, b) => a.created - b.created || a.id - b.id,
		priceLow: (a, b) => (price(a) ?? Number.MAX_SAFE_INTEGER) - (price(b) ?? Number.MAX_SAFE_INTEGER),
		priceHigh: (a, b) => (price(b) ?? -1) - (price(a) ?? -1),
		updated: (a, b) => b.updated - a.updated,
		name: byName,
	}

	return products.toSorted(compare[sort])
}

export const PLACE_SORTS = {
	default: "Start Place First",
	updated: "Recently Updated",
	created: "Newest",
	oldest: "Oldest",
	name: "Name",
} as const

export type PlaceSort = keyof typeof PLACE_SORTS

/** The default is Roblox's own order, with the start place first. */
export const sortPlaces = (places: readonly UniversePlace[], sort: PlaceSort): UniversePlace[] => {
	const compare: Record<PlaceSort, (a: UniversePlace, b: UniversePlace) => number> = {
		default: (a, b) => Number(b.isRoot) - Number(a.isRoot),
		updated: (a, b) => b.updated - a.updated,
		created: (a, b) => b.created - a.created || b.id - a.id,
		oldest: (a, b) => a.created - b.created || a.id - b.id,
		name: byName,
	}

	return places.toSorted(compare[sort])
}
