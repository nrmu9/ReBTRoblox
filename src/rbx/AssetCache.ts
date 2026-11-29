import { loadOptionalFeature } from "@/feat/loadFeature"
import { assert, bufferToString, delay } from "@/core/util"
import { dropFile, forgetAsset, lookUpAsset, readFile, storeFile } from "@/rbx/AssetLookup"
import { RobloxApi } from "@/rbx/RobloxApi"

interface AssetRequest {
	strict?: boolean
	location?: string
	id?: number
	hash?: string
	[key: string]: any
}

type AssetLoaderRequest = string | number | Record<string, unknown> | URLSearchParams

type AssetLoaderCallback<T> = (value: T | null) => void

/** Not any, so a callback in the third position can't satisfy the params slot. */
interface AssetLoadParams {
	format?: string
	cache?: boolean
	async?: boolean
	browserAssetRequest?: boolean
	onProgress?: (...args: any[]) => void
}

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

// Waits before each new try at a whole load, lookup included.
const RETRY_DELAYS = [1500, 4000, 8000]

/** Retries a dropped connection, 429 or 5xx twice. */
const fetchWithRetry = async (url: string) => {
	for (let attempt = 0; ; attempt++) {
		const res = await fetch(url).catch((err: unknown) => {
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

export const AssetCache = (() => {
	const resolveCache: Record<string, any> = {}
	const cdnCache: Record<string, any> = {}

	function resolveAssetUrlParams(request: any, strict = false) {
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

	/** Loaders resolve null on any failure, a dead asset or a parser that throws. */
	function createMethod<T>(
		constructor: (buffer: ArrayBuffer, request: AssetRequest) => T | Promise<T>,
	): AssetLoader<Awaited<T>> {
		const methodCache: Record<string, Promise<Awaited<T> | null>> = {}

		return ((
			strict?: any,
			request?: any,
			params?: any,
			cb?: (value: Awaited<T> | null) => void,
		): Promise<Awaited<T> | null> => {
			if (typeof strict !== "boolean") {
				cb = params
				params = request
				request = strict
				strict = false
			}

			if (typeof params === "function") {
				cb = params
				params = null
			}

			let resolvePromise: Promise<AssetRequest> & { assetRequest?: AssetRequest }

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

				resolvePromise = Promise.resolve(assetRequest)
				resolvePromise.assetRequest = assetRequest
			} else {
				resolvePromise = AssetCache.resolveAsset(strict, request, params)
			}

			assert(resolvePromise.assetRequest, "resolveAsset did not attach its request")
			const cacheKey = resolvePromise.assetRequest.cacheKey
			let methodPromise = methodCache[cacheKey]

			if (!methodPromise) {
				const load = (assetRequest: AssetRequest) => {
					assert(assetRequest.location, "resolved asset has no location")

					return AssetCache.loadDirect(assetRequest.location, params).then((buffer: ArrayBuffer) =>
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

							return AssetCache.resolveAsset(strict, request, params).then(load)
						}),
					)

				// Most failures are a busy moment, so a few spaced tries come before giving up.
				const retrying = (tries: number, resolving: Promise<AssetRequest>): Promise<Awaited<T>> =>
					attempt(resolving).catch(async (err: unknown) => {
						if (tries >= RETRY_DELAYS.length) {
							throw err
						}

						await delay(RETRY_DELAYS[tries])
						return retrying(tries + 1, AssetCache.resolveAsset(strict, request, params))
					})

				methodPromise = retrying(0, resolvePromise).catch((err: unknown) => {
					console.error(err)

					// Not cached: a failure is as likely a rate limit or dropped connection as a bad asset.
					if (methodCache[cacheKey] === methodPromise) {
						delete methodCache[cacheKey]
					}

					return null
				})

				if (params?.cache !== false) {
					methodCache[cacheKey] = methodPromise
				}
			}

			if (typeof cb === "function") {
				methodPromise.then(cb)
			}

			return methodPromise
		}) as AssetLoader<Awaited<T>>
	}

	return {
		resolveAsset: (strict?: any, request?: any, params?: any) => {
			if (typeof strict !== "boolean") {
				params = request
				request = strict
				strict = false
			}

			let urlParams: URLSearchParams | undefined

			if (!strict && Number.isSafeInteger(+request)) {
				urlParams = new URLSearchParams({ id: request })
			} else if (!strict && request instanceof Object) {
				urlParams = new URLSearchParams(request)
			} else if (typeof request === "string") {
				urlParams = resolveAssetUrlParams(request, strict)
			}

			assert(urlParams, `Invalid request ${request}`)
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

				const lookup = plain
					? lookUpAsset(id, version || undefined)
					: RobloxApi.assetdelivery.requestAssetV2(urlParams, {
							format: params?.format,
							browserAssetRequest: params?.browserAssetRequest,
						})

				resolvePromise = lookup.then((json: any) => {
					if (!json?.locations?.length) {
						throw new Error(`Unable to download asset "${JSON.stringify(assetRequest)}"`)
					}

					assetRequest.location = json.locations[0].location
					assetRequest.assetTypeId = json.assetTypeId

					return assetRequest
				})

				resolvePromise.assetRequest = assetRequest

				if (params?.cache !== false) {
					resolveCache[cacheKey] = resolvePromise

					// Only successes are kept: a rate limited lookup comes back with no locations.
					const cached = resolvePromise
					cached.catch(() => {
						if (resolveCache[cacheKey] === cached) {
							delete resolveCache[cacheKey]
						}
					})
				}
			}

			return resolvePromise
		},
		loadDirect: (cdnUrl: string, params: any) => {
			if (cdnCache[cdnUrl]) {
				return cdnCache[cdnUrl]
			}

			let cdnPromise = cdnCache[cdnUrl]

			if (!cdnPromise) {
				cdnPromise = readFile(cdnUrl).then(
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

					const cached = cdnPromise
					cached.catch(() => {
						if (cdnCache[cdnUrl] === cached) {
							delete cdnCache[cdnUrl]
						}
					})
				}
			}

			return cdnPromise
		},

		loadAnimation: createMethod(async (buffer: ArrayBuffer, assetRequest: AssetRequest) => {
			const { RBXAnimationParser, RBXModelParser } = await loadOptionalFeature("parser")

			const findSequence = (array: any[]): any => {
				for (const inst of array) {
					if (inst.ClassName === "KeyframeSequence" || inst.ClassName === "CurveAnimation") {
						return inst
					}

					const sequence = findSequence(inst.Children)
					if (sequence) {
						return sequence
					}
				}

				return null
			}

			if (assetRequest.params?.async) {
				return RBXModelParser.parse(buffer, {
					async: true,
					onProgress: assetRequest.params?.onProgress,
				}).promise!.then((parser: any) => RBXAnimationParser.parse(findSequence(parser.result)))
			}

			return RBXAnimationParser.parse(findSequence(RBXModelParser.parse(buffer).result))
		}),
		loadModel: createMethod(async (buffer: ArrayBuffer, assetRequest: AssetRequest) => {
			const { RBXModelParser } = await loadOptionalFeature("parser")

			if (assetRequest.params?.async) {
				return RBXModelParser.parse(buffer, {
					async: true,
					onProgress: assetRequest.params?.onProgress,
				}).promise!.then((parser: any) => parser.result)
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
		isValidAssetUrl(url: string) {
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
	;(globalThis as any).__btrAssetCache = AssetCache
}
