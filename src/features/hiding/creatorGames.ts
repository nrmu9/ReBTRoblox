import { defineFeature } from "@/runtime/define"
import { api, pages } from "@/api"
import { btrLocalStorage } from "@/platform/localStorage"
import {
	entryKey,
	isCreator,
	type CreatorGames,
	type CreatorKind,
	type HideEntry,
} from "@/features/hiding/rules"
import { CREATOR_GAMES_KEY, creatorGamesStored, hiddenEntries, shownEntries } from "@/features/hiding/store"
import { DAY, MINUTE } from "@/util/time"
import { AccessFilter } from "@/api/enums"
import { toGroupId, toUserId } from "@/api/ids"

// Roblox's game lists don't say who made each game, so a listed creator's games are read here by id.

const FRESH_FOR = DAY
const RETRY_AFTER = 15 * MINUTE
const MOST_PAGES = 10

const readStored = (): CreatorGames => btrLocalStorage.getItem(CREATOR_GAMES_KEY) ?? {}

/** Merged with what other tabs wrote meanwhile. */
const store = (key: string, entry: CreatorGames[string] | null) => {
	const stored = readStored()

	if (entry) {
		stored[key] = entry
	} else {
		delete stored[key]
	}

	btrLocalStorage.setItem(CREATOR_GAMES_KEY, stored)
	creatorGamesStored()
}

const publicGames = async (creator: HideEntry & { kind: CreatorKind }): Promise<number[] | null> => {
	const games =
		creator.kind === "user"
			? await pages(
					api.games.ofUser,
					{
						userId: toUserId(creator.id),
						accessFilter: AccessFilter.Public,
						limit: 50,
						sortOrder: "Desc",
					},
					{ maxPages: MOST_PAGES },
				)
			: await pages(
					api.games.ofGroup,
					{ groupId: toGroupId(creator.id), accessFilter: AccessFilter.Public, limit: 100 },
					{ maxPages: MOST_PAGES },
				)

	return games?.map((game) => game.id) ?? null
}

const refreshNow = async (signal: AbortSignal): Promise<void> => {
	const creators = [...hiddenEntries(), ...shownEntries()].filter(isCreator)
	const wanted = new Set(creators.map(entryKey))

	for (const key of Object.keys(readStored())) {
		if (!wanted.has(key)) {
			store(key, null)
		}
	}

	for (const creator of creators) {
		const key = entryKey(creator)
		const known = readStored()[key]

		if (signal.aborted) {
			return
		}

		if (known && Date.now() - known[0] < FRESH_FOR) {
			continue
		}

		const universeIds = await publicGames(creator)

		// Taken off the lists while its games were being read.
		if (![...hiddenEntries(), ...shownEntries()].some((entry) => entryKey(entry) === key)) {
			store(key, null)
			continue
		}

		store(
			key,
			universeIds
				? [Date.now(), universeIds]
				: [Date.now() - FRESH_FOR + RETRY_AFTER, known?.[1] ?? []],
		)
	}
}

let running = false

/** One tab reads at a time. The lock is released when its tab goes away. */
export const refreshCreatorGames = async (signal: AbortSignal): Promise<void> => {
	if (running) {
		return
	}

	running = true

	try {
		if (typeof navigator.locks?.request === "function") {
			await navigator.locks.request("btr-creator-games", { ifAvailable: true }, async (lock) => {
				if (lock) {
					await refreshNow(signal)
				}
			})
		} else {
			await refreshNow(signal)
		}
	} finally {
		running = false
	}
}

/** Keeps each hidden or always-shown creator's games known, so their tiles go before Roblox draws them. */
export const hidingCreatorGamesFeature = defineFeature({
	id: "hidingCreatorGames",
	settings: "general.hiding",
	pages: "www",
	run(ctx) {
		let timer: ReturnType<typeof setTimeout> | undefined
		const later = () => {
			clearTimeout(timer)
			timer = setTimeout(() => void refreshCreatorGames(ctx.signal), 500)
		}

		ctx.onSettingChange("general.hiddenThings", later)
		ctx.onSettingChange("general.alwaysShown", later)
		ctx.signal.addEventListener("abort", () => clearTimeout(timer), { once: true })
		void refreshCreatorGames(ctx.signal)
	},
})
