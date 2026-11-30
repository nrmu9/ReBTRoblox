import { api } from "@/api"
import { Batcher } from "@/api/cache/batcher"
import { byIdService, mapBy } from "@/api/cache/byId"
import type { RobloxUser } from "@/api/endpoints/users"
import { BATCH } from "@/rbx/batches"

const USER_TTL = 10 * 60e3

const idOf = (user: RobloxUser) => user.id

/** Names, display names and verified badges by user id; banned users included, so a log can name someone gone. */
export const users = byIdService(
	new Batcher<number, RobloxUser>({
		max: BATCH.users,
		ttl: USER_TTL,
		key: String,
		load: async (userIds) => mapBy(await api.users.byIds({ userIds }), idOf),
	}),
	idOf,
)
