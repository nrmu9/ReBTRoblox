import { callEndpoint, type CallOptions, type Endpoint } from "@/api/endpoint"
import { groups } from "@/api/endpoints/groups"
import { presence } from "@/api/endpoints/presence"
import { noteBlocked, writesBlocked } from "@/api/guard"
import { ApiError } from "@/api/request"

export { ApiError, isApiError, orNull, succeeded } from "@/api/request"
export type { CallOptions } from "@/api/endpoint"
export { pages, type PagesOptions } from "@/api/pages"

type Table = Record<string, Endpoint<never, unknown>>

// Each group loads with its first call. Groups whose module main.js imports for itself are static,
// as the build refuses to import() what main.js already holds.
const MODULES = {
	account: () => import("@/api/endpoints/account"),
	assets: () => import("@/api/endpoints/assets"),
	avatar: () => import("@/api/endpoints/avatar"),
	badges: () => import("@/api/endpoints/badges"),
	catalog: () => import("@/api/endpoints/catalog"),
	chat: () => import("@/api/endpoints/chat"),
	develop: () => import("@/api/endpoints/develop"),
	economy: () => import("@/api/endpoints/economy"),
	events: () => import("@/api/endpoints/events"),
	friends: () => import("@/api/endpoints/friends"),
	gamejoin: () => import("@/api/endpoints/gamejoin"),
	games: () => import("@/api/endpoints/games"),
	groups: () => Promise.resolve({ groups }),
	inventory: () => import("@/api/endpoints/inventory"),
	messages: () => import("@/api/endpoints/messages"),
	premium: () => import("@/api/endpoints/premium"),
	presence: () => Promise.resolve({ presence }),
	privateServers: () => import("@/api/endpoints/privateServers"),
	profiles: () => import("@/api/endpoints/profiles"),
	search: () => import("@/api/endpoints/search"),
	store: () => import("@/api/endpoints/store"),
	thumbnails: () => import("@/api/endpoints/thumbnails"),
	transactions: () => import("@/api/endpoints/transactions"),
	transfer: () => import("@/api/endpoints/transfer"),
	users: () => import("@/api/endpoints/users"),
}

type Modules = typeof MODULES
type Registry = {
	[G in keyof Modules]: Awaited<ReturnType<Modules[G]>> extends Record<G, infer T> ? T : never
}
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

/** Each group's module exports its endpoints under the group's name. */
const modules: { readonly [G in Group]: () => Promise<Readonly<Record<G, Table>>> } = MODULES
const loading = new Map<string, Promise<Table>>()
const loaded = new Map<string, Table>()

const isGroup = (group: string): group is Group => Object.hasOwn(MODULES, group)

const tableOf = async <G extends Group>(group: G): Promise<Table> => (await modules[group]())[group]

const importGroup = async (group: string): Promise<Table> => {
	const endpoints = isGroup(group) ? await tableOf(group) : undefined

	if (!endpoints) {
		throw new Error(`${group} has no endpoints`)
	}

	loaded.set(group, endpoints)
	return endpoints
}

const loadGroup = (group: string): Promise<Table> => {
	let table = loading.get(group)

	if (!table) {
		table = importGroup(group)
		// A failed load is tried again by the next call.
		table.catch(() => loading.delete(group))
		loading.set(group, table)
	}

	return table
}

/** Every group, for going through the whole registry. */
export const loadEndpoints = async (): Promise<Record<string, Table>> => {
	const load = async (group: string): Promise<[string, Table]> => [group, await loadGroup(group)]
	return Object.fromEntries(await Promise.all(Object.keys(MODULES).map(load)))
}

/** Only for a group a call has loaded. */
export const endpointOf = <N extends EndpointName>(name: N): Endpoint<ParamsOf<N>, ResultOf<N>> => {
	const [group = "", key = ""] = name.split(".")
	const endpoint = loaded.get(group)?.[key]

	if (!endpoint) {
		throw new Error(`${name} has not loaded`)
	}

	// Tables are kept by their text names, so only the registry's types say which endpoint this is.
	return endpoint as Endpoint<ParamsOf<N>, ResultOf<N>>
}

const loadEndpoint = <N extends EndpointName>(name: N): Promise<Endpoint<ParamsOf<N>, ResultOf<N>>> =>
	loadGroup(name.slice(0, name.indexOf("."))).then(
		() => endpointOf(name),
		() => {
			throw new ApiError("network", "", name)
		},
	)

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
): Promise<ResultOf<N>> =>
	loadEndpoint(name).then((endpoint) => {
		const answer = callEndpoint(name, endpoint, params, options)

		if (endpoint.write) {
			void answer.then(
				() => writeListeners.forEach((listener) => listener(name)),
				() => {},
			)
		}

		return answer
	})

/** A read with the caller's own parse, for answers handed back to Roblox's page whole. */
export const callApiWith = <N extends EndpointName, T>(
	name: N,
	params: ParamsOf<N>,
	parse: (json: unknown) => T | null,
	options?: CallOptions,
): Promise<T> =>
	loadEndpoint(name).then((endpoint) => callEndpoint(name, { ...endpoint, parse }, params, options))

/** For a write sent through Roblox's own page client. */
export const guardWrite = async (name: EndpointName, url: string): Promise<void> => {
	const endpoint = await loadEndpoint(name)

	if (endpoint.write && (await writesBlocked())) {
		noteBlocked(name, endpoint.what, url)
		throw new ApiError("blocked", url, name)
	}
}

// A group's keys are known once it loads, so its callers are made as they're asked for.
const callersOf = (group: string): Record<string, unknown> =>
	new Proxy<Record<string, unknown>>(
		{},
		{
			get: (callers, key) =>
				typeof key === "string"
					? (callers[key] ??= (params: ParamsOf<EndpointName>, options?: CallOptions) =>
							callApi(`${group}.${key}` as EndpointName, params, options))
					: undefined,
		},
	)

const build = (): Api => {
	const out: Record<string, Record<string, unknown>> = {}

	for (const group of Object.keys(MODULES)) {
		out[group] = callersOf(group)
	}

	return out as Api
}

/** Throws ApiError. Wrap a call in `orNull` to get null instead. */
export const api: Api = build()
