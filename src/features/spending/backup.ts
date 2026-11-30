import type { SpendRecord } from "@/features/spending/data"
import type { ScanKind, ScanState } from "@/features/spending/store"

// A copy of the history in extension storage, which browsers keep when they clear site data, so a lost
// database comes back without reading years of transactions from Roblox again. No IndexedDB here.

export interface HistoryBackup {
	version: 1
	savedAt: number
	count: number
	scans: Partial<Record<ScanKind, ScanState>>
	/** The records as gzipped JSON, in base64. */
	data: string
}

export const backupKey = (userId: number) => `spendingBackup:${userId}` as const
export const backupAtKey = (userId: number) => `spendingBackupAt:${userId}` as const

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

export const encodeBackup = async (
	records: readonly SpendRecord[],
	scans: Partial<Record<ScanKind, ScanState>>,
	now: number,
): Promise<HistoryBackup> => {
	const json = new TextEncoder().encode(JSON.stringify(records))
	const kept: Partial<Record<ScanKind, ScanState>> = {}

	for (const [kind, state] of Object.entries(scans) as [ScanKind, ScanState][]) {
		kept[kind] = backupScanState(state)
	}

	return {
		version: 1,
		savedAt: now,
		count: records.length,
		scans: kept,
		data: toBase64(await through(json, new CompressionStream("gzip"))),
	}
}

/** Null for a backup of another user, another format, or one that doesn't read back whole. */
export const decodeBackup = async (backup: unknown, userId: number): Promise<SpendRecord[] | null> => {
	if (!backup || typeof backup !== "object") {
		return null
	}

	const { version, data, count } = backup as Partial<HistoryBackup>

	if (version !== 1 || typeof data !== "string" || typeof count !== "number") {
		return null
	}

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
