import { onList, setOnList } from "@/features/activity/lists"
import { addProfileMenuItem } from "@/features/profile/profileMenu"

export const addWatchMenuItem = (userId: number, signal: AbortSignal): void =>
	addProfileMenuItem(
		userId,
		{
			key: "watch",
			label: () => (onList("watched", userId) ? "Stop watching" : "Watch activity"),
			run: () => setOnList("watched", userId, !onList("watched", userId)),
		},
		signal,
	)
