import type { ServerLocation } from "@/platform/messages"

// No browser APIs, so both the content script and the page world can use them.

export interface VersionRange {
	newest: number
	oldest: number
}

export type VersionTag = "Newest" | "Oldest"

/** Only tags once the page has seen more than one version; "Newest" is of those, not the game's own latest. */
export const versionTag = (version: number, range: VersionRange): VersionTag | null => {
	if (!(range.newest > range.oldest)) {
		return null
	}

	return version === range.newest ? "Newest" : version === range.oldest ? "Oldest" : null
}

export const widenRange = (range: VersionRange, version: number): VersionRange => ({
	newest: Math.max(range.newest, version),
	oldest: range.oldest ? Math.min(range.oldest, version) : version,
})

export type FillLevel = "open" | "busy" | "full"

/** A server reads as nearly full with this share of its slots left, or a single one. */
const BUSY_SHARE = 0.1

export const playerFill = (players: unknown, max: unknown): { percent: number; level: FillLevel } | null => {
	if (typeof players !== "number" || typeof max !== "number" || !(max > 0) || !(players >= 0)) {
		return null
	}

	const percent = Math.min(100, Math.round((players / max) * 100))
	const free = max - players
	const level = free <= 0 ? "full" : free <= Math.max(1, Math.floor(max * BUSY_SHARE)) ? "busy" : "open"

	return { percent, level }
}

const isUnitedStates = (location: ServerLocation) => location.country.name.startsWith("United States")

/** "Ashburn, VA" in the US, where cities are less known abroad; the flag says the rest. */
export const placeName = (location: ServerLocation, countryOnly: boolean): string => {
	if (countryOnly) {
		return location.country.name.replace(/ \(AWS\)$/, "")
	}

	const state = isUnitedStates(location) ? location.region?.code : null
	return state && state.length === 2 ? `${location.city}, ${state}` : location.city
}

export const placeTitle = (location: ServerLocation): string => {
	const country = location.country.name.replace(/ \(AWS\)$/, "")
	const state = isUnitedStates(location) ? location.region?.name : null
	return [location.city, state, country].filter(Boolean).join(", ")
}
