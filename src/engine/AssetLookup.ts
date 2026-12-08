import { api, orNull } from "@/api"
import { isRecord, str } from "@/api/check"
import { delay, must } from "@/util"
import { DAY, HOUR, MINUTE, SECOND } from "@/util/time"
import { isClientError, isRateLimited } from "@/api/http"
import { defineDb } from "@/platform/dbDef"
import type { Database } from "@/platform/idb"

export interface AssetLocation {
	locations: Array<{ location: string }>
	assetTypeId?: number | undefined
	/** Roblox won't give anyone this file: missing or moderated. */
	gone?: true
}

interface Remembered {
	location: string
	assetTypeId?: number | undefined
	expires: number
}

const BATCH_SIZE = 50
const BATCH_WAIT = 10
const RETRIES = 3
// A link is used up to this long before it expires, then asked for again.
const MARGIN = 10 * MINUTE
const DEFAULT_LIFE = HOUR

const remembered = new Map<string, Remembered>()

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)

const readRemembered = (value: unknown): Remembered | null => {
	if (!isRecord(value) || typeof value["location"] !== "string" || !isNumber(value["expires"])) {
		return null
	}

	const { location, expires, assetTypeId } = value
	return isNumber(assetTypeId) ? { location, assetTypeId, expires } : { location, expires }
}

const readFileInfo = (value: unknown): FileInfo | null =>
	isRecord(value) && isNumber(value["size"]) && isNumber(value["used"])
		? { size: value["size"], used: value["used"] }
		: null

// The page's own database, so links and files last across pages. Without it, everything is fetched.
const ASSETS_DB = defineDb({
	name: "rebtroblox-assets",
	version: 2,
	stores: {
		locations: { read: readRemembered },
		// Files are keyed by content hash. Sizes are kept apart so trimming never reads a file.
		files: { read: (value: unknown) => (value instanceof ArrayBuffer ? value : null) },
		fileInfo: { read: readFileInfo, indexes: { used: "used" } },
	},
})

const openDb = async (): Promise<Database<typeof ASSETS_DB.stores> | null> => {
	try {
		const { openPageDb } = await import("@/platform/idb")
		return await openPageDb(ASSETS_DB)
	} catch {
		return null
	}
}

const readStored = async (key: string): Promise<Remembered | null> => {
	const db = await openDb()

	try {
		return (await db?.transaction("locations").store("locations").get(key)) ?? null
	} catch {
		return null
	}
}

const writeStored = async (key: string, value: Remembered | null) => {
	const db = await openDb()

	try {
		const store = db?.transaction("locations", "readwrite").store("locations")

		if (value) {
			store?.put(value, key)
		} else {
			store?.delete(key)
		}
	} catch {}
}

/** In ms, from the link's own Expires. */
const expiryOf = (location: string) => {
	const seconds = Number(location.match(/[?&]Expires=(\d+)/)?.[1] ?? location.match(/exp=(\d+)/)?.[1])
	return Number.isFinite(seconds) && seconds > 0 ? seconds * SECOND : Date.now() + DEFAULT_LIFE
}

interface Pending {
	key: string
	body: { requestId: string; assetId: number; version?: number }
	resolve: (value: AssetLocation | null) => void
	tries: number
}

const queue: Pending[] = []
let timer: ReturnType<typeof setTimeout> | null = null

const firstLocation = (entry: Record<string, unknown>) => {
	const locations = entry["locations"]
	const first: unknown = Array.isArray(locations) ? locations[0] : undefined
	return isRecord(first) ? str(first["location"]) : null
}

const remember = (key: string, entry: unknown) => {
	const location = isRecord(entry) ? firstLocation(entry) : null

	if (!isRecord(entry) || location === null) {
		return null
	}

	// Kept as Roblox sent it. Readers treat it as a number.
	const assetTypeId = entry["assetTypeId"] as number | undefined
	const value: Remembered = { location, assetTypeId, expires: expiryOf(location) }
	remembered.set(key, value)
	void writeStored(key, value)
	return { locations: [{ location }], assetTypeId }
}

/** A 4xx other than a rate limit: a missing or moderated asset, which stays that way. */
const isFinal = (entry: unknown) => {
	const errors = isRecord(entry) ? entry["errors"] : null

	return (
		Array.isArray(errors) &&
		errors.some((error: unknown) => {
			const code = isRecord(error) ? error["code"] : null
			return typeof code === "number" && isClientError(code) && !isRateLimited(code)
		})
	)
}

