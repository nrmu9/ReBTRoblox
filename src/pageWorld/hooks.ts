import type { ApplyTrap, PageFn } from "@/pageWorld/types"

export const util = {
	ready(fn: () => void) {
		if (document.readyState === "loading") {
			document.addEventListener("DOMContentLoaded", fn, { once: true })
		} else {
			void Promise.resolve().then(fn)
		}
	},

	assert(bool: boolean, message?: string) {
		if (!bool) {
			throw new Error(message)
		}
		return bool
	},
}

/** Calls back with obj[key] now if it's set, else the first time the page sets it. */
export const onSet = <T = unknown>(obj: object, key: string, callback: (value: T) => void): void => {
	const holder = obj as Record<string, T>
	const now = holder[key]

	if (now) {
		return callback(now)
	}

	let descriptor: PropertyDescriptor | undefined
	try {
		descriptor = Object.getOwnPropertyDescriptor(obj, key)
	} catch (ex) {}

	Object.defineProperty(obj, key, {
		enumerable: false,
		configurable: true,
		set(v: T) {
			delete holder[key]
			try {
				// Throws for undefined, the usual case, as before: the plain property then stays.
				Object.defineProperty(obj, key, descriptor as PropertyDescriptor)
			} catch (ex) {}
			holder[key] = v
			callback(v)
		},
	})
}

/** A proxy of fn that runs apply instead; with a key, replaces obj[key] with it. */
export function hijackFunction<F extends object>(fn: F, apply: ApplyTrap): F
export function hijackFunction(obj: object, key: PropertyKey, apply: ApplyTrap): PageFn
export function hijackFunction(...args: [object, ApplyTrap] | [object, PropertyKey, ApplyTrap]) {
	if (args.length === 2) {
		return new Proxy(args[0], { apply: args[1] })
	}

	const [obj, key, apply] = args
	const holder = obj as Record<PropertyKey, PageFn>

	return (holder[key] = new Proxy(holder[key] as PageFn, { apply }))
}

export interface PageRequest {
	method: string
	url: string
	/** Set for XMLHttpRequest sends; fetch keeps its own fields alongside. */
	body?: unknown
	onRequest: ((request: PageRequest) => void)[]
	onResponse: ((json: unknown, request: PageRequest) => void)[]
}

const xhrTransforms: ((request: PageRequest) => void)[] = []

const runResponse = (request: PageRequest, json: unknown) => {
	for (const fn of request.onResponse) {
		try {
			fn(json, request)
		} catch (ex) {
			console.error(ex)
		}
	}
}

const runRequest = (fns: readonly ((request: PageRequest) => void)[], request: PageRequest) => {
	for (const fn of fns) {
		try {
			fn(request)
		} catch (ex) {
			console.error(ex)
		}
	}
}

const hijackResponse = (request: PageRequest, res: Response): Response => {
	if (!request.onResponse.length) {
		return res
	}

	hijackFunction(res, "clone", (target, thisArg, args) => {
		return hijackResponse(request, target.apply(thisArg, args) as Response)
	})

	hijackFunction(res, "json", (target, thisArg, args) => {
		const promise = target.apply(thisArg, args) as Promise<unknown>

		return promise.then((json) => {
			runResponse(request, json)
			return json
		})
	})

	hijackFunction(res, "text", (target, thisArg, args) => {
		const promise = target.apply(thisArg, args) as Promise<string>

		return promise.then((text) => {
			try {
				const json: unknown = JSON.parse(text)

				runResponse(request, json)

				text = JSON.stringify(json)
			} catch (ex) {
				console.error(ex)
			}

			return text
		})
	})

	return res
}

/** RoSeal's fetch hands on a Request for every call; it goes out as it came unless a hook edits its body. */
const fetchWithRequest = async (
	send: (input: Request, init?: RequestInit) => Promise<Response>,
	input: Request,
	init: RequestInit | undefined,
): Promise<Response> => {
	const request: PageRequest = {
		method: init?.method ?? input.method,
		url: input.url,
		onRequest: [],
		onResponse: [],
	}

	runRequest(xhrTransforms, request)

	if (!request.onRequest.length) {
		return hijackResponse(request, await send(input, init))
	}

	let body: unknown

	try {
		body = init?.body ?? ((await input.clone().text()) || undefined)
	} catch {
		// Its body was read already, so sending it fails as it would have.
		return send(input, init)
	}

	request.body = body
	runRequest(request.onRequest, request)

	const sent =
		request.body === body ? send(input, init) : send(input, { ...init, body: request.body as BodyInit })

	return hijackResponse(request, await sent)
}

