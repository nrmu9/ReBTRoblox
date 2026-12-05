export const PURCHASE_KINDS = ["product", "collectible"] as const

export type PurchaseKind = (typeof PURCHASE_KINDS)[number]

export interface PurchaseTarget {
	kind: PurchaseKind
	/** A product id, or a collectible item id. */
	id: string
}

// Game passes are bought by their product id, like the older economy products.
const ENDPOINTS: Array<[RegExp, PurchaseKind]> = [
	[/^https:\/\/apis\.roblox\.com\/game-passes\/v1\/game-passes\/(\d+)\/purchase$/i, "product"],
	[/^https:\/\/economy\.roblox\.com\/v1\/purchases\/products\/(\d+)$/i, "product"],
	[
		/^https:\/\/apis\.roblox\.com\/marketplace-sales\/v1\/item\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/purchase-(?:item|resale)$/i,
		"collectible",
	],
]

export const purchaseTarget = (url: unknown): PurchaseTarget | null => {
	if (typeof url !== "string") {
		return null
	}

	for (const [pattern, kind] of ENDPOINTS) {
		const id = pattern.exec(url)?.[1]

		if (id) {
			return { kind, id: id.toLowerCase() }
		}
	}

	return null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	!!value && typeof value === "object" && !Array.isArray(value)

/** The shopping cart's checkout: one order for everything picked. */
export const isCartOrder = (method: unknown, url: unknown): boolean =>
	String(method).toUpperCase() === "POST" &&
	typeof url === "string" &&
	/^https:\/\/apis\.roblox\.com\/cloud\/v2\/avatar-marketplace-orders(?:\?|$)/i.test(url)

/** Every id an order's line items name, as text: product ids, collectible ids and the like. */
export const orderIds = (body: unknown): Set<string> => {
	const ids = new Set<string>()
	let parsed = body

	if (typeof body === "string") {
		try {
			parsed = JSON.parse(body)
		} catch {
			return ids
		}
	}

	const groups = isRecord(parsed) ? parsed["fulfillmentGroups"] : null

	for (const group of Array.isArray(groups) ? groups : []) {
		const items = isRecord(group) ? group["lineItems"] : null

		for (const item of Array.isArray(items) ? items : []) {
			for (const value of isRecord(item) ? Object.values(item) : []) {
				if (typeof value === "string" || (typeof value === "number" && Number.isSafeInteger(value))) {
					ids.add(String(value).toLowerCase())
				}
			}
		}
	}

	return ids
}

/** Whether an order bought the item with these details, by its product or collectible ids. */
export const orderHasItem = (ids: ReadonlySet<string>, details: Record<string, unknown>): boolean =>
	["productId", "collectibleItemId", "collectibleProductId"].some((key) => {
		const id = details[key]
		return (typeof id === "string" && id !== "") || (typeof id === "number" && id > 0)
			? ids.has(String(id).toLowerCase())
			: false
	})

/** Only what Roblox's own dialog treats as done; a delayed grant still reloads. */
export const isPurchaseSuccess = (json: unknown): boolean => {
	if (!isRecord(json) || json["purchased"] !== true || json["pending"] === true) {
		return false
	}

	const status = json["statusCode"] ?? json["status"]

	if (typeof status === "number" && status >= 400) {
		return false
	}

	return json["failureReason"] === undefined && json["FailureReason"] === undefined
}

export const expectedPriceOf = (body: unknown): number | null => {
	let parsed = body

	if (typeof body === "string") {
		try {
			parsed = JSON.parse(body)
		} catch {
			return null
		}
	}

	const price = isRecord(parsed) ? parsed["expectedPrice"] : null
	return Number.isSafeInteger(price) && (price as number) >= 0 ? (price as number) : null
}

// About a minute in all: a bought copy has taken longer than 19s to reach the inventory.
const COPY_WAITS_MS = [1000, 2000, 3000, 5000, 8000, 10000, 15000, 15000]

// As Roblox's item page tells limiteds and collectibles apart, whose copies it shows one by one.
const RESTRICTIONS_WITH_COPIES = ["Limited", "LimitedUnique", "Collectible"]

/**
 * A copy for the item page to count while the inventory lags behind details that say owned.
 * Only for regular items, even those sold through collectible ids: one copy each, and the page only counts them.
 */
export const standInCopies = (
	details: Record<string, unknown>,
	itemType: "Asset" | "Bundle",
): unknown[] | null => {
	const restrictions = details["itemRestrictions"]

	if (
		details["owned"] !== true ||
		!Array.isArray(restrictions) ||
		restrictions.some((entry) => RESTRICTIONS_WITH_COPIES.includes(entry))
	) {
		return null
	}

	const collectibleItemId = details["collectibleItemId"]

	// Shaped as the list it stands in for: collectible instances, or the inventory's.
	return typeof collectibleItemId === "string"
		? [
				{
					collectibleItemInstance: {
						collectibleItemId,
						collectibleInstanceId: null,
						serialNumber: null,
					},
				},
			]
		: [{ type: itemType, id: details["id"], name: details["name"], instanceId: null }]
}

/**
 * Asks for the owned copies again until the bought one shows, as the inventory can lag behind the item's details.
 * null if it never did, or once wanted() turns false.
 */
export const waitForCopies = async (
	getCopies: () => Promise<unknown[] | null>,
	wanted: () => boolean,
	sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
	waits: readonly number[] = COPY_WAITS_MS,
): Promise<unknown[] | null> => {
	for (const wait of waits) {
		await sleep(wait)

		if (!wanted()) {
			return null
		}

		const copies = await getCopies().catch(() => null)

		if (copies?.length) {
			return wanted() ? copies : null
		}
	}

	return null
}
