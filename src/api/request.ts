import { CSRF, CSRF_HEADER, type CsrfStore } from "@/api/csrf"
import { isReadMethod, isRobloxHost, markOwn, markPaced, noteBlocked, writesBlocked } from "@/api/guard"
import { delay } from "@/util/delay"

export type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE"

export type QueryValue = string | number | boolean | null | undefined | readonly (string | number)[]
/** Arrays repeat the key (a=1&a=2); join them yourself where Roblox wants a=1,2. */
export type Query = Readonly<Record<string, QueryValue>>

/** Who sends a request that isn't a GET; set only by `callEndpoint`. */
export interface Sender {
	name: string
	write: boolean
	what: string
}

export interface RequestOptions {
	url: string
	method?: Method | undefined
	query?: Query | undefined
	/** Sent as JSON. */
	json?: unknown
	/** Sent as is, for the rare form body. */
	body?: BodyInit | undefined
	headers?: Readonly<Record<string, string>> | undefined
	signal?: AbortSignal | null | undefined
	/** Ms for the whole request; the rate limiter's answer timeout applies either way. */
	timeout?: number | undefined
	/** Extra tries for a GET that failed on the way (network, timeout, 5xx). */
	retries?: number | undefined
	/** For a caller that slows itself down: a 429 is handed back at once, with no wait, retry or notice. */
	paced?: boolean | undefined
	/** Off only for hosts that refuse the header. */
	csrf?: boolean | undefined
	credentials?: RequestCredentials | undefined
	cache?: RequestCache | undefined
	sender?: Sender | undefined
}

export type ApiErrorKind = "blocked" | "aborted" | "timeout" | "network" | "status" | "invalid"

// Roblox asks for a captcha or 2-step check by naming a challenge in these headers.
const CHALLENGE_HEADERS = ["rblx-challenge-id", "rblx-challenge-type"]

export class ApiError extends Error {
	constructor(
		readonly kind: ApiErrorKind,
		readonly url: string,
		readonly endpoint: string | null,
		readonly status = 0,
		readonly headers: Headers | null = null,
		/** The answer's body, when there was one. */
		readonly text = "",
	) {
		super(`${endpoint ?? url}: ${kind}${status ? ` ${status}` : ""}`)
		this.name = "ApiError"
	}

	/** The answer's JSON, or null. */
	get data(): unknown {
		try {
			return JSON.parse(this.text)
		} catch {
			return null
		}
	}

	/** Roblox wants a captcha or 2-step check first. */
	get challenged(): boolean {
		return (
			CHALLENGE_HEADERS.some((name) => this.headers?.get(name)) ||
			// In case the headers aren't readable here, Roblox also says so in the answer.
			(this.status === 403 && /challenge/i.test(this.text))
		)
	}

	/** Seconds to wait, when the answer said. */
	get retryAfter(): number | null {
		const seconds = Number(this.headers?.get("retry-after"))
		return Number.isFinite(seconds) && seconds > 0 ? seconds : null
	}

	/** The code of Roblox's first error, if it gave one. */
	get code(): number | null {
		const data = this.data as { errors?: { code?: unknown }[] } | null
		const code = data?.errors?.[0]?.code
		return typeof code === "number" ? code : null
	}
}

export const isApiError = (value: unknown): value is ApiError => value instanceof ApiError

/** A failed request reads as null; aborted ones too, since nobody waits for those. */
export const orNull = <T>(answer: Promise<T>): Promise<T | null> =>
	answer.catch((err: unknown) => {
		if (isApiError(err)) {
			return null
		}
		throw err
	})

/** For a write whose answer only matters as done or not. */
export const succeeded = (answer: Promise<unknown>): Promise<boolean> =>
	answer.then(
		() => true,
		(err: unknown) => {
			if (isApiError(err)) {
				return false
			}
			throw err
		},
	)

const TRANSIENT = new Set([500, 502, 503, 504])
const RETRY_GAP = 1000
const GET_RETRIES = 1

export const withQuery = (url: string, query: Query | undefined): string => {
	if (!query) {
		return url
	}

	const params = new URLSearchParams()

	for (const [key, value] of Object.entries(query)) {
		if (value === null || value === undefined) {
			continue
		}

		if (Array.isArray(value)) {
			for (const item of value) {
				params.append(key, String(item))
			}
		} else {
			params.append(key, String(value))
		}
	}

	const text = params.toString()
	return text ? `${url}${url.includes("?") ? "&" : "?"}${text}` : url
}

const hostOf = (url: string) => {
	try {
		return new URL(url, globalThis.location?.href).hostname
	} catch {
		return ""
	}
}

