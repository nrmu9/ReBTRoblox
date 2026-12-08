import { api, isApiError, orNull } from "@/api"
import type { VipServerJson } from "@/api/endpoints/privateServers"
import { HttpStatus, isRateLimited } from "@/api/http"

export interface VipServer {
	link: string | null
	friendsAllowed: boolean
	/** False once its subscription ran out or Roblox turned it off. */
	usable: boolean
}

export const parseVipServer = (json: VipServerJson | null): VipServer | null =>
	json && {
		link: json.link || null,
		friendsAllowed: json.permissions.friendsAllowed,
		usable: json.active !== false && json.subscription?.expired !== true,
	}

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

export type WriteResult<T = unknown> = { ok: true; json: T } | { ok: false; error: string }

export const writeError = (status: number, challenged: boolean): string =>
	challenged
		? "Roblox wants to check it's you. Change this on Roblox's configure page."
		: isRateLimited(status)
			? "Roblox is limiting requests. Try again in a minute."
			: status === HttpStatus.Unauthorized || status === HttpStatus.Forbidden
				? "Roblox didn't allow this change."
				: "Couldn't save. Try again in a moment."

let writing = false

/** One write at a time, as Roblox's own page does. */
const patch = async <T>(write: () => Promise<T>): Promise<WriteResult<T>> => {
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
		remember(id, parseVipServer(result.json.server))
	}

	return result
}

export const setFriendsAllowed = async (id: number, allowed: boolean): Promise<WriteResult> => {
	const result = await patch(() => api.privateServers.setFriendsAllowed({ id, allowed }))

	if (result.ok) {
		const known = await cache.get(id)
		const { friendsAllowed } = result.json

		remember(id, known && friendsAllowed !== undefined ? { ...known, friendsAllowed } : null)
	}

	return result
}
