// The spending features' data, with no browser APIs, so it can be tested on
// its own: a transaction from Roblox's history read into what is kept of it,
// and the totals, months, creators and experiences worked out from those.

/**
 * The kinds of transaction scanned, by the name Roblox's history takes them
 * by. Purchase is what you spent Robux on; the others are Robux you bought,
 * got with Premium, or gave away in a trade, for the Total Spent dialog.
 */
export const SPEND_KINDS = ["Purchase", "CurrencyPurchase", "PremiumStipend", "TradeRobux"] as const
export type SpendKind = (typeof SPEND_KINDS)[number]

/** A transaction as it is kept, one per row in the background's database. */
export interface SpendRecord {
	userId: number
	/** Roblox's purchase token, or the transaction's hash when it has none. */
	id: string
	kind: SpendKind
	/** When, epoch ms. */
	at: number
	/** Robux spent, or for bought and Premium Robux, received. Never negative. */
	robux: number
	itemId?: number
	itemName?: string
	/** GamePass, Asset, DeveloperProduct, PrivateServer and so on. */
	itemType?: string
	creatorId?: number
	creatorType?: "User" | "Group"
	creatorName?: string
	universeId?: number
	placeId?: number
	gameName?: string
}

/** Where the background keeps the scan's status, in extension storage. */
export const SCAN_STATUS_KEY = "spendingScan"

/** What pages are told of the scan, so they can update as it goes. */
export interface ScanStatus {
	userId: number
	/** A run is reading pages right now. */
	scanning: boolean
	/** Your whole purchase history has been read once. */
	complete: boolean
	/** Roblox stopped paging before the end of your history. */
	reachedLimit: boolean
	/** Purchases stored so far. */
	purchases: number
	at: number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value)

const idOf = (value: unknown): number | undefined =>
	typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined

const textOf = (value: unknown): string | undefined =>
	typeof value === "string" && value.trim() ? value : undefined

// Spending kinds take Robux away, so only their negative amounts count. A
// positive one there would be Robux coming back, which isn't spending.
const SPENT_KINDS: ReadonlySet<SpendKind> = new Set(["Purchase", "TradeRobux"])

/**
 * One entry of Roblox's transaction history, read into a record, or null if
 * it isn't one to keep. Roblox's JSON is checked field by field rather than
 * trusted.
 */
export const parseTransaction = (raw: unknown, kind: SpendKind, userId: number): SpendRecord | null => {
	if (!isRecord(raw) || !isRecord(raw.currency)) {
		return null
	}

	const id = textOf(raw.purchaseToken) ?? textOf(raw.idHash)
	const at = typeof raw.created === "string" ? Date.parse(raw.created) : Number.NaN
	const amount = raw.currency.amount

	if (!id || !Number.isFinite(at) || typeof amount !== "number" || !Number.isFinite(amount)) {
		return null
	}

	if (SPENT_KINDS.has(kind) ? amount >= 0 : amount <= 0) {
		return null
	}

	const agent = isRecord(raw.agent) ? raw.agent : null
	const details = isRecord(raw.details) ? raw.details : null
	const place = details && isRecord(details.place) ? details.place : null
	const creatorId = idOf(agent?.id)
	const creatorType = agent?.type === "User" || agent?.type === "Group" ? agent.type : undefined

	const optional = {
		itemId: idOf(details?.id),
		itemName: textOf(details?.name),
		itemType: textOf(details?.type),
		creatorId: creatorType && creatorId,
		creatorType: creatorId && creatorType,
		creatorName: creatorId && creatorType ? textOf(agent?.name) : undefined,
		universeId: idOf(place?.universeId),
		placeId: idOf(place?.placeId),
		gameName: textOf(place?.name),
	}

	// Absent fields are left out rather than stored as undefined.
	return {
		userId,
		id,
		kind,
		at,
		robux: Math.abs(amount),
		...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined)),
	}
}

// Totals and groups

export interface Total {
	robux: number
	count: number
}

export const totalOf = (records: readonly SpendRecord[]): Total => ({
	robux: records.reduce((sum, record) => sum + record.robux, 0),
	count: records.length,
})

/** A local month as "2025-03", which sorts in time order. */
export const monthKey = (at: number): string => {
	const date = new Date(at)
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
}

/** The local start and end of a month key, or of a year given as "2025". */
export const periodRange = (period: string): { from: number; to: number } => {
	const [year, month] = period.split("-").map(Number)

	if (month) {
		return { from: new Date(year, month - 1, 1).getTime(), to: new Date(year, month, 1).getTime() }
	}

	return { from: new Date(year, 0, 1).getTime(), to: new Date(year + 1, 0, 1).getTime() }
}

