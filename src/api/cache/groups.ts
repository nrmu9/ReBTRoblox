import { api } from "@/api"
import { Batcher } from "@/api/cache/batcher"
import { byIdService, mapBy } from "@/api/cache/byId"
import type { GroupInfo } from "@/api/endpoints/groups"
import { BATCH } from "@/api/batches"

// Names and creation dates hardly change.
const GROUP_TTL = 10 * 60e3

const idOf = (group: GroupInfo) => group.id

/** Community names, creation dates and verified badges by id. */
export const groups = byIdService(
	new Batcher<number, GroupInfo>({
		max: BATCH.groups,
		ttl: GROUP_TTL,
		key: String,
		load: async (groupIds) => mapBy(await api.groups.byIds({ groupIds }), idOf),
	}),
	idOf,
)
