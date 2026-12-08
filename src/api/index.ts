import { callEndpoint, type CallOptions, type Endpoint } from "@/api/endpoint"
import { account } from "@/api/endpoints/account"
import { assets } from "@/api/endpoints/assets"
import { avatar } from "@/api/endpoints/avatar"
import { badges } from "@/api/endpoints/badges"
import { catalog } from "@/api/endpoints/catalog"
import { chat } from "@/api/endpoints/chat"
import { develop } from "@/api/endpoints/develop"
import { economy } from "@/api/endpoints/economy"
import { events } from "@/api/endpoints/events"
import { friends } from "@/api/endpoints/friends"
import { gamejoin } from "@/api/endpoints/gamejoin"
import { games } from "@/api/endpoints/games"
import { groups } from "@/api/endpoints/groups"
import { inventory } from "@/api/endpoints/inventory"
import { messages } from "@/api/endpoints/messages"
import { premium } from "@/api/endpoints/premium"
import { presence } from "@/api/endpoints/presence"
import { privateServers } from "@/api/endpoints/privateServers"
import { profiles } from "@/api/endpoints/profiles"
import { search } from "@/api/endpoints/search"
import { store } from "@/api/endpoints/store"
import { thumbnails } from "@/api/endpoints/thumbnails"
import { transactions } from "@/api/endpoints/transactions"
import { transfer } from "@/api/endpoints/transfer"
import { users } from "@/api/endpoints/users"
import { noteBlocked, writesBlocked } from "@/api/guard"
import { ApiError } from "@/api/request"

export { ApiError, isApiError, orNull, succeeded } from "@/api/request"
export type { CallOptions } from "@/api/endpoint"
export { pages, type PagesOptions } from "@/api/pages"

export const ENDPOINTS = {
	account,
	assets,
	avatar,
	badges,
	catalog,
	chat,
	develop,
	economy,
	events,
	friends,
	gamejoin,
	games,
	groups,
	inventory,
	messages,
	premium,
	presence,
	privateServers,
	profiles,
	search,
	store,
	thumbnails,
	transactions,
	transfer,
	users,
} satisfies Record<string, Record<string, Endpoint<never, unknown>>>

type Registry = typeof ENDPOINTS
type Group = keyof Registry

export type EndpointName = { [G in Group]: `${G}.${keyof Registry[G] & string}` }[Group]

type SpecOf<N extends EndpointName> = N extends `${infer G extends Group}.${infer K}`
	? K extends keyof Registry[G]
		? Registry[G][K]
		: never
	: never

export type ParamsOf<N extends EndpointName> = SpecOf<N> extends Endpoint<infer P, unknown> ? P : never
export type ResultOf<N extends EndpointName> = SpecOf<N> extends Endpoint<never, infer T> ? T : never

/** Endpoints without params can be called with none. */
type Caller<S> =
	S extends Endpoint<infer P, infer T>
		? [P] extends [void]
			? (params?: P, options?: CallOptions) => Promise<T>
			: (params: P, options?: CallOptions) => Promise<T>
		: never

export type Api = { [G in Group]: { [K in keyof Registry[G]]: Caller<Registry[G][K]> } }

export const endpointOf = <N extends EndpointName>(name: N): SpecOf<N> => {
	const [group, key] = name.split(".") as [Group, string]
	return (ENDPOINTS[group] as Record<string, unknown>)[key] as SpecOf<N>
}

const writeListeners = new Set<(name: EndpointName) => void>()

/** Called after each successful write so caches can drop what it changed. */
export const onWrite = (listener: (name: EndpointName) => void): (() => void) => {
	writeListeners.add(listener)
	return () => writeListeners.delete(listener)
}

export const callApi = <N extends EndpointName>(
	name: N,
	params: ParamsOf<N>,
	options?: CallOptions,
): Promise<ResultOf<N>> => {
	const endpoint = endpointOf(name) as Endpoint<ParamsOf<N>, ResultOf<N>>
	const answer = callEndpoint(name, endpoint, params, options)

	if (endpoint.write) {
		void answer.then(
			() => writeListeners.forEach((listener) => listener(name)),
			() => {},
		)
	}

	return answer
}

/** A read with the caller's own parse, for answers handed back to Roblox's page whole. */
export const callApiWith = <N extends EndpointName, T>(
	name: N,
	params: ParamsOf<N>,
	parse: (json: unknown) => T | null,
	options?: CallOptions,
): Promise<T> => {
	const endpoint = endpointOf(name) as Endpoint<ParamsOf<N>, unknown>
	return callEndpoint(name, { ...endpoint, parse }, params, options)
}

/** For a write sent through Roblox's own page client. */
export const guardWrite = async (name: EndpointName, url: string): Promise<void> => {
	const endpoint = endpointOf(name) as Endpoint<unknown, unknown>

	if (endpoint.write && (await writesBlocked())) {
		noteBlocked(name, endpoint.what, url)
		throw new ApiError("blocked", url, name)
	}
}

const build = (): Api => {
	const out: Record<string, Record<string, unknown>> = {}

	for (const [group, endpoints] of Object.entries(ENDPOINTS)) {
		out[group] = {}

		for (const key of Object.keys(endpoints)) {
			const name = `${group}.${key}` as EndpointName
			out[group][key] = (params: unknown, options?: CallOptions) =>
				callApi(name, params as never, options)
		}
	}

	return out as Api
}

/** Throws ApiError. Wrap a call in `orNull` to get null instead. */
export const api: Api = build()
