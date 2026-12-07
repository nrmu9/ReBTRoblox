import type { SpendRecord } from "@/features/spending/data"
import type { ScanKind, ScanState } from "@/features/spending/store"

// A copy of the history in extension storage, which browsers keep when they clear site data, so a lost
// database comes back without reading years of transactions from Roblox again. No IndexedDB here.

/** The first format: the whole history in one value. Only read now. */
export interface LegacyBackup {
	version: 1
	savedAt: number
	count: number
	scans: Partial<Record<ScanKind, ScanState>>
	/** The records as gzipped JSON, in base64. */
	data: string
}

/** One value per year of history, so a save rewrites only the years that changed. */
export interface BackupIndex {
	version: 2
	savedAt: number
	count: number
	scans: Partial<Record<ScanKind, ScanState>>
	/** Each year's signature. */
	years: Record<string, string>
}

export interface BackupChunk {
	count: number
	sig: string
	/** The year's records as gzipped JSON, in base64. */
	data: string
}

export type HistoryBackup = LegacyBackup | BackupIndex

export const backupKey = (userId: number) => `spendingBackup:${userId}` as const
export const backupAtKey = (userId: number) => `spendingBackupAt:${userId}` as const
export const backupChunkKey = (userId: number, year: number | string) =>
	`spendingBackupChunk:${userId}:${Number(year)}` as const

const CHUNK = 0x8000

const toBase64 = (bytes: Uint8Array): string => {
	let text = ""

	for (let i = 0; i < bytes.length; i += CHUNK) {
		text += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
	}

	return btoa(text)
}

const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (char) => char.charCodeAt(0))

const through = async (bytes: Uint8Array, stream: CompressionStream | DecompressionStream) =>
	new Uint8Array(
		await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer(),
	)

/** Records as gzipped JSON, in base64. */
export const pack = async (records: readonly SpendRecord[]): Promise<string> =>
	toBase64(await through(new TextEncoder().encode(JSON.stringify(records)), new CompressionStream("gzip")))

const unpack = async (data: string, count: number, userId: number): Promise<SpendRecord[] | null> => {
	try {
		const json = new TextDecoder().decode(
			await through(fromBase64(data), new DecompressionStream("gzip")),
		)
		const records: unknown = JSON.parse(json)

		if (!Array.isArray(records) || records.length !== count) {
			return null
		}

		return (records as SpendRecord[]).every(
			(record) =>
				record.userId === userId && typeof record.id === "string" && typeof record.at === "number",
		)
			? (records as SpendRecord[])
			: null
	} catch {
		return null
	}
}

/**
 * A run cut short keeps its cursor, which may be stale by the time the backup is used, so that kind starts
 * over; the records it had are kept, and reading them again only finds them known.
 */
export const backupScanState = (state: ScanState): ScanState =>
	state.cursor === null
		? state
		: {
				cursor: null,
				catchingUp: false,
				complete: false,
				reachedLimit: false,
				checkedAt: 0,
				failedRuns: 0,
				...(state.version !== undefined && { version: state.version }),
			}

export const backupScans = (
	scans: Partial<Record<ScanKind, ScanState>>,
): Partial<Record<ScanKind, ScanState>> => {
	const kept: Partial<Record<ScanKind, ScanState>> = {}

	for (const [kind, state] of Object.entries(scans) as [ScanKind, ScanState][]) {
		kept[kind] = backupScanState(state)
	}

	return kept
}

/** By UTC year, oldest first. */
export const byYear = (records: readonly SpendRecord[]): Map<number, SpendRecord[]> => {
	const years = new Map<number, SpendRecord[]>()

	for (const record of records.toSorted((a, b) => a.at - b.at)) {
		const year = new Date(record.at).getUTCFullYear()
		const list = years.get(year)

		if (list) {
			list.push(record)
		} else {
			years.set(year, [record])
		}
	}

	return years
}

/** FNV-1a over the records' JSON, to tell a changed year from one saved already. */
export const signatureOf = (records: readonly SpendRecord[]): string => {
	const json = JSON.stringify(records)
	let hash = 0x811c9dc5

	for (let i = 0; i < json.length; i++) {
		hash = Math.imul(hash ^ json.charCodeAt(i), 0x01000193)
	}

	return `${records.length}:${(hash >>> 0).toString(36)}`
}

export interface BackupPlan {
	index: BackupIndex
	/** Years to write. */
	write: Map<number, SpendRecord[]>
	/** Years no longer in the history. */
	remove: number[]
}

export const planBackup = (
	records: readonly SpendRecord[],
	scans: Partial<Record<ScanKind, ScanState>>,
	previous: HistoryBackup | undefined,
	now: number,
): BackupPlan => {
	const saved = previous?.version === 2 ? previous.years : {}
	const years: Record<string, string> = {}
	const write = new Map<number, SpendRecord[]>()

	for (const [year, list] of byYear(records)) {
		const sig = signatureOf(list)
		years[year] = sig

		if (saved[year] !== sig) {
			write.set(year, list)
		}
	}

	return {
		index: { version: 2, savedAt: now, count: records.length, scans: backupScans(scans), years },
		write,
		remove: Object.keys(saved)
			.filter((year) => !(year in years))
			.map(Number),
	}
}

export const encodeChunk = async (records: readonly SpendRecord[]): Promise<BackupChunk> => ({
	count: records.length,
	sig: signatureOf(records),
	data: await pack(records),
})

/** Null for a backup of another user, another format, or one that doesn't read back whole. */
export const decodeBackup = async (
	backup: unknown,
	userId: number,
	chunks: Record<string, unknown> = {},
): Promise<SpendRecord[] | null> => {
	if (!backup || typeof backup !== "object") {
		return null
	}

	const { version, count } = backup as Partial<HistoryBackup>

	if (typeof count !== "number") {
		return null
	}

	if (version === 1) {
		const { data } = backup as Partial<LegacyBackup>
		return typeof data === "string" ? unpack(data, count, userId) : null
	}

	if (version !== 2) {
		return null
	}

	const records: SpendRecord[] = []

	for (const year of Object.keys((backup as BackupIndex).years ?? {})) {
		const chunk = chunks[year] as Partial<BackupChunk> | undefined

		if (!chunk || typeof chunk.data !== "string" || typeof chunk.count !== "number") {
			return null
		}

		const list = await unpack(chunk.data, chunk.count, userId)

		if (!list) {
			return null
		}

		records.push(...list)
	}

	return records
}
