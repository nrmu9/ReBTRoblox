import type { ApplyTrap, PageFn } from "@/pageWorld/types"
import { getUnknown, readUnknown } from "@/util/unknown"
import { logCaught, own, ownerOf } from "@/pageWorld/shape"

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

export const isObjectLike = (value: unknown): value is object =>
	(typeof value === "object" && value !== null) || typeof value === "function"

/** Calls back with obj[key] now if it's set, else the first time the page sets it. Only objects and functions count. */
export const onSet = (obj: object, key: string, callback: (value: object) => void): void => {
	const now = getUnknown(obj, key)

	if (isObjectLike(now)) {
		return callback(now)
	}

	let descriptor: PropertyDescriptor | undefined
	try {
		descriptor = Object.getOwnPropertyDescriptor(obj, key)
	} catch (ex) {}

	Object.defineProperty(obj, key, {
		enumerable: false,
		configurable: true,
		set(v: unknown) {
			Reflect.deleteProperty(obj, key)
			try {
				// Without a descriptor the plain property is left.
				if (descriptor) {
					Object.defineProperty(obj, key, descriptor)
				}
			} catch (ex) {}
			Reflect.set(obj, key, v)

			if (isObjectLike(v)) {
				callback(v)
			}
		},
	})
}

/** A proxy of fn that runs apply instead. With a key, replaces obj[key] with it. */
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
	/** Set for sends with an onRequest handler. */
	body?: unknown
	/** True for fetch, where the page's read waits for a promise an onResponse handler returns. */
	canWait: boolean
	/** True when another extension already set its own answer on the request. */
	answered: boolean
	/** The answer's HTTP status, 0 until it comes. */
	status: number
	onRequest: ((request: PageRequest) => void)[]
	/** Handlers that edit the answer in place. A returned promise is only waited for when canWait. */
	onResponse: ((json: unknown, request: PageRequest) => unknown)[]
	/** Handlers that only read the answer, so the page gets Roblox's own text. */
	onRead: ((json: unknown, request: PageRequest) => unknown)[]
}

type Transform = (request: PageRequest) => void

const xhrTransforms: Transform[] = []

export const newRequest = (method: string, url: string, canWait: boolean, answered = false): PageRequest => ({
	method,
	url,
	canWait,
	answered,
	status: 0,
	onRequest: [],
	onResponse: [],
	onRead: [],
})

const runEach = <A extends unknown[]>(fns: readonly ((...args: A) => unknown)[], ...args: A): unknown[] => {
	const results: unknown[] = []

	for (const fn of fns) {
		try {
			const result = fn(...args)
			results.push(
				result instanceof Promise
					? result.catch((ex: unknown) => logCaught(ex, ownerOf(fn)))
					: result,
			)
		} catch (ex) {
			logCaught(ex, ownerOf(fn))
		}
	}

	return results
}

/** Runs the transforms. The handlers each one adds are reported under its owner. */
const runTransforms = (transforms: readonly Transform[], request: PageRequest) => {
	for (const transform of transforms) {
		const lists = [request.onRequest, request.onResponse, request.onRead]
		const counts = lists.map((list) => list.length)

		runEach([transform], request)

		lists.forEach((list, i) =>
			list.slice(counts[i]).forEach((handler) => own(handler, ownerOf(transform))),
		)
	}
}

/** Runs the handlers. With canWait, the promise settles once the ones they returned do. */
const runResponse = (request: PageRequest, json: unknown): Promise<void> | undefined => {
	const waits = runEach(request.onResponse, json, request).filter(
		(result): result is Promise<void> => result instanceof Promise,
	)

	if (!request.canWait || !waits.length) {
		runEach(request.onRead, json, request)
		return undefined
	}

	return Promise.all(waits).then(() => {
		runEach(request.onRead, json, request)
	})
}

const isHooked = (request: PageRequest) => request.onResponse.length > 0 || request.onRead.length > 0

interface Answer {
	failed: boolean
	json: unknown
	/** Null when no other copy was waiting, so it's only stringified if read as text. */
	text: string | null
}

/** A response and its clones: the handlers run once, on the first read, and every copy gets the result. */
interface SharedAnswer {
	copies: number
	result: Promise<Answer> | null
}

const nativeText = (res: unknown) => Response.prototype.text.call(res)

