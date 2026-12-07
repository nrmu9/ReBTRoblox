import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { isId } from "@/platform/pageInput"
import { btrLocalStorage } from "@/platform/localStorage"
import { getPlaceInfo } from "@/features/quickPlay/details"
import { putRecent, readRecent } from "@/util/recent"

// A place's name and game rarely change, so they're kept across pages for a day.
const NAMES_KEY = "subplaceNames"
const NAMES_KEPT_FOR = 24 * 60 * 60e3
const NAMES_KEPT = 300

type Known = [rootPlaceId: number, name: string]

const isKnown = (value: unknown): value is Known =>
	Array.isArray(value) && typeof value[0] === "number" && typeof value[1] === "string"

let known: Map<string, Known> | null = null
const knownNames = (): Map<string, Known> =>
	(known ??= readRecent(btrLocalStorage.getItem(NAMES_KEY), isKnown))

const remember = (placeId: number, rootPlaceId: number, name: string) => {
	const kept = putRecent(knownNames(), [[String(placeId), [rootPlaceId, name]]], NAMES_KEPT)
	btrLocalStorage.setItem(NAMES_KEY, kept, { expires: Date.now() + NAMES_KEPT_FOR })
}

/** The subplace's own name, or null for a game's start place. */
export const subplaceName = async (placeId: unknown, rootPlaceId?: unknown): Promise<string | null> => {
	if (!isId(placeId) || placeId === rootPlaceId) {
		return null
	}

	const saved = knownNames().get(String(placeId))

	if (saved) {
		return saved[0] === placeId ? null : saved[1]
	}

	const info = await getPlaceInfo(placeId)

	if (!info?.name) {
		return null
	}

	remember(placeId, info.rootPlaceId, info.name)
	return info.rootPlaceId === placeId ? null : info.name
}

/** Shown after the game's name, as "Game › Subplace". */
export const subplaceLabel = (name: string, className = ""): HTMLElement =>
	html`<span class="btr-subplace ${className}" title="${name}"
		><span class="btr-subplace-arrow" aria-hidden="true"> › </span>${name}</span
	>`

export const appendSubplace = async (
	target: Element,
	placeId: unknown,
	rootPlaceId?: unknown,
): Promise<void> => {
	const name = await subplaceName(placeId, rootPlaceId)

	if (name && target.isConnected && !target.querySelector(":scope > .btr-subplace")) {
		target.append(subplaceLabel(name))
	}
}

/** The card Home shows for a friend in a game, which links to the exact place they're in. */
export const showFriendTileSubplaces = (): void => {
	watch(".friend-tile-dropdown .friend-tile-game-name", async (gameName) => {
		const placeId = Number(
			gameName
				.closest("a[href*='/games/']")
				?.getAttribute("href")
				?.match(/\/games\/(\d+)/)?.[1],
		)
		const name = await subplaceName(placeId)
		const info = gameName.parentElement

		if (name && info && !info.querySelector(".btr-subplace")) {
			info.append(
				subplaceLabel(
					name,
					"text-body-medium content-muted text-truncate-end text-no-wrap btr-subplace-line",
				),
			)
		}
	})
}
