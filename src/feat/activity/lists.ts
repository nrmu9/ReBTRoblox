import { isId } from "@/core/pageInput"
import { SETTINGS } from "@/feat/settings"

export const LIST_SETTINGS = {
	watched: "profile.watchedUsers",
	game: "profile.trackedGames",
	group: "profile.trackedGroups",
} as const

export type ListName = keyof typeof LIST_SETTINGS

export const idsAt = (path: string): number[] => {
	try {
		const ids = JSON.parse(SETTINGS.get(path) || "[]")
		return Array.isArray(ids) ? ids.filter(isId) : []
	} catch {
		return []
	}
}

export const listIds = (list: ListName): number[] => idsAt(LIST_SETTINGS[list])

export const onList = (list: ListName, id: number): boolean => listIds(list).includes(id)

export const setOnList = (list: ListName, id: number, on: boolean): void => {
	const ids = listIds(list).filter((other) => other !== id)
	SETTINGS.set(LIST_SETTINGS[list], JSON.stringify(on ? [...ids, id] : ids))
}