const hijackResponse = (
	request: PageRequest,
	res: Response,
	shared: SharedAnswer = { copies: 1, result: null },
): Response => {
	if (!isHooked(request)) {
		return res
	}

	const edits = request.onResponse.length > 0
	request.status = res.status

	hijackFunction(res, "clone", (target, thisArg, args) => {
		shared.copies++
		return hijackResponse(request, target.apply(thisArg, args) as Response, shared)
	})

	const read = (thisArg: unknown): Promise<[Answer, boolean]> => {
		const own = nativeText(thisArg)
		const first = shared.result

		if (first) {
			return own.then(() => first).then((answer) => [answer, false])
		}

		const result = own.then(async (original): Promise<Answer> => {
			let json: unknown

			try {
				json = JSON.parse(original)
			} catch {
				return { failed: true, json: undefined, text: original }
			}

			await runResponse(request, json)

			// Another copy waits for this, and the page may change the object before it reads.
			const text = !edits ? original : shared.copies > 1 ? JSON.stringify(json) : null
			return { failed: false, json, text }
		})

		// A body that couldn't be read leaves the next copy to try.
		shared.result = result.catch((ex: unknown) => {
			shared.result = null
			throw ex
		})

		return result.then((answer) => [answer, true])
	}

	hijackFunction(res, "json", (_target, thisArg) =>
		read(thisArg).then(([answer, first]): unknown => {
			if (answer.failed) {
				// Throws the page's own parse error.
				return JSON.parse(answer.text ?? "")
			}

			if (first) {
				return answer.json
			}

			return JSON.parse(answer.text ?? JSON.stringify(answer.json))
		}),
	)

	hijackFunction(res, "text", (_target, thisArg) =>
		read(thisArg).then(([answer]) => answer.text ?? JSON.stringify(answer.json)),
	)

	return res
}

type Send = (...args: unknown[]) => Promise<Response>

const BODYLESS = /^(?:GET|HEAD)$/i

/** The fields of a Request that new Request(url, init) can take again. */
const initOf = (input: Request): RequestInit => ({
	headers: input.headers,
	credentials: input.credentials,
	cache: input.cache,
	redirect: input.redirect,
	referrer: input.referrer,
	referrerPolicy: input.referrerPolicy,
	integrity: input.integrity,
	keepalive: input.keepalive,
	signal: input.signal,
	...(input.mode === "navigate" ? {} : { mode: input.mode }),
})

/** RoSeal's fetch hands on a Request for every call. It goes out as it came unless a hook changes it. */
const fetchWithRequest = async (
	send: Send,
	input: Request,
	init: RequestInit | undefined,
	transforms: readonly Transform[],
): Promise<Response> => {
	const method = init?.method ?? input.method
	const request = newRequest(method, input.url, true)

	runTransforms(transforms, request)

	const moved = () => request.url !== input.url || request.method !== method

	if (!request.onRequest.length && !moved()) {
		return hijackResponse(request, await send(input, init))
	}

	let body: unknown

	try {
		body =
			init?.body ??
			(request.onRequest.length
				? (await input.clone().text()) || undefined
				: await input
						.clone()
						.arrayBuffer()
						.then((buffer) => (buffer.byteLength ? buffer : undefined)))
	} catch {
		// Its body was read already, so sending it fails as it would have.
		return send(input, init)
	}

	request.body = body
	runEach(request.onRequest, request)

	if (!moved()) {
		const sent = request.body === body ? send(input, init) : send(input, { ...init, body: request.body })

		return hijackResponse(request, await sent)
	}

	const rebuilt = new Request(request.url, {
		...initOf(input),
		...init,
		method: request.method,
		body: BODYLESS.test(request.method) ? null : ((request.body as BodyInit | undefined) ?? null),
	})

	return hijackResponse(request, await send(rebuilt))
}

/** fetch through the hooks: a string, URL or Request, with what they change applied. */
export const hookedFetch = (
	send: Send,
	args: unknown[],
	transforms: readonly Transform[] = xhrTransforms,
): Promise<Response> => {
	const input = args[0]
	const init: RequestInit | undefined = isObjectLike(args[1]) ? args[1] : undefined

	if (input instanceof Request) {
		return fetchWithRequest(send, input, init, transforms)
	}

	const url = typeof input === "string" ? input : input instanceof URL ? input.href : null

	if (url === null) {
		return send(...args)
	}

	const method = init?.method || "GET"
	const request = newRequest(method, url, true)

	runTransforms(transforms, request)

	if (!request.onRequest.length && !isHooked(request) && request.url === url && request.method === method) {
		return send(...args)
	}

	request.body = init?.body ?? undefined
	runEach(request.onRequest, request)

	const sent: Record<string, unknown> = { ...init, method: request.method }

	if (request.body === undefined) {
		delete sent["body"]
	} else {
		sent["body"] = request.body
	}

	return send(request.url, sent).then((res) => hijackResponse(request, res))
}

const FAILED = Symbol("failed")
const ANSWER_PROPS = ["response", "responseText"] as const

type AnswerProp = (typeof ANSWER_PROPS)[number]

/** Requests given an earlier answer again. onRead skips them, as it would take the answer for a new one. */
export const reused = new WeakSet<XMLHttpRequest>()