const send = async (batch: Pending[]) => {
	let results: unknown[] | null = null

	for (let attempt = 0; attempt < RETRIES && !results; attempt++) {
		if (attempt) {
			await delay(400 * 3 ** (attempt - 1))
		}

		results = await orNull(api.assets.locations({ requests: batch.map((pending) => pending.body) }))
	}

	const byId = new Map<unknown, unknown>(
		(results ?? []).map((entry) => [isRecord(entry) ? entry["requestId"] : undefined, entry]),
	)
	const again: Pending[] = []

	for (const pending of batch) {
		const entry = byId.get(pending.body.requestId)
		const found = remember(pending.key, entry)
		const final = isFinal(entry)

		if (found) {
			pending.resolve(found)
		} else if (!final && ++pending.tries < RETRIES && results) {
			// Refused alone in a batch that went through, such as a rate limit on that asset.
			again.push(pending)
		} else {
			pending.resolve(final ? { locations: [], gone: true } : null)
		}
	}

	if (again.length) {
		await delay(600)
		queue.push(...again)
		schedule()
	}
}

const flush = () => {
	timer = null

	while (queue.length) {
		void send(queue.splice(0, BATCH_SIZE))
	}
}

const schedule = () => {
	if (queue.length >= BATCH_SIZE) {
		flush()
	} else {
		timer ??= setTimeout(flush, BATCH_WAIT)
	}
}

export const lookUpAsset = async (assetId: number, version?: number): Promise<AssetLocation | null> => {
	const key = version ? `${assetId}@${version}` : String(assetId)
	const known = remembered.get(key) ?? (await readStored(key))

	if (known && known.expires - MARGIN > Date.now()) {
		remembered.set(key, known)
		return { locations: [{ location: known.location }], assetTypeId: known.assetTypeId }
	}

	return new Promise((resolve) => {
		queue.push({
			key,
			body: { requestId: key, assetId, ...(version ? { version } : {}) },
			resolve,
			tries: 0,
		})
		schedule()
	})
}

/** For a link that stopped working before it should have. */
export const forgetAsset = (assetId: number, version?: number) => {
	const key = version ? `${assetId}@${version}` : String(assetId)
	remembered.delete(key)
	void writeStored(key, null)
}

const FILE_CAP = 200 * 1024 * 1024
// How stale a file's last use may get before a hit writes it down again.
const USED_SLACK = DAY

interface FileInfo {
	size: number
	used: number
}

/** "hash:encoding" for a CDN link. */
export const fileKey = (url: string) => {
	try {
		const parsed = new URL(url)
		const hash = parsed.pathname.match(/\/([0-9a-f]{32})(?:\/|$)/i)?.[1]

		if (!hash || !parsed.hostname.endsWith(".rbxcdn.com")) {
			return null
		}

		return `${hash.toLowerCase()}:${parsed.searchParams.get("encoding") ?? ""}`
	} catch {
		return null
	}
}

export const readFile = async (url: string): Promise<ArrayBuffer | null> => {
	const key = fileKey(url)
	const db = key ? await openDb() : null

	if (!key || !db) {
		return null
	}

	try {
		const tx = db.transaction(["files", "fileInfo"])
		const [data, info] = await Promise.all([tx.store("files").get(key), tx.store("fileInfo").get(key)])

		if (!data) {
			return null
		}

		if (info && Date.now() - info.used > USED_SLACK) {
			db.transaction("fileInfo", "readwrite")
				.store("fileInfo")
				.put({ size: info.size, used: Date.now() }, key)
		}

		return data
	} catch {
		return null
	}
}

let trimming = false

const trim = async (db: Database<typeof ASSETS_DB.stores>) => {
	if (trimming) {
		return
	}

	trimming = true

	try {
		// Oldest used first.
		const infos = await db.transaction("fileInfo").store("fileInfo").index("used").entries()
		let total = infos.reduce((sum, [, info]) => sum + info.size, 0)

		if (total <= FILE_CAP) {
			return
		}

		const tx = db.transaction(["files", "fileInfo"], "readwrite")

		for (let i = 0; i < infos.length && total > FILE_CAP * 0.9; i++) {
			const [key, info] = must(infos[i], "file info")
			tx.store("files").delete(key)
			tx.store("fileInfo").delete(key)
			total -= info.size
		}
	} catch {
	} finally {
		trimming = false
	}
}

let stored = 0

export const storeFile = async (url: string, data: ArrayBuffer) => {
	const key = fileKey(url)
	const db = key ? await openDb() : null

	if (!key || !db || data.byteLength > FILE_CAP / 10) {
		return
	}

	try {
		const tx = db.transaction(["files", "fileInfo"], "readwrite")
		tx.store("files").put(data, key)
		tx.store("fileInfo").put({ size: data.byteLength, used: Date.now() }, key)
	} catch {
		return
	}

	if (stored++ % 25 === 0) {
		void trim(db)
	}
}

export const dropFile = async (url: string) => {
	const key = fileKey(url)
	const db = key ? await openDb() : null

	if (!key || !db) {
		return
	}

	try {
		const tx = db.transaction(["files", "fileInfo"], "readwrite")
		tx.store("files").delete(key)
		tx.store("fileInfo").delete(key)
	} catch {}
}
