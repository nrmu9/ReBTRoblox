import { isRecord } from "@/api/check"
import { storage } from "@/platform/extensionStorage"
import { defineDb } from "@/platform/dbDef"

// Kept in the page's own database: storage.local copies every write into every open tab.

export interface DrawnPicture {
	look: string
	url: string
	at: number
}

const KEPT_MAX = 200

const readDrawnPicture = (value: unknown): DrawnPicture | null =>
	isRecord(value) &&
	typeof value["look"] === "string" &&
	typeof value["url"] === "string" &&
	typeof value["at"] === "number"
		? { look: value["look"], url: value["url"], at: value["at"] }
		: null

const PICTURES_DB = defineDb({
	name: "rebtroblox-pictures",
	version: 1,
	stores: { drawn: { read: readDrawnPicture, indexes: { at: "at" } } },
})

const transaction = async (mode: IDBTransactionMode) => {
	try {
		const { openPageDb } = await import("@/platform/idb")
		const db = await openPageDb(PICTURES_DB)
		return db?.transaction("drawn", mode).store("drawn") ?? null
	} catch {
		return null
	}
}

export const readDrawn = async (key: string): Promise<DrawnPicture | null> => {
	const store = await transaction("readwrite")

	try {
		const found = (await store?.get(key)) ?? null

		if (found) {
			store?.put({ ...found, at: Date.now() }, key)
		}

		return found
	} catch {
		return null
	}
}

/** One transaction with the trim, so tabs can't lose each other's entries. */
export const keepDrawn = async (key: string, look: string, url: string): Promise<void> => {
	const store = await transaction("readwrite")

	if (!store) {
		return
	}

	try {
		store.put({ look, url, at: Date.now() }, key)
		const extra = (await store.count()) - KEPT_MAX

		if (extra > 0) {
			for (const oldest of await store.index("at").getAllKeys(null, extra)) {
				store.delete(oldest)
			}
		}
	} catch {}
}

/** Older versions kept drawings in storage.local. */
export const dropStoredDrawings = async (): Promise<void> => {
	const { drawnPictures } = await storage.get("drawnPictures")

	if (!drawnPictures) {
		return
	}

	// A lost write could leave a drawing out of the old index, so every key is checked once.
	const all = await storage.getAll()
	const keys = Object.keys(all).filter((key): key is `drawnPicture:${string}` | "drawnPictures" =>
		key.startsWith("drawnPicture"),
	)
	await storage.remove(keys)
}