export const hijackXHR = (fn: (request: PageRequest) => void) => {
	xhrTransforms.push(fn)

	if (xhrTransforms.length === 1) {
		const xhrDetails = new WeakMap<XMLHttpRequest, PageRequest>()

		hijackFunction(window, "fetch", (target, thisArg, args) => {
			const [url, params] = args as [unknown, (RequestInit & Record<string, unknown>) | undefined]

			if (typeof url === "string") {
				const request: PageRequest & Record<string, unknown> = {
					...params,
					method: params?.method || "GET",
					url: url,
					onRequest: [],
					onResponse: [],
				}

				runRequest(xhrTransforms, request)
				runRequest(request.onRequest, request)

				const init: Partial<PageRequest> & Record<string, unknown> = { ...request }

				delete init.url
				delete init.onRequest
				delete init.onResponse

				args[1] = init

				return (target.apply(thisArg, args) as Promise<Response>).then((res) =>
					hijackResponse(request, res),
				)
			}

			if (url instanceof Request) {
				return fetchWithRequest(
					(...sent) => target.apply(thisArg, sent) as Promise<Response>,
					url,
					params,
				)
			}

			return target.apply(thisArg, args)
		})

		hijackFunction(XMLHttpRequest.prototype, "open", (target, thisArg, args) => {
			const xhr = thisArg as XMLHttpRequest & Record<string, unknown>
			const method = args[0]
			const url = args[1]

			xhrDetails.delete(xhr)

			if (typeof method === "string" && typeof url === "string") {
				const request: PageRequest = {
					method: method,
					url: url,
					onRequest: [],
					onResponse: [],
				}

				for (const fn of xhrTransforms) {
					try {
						fn(request)
					} catch (ex) {
						console.error(ex)
					}
				}

				if (request.onResponse.length) {
					// Both are hooked: Angular reads response, not responseText.
					let transformed: { text: string; json: unknown } | null = null
					const descriptors: Record<string, PropertyDescriptor> = {}

					const native = (prop: string) => {
						delete xhr[prop]
						const value = xhr[prop]
						Object.defineProperty(xhr, prop, descriptors[prop] as PropertyDescriptor)
						return value
					}

					const transform = () => {
						if (transformed || xhr.readyState !== 4) {
							return transformed
						}

						let json: unknown

						try {
							json =
								xhr.responseType === "json"
									? native("response")
									: JSON.parse(native("responseText") as string)
						} catch {
							return null
						}

						// Bare values pass too, such as the favorite count.
						if (json === null) {
							return null
						}

						runResponse(request, json)

						transformed = { text: JSON.stringify(json), json }
						return transformed
					}

					const isText = () => xhr.responseType === "" || xhr.responseType === "text"

					const responseText: PropertyDescriptor = {
						configurable: true,
						get() {
							return (isText() && transform()?.text) || native("responseText")
						},
					}

					const response: PropertyDescriptor = {
						configurable: true,
						get() {
							if (isText()) {
								return transform()?.text ?? native("response")
							}

							if (xhr.responseType === "json") {
								return transform()?.json ?? native("response")
							}

							return native("response")
						},
					}

					descriptors["responseText"] = responseText
					descriptors["response"] = response

					Object.defineProperty(xhr, "responseText", responseText)
					Object.defineProperty(xhr, "response", response)
				}

				args[0] = request.method
				args[1] = request.url

				if (request.onRequest.length) {
					xhrDetails.set(xhr, request)
				}
			}

			return target.apply(xhr, args)
		})

		hijackFunction(XMLHttpRequest.prototype, "send", (target, thisArg, args) => {
			const xhr = thisArg as XMLHttpRequest
			const request = xhrDetails.get(xhr)

			if (request) {
				xhrDetails.delete(xhr)

				request.body = args[0]

				for (const fn of request.onRequest) {
					try {
						fn(request)
					} catch (ex) {
						console.error(ex)
					}
				}

				args[0] = request.body
			}

			return target.apply(xhr, args)
		})
	}
}