export interface ClientDeps {
	/** Looked up per request, so the rate limiter's wrapper and test fakes apply. */
	fetch: () => typeof fetch
	csrf: CsrfStore
	blocked: () => Promise<boolean>
	/** Ms before a GET is tried again. */
	retryGap?: number
}

export const createClient = ({ fetch: fetchNow, csrf, blocked, retryGap = RETRY_GAP }: ClientDeps) => {
	/** The answer as Roblox gave it, whatever its status; throws only when there is none. */
	const send = async (options: RequestOptions): Promise<Response> => {
		const method = options.method ?? "GET"
		const url = withQuery(options.url, options.query)
		const read = isReadMethod(method)
		const roblox = isRobloxHost(hostOf(url))
		const sender = options.sender ?? null
		const name = sender?.name ?? null

		if (!read && roblox && (sender?.write || !sender) && (await blocked())) {
			noteBlocked(name, sender?.what ?? method, url)
			throw new ApiError("blocked", url, name)
		}

		if (__DEV__ && !read && roblox && !sender) {
			console.warn(`[btr] ${method} ${url} is not a registered endpoint`)
		}

		const headers: Record<string, string> = { ...options.headers }
		let body = options.body ?? null

		if (options.json !== undefined) {
			headers["Content-Type"] ??= "application/json"
			body = JSON.stringify(options.json)
		}

		const csrfOn = !read && roblox && options.csrf !== false

		if (csrfOn && csrf.get()) {
			headers[CSRF_HEADER] = csrf.get()
		}

		const timeout = options.timeout ? AbortSignal.timeout(options.timeout) : null
		const signals = [options.signal, timeout].filter((signal) => !!signal)
		const signal = signals.length > 1 ? AbortSignal.any(signals) : (signals[0] ?? null)

		let retriesLeft = read ? (options.retries ?? GET_RETRIES) : 0
		let csrfRetried = false

		for (;;) {
			let res: Response

			try {
				const init = markOwn({
					method,
					credentials: options.credentials ?? "include",
					headers,
					body,
					signal,
					...(options.cache && { cache: options.cache }),
				})

				res = await fetchNow()(url, options.paced ? markPaced(init) : init)
			} catch (err) {
				const kind: ApiErrorKind = options.signal?.aborted
					? "aborted"
					: timeout?.aborted || (err as Error | null)?.name === "TimeoutError"
						? "timeout"
						: "network"

				if (kind !== "aborted" && retriesLeft-- > 0) {
					await delay(retryGap, options.signal).catch(() => {})
					continue
				}

				throw new ApiError(kind, url, name)
			}

			const freshToken = res.status === 403 ? res.headers.get(CSRF_HEADER) : null

			if (csrfOn && freshToken && !csrfRetried) {
				csrfRetried = true
				csrf.set(freshToken)
				headers[CSRF_HEADER] = freshToken
				continue
			}

			if (TRANSIENT.has(res.status) && retriesLeft-- > 0 && !options.signal?.aborted) {
				await delay(retryGap, options.signal).catch(() => {})
				continue
			}

			return res
		}
	}

	/** The answer's JSON, checked by `parse`; throws an ApiError for anything else. */
	const request = async <T = unknown>(
		options: RequestOptions,
		parse?: (json: unknown) => T | null | undefined,
	): Promise<T> => {
		const res = await send(options)
		const url = res.url || withQuery(options.url, options.query)
		const name = options.sender?.name ?? null
		let text: string

		try {
			text = await res.text()
		} catch {
			throw new ApiError(
				options.signal?.aborted ? "aborted" : "network",
				url,
				name,
				res.status,
				res.headers,
			)
		}

		if (!res.ok) {
			throw new ApiError("status", url, name, res.status, res.headers, text)
		}

		let json: unknown = null

		try {
			json = text ? JSON.parse(text) : null
		} catch {
			throw new ApiError("invalid", url, name, res.status, res.headers, text)
		}

		if (!parse) {
			return json as T
		}

		const result = parse(json)

		if (result === null || result === undefined) {
			throw new ApiError("invalid", url, name, res.status, res.headers, text)
		}

		return result
	}

	return { send, request }
}

const client = createClient({ fetch: () => globalThis.fetch, csrf: CSRF, blocked: writesBlocked })

/** The raw answer, through the write guard, CSRF token and GET retries. Prefer `api`. */
export const robloxFetch = client.send

/** JSON from any URL, through the write guard, CSRF token and GET retries. Prefer `api`. */
export const robloxRequest = client.request