const hookXHR = () => {
	const xhrDetails = new WeakMap<XMLHttpRequest, PageRequest>()
	const opened = new WeakMap<XMLHttpRequest, PageRequest>()
	const ourGetters = new WeakSet<() => unknown>()

	const parsed = (xhr: XMLHttpRequest, read: (prop: AnswerProp) => unknown): unknown => {
		try {
			const json: unknown =
				xhr.responseType === "json" ? read("response") : JSON.parse(String(read("responseText")))

			// Bare values pass too, such as the favorite count.
			return json === null ? undefined : json
		} catch {
			return undefined
		}
	}

	// Not load: Roblox acts on the answer before it.
	const onlyRead = (xhr: XMLHttpRequest, request: PageRequest) => {
		const done = () => {
			if (xhr.readyState !== XMLHttpRequest.DONE) {
				return
			}

			xhr.removeEventListener("readystatechange", done)

			if (opened.get(xhr) !== request || reused.has(xhr)) {
				return
			}

			const json = parsed(xhr, (prop) => readUnknown(xhr, prop))

			if (json !== undefined) {
				request.status = xhr.status
				runResponse(request, json)
			}
		}

		xhr.addEventListener("readystatechange", done)
	}

	const edit = (xhr: XMLHttpRequest, request: PageRequest) => {
		// Both are hooked: Angular reads response, not responseText.
		let transformed: { json: unknown; text: string | null } | typeof FAILED | null = null
		const theirs = new Map(ANSWER_PROPS.map((prop) => [prop, Object.getOwnPropertyDescriptor(xhr, prop)]))

		const native = (prop: AnswerProp): unknown => {
			const set = theirs.get(prop)

			if (set) {
				return set.get ? set.get.call(xhr) : set.value
			}

			return getUnknown(Reflect.getPrototypeOf(xhr) ?? xhr, prop, xhr)
		}

		const transform = () => {
			if (transformed || xhr.readyState !== 4) {
				return transformed === FAILED ? null : transformed
			}

			const json = parsed(xhr, native)

			if (json === undefined) {
				transformed = FAILED
				return null
			}

			request.status = xhr.status
			void runResponse(request, json)

			transformed = { json, text: null }
			return transformed
		}

		for (const prop of ANSWER_PROPS) {
			const get = (): unknown => {
				const isText = xhr.responseType === "" || xhr.responseType === "text"
				const isJson = prop === "response" && xhr.responseType === "json"
				const answer = isText || isJson ? transform() : null

				if (!answer) {
					return native(prop)
				}

				return isText ? (answer.text ??= JSON.stringify(answer.json)) : answer.json
			}

			ourGetters.add(get)
			Object.defineProperty(xhr, prop, { configurable: true, get })
		}
	}

	hijackFunction(XMLHttpRequest.prototype, "open", (target, xhr, args) => {
		// The native open refuses anything else.
		if (!(xhr instanceof XMLHttpRequest)) {
			return target.apply(xhr, args)
		}

		const method = args[0]
		const url = args[1]

		xhrDetails.delete(xhr)
		opened.delete(xhr)

		let answered = false

		// A reused request keeps the last one's getters, and with them its answer. Another extension's stay.
		for (const prop of ANSWER_PROPS) {
			const set = Object.getOwnPropertyDescriptor(xhr, prop)

			if (set?.get && ourGetters.has(set.get)) {
				Reflect.deleteProperty(xhr, prop)
			} else if (set) {
				answered = true
			}
		}

		if (typeof method === "string" && typeof url === "string") {
			const request = newRequest(method, url, false, answered)

			runTransforms(xhrTransforms, request)

			if (request.onResponse.length) {
				edit(xhr, request)
			} else if (request.onRead.length) {
				onlyRead(xhr, request)
			}

			opened.set(xhr, request)

			args[0] = request.method
			args[1] = request.url

			if (request.onRequest.length) {
				xhrDetails.set(xhr, request)
			}
		}

		return target.apply(xhr, args)
	})

	hijackFunction(XMLHttpRequest.prototype, "send", (target, xhr, args) => {
		if (!(xhr instanceof XMLHttpRequest)) {
			return target.apply(xhr, args)
		}

		const request = xhrDetails.get(xhr)

		if (request) {
			xhrDetails.delete(xhr)

			request.body = args[0]
			runEach(request.onRequest, request)
			args[0] = request.body
		}

		return target.apply(xhr, args)
	})
}

export const hijackXHR = (fn: Transform) => {
	xhrTransforms.push(own(fn))

	if (xhrTransforms.length === 1) {
		hijackFunction(window, "fetch", (target, thisArg, args) =>
			hookedFetch((...sent) => target.apply(thisArg, sent) as Promise<Response>, args),
		)

		hookXHR()
	}
}
