import { CSRF, CSRF_HEADER, type CsrfStore } from "@/api/csrf"
import { isReadMethod, isRobloxHost, markOwn, markPaced, noteBlocked, writesBlocked } from "@/api/guard"
import { delay } from "@/util/delay"
import { HttpStatus, parseRetryAfter } from "@/api/http"
import { field } from "@/api/check"
import type { EndpointName } from "@/api"

export type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE"

export type QueryValue = string | number | boolean | null | undefined | readonly (string | number)[]
/** Arrays repeat the key as a=1&a=2. Join them first where Roblox wants a=1,2. */
export type Query = Readonly<Record<string, QueryValue>>

/** Set only by `callEndpoint`. */
export interface Sender {
	name: EndpointName
	write: boolean
	what: string
}

export interface RequestOptions {
	url: string
	method?: Method | undefined
	query?: Query | undefined
	json?: unknown
	body?: BodyInit | undefined
	headers?: Readonly<Record<string, string>> | undefined
	signal?: AbortSignal | null | undefined
	/** Ms for the whole request. The rate limiter's answer timeout applies either way. */
	timeout?: number | undefined
	/** Extra tries for a GET that hit a network error, timeout or 5xx. */
	retries?: number | undefined
	/** For a caller that paces itself. A 429 is handed back at once without a wait, retry or notice. */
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
		readonly endpoint: EndpointName | null,
		readonly status = 0,
		readonly headers: Headers | null = null,
		readonly text = "",
	) {
		super(`${endpoint ?? url}: ${kind}${status ? ` ${status}` : ""}`)
		this.name = "ApiError"
	}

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
			// Roblox also says so in the body in case the headers aren't readable here.
			(this.status === HttpStatus.Forbidden && /challenge/i.test(this.text))
		)
	}

	/** In ms. */
	get retryAfter(): number | null {
		const wait = parseRetryAfter(this.headers?.get("retry-after"), Date.now())
		return wait !== null && wait > 0 ? wait : null
	}

	get code(): number | null {
		const errors = field(this.data, "errors")
		const code = Array.isArray(errors) ? field(errors[0], "code") : undefined
		return typeof code === "number" ? code : null
	}
}

export const isApiError = (value: unknown): value is ApiError => value instanceof ApiError

/** Aborted requests read as null too since nobody waits for them. */
export const orNull = <T>(answer: Promise<T>): Promise<T | null> =>
	answer.catch((err: unknown) => {
		if (isApiError(err)) {
			return null
		}
		throw err
	})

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

const TRANSIENT = new Set<number>([
	HttpStatus.InternalServerError,
	HttpStatus.BadGateway,
	HttpStatus.ServiceUnavailable,
	HttpStatus.GatewayTimeout,
])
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
	/** Looked up per request so the rate limiter's wrapper and test fakes apply. */
	fetch: () => typeof fetch
	csrf: CsrfStore
	blocked: () => Promise<boolean>
	/** Ms before a GET is tried again. */
	retryGap?: number
}

export const createClient = ({ fetch: fetchNow, csrf, blocked, retryGap = RETRY_GAP }: ClientDeps) => {
	/** Returns any status. Throws only when there is no response. */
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
					: timeout?.aborted || field(err, "name") === "TimeoutError"
						? "timeout"
						: "network"

				if (kind !== "aborted" && retriesLeft-- > 0) {
					await delay(retryGap, options.signal).catch(() => {})
					continue
				}

				throw new ApiError(kind, url, name)
			}

			const freshToken = res.status === HttpStatus.Forbidden ? res.headers.get(CSRF_HEADER) : null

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

	function request(options: RequestOptions): Promise<unknown>
	function request<T>(options: RequestOptions, parse: (json: unknown) => T | null | undefined): Promise<T>
	async function request<T>(
		options: RequestOptions,
		parse?: (json: unknown) => T | null | undefined,
	): Promise<unknown> {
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
			return json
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

/** Goes through the write guard, CSRF token and GET retries. Prefer `api`. */
export const robloxFetch = client.send

/** JSON from any URL through the write guard, CSRF token and GET retries. Prefer `api`. */
export const robloxRequest = client.request
