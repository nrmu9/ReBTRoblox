import type {
	AssetId,
	BadgeId,
	BundleId,
	GamePassId,
	CollectionItemType,
	OutfitId,
	PlaceId,
	ThumbnailSize,
	UniverseId,
	UrlParams,
	UserId,
	VoiceSettingsResponse,
} from "@/rbx/types"
import { api, isApiError, orNull, succeeded } from "@/api"
import { games, places, presence, thumbnails, users, type ThumbType } from "@/api/cache"
import type { ThumbnailFormat, ThumbnailSize as ApiThumbnailSize } from "@/api/endpoints/thumbnails"
import type { BatchThumbnailRequest } from "@/api/endpoints/thumbnails"
import { CSRF } from "@/api/csrf"
import { robloxFetch, type Method } from "@/api/request"
import { backgroundScript, contentScript } from "@/core/messaging"
import { IS_BACKGROUND_PAGE, IS_CHROME } from "@/core/env"

const wrapArgs = async (args: unknown): Promise<unknown> => {
	// Chrome messages carry only JSON-able data.
	const valuePromises = new Map()

	const wrapValue = async (value: any): Promise<any> => {
		if (typeof value === "object" && value !== null) {
			if (value instanceof URLSearchParams) {
				return {
					__btrType: "URLSearchParams",
					body: value.toString(),
				}
			}

			if (Array.isArray(value) || value.constructor === Object) {
				if (valuePromises.has(value)) {
					return valuePromises.get(value)
				}

				const valuePromise = Promise.resolve().then(async () => {
					const promises: Promise<unknown>[] = []
					let newObject: any[] | Record<string, any> | undefined

					for (const [key, oldValue] of Object.entries(value) as [string, any][]) {
						promises.push(
							wrapValue(oldValue).then((newValue) => {
								if (newValue !== oldValue) {
									// Cloned on the first change; Object.entries gives string keys for arrays too.
									const target = (newObject ??= Array.isArray(value)
										? [...value]
										: { ...value }) as Record<string, any>

									target[key] = newValue
								}
							}),
						)
					}

					await Promise.all(promises)
					return newObject ?? value
				})

				valuePromises.set(value, valuePromise)
				return valuePromise
			}
		} else if (
			typeof value === "boolean" ||
			typeof value === "number" ||
			typeof value === "string" ||
			value === null ||
			value === undefined
		) {
			return value
		}

		throw new TypeError(`wrapArgs cannot pass a ${Object.prototype.toString.call(value)}`)
	}

	return await wrapValue(args)
}

const unwrapArgs = async (args: unknown): Promise<unknown> => {
	const didCheck = new Set()

	const unwrapValue = async (value: any): Promise<any> => {
		if (typeof value === "object" && value !== null) {
			if (value.__btrType === "URLSearchParams") {
				return new URLSearchParams(value.body)
			}

			if (!didCheck.has(value)) {
				didCheck.add(value)

				for (const [key, oldValue] of Object.entries(value) as [string, any][]) {
					const newValue = await unwrapValue(oldValue)

					if (oldValue !== newValue) {
						value[key] = newValue
					}
				}
			}
		}

		return value
	}

	return await unwrapValue(args)
}

const cacheResult = (duration: number, fn: (...args: any[]) => any) => {
	if (typeof duration === "function") {
		fn = duration
		duration = Infinity
	}

	const cache: Record<string, any> = {}

	const cachedFn = (...args: any[]) => {
		let cached = cache[args[0]]
		if (cached && Date.now() < cached.expires) {
			return cached.result
		}

		cached = cache[args[0]] = {
			expires: Date.now() + duration,
			result: fn(...args),
		}

		return cached.result
	}

	cachedFn.uncached = fn

	return cachedFn
}

