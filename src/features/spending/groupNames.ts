import { groups } from "@/api/cache"
import type { GroupTotal } from "@/features/spending/data"

/** Communities by the name they have now, as the history keeps the one they had when they paid. */
export const withGroupNames = async (entries: readonly GroupTotal[]): Promise<GroupTotal[]> => {
	const ids = entries.flatMap((entry) =>
		entry.list === "creator" && entry.type === "Group" ? [entry.id] : [],
	)
	const found = ids.length ? await groups.getMany(ids).catch(() => null) : null

	return entries.map((entry) => {
		const name = found?.get(entry.id)?.name
		return name && entry.list === "creator" && entry.type === "Group" ? { ...entry, name } : entry
	})
}
