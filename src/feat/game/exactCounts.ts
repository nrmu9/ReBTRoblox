import { defineFeature } from "@/core/features/define"
import { RobloxApi } from "@/rbx/RobloxApi"
import { waitForRobloxResponse } from "@/feat/robloxResponses"
import { liveCounts } from "@/feat/gameStats"
import { gameUniverseId } from "@/feat/game/dom"
import { formatNumber } from "@/core/util"
import { keepText } from "@/core/elements"

const VOTES = ["#vote-up-text", "#vote-down-text"]

const exactText = (value: unknown) => {
	const number = typeof value === "string" ? Number.parseInt(value, 10) : value
	return typeof number === "number" && Number.isSafeInteger(number) ? formatNumber(number) : null
}

/** Votes carry the exact number in their title attribute; visits take one games API call. */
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

		// Roblox asks for the game's details itself; that answer carries the visits.
		const json: any = await waitForRobloxResponse(
			(url, json) =>
				url.includes("games.roblox.com/v1/games?universeIds=") &&
				json?.data?.some((game: any) => game.id === universeId),
		).then((json) => json ?? RobloxApi.games.getGameDetails.batch(universeId))

		const visits = json?.data?.find((x: any) => x.id === universeId)?.visits

		if (exactText(visits) === null || signal.aborted) {
			return
		}

		ctx.watch<HTMLElement>("#game-visits-count", (elem) =>
			keepText(elem, () => exactText(liveCounts.visits ?? visits), undefined, signal),
		)
	},
})
