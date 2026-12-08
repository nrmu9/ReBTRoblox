import { groups } from "@/api/cache"
import type { GroupTotal } from "@/features/spending/data"
import { toGroupId } from "@/api/ids"

/** Communities by the name they have now, as the history keeps the one they had when they paid. */
export const withGroupNames = async (entries: readonly GroupTotal[]): Promise<GroupTotal[]> => {
	const groupOf = (entry: GroupTotal) =>
		entry.list === "creator" && entry.type === "Group" ? toGroupId(entry.id) : null
	const ids = entries.flatMap((entry) => groupOf(entry) ?? [])
	const found = ids.length ? await groups.getMany(ids).catch(() => null) : null

	return entries.map((entry) => {
		const groupId = groupOf(entry)
		const name = groupId === null ? undefined : found?.get(groupId)?.name
		return name ? { ...entry, name } : entry
	})
}
