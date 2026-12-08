import { api, isApiError, orNull } from "@/api"
import { isRecord } from "@/api/check"
import { HttpStatus, isRateLimited } from "@/api/http"

export interface VipServer {
	link: string | null
	friendsAllowed: boolean
	/** False once its subscription ran out or Roblox turned it off. */
	usable: boolean
}

export const parseVipServer = (json: unknown): VipServer | null => {
	if (!isRecord(json) || !json["permissions"]) {
		return null
	}

	const link = json["link"]
	const permissions = isRecord(json["permissions"]) ? json["permissions"] : {}
	const subscription = isRecord(json["subscription"]) ? json["subscription"] : null

	return {
		link: typeof link === "string" && link ? link : null,
		friendsAllowed: permissions["friendsAllowed"] === true,
		usable: json["active"] !== false && subscription?.["expired"] !== true,
	}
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

export type WriteResult = { ok: true; json: Record<string, unknown> } | { ok: false; error: string }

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
		const friendsAllowed = result.json["friendsAllowed"]

		remember(id, known && typeof friendsAllowed === "boolean" ? { ...known, friendsAllowed } : null)
	}

	return result
}
