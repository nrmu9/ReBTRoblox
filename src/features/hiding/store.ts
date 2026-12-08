import { SETTINGS } from "@/platform/settings"
import { btrLocalStorage } from "@/platform/localStorage"
import {
	buildRules,
	hasEntry,
	MOST_HIDDEN,
	MOST_SHOWN,
	parseEntries,
	serializeEntries,
	withEntry,
	withoutEntry,
	type HideEntry,
	type HideRules,
} from "@/features/hiding/rules"

const HIDDEN = "general.hiddenThings"
const SHOWN = "general.alwaysShown"
const KEYWORDS = "general.hiddenKeywords"

/** Each listed creator's public games, read by the page world as it filters (src/pageWorld/hiding.ts). */
export const CREATOR_GAMES_KEY = "hiddenCreatorGames"

export const hiddenEntries = (): HideEntry[] => parseEntries(SETTINGS.get(HIDDEN))

export const shownEntries = (): HideEntry[] => parseEntries(SETTINGS.get(SHOWN), MOST_SHOWN)

export const isListedHidden = (entry: HideEntry): boolean => hasEntry(hiddenEntries(), entry)

export const isListedShown = (entry: HideEntry): boolean => hasEntry(shownEntries(), entry)

/** False when the list is full. An entry is on one list at most. */
export const setHidden = (entry: HideEntry, on: boolean): boolean => {
	const list = on ? withEntry(hiddenEntries(), entry, MOST_HIDDEN) : withoutEntry(hiddenEntries(), entry)

	if (!list) {
		return false
	}

	if (on && isListedShown(entry)) {
		SETTINGS.set(SHOWN, serializeEntries(withoutEntry(shownEntries(), entry)))
	}

	SETTINGS.set(HIDDEN, serializeEntries(list))
	return true
}

export const setShown = (entry: HideEntry, on: boolean): boolean => {
	const list = on ? withEntry(shownEntries(), entry, MOST_SHOWN) : withoutEntry(shownEntries(), entry)

	if (!list) {
		return false
	}

	if (on && isListedHidden(entry)) {
		SETTINGS.set(HIDDEN, serializeEntries(withoutEntry(hiddenEntries(), entry)))
	}

	SETTINGS.set(SHOWN, serializeEntries(list))
	return true
}

export const keywordsText = (): string => SETTINGS.get(KEYWORDS)

export const setKeywordsText = (value: string): void => SETTINGS.set(KEYWORDS, value)

const creatorGamesListeners = new Set<() => void>()

/** Told when this tab has read a creator's games. */
export const creatorGamesStored = (): void => creatorGamesListeners.forEach((fn) => fn())

/** Also fires for list changes made in other tabs. */
export const onListsChange = (fn: () => void): (() => void) => {
	const stops = [
		SETTINGS.onChange(HIDDEN, fn),
		SETTINGS.onChange(SHOWN, fn),
		SETTINGS.onChange(KEYWORDS, fn),
	]
	creatorGamesListeners.add(fn)

	return () => {
		stops.forEach((stop) => stop())
		creatorGamesListeners.delete(fn)
	}
}

let built: { key: string; rules: HideRules | null } | null = null

/** The rules as the page world builds them. Null when off or nothing is hidden. */
export const currentRules = (): HideRules | null => {
	if (!SETTINGS.get("general.hiding")) {
		return null
	}

	const lists = {
		hidden: SETTINGS.get(HIDDEN),
		keywords: SETTINGS.get(KEYWORDS),
		shown: SETTINGS.get(SHOWN),
		creatorGames: JSON.stringify(btrLocalStorage.getItem(CREATOR_GAMES_KEY) ?? {}),
	}
	const key = `${lists.hidden}\u0000${lists.keywords}\u0000${lists.shown}\u0000${lists.creatorGames}`

	if (built?.key !== key) {
		built = { key, rules: buildRules(lists) }
	}

	return built.rules
}
