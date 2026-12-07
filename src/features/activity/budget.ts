// Sizes are estimated from record counts, as the browser's figure also counts the spending history.

/** Roughly what IndexedDB keeps for each index entry. */
export const INDEX_BYTES = 40

export const INDEXES = { presence: 3, events: 5, samples: 4 } as const

export const FALLBACK_JSON = { presence: 150, events: 250, samples: 90 } as const

export const averageJson = (records: readonly unknown[], fallback: number): number =>
	records.length
		? records.reduce<number>((sum, record) => sum + JSON.stringify(record).length, 0) / records.length
		: fallback

export const estimateBytes = (count: number, averageJson: number, indexes: number): number =>
	Math.round(count * (averageJson + indexes * INDEX_BYTES))

export interface Sizes {
	/** Presence and every event but tracked counts. */
	activity: number
	samples: number
}

export interface Limits {
	/** 0 for no limit. */
	activity: number
	samples: number
}

/** 0 fine, 1 nearly full, 2 full and no longer recording. */
export const levelOf = (bytes: number, limit: number): 0 | 1 | 2 =>
	!limit ? 0 : bytes >= limit ? 2 : bytes >= limit * 0.8 ? 1 : 0

/** Each limit stops only its own kind of record. */
export const mayRecord = (kind: "sample" | "activity", sizes: Sizes, limits: Limits): boolean =>
	kind === "sample"
		? levelOf(sizes.samples, limits.samples) < 2
		: levelOf(sizes.activity, limits.activity) < 2
