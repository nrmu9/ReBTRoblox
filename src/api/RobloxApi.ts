import type {
	AssetId,
	BadgeId,
	BundleId,
	GamePassId,
	CollectionItemType,
	OutfitId,
	UniverseId,
	UrlParams,
	UserId,
	VoiceSettingsResponse,
} from "@/api/types"
import { api, isApiError, orNull } from "@/api"
import { isRecord } from "@/api/check"
import { CSRF } from "@/api/csrf"
import { robloxFetch, type Method } from "@/api/request"
import { backgroundScript, contentScript } from "@/platform/messaging"
import { IS_BACKGROUND_PAGE, IS_CHROME } from "@/platform/env"

const wrapArgs = async (args: unknown): Promise<unknown> => {
	// Chrome messages carry only JSON-able data.
	const valuePromises = new Map<object, Promise<unknown>>()

	// oxlint-disable-next-line eslint/require-await -- async so the TypeError below rejects, as callers chain .then
	const wrapValue = async (value: unknown): Promise<unknown> => {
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
					let newObject: Record<string, unknown> | undefined

					for (const [key, oldValue] of Object.entries(value)) {
						promises.push(
							wrapValue(oldValue).then((newValue) => {
								if (newValue !== oldValue) {
									// Cloned on the first change; Object.entries gives string keys for arrays too.
									const target = (newObject ??= (
										Array.isArray(value) ? [...(value as unknown[])] : { ...value }
									) as Record<string, unknown>)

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
	const didCheck = new Set<object>()

	const unwrapValue = async (value: unknown): Promise<unknown> => {
		if (typeof value === "object" && value !== null) {
			const record = value as Record<string, unknown>

			if (record["__btrType"] === "URLSearchParams") {
				return new URLSearchParams(record["body"] as string)
			}

			if (!didCheck.has(value)) {
				didCheck.add(value)

				for (const [key, oldValue] of Object.entries(record)) {
					const newValue = await unwrapValue(oldValue)

					if (oldValue !== newValue) {
						record[key] = newValue
					}
				}
			}
		}

		return value
	}

	return await unwrapValue(args)
}

/** Keyed by the first argument, as an object key would be. */
const cacheResult = <A extends [unknown, ...unknown[]], R>(duration: number, fn: (...args: A) => R) => {
	const cache = new Map<string, { expires: number; result: R }>()

	const cachedFn = (...args: A): R => {
		const key = String(args[0])
		const cached = cache.get(key)

		if (cached && Date.now() < cached.expires) {
			return cached.result
		}

		const result = fn(...args)
		cache.set(key, { expires: Date.now() + duration, result })

		return result
	}

	cachedFn.uncached = fn

	return cachedFn
}

/** Background-only call, sent by name so load order on either side doesn't matter. */
const backgroundCall = <F extends (...args: never[]) => unknown>(
	name: string,
	callback: F,
): ((...args: Parameters<F>) => Promise<Awaited<ReturnType<F>>>) => {
	type Result = Awaited<ReturnType<F>>
	const messageId = `RobloxApi.${name}` as const

	if (IS_BACKGROUND_PAGE) {
		contentScript.listen(messageId, ({ args, xsrf }, respond) => {
			CSRF.offer(xsrf)

			void Promise.resolve()
				.then(async () => callback(...((await unwrapArgs(args)) as Parameters<F>)))
				.then(
					async (result) => respond({ success: true, result: await wrapArgs(result) }),
					(err: unknown) =>
						respond({ success: false, result: String((err as Error | null)?.message ?? err) }),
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
					void Promise.resolve(unwrapArgs(result.result)).then(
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

const xsrfFetch = (url: string, { xsrf, method, headers, body, credentials, cache }: XsrfInit = {}) =>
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

type Batch<T, A extends unknown[], R> = T[] & { args?: A; promise?: Promise<R> }

const batchable = <T, A extends unknown[], R>(limit: number, callback: (list: T[], ...args: A) => R) => {
	const batches: Batch<T, A, Awaited<R>>[] = []

	const batch = (item: T | T[], ...args: A): Promise<Awaited<R>> | undefined => {
		const list = Array.isArray(item) ? item : [item]

		const batching = batches.find((x) => {
			if (x.length + list.length > limit) {
				return false
			}

			const other = x.args

			if (!other || other.length !== args.length) {
				return false
			}

			for (let i = 0; i < args.length; i++) {
				if (args[i] !== other[i]) {
					return false
				}
			}

			return true
		})

		if (!batching) {
			const next: Batch<T, A, Awaited<R>> = [...list]

			next.args = args

			next.promise = new Promise((resolve) => {
				setTimeout(() => {
					batches.splice(batches.indexOf(next), 1)
					delete next.promise
					delete next.args
					resolve(Promise.resolve(callback(next, ...args)))
				}, 0)
			})

			batches.push(next)

			return next.promise
		}

		batching.push(...list)

		return batching.promise
	}

	return Object.assign(callback, { batch })
}

/** Roblox's JSON, unchecked: callers check the fields they read. */
const readJson = (res: Response): Promise<unknown> => res.json()

interface AssetRequestOptions {
	format?: string
	browserAssetRequest?: boolean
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
		requestAssetV2: (urlParams: UrlParams | number, params?: AssetRequestOptions): Promise<unknown> => {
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
			}).then(readJson)
		},

		requestAssetV2_bg: backgroundCall(
			"requestAssetV2",
			(urlParams: UrlParams | number, params?: AssetRequestOptions): Promise<unknown> =>
				RobloxApi.assetdelivery.requestAssetV2(urlParams, params),
		),
	},
	avatar: {
		getAvatarRules: () =>
			xsrfFetch(`https://avatar.roblox.com/v1/avatar-rules`, {
				credentials: "include",
			}).then(readJson),

		getOutfitDetails: (outfitId: OutfitId) =>
			xsrfFetch(`https://avatar.roblox.com/v3/outfits/${outfitId}/details`, {
				credentials: "include",
			}).then(readJson),

		getUserAvatar: (userId: UserId) =>
			xsrfFetch(`https://avatar.roblox.com/v2/avatar/users/${userId}/avatar`, {
				credentials: "include",
			}).then(readJson),

		getCurrentAvatar: () =>
			xsrfFetch(`https://avatar.roblox.com/v2/avatar/avatar`, {
				credentials: "include",
			}).then(readJson),
	},
	badges: {
		getBadges: (userId: UserId, sortOrder?: string, limit?: number, cursor?: string) =>
			xsrfFetch(
				`https://badges.roblox.com/v1/users/${userId}/badges?sortOrder=${sortOrder}&limit=${limit}&cursor=${cursor || ""}`,
				{
					credentials: "include",
				},
			).then(readJson),

		getBadgeDetails: cacheResult(10e3, (badgeId: BadgeId) =>
			xsrfFetch(`https://badges.roblox.com/v1/badges/${badgeId}`, {
				credentials: "include",
			}).then(readJson),
		),

		getAwardedDates: (userId: UserId, badgeIds: BadgeId[]) =>
			xsrfFetch(
				`https://badges.roblox.com/v1/users/${userId}/badges/awarded-dates?badgeIds=${badgeIds.join(",")}`,
				{
					credentials: "include",
				},
			).then(readJson),
	},
	catalog: {
		getBundleDetails: cacheResult(10e3, (bundleId: BundleId) =>
			xsrfFetch(`https://catalog.roblox.com/v1/bundles/${bundleId}/details`, {
				credentials: "include",
			}).then(readJson),
		),

		getUserBundles: (userId: UserId, urlParams?: UrlParams) =>
			xsrfFetch(
				`https://catalog.roblox.com/v1/users/${userId}/bundles?${toSearchParams(urlParams).toString()}`,
				{
					credentials: "include",
				},
			).then(readJson),

		getFavorites: (userId: UserId, assetType: number, limit = 10, cursor = "") =>
			xsrfFetch(
				`https://catalog.roblox.com/v1/favorites/users/${userId}/favorites/${assetType}/assets?limit=${limit}&cursor=${cursor}`,
				{
					credentials: "include",
				},
			).then(readJson),
	},
	develop: {
		// At most 50 at once. A read-only POST, so it works for any public place.
		getLatestVersions: (assetIds: number[]): Promise<Record<string, unknown> | null> =>
			orNull(api.assets.latestVersions({ assetIds })),
	},
	economy: {
		getAssetDetails: cacheResult(10e3, (assetId: AssetId) =>
			xsrfFetch(`https://economy.roblox.com/v2/assets/${assetId}/details`, {
				credentials: "include",
			}).then(readJson),
		),
	},
	friends: {
		getFriends: (userId: UserId) =>
			xsrfFetch(`https://friends.roblox.com/v1/users/${userId}/friends`, {
				credentials: "include",
			}).then(readJson),

		getFriendCount: cacheResult(60e3, (userId: UserId) =>
			xsrfFetch(`https://friends.roblox.com/v1/users/${userId}/friends/count`, {
				credentials: "include",
			}).then(readJson),
		),

		getFollowerCount: cacheResult(60e3, (userId: UserId) =>
			xsrfFetch(`https://friends.roblox.com/v1/users/${userId}/followers/count`, {
				credentials: "include",
			}).then(readJson),
		),

		getFollowingCount: cacheResult(60e3, (userId: UserId) =>
			xsrfFetch(`https://friends.roblox.com/v1/users/${userId}/followings/count`, {
				credentials: "include",
			}).then(readJson),
		),
	},
	gamepasses: {
		getGamepassProductInfo: cacheResult(
			10e3,
			backgroundCall("getGamepassProductInfo", (gamepassId: GamePassId) =>
				xsrfFetch(`https://apis.roblox.com/game-passes/v1/game-passes/${gamepassId}/product-info`, {
					credentials: "include",
				}).then(readJson),
			),
		),
	},
	games: {
		getFavorites: (userId: UserId, limit = 10, cursor = "") =>
			xsrfFetch(
				`https://games.roblox.com/v2/users/${userId}/favorite/games?limit=${limit}&cursor=${cursor}`,
				{
					credentials: "include",
				},
			).then(readJson),

		getUserGames: (userId: UserId, limit = 10, cursor = "") =>
			xsrfFetch(`https://games.roblox.com/v2/users/${userId}/games?limit=${limit}&cursor=${cursor}`, {
				credentials: "include",
			}).then(readJson),
	},
	groups: {
		getUserGroupRoles: (userId: UserId) =>
			xsrfFetch(`https://groups.roblox.com/v1/users/${userId}/groups/roles`, {
				credentials: "include",
			}).then(readJson),

		/** For yourself, this is leaving the community. */
	},
	inventory: {
		canViewInventory: (userId: UserId): Promise<boolean | null> =>
			xsrfFetch(`https://inventory.roblox.com/v1/users/${userId}/can-view-inventory`, {
				credentials: "include",
			})
				.then((res) => (res.ok ? readJson(res) : null))
				.then((json) => {
					const canView = isRecord(json) ? json["canView"] : null
					return typeof canView === "boolean" ? canView : null
				})
				.catch(() => null),

		getUserInventory: (userId: UserId, urlParams?: UrlParams) =>
			xsrfFetch(
				`https://inventory.roblox.com/v2/users/${userId}/inventory?${toSearchParams(urlParams).toString()}`,
				{
					credentials: "include",
				},
			).then(readJson),

		getAssetOwners: (assetId: AssetId, limit?: number, cursor?: string) =>
			xsrfFetch(
				`https://inventory.roblox.com/v2/assets/${assetId}/owners?limit=${limit}&cursor=${cursor || ""}`,
				{
					credentials: "include",
				},
			).then(readJson),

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
	privatemessages: {
		getMessages: (pageNumber = 1, pageSize = 20, messageTab = "Inbox") =>
			xsrfFetch(
				`https://privatemessages.roblox.com/v1/messages?pageSize=${pageSize}&messageTab=${messageTab}&pageNumber=${pageNumber}`,
				{
					credentials: "include",
					cache: "no-store",
				},
			).then(readJson),

		getUnreadCount: () =>
			xsrfFetch(`https://privatemessages.roblox.com/v1/messages/unread/count`, {
				credentials: "include",
				cache: "no-store",
			}).then(readJson),
	},
	thumbnails: {
		getGameThumbnails: batchable(
			100,
			(gameIds: UniverseId[], size = "768x432", countPerUniverse = 1, defaults = true) =>
				xsrfFetch(
					`https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${gameIds.join(",")}&size=${size}&countPerUniverse=${countPerUniverse}&defaults=${defaults}&format=Png`,
					{
						credentials: "include",
					},
				).then(readJson),
		),
	},
	userProfiles: {},
	voice: {
		getSettings: (): Promise<VoiceSettingsResponse> =>
			xsrfFetch(`https://voice.roblox.com/v1/settings`, {
				credentials: "include",
			})
				.then(readJson)
				.then((json) => {
					if (!isRecord(json)) {
						throw new TypeError("voice settings: not an object")
					}

					return json as unknown as VoiceSettingsResponse
				}),
	},
	toolboxService: {
		getFavorites: (userId: UserId, assetTypeId: number, limit = 10, cursor = "") =>
			xsrfFetch(
				`https://apis.roblox.com/toolbox-service/v1/favorites/user/${userId}/${assetTypeId}?limit=${limit}&cursor=${cursor}`,
				{
					credentials: "include",
				},
			).then(readJson),
	},
	www: {},
}
