import { countRequest } from "@/api/counts"
import { robloxRequest, type Method, type Query, type RequestOptions } from "@/api/request"
import type { EndpointName } from "@/api"

interface Common<P, T> {
	url: (params: P) => string
	query?: (params: P) => Query
	headers?: (params: P) => Record<string, string>
	/** Null when the JSON isn't the expected shape. */
	parse: (json: unknown) => T | null
	cache?: RequestCache
	retries?: number
	/** For hosts whose CORS refuses the CSRF header. */
	csrf?: false
}

export interface ReadSpec<P, T> extends Common<P, T> {
	method?: "GET"
	write?: false
}

/** A POST that only reads, such as a batch lookup. */
export interface LookupSpec<P, T> extends Common<P, T> {
	method: "POST"
	write: false
	body: (params: P) => unknown
}

/** Changes something on Roblox. The write guard stops these. */
export interface WriteSpec<P, T> extends Common<P, T> {
	method: Exclude<Method, "GET">
	write: true
	/** A few words for the guard's log. */
	what: string
	body?: (params: P) => unknown
}

export type Endpoint<P, T> = ReadSpec<P, T> | LookupSpec<P, T> | WriteSpec<P, T>

export const defineEndpoint = <P = void, T = unknown>(spec: Endpoint<P, T>): Endpoint<P, T> => spec

export interface CallOptions {
	signal?: AbortSignal | null | undefined
	/** Ms for the whole request. */
	timeout?: number | undefined
	/** Extra tries for a failed GET. Overrides the endpoint's own. */
	retries?: number | undefined
	/** For a caller that paces itself and handles its own 429s. */
	paced?: boolean | undefined
}

export const endpointRequest = <P, T>(
	name: EndpointName,
	endpoint: Endpoint<P, T>,
	params: P,
	{ signal, timeout, retries, paced }: CallOptions = {},
): RequestOptions => ({
	url: endpoint.url(params),
	method: endpoint.method,
	query: endpoint.query?.(params),
	json: "body" in endpoint ? endpoint.body?.(params) : undefined,
	headers: endpoint.headers?.(params),
	signal,
	timeout,
	retries: retries ?? endpoint.retries,
	paced,
	cache: endpoint.cache,
	csrf: endpoint.csrf,
	sender: { name, write: endpoint.write === true, what: endpoint.write ? endpoint.what : "lookup" },
})

export const callEndpoint = <P, T>(
	name: EndpointName,
	endpoint: Endpoint<P, T>,
	params: P,
	options?: CallOptions,
): Promise<T> => {
	if (__DEV__) {
		countRequest(name)
	}

	return robloxRequest(endpointRequest(name, endpoint, params, options), endpoint.parse)
}

export const ignoreBody = (): true => true
