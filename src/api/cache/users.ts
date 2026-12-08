import { api } from "@/api"
import { Batcher } from "@/api/cache/batcher"
import { byIdService, mapBy } from "@/api/cache/byId"
import type { RobloxUser } from "@/api/endpoints/users"
import { BATCH } from "@/api/batches"
import { MINUTE } from "@/util/time"
import type { UserId } from "@/api/ids"

const USER_TTL = 10 * MINUTE

const idOf = (user: RobloxUser) => user.id

/** Includes banned users so a log can still name someone gone. */
export const users = byIdService(
	new Batcher<UserId, RobloxUser>({
		max: BATCH.users,
		ttl: USER_TTL,
		key: String,
		load: async (userIds) => mapBy(await api.users.byIds({ userIds }), idOf),
	}),
	idOf,
)
