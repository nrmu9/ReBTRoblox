import { onList } from "@/features/activity/lists"
import type { TrackedKind } from "@/features/activity/trackDialog"
import { SETTINGS } from "@/platform/settings"

export const trackLabel = (kind: TrackedKind, id: number): string =>
	onList(kind, id) ? "View activity" : "Track activity"

export const keepTrackLabel = (element: HTMLElement, kind: TrackedKind, id: number): void => {
	const update = () => {
		element.textContent = trackLabel(kind, id)
	}

	SETTINGS.onChange(kind === "game" ? "profile.trackedGames" : "profile.trackedGroups", update)
	update()
}
