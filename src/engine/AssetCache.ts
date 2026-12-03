import { loadOptionalFeature } from "@/engine/loadFeature"
import { assert, bufferToString, delay, must } from "@/util"
import { dropFile, forgetAsset, lookUpAsset, readFile, storeFile } from "@/engine/AssetLookup"
import { locateAsset } from "@/api/background"
import { isRecord, num, str } from "@/api/check"
import { isApiError } from "@/api/request"
import { fetchFile } from "@/api/files"
import type { RBXInstance } from "@/engine/Parser/ModelParser"

type AssetLoaderRequest = string | number | Record<string, unknown> | URLSearchParams

type AssetLoaderCallback<T> = (value: T | null) => void

/** Not any, so a callback in the third position can't satisfy the params slot. */
export interface AssetLoadParams {
	format?: string | undefined
	cache?: boolean | undefined
	async?: boolean | undefined
	browserAssetRequest?: boolean | undefined
	onProgress?: ((progress: number) => void) | false | null | undefined
}

export interface AssetRequest {
	strict: boolean
	request: AssetLoaderRequest
	params: AssetLoadParams | null | undefined
	cacheKey: string
	urlParams?: string
	location?: string | undefined
	assetTypeId?: number | undefined
	/** A plain id (and version) lookup, which can be forgotten and asked again. */
	lookedUp?: { id: number; version: number }
}

type ResolvePromise = Promise<AssetRequest> & { assetRequest: AssetRequest }

/** strict and params are both optional and sorted out at runtime, hence the overloads. */
interface AssetLoader<T> {
	(request: AssetLoaderRequest, cb?: AssetLoaderCallback<T>): Promise<T | null>
	(request: AssetLoaderRequest, params: AssetLoadParams, cb?: AssetLoaderCallback<T>): Promise<T | null>
	(strict: boolean, request: AssetLoaderRequest, cb?: AssetLoaderCallback<T>): Promise<T | null>
	(
		strict: boolean,
		request: AssetLoaderRequest,
		params: AssetLoadParams,
		cb?: AssetLoaderCallback<T>,
	): Promise<T | null>
}

/** Roblox has no file for it: deleted, moderated or never approved. */
class AssetUnavailableError extends Error {
	override name = "AssetUnavailableError"
}

/** Codes Roblox answers for a file it won't give anyone; a 429 or 5xx is worth another try. */
const GONE_CODES = new Set([403, 404])

const isGone = (json: unknown): boolean => {
	if (isRecord(json) && json["gone"] === true) {
		return true
	}

	const errors = isRecord(json) ? json["errors"] : null
	return (
		Array.isArray(errors) &&
		errors.length > 0 &&
		errors.every((error) => isRecord(error) && GONE_CODES.has(Number(error["code"])))
	)
}

// Waits before each new try at a whole load, lookup included.
const RETRY_DELAYS = [1500, 4000, 8000]

/** Retries a dropped connection, 429 or 5xx twice. */
const fetchWithRetry = async (url: string) => {
	for (let attempt = 0; ; attempt++) {
		const res = await fetchFile(url).catch((err: unknown) => {
			if (attempt >= 2) {
				throw err
			}

			return null
		})

		if (res && (res.ok || attempt >= 2 || (res.status !== 429 && res.status < 500))) {
			return res
		}

		await delay(400 * 3 ** attempt)
	}
}

/** A loader's arguments: [strict], request, [params], [callback]. */
const loaderArgs = <T>(args: unknown[]) => {
	const strict = typeof args[0] === "boolean" ? args[0] : false
	const [request, second, third] = typeof args[0] === "boolean" ? args.slice(1) : args
	const takesParams = typeof second !== "function"

	return {
		strict,
		request: request as AssetLoaderRequest,
		params: takesParams ? (second as AssetLoadParams | null | undefined) : null,
		cb: (takesParams ? third : second) as AssetLoaderCallback<T> | undefined,
	}
}

/** rbxasset:// paths name files the Roblox client ships with. */
const isClientUrl = (url: string) => /^rbxasset:\/\/[^/\\]/i.test(url.trim())

const findSequence = (array: RBXInstance[]): RBXInstance | null => {
	for (const inst of array) {
		if (inst["ClassName"] === "KeyframeSequence" || inst["ClassName"] === "CurveAnimation") {
			return inst
		}

		const sequence = findSequence(inst.Children)
		if (sequence) {
			return sequence
		}
	}

	return null
}

