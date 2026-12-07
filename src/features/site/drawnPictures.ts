import { storage, type StorageKey } from "@/platform/extensionStorage"

// Kept in the page's own database: storage.local copies every write into every open tab.

export interface DrawnPicture {
	look: string
	url: string
	/** When it was last shown, so the oldest go first. */
	at: number
}

const STORE = "drawn"
const KEPT_MAX = 200

let dbPromise: Promise<IDBDatabase | null> | null = null

const openDb = () =>
	(dbPromise ??= new Promise((resolve) => {
		const giveUp = setTimeout(() => resolve(null), 2000)
		const done = (db: IDBDatabase | null) => {
			clearTimeout(giveUp)
			resolve(db)
		}

		try {
			const request = indexedDB.open("rebtroblox-pictures", 1)
			request.onupgradeneeded = () => request.result.createObjectStore(STORE).createIndex("at", "at")
			request.onsuccess = () => {
				const db = request.result

				db.onversionchange = () => {
					db.close()
					dbPromise = null
				}

				done(db)
			}
			request.onerror = () => done(null)
		} catch {
			done(null)
		}
	}))

const transaction = async (mode: IDBTransactionMode): Promise<IDBObjectStore | null> => {
	const db = await openDb()

	try {
		return db?.transaction(STORE, mode).objectStore(STORE) ?? null
	} catch {
		return null
	}
}

/** The kept drawing, marked as just shown. */
export const readDrawn = async (key: string): Promise<DrawnPicture | null> => {
	const store = await transaction("readwrite")

	return new Promise((resolve) => {
		if (!store) {
			resolve(null)
			return
		}

		try {
			const request = store.get(key)

			request.onsuccess = () => {
				// Firefox: what comes back belongs to the page; structuredClone makes it ours.
				const found =
					request.result == null ? null : (structuredClone(request.result) as DrawnPicture)

				if (found) {
					store.put({ ...found, at: Date.now() }, key)
				}

				resolve(found)
			}
			request.onerror = () => resolve(null)
		} catch {
			resolve(null)
		}
	})
}

/** Saved in one transaction with the trim, so tabs drawing at once can't lose each other's entries. */
export const keepDrawn = async (key: string, look: string, url: string): Promise<void> => {
	const store = await transaction("readwrite")

	if (!store) {
		return
	}

	try {
		store.put({ look, url, at: Date.now() } satisfies DrawnPicture, key)
		const counted = store.count()

		counted.onsuccess = () => {
			let extra = counted.result - KEPT_MAX

			if (extra <= 0) {
				return
			}

			const oldest = store.index("at").openKeyCursor()

			oldest.onsuccess = () => {
				const cursor = oldest.result

				if (cursor && extra-- > 0) {
					store.delete(cursor.primaryKey)
					cursor.continue()
				}
			}
		}
	} catch {}
}

/** Older versions kept drawings in storage.local; this drops them once. */
export const dropStoredDrawings = async (): Promise<void> => {
	const { drawnPictures } = await storage.get("drawnPictures")

	if (!drawnPictures) {
		return
	}

	// A lost write could leave a drawing out of the old index, so every key is checked once.
	const all = await storage.getAll()
	const keys = Object.keys(all).filter((key) => key.startsWith("drawnPicture")) as StorageKey[]
	await storage.remove(keys)
}
