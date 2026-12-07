import { SETTINGS } from "@/platform/settings"
import { LIST_SETTINGS, listIds } from "@/features/activity/lists"
import {
	estimateLoad,
	factorFor,
	overrideKey,
	parseOverrides,
	speedOf,
	type Load,
	type SpeedKey,
	type SpeedOverrides,
	type Watchable,
} from "@/features/activity/schedule"

const GLOBAL = "profile.checkSpeed"
const OVERRIDES = "profile.checkSpeeds"

export const globalSpeed = (): SpeedKey => speedOf(SETTINGS.get(GLOBAL)).key

export const globalFactor = () => speedOf(globalSpeed()).factor

let parsedOverrides: { raw: string; value: SpeedOverrides } | null = null

/** Parsed once per change, as mostOverdue asks for each person's speed in a loop. */
const currentOverrides = (): Readonly<SpeedOverrides> => {
	const raw = SETTINGS.get(OVERRIDES)

	if (parsedOverrides?.raw !== raw) {
		parsedOverrides = { raw, value: parseOverrides(raw) }
	}

	return parsedOverrides.value
}

export const overrides = (): SpeedOverrides => ({ ...currentOverrides() })

/** Null when it follows the global speed. */
export const ownSpeed = (kind: Watchable, id: number): SpeedKey | null =>
	currentOverrides()[overrideKey(kind, id)] ?? null

export const factorOf = (kind: Watchable, id: number) =>
	factorFor(kind, id, globalSpeed(), currentOverrides())

export const setGlobalSpeed = (key: SpeedKey) => SETTINGS.set(GLOBAL, key)

export const setOwnSpeed = (kind: Watchable, id: number, key: SpeedKey | null) => {
	const next = overrides()

	if (key) {
		next[overrideKey(kind, id)] = key
	} else {
		delete next[overrideKey(kind, id)]
	}

	SETTINGS.set(OVERRIDES, Object.keys(next).length ? JSON.stringify(next) : "")
}

export const currentLoad = (): Load =>
	estimateLoad({
		userFactors: listIds("watched").map((id) => factorOf("user", id)),
		gameFactors: listIds("game").map((id) => factorOf("game", id)),
		groupFactors: listIds("group").map((id) => factorOf("group", id)),
		globalFactor: globalFactor(),
	})

export const onSpeedsChange = (fn: () => void): (() => void) => {
	const stops = ([GLOBAL, OVERRIDES, ...Object.values(LIST_SETTINGS)] as const).map((path) =>
		SETTINGS.onChange(path, fn),
	)
	return () => stops.forEach((stop) => stop())
}