/** Background-only call, sent by name so load order on either side doesn't matter. */
const backgroundCall = <F extends (...args: any[]) => unknown>(
	name: string,
	callback: F,
): ((...args: Parameters<F>) => Promise<Awaited<ReturnType<F>>>) => {
	type Result = Awaited<ReturnType<F>>
	const messageId = `RobloxApi.${name}` as const

	if (IS_BACKGROUND_PAGE) {
		contentScript.listen(messageId, ({ args, xsrf }, respond) => {
			CSRF.offer(xsrf)

			Promise.resolve()
				.then(async () => callback(...((await unwrapArgs(args)) as unknown[])))
				.then(
					async (result) => respond({ success: true, result: await wrapArgs(result) }),
					(err) => respond({ success: false, result: String(err?.message ?? err) }),
				)
		})

		return (...args) => Promise.resolve(callback(...args)) as Promise<Result>
	}

	// Awaits stay outside the Promise executor, which would swallow what they throw.
	return async (...args): Promise<Result> => {
		const wrapped = await wrapArgs(args)

		return new Promise<Result>((resolve, reject) => {
			backgroundScript.send(messageId, { args: wrapped, xsrf: CSRF.get() || null }, (result) => {
				if (result?.success) {
					Promise.resolve(unwrapArgs(result.result)).then(
						(value) => resolve(value as Result),
						reject,
					)
				} else {
					reject(result ? result.result : new Error("No answer from the background"))
				}
			})
		})
	}
}

interface XsrfInit extends RequestInit {
	xsrf?: boolean
}

export interface RemovalResult {
	ok: boolean
	status: number
	/** Seconds to wait, when the answer was a 429 that said. */
	retryAfter: number | null
}

const removalResult = (answer: Promise<unknown>): Promise<RemovalResult> =>
	answer.then(
		() => ({ ok: true, status: 200, retryAfter: null }),
		(err: unknown) => {
			if (!isApiError(err)) {
				throw err
			}
			return { ok: false, status: err.status, retryAfter: err.retryAfter }
		},
	)

/** @deprecated use a typed endpoint from `api` in "@/api" */
export const xsrfFetch = (url: string, { xsrf, method, headers, body, credentials, cache }: XsrfInit = {}) =>
	robloxFetch({
		url,
		method: method as Method | undefined,
		// Every caller passes a plain object; Firefox content code can't iterate Headers safely.
		headers: headers as Record<string, string> | undefined,
		body: body ?? undefined,
		credentials,
		cache,
		csrf: xsrf === true,
	})

const asList = <T>(ids: T | T[]): T[] => (Array.isArray(ids) ? ids : [ids])

// The old answers' shapes, over the shared caches; loosely typed, as the old ones were.
const legacyPlaces = (placeIds: PlaceId | PlaceId[]): Promise<any> => places.list(asList(placeIds))
const legacyGames = (universeIds: UniverseId | UniverseId[]) =>
	games.list(asList(universeIds)).then((data) => ({ data }))
// Roblox's own pages send "webp"; the cache keys on one spelling.
const formatOf = (format: string | undefined): ThumbnailFormat =>
	format?.toLowerCase() === "webp" ? "Webp" : format?.toLowerCase() === "jpeg" ? "Jpeg" : "Png"

const legacyThumbs = (type: ThumbType) => {
	const ask = (ids: number | (number | string)[], size: ThumbnailSize = "150x150") =>
		thumbnails
			.lookupMany(type, asList(ids).map(Number), size as ApiThumbnailSize)
			.then((data) => ({ data }))
	return Object.assign(ask, { batch: ask })
}

const batchable = (limit: number, callback: any) => {
	const batches: any[] = []

	callback.batch = (list: any, ...args: any[]) => {
		if (!Array.isArray(list)) {
			list = [list]
		}

		let batching = batches.find((x) => {
			if (x.length + list.length > limit) {
				return false
			}
			if (x.args.length !== args.length) {
				return false
			}

			for (let i = 0; i < args.length; i++) {
				if (args[i] !== x.args[i]) {
					return false
				}
			}

			return true
		})

		if (!batching) {
			const batch: any[] & { args?: any; promise?: Promise<any> } = [...list]

			batch.args = args

			batch.promise = new Promise((resolve) => {
				setTimeout(() => {
					batches.splice(batches.indexOf(batch), 1)
					delete batch.promise
					delete batch.args
					resolve(callback(batch, ...args))
				}, 0)
			})

			batches.push(batch)

			return batch.promise
		}

		batching.push(...list)

		return batching.promise
	}

	return callback
}

const toSearchParams = (params?: UrlParams): URLSearchParams => {
	if (params instanceof URLSearchParams) {
		return params
	}
	if (typeof params === "string") {
		return new URLSearchParams(params)
	}
	if (!params) {
		return new URLSearchParams()
	}

	const out = new URLSearchParams()

	for (const [key, value] of Object.entries(params)) {
		out.set(key, String(value))
	}

	return out
}

