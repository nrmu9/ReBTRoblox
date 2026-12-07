import { isRecord } from "@/api/check"

const record = (value: unknown): Record<string, unknown> | undefined => (isRecord(value) ? value : undefined)

/**
 * Search's grid gives each tile its own cell, so the tiles left are placed again, each in the first
 * free cells that fit it, as Roblox placed them. Null when a tile has no cell to move.
 */
export const packCells = (
	configs: unknown[],
	columns: number,
): { configs: unknown[]; rows: number } | null => {
	if (!(columns > 0)) {
		return null
	}

	const taken = new Set<number>()
	const placed: unknown[] = []
	let first = 0
	let end = 0

	for (const config of configs) {
		const placement = record(record(config)?.["poolPlacement"])
		const span = record(placement?.["span"])
		const width = Math.min(Math.max(Number(span?.["colSpan"]) || 1, 1), columns)
		const height = Math.max(Number(span?.["rowSpan"]) || 1, 1)

		if (!placement) {
			return null
		}

		const fits = (cell: number) => {
			if ((cell % columns) + width > columns) {
				return false
			}

			for (let row = 0; row < height; row++) {
				for (let col = 0; col < width; col++) {
					if (taken.has(cell + row * columns + col)) {
						return false
					}
				}
			}

			return true
		}

		while (taken.has(first)) {
			first++
		}

		let cell = first

		while (!fits(cell)) {
			cell++
		}

		for (let row = 0; row < height; row++) {
			for (let col = 0; col < width; col++) {
				taken.add(cell + row * columns + col)
			}
		}

		end = Math.max(end, cell + (height - 1) * columns + width)
		placed.push({ ...record(config), poolPlacement: { ...placement, cellIndex: cell } })
	}

	return { configs: placed, rows: Math.ceil(end / columns) }
}
