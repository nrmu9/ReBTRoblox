import { nextMicrotask } from "@/dom/util"
import { storage } from "@/platform/extensionStorage"
import { defineFeature } from "@/runtime/define"
import { injectScript } from "@/platform/messaging"
import { pageEvent } from "@/platform/pageEvents"
import { asId } from "@/api/check"
import { btrLocalStorage } from "@/platform/localStorage"
import { loggedInUser } from "@/runtime/user"
import { delay } from "@/util"
import { api } from "@/api"
import { MINUTE, SECOND } from "@/util/time"
import { toUserId, type UserId } from "@/api/ids"

type Changes = Record<string, boolean>

interface Operation {
	onchange: Array<(changes: Changes) => void>
	promise: Promise<boolean> | null
}

/** One kind of item. Only list and lastPopulate are saved. The rest is non-enumerable. */
interface TypeData {
	list: Set<number>
	lastPopulate: number
	type: string
	lastUpdate: number
	currentOperation: Operation | null
}

interface CacheData {
	lastUserId: UserId | null
	types: Record<string, TypeData>
}

/** Bundles use one cursor. Assets use one per batch of types. Null once done. */
type Cursor = string | string[] | null

const POPULATE_EVERY = 5 * MINUTE
const UPDATE_EVERY = 5 * SECOND
const RETRY_AFTER = MINUTE

const OwnerAssetCache = {
	markedDirty: false,
	assetTypes: ["bundles", "assets"],
	requestedAssetTypes: [
		// Split into batches because one request with a big cursor hit the max URL length.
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
		[
			"EyebrowAccessory",
			"EyelashAccessory",
			"DynamicHead",
			"MoodAnimation",
			"FaceMakeup",
			"LipMakeup",
			"EyeMakeup",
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
			// The rest of TypeData is defined below as non-enumerable so it isn't saved.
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
				const types = Object.entries(this.data.types).map(
					([type, { list, lastPopulate }]): [string, { list: number[]; lastPopulate: number }] => [
						type,
						{ list: [...list], lastPopulate },
					],
				)

				btrLocalStorage.setItem("ownerAssetCache", {
					lastUserId: this.data.lastUserId,
					types: Object.fromEntries(types),
				})
			}, SECOND)
		}
	},

	async request(next: TypeData, populate = false, cursor?: Cursor): Promise<[number[], Cursor]> {
		const userId = this.data.lastUserId ?? toUserId(0)

		if (next.type === "bundles") {
			const page = await api.catalog.userBundles({
				userId,
				limit: populate ? 100 : 10,
				cursor: populate && typeof cursor === "string" ? cursor : "",
			})

			return [page.items.map((bundle) => bundle.id), page.next || null]
		}

		const newItems: number[] = []
		const nextPageCursor: string[] = []
		const cursors = Array.isArray(cursor) ? cursor : []

		for (const [index, assetTypes] of this.requestedAssetTypes.entries()) {
			if (cursor && !cursors[index]) {
				continue
			}

			const page = await api.inventory.assets({
				userId,
				assetTypes,
				limit: populate ? 100 : 10,
				cursor: populate ? cursors[index] || "" : "",
			})

			newItems.push(...page.items.map((item) => item.assetId))

			if (page.next) {
				nextPageCursor[index] = page.next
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
				const timeUntilPopulate = POPULATE_EVERY - (Date.now() - next.lastPopulate)
				const timeUntilUpdate = UPDATE_EVERY - (Date.now() - next.lastUpdate)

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
						// The body settles the promise early and keeps running. A throw must still reject it.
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
										await delay(2 * SECOND)
									}
								}

								if (!page) {
									next.currentOperation = null
									next.lastPopulate = Date.now() - POPULATE_EVERY + RETRY_AFTER
									next.lastUpdate = Date.now() + RETRY_AFTER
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
						// The body settles the promise early and keeps running. A throw must still reject it.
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
								next.lastUpdate = Date.now() + RETRY_AFTER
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
			const savedCache = btrLocalStorage.getItem("ownerAssetCache")

			if (savedCache) {
				for (const [type, next] of Object.entries(this.data.types)) {
					const savedNext = savedCache.types[type]
					if (!savedNext) {
						continue
					}

					next.lastPopulate = savedNext.lastPopulate
					next.list = new Set(savedNext.list)

					for (const id of next.list) {
						this.markAsset(next, id, true)
					}
				}

				this.data.lastUserId = savedCache.lastUserId
			}
		} catch (ex) {
			console.error(ex)
		}

		return this
	},
}

const sendChanges = (changes: Record<string, boolean>) => injectScript.send("updateOwnedAssets", changes)

const update = () => OwnerAssetCache.update(sendChanges)

// A full recheck finds removed items as well as new ones. It normally runs every 5 minutes.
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

const checkOwnedAssetEvent = pageEvent("checkOwnedAsset", asId)

// The page world asks per card as React draws them. Asks in one tick are answered together.
const listenForCards = () => {
	if (listening) {
		return
	}

	listening = true
	let pending: number[] | null = null

	injectScript.listen(checkOwnedAssetEvent, (assetId) => {
		if (!pending) {
			const batch: number[] = (pending = [])

			nextMicrotask(() => {
				pending = null
				answerBatch(batch)
			})
		}

		pending.push(assetId)
	})
}

/** Marks owned items on Marketplace cards from a cache of the user's inventory. */
export const catalogOwnedAssetsFeature = defineFeature({
	id: "catalogOwnedAssets",
	pages: "catalog",
	// The page world's hook stays on the cards once installed.
	live: false,
	page: { name: "showOwnedAssets", eager: true },
	run: listenForCards,
})
