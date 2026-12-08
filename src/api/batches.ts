// Kept apart from the request helpers so the page world can batch without loading the api client.

/** Roblox's max ids per request, by API. */
export const BATCH = {
	/** users.roblox.com/v1/users and user profiles. */
	users: 100,
	presence: 50,
	thumbnails: 100,
	/** games.roblox.com/v1/games and its votes. */
	games: 50,
	groups: 50,
	/** catalog.roblox.com/v1/catalog/items/details. */
	catalogItems: 100,
	/** badges.roblox.com's awarded dates. Roblox refuses one more as "Too many badge Ids". */
	awardedDates: 100,
} as const

export const chunks = <T>(items: readonly T[], size: number): T[][] => {
	const groups: T[][] = []

	for (let i = 0; i < items.length; i += size) {
		groups.push(items.slice(i, i + size))
	}

	return groups
}

/** Batches run one after another so a long list never sends many requests at once. */
export const inBatches = async <T, R>(
	ids: readonly T[],
	size: number,
	ask: (batch: T[]) => Promise<readonly R[] | null | undefined>,
): Promise<R[]> => {
	const results: R[] = []

	for (const batch of chunks(ids, size)) {
		results.push(...((await ask(batch)) ?? []))
	}

	return results
}
