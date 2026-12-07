import { isId } from "@/platform/pageInput"
import { SETTINGS } from "@/platform/settings"
import { overrideKey, parseOverrides } from "@/features/activity/schedule"

export const LIST_SETTINGS = {
	watched: "profile.watchedUsers",
	game: "profile.trackedGames",
	group: "profile.trackedGroups",
} as const

export type ListName = keyof typeof LIST_SETTINGS

export type ListPath = (typeof LIST_SETTINGS)[ListName]

const parsed = new Map<ListPath, { raw: string; ids: readonly number[] }>()

const parseIds = (raw: string): number[] => {
	try {
		const ids = JSON.parse(raw || "[]")
		return Array.isArray(ids) ? ids.filter(isId) : []
	} catch {
		return []
	}
}

/** Parsed once per change of the setting, as the background asks for these in loops. */
export const idsAt = (path: ListPath): number[] => {
	const raw = SETTINGS.get(path)
	let entry = parsed.get(path)

	if (entry?.raw !== raw) {
		entry = { raw, ids: parseIds(raw) }
		parsed.set(path, entry)
	}

	return [...entry.ids]
}

export const listIds = (list: ListName): number[] => idsAt(LIST_SETTINGS[list])

export const onList = (list: ListName, id: number): boolean => listIds(list).includes(id)

const SPEED_KIND = { watched: "user", game: "game", group: "group" } as const

export const setOnList = (list: ListName, id: number, on: boolean): void => {
	const ids = listIds(list).filter((other) => other !== id)
	SETTINGS.set(LIST_SETTINGS[list], JSON.stringify(on ? [...ids, id] : ids))

	const speeds = parseOverrides(SETTINGS.get("profile.checkSpeeds"))
	const key = overrideKey(SPEED_KIND[list], id)

	if (!on && key in speeds) {
		delete speeds[key]
		SETTINGS.set("profile.checkSpeeds", Object.keys(speeds).length ? JSON.stringify(speeds) : "")
	}
}
