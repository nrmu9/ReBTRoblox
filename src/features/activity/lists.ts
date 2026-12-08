import { SETTINGS } from "@/platform/settings"
import { overrideKey } from "@/features/activity/schedule"
import { toGroupId, toUserId, type GroupId, type UserId } from "@/api/ids"

export const LIST_SETTINGS = {
	watched: "profile.watchedUsers",
	game: "profile.trackedGames",
	group: "profile.trackedGroups",
} as const

export type ListName = keyof typeof LIST_SETTINGS

export type ListPath = (typeof LIST_SETTINGS)[ListName]

export const idsAt = (path: ListPath): number[] => [...SETTINGS.get(path)]

export const listIds = (list: ListName): number[] => idsAt(LIST_SETTINGS[list])

export const setIds = (path: ListPath, ids: readonly number[]): void => {
	if (path === LIST_SETTINGS.watched) {
		SETTINGS.set(path, ids.map(toUserId))
	} else if (path === LIST_SETTINGS.group) {
		SETTINGS.set(path, ids.map(toGroupId))
	} else {
		SETTINGS.set(path, ids)
	}
}

export const watchedIds = (): UserId[] => [...SETTINGS.get(LIST_SETTINGS.watched)]

export const trackedGroupIds = (): GroupId[] => [...SETTINGS.get(LIST_SETTINGS.group)]

export const onList = (list: ListName, id: number): boolean => {
	const ids: readonly number[] = SETTINGS.get(LIST_SETTINGS[list])
	return ids.includes(id)
}

const SPEED_KIND = { watched: "user", game: "game", group: "group" } as const

export const setOnList = (list: ListName, id: number, on: boolean): void => {
	const ids = listIds(list).filter((other) => other !== id)
	setIds(LIST_SETTINGS[list], on ? [...ids, id] : ids)

	const speeds = { ...SETTINGS.get("profile.checkSpeeds") }
	const key = overrideKey(SPEED_KIND[list], id)

	if (!on && key in speeds) {
		delete speeds[key]
		SETTINGS.set("profile.checkSpeeds", speeds)
	}
}
