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

const COPY_WAITS_MS = [1000, 2000, 3000, 5000, 8000]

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
