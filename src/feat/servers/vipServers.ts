import { api, isApiError, orNull } from "@/api"

export interface VipServer {
	link: string | null
	friendsAllowed: boolean
	/** False once its subscription ran out or Roblox turned it off. */
	usable: boolean
}

export const parseVipServer = (json: any): VipServer | null =>
	json && typeof json === "object" && json.permissions
		? {
				link: typeof json.link === "string" && json.link ? json.link : null,
				friendsAllowed: json.permissions.friendsAllowed === true,
				usable: json.active !== false && json.subscription?.expired !== true,
			}
		: null

const cache = new Map<number, Promise<VipServer | null>>()

export const getVipServer = (id: number): Promise<VipServer | null> => {
	let answer = cache.get(id)

	if (!answer) {
		answer = orNull(api.privateServers.get({ id })).then(parseVipServer)
		cache.set(id, answer)
		void answer.then((server) => server || cache.delete(id))
	}

	return answer
}

export type WriteResult = { ok: true; json: any } | { ok: false; error: string }

export const writeError = (status: number, challenged: boolean): string =>
	challenged
		? "Roblox wants to check it's you. Change this on Roblox's configure page."
		: status === 429
			? "Roblox is limiting requests. Try again in a minute."
			: status === 401 || status === 403
				? "Roblox didn't allow this change."
				: "Couldn't save. Try again in a moment."

let writing = false

/** One write at a time, as Roblox's own page does. */
const patch = async (write: () => Promise<Record<string, unknown>>): Promise<WriteResult> => {
	if (writing) {
		return { ok: false, error: "Still saving the last change." }
	}

	writing = true

	try {
		return { ok: true, json: await write() }
	} catch (err) {
		if (!isApiError(err)) {
			throw err
		}
		return { ok: false, error: writeError(err.kind === "status" ? err.status : 0, err.challenged) }
	} finally {
		writing = false
	}
}

const remember = (id: number, server: VipServer | null) => {
	if (server) {
		cache.set(id, Promise.resolve(server))
	} else {
		cache.delete(id)
	}
}

export const newLink = async (id: number): Promise<WriteResult> => {
	const result = await patch(() => api.privateServers.newLink({ id }))

	if (result.ok) {
		remember(id, parseVipServer(result.json))
	}

	return result
}

export const setFriendsAllowed = async (id: number, allowed: boolean): Promise<WriteResult> => {
	const result = await patch(() => api.privateServers.setFriendsAllowed({ id, allowed }))

	if (result.ok) {
		const known = await cache.get(id)
		const friendsAllowed = result.json?.friendsAllowed

		remember(id, known && typeof friendsAllowed === "boolean" ? { ...known, friendsAllowed } : null)
	}

	return result
}
