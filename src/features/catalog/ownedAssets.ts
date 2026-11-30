import { setImmediate } from "@/dom/util"
import { storage } from "@/platform/extensionStorage"
import { defineFeature } from "@/runtime/define"
import { injectScript } from "@/platform/messaging"
import { field, isId, listOf } from "@/api/check"
import { btrLocalStorage } from "@/platform/localStorage"
import { loggedInUser } from "@/runtime/user"
import { delay } from "@/util"
import { RobloxApi } from "@/api/RobloxApi"

type Changes = Record<string, boolean>

interface Operation {
	onchange: Array<(changes: Changes) => void>
	promise: Promise<boolean> | null
}

/** One kind of item; only list and lastPopulate are saved, the rest is defined non-enumerable. */
interface TypeData {
	list: Set<number>
	lastPopulate: number
	type: string
	lastUpdate: number
	currentOperation: Operation | null
}

interface CacheData {
	lastUserId: number | null
	types: Record<string, TypeData>
}

interface SavedCache {
	lastUserId?: number | null
	types?: Record<string, { list?: unknown; lastPopulate?: number }>
}

/** Bundles take one cursor; assets one per batch of types, or null once each is done. */
type Cursor = string | string[] | null

const readIds = (json: unknown, key: string): number[] => {
	const ids = listOf(json, "data", (item) => {
		const id = field(item, key)
		return isId(id) ? id : null
	})

	if (!ids) {
		throw new TypeError("Could not read the inventory page")
	}

	return ids
}

const OwnerAssetCache = {
	markedDirty: false,
	assetTypes: ["bundles", "assets"],
	requestedAssetTypes: [
		// Two batches, as one hit the max URL length with how big the cursor was.
		[
			"Hat",
			"Shirt",
			"Pants",
			"Head",
			"Face",
			"Gear",
			"HairAccessory",
			"FaceAccessory",
			"NeckAccessory",
			"ShoulderAccessory",
			"FrontAccessory",
			"BackAccessory",
		],
		[
			"WaistAccessory",
			"EmoteAnimation",
			"TShirtAccessory",
			"ShirtAccessory",
			"PantsAccessory",
			"JacketAccessory",
			"SweaterAccessory",
			"ShortsAccessory",
			"LeftShoeAccessory",
			"RightShoeAccessory",
			"DressSkirtAccessory",
		],
	],
	assetMap: {} as Record<string, true>,
	data: { lastUserId: null, types: {} } as CacheData,

	initialized: false,

	resetData() {
		this.data = {
			lastUserId: null,
			types: {},
		}

		for (const assetType of this.assetTypes) {
			// The rest of TypeData is defined right after, out of what gets saved.
			const typeData = { list: new Set<number>(), lastPopulate: 0 } as TypeData
			this.data.types[assetType] = typeData

			Object.defineProperties(typeData, {
				type: { configurable: true, value: assetType },
				lastUpdate: { configurable: true, value: 0, writable: true },
				currentOperation: { configurable: true, value: null, writable: true },
			})
		}

		this.assetMap = {}
	},

	markAsset(next: TypeData, assetId: number, owned: boolean, copyTo?: Changes) {
		const id = next.type === "bundles" ? `b${assetId}` : String(assetId)

		if (owned) {
			this.assetMap[id] = true
		} else {
			delete this.assetMap[id]
		}

		if (copyTo) {
			copyTo[id] = !!owned
		}
	},

	markDirty() {
		if (!this.markedDirty) {
			this.markedDirty = true

			setTimeout(() => {
				this.markedDirty = false
				btrLocalStorage.setItem("ownerAssetCache", this.data, {
					replacer: (k, v) => (v instanceof Set ? Array.from(v) : v),
				})
			}, 1e3)
		}
	},

	async request(next: TypeData, populate = false, cursor?: Cursor): Promise<[number[], Cursor]> {
		const userId = this.data.lastUserId ?? 0

		if (next.type === "bundles") {
			const json = await RobloxApi.catalog.getUserBundles(userId, {
				sortOrder: "Desc",
				limit: populate ? 100 : 10,
				cursor: populate && typeof cursor === "string" ? cursor : "",
			})

			const nextCursor = field(json, "nextPageCursor")
			return [readIds(json, "id"), typeof nextCursor === "string" ? nextCursor : null]
		}

		const newItems: number[] = []
		const nextPageCursor: string[] = []
		const cursors = Array.isArray(cursor) ? cursor : []

		for (const [index, assetTypes] of this.requestedAssetTypes.entries()) {
			if (cursor && !cursors[index]) {
				continue
			}

			const json = await RobloxApi.inventory.getUserInventory(userId, {
				assetTypes: assetTypes.join(","),
				sortOrder: "Desc",
				limit: populate ? 100 : 10,
				cursor: populate ? cursors[index] || "" : "",
			})

			newItems.push(...readIds(json, "assetId"))

			const nextCursor = field(json, "nextPageCursor")
			if (typeof nextCursor === "string" && nextCursor) {
				nextPageCursor[index] = nextCursor
			}
		}

		return [newItems, nextPageCursor.length === 0 ? null : nextPageCursor]
	},

	update(onchange: (changes: Changes) => void) {
		if (loggedInUser === -1) {
			return Promise.resolve(undefined)
		}

		if (this.data.lastUserId && this.data.lastUserId !== loggedInUser) {
			this.resetData()
		}

		this.data.lastUserId = loggedInUser

		const promises: Array<Promise<boolean> | null> = []

		for (const next of Object.values(this.data.types)) {
			let operation = next.currentOperation

			if (!operation) {
				const timeUntilPopulate = 300e3 - (Date.now() - next.lastPopulate)
				const timeUntilUpdate = 5e3 - (Date.now() - next.lastUpdate)

				if (timeUntilPopulate > 0 && timeUntilUpdate > 0) {
					continue
				}

				const current: Operation =
					(operation =
					next.currentOperation =
						{
							onchange: [],
							promise: null,
						})

				let changes: Changes = {}

				const pushChanges = () => {
					if (Object.keys(changes).length) {
						for (const fn of current.onchange) {
							fn(changes)
						}

						changes = {}
					}
				}

				if (timeUntilPopulate <= 0) {
					current.promise = new Promise((resolve, reject) => {
						// The body settles the promise and keeps running; a throw must still reject it.
						const run = async () => {
							const removedSet = new Set(next.list)
							let cursor: Cursor = ""

							while (true) {
								let page: [number[], Cursor] | null = null

								for (let i = 0; i < 3; i++) {
									try {
										page = await this.request(next, true, cursor)
										break
									} catch (ex) {
										console.error(ex)
										await delay(2e3)
									}
								}

								if (!page) {
									next.currentOperation = null
									resolve(false)
									break
								}

								const [newItems, newCursor] = page

								for (const id of newItems) {
									removedSet.delete(id)

									next.list.add(id)
									this.markAsset(next, id, true, changes)
								}

								if (!newCursor) {
									break
								}
								cursor = newCursor
								pushChanges()
							}

							for (const id of removedSet) {
								this.markAsset(next, id, false, changes)
							}

							next.currentOperation = null
							next.lastPopulate = Date.now()
							next.lastUpdate = Date.now() // Populate also works as an update
							this.markDirty()

							pushChanges()
							resolve(true)
						}

						run().catch(reject)
					})
				} else {
					current.promise = new Promise((resolve, reject) => {
						// The body settles the promise and keeps running; a throw must still reject it.
						const run = async () => {
							try {
								const [newItems] = await this.request(next, false)

								for (const id of newItems) {
									next.list.add(id)
									this.markAsset(next, id, true, changes)
								}
							} catch (ex) {
								console.error(ex)
								next.currentOperation = null
								resolve(false)
								return
							}

							next.currentOperation = null
							next.lastUpdate = Date.now()
							this.markDirty()

							pushChanges()
							resolve(true)
						}

						run().catch(reject)
					})
				}
			}

			if (onchange) {
				operation.onchange.push(onchange)
			}
			promises.push(operation.promise)
		}

		return Promise.all(promises)
	},

	init() {
		if (this.initialized) {
			return
		}

		this.initialized = true
		this.resetData()

		try {
			const savedCache = btrLocalStorage.getItem<SavedCache>("ownerAssetCache")

			if (savedCache) {
				if (savedCache.types) {
					for (const [type, next] of Object.entries(this.data.types)) {
						const savedNext = savedCache.types[type]
						if (!savedNext) {
							continue
						}

						const { list, ...rest } = savedNext
						Object.assign(next, rest)

						if (Array.isArray(list)) {
							next.list = new Set(list.filter(isId))
						}

						for (const id of next.list) {
							this.markAsset(next, id, true)
						}
					}

					delete savedCache.types
				}

				Object.assign(this.data, savedCache)
			}
		} catch (ex) {
			console.error(ex)
		}

		return this
	},
}

