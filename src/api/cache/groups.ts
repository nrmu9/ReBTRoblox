import { api } from "@/api"
import { Batcher } from "@/api/cache/batcher"
import { byIdService, mapBy } from "@/api/cache/byId"
import type { GroupInfo } from "@/api/endpoints/groups"
import { BATCH } from "@/api/batches"
import { MINUTE } from "@/util/time"
import type { GroupId } from "@/api/ids"

// Names and creation dates hardly change.
const GROUP_TTL = 10 * MINUTE

const idOf = (group: GroupInfo) => group.id

export const groups = byIdService(
	new Batcher<GroupId, GroupInfo>({
		max: BATCH.groups,
		ttl: GROUP_TTL,
		key: String,
		load: async (groupIds) => mapBy(await api.groups.byIds({ groupIds }), idOf),
	}),
	idOf,
)