export interface MonthTotal extends Total {
	month: string
}

/** What was spent in each month that had any, oldest first. */
export const byMonth = (records: readonly SpendRecord[]): MonthTotal[] => {
	const months = new Map<string, MonthTotal>()

	for (const record of records) {
		const month = monthKey(record.at)
		const entry = months.get(month) ?? { month, robux: 0, count: 0 }
		entry.robux += record.robux
		entry.count++
		months.set(month, entry)
	}

	return [...months.values()].toSorted((a, b) => (a.month < b.month ? -1 : 1))
}

/** Every month of `year`, January first, with nothing in those that had nothing. */
export const monthsOfYear = (months: readonly MonthTotal[], year: number): MonthTotal[] =>
	Array.from({ length: 12 }, (_, index) => {
		const month = `${year}-${String(index + 1).padStart(2, "0")}`
		return months.find((entry) => entry.month === month) ?? { month, robux: 0, count: 0 }
	})

export interface YearTotal extends Total {
	year: number
}

/** Every year from the first with spending to `lastYear`, oldest first. */
export const byYear = (months: readonly MonthTotal[], lastYear: number): YearTotal[] => {
	if (!months.length) {
		return []
	}

	const first = Number(months[0].month.slice(0, 4))
	const years: YearTotal[] = []

	for (let year = first; year <= Math.max(first, lastYear); year++) {
		const prefix = `${year}-`
		const inYear = months.filter((entry) => entry.month.startsWith(prefix))
		years.push({
			year,
			robux: inYear.reduce((sum, entry) => sum + entry.robux, 0),
			count: inYear.reduce((sum, entry) => sum + entry.count, 0),
		})
	}

	return years
}

export interface GroupTotal extends Total {
	/** "User:123" or "Group:123" for a creator, the universe id for an experience. */
	key: string
	id: number
	type?: "User" | "Group"
	name: string
	/** For an experience, a place in it to link to. */
	placeId?: number
	/** The newest purchase's time. */
	last: number
}

const group = (
	records: readonly SpendRecord[],
	describe: (record: SpendRecord) => Omit<GroupTotal, "robux" | "count" | "last"> | null,
): GroupTotal[] => {
	const groups = new Map<string, GroupTotal>()

	// Newest first, so each group keeps the name it has now.
	for (const record of records.toSorted((a, b) => b.at - a.at)) {
		const description = describe(record)

		if (!description) {
			continue
		}

		const entry = groups.get(description.key) ?? { ...description, robux: 0, count: 0, last: record.at }
		entry.robux += record.robux
		entry.count++
		groups.set(description.key, entry)
	}

	return [...groups.values()].toSorted((a, b) => b.robux - a.robux || b.count - a.count || b.last - a.last)
}

export const creatorKey = (type: string, id: number): string => `${type}:${id}`

/** What went to each creator, most first. */
export const byCreator = (records: readonly SpendRecord[]): GroupTotal[] =>
	group(records, (record) =>
		record.creatorId && record.creatorType
			? {
					key: creatorKey(record.creatorType, record.creatorId),
					id: record.creatorId,
					type: record.creatorType,
					name: record.creatorName ?? `${record.creatorType} ${record.creatorId}`,
				}
			: null,
	)

/** What was spent in each experience, most first. Purchases made outside one are left out. */
export const byExperience = (records: readonly SpendRecord[]): GroupTotal[] =>
	group(records, (record) =>
		record.universeId
			? {
					key: String(record.universeId),
					id: record.universeId,
					name: record.gameName ?? `Experience ${record.universeId}`,
					...(record.placeId ? { placeId: record.placeId } : {}),
				}
			: null,
	)

export interface TypeTotal extends Total {
	type: string
}

/** What was spent on each kind of item, most first. */
export const byItemType = (records: readonly SpendRecord[]): TypeTotal[] => {
	const types = new Map<string, TypeTotal>()

	for (const record of records) {
		const type = record.itemType ?? "Other"
		const entry = types.get(type) ?? { type, robux: 0, count: 0 }
		entry.robux += record.robux
		entry.count++
		types.set(type, entry)
	}

	return [...types.values()].toSorted((a, b) => b.robux - a.robux)
}