export const RobloxApi = {
	assetdelivery: {
		requestAssetV2: (urlParams: UrlParams, params?: any) => {
			// Chrome applies page CORS to content scripts, and assetdelivery blocks these headers.
			if (!IS_BACKGROUND_PAGE && (params?.browserAssetRequest || (IS_CHROME && params?.format))) {
				return RobloxApi.assetdelivery.requestAssetV2_bg(urlParams, params)
			}

			if (typeof urlParams === "string" || typeof urlParams === "number") {
				urlParams = { id: urlParams }
			}
			if (!(urlParams instanceof URLSearchParams)) {
				urlParams = toSearchParams(urlParams)
			}

			const headers: Record<string, string> = {}
			if (params?.format) {
				headers["Roblox-AssetFormat"] = params.format
			}
			if (params?.browserAssetRequest) {
				headers["Roblox-Browser-Asset-Request"] = "true"
			}

			return xsrfFetch(`https://assetdelivery.roblox.com/v2/asset/?${urlParams.toString()}`, {
				credentials: "include",
				headers: headers,
			}).then((res) => res.json())
		},

		requestAssetV2_bg: backgroundCall("requestAssetV2", (...args: any[]) =>
			(RobloxApi.assetdelivery.requestAssetV2 as any)(...args),
		),
	},
	avatar: {
		getAvatarRules: () =>
			xsrfFetch(`https://avatar.roblox.com/v1/avatar-rules`, {
				credentials: "include",
			}).then((res) => res.json()),

		getOutfitDetails: (outfitId: OutfitId) =>
			xsrfFetch(`https://avatar.roblox.com/v3/outfits/${outfitId}/details`, {
				credentials: "include",
			}).then((res) => res.json()),

		getUserAvatar: (userId: UserId) =>
			xsrfFetch(`https://avatar.roblox.com/v2/avatar/users/${userId}/avatar`, {
				credentials: "include",
			}).then((res) => res.json()),

		getCurrentAvatar: () =>
			xsrfFetch(`https://avatar.roblox.com/v2/avatar/avatar`, {
				credentials: "include",
			}).then((res) => res.json()),

		/** @deprecated use api.avatar.setBodyColors */
		setBodyColors: (bodyColor3s: Record<string, string>) =>
			orNull(api.avatar.setBodyColors({ bodyColor3s })),

		/** @deprecated use api.avatar.render */
		renderAvatar: (request: unknown) => api.avatar.render({ request }),
	},
	badges: {
		getBadges: (userId: UserId, sortOrder?: string, limit?: number, cursor?: string) =>
			xsrfFetch(
				`https://badges.roblox.com/v1/users/${userId}/badges?sortOrder=${sortOrder}&limit=${limit}&cursor=${cursor || ""}`,
				{
					credentials: "include",
				},
			).then((res) => res.json()),

		getBadgeDetails: cacheResult(10e3, (badgeId: BadgeId) =>
			xsrfFetch(`https://badges.roblox.com/v1/badges/${badgeId}`, {
				credentials: "include",
			}).then((res) => res.json()),
		),

		getAwardedDates: (userId: UserId, badgeIds: BadgeId[]) =>
			xsrfFetch(
				`https://badges.roblox.com/v1/users/${userId}/badges/awarded-dates?badgeIds=${badgeIds.join(",")}`,
				{
					credentials: "include",
				},
			).then((res) => res.json()),

		deleteBadge: (badgeId: BadgeId) => removalResult(api.inventory.deleteBadge({ badgeId })),
	},
	catalog: {
		getBundleDetails: cacheResult(10e3, (bundleId: BundleId) =>
			xsrfFetch(`https://catalog.roblox.com/v1/bundles/${bundleId}/details`, {
				credentials: "include",
			}).then((res) => res.json()),
		),

		getUserBundles: (userId: UserId, urlParams?: UrlParams) =>
			xsrfFetch(
				`https://catalog.roblox.com/v1/users/${userId}/bundles?${toSearchParams(urlParams).toString()}`,
				{
					credentials: "include",
				},
			).then((res) => res.json()),

		getFavorites: (userId: UserId, assetType: number, limit = 10, cursor = "") =>
			xsrfFetch(
				`https://catalog.roblox.com/v1/favorites/users/${userId}/favorites/${assetType}/assets?limit=${limit}&cursor=${cursor}`,
				{
					credentials: "include",
				},
			).then((res) => res.json()),
	},
	develop: {
		// At most 50 at once. A read-only POST, so it works for any public place.
		getLatestVersions: (assetIds: number[]): Promise<any> =>
			orNull(api.assets.latestVersions({ assetIds })),
	},
	economy: {
		getAssetDetails: cacheResult(10e3, (assetId: AssetId) =>
			xsrfFetch(`https://economy.roblox.com/v2/assets/${assetId}/details`, {
				credentials: "include",
			}).then((res) => res.json()),
		),
	},
	friends: {
		getFriends: (userId: UserId) =>
			xsrfFetch(`https://friends.roblox.com/v1/users/${userId}/friends`, {
				credentials: "include",
			}).then((res) => res.json()),

		getFriendCount: cacheResult(60e3, (userId: UserId) =>
			xsrfFetch(`https://friends.roblox.com/v1/users/${userId}/friends/count`, {
				credentials: "include",
			}).then((res) => res.json()),
		),

		getFollowerCount: cacheResult(60e3, (userId: UserId) =>
			xsrfFetch(`https://friends.roblox.com/v1/users/${userId}/followers/count`, {
				credentials: "include",
			}).then((res) => res.json()),
		),

		getFollowingCount: cacheResult(60e3, (userId: UserId) =>
			xsrfFetch(`https://friends.roblox.com/v1/users/${userId}/followings/count`, {
				credentials: "include",
			}).then((res) => res.json()),
		),

		/** @deprecated use api.friends.unfriend */
		unfriend: (userId: UserId): Promise<boolean> => succeeded(api.friends.unfriend({ userId })),

		/** @deprecated use api.friends.unfollow */
		unfollow: (userId: UserId): Promise<boolean> => succeeded(api.friends.unfollow({ userId })),
	},
	gamepasses: {
		getGamepassProductInfo: cacheResult(
			10e3,
			backgroundCall("getGamepassProductInfo", (gamepassId: GamePassId) =>
				xsrfFetch(`https://apis.roblox.com/game-passes/v1/game-passes/${gamepassId}/product-info`, {
					credentials: "include",
				}).then((res) => res.json()),
			),
		),
	},
	games: {
		/** @deprecated use places from "@/api/cache" */
		getPlaceDetails: Object.assign(legacyPlaces, { batch: legacyPlaces }),

		/** @deprecated use games from "@/api/cache" */
		getGameDetails: Object.assign(legacyGames, { batch: legacyGames }),

		getFavorites: (userId: UserId, limit = 10, cursor = "") =>
			xsrfFetch(
				`https://games.roblox.com/v2/users/${userId}/favorite/games?limit=${limit}&cursor=${cursor}`,
				{
					credentials: "include",
				},
			).then((res) => res.json()),

		getUserGames: (userId: UserId, limit = 10, cursor = "") =>
			xsrfFetch(`https://games.roblox.com/v2/users/${userId}/games?limit=${limit}&cursor=${cursor}`, {
				credentials: "include",
			}).then((res) => res.json()),
	},
	groups: {
		getUserGroupRoles: (userId: UserId) =>
			xsrfFetch(`https://groups.roblox.com/v1/users/${userId}/groups/roles`, {
				credentials: "include",
			}).then((res) => res.json()),

		/** For yourself, this is leaving the community. */
		/** @deprecated use api.groups.leave */
		leave: (groupId: number, userId: UserId): Promise<boolean> =>
			succeeded(api.groups.leave({ groupId, userId })),
	},
	inventory: {
		canViewInventory: (userId: UserId): Promise<boolean | null> =>
			xsrfFetch(`https://inventory.roblox.com/v1/users/${userId}/can-view-inventory`, {
				credentials: "include",
			})
				.then((res) => (res.ok ? res.json() : null))
				.then((json) => (typeof json?.canView === "boolean" ? json.canView : null))
				.catch(() => null),

		getUserInventory: (userId: UserId, urlParams?: UrlParams) =>
			xsrfFetch(
				`https://inventory.roblox.com/v2/users/${userId}/inventory?${toSearchParams(urlParams).toString()}`,
				{
					credentials: "include",
				},
			).then((res) => res.json()),

		getAssetOwners: (assetId: AssetId, limit?: number, cursor?: string) =>
			xsrfFetch(
				`https://inventory.roblox.com/v2/assets/${assetId}/owners?limit=${limit}&cursor=${cursor || ""}`,
				{
					credentials: "include",
				},
			).then((res) => res.json()),

		toggleInCollection: (itemType: CollectionItemType, assetId: AssetId, addToCollection = true) =>
			(addToCollection ? api.inventory.addToCollection : api.inventory.removeFromCollection)({
				itemType,
				id: assetId,
			}).then(
				() => ({ inCollection: addToCollection }),
				// Adding answers 7 if it's already in, removing 8 if it wasn't.
				(err: unknown) =>
					isApiError(err) && (err.code === 7 || err.code === 8)
						? { inCollection: addToCollection }
						: null,
			),
	},
	presence: {
		/** @deprecated use presence from "@/api/cache" */
		getPresence: (userIds: UserId[]) =>
			presence.list(userIds).then((userPresences) => ({ userPresences })),
	},
	privatemessages: {
		getMessages: (pageNumber = 1, pageSize = 20, messageTab = "Inbox") =>
			xsrfFetch(
				`https://privatemessages.roblox.com/v1/messages?pageSize=${pageSize}&messageTab=${messageTab}&pageNumber=${pageNumber}`,
				{
					credentials: "include",
					cache: "no-store",
				},
			).then((res) => res.json()),

		getUnreadCount: () =>
			xsrfFetch(`https://privatemessages.roblox.com/v1/messages/unread/count`, {
				credentials: "include",
				cache: "no-store",
			}).then((res) => res.json()),

		/** @deprecated use api.account.markMessagesRead */
		markAsRead: (messageIds: number[]) => api.account.markMessagesRead({ messageIds }),
	},
	thumbnails: {
		/** @deprecated use thumbnails from "@/api/cache" */
		getAvatarThumbnails: legacyThumbs("Avatar"),

		getGameThumbnails: batchable(
			100,
			(gameIds: UniverseId[], size = "768x432", countPerUniverse = 1, defaults = true) =>
				xsrfFetch(
					`https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${gameIds.join(",")}&size=${size}&countPerUniverse=${countPerUniverse}&defaults=${defaults}&format=Png`,
					{
						credentials: "include",
					},
				).then((res) => res.json()),
		),

		/** @deprecated use thumbnails from "@/api/cache" */
		getGroupIcons: legacyThumbs("GroupIcon"),

		/** @deprecated use thumbnails from "@/api/cache" */
		getBadgeIcons: legacyThumbs("BadgeIcon"),

		/** @deprecated use thumbnails from "@/api/cache" */
		getPlaceIcons: legacyThumbs("PlaceIcon"),

		/** @deprecated use thumbnails from "@/api/cache" */
		batch: async (requests: BatchThumbnailRequest[]) => {
			const data = await Promise.all(
				requests.map(async (request) => {
					const thumb = await thumbnails.lookup({
						type: request.type,
						id: request.targetId,
						size: request.size,
						format: formatOf(request.format),
						circular: request.isCircular === true,
					})
					return thumb && { ...thumb, requestId: request.requestId }
				}),
			)
			return { data: data.filter((thumb) => thumb !== null) }
		},
	},
	users: {
		/** @deprecated use users from "@/api/cache" */
		getUserDetails: (userIds: UserId[]) => users.list(userIds).then((data) => ({ data })),

		/** @deprecated use api.users.byUsernames */
		getUsersByUsernames: (usernames: string[], excludeBannedUsers = true) =>
			api.users.byUsernames({ usernames, excludeBannedUsers }).then((data) => ({ data })),
	},
	userProfiles: {
		/** @deprecated use api.profiles.details */
		getProfiles: (userIds: UserId[], fields: string[]): Promise<any> =>
			api.profiles.details({ userIds, fields }),

		/** @deprecated use api.profiles.components */
		getComponents: (userId: UserId, components: string[]): Promise<any> =>
			orNull(api.profiles.components({ userId, components })),
	},
	voice: {
		getSettings: (): Promise<VoiceSettingsResponse> =>
			xsrfFetch(`https://voice.roblox.com/v1/settings`, {
				credentials: "include",
			}).then((res) => res.json()),
	},
	toolboxService: {
		getFavorites: (userId: UserId, assetTypeId: number, limit = 10, cursor = "") =>
			xsrfFetch(
				`https://apis.roblox.com/toolbox-service/v1/favorites/user/${userId}/${assetTypeId}?limit=${limit}&cursor=${cursor}`,
				{
					credentials: "include",
				},
			).then((res) => res.json()),
	},
	www: {
		// What the Creator Store's own Delete from Inventory calls.
		deleteAssetFromInventory: (assetId: AssetId) => removalResult(api.inventory.deleteAsset({ assetId })),
	},
}