const sendChanges = (changes: Record<string, boolean>) => injectScript.send("updateOwnedAssets", changes)

const update = () => OwnerAssetCache.update(sendChanges)

// A full recheck finds items gone as well as new, which a normal update does every 5 min.
const recheck = () => {
	for (const next of Object.values(OwnerAssetCache.data.types)) {
		next.lastPopulate = 0
	}

	void update()
}

let watchingChanges = false

const answerBatch = (assetIds: number[]) => {
	OwnerAssetCache.init()

	const initData: Record<string, boolean> = {}

	for (const assetId of assetIds) {
		if (OwnerAssetCache.assetMap[assetId]) {
			initData[assetId] = true
		}
	}

	sendChanges(initData)

	void storage.get("assetOwnershipChangedAt").then(({ assetOwnershipChangedAt }) => {
		const changedAt = assetOwnershipChangedAt ?? 0
		const types = Object.values(OwnerAssetCache.data.types)

		if (types.some((next) => (next.lastPopulate ?? 0) < changedAt)) {
			recheck()
		} else {
			void update()
		}
	})

	if (!watchingChanges) {
		watchingChanges = true
		storage.onChanged("assetOwnershipChangedAt", recheck)
	}
}

let listening = false

// The page world asks per card as React draws them; one tick's asks are answered together.
const listenForCards = () => {
	if (listening) {
		return
	}

	listening = true
	let pending: number[] | null = null

	injectScript.listen("checkOwnedAsset", (assetId) => {
		if (!isId(assetId)) {
			return
		}

		if (!pending) {
			const batch: number[] = (pending = [])

			setImmediate(() => {
				pending = null
				answerBatch(batch)
			})
		}

		pending.push(assetId)
	})
}

/** A checkmark on Marketplace cards of items you own, from a cache of your inventory. */
export const catalogOwnedAssetsFeature = defineFeature({
	id: "catalogOwnedAssets",
	pages: "catalog",
	// The page world's hook stays on the cards once installed.
	live: false,
	page: { name: "showOwnedAssets", eager: true },
	run: listenForCards,
})