/** "GamePass" as "Game Pass", for showing Roblox's item type names. */
export const itemTypeLabel = (type: string): string =>
	type === "Other" ? "Other" : type.replace(/([a-z])([A-Z])/g, "$1 $2")

/** Records from `from` up to but not including `to`, either left open. */
export const inRange = (records: readonly SpendRecord[], from?: number, to?: number): SpendRecord[] =>
	records.filter(
		(record) => (from === undefined || record.at >= from) && (to === undefined || record.at < to),
	)

// Money

/** Today's Robux prices, as Roblox's own Buy Robux page lists them. */
export interface RobuxPrices {
	currency: string
	/** Robux packages, by how many Robux they give. */
	packages: Map<number, number>
	/** Premium plans, by how many Robux they give each month. */
	premium: Map<number, number>
}

/** premiumfeatures.roblox.com/v1/products, read into prices, or null if it isn't that. */
export const parsePrices = (json: unknown): RobuxPrices | null => {
	const products = isRecord(json) && Array.isArray(json.products) ? json.products : null

	if (!products) {
		return null
	}

	const prices: RobuxPrices = { currency: "", packages: new Map(), premium: new Map() }

	for (const product of products) {
		const price = isRecord(product) && isRecord(product.price) ? product.price : null
		const amount = price?.amount
		const robux = isRecord(product) ? product.robuxAmount : null
		const currency = price && isRecord(price.currency) ? textOf(price.currency.currencyCode) : undefined

		if (typeof amount !== "number" || !(amount > 0) || typeof robux !== "number" || !(robux > 0)) {
			continue
		}

		prices.currency ||= currency ?? ""
		const list =
			isRecord(product) && product.premiumFeatureTypeName === "Subscription"
				? prices.premium
				: prices.packages
		list.set(robux, amount)
	}

	return prices.currency && prices.packages.size ? prices : null
}

// A Robux amount this far from every package was bought some other way, or at
// prices too unlike today's to guess.
const NEAREST_WITHIN = 0.25

/**
 * Today's price for a package of `robux`: the package itself, or the nearest
 * one within a quarter of it, as bonus Robux and past package sizes differ
 * a little from today's. Null when none is that close.
 */
export const priceOf = (robux: number, prices: ReadonlyMap<number, number>): number | null => {
	const exact = prices.get(robux)

	if (exact !== undefined) {
		return exact
	}

	let best: number | null = null
	let bestDiff = Infinity

	for (const [size, price] of prices) {
		const diff = Math.abs(size - robux)

		if (diff < bestDiff && diff <= size * NEAREST_WITHIN) {
			best = price
			bestDiff = diff
		}
	}

	return best
}

export interface MoneyLine extends Total {
	kind: "CurrencyPurchase" | "PremiumStipend"
	/** Robux in each, for a package or a month of Premium. */
	each: number
	/** Today's price of all of them, or null if not known. */
	price: number | null
}

export interface MoneyEstimate {
	currency: string
	total: number
	lines: MoneyLine[]
	/** Robux bought that no price was found for. */
	unpriced: number
}

/**
 * What the Robux you bought and your Premium months would cost at today's
 * prices. Roblox's history keeps only how many Robux each gave, not what was
 * paid, so this is the closest it can tell.
 */
export const estimateMoney = (records: readonly SpendRecord[], prices: RobuxPrices): MoneyEstimate => {
	const lines = new Map<string, MoneyLine>()

	for (const record of records) {
		if (record.kind !== "CurrencyPurchase" && record.kind !== "PremiumStipend") {
			continue
		}

		const key = `${record.kind}:${record.robux}`
		const line = lines.get(key) ?? {
			kind: record.kind,
			each: record.robux,
			robux: 0,
			count: 0,
			price: null,
		}
		line.robux += record.robux
		line.count++
		lines.set(key, line)
	}

	let total = 0
	let unpriced = 0

	for (const line of lines.values()) {
		// Roblox often lists no Premium plans, and each plan has cost about what
		// a package of its Robux does, so that is the fallback.
		const each =
			(line.kind === "PremiumStipend" ? priceOf(line.each, prices.premium) : null) ??
			priceOf(line.each, prices.packages)
		line.price = each === null ? null : each * line.count

		if (line.price === null) {
			unpriced += line.robux
		} else {
			total += line.price
		}
	}

	return {
		currency: prices.currency,
		total,
		lines: [...lines.values()].toSorted((a, b) =>
			a.kind === b.kind ? b.each - a.each : a.kind < b.kind ? -1 : 1,
		),
		unpriced,
	}
}