export const AssetCache = (() => {
	const resolveCache: Record<string, ResolvePromise> = {}
	const cdnCache: Record<string, Promise<ArrayBuffer>> = {}

	function resolveAssetUrlParams(request: string, strict = false) {
		let url = request.trim()

		if (url.startsWith("rbxassetid://")) {
			url = `https://www.roblox.com/asset/?id=${url.slice(13)}`
		} else if (url.startsWith("rbxhttp://")) {
			url = `https://www.roblox.com/${url.slice(10)}`
		}

		let urlParams: URLSearchParams | undefined
		let urlInfo

		try {
			urlInfo = new URL(url)
		} catch {}

		if (!urlInfo) {
			throw new TypeError(`Invalid request '${request}'`)
		}

		if (!/^https?:$/.test(urlInfo.protocol)) {
			throw new TypeError(`Invalid request '${request}'`)
		}

		if (urlInfo.hostname.startsWith("assetdelivery.")) {
			if (/^\/+v1\/+asset\/*$/i.test(urlInfo.pathname)) {
				urlParams = urlInfo.searchParams
			}
		} else {
			if (/^\/+asset\/*$/i.test(urlInfo.pathname)) {
				urlParams = urlInfo.searchParams
			}
		}

		if (!urlParams) {
			throw new TypeError(`Invalid request '${request}'`)
		}

		if (strict && urlParams.get("hash")) {
			throw new TypeError(`Invalid request '${request}': hash does not work in strict mode`)
		}

		return urlParams
	}

	function resolveAsset(request: AssetLoaderRequest, params?: AssetLoadParams | null): ResolvePromise
	function resolveAsset(
		strict: boolean,
		request: AssetLoaderRequest,
		params?: AssetLoadParams | null,
	): ResolvePromise
	function resolveAsset(...args: unknown[]): ResolvePromise {
		const strict = typeof args[0] === "boolean" ? args[0] : false
		const [request, rawParams] = (typeof args[0] === "boolean" ? args.slice(1) : args) as [
			AssetLoaderRequest,
			AssetLoadParams | null | undefined,
		]
		const params = rawParams

		let urlParams: URLSearchParams | undefined

		if (!strict && Number.isSafeInteger(Number(request))) {
			urlParams = new URLSearchParams({ id: String(request) })
		} else if (!strict && request instanceof Object) {
			urlParams = new URLSearchParams(request as Record<string, string>)
		} else if (typeof request === "string") {
			urlParams = resolveAssetUrlParams(request, strict)
		}

		assert(urlParams, `Invalid request ${String(request)}`)
		let cacheKey = urlParams.toString()

		if (params?.format) {
			cacheKey += "@f:" + params.format
		}
		if (params?.browserAssetRequest) {
			cacheKey += "@bar"
		}

		let resolvePromise = resolveCache[cacheKey]

		if (!resolvePromise) {
			const assetRequest: AssetRequest = {
				strict,
				request,
				params,
				cacheKey,
				urlParams: urlParams.toString(),
			}

			const id = Number(urlParams.get("id"))
			const version = Number(urlParams.get("version") ?? 0)
			const plain =
				Number.isSafeInteger(id) &&
				Number.isSafeInteger(version) &&
				// Firefox content scripts get a keys() iterator that can't be spread.
				urlParams
					.toString()
					.split("&")
					.every((pair) => /^(id|version)=/.test(pair)) &&
				!params?.format &&
				!params?.browserAssetRequest

			if (plain) {
				assetRequest.lookedUp = { id, version }
			}

			const lookup: Promise<unknown> = plain
				? lookUpAsset(id, version || undefined)
				: locateAsset({
						query: urlParams.toString(),
						format: params?.format,
						browserAssetRequest: params?.browserAssetRequest,
					}).catch((err: unknown) => {
						throw isApiError(err) && GONE_CODES.has(err.status)
							? new AssetUnavailableError(
									`Unable to download asset "${JSON.stringify(assetRequest)}"`,
								)
							: err
					})

			const resolving = lookup.then((json: unknown) => {
				const locations = isRecord(json) ? json["locations"] : null

				if (!Array.isArray(locations) || !locations.length) {
					const message = `Unable to download asset "${JSON.stringify(assetRequest)}"`
					throw isGone(json) ? new AssetUnavailableError(message) : new Error(message)
				}

				const first: unknown = locations[0]
				assetRequest.location = isRecord(first) ? (str(first["location"]) ?? undefined) : undefined
				assetRequest.assetTypeId = isRecord(json)
					? (num(json["assetTypeId"]) ?? undefined)
					: undefined

				return assetRequest
			})

			const attached = Object.assign(resolving, { assetRequest })
			resolvePromise = attached

			if (params?.cache !== false) {
				resolveCache[cacheKey] = attached

				// Only successes are kept: a rate limited lookup comes back with no locations.
				attached.catch(() => {
					if (resolveCache[cacheKey] === attached) {
						delete resolveCache[cacheKey]
					}
				})
			}
		}

		return resolvePromise
	}

	function loadDirect(cdnUrl: string, params?: AssetLoadParams | null): Promise<ArrayBuffer> {
		const known = cdnCache[cdnUrl]

		if (known) {
			return known
		}

		const cdnPromise = readFile(cdnUrl).then(
			(kept) =>
				kept ??
				fetchWithRetry(cdnUrl)
					.then((res) => {
						if (!res.ok) {
							throw new Error(`Failed to download asset '${cdnUrl}'`)
						}

						return res.arrayBuffer()
					})
					.then((buffer) => {
						void storeFile(cdnUrl, buffer)
						return buffer
					}),
		)

		if (params?.cache !== false) {
			cdnCache[cdnUrl] = cdnPromise

			cdnPromise.catch(() => {
				if (cdnCache[cdnUrl] === cdnPromise) {
					delete cdnCache[cdnUrl]
				}
			})
		}

		return cdnPromise
	}

	/** Loaders resolve null on any failure, a dead asset or a parser that throws. */
	function createMethod<T>(
		constructor: (buffer: ArrayBuffer, request: AssetRequest) => T | PromiseLike<T>,
	): AssetLoader<T> {
		const methodCache: Record<string, Promise<T | null>> = {}

		/** A file of Roblox's client, or its published copy when the client's CDN can't be reached. */
		const loadClient = (request: string, params: AssetLoadParams | null | undefined) => {
			const cacheKey = request.trim().toLowerCase().replaceAll("\\", "/")
			let loading = methodCache[cacheKey]

			if (!loading) {
				loading = import("@/engine/ClientContent")
					.then(async ({ loadClientFile, clientCopy }) => {
						const buffer = await loadClientFile(request)

						if (buffer) {
							return constructor(buffer, { strict: true, request, params, cacheKey })
						}

						const copy = clientCopy(request)
						return copy ? method(true, copy, params ?? {}) : null
					})
					.catch((err: unknown) => {
						console.warn(err)
						return null
					})

				methodCache[cacheKey] = loading
			}

			return loading
		}

		const method = ((...args: unknown[]): Promise<T | null> => {
			const { strict, request, params, cb } = loaderArgs<T>(args)

			if (typeof request === "string" && isClientUrl(request)) {
				const loading = loadClient(request, params)

				if (typeof cb === "function") {
					void loading.then(cb)
				}

				return loading
			}

			let resolvePromise: ResolvePromise

			if (
				!strict &&
				typeof request === "string" &&
				/^https?:\/\/[^/]+\.rbxcdn\.com\/*[0-9a-fA-F]{32}/i.test(request)
			) {
				const assetRequest: AssetRequest = {
					strict,
					request,
					params,
					cacheKey: request,
					location: request,
				}

				resolvePromise = Object.assign(Promise.resolve(assetRequest), { assetRequest })
			} else {
				resolvePromise = resolveAsset(strict, request, params)
			}

			const cacheKey = resolvePromise.assetRequest.cacheKey
			let methodPromise = methodCache[cacheKey]

			if (!methodPromise) {
				const load = (assetRequest: AssetRequest): Promise<T> => {
					assert(assetRequest.location, "resolved asset has no location")

					return loadDirect(assetRequest.location, params).then((buffer: ArrayBuffer) =>
						constructor(buffer, assetRequest),
					)
				}

				const attempt = (resolving: Promise<AssetRequest>) =>
					resolving.then((assetRequest: AssetRequest) =>
						load(assetRequest).catch((err: unknown) => {
							const lookedUp = assetRequest.lookedUp

							// A kept file that does not load is dropped, so a fresh download gets its chance.
							if (assetRequest.location) {
								void dropFile(assetRequest.location)
							}

							if (!lookedUp) {
								throw err
							}

							// A remembered link can stop working early, so look it up afresh once.
							forgetAsset(lookedUp.id, lookedUp.version || undefined)
							delete resolveCache[assetRequest.cacheKey]

							return resolveAsset(strict, request, params).then(load)
						}),
					)

				// Most failures are a busy moment, so a few spaced tries come before giving up.
				const retrying = (tries: number, resolving: Promise<AssetRequest>): Promise<T> =>
					attempt(resolving).catch(async (err: unknown) => {
						const wait = RETRY_DELAYS[tries]

						// Trying again can't bring back a file Roblox doesn't have.
						if (wait === undefined || err instanceof AssetUnavailableError) {
							throw err
						}

						await delay(wait)
						return retrying(tries + 1, resolveAsset(strict, request, params))
					})

				const loading: Promise<T | null> = retrying(0, resolvePromise).catch((err: unknown) => {
					// Deleted and moderated items are expected, not errors worth logging.
					if (err instanceof AssetUnavailableError) {
						console.warn(err.message)
					} else {
						console.error(err)
					}

					// Not cached: a failure is as likely a rate limit or dropped connection as a bad asset.
					if (methodCache[cacheKey] === loading) {
						delete methodCache[cacheKey]
					}

					return null
				})
				methodPromise = loading

				if (params?.cache !== false) {
					methodCache[cacheKey] = loading
				}
			}

			if (typeof cb === "function") {
				void methodPromise.then(cb)
			}

			return methodPromise
		}) as AssetLoader<T>

		return method
	}

	return {
		resolveAsset,
		loadDirect,

		loadAnimation: createMethod(async (buffer: ArrayBuffer, assetRequest: AssetRequest) => {
			const { RBXAnimationParser, RBXModelParser } = await loadOptionalFeature("parser")

			if (assetRequest.params?.async) {
				const state = RBXModelParser.parse(buffer, {
					async: true,
					onProgress: assetRequest.params.onProgress || null,
				})

				return must(state.promise, "parser promise").then(() =>
					RBXAnimationParser.parse(must(findSequence(state.result), "animation sequence")),
				)
			}

			return RBXAnimationParser.parse(
				must(findSequence(RBXModelParser.parse(buffer).result), "animation sequence"),
			)
		}),
		loadModel: createMethod(async (buffer: ArrayBuffer, assetRequest: AssetRequest) => {
			const { RBXModelParser } = await loadOptionalFeature("parser")

			if (assetRequest.params?.async) {
				const state = RBXModelParser.parse(buffer, {
					async: true,
					onProgress: assetRequest.params.onProgress || null,
				})

				return must(state.promise, "parser promise").then(() => state.result)
			}

			return RBXModelParser.parse(buffer).result
		}),
		loadMesh: createMethod(async (buffer: ArrayBuffer, _assetRequest: AssetRequest) => {
			const { RBXMeshParser } = await loadOptionalFeature("parser")
			return RBXMeshParser.parse(buffer)
		}),

		loadImage: createMethod(
			(buffer: ArrayBuffer, assetRequest: AssetRequest) =>
				new Promise<HTMLImageElement>((resolve, reject) => {
					const src = URL.createObjectURL(new Blob([new Uint8Array(buffer)], { type: "image/png" }))

					const image = new Image()
					image.onerror = () => reject(new Error(`invalid image ${JSON.stringify(assetRequest)}`))
					image.onload = () => resolve(image)
					image.src = src

					if (image.complete) {
						resolve(image)
					}
				}),
		),
		loadBuffer: createMethod((buffer: ArrayBuffer, _assetRequest: AssetRequest) => buffer),
		loadText: createMethod((buffer: ArrayBuffer, _assetRequest: AssetRequest) => bufferToString(buffer)),

		getHashUrl(hash: string, prefix = "c") {
			let code = 31

			for (let n = 0; n < hash.length; n++) {
				code ^= hash.charCodeAt(n)
			}

			return `https://${prefix}${code % 8}.rbxcdn.com/${hash}`
		},
		toAssetUrl(id: number) {
			return `https://assetdelivery.roblox.com/v1/asset/?id=${id}`
		},
		isClientUrl,
		isValidAssetUrl(url: string) {
			if (isClientUrl(url)) {
				return true
			}

			try {
				return (resolveAssetUrlParams(url, true), true)
			} catch {}

			return false
		},
		getAssetIdFromUrl(url: string) {
			try {
				return resolveAssetUrlParams(url, true).get("id") ?? null
			} catch {}

			return null
		},
	}
})()

// Dev only handle, so lookups can be tried from the bridge.
if (__DEV__) {
	Object.assign(globalThis, { __btrAssetCache: AssetCache })
}
