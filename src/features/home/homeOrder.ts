/** A row Roblox adds later has no place in `order`, so it stays where Roblox put it. */
export const applyRowOrder = <T>(rows: T[], idOf: (row: T) => string, order: readonly string[]): T[] => {
	const rank = new Map(order.map((id, index) => [id, index]))
	const ordered = rows
		.filter((row) => rank.has(idOf(row)))
		.toSorted((a, b) => (rank.get(idOf(a)) ?? 0) - (rank.get(idOf(b)) ?? 0))

	let next = 0
	return rows.map((row) => (rank.has(idOf(row)) ? (ordered[next++] ?? row) : row))
}
