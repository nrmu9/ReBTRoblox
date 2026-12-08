import { defineFeature } from "@/runtime/define"
import { games } from "@/api/cache"
import { waitForRobloxResponse } from "@/api/robloxResponses"
import { liveCounts } from "@/features/game/gameStats"
import { gameUniverseId } from "@/features/game/dom"
import { formatNumber } from "@/util"
import { keepText } from "@/dom/elements"
import { isRecord, listOf } from "@/api/check"

const VOTES = ["#vote-up-text", "#vote-down-text"]

const gameIn = (json: unknown, universeId: number) =>
	listOf(json, "data", (game) => (isRecord(game) && game["id"] === universeId ? game : null))?.[0]

const exactText = (value: unknown) => {
	const number = typeof value === "string" ? Number.parseInt(value, 10) : value
	return typeof number === "number" && Number.isSafeInteger(number) ? formatNumber(number) : null
}

/** Votes carry the exact number in their title attribute. Visits take one games API call. */
export const exactCountsFeature = defineFeature({
	id: "exactCounts",
	settings: ["gamedetails.enabled", "gamedetails.exactCounts"],
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const { signal } = ctx

		for (const selector of VOTES) {
			ctx.watch<HTMLElement>(selector, (elem) =>
				// Voting rewrites the panel's text, and the title with it.
				keepText(elem, () => exactText(elem.getAttribute("title")), ["title"], signal),
			)
		}

		const universeId = await gameUniverseId(ctx)

		if (!universeId) {
			return
		}

		// Roblox asks for the game's details itself, and that answer carries the visits.
		const json = await waitForRobloxResponse(
			(url, json) =>
				url.includes("games.roblox.com/v1/games?universeIds=") && !!gameIn(json, universeId),
		).then((json) => json ?? games.list([universeId]).then((data) => ({ data })))

		const visits = gameIn(json, universeId)?.["visits"]

		if (exactText(visits) === null || signal.aborted) {
			return
		}

		ctx.watch<HTMLElement>("#game-visits-count", (elem) =>
			keepText(elem, () => exactText(liveCounts.visits ?? visits), undefined, signal),
		)
	},
})
